#!/usr/bin/env python
"""Reconcilia a VITRINE (`experts`, `squads`, `squad_members`) com o corpus do `crew_data`.

Irmão do `ingest_crew_data.py`, e quase o contrário dele em política: **o ingestor é
espelho** (o que sumiu do disco é removido das tabelas `crew_*`); **este é aditivo em
`experts` e `squads`**, mais um campo de status. Essas duas tabelas guardam CURADORIA
(avatar, traços, grupo, categoria, palavras-chave) que o corpus não tem e não pode
recriar, e sustentam os cards `preview`, que não têm manifesto por definição — por isso
nada aqui as apaga nem escreve `deleted` nelas.

A ÚNICA remoção que este script emite é em `squad_members` de card `live` cujo
`engine_slug` tem manifesto (regra 4). Ali a lista de membros não é curadoria: é dado
DERIVADO do manifesto, e mantê-la aditiva deixava a triagem anunciar uma composição
diferente da que o motor executa.

Existe porque o seed da migration `b2c3d4e5f6a7` é guardado por idempotência (`if experts
já tem linhas: return`): mudar o `catalog_seed.py` alcança instalação NOVA e mais nada.
Sem esta ferramenta, nenhuma mudança de catálogo chega a um ambiente que já rodou o seed.

As QUATRO regras, e nenhuma além delas:

1. **Órfão desativado** — card `live` cujo `engine_slug` não tem manifesto no corpus passa
   a `preview`. É o 404 que só aparece no uso: a triagem já descarta o órfão
   (`triage_catalog.build_catalog`), mas o card no hub deixa o usuário escolher o time e
   escrever o desafio antes de falhar. `engine_slug` NULO conta como órfão — card `live`
   sem receita no motor falha do mesmo jeito.
2. **Card faltante** — manifesto do corpus sem card ganha `squads` + `squad_members`.
   `name`, `mission` e `lead_title` saem do manifesto; `category`, `keywords` e
   `knowledge_ids` ficam NULOS de propósito: o corpus não tem esses campos, e
   `store_catalog` já trata ausente (`_jarr(None) == []`, opcional omitido do payload).
3. **Expert faltante** — agente do corpus sem linha em `experts` ganha uma, com o que o
   corpus tem. `role`, `traits`, `group`, `avatar_url`, `sexo`, `idade` e `tone` ficam
   NULOS: `catalog_profiles` tem fallback determinístico para todos, e palpite atrapalharia
   quem for curar depois.

4. **Membros fora de sincronia** — card `live` com manifesto tem `squad_members`
   ESPELHADO no manifesto: o agente que falta entra, o membro que não está mais no
   manifesto sai, e a ordem passa a ser a do manifesto (lead primeiro). É a regra que
   alcança um card já existente — sem ela, mudar a composição de um time só chega a
   instalação nova, e o card fica congelado na composição do dia em que nasceu.
   O lead é o `lead_id` DA PRÓPRIA LINHA (curadoria), não a constante; e o `skill_ids`
   de membro que PERMANECE é preservado — o seed curou skills que o corpus não tem.

Em linha de `experts` ou `squads` que já existe, o único campo escrito é `status`
(regra 1). Nunca `name`, `description`, `avatar_url`, `traits`, `category`, `keywords`,
`knowledge_ids`.

⚠ Campo sensível não entra: `model`, `persona`, `context`, `posture` e `quality_gate` são
prompt e identificador de LLM, e `/squad/*` é publicado pelo ALB sem auth. A única coisa
que atravessa do manifesto para a vitrine é nome, missão e título do orquestrador.

Uso:
    .venv/bin/python scripts/sync_catalog_vitrine.py [--dry-run]
                     [--skill-dir PATH] [--squads-dir PATH]

Saídas: 0 ok · 2 corpus inválido (nada aberto para escrita) · 1 falha ou conflito de
estado (nada gravado — uma transação só).

⚠ `import config` é fail-loud, como no ingestor: sem `AWS_SECRET_ARN`/`AWS_SECRET_NAME` o
script nem sobe. E o `.env` do checkout aponta `DATABASE_URL` para o RDS de DEV — confira o
host no cabeçalho da saída antes de aplicar.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, field

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_APP_ROOT, "src"))

from sqlalchemy import create_engine, delete, insert, select, update  # noqa: E402
from sqlalchemy.engine import Connection  # noqa: E402

import config  # noqa: E402
import models  # noqa: E402
from corpus.entities import CorpusError  # noqa: E402
from corpus.graph import CorpusGraph  # noqa: E402
from corpus.parser import load_corpus  # noqa: E402

# Lead sintético dos cards: o manifesto declara só o TÍTULO do orquestrador, nunca um
# agente. As 20 linhas de `squads` usam este mesmo doador — é dele o avatar que
# `catalog_squads` empresta para o lead. O TÍTULO, esse sim, vem do manifesto.
LEAD_ID = "facilitador"

# Arquétipo → `kind` da vitrine. `catalog_profiles._to_expert_dict` usa a mesma regra;
# duplicá-la aqui é barato e evita importar o módulo async só por uma linha.
_KIND_STAKEHOLDER = "stakeholder"


class SyncError(Exception):
    """Estado do banco incompatível com o plano — nada é gravado."""


def _j(valor) -> str | None:
    """Lista/dict → JSON em Text, seguindo a convenção do serviço."""
    return json.dumps(valor, ensure_ascii=False) if valor else None


# ── Plano ───────────────────────────────────────────────────────────────────


@dataclass
class Plano:
    """O que mudar na vitrine.

    A superfície de REMOÇÃO é `membros`, e só ela: nenhum campo aqui apaga linha de
    `experts` ou de `squads`. O teste `test_o_plano_so_remove_membros` fixa esse conjunto
    para que um campo novo de remoção seja ato deliberado, não descuido.
    """

    desativar: list[tuple[str, str]] = field(default_factory=list)   # (squad_id, engine_slug)
    cards: list[dict] = field(default_factory=list)                  # {squad, members}
    experts: list[dict] = field(default_factory=list)
    membros: list[dict] = field(default_factory=list)   # {squad_id, desejados, entram, saem}
    avisos: list[str] = field(default_factory=list)

    @property
    def mudou(self) -> bool:
        return bool(self.desativar or self.cards or self.experts or self.membros)

    @property
    def total(self) -> int:
        return len(self.desativar) + len(self.cards) + len(self.experts) + len(self.membros)


# ── Leitura do estado atual ─────────────────────────────────────────────────


def _linhas(conn: Connection, orm) -> list[dict]:
    colunas = [c.name for c in orm.__table__.columns]
    return [
        {c: linha[c] for c in colunas}
        for linha in conn.execute(select(orm.__table__)).mappings().all()
    ]


# ── Montagem ────────────────────────────────────────────────────────────────


def _skills_por_agente(grafo: CorpusGraph) -> dict[str, list[str]]:
    """agente → métodos vinculados, na ordem da tabela `## Seus instrumentos`.

    Vira `skill_ids` do membro, que é o que o card do hub exibe. Os 5 agentes stakeholder
    têm a tabela vazia — ausência legítima, lista vazia.
    """
    por_agente: dict[str, list[tuple[int, str]]] = {}
    for b in grafo.agent_methods:
        por_agente.setdefault(b.agent_slug, []).append((b.ordinal, b.method_slug))
    return {a: [m for _, m in sorted(pares)] for a, pares in por_agente.items()}


def _agentes_do_manifesto(grafo: CorpusGraph, slug: str) -> list[str]:
    """Agentes do time, na ordem de exibição.

    Mesma regra de `catalog_squads._agentes_do_manifesto`: o `synthesizer` é campo PRÓPRIO
    do manifesto, fora de `members`, mas o motor o spawna e a vitrine já o trata como
    membro — omiti-lo mostraria um time menor do que o que executa. Entra ao final, e só
    quando ainda não for membro.
    """
    membros = sorted(
        (m for m in grafo.manifest_members if m.manifest_slug == slug),
        key=lambda m: m.ordinal,
    )
    agentes: list[str] = []
    for m in membros:
        if m.agent_slug not in agentes:
            agentes.append(m.agent_slug)
    manifesto = next(m for m in grafo.manifests if m.slug == slug)
    if manifesto.synthesizer_agent and manifesto.synthesizer_agent not in agentes:
        agentes.append(manifesto.synthesizer_agent)
    return agentes


def _skills_do_lead(grafo: CorpusGraph, manifesto) -> list[str]:
    """Métodos do lead sintético.

    Só a rubrica do quality gate, e apenas quando ela existe como método no corpus. O seed
    dava ao `facilitador` do `opportunity-committee` um `facilitacao-sessao` que NÃO é
    método do corpus — curadoria, não conteúdo, e este script não inventa curadoria.
    """
    rubrica = manifesto.quality_gate_rubric
    if rubrica and any(m.slug == rubrica for m in grafo.methods):
        return [rubrica]
    return []


def planejar(grafo: CorpusGraph, conn: Connection) -> Plano:
    """Plano das três regras, sem escrever nada."""
    plano = Plano()

    manifestos = {m.slug: m for m in grafo.manifests}
    squads = _linhas(conn, models.SquadORM)
    experts = _linhas(conn, models.ExpertORM)

    # ── Regra 1: card `live` órfão → `preview` ──────────────────────────────
    for s in squads:
        if s["deleted"] or s["status"] != "live":
            continue
        engine_slug = (s["engine_slug"] or "").strip()
        if engine_slug not in manifestos:
            plano.desativar.append((s["id"], engine_slug or "(nulo)"))

    # ── Regra 2: manifesto sem card ────────────────────────────────────────
    # A cobertura olha TODAS as linhas, inclusive as soft-deletadas: criar um card novo
    # sobre um `engine_slug` que alguém já apagou seria desfazer a decisão em silêncio.
    cobertos = {(s["engine_slug"] or "").strip() for s in squads}
    ids_existentes = {s["id"] for s in squads}
    apagados = {(s["engine_slug"] or "").strip() for s in squads if s["deleted"]}
    proximo_ordinal = max((s["ordinal"] for s in squads), default=-1) + 1

    skills = _skills_por_agente(grafo)
    tem_lead = any(e["id"] == LEAD_ID and not e["deleted"] for e in experts)

    for slug in sorted(manifestos):
        if slug in cobertos:
            if slug in apagados:
                plano.avisos.append(
                    f"manifesto '{slug}' tem card SOFT-DELETADO — card novo não criado"
                )
            continue
        manifesto = manifestos[slug]
        squad_id = f"squad-{slug}"
        if squad_id in ids_existentes:
            raise SyncError(
                f"o id '{squad_id}' já existe em `squads` com outro engine_slug — "
                f"o manifesto '{slug}' precisa de decisão humana, não de card novo"
            )

        membros: list[dict] = []
        if tem_lead:
            membros.append({
                "expert_id": LEAD_ID,
                "skill_ids": _j(_skills_do_lead(grafo, manifesto)),
                "ordinal": 0,
            })
        else:
            plano.avisos.append(
                f"expert '{LEAD_ID}' ausente da vitrine — card '{squad_id}' sai sem lead"
            )
        for agente in _agentes_do_manifesto(grafo, slug):
            membros.append({
                "expert_id": agente,
                "skill_ids": _j(skills.get(agente, [])),
                "ordinal": len(membros),
            })

        plano.cards.append({
            "squad": {
                "id": squad_id,
                "name": manifesto.name,
                "mission": manifesto.description or None,
                "status": "live",
                "category": None,        # não existe no corpus — curadoria de produto
                "lead_id": LEAD_ID if tem_lead else None,
                "lead_title": manifesto.orchestrator_title,
                "keywords": None,        # idem — a triagem por termo fica pior até curar
                "knowledge_ids": None,   # idem
                "engine_slug": slug,
                "ordinal": proximo_ordinal,
                "deleted": 0,
            },
            "members": membros,
        })
        proximo_ordinal += 1
        ids_existentes.add(squad_id)

    # ── Regra 3: agente sem expert ─────────────────────────────────────────
    por_id = {e["id"]: e for e in experts}
    proximo_ordinal_expert = max((e["ordinal"] for e in experts), default=-1) + 1

    for agente in sorted(grafo.agents, key=lambda a: a.slug):
        atual = por_id.get(agente.slug)
        if atual is not None:
            if atual["deleted"]:
                plano.avisos.append(
                    f"agente '{agente.slug}' tem expert SOFT-DELETADO — linha não recriada"
                )
            continue
        plano.experts.append({
            "id": agente.slug,
            "name": agente.name,
            "role": None,               # `catalog_profiles` cai no rótulo do arquétipo
            "description": agente.description or None,
            "traits": None,
            "kind": _KIND_STAKEHOLDER if agente.archetype == _KIND_STAKEHOLDER else "expert",
            "group": None,
            "recipe_role": None,
            "archetype": agente.archetype,
            "avatar_url": None,         # ausente ⇒ DiceBear determinístico no front
            "knowledge_ids": None,
            "sexo": None,
            "idade": None,
            "tone": None,
            "ordinal": proximo_ordinal_expert,
            "deleted": 0,
        })
        proximo_ordinal_expert += 1

    # ── Regra 4: membros de card existente fora de sincronia ───────────────
    #
    # Depois da regra 3 de propósito: um agente que ENTRA no card pode ser o mesmo que
    # acabou de ganhar linha de vitrine, e a resolução abaixo precisa contá-lo.
    membros_por_card: dict[str, list[dict]] = {}
    for m in _linhas(conn, models.SquadMemberORM):
        membros_por_card.setdefault(m["squad_id"], []).append(m)

    # Quem terá linha utilizável DEPOIS deste plano. Membro que não resolve num expert
    # some do card no front sem erro (`experts.find` → undefined), então ele não pode
    # ser escrito — nem a pretexto de espelhar o manifesto.
    resolviveis = {e["id"] for e in experts if not e["deleted"]}
    resolviveis |= {e["id"] for e in plano.experts}

    for s in squads:
        if s["deleted"] or s["status"] != "live":
            continue
        slug = (s["engine_slug"] or "").strip()
        if slug not in manifestos:
            continue        # órfão: a regra 1 já o manda para `preview`

        atuais = sorted(membros_por_card.get(s["id"], []), key=lambda m: m["ordinal"])
        curados = {m["expert_id"]: m["skill_ids"] for m in atuais}
        ids_atuais = [m["expert_id"] for m in atuais]

        # O lead sai da PRÓPRIA linha, não da constante: qual expert doa avatar e nome ao
        # orquestrador é curadoria de produto, e a regra 2 só decide isso ao criar o card.
        desejados_ids: list[str] = []
        lead = (s["lead_id"] or "").strip()
        if lead:
            desejados_ids.append(lead)
        for agente in _agentes_do_manifesto(grafo, slug):
            if agente not in desejados_ids:
                desejados_ids.append(agente)

        ausentes = [i for i in desejados_ids if i not in resolviveis]
        if ausentes:
            # Card inteiro de fora, não espelho parcial: escrever metade produziria uma
            # composição que não é nem a do banco nem a do manifesto, e apagaria membro
            # por causa de um expert que alguém soft-deletou de propósito.
            plano.avisos.append(
                f"card '{s['id']}': {', '.join(ausentes)} sem expert utilizável na vitrine "
                "— membros NÃO reconciliados"
            )
            continue

        desejados = [
            {
                "expert_id": eid,
                "skill_ids": (
                    curados[eid] if eid in curados
                    else _j(_skills_do_lead(grafo, manifestos[slug])) if eid == lead
                    else _j(skills.get(eid, []))
                ),
                "ordinal": i,
            }
            for i, eid in enumerate(desejados_ids)
        ]

        atual_repr = [(m["expert_id"], m["skill_ids"], m["ordinal"]) for m in atuais]
        desej_repr = [(m["expert_id"], m["skill_ids"], m["ordinal"]) for m in desejados]
        if atual_repr == desej_repr:
            continue

        plano.membros.append({
            "squad_id": s["id"],
            "desejados": desejados,
            "entram": [i for i in desejados_ids if i not in ids_atuais],
            "saem": [i for i in ids_atuais if i not in desejados_ids],
        })

    return plano


# ── Aplicação ───────────────────────────────────────────────────────────────


def aplicar(conn: Connection, plano: Plano) -> None:
    """Escreve o plano: INSERT, um UPDATE de `status` e o DELETE da regra 4.

    Ordem obrigatória: os experts entram ANTES dos membros, senão um card cujo agente
    ainda não tem linha de vitrine nasce com membro que o front não resolve (`experts.find`
    devolve `undefined` e o card some sem erro).

    A regra 4 reescreve a lista inteira (DELETE + INSERT) em vez de calcular o delta linha
    a linha: `squad_members` tem PK própria autoincrementada e ninguém referencia essas
    linhas, então a identidade delas não significa nada — e o espelho precisa acertar
    ORDEM além de conjunto, o que um delta faria em três passos e este faz em um. O
    `skill_ids` curado de quem permanece já vem carregado no plano.
    """
    if plano.experts:
        conn.execute(insert(models.ExpertORM.__table__), plano.experts)

    for card in plano.cards:
        conn.execute(insert(models.SquadORM.__table__), [card["squad"]])
        if card["members"]:
            conn.execute(
                insert(models.SquadMemberORM.__table__),
                [{**m, "squad_id": card["squad"]["id"]} for m in card["members"]],
            )

    membros = models.SquadMemberORM.__table__
    for card in plano.membros:
        conn.execute(delete(membros).where(membros.c.squad_id == card["squad_id"]))
        if card["desejados"]:
            conn.execute(
                insert(membros),
                [{**m, "squad_id": card["squad_id"]} for m in card["desejados"]],
            )

    for squad_id, _ in plano.desativar:
        conn.execute(
            update(models.SquadORM.__table__)
            .where(models.SquadORM.__table__.c.id == squad_id)
            .values(status="preview")
        )


# ── Relatório ───────────────────────────────────────────────────────────────


def relatorio(plano: Plano) -> str:
    linhas = [
        f"{'regra':<34}  itens",
        f"{'1. live órfão → preview':<34}  {len(plano.desativar):>5}",
        f"{'2. card novo (+ membros)':<34}  {len(plano.cards):>5}",
        f"{'3. expert novo':<34}  {len(plano.experts):>5}",
        f"{'4. membros reconciliados':<34}  {len(plano.membros):>5}",
        "",
    ]
    for squad_id, engine_slug in plano.desativar:
        linhas.append(f"  ~ {squad_id}  (engine_slug={engine_slug}, sem manifesto)")
    for card in plano.cards:
        s = card["squad"]
        linhas.append(
            f"  + {s['id']}  '{s['name']}'  engine={s['engine_slug']}  "
            f"{len(card['members'])} membros"
        )
    for e in plano.experts:
        linhas.append(f"  + expert {e['id']}  ({e['archetype']})")
    for card in plano.membros:
        # Quem entrou e quem SAIU, nomeados: um --dry-run que remove membro sem dizer
        # qual é inauditável, e esta é a única remoção que o script emite.
        linhas.append(f"  ~ {card['squad_id']}  {len(card['desejados'])} membros")
        for eid in card["entram"]:
            linhas.append(f"      + {eid}")
        for eid in card["saem"]:
            linhas.append(f"      - {eid}")
        if not card["entram"] and not card["saem"]:
            linhas.append("      (só reordenação)")
    for aviso in plano.avisos:
        linhas.append(f"  ⚠ {aviso}")
    linhas.append("")
    linhas.append(f"total de alterações: {plano.total}")
    return "\n".join(linhas)


# ── CLI ─────────────────────────────────────────────────────────────────────


def build_engine():
    """Engine síncrona do CLI — mesma fonte de URL do Alembic e do ingestor."""
    return create_engine(config.get_settings().sync_database_url)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Reconcilia experts/squads da vitrine com o corpus do crew_data."
    )
    parser.add_argument("--dry-run", action="store_true",
                        help="calcula e imprime o plano sem escrever nada")
    parser.add_argument("--skill-dir", default=config.CREW_SKILL_DIR,
                        help="raiz do corpus (default: CREW_SKILL_DIR)")
    parser.add_argument("--squads-dir", default=config.SQUADS_DIR,
                        help="pasta dos manifestos (default: <app>/crew_data/squads)")
    args = parser.parse_args(argv)

    # Validação ANTES de qualquer acesso de escrita — mesma guarda do ingestor, incluindo
    # a recusa a corpus vazio: aqui um corpus vazio desativaria TODOS os cards live.
    try:
        grafo = load_corpus(args.skill_dir, args.squads_dir)
    except CorpusError as e:
        print(f"corpus inválido — nada foi escrito:\n{e}", file=sys.stderr)
        return 2

    engine = build_engine()
    try:
        if args.dry_run:
            with engine.connect() as conn:
                plano = planejar(grafo, conn)
            print(relatorio(plano))
            print("\n--dry-run: nada foi escrito.")
            return 0

        try:
            # UMA transação: plano e aplicação commitam juntos.
            with engine.begin() as conn:
                plano = planejar(grafo, conn)
                aplicar(conn, plano)
        except Exception as e:  # inclui SyncError — o rollback vale para os dois
            print(f"sincronização falhou — nada foi gravado:\n{e}", file=sys.stderr)
            return 1

        print(relatorio(plano))
        return 0
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
