"""Escrita do acervo COMPARTILHADO pela v3 (`/squad/v3`): gravar, arquivar, restaurar.

Decisões em `.specs/features/squad-v3-crud-ai-crew/context.md`. As que moldam este módulo:

- **Atualizar NÃO muda status (28/09/2026, spec `studio-salvar-fases-v3`, D-8).** Até
  então (D-3) o PUT publicava sempre, e promovia o rascunho da carga (`squads-inprogress`)
  — o `Continuar` do Estúdio publicou um squad em rascunho sem ninguém pedir. Agora:
  - versão VIGENTE em rascunho → reescrita no lugar, continua `draft`
    (`published_version_id` e `published_at` não mudam);
  - versão vigente publicada → `vN+1` `published`, e `published_version_id` passa a
    apontá-la. A publicada anterior nunca é reescrita (INV-10: o trigger de
    `8b1e4c9a2d70` recusaria). Um rascunho que exista ao lado dela fica como está.
  Criar (`POST`) continua nascendo `published`.
- **D-4, só o acervo compartilhado.** Toda identidade aqui é `tenant_id IS NULL`, e toda
  referência (método, dossiê, agente) é resolvida só entre as compartilhadas ATIVAS.
  A exceção é `criar_metodo_do_tenant`, do Estúdio, e não da v3 — ver a seção dela.
- **P-2, `model` e `quality_gate_judge_model` são herdados**, nunca recebidos: a versão
  nova copia o valor da anterior (ou `NULL` na criação).

**"Nada mudou" é comparado no CONTEÚDO, não no `content_hash` gravado.** O hash que o
ingestor gravou é o do ARQUIVO (`corpus.parser.content_hash`); o do corpo da v3 é outro.
Comparar os dois faria o primeiro `PUT` de cada item ingerido criar uma versão idêntica à
anterior. A comparação é entre a ficha vigente e o corpo novo, os dois normalizados pelo
MESMO modelo pydantic e com as listas em ordem canônica. O `content_hash` gravado nas
versões da v3 é o SHA-256 desse canônico.

Tudo roda numa transação só, do chamador (`db.write`): qualquer exceção desfaz tudo.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Callable

from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from ai_crew import leitura, uso
from ai_crew.leitura import CAMPOS, CAMPOS_DA_FATIA, S

# ═══════════════════════ ERROS ═══════════════════════


class ErroDaV3(Exception):
    """Base das recusas. A rota traduz cada uma num status HTTP."""


class NaoEncontrado(ErroDaV3):
    """404: o slug não existe no acervo compartilhado, ou está arquivado."""


class SlugTomado(ErroDaV3):
    """409: criar com um slug que já existe no acervo compartilhado."""


class SlugArquivado(ErroDaV3):
    """409: criar com o slug de um arquivado. O slug continua reservado; a saída é restaurar."""


class CorpoInvalido(ErroDaV3):
    """422: o corpo é bem-formado, mas não cabe no que o banco tem."""


class ReferenciaInvalida(CorpoInvalido):
    """422: aresta para algo que não existe no acervo compartilhado, ou está arquivado."""


class EmUso(ErroDaV3):
    """409: arquivar algo que a versão vigente de outra identidade ativa referencia."""

    def __init__(self, entidade: str, slug: str, referencias: list[dict]):
        super().__init__(
            f"{entidade} '{slug}' está em uso e não pode ser arquivado; "
            "tire-o de quem o referencia primeiro"
        )
        self.referencias = referencias


class VersaoConcorrente(ErroDaV3):
    """409: outra gravação do mesmo item ganhou a corrida. Rede de proteção do `FOR UPDATE`."""


@dataclass(frozen=True)
class Resultado:
    slug: str
    version: int
    status: str
    #: `criar_identidade` | `nova_versao` | `salvar_rascunho` | `inalterado`
    acao: str


# ═══════════════════════ FORMA CANÔNICA ═══════════════════════

# Ordem canônica das listas de cada entidade. O cliente pode mandar os itens em qualquer
# ordem; o que conta é o `ordinal` (e a chave, para desempatar).
_ORDENS: dict[str, dict[str, Callable[[dict], tuple]]] = {
    "expert": {
        "methods": lambda m: (m["ordinal"], m["method_slug"]),
        "dossiers": lambda d: (d["dossier_slug"],),
    },
    "method": {},
    "dossier": {"slices": lambda f: (f["ordinal"], f["filename"])},
    "squad": {
        "roles": lambda p: (p["ordinal"], p["role_id"]),
        "phases": lambda f: (f["ordinal"], f["phase_id"]),
        "members": lambda m: (m["ordinal"], m["agent_slug"]),
    },
}


def canonico(entidade: str, corpo: dict) -> dict:
    """O corpo com as listas de arestas em ordem estável."""
    dados = dict(corpo)
    for campo, chave in _ORDENS[entidade].items():
        dados[campo] = sorted(dados.get(campo) or [], key=chave)
    if entidade == "expert":
        dados["dossiers"] = [
            {**d, "slices": sorted(d.get("slices") or [], key=lambda f: f["filename"])}
            for d in dados["dossiers"]
        ]
    return dados


def hash_de(dados: dict) -> str:
    return hashlib.sha256(
        json.dumps(
            dados, sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str
        ).encode()
    ).hexdigest()


# ═══════════════════════ GRAVAR ═══════════════════════


def gravar(
    conn,
    entidade: str,
    corpo: dict,
    *,
    sub: str,
    criar: bool,
    normalizar: Callable[[dict], dict],
) -> Resultado:
    """Cria (`criar=True`) ou atualiza uma identidade compartilhada. Ver o docstring do módulo.

    `corpo` já passou pelo modelo pydantic da entidade (`model_dump()`). `normalizar` é
    esse mesmo modelo aplicado à ficha vigente — é o que torna as duas comparáveis.
    """
    slug = corpo["slug"]
    linha = leitura.identidade(conn, entidade, slug, travar=True)
    if criar:
        if linha is not None and linha.archived_at is not None:
            raise SlugArquivado(
                f"já existe {entidade} '{slug}' ARQUIVADO; restaure-o em vez de criar outro"
            )
        if linha is not None:
            raise SlugTomado(f"já existe {entidade} '{slug}' no acervo compartilhado")
    elif linha is None or linha.archived_at is not None:
        raise NaoEncontrado(f"{entidade} '{slug}' não encontrado")

    refs = _resolver_referencias(conn, entidade, corpo)
    if entidade == "dossier" and linha is not None:
        _conferir_fatias_omitidas(conn, linha.id, corpo)

    novo = canonico(entidade, corpo)
    anterior = None
    if criar:
        ident_id = _criar_identidade(conn, entidade, slug, sub)
    else:
        ident_id = linha.id
        anterior = leitura.ficha(conn, entidade, slug)
        if _normalizada(entidade, anterior, normalizar) == novo:
            return Resultado(slug, anterior["version"], anterior["status"], "inalterado")

    colunas = {c: corpo[c] for c in CAMPOS[entidade]}
    colunas.update(_herdados(conn, entidade, anterior))
    colunas.update(refs.get("_colunas", {}))
    colunas["source_path"] = None
    colunas["content_hash"] = hash_de(novo)

    if anterior is not None and anterior["status"] == "draft":
        vid, version = anterior["version_id"], anterior["version"]
        _reescrever_rascunho(conn, entidade, vid, colunas)
        status, acao = "draft", "salvar_rascunho"
    else:
        vid, version, acao = _gravar_versao(conn, entidade, ident_id, colunas, criar=criar)
        status = "published"
    _gravar_arestas(conn, entidade, vid, corpo, refs)
    if entidade == "dossier":
        _gravar_fatias(conn, ident_id, corpo["slices"])
    return Resultado(slug, version, status, acao)


def _normalizada(entidade: str, ficha: dict, normalizar) -> dict | None:
    """A ficha vigente no formato do corpo, ou `None` se ela nem cabe no contrato.

    Dado ingerido que o contrato da v3 recusaria (por exemplo, um arquétipo que o CHECK
    aceita e o `Literal` não) não pode derrubar o `PUT`: conta como "mudou".
    """
    try:
        return canonico(entidade, normalizar(ficha))
    except ValidationError:
        return None


def _criar_identidade(conn, entidade: str, slug: str, sub: str) -> int:
    try:
        return conn.execute(
            text(
                f"INSERT INTO {S}.{entidade} (slug, tenant_id, created_by) "
                "VALUES (:s, NULL, :c) RETURNING id"
            ),
            {"s": slug, "c": sub},
        ).scalar_one()
    except IntegrityError as exc:
        # Dois `POST` simultâneos do mesmo slug: o `FOR UPDATE` não trava linha que ainda
        # não existe, e quem chega depois colide no índice parcial do slug.
        if "slug_compartilhado" in str(exc):
            raise SlugTomado(f"já existe {entidade} '{slug}' no acervo compartilhado") from exc
        raise


def _herdados(conn, entidade: str, anterior: dict | None) -> dict:
    """P-2: o que a versão nova copia da anterior em vez de receber do cliente."""
    if entidade == "expert":
        model = None
        if anterior is not None:
            model = conn.execute(
                text(f"SELECT model FROM {S}.expert_version WHERE id = :v"),
                {"v": anterior["version_id"]},
            ).scalar_one()
        return {"model": model}
    if entidade == "squad":
        if anterior is None:
            return {"quality_gate_judge_model": None, "origin": "panel"}
        juiz, origem = conn.execute(
            text(f"SELECT quality_gate_judge_model, origin FROM {S}.squad_version WHERE id = :v"),
            {"v": anterior["version_id"]},
        ).one()
        return {"quality_gate_judge_model": juiz, "origin": origem}
    return {}


def _reescrever_rascunho(conn, entidade: str, vid: int, colunas: dict) -> None:
    """UPDATE do rascunho no lugar, sem tocar `status`, `published_at` nem
    `published_version_id`. O trigger de INV-10 deixa passar: o valor antigo é `draft`."""
    sets = ", ".join(f"{c} = :{c}" for c in colunas)
    conn.execute(
        text(f"UPDATE {S}.{entidade}_version SET {sets} WHERE id = :vid AND status = 'draft'"),
        {**colunas, "vid": vid},
    )


def _gravar_versao(conn, entidade: str, ident_id: int, colunas: dict, *, criar: bool):
    """INSERT de `vN+1` publicada, reapontando `published_version_id`. Devolve `(id, version, acao)`.

    Nunca toca rascunho: o rascunho vigente é reescrito por `_reescrever_rascunho`, e um
    rascunho ao lado de uma publicada fica como está (D-8).

    As chaves de `colunas` vêm de `CAMPOS` e dos herdados — nunca do cliente —, por isso
    podem entrar na f-string do SQL.
    """
    tabela, fk = f"{entidade}_version", f"{entidade}_id"
    version = conn.execute(
        text(f"SELECT coalesce(max(version), 0) + 1 FROM {S}.{tabela} WHERE {fk} = :i"),
        {"i": ident_id},
    ).scalar_one()
    linha = {fk: ident_id, "version": version, "status": "published", **colunas}
    campos = ", ".join(linha)
    valores = ", ".join(f":{c}" for c in linha)
    try:
        vid = conn.execute(
            text(
                f"INSERT INTO {S}.{tabela} ({campos}, published_at) "
                f"VALUES ({valores}, now()) RETURNING id"
            ),
            linha,
        ).scalar_one()
    except IntegrityError as exc:
        if "_version_seq" in str(exc):
            raise VersaoConcorrente(
                "outra gravação deste item terminou antes; recarregue e tente de novo"
            ) from exc
        raise
    conn.execute(
        text(f"UPDATE {S}.{entidade} SET published_version_id = :v WHERE id = :i"),
        {"v": vid, "i": ident_id},
    )
    return vid, version, "criar_identidade" if criar else "nova_versao"


# ═══════════════════════ REFERÊNCIAS ═══════════════════════


def _faltando(pedidos, achados, rotulo: str) -> list[str]:
    return [f"{rotulo} '{s}'" for s in sorted(set(pedidos) - set(achados))]


def _artefato(conn, path: str, categoria: str, erros: list[str]) -> int | None:
    linha = conn.execute(
        text(f"SELECT id, category FROM {S}.visual_artifact WHERE path = :p"), {"p": path}
    ).one_or_none()
    if linha is None or linha.category != categoria:
        erros.append(f"artefato visual '{path}' de categoria '{categoria}'")
        return None
    return linha.id


def _resolver_referencias(conn, entidade: str, corpo: dict) -> dict:
    """slug → id de tudo que o corpo referencia. Qualquer falta vira UM 422 com a lista toda."""
    erros: list[str] = []
    refs: dict = {}

    if entidade == "expert":
        pedidos_m = [m["method_slug"] for m in corpo["methods"]]
        pedidos_d = [d["dossier_slug"] for d in corpo["dossiers"]]
        refs["methods"] = leitura.ids_ativos(conn, "method", pedidos_m)
        refs["dossiers"] = leitura.ids_ativos(conn, "dossier", pedidos_d)
        erros += _faltando(pedidos_m, refs["methods"], "método")
        erros += _faltando(pedidos_d, refs["dossiers"], "dossiê")
        refs["slices"] = {}
        for d in corpo["dossiers"]:
            dossier_id = refs["dossiers"].get(d["dossier_slug"])
            arquivos = [f["filename"] for f in d["slices"]]
            if dossier_id is None or not arquivos:
                continue
            achados = dict(
                conn.execute(
                    text(
                        f"SELECT filename, id FROM {S}.dossier_slice "
                        "WHERE dossier_id = :d AND filename = ANY(:f)"
                    ),
                    {"d": dossier_id, "f": arquivos},
                ).all()
            )
            erros += _faltando(arquivos, achados, f"fatia do dossiê '{d['dossier_slug']}':")
            for arquivo, slice_id in achados.items():
                refs["slices"][(d["dossier_slug"], arquivo)] = slice_id

    elif entidade == "method":
        if corpo["visual_artifact_path"]:
            refs["visual_artifact"] = _artefato(
                conn, corpo["visual_artifact_path"], "method", erros
            )

    elif entidade == "squad":
        agentes = [m["agent_slug"] for m in corpo["members"]]
        if corpo["synthesizer_fallback_agent_slug"]:
            agentes.append(corpo["synthesizer_fallback_agent_slug"])
        dossies = [m["dossier_slug"] for m in corpo["members"] if m["dossier_slug"]]
        refs["agents"] = leitura.ids_ativos(conn, "expert", agentes)
        refs["dossiers"] = leitura.ids_ativos(conn, "dossier", dossies)
        erros += _faltando(agentes, refs["agents"], "agente")
        erros += _faltando(dossies, refs["dossiers"], "dossiê")
        if corpo["quality_gate_rubric"]:
            metodo = leitura.ids_ativos(conn, "method", [corpo["quality_gate_rubric"]])
            erros += _faltando([corpo["quality_gate_rubric"]], metodo, "método")
            refs["rubric"] = metodo.get(corpo["quality_gate_rubric"])
        if corpo["readout_template"]:
            refs["readout"] = _artefato(conn, corpo["readout_template"], "readout", erros)
        fallback = corpo["synthesizer_fallback_agent_slug"]
        refs["_colunas"] = {
            "synthesizer_fallback_expert_id": refs["agents"].get(fallback) if fallback else None
        }

    if erros:
        raise ReferenciaInvalida(
            "referência inexistente ou arquivada no acervo compartilhado: " + ", ".join(erros)
        )
    return refs


def _conferir_fatias_omitidas(conn, dossier_id: int, corpo: dict) -> None:
    """P-4: o PUT do dossiê lista TODAS as fatias existentes. Fatia publicada não se apaga."""
    existentes = set(
        conn.execute(
            text(f"SELECT filename FROM {S}.dossier_slice WHERE dossier_id = :d"),
            {"d": dossier_id},
        ).scalars()
    )
    omitidas = sorted(existentes - {f["filename"] for f in corpo["slices"]})
    if omitidas:
        raise CorpoInvalido(
            "remover fatia de dossiê não é suportado; o corpo precisa listar todas as "
            f"existentes. Faltaram: {', '.join(omitidas)}"
        )


# ═══════════════════════ ARESTAS ═══════════════════════


def _limpar(conn, tabela: str, coluna: str, vid: int) -> None:
    """Só relevante na promoção de rascunho: a versão nova não tem aresta nenhuma."""
    conn.execute(text(f"DELETE FROM {S}.{tabela} WHERE {coluna} = :v"), {"v": vid})


def _gravar_arestas(conn, entidade: str, vid: int, corpo: dict, refs: dict) -> None:
    if entidade == "expert":
        for t in ("expert_method", "expert_dossier", "expert_dossier_slice"):
            _limpar(conn, t, "expert_version_id", vid)
        for m in corpo["methods"]:
            conn.execute(
                text(
                    f"INSERT INTO {S}.expert_method "
                    "(expert_version_id, method_id, purpose, modes, ordinal) "
                    "VALUES (:v, :m, :p, :mo, :o)"
                ),
                {"v": vid, "m": refs["methods"][m["method_slug"]], "p": m["purpose"],
                 "mo": m["modes"], "o": m["ordinal"]},
            )
        for d in corpo["dossiers"]:
            conn.execute(
                text(
                    f"INSERT INTO {S}.expert_dossier (expert_version_id, dossier_id) "
                    "VALUES (:v, :d)"
                ),
                {"v": vid, "d": refs["dossiers"][d["dossier_slug"]]},
            )
            for f in d["slices"]:
                conn.execute(
                    text(
                        f"INSERT INTO {S}.expert_dossier_slice "
                        "(expert_version_id, dossier_slice_id, purpose) VALUES (:v, :s, :p)"
                    ),
                    {"v": vid, "s": refs["slices"][(d["dossier_slug"], f["filename"])],
                     "p": f["purpose"]},
                )

    elif entidade == "method":
        _limpar(conn, "method_visual_artifact", "method_version_id", vid)
        if refs.get("visual_artifact"):
            conn.execute(
                text(
                    f"INSERT INTO {S}.method_visual_artifact "
                    "(method_version_id, visual_artifact_id) VALUES (:v, :a)"
                ),
                {"v": vid, "a": refs["visual_artifact"]},
            )

    elif entidade == "squad":
        # `squad_expert` primeiro: a FK composta dele aponta `squad_role` (INV-05).
        for t in ("squad_expert", "squad_role", "squad_phase", "squad_method",
                  "squad_visual_artifact"):
            _limpar(conn, t, "squad_version_id", vid)
        for p in corpo["roles"]:
            conn.execute(
                text(
                    f"INSERT INTO {S}.squad_role "
                    "(squad_version_id, role_id, archetype, hint, min_count, max_count, ordinal) "
                    "VALUES (:v, :r, :a, :h, :mi, :ma, :o)"
                ),
                {"v": vid, "r": p["role_id"], "a": p["archetype"], "h": p["hint"],
                 "mi": p["min_count"], "ma": p["max_count"], "o": p["ordinal"]},
            )
        for f in corpo["phases"]:
            conn.execute(
                text(
                    f"INSERT INTO {S}.squad_phase "
                    "(squad_version_id, phase_id, name, primitive, participants, tasks, "
                    " rounds, slots, artifact, variant, gate, hitl, ordinal, "
                    " task, budget, consolidate, writer) "
                    "VALUES (:v, :p, :n, :pr, :pa, :t, :r, :sl, :a, :va, :g, :h, :o, "
                    "        :ta, :b, :c, :w)"
                ),
                {"v": vid, "p": f["phase_id"], "n": f["name"], "pr": f["primitive"],
                 "pa": f["participants"], "t": json.dumps(f["tasks"]), "r": f["rounds"],
                 "sl": json.dumps(f["slots"]), "a": f["artifact"], "va": f["variant"],
                 "g": f["gate"], "h": f["hitl"], "o": f["ordinal"], "ta": f["task"],
                 "b": f["budget"], "c": f["consolidate"], "w": f["writer"]},
            )
        for m in corpo["members"]:
            conn.execute(
                text(
                    f"INSERT INTO {S}.squad_expert "
                    "(squad_version_id, expert_id, role_id, dossier_id, ordinal) "
                    "VALUES (:v, :e, :r, :d, :o)"
                ),
                {"v": vid, "e": refs["agents"][m["agent_slug"]], "r": m["role_id"],
                 "d": refs["dossiers"][m["dossier_slug"]] if m["dossier_slug"] else None,
                 "o": m["ordinal"]},
            )
        if refs.get("rubric"):
            conn.execute(
                text(
                    f"INSERT INTO {S}.squad_method (squad_version_id, method_id) VALUES (:v, :m)"
                ),
                {"v": vid, "m": refs["rubric"]},
            )
        if refs.get("readout"):
            conn.execute(
                text(
                    f"INSERT INTO {S}.squad_visual_artifact (squad_version_id, visual_artifact_id) "
                    "VALUES (:v, :a)"
                ),
                {"v": vid, "a": refs["readout"]},
            )


def _gravar_fatias(conn, dossier_id: int, fatias: list[dict]) -> None:
    """Cada fatia é versionada por conta própria: só a que mudou ganha versão nova."""
    vigentes = {f["filename"]: f for f in leitura.fatias_do_dossie(conn, dossier_id)}
    campos = [c for c in CAMPOS_DA_FATIA if c != "filename"]

    for f in fatias:
        atual = vigentes.get(f["filename"])
        if atual is None:
            slice_id = conn.execute(
                text(
                    f"INSERT INTO {S}.dossier_slice (dossier_id, filename) "
                    "VALUES (:d, :f) RETURNING id"
                ),
                {"d": dossier_id, "f": f["filename"]},
            ).scalar_one()
        else:
            slice_id = atual["slice_id"]
            if atual["status"] == "published" and all(
                (atual[c] or None) == (f[c] or None) for c in campos
            ):
                continue

        colunas = {c: f[c] for c in campos}
        colunas["content_hash"] = hash_de(f)
        _gravar_versao(conn, "dossier_slice", slice_id, colunas, criar=atual is None)


# ═══════════════════════ MÉTODO DO ESTÚDIO ═══════════════════════
#
# `POST /squad/studio/methods` (`.specs/features/studio-metodos-crud/context.md`, D-13).
# O método nasce no acervo COMPARTILHADO (`tenant_id NULL`), com ou sem cliente na tela: o
# agente é sempre compartilhado, a INV-13 o proíbe de apontar para método de cliente, e um
# método que nenhum agente pode declarar não serve para nada. A D-12 (tenant resolvido)
# vale ainda para LER, consultar uso e arquivar — os métodos de tenant gravados enquanto
# ela regia a criação continuam alcançáveis pela estante do dono.


def criar_metodo_compartilhado(conn, corpo: dict, *, sub: str) -> Resultado:
    """Cria um método do acervo compartilhado, `v1` publicada. Só cria: não há upsert aqui.

    Recusa o slug que exista em QUALQUER dono, ativo ou arquivado. O banco aceitaria o
    compartilhado ao lado de uma cópia de cliente (os índices únicos são por dono), mas a
    cópia vence em `scoping.resolver`: o card novo nasceria invisível para aquele cliente.
    """
    slug = corpo["slug"]
    existentes = conn.execute(
        text(f"SELECT tenant_id, archived_at FROM {S}.method WHERE slug = :s FOR UPDATE"),
        {"s": slug},
    ).all()
    for linha in existentes:
        onde = "no acervo compartilhado" if linha.tenant_id is None else "em um cliente"
        if linha.archived_at is not None:
            raise SlugArquivado(f"já existe método '{slug}' ARQUIVADO {onde}")
        raise SlugTomado(f"já existe método '{slug}' {onde}")

    refs = _resolver_referencias(conn, "method", corpo)
    try:
        ident_id = conn.execute(
            text(
                f"INSERT INTO {S}.method (slug, tenant_id, created_by) "
                "VALUES (:s, NULL, :c) RETURNING id"
            ),
            {"s": slug, "c": sub},
        ).scalar_one()
    except IntegrityError as exc:
        # Dois `POST` simultâneos: o `FOR UPDATE` não trava linha que ainda não existe.
        if "slug_compartilhado" in str(exc):
            raise SlugTomado(f"já existe método '{slug}' no acervo compartilhado") from exc
        raise

    colunas = {c: corpo[c] for c in CAMPOS["method"]}
    colunas["source_path"] = None
    colunas["content_hash"] = hash_de(canonico("method", corpo))
    vid, version, acao = _gravar_versao(conn, "method", ident_id, colunas, criar=True)
    _gravar_arestas(conn, "method", vid, corpo, refs)
    return Resultado(slug, version, "published", acao)


def _metodo_do_tenant(conn, slug: str, tenant_id: str, *, travar: bool = False):
    """A linha ATIVA que a estante do tenant mostra para `slug`, ou `None`.

    O mesmo desempate de `scoping.methods_visiveis`: a cópia do tenant vence a do acervo
    compartilhado. Arquivar pelo Estúdio arquiva o que a pessoa está vendo — e, se for a
    cópia, a compartilhada volta a aparecer no lugar dela.
    """
    trava = " FOR UPDATE" if travar else ""
    return conn.execute(
        text(
            f"SELECT id FROM {S}.method "
            "WHERE slug = :s AND (tenant_id IS NULL OR tenant_id = :t) "
            "AND archived_at IS NULL "
            f"ORDER BY (tenant_id IS NOT NULL) DESC LIMIT 1{trava}"
        ),
        {"s": slug, "t": tenant_id},
    ).one_or_none()


def uso_do_metodo_do_tenant(conn, slug: str, *, tenant_id: str) -> list[dict]:
    """Quem referencia o método que o tenant enxerga (P-5, `uso.quem_usa`). É o aviso que a
    tela mostra ANTES de pedir a exclusão."""
    linha = _metodo_do_tenant(conn, slug, tenant_id)
    if linha is None:
        raise NaoEncontrado(f"método '{slug}' não encontrado")
    return uso.quem_usa(conn, "method", linha.id)


def arquivar_metodo_do_tenant(conn, slug: str, *, tenant_id: str, sub: str) -> None:
    """Arquiva (soft delete) o método que o tenant enxerga. Recusa com `EmUso` se a versão
    vigente de um agente ou squad ativo o referencia — a checagem é refeita aqui, sob a
    trava, porque o aviso que a tela mostrou antes pode estar velho."""
    linha = _metodo_do_tenant(conn, slug, tenant_id, travar=True)
    if linha is None:
        raise NaoEncontrado(f"método '{slug}' não encontrado")
    referencias = uso.quem_usa(conn, "method", linha.id)
    if referencias:
        raise EmUso("método", slug, referencias)
    conn.execute(
        text(f"UPDATE {S}.method SET archived_at = now(), archived_by = :u WHERE id = :i"),
        {"u": sub, "i": linha.id},
    )


# ═══════════════════════ ARQUIVAR / RESTAURAR ═══════════════════════


def arquivar(conn, entidade: str, slug: str, sub: str) -> None:
    linha = leitura.identidade(conn, entidade, slug, travar=True)
    if linha is None or linha.archived_at is not None:
        raise NaoEncontrado(f"{entidade} '{slug}' não encontrado")
    referencias = uso.quem_usa(conn, entidade, linha.id)
    if referencias:
        raise EmUso(entidade, slug, referencias)
    conn.execute(
        text(f"UPDATE {S}.{entidade} SET archived_at = now(), archived_by = :u WHERE id = :i"),
        {"u": sub, "i": linha.id},
    )


def restaurar(conn, entidade: str, slug: str) -> None:
    restaurado = conn.execute(
        text(
            f"UPDATE {S}.{entidade} SET archived_at = NULL, archived_by = NULL "
            "WHERE slug = :s AND tenant_id IS NULL AND archived_at IS NOT NULL RETURNING id"
        ),
        {"s": slug},
    ).scalar_one_or_none()
    if restaurado is None:
        raise NaoEncontrado(f"{entidade} '{slug}' não está arquivado")
