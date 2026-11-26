"""Escrita no schema `ai_crew`: documento → identidade, versão, filhas e arestas.

Este módulo é o ESCRITOR, e mora em `src/` por dois motivos que não são de estilo:

1. `scripts/` não está no `pythonpath` (`pytest.ini` declara `pythonpath = src alembic`),
   então uma rota HTTP não consegue importar de lá;
2. duplicar a mecânica faria as duas cópias divergirem na primeira mudança de schema — e
   o CLI que usa isto (`scripts/ingest_ai_crew.py`) é o que popula o banco hoje.

Por isso o CLI passou a IMPORTAR daqui (23/09/2026), em vez de conter o código. O
comportamento do ingestor não mudou nesta mudança: é extração, e os testes dele
(`test_pg_ai_crew_ingest.py`, `test_pg_ai_crew_publish.py`) são a prova disso.

A decisão de QUAL versão escrever não está aqui — está em `versioning.plan()`, que é puro
e testável sem Postgres. Aqui só se executa o plano.

⚠ Toda função recebe `conn` e NÃO abre transação: quem a controla é o chamador. Metade
do valor deste módulo é que um assento apontando para o expert errado desfaz a gravação
inteira, e isso só funciona se a transação for uma só.
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, replace

from sqlalchemy import text
from sqlalchemy.engine import Connection

from ai_crew.models import SCHEMA
from ai_crew.versioning import Alvo, Decisao, EstadoIdentidade, plan


FAMILIAS = {
    "expert": ("expert", "expert_version", "expert_id"),
    "method": ("method", "method_version", "method_id"),
    "dossier": ("dossier", "dossier_version", "dossier_id"),
    "dossier_slice": ("dossier_slice", "dossier_slice_version", "dossier_slice_id"),
    "visual_artifact": ("visual_artifact", "visual_artifact_version", "visual_artifact_id"),
    "squad": ("squad", "squad_version", "squad_id"),
}


#: As identidades que têm coluna de dono (ver `PosseMixin`). Espelha
#: `scoping.ENTIDADES` — o ingestor precisa saber quais filtrar por acervo compartilhado.
_COM_DONO = frozenset({"squad", "expert", "method", "dossier"})


def pausa_do_hitl(hitl: bool) -> str:
    """O `hitl` booleano do `RecipePhaseDoc` na coluna TEXTO de `squad_phase`.

    `true` é o grau `gate` legado, que pausa só com a sessão em Manual; o `sempre`
    (mesmo em Auto) só nasce pela v3 — a mesma conversão da migration `e2b7d4c1a9f3`.
    """
    return "manual" if hitl else "nunca"


# ── Documento → linhas ──────────────────────────────────────────────────────


def _identidade_de(entidade: str, doc) -> dict:
    """As colunas da identidade: só o que NUNCA muda entre versões."""
    if entidade == "dossier_slice":
        return {"chave_slug": doc.dossier_slug, "filename": doc.filename}
    if entidade == "visual_artifact":
        return {"path": doc.path, "category": doc.category}
    return {"slug": doc.slug}


def _payload_de(entidade: str, doc) -> dict:
    if entidade == "expert":
        return {
            "name": doc.name, "archetype": doc.archetype, "description": doc.description,
            "model": doc.model, "uses_methods": doc.uses_methods,
            "uses_dossiers": doc.uses_dossiers, "uses_datasets": doc.uses_datasets,
            "default_knowledge": doc.default_knowledge, "persona": doc.persona,
            "tensions": [], "source_path": doc.source_path,
        }
    if entidade == "method":
        return {
            "name": doc.name, "kind": doc.kind, "description": doc.description,
            "sources": doc.sources, "modes": doc.modes, "body": doc.body,
            "source_path": doc.source_path,
        }
    if entidade == "dossier":
        return {
            "name": doc.name, "description": doc.description, "sources": doc.sources,
            "index_body": doc.index_body, "source_path": doc.source_path,
        }
    if entidade == "dossier_slice":
        return {
            "slice": doc.slice, "sources": doc.sources, "body": doc.body,
            "ordinal": doc.ordinal,
        }
    if entidade == "visual_artifact":
        return {
            "filename": doc.filename, "html": doc.html,
            "context_schema": doc.context_schema, "source_path": doc.source_path,
        }
    if entidade == "squad":
        return {
            "name": doc.name, "description": doc.description, "language": doc.language,
            "origin": doc.origin, "orchestrator_title": doc.orchestrator_title,
            "context": doc.context, "posture": doc.posture, "backbone": doc.backbone,
            "recipe_origin": doc.recipe_origin,
            "quality_gate_enabled": doc.quality_gate_enabled,
            "quality_gate_judge_model": None, "source_path": doc.source_path,
            # Estado de autoria (23/09/2026). Sempre `None` vindo do ingestor — nenhum
            # YAML de `crew_data/` os traz —, preenchido só pelo painel.
            "objective_goal": doc.objective_goal,
            "objective_decision": doc.objective_decision,
            "objective_truth": doc.objective_truth,
            "context_strategic": doc.context_strategic,
        }
    raise AssertionError(entidade)


def _chave_de(entidade: str, doc) -> str:
    if entidade == "dossier_slice":
        return f"{doc.dossier_slug}/{doc.filename}"
    if entidade == "visual_artifact":
        return doc.path
    return doc.slug


def _status_inicial(entidade: str, doc) -> str:
    """Carga inicial: publicado, EXCETO squad de rascunho ou template de receita órfã."""
    if entidade == "squad" and doc.origin in ("squads-inprogress", "recipe-template"):
        return "draft"
    return "published"


def coletar(bundle) -> dict[str, list]:
    g = bundle.graph
    return {
        "expert": list(g.agents),
        "method": list(g.methods),
        "dossier": list(g.dossiers),
        "dossier_slice": list(g.dossier_slices),
        "visual_artifact": list(g.visual_artifacts),
        "squad": list(bundle.squads),
    }


# ── Estado atual ────────────────────────────────────────────────────────────


def estado_atual(conn: Connection) -> dict[tuple[str, str], EstadoIdentidade]:
    estado: dict[tuple[str, str], EstadoIdentidade] = {}
    for entidade, (ident, versao, fk) in FAMILIAS.items():
        if entidade == "dossier_slice":
            chave_sql = "d.slug || '/' || i.filename"
            join = f"JOIN {SCHEMA}.dossier d ON d.id = i.dossier_id"
        elif entidade == "visual_artifact":
            chave_sql, join = "i.path", ""
        else:
            chave_sql, join = "i.slug", ""
        # Idem: o estado que o ingestor compara é o do acervo compartilhado. Com uma
        # identidade de cliente de mesmo slug, as duas cairiam na MESMA chave do
        # dicionário e a última venceria — o plano passaria a comparar o hash do corpus
        # contra a versão de um cliente, em silêncio.
        posse = " AND i.tenant_id IS NULL" if entidade in _COM_DONO else ""
        sql = f"""
            SELECT {chave_sql} AS chave, i.id,
                   COALESCE(MAX(v.version), 0) AS max_version,
                   MAX(v.content_hash) FILTER (WHERE v.id = i.published_version_id) AS pub_hash,
                   MAX(v.id) FILTER (WHERE v.status = 'draft') AS draft_id,
                   MAX(v.content_hash) FILTER (WHERE v.status = 'draft') AS draft_hash
              FROM {SCHEMA}.{ident} i {join}
              LEFT JOIN {SCHEMA}.{versao} v ON v.{fk} = i.id
             WHERE TRUE{posse}
             GROUP BY chave, i.id
        """
        for r in conn.execute(text(sql)):
            estado[(entidade, r.chave)] = EstadoIdentidade(
                identidade_id=r.id, max_version=r.max_version, published_hash=r.pub_hash,
                draft_version_id=r.draft_id, draft_hash=r.draft_hash,
            )
    return estado


# ── Aplicação ───────────────────────────────────────────────────────────────


def _garantir_identidade(conn: Connection, entidade: str, doc, cache: dict) -> int:
    ident, _v, _fk = FAMILIAS[entidade]
    chave = _chave_de(entidade, doc)
    if (entidade, chave) in cache:
        return cache[(entidade, chave)]

    cols = _identidade_de(entidade, doc)
    if entidade == "dossier_slice":
        dossier_id = cache[("dossier", cols.pop("chave_slug"))]
        cols["dossier_id"] = dossier_id
        onde, params = "dossier_id = :dossier_id AND filename = :filename", cols
    elif entidade == "visual_artifact":
        onde, params = "path = :path", cols
    else:
        # ⚠ `AND tenant_id IS NULL` não é filtro de conveniência: desde que o slug passou
        # a ser único POR DONO (`c9f2a7d31b04`), duas identidades podem compartilhar um
        # slug. Sem esta cláusula, um cliente que criasse um squad chamado
        # `opportunity-committee` faria o ingestor encontrar DUAS linhas e estourar no
        # `scalar_one_or_none` — ou, pior, escrever o corpus do git por cima do rascunho
        # dele. O ingestor lê de `crew_data/` e só escreve no acervo compartilhado.
        onde, params = "slug = :slug AND tenant_id IS NULL", cols

    achado = conn.execute(
        text(f"SELECT id FROM {SCHEMA}.{ident} WHERE {onde}"), params
    ).scalar_one_or_none()
    if achado is None:
        campos = ", ".join(params)
        valores = ", ".join(f":{c}" for c in params)
        achado = conn.execute(
            text(f"INSERT INTO {SCHEMA}.{ident} ({campos}) VALUES ({valores}) RETURNING id"),
            params,
        ).scalar_one()
    cache[(entidade, chave)] = achado
    return achado


def _gravar_versao(conn, entidade, doc, decisao, identidade_id) -> int:
    _i, versao, fk = FAMILIAS[entidade]
    payload = _payload_de(entidade, doc)
    comum = {
        fk: identidade_id, "version": decisao.version, "status": decisao.status,
        "content_hash": doc.content_hash,
    }
    if decisao.acao == "atualizar_rascunho":
        sets = ", ".join(f"{c} = :{c}" for c in {**payload, "content_hash": None})
        conn.execute(
            text(f"UPDATE {SCHEMA}.{versao} SET {sets} WHERE id = :vid"),
            {**payload, "content_hash": doc.content_hash, "vid": decisao.version_id},
        )
        return decisao.version_id

    linha = {**comum, **payload}
    if decisao.status == "published":
        campos = ", ".join(linha) + ", published_at"
        valores = ", ".join(f":{c}" for c in linha) + ", now()"
    else:
        campos, valores = ", ".join(linha), ", ".join(f":{c}" for c in linha)
    return conn.execute(
        text(f"INSERT INTO {SCHEMA}.{versao} ({campos}) VALUES ({valores}) RETURNING id"), linha
    ).scalar_one()


def _apontar_publicada(conn, entidade, identidade_id, version_id) -> None:
    ident, _v, _fk = FAMILIAS[entidade]
    conn.execute(
        text(f"UPDATE {SCHEMA}.{ident} SET published_version_id = :v WHERE id = :i"),
        {"v": version_id, "i": identidade_id},
    )


def aplicar(conn: Connection, bundle, plano) -> dict[str, int]:
    """Cria/atualiza identidades, versões, filhas e arestas. Uma transação, do chamador."""
    docs = {(e, _chave_de(e, d)): d for e, lista in coletar(bundle).items() for d in lista}
    cache: dict[tuple[str, str], int] = {}
    versao_por_chave: dict[tuple[str, str], int] = {}
    totais: dict[str, int] = {}

    # Ordem: dossiê antes da fatia (composição), tudo antes de squad (as arestas apontam).
    ordem = ["dossier", "dossier_slice", "expert", "method", "visual_artifact", "squad"]
    decisoes = sorted(plano.decisoes, key=lambda d: ordem.index(d.alvo.entidade))

    for d in decisoes:
        doc = docs[(d.alvo.entidade, d.alvo.chave)]
        ident_id = _garantir_identidade(conn, d.alvo.entidade, doc, cache)
        if d.acao == "inalterado":
            continue
        vid = _gravar_versao(conn, d.alvo.entidade, doc, d, ident_id)
        versao_por_chave[(d.alvo.entidade, d.alvo.chave)] = vid
        if d.status == "published":
            _apontar_publicada(conn, d.alvo.entidade, ident_id, vid)
        totais[d.acao] = totais.get(d.acao, 0) + 1

    _arestas(conn, bundle, cache, versao_por_chave, totais)
    return totais


def _arestas(conn, bundle, cache, versoes, totais) -> None:
    """As 7 associações + as 2 filhas de `squad_version`.

    Só para versões TOCADAS nesta execução: uma versão inalterada já tem as suas, e
    reescrevê-las seria trabalho inútil sobre linha imutável.
    """
    g = bundle.graph

    def vid(entidade, chave):
        return versoes.get((entidade, chave))

    def limpar(tabela, coluna, valor):
        conn.execute(text(f"DELETE FROM {SCHEMA}.{tabela} WHERE {coluna} = :v"), {"v": valor})

    def conta(nome, n=1):
        totais[nome] = totais.get(nome, 0) + n

    # expert_method / expert_dossier / expert_dossier_slice
    metodos_por_agente: dict[str, list] = {}
    for b in g.agent_methods:
        metodos_por_agente.setdefault(b.agent_slug, []).append(b)
    dossies_por_agente: dict[str, list] = {}
    for b in g.agent_dossiers:
        dossies_por_agente.setdefault(b.agent_slug, []).append(b)

    for a in g.agents:
        ev = vid("expert", a.slug)
        if ev is None:
            continue
        for t in ("expert_method", "expert_dossier", "expert_dossier_slice"):
            limpar(t, "expert_version_id", ev)
        for b in metodos_por_agente.get(a.slug, []):
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.expert_method "
                    "(expert_version_id, method_id, purpose, modes, ordinal) "
                    "VALUES (:ev, :m, :p, :mo, :o)"
                ),
                {"ev": ev, "m": cache[("method", b.method_slug)], "p": b.purpose,
                 "mo": b.modes, "o": b.ordinal},
            )
            conta("expert_method")
        grupos, slices_vistos = set(), {}
        for b in dossies_por_agente.get(a.slug, []):
            grupos.add(b.dossier_slug)
            for arquivo in b.files:
                chave = f"{b.dossier_slug}/{arquivo}"
                if chave in slices_vistos:
                    raise SystemExit(
                        f"ERRO: o agente '{a.slug}' lista '{chave}' em DUAS linhas de "
                        f"`## Seus dossiês` (ordinais {slices_vistos[chave]} e {b.ordinal}). "
                        "A PK de `expert_dossier_slice` é (versão do expert, slice): a "
                        "segunda linha sobrescreveria o `purpose` da primeira em silêncio."
                    )
                slices_vistos[chave] = b.ordinal
                conn.execute(
                    text(
                        f"INSERT INTO {SCHEMA}.expert_dossier_slice "
                        "(expert_version_id, dossier_slice_id, purpose) VALUES (:ev, :s, :p)"
                    ),
                    {"ev": ev, "s": cache[("dossier_slice", chave)], "p": b.purpose},
                )
                conta("expert_dossier_slice")
        for grupo in sorted(grupos):
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.expert_dossier (expert_version_id, dossier_id) "
                    "VALUES (:ev, :d)"
                ),
                {"ev": ev, "d": cache[("dossier", grupo)]},
            )
            conta("expert_dossier")

    # method_visual_artifact
    for m in g.methods:
        mv = vid("method", m.slug)
        if mv is None:
            continue
        limpar("method_visual_artifact", "method_version_id", mv)
        if m.visual_artifact_path:
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.method_visual_artifact "
                    "(method_version_id, visual_artifact_id) VALUES (:mv, :va)"
                ),
                {"mv": mv, "va": cache[("visual_artifact", m.visual_artifact_path)]},
            )
            conta("method_visual_artifact")

    # squad_role / squad_phase / squad_expert / squad_method / squad_visual_artifact
    membros_por_squad: dict[str, list] = {}
    for m in bundle.members:
        membros_por_squad.setdefault(m.manifest_slug, []).append(m)

    for s in bundle.squads:
        sv = vid("squad", s.slug)
        if sv is None:
            continue
        for t, c in (("squad_expert", "squad_version_id"), ("squad_role", "squad_version_id"),
                     ("squad_phase", "squad_version_id"), ("squad_method", "squad_version_id"),
                     ("squad_visual_artifact", "squad_version_id")):
            limpar(t, c, sv)

        for p in s.roles:
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.squad_role "
                    "(squad_version_id, role_id, archetype, hint, min_count, max_count, ordinal) "
                    "VALUES (:sv, :r, :a, :h, :mi, :ma, :o)"
                ),
                {"sv": sv, "r": p.role_id, "a": p.archetype or None, "h": p.hint,
                 "mi": p.min_count, "ma": p.max_count, "o": p.ordinal},
            )
            conta("squad_role")
        for f in s.phases:
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.squad_phase "
                    "(squad_version_id, phase_id, name, primitive, participants, tasks, "
                    " rounds, slots, artifact, variant, gate, hitl, ordinal) "
                    "VALUES (:sv, :p, :n, :pr, :pa, :t, :r, :sl, :a, :v, :g, :h, :o)"
                ),
                {"sv": sv, "p": f.phase_id, "n": f.name, "pr": f.primitive,
                 "pa": f.participants, "t": json.dumps(f.tasks), "r": f.rounds,
                 "sl": json.dumps(f.slots), "a": f.artifact, "v": f.variant,
                 "g": f.gate, "h": pausa_do_hitl(f.hitl), "o": f.ordinal},
            )
            conta("squad_phase")
        for m in membros_por_squad.get(s.slug, []):
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.squad_expert "
                    "(squad_version_id, expert_id, role_id, dossier_id, ordinal) "
                    "VALUES (:sv, :e, :r, :d, :o)"
                ),
                {"sv": sv, "e": cache[("expert", m.agent_slug)], "r": m.role,
                 "d": cache[("dossier", m.dossier_slug)] if m.dossier_slug else None,
                 "o": m.ordinal},
            )
            conta("squad_expert")
        if s.quality_gate_rubric:
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.squad_method (squad_version_id, method_id) "
                    "VALUES (:sv, :m)"
                ),
                {"sv": sv, "m": cache[("method", s.quality_gate_rubric)]},
            )
            conta("squad_method")
        if s.readout_template:
            conn.execute(
                text(
                    f"INSERT INTO {SCHEMA}.squad_visual_artifact "
                    "(squad_version_id, visual_artifact_id) VALUES (:sv, :va)"
                ),
                {"sv": sv, "va": cache[("visual_artifact", s.readout_template)]},
            )
            conta("squad_visual_artifact")


def montar_alvos(bundle) -> list[Alvo]:
    return [
        Alvo(entidade=e, chave=_chave_de(e, d), content_hash=d.content_hash,
             status_inicial=_status_inicial(e, d))
        for e, lista in coletar(bundle).items()
        for d in lista
    ]


# ═══════════════════ ESCRITA PELO PAINEL (Squad Studio) ═══════════════════
#
# Tudo acima é do INGESTOR: corpus inteiro, vindo de arquivo, numa execução só. Daqui
# para baixo é o outro chamador — uma rota HTTP gravando UM squad que uma pessoa acabou
# de montar na tela, sem arquivo nenhum por trás.
#
# O que os dois compartilham é o que importa: `versioning.plan()` decide a versão nos
# dois casos, e `_gravar_versao` escreve a linha nos dois. Se divergissem, "salvar pelo
# painel" e "ingerir do git" produziriam históricos de formatos diferentes na MESMA
# tabela.


class ErroDeGravacao(Exception):
    """Base das recusas de escrita. A rota traduz cada uma em status HTTP."""


class SlugEmUso(ErroDeGravacao):
    """Já existe squad com este slug NESTE cliente, e quem o criou foi outra pessoa.

    Acontece porque o slug nasce no cliente (`freeSquadSlug` só olha a loja local do
    navegador): dois autores do mesmo cliente criam `squad-novo` sem saber um do outro.
    Sobrescrever seria destruir trabalho alheio em silêncio, e renomear no servidor faria
    a URL aberta no navegador apontar para outra coisa — também em silêncio.

    ⚠ Isto NÃO é controle de acesso, e `created_by` não é uma ACL: é desempate de
    colisão na CRIAÇÃO. Editar o squad de outro autor do mesmo cliente é fluxo que ainda
    não existe; quando existir, ele passará um sinal explícito de "sei que isto já
    existe" e não cairá aqui.
    """

    def __init__(self, slug: str, criado_por: str | None):
        super().__init__(
            f"já existe um squad '{slug}' neste cliente, criado por outra pessoa "
            f"({criado_por or 'autor desconhecido'})"
        )
        self.slug = slug
        self.criado_por = criado_por


class ReferenciaDesconhecida(ErroDeGravacao):
    """O elenco aponta um agente que não existe, ou um dossiê que este cliente não enxerga.

    Para o dossiê, cobre dois casos que do lado de fora são o mesmo: o slug não existe, ou
    existe e pertence a OUTRO cliente. A mensagem não os distingue de propósito — dizer
    "existe, mas não é seu" já vazaria a existência do acervo alheio. O agente de outro
    cliente não cai aqui: ele pode sentar em squad de qualquer tenant (D-5).
    """


class DossierDeOutraOrigem(ErroDeGravacao):
    """O painel tentou escrever num dossiê que veio do repositório do motor.

    O ingestor CONTINUA escrevendo `dossier` (diferente do `expert`, que a entrega irmã
    tirou dele). Sem esta recusa, editar `setor-financeiro` pela tela e depois rodar
    `scripts/ingest_ai_crew.py` faria o arquivo de `crew_data/` ganhar em silêncio — e a
    edição de quem usou a tela sumiria sem aviso nenhum.

    A origem não tem coluna: ela é `created_by IS NULL` (design §3.6).
    `_garantir_identidade` insere apenas as colunas de `_identidade_de` — para `dossier`,
    só `slug` —, então toda identidade ingerida tem `created_by` vazio, e o painel sempre
    carimba o `sub` de quem gravou. A tela já diz esta frase hoje, no painel de leitura:
    "O material do dossiê vem do repositório do motor."
    """


class FilenameEmUso(ErroDeGravacao):
    """O dossiê de destino já tem um documento com este nome.

    `uq_dossier_slice_arquivo` (`dossier_id`, `filename`) recusaria o `UPDATE` de qualquer
    forma — e ela NÃO enxerga `archived_at`, então até uma slice arquivada no destino
    ocupa o nome. Consultar antes é o que transforma um `IntegrityError` de banco numa
    recusa que a rota traduz em 409 e a tela sabe explicar.
    """


class DossierArquivado(ErroDeGravacao):
    """O slug existe, mas o dossiê dele saiu do acervo.

    `uq_dossier_slug_compartilhado` NÃO enxerga `archived_at` (migration `e3c6d9a15b28`):
    o slug de um arquivado continua reservado, de propósito — reaproveitá-lo faria duas
    identidades distintas responderem pelo mesmo nome no histórico dos agentes que as
    citam. A saída é desarquivar, não sobrescrever.

    Por isso `_dossier_do_acervo` traz o arquivado junto: filtrá-lo faria a gravação
    tentar um `INSERT` e morrer em `IntegrityError` — um erro de banco onde cabe uma
    recusa com nome.
    """


@dataclass(frozen=True)
class ResultadoGravacao:
    """O que uma gravação do painel produziu. Serve squad, dossiê e slice.

    ⚠ `identidade_id` chamava-se `squad_id` até 24/09/2026, quando `gravar_dossier` e
    `gravar_slice` passaram a devolver esta mesma dataclass. Um campo chamado `squad_id`
    carregando o id de uma slice é o tipo de nome que só engana quem chega depois.

    `slug` é a chave NATURAL, e nem sempre é um slug: para a slice é o `filename`, que é
    o que a identifica dentro do dossiê.
    """

    slug: str
    identidade_id: int
    version_id: int
    version: int
    status: str
    #: `criar_identidade` | `criar_rascunho` | `atualizar_rascunho` | `inalterado`
    #:
    #: ⚠ Vêm de `versioning.plan()`, que é compartilhado com o ingestor, e por isso o
    #: vocabulário é o DELE. No dossiê não existe rascunho: `criar_rascunho` ali significa
    #: "criou a versão N+1", e essa versão nasce `published` (ver `_sempre_publicada`).
    acao: str


def hash_do_payload(doc, membros=()) -> str:
    """SHA-256 do conteúdo do squad, para um squad que não tem arquivo.

    Equivalente em PAPEL ao `corpus.parser.content_hash` (que digere o arquivo): é o que
    `versioning.plan()` compara para decidir entre gravar versão e não fazer nada. Sem
    ele, todo clique em "Sugerir" criaria uma versão idêntica à anterior.

    Canônico de propósito — `sort_keys` e separadores fixos: duas gravações com as mesmas
    informações em ordem diferente de dicionário têm de dar o MESMO hash, senão a
    comparação nunca acusa "inalterado".

    `source_path` e o próprio `content_hash` ficam de fora: um é `None` aqui e o outro
    seria circular. `origin` ENTRA — mudar a procedência é mudar o documento.

    Os MEMBROS entram também (28/09): o `SquadDoc` não os carrega (vão à parte, para
    `squad_expert`), e sem eles no hash trocar só a mesa caía em `inalterado`, que sai
    sem reescrever as filhas. Foi o que deixou vazia a mesa do "Sugerir squad", cuja
    segunda gravação é o mesmo squad com os agentes que a LLM sugeriu.
    """
    dados = doc.model_dump(exclude={"content_hash", "source_path"})
    dados["members"] = [m.model_dump() for m in membros]
    return hashlib.sha256(
        json.dumps(dados, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()


def _identidade_do_dono(conn, schema: str, slug: str, tenant_id: str) -> tuple[int, str | None] | None:
    """A identidade de squad deste slug pertencente EXATAMENTE a este cliente.

    Diferente de `scoping.resolver`, que cai no acervo compartilhado quando o cliente não
    tem o seu. Na ESCRITA, cair no compartilhado seria sobrescrever o corpus da MJV com o
    rascunho de um cliente — o pior desfecho possível deste módulo.
    """
    linha = conn.execute(
        text(f"SELECT id, created_by FROM {schema}.squad WHERE slug = :s AND tenant_id = :t"),
        {"s": slug, "t": tenant_id},
    ).one_or_none()
    return (linha.id, linha.created_by) if linha else None


def _estado_da_identidade(
    conn, schema: str, entidade: str, identidade_id: int
) -> EstadoIdentidade:
    """O que o banco já tem para ESTA identidade, no formato que `plan()` espera.

    Não se reusa `estado_atual()` aqui: aquele varre o corpus inteiro e chaveia por slug,
    e slug deixou de ser único no banco (é único por dono). Duas identidades com o mesmo
    slug colidiriam na mesma chave do dicionário.

    As SEIS famílias têm a mesma forma — `VersionMixin` dá `version`/`status`/
    `content_hash` às `*_version`, e `_ponteiro()` dá `published_version_id` às
    identidades —, então a consulta é uma só e o que varia são os três nomes. Eles saem
    de `FAMILIAS`, como em `_gravar_versao()` e `_apontar_publicada()`: nome de tabela
    nunca vem de entrada do usuário (mesma disciplina da allowlist de `scoping._tabela`),
    e entidade desconhecida levanta `KeyError` antes de qualquer SQL ser montado.
    """
    ident, versao, fk = FAMILIAS[entidade]
    r = conn.execute(
        text(
            f"""
            SELECT COALESCE(MAX(v.version), 0) AS max_version,
                   MAX(v.content_hash) FILTER (WHERE v.id = i.published_version_id) AS pub_hash,
                   MAX(v.id)           FILTER (WHERE v.status = 'draft') AS draft_id,
                   MAX(v.content_hash) FILTER (WHERE v.status = 'draft') AS draft_hash
              FROM {schema}.{ident} i
              LEFT JOIN {schema}.{versao} v ON v.{fk} = i.id
             WHERE i.id = :id
             GROUP BY i.id
            """
        ),
        {"id": identidade_id},
    ).one()
    return EstadoIdentidade(
        identidade_id=identidade_id,
        max_version=r.max_version,
        published_hash=r.pub_hash,
        draft_version_id=r.draft_id,
        draft_hash=r.draft_hash,
    )


def _ref(conn, schema: str, entidade: str, slug: str, tenant_id: str) -> int:
    """Resolve um slug de agente/dossiê para id, ou recusa.

    **É aqui que a INV-13 é cumprida na escrita.** O agente resolve em qualquer dono
    (`scoping.resolver_para_elenco`): um agente pode ser usado em squad de um ou mais
    tenants (D-5 de `.specs/features/studio-suggest-experts-compose/context.md`). O dossiê
    continua recortado — `scoping.resolver` só devolve o do próprio cliente ou o
    compartilhado.
    """
    from ai_crew import scoping

    if entidade == "expert":
        ident = scoping.resolver_para_elenco(conn, schema, slug, tenant_id)
    else:
        ident = scoping.resolver(conn, schema, entidade, slug, tenant_id)
    if ident is None:
        onde = "" if entidade == "expert" else " para este cliente"
        raise ReferenciaDesconhecida(f"{entidade} '{slug}' não existe{onde}")
    return ident


def _filhas_do_squad(conn, schema: str, version_id: int, doc, membros, tenant_id: str) -> None:
    """Papéis, fases e elenco DESTA versão. Apaga antes de inserir.

    Apagar primeiro é o que torna a gravação idempotente: sem isso, salvar duas vezes
    duplicaria fase e assento. É a mesma disciplina de `_arestas`, que limpa a versão
    tocada antes de reescrevê-la.

    ORDEM OBRIGATÓRIA: papel antes de assento. `squad_expert` tem FK composta
    `(squad_version_id, role_id)` → `squad_role` (INV-05) — não existe assento sem o
    papel correspondente já gravado.
    """
    for tabela in ("squad_expert", "squad_role", "squad_phase"):
        conn.execute(
            text(f"DELETE FROM {schema}.{tabela} WHERE squad_version_id = :v"), {"v": version_id}
        )

    for papel in doc.roles:
        conn.execute(
            text(
                f"INSERT INTO {schema}.squad_role "
                "(squad_version_id, role_id, archetype, hint, min_count, max_count, ordinal) "
                "VALUES (:sv, :r, :a, :h, :mi, :ma, :o)"
            ),
            {"sv": version_id, "r": papel.role_id, "a": papel.archetype or None,
             "h": papel.hint, "mi": papel.min_count, "ma": papel.max_count, "o": papel.ordinal},
        )

    for fase in doc.phases:
        conn.execute(
            text(
                f"INSERT INTO {schema}.squad_phase "
                "(squad_version_id, phase_id, name, primitive, participants, tasks, "
                " rounds, slots, artifact, variant, gate, hitl, ordinal) "
                "VALUES (:sv, :p, :n, :pr, :pa, :t, :r, :sl, :a, :v, :g, :h, :o)"
            ),
            {"sv": version_id, "p": fase.phase_id, "n": fase.name, "pr": fase.primitive,
             "pa": fase.participants, "t": json.dumps(fase.tasks), "r": fase.rounds,
             "sl": json.dumps(fase.slots), "a": fase.artifact, "v": fase.variant,
             "g": fase.gate, "h": pausa_do_hitl(fase.hitl), "o": fase.ordinal},
        )

    for membro in membros:
        conn.execute(
            text(
                f"INSERT INTO {schema}.squad_expert "
                "(squad_version_id, expert_id, role_id, dossier_id, ordinal) "
                "VALUES (:sv, :e, :r, :d, :o)"
            ),
            {
                "sv": version_id,
                "e": _ref(conn, schema, "expert", membro.agent_slug, tenant_id),
                "r": membro.role,
                "d": (
                    _ref(conn, schema, "dossier", membro.dossier_slug, tenant_id)
                    if membro.dossier_slug
                    else None
                ),
                "o": membro.ordinal,
            },
        )


def gravar_squad(
    conn: Connection,
    schema: str,
    doc,
    membros,
    *,
    tenant_id: str,
    created_by: str,
) -> ResultadoGravacao:
    """Grava um squad autorado no painel. UMA transação, do chamador.

    `tenant_id`, `created_by` e `origin` vêm de ARGUMENTO, nunca do documento: aceitar
    dono vindo do corpo da requisição é o defeito que fez persona nascer no tenant `0000`.

    A decisão de versão é de `versioning.plan()` — a mesma do ingestor. Em resumo:

    - identidade nova           → cria + `v1` `draft`
    - já tem rascunho, igual    → nada (`inalterado`)
    - já tem rascunho, diferente→ reescreve o rascunho NO LUGAR (INV-08 proíbe um segundo)
    - só tem publicada, igual   → nada
    - só tem publicada, difere  → cria `vN+1` `draft`

    `inalterado` sai cedo e NÃO reescreve as filhas: reescrevê-las seria trabalho inútil
    sobre uma versão que ninguém mudou, e apagaria/recriaria linhas sem motivo.
    """
    doc.origin = "panel"
    if not doc.content_hash:
        doc.content_hash = hash_do_payload(doc, membros)

    existente = _identidade_do_dono(conn, schema, doc.slug, tenant_id)

    if existente is None:
        squad_id = conn.execute(
            text(
                f"INSERT INTO {schema}.squad (slug, tenant_id, created_by) "
                "VALUES (:s, :t, :c) RETURNING id"
            ),
            {"s": doc.slug, "t": tenant_id, "c": created_by},
        ).scalar_one()
        decisao = Decisao(
            Alvo(entidade="squad", chave=doc.slug, content_hash=doc.content_hash,
                 status_inicial="draft"),
            "criar_identidade", version=1, status="draft",
        )
    else:
        squad_id, autor = existente
        if autor != created_by:
            raise SlugEmUso(doc.slug, autor)
        alvo = Alvo(
            entidade="squad", chave=doc.slug, content_hash=doc.content_hash,
            status_inicial="draft",
        )
        estado = _estado_da_identidade(conn, schema, "squad", squad_id)
        decisao = plan([alvo], {("squad", doc.slug): estado}).decisoes[0]

        if decisao.acao == "inalterado":
            vid = estado.draft_version_id or conn.execute(
                text(f"SELECT published_version_id FROM {schema}.squad WHERE id = :i"),
                {"i": squad_id},
            ).scalar()
            return ResultadoGravacao(
                slug=doc.slug, identidade_id=squad_id, version_id=vid,
                version=estado.max_version, status=decisao.status, acao="inalterado",
            )

    version_id = _gravar_versao(conn, "squad", doc, decisao, squad_id)
    _filhas_do_squad(conn, schema, version_id, doc, membros, tenant_id)

    return ResultadoGravacao(
        slug=doc.slug, identidade_id=squad_id, version_id=version_id,
        version=decisao.version, status=decisao.status, acao=decisao.acao,
    )


# ═══════════════ DOSSIÊ E SLICE ESCRITOS NO PAINEL ═══════════════
#
# Espelham `gravar_squad` com TRÊS diferenças, cada uma negociada na spec
# `studio-dossies-crud` (design §3.3). Nenhuma é de estilo:
#
#   |                         | `gravar_squad`    | aqui                |
#   | ----------------------- | ----------------- | ------------------- |
#   | `created_by` divergente | `raise SlugEmUso` | **passa**           |
#   | `status` da versão      | sempre `draft`    | sempre `published`  |
#   | identidade por dono     | `tenant_id = :t`  | `tenant_id IS NULL` |
#
# A primeira é a que mais surpreende, então vale por extenso: o acervo de dossiês é
# COMPARTILHADO e curado pelo time da MJV (`context.md` D-3, consequência 2). `created_by`
# ali é rastro de autoria, não tranca — quem pode escrever é quem tem o papel `mjv-admin`,
# e isso se decide na borda HTTP, não aqui. Levantar `SlugEmUso` como o squad faz
# impediria a segunda pessoa do MESMO time de corrigir o dossiê da primeira.
#
# ⚠ `tenant_id` NÃO entra na assinatura destas funções, e o design as desenhou com ele.
# O acervo é um só: aceitar um tenant sugeriria um dossiê "do cliente", que não existe e
# que nenhuma rota sabe criar. Argumento que ninguém lê é o que o `ARG001` do ruff pega —
# e ele estaria certo. Quem precisa do recorte por cliente é a LEITURA
# (`scoping.dossiers_visiveis`), não a escrita.


def _sempre_publicada(decisao: Decisao) -> Decisao:
    """Promove a decisão a `published`. No dossiê não existe rascunho.

    `versioning.plan()` é o MESMO código do ingestor e, da segunda versão em diante,
    devolve `status="draft"` — lá está certo, porque o corpus tem um gesto de publicar
    depois. Aqui salvar É publicar: a tela não oferece o gesto, e uma versão parada em
    `draft` seria conteúdo que ninguém mais conseguiria promover.

    Promover AQUI, e não dentro de `plan()`, é o que mantém aquela função pura e com uma
    tabela de decisão só — a mesma que o ingestor lê.

    ⚠ A publicada ANTERIOR não é tocada: `_gravar_versao` INSERE linha nova e
    `_apontar_publicada` move o ponteiro. É o que a INV-10 exige, e o trigger de
    `8b1e4c9a2d70` recusaria um `UPDATE` na linha antiga de qualquer forma.
    """
    return decisao if decisao.status == "published" else replace(decisao, status="published")


def _publicada_corrente(conn, schema: str, ident: str, identidade_id: int) -> int | None:
    """O `published_version_id` da identidade. Só serve ao caminho `inalterado`.

    `_estado_da_identidade` devolve o HASH da publicada, não o id dela — ele existe para
    alimentar `plan()`, que compara conteúdo. Quando nada muda, quem chamou ainda quer
    saber qual versão continua valendo, e é esta consulta que responde.
    """
    return conn.execute(
        text(f"SELECT published_version_id FROM {schema}.{ident} WHERE id = :i"),
        {"i": identidade_id},
    ).scalar()


def _dossier_do_acervo(conn, schema: str, slug: str) -> tuple[int, str | None, bool] | None:
    """O dossiê compartilhado deste slug: `(id, created_by, arquivado)`.

    `tenant_id IS NULL` e não `= :t`: não existe dossiê "do cliente" (D-3), então não há
    o desempate de posse que `_identidade_do_dono` faz para o squad.

    O ARQUIVADO entra no resultado de propósito — ver `DossierArquivado`. Quem decide o
    que fazer com ele é `_so_o_painel_escreve`, não esta consulta.
    """
    linha = conn.execute(
        text(
            f"SELECT id, created_by, archived_at FROM {schema}.dossier "
            "WHERE slug = :s AND tenant_id IS NULL"
        ),
        {"s": slug},
    ).one_or_none()
    return (linha.id, linha.created_by, linha.archived_at is not None) if linha else None


def _so_o_painel_escreve(slug: str, created_by: str | None, arquivado: bool) -> None:
    """As duas recusas que valem para TODA escrita num dossiê que já existe.

    A ordem importa: um dossiê ingerido e depois arquivado responde "arquivado", que é o
    estado acionável (restaure), e não "é do motor", que soaria definitivo.
    """
    if arquivado:
        raise DossierArquivado(f"dossiê '{slug}' está arquivado; restaure-o antes de editar")
    if created_by is None:
        raise DossierDeOutraOrigem(
            f"dossiê '{slug}' veio do repositório do motor e não é editável pelo Estúdio"
        )


def gravar_dossier(conn: Connection, schema: str, doc, *, created_by: str) -> ResultadoGravacao:
    """Grava (ou regrava) um dossiê autorado no painel. UMA transação, do chamador.

    `created_by` vem de ARGUMENTO, nunca do documento — mesma razão de `gravar_squad`:
    aceitar dono vindo do corpo da requisição é o defeito que fez persona nascer no
    tenant `0000`.

    O que `plan()` decide, em resumo:

    - identidade nova            → cria + `v1` `published`
    - conteúdo igual à publicada → nada (`inalterado`), ZERO escrita
    - conteúdo diferente         → `vN+1`, também `published` (`_sempre_publicada`)

    `inalterado` sai cedo, e aqui isso não é só economia: criar uma versão idêntica a
    cada clique em "Salvar" encheria o histórico de linhas que a INV-10 torna imutáveis —
    dado que nunca mais sai do banco.
    """
    doc.source_path = None
    if not doc.content_hash:
        doc.content_hash = hash_do_payload(doc)

    alvo = Alvo(
        entidade="dossier", chave=doc.slug, content_hash=doc.content_hash,
        status_inicial="published",
    )
    existente = _dossier_do_acervo(conn, schema, doc.slug)

    if existente is None:
        dossier_id = conn.execute(
            text(
                f"INSERT INTO {schema}.dossier (slug, tenant_id, created_by) "
                "VALUES (:s, NULL, :c) RETURNING id"
            ),
            {"s": doc.slug, "c": created_by},
        ).scalar_one()
        decisao = Decisao(alvo, "criar_identidade", version=1, status="published")
    else:
        dossier_id, autor, arquivado = existente
        _so_o_painel_escreve(doc.slug, autor, arquivado)
        estado = _estado_da_identidade(conn, schema, "dossier", dossier_id)
        decisao = _sempre_publicada(plan([alvo], {("dossier", doc.slug): estado}).decisoes[0])

        if decisao.acao == "inalterado":
            return ResultadoGravacao(
                slug=doc.slug, identidade_id=dossier_id,
                version_id=_publicada_corrente(conn, schema, "dossier", dossier_id),
                version=estado.max_version, status="published", acao="inalterado",
            )

    version_id = _gravar_versao(conn, "dossier", doc, decisao, dossier_id)
    _apontar_publicada(conn, "dossier", dossier_id, version_id)

    return ResultadoGravacao(
        slug=doc.slug, identidade_id=dossier_id, version_id=version_id,
        version=decisao.version, status=decisao.status, acao=decisao.acao,
    )


def slice_do_dossie(conn, schema: str, dossier_id: int, filename: str) -> int | None:
    """A identidade da slice dentro DESTE dossiê, arquivada ou não.

    Pública porque a rota de `move` precisa do id para chamar `mover_slice`, e uma
    segunda consulta `WHERE dossier_id AND filename` do lado do HTTP divergiria desta na
    primeira mudança de semântica do arquivado.

    Sem filtro de `archived_at` pelo mesmo motivo de `_dossier_do_acervo`:
    `uq_dossier_slice_arquivo` (`dossier_id`, `filename`) não o enxerga, então o nome de
    uma slice arquivada continua ocupado. Regravar por cima dela é o caminho que
    `gravar_slice` recusa — não um `INSERT` que estoura no índice.
    """
    return conn.execute(
        text(
            f"SELECT id FROM {schema}.dossier_slice "
            "WHERE dossier_id = :d AND filename = :f"
        ),
        {"d": dossier_id, "f": filename},
    ).scalar()


def _ordinal_da_slice(conn, schema: str, dossier_id: int, slice_id: int | None) -> int:
    """A posição da slice no dossiê: a que ela já tinha, ou a próxima livre.

    `ordinal` NÃO vem do corpo da requisição (design §2): a tela não tem gesto de
    reordenar documento, e aceitar o campo abriria um estado que nenhuma interface
    consegue produzir nem corrigir. Quem o atribui é esta função — e ela roda ANTES do
    `content_hash`, porque `ordinal` é coluna de payload e entra no hash: resolvê-lo
    depois faria "salvar sem editar" nunca cair em `inalterado`.

    ⚠ O `MAX` conta as slices ARQUIVADAS também. Pulá-las faria a próxima slice reusar um
    ordinal que ainda vive no histórico de versões da arquivada — e o histórico é
    imutável (INV-10), então a ambiguidade seria permanente.
    """
    if slice_id is not None:
        atual = conn.execute(
            text(
                f"SELECT v.ordinal FROM {schema}.dossier_slice s "
                f"JOIN {schema}.dossier_slice_version v ON v.id = s.published_version_id "
                "WHERE s.id = :i"
            ),
            {"i": slice_id},
        ).scalar()
        if atual is not None:
            return atual

    return conn.execute(
        text(
            f"SELECT COALESCE(MAX(v.ordinal), 0) + 1 FROM {schema}.dossier_slice s "
            f"JOIN {schema}.dossier_slice_version v ON v.id = s.published_version_id "
            "WHERE s.dossier_id = :d"
        ),
        {"d": dossier_id},
    ).scalar_one()


def gravar_slice(conn: Connection, schema: str, doc) -> ResultadoGravacao:
    """Grava (ou regrava) um documento dentro de um dossiê do painel. UMA transação.

    ⚠ **Sem `created_by`**, e a ausência é o ponto: `DossierSlice` não tem `PosseMixin`
    porque a posse é herdada do dossiê pai (é a mesma razão pela qual `scoping.ENTIDADES`
    não lista `dossier_slice`). Não existe coluna onde carimbar autoria aqui. Aceitar o
    argumento e ignorá-lo daria a quem chama a impressão de que a slice registra quem a
    escreveu — e o rastro dela é, e continua sendo, o do dossiê que a contém.

    ⚠ `slug` no resultado é o `filename`: é o que identifica a slice dentro do dossiê, e
    é o que a rota devolve. Ver o docstring de `ResultadoGravacao`.
    """
    dossie = _dossier_do_acervo(conn, schema, doc.dossier_slug)
    if dossie is None:
        # Mesma recusa que `_ref` usa para o elenco do squad: o slug não existe, ou existe
        # e este cliente não o enxerga. Não distinguir os dois é deliberado lá, e aqui a
        # mensagem segue o mesmo formato para a rota traduzir uma coisa só.
        raise ReferenciaDesconhecida(f"dossier '{doc.dossier_slug}' não existe para este cliente")

    dossier_id, autor, arquivado = dossie
    _so_o_painel_escreve(doc.dossier_slug, autor, arquivado)

    slice_id = slice_do_dossie(conn, schema, dossier_id, doc.filename)
    doc.ordinal = _ordinal_da_slice(conn, schema, dossier_id, slice_id)
    if not doc.content_hash:
        doc.content_hash = hash_do_payload(doc)

    chave = _chave_de("dossier_slice", doc)
    alvo = Alvo(
        entidade="dossier_slice", chave=chave, content_hash=doc.content_hash,
        status_inicial="published",
    )

    if slice_id is None:
        slice_id = conn.execute(
            text(
                f"INSERT INTO {schema}.dossier_slice (dossier_id, filename) "
                "VALUES (:d, :f) RETURNING id"
            ),
            {"d": dossier_id, "f": doc.filename},
        ).scalar_one()
        decisao = Decisao(alvo, "criar_identidade", version=1, status="published")
    else:
        estado = _estado_da_identidade(conn, schema, "dossier_slice", slice_id)
        decisao = _sempre_publicada(plan([alvo], {("dossier_slice", chave): estado}).decisoes[0])

        if decisao.acao == "inalterado":
            return ResultadoGravacao(
                slug=doc.filename, identidade_id=slice_id,
                version_id=_publicada_corrente(conn, schema, "dossier_slice", slice_id),
                version=estado.max_version, status="published", acao="inalterado",
            )

    version_id = _gravar_versao(conn, "dossier_slice", doc, decisao, slice_id)
    _apontar_publicada(conn, "dossier_slice", slice_id, version_id)

    return ResultadoGravacao(
        slug=doc.filename, identidade_id=slice_id, version_id=version_id,
        version=decisao.version, status=decisao.status, acao=decisao.acao,
    )


# ═══════════════ SAIR DO ACERVO, VOLTAR, E MUDAR DE PASTA ═══════════════
#
# ⚠ As TRÊS arestas que alcançam esta família são `ondelete="RESTRICT"`:
#
#     expert_dossier.dossier_id              → dossier.id
#     squad_expert.dossier_id                → dossier.id
#     expert_dossier_slice.dossier_slice_id  → dossier_slice.id
#
# Um `DELETE` de dossiê que qualquer agente abra falharia no PRÓPRIO BANCO. Arquivar não
# é cortesia com o histórico: é a única forma de sair do acervo que este schema admite sem
# reescrever aresta. O 409 que a rota devolve é a mesma recusa do banco — só que com a
# lista de quem bloqueia, que é o que a tela precisa para dizer o nome deles (R25).


@dataclass(frozen=True)
class Bloqueador:
    """Quem impede o arquivamento. Vira item de `bloqueadores[]` na resposta 409."""

    #: `expert` | `squad`
    tipo: str
    slug: str
    name: str


def _bloqueadores_do_dossie(conn, schema: str, dossier_id: int) -> list[Bloqueador]:
    """Quem usa este dossiê: agentes que o abrem e squads que o ancoram num assento.

    ⚠ Consulta DUAS arestas, não três. `expert_dossier_slice` fica de fora de propósito
    (design §3.4): quem prende uma slice prende por DENTRO do dossiê que está saindo, e o
    arquivamento leva as slices junto. Se isso se mostrar errado na prática, a correção é
    acrescentar a terceira consulta aqui — uma linha.

    Sem filtro por versão publicada, também de propósito: uma versão antiga de agente que
    cite o dossiê mantém a aresta `RESTRICT` viva. "Quem usa" inclui quem usou.
    """
    experts = conn.execute(
        text(
            f"""
            SELECT DISTINCT e.slug, ev.name
              FROM {schema}.expert_dossier ed
              JOIN {schema}.expert_version ev ON ev.id = ed.expert_version_id
              JOIN {schema}.expert         e  ON e.id  = ev.expert_id
             WHERE ed.dossier_id = :d
            """
        ),
        {"d": dossier_id},
    ).all()
    squads = conn.execute(
        text(
            f"""
            SELECT DISTINCT sq.slug, sv.name
              FROM {schema}.squad_expert se
              JOIN {schema}.squad_version sv ON sv.id = se.squad_version_id
              JOIN {schema}.squad         sq ON sq.id = sv.squad_id
             WHERE se.dossier_id = :d
            """
        ),
        {"d": dossier_id},
    ).all()
    return (
        [Bloqueador("expert", r.slug, r.name) for r in experts]
        + [Bloqueador("squad", r.slug, r.name) for r in squads]
    )


def _bloqueadores_da_slice(conn, schema: str, slice_id: int) -> list[Bloqueador]:
    """Quem cita ESTE arquivo: a terceira aresta, `expert_dossier_slice`."""
    linhas = conn.execute(
        text(
            f"""
            SELECT DISTINCT e.slug, ev.name
              FROM {schema}.expert_dossier_slice eds
              JOIN {schema}.expert_version ev ON ev.id = eds.expert_version_id
              JOIN {schema}.expert         e  ON e.id  = ev.expert_id
             WHERE eds.dossier_slice_id = :sl
            """
        ),
        {"sl": slice_id},
    ).all()
    return [Bloqueador("expert", r.slug, r.name) for r in linhas]


def _dossie_por_id(conn, schema: str, dossier_id: int) -> tuple[str, str | None, bool] | None:
    """`(slug, created_by, arquivado)` — o mesmo que `_dossier_do_acervo`, pela chave."""
    linha = conn.execute(
        text(f"SELECT slug, created_by, archived_at FROM {schema}.dossier WHERE id = :i"),
        {"i": dossier_id},
    ).one_or_none()
    return (linha.slug, linha.created_by, linha.archived_at is not None) if linha else None


def _recusa_origem(slug: str, created_by: str | None) -> None:
    """Só a recusa de ORIGEM, sem a de arquivado.

    Separada de `_so_o_painel_escreve` porque arquivar e restaurar precisam da primeira e
    NÃO da segunda: arquivar o que já está arquivado é idempotente, não é erro.
    """
    if created_by is None:
        raise DossierDeOutraOrigem(
            f"dossiê '{slug}' veio do repositório do motor e não é editável pelo Estúdio"
        )


def arquivar_dossier(
    conn: Connection, schema: str, slug: str, *, arquivado_por: str
) -> list[Bloqueador]:
    """Tira o dossiê do acervo, com as slices dele junto. UMA transação, do chamador.

    Devolve **lista vazia** quando arquivou e a lista de bloqueadores quando recusou. Não
    levanta exceção para o caso de uso: a rota traduz a lista em 409 e o vazio em 204, e
    quem lê a chamada vê os dois desfechos na assinatura.

    Idempotente: arquivar de novo devolve vazio e **não** reescreve `archived_by` — o
    rastro é de quem arquivou PRIMEIRO. É o `WHERE archived_at IS NULL` do `UPDATE` que
    garante isso, não um `if` antes dele.

    As versões e as arestas ficam onde estão. Arquivar não apaga nada; só muda o que as
    listagens enxergam.
    """
    dossie = _dossier_do_acervo(conn, schema, slug)
    if dossie is None:
        raise ReferenciaDesconhecida(f"dossier '{slug}' não existe para este cliente")

    dossier_id, autor, arquivado = dossie
    _recusa_origem(slug, autor)
    if arquivado:
        return []

    bloqueadores = _bloqueadores_do_dossie(conn, schema, dossier_id)
    if bloqueadores:
        return bloqueadores

    conn.execute(
        text(
            f"UPDATE {schema}.dossier SET archived_at = now(), archived_by = :por "
            "WHERE id = :i AND archived_at IS NULL"
        ),
        {"por": arquivado_por, "i": dossier_id},
    )
    # As slices saem junto, na MESMA transação (P1/AC1). `archived_at IS NULL` deixa em paz
    # a que já tinha sido arquivada sozinha — e é o que permite a `restaurar_dossier`
    # devolver só as que saíram agora.
    conn.execute(
        text(
            f"UPDATE {schema}.dossier_slice SET archived_at = now(), archived_by = :por "
            "WHERE dossier_id = :d AND archived_at IS NULL"
        ),
        {"por": arquivado_por, "d": dossier_id},
    )
    return []


def arquivar_slice(
    conn: Connection, schema: str, dossier_id: int, filename: str, *, arquivado_por: str
) -> list[Bloqueador]:
    """Tira UM documento do dossiê. Mesmo contrato de `arquivar_dossier`.

    Aqui a aresta que bloqueia é a terceira, `expert_dossier_slice`: o agente que cita
    este arquivo por nome dentro de `## Seus dossiês`.
    """
    pai = _dossie_por_id(conn, schema, dossier_id)
    if pai is None:
        raise ReferenciaDesconhecida(f"dossiê {dossier_id} não existe")
    slug_pai, autor, _arquivado = pai
    _recusa_origem(slug_pai, autor)

    linha = conn.execute(
        text(
            f"SELECT id, archived_at FROM {schema}.dossier_slice "
            "WHERE dossier_id = :d AND filename = :f"
        ),
        {"d": dossier_id, "f": filename},
    ).one_or_none()
    if linha is None:
        raise ReferenciaDesconhecida(f"documento '{filename}' não existe em '{slug_pai}'")
    if linha.archived_at is not None:
        return []

    bloqueadores = _bloqueadores_da_slice(conn, schema, linha.id)
    if bloqueadores:
        return bloqueadores

    conn.execute(
        text(
            f"UPDATE {schema}.dossier_slice SET archived_at = now(), archived_by = :por "
            "WHERE id = :i AND archived_at IS NULL"
        ),
        {"por": arquivado_por, "i": linha.id},
    )
    return []


def restaurar_dossier(conn: Connection, schema: str, slug: str) -> bool:
    """Devolve o dossiê ao acervo. `False` quando ele não estava arquivado.

    ⚠ **Restaura só as slices que saíram COM ele.** Uma slice arquivada sozinha antes,
    pela tela, tem de continuar fora — restaurar a pasta não é desfazer todo apagamento
    que já houve dentro dela.

    O critério é a igualdade de `archived_at`: `now()` no Postgres é o instante de início
    da TRANSAÇÃO, e `arquivar_dossier` carimba a identidade e as slices na mesma. Logo as
    que saíram juntas têm o marcador idêntico, ao microssegundo, e as outras não.
    """
    dossie = _dossier_do_acervo(conn, schema, slug)
    if dossie is None:
        raise ReferenciaDesconhecida(f"dossier '{slug}' não existe para este cliente")

    dossier_id, autor, arquivado = dossie
    _recusa_origem(slug, autor)
    if not arquivado:
        return False

    conn.execute(
        text(
            f"UPDATE {schema}.dossier_slice SET archived_at = NULL, archived_by = NULL "
            f"WHERE dossier_id = :d AND archived_at = "
            f"(SELECT archived_at FROM {schema}.dossier WHERE id = :d)"
        ),
        {"d": dossier_id},
    )
    conn.execute(
        text(
            f"UPDATE {schema}.dossier SET archived_at = NULL, archived_by = NULL "
            "WHERE id = :i"
        ),
        {"i": dossier_id},
    )
    return True


def mover_slice(conn: Connection, schema: str, slice_id: int, destino_id: int) -> None:
    """Muda a slice de pasta. Um `UPDATE` de `dossier_id`, e nada mais.

    **Por que mover é rota própria, e não apagar + criar**: o `UPDATE` preserva o `id` da
    identidade, e com ele as versões e as arestas `expert_dossier_slice`. Recriar do outro
    lado geraria uma identidade nova, com `v1`, e deixaria os agentes que citam o arquivo
    apontando para a slice antiga — que, pela mesma aresta `RESTRICT`, nem poderia ser
    apagada.

    Recusa quando o destino já tem um arquivo com este nome (`FilenameEmUso`) e quando
    qualquer das duas pontas veio do repositório do motor: sair de um dossiê `files` o
    altera tanto quanto entrar num.
    """
    linha = conn.execute(
        text(f"SELECT dossier_id, filename FROM {schema}.dossier_slice WHERE id = :i"),
        {"i": slice_id},
    ).one_or_none()
    if linha is None:
        raise ReferenciaDesconhecida(f"documento {slice_id} não existe")

    for ident in (linha.dossier_id, destino_id):
        dossie = _dossie_por_id(conn, schema, ident)
        if dossie is None:
            raise ReferenciaDesconhecida(f"dossiê {ident} não existe")
        _recusa_origem(dossie[0], dossie[1])

    if linha.dossier_id == destino_id:
        return

    ocupado = conn.execute(
        text(
            f"SELECT 1 FROM {schema}.dossier_slice "
            "WHERE dossier_id = :d AND filename = :f"
        ),
        {"d": destino_id, "f": linha.filename},
    ).scalar()
    if ocupado:
        raise FilenameEmUso(f"o dossiê de destino já tem um documento '{linha.filename}'")

    conn.execute(
        text(f"UPDATE {schema}.dossier_slice SET dossier_id = :d WHERE id = :i"),
        {"d": destino_id, "i": slice_id},
    )
