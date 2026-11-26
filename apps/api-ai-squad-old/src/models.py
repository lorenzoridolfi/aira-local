"""Modelos ORM (SQLAlchemy) — schema dedicado do serviço (default `crew`) no Postgres/RDS.

Espelham 1:1 o schema que o `store.py` mantinha em SQLite (sessions/artifacts/chat),
para a reescrita async preservar a semântica observável. Só este módulo e o `store.py`
conhecem SQLAlchemy.

Decisões de tipo (fidelidade ao SQLite anterior):
- `created` é TEXT (string ISO `datetime.now().isoformat(timespec="seconds")`). Mantido
  como texto: o `ORDER BY created DESC` é lexicográfico sobre ISO e continua correto,
  sem exigir conversão nas leituras. Índice porque é a chave de ordenação.
- Flags 0/1 (`degraded`, `panel_ok`, `panel_total`, `hitl`, `phase_ok`, ...) ficam
  `Integer`, exatamente como no SQLite — o store faz `1 if x else 0` / `bool(...)`.
  Mantê-las inteiras evita reescrever essa lógica.
- Colunas JSON (`models`, `gate_adjustments`, `contributors`, `deliverable_data`) são
  TEXT com (de)serialização manual no store (`json.dumps`/`json.loads`), como antes.
  Migrar para JSONB fica como melhoria futura.
- `artifacts`/`chat` ganham PK sintética `id` (autoincrement) — no SQLite usavam o
  rowid implícito. A ordenação de negócio continua sendo `ordinal`.

O schema vem de `CREW_DB_SCHEMA` (env, obrigatória — sem default) e casa com
`Settings.db_schema`. Lido direto do env (sem `get_settings()`) para o import não
disparar a validação fail-loud da `DATABASE_URL` nem tocar o AWS.

⚠ DUAS CONVENÇÕES DE INTEGRIDADE CONVIVEM NESTE ARQUIVO. As tabelas de sessão e de
catálogo (`sessions`…`squad_edit_grants`) NÃO têm nenhuma chave estrangeira: as relações
são "FK lógico", só um comentário ao lado da coluna (`session_id`, `expert_id`, `lead_id`).
Já o bloco `crew_*` do corpus, no fim do arquivo, tem **FK reais** com `ON DELETE`
explícito. Não presuma a convenção de um bloco ao mexer no outro — e nenhuma FK do bloco
novo aponta para as tabelas antigas, de propósito.
"""

from __future__ import annotations

import os

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    MetaData,
    PrimaryKeyConstraint,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

# Sem default: um schema assumido criaria as tabelas no lugar errado em silêncio, e o
# serviço convive com o `ai_squad` do legado no MESMO banco. Leitura direta (não via
# `config`) porque o `alembic/env.py` também importa este módulo.
SCHEMA = (os.environ.get("CREW_DB_SCHEMA") or "").strip()
if not SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida. Este serviço não assume um schema: ele compartilha o "
        "banco com o api-ai-squad-legacy (schema `ai_squad`) e criar tabelas no schema "
        "errado é silencioso e destrutivo. Defina CREW_DB_SCHEMA (ex.: crew)."
    )


class ORMBase(DeclarativeBase):
    # Todas as tabelas nascem no schema dedicado do serviço.
    metadata = MetaData(schema=SCHEMA)


class SessionORM(ORMBase):
    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(Text, primary_key=True)
    squad: Mapped[str | None] = mapped_column(Text)
    recipe: Mapped[str | None] = mapped_column(Text)
    challenge: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str | None] = mapped_column(Text, index=True)   # find_alive_by_client_key
    error: Mapped[str | None] = mapped_column(Text)
    readout: Mapped[str | None] = mapped_column(Text, default="")
    created: Mapped[str | None] = mapped_column(Text, index=True)  # ORDER BY created DESC

    # Entregável estruturado.
    readout_format: Mapped[str | None] = mapped_column(Text, default="markdown")
    degraded: Mapped[int | None] = mapped_column(Integer, default=0)
    panel_ok: Mapped[int | None] = mapped_column(Integer, default=0)
    panel_total: Mapped[int | None] = mapped_column(Integer, default=0)
    deliverable_data: Mapped[str | None] = mapped_column(Text)     # JSON

    # Estado HITL.
    gate_kind: Mapped[str | None] = mapped_column(Text)
    gate_phase_id: Mapped[str | None] = mapped_column(Text)
    hitl: Mapped[int | None] = mapped_column(Integer, default=0)
    gate_adjustments: Mapped[str | None] = mapped_column(Text)     # JSON {phase_id: texto}

    # Retomada.
    squad_slug: Mapped[str | None] = mapped_column(Text)
    models: Mapped[str | None] = mapped_column(Text)               # JSON — o PEDIDO
    # JSON {"geral": "provider:model", "synth": "provider:model"} — o que de fato rodou,
    # resolvido de config + override. Sem isto não há como provar QUAL modelo produziu um
    # entregável: `models` guarda só o override (quase sempre nulo) e o resto vinha da
    # config do momento, que muda com o secret.
    models_effective: Mapped[str | None] = mapped_column(Text)

    # Idempotência do POST /sessions.
    client_key: Mapped[str | None] = mapped_column(Text, index=True)

    # Tenant DONO da sessão — o escopo de visibilidade (decisão C-1: por tenant, não por
    # usuário; qualquer membro do mesmo cliente lista, lê, renomeia e conversa).
    #
    # `NOT NULL` e **SEM `server_default`** (migration `f6a7b8c9d0e1`). O default existiu
    # por um motivo de uma vez só: ele ERA o backfill do `ADD COLUMN` na `e5f6a7b8c9d0`
    # (decisão C-2), carimbando as linhas existentes com o tenant de bypass. Cumprida essa
    # função, ele virou rede: `create_session` exige `tenant_id` desde então, e o único
    # efeito de manter o default seria transformar um caminho de escrita que esquecesse o
    # campo em vazamento SILENCIOSO para o balde `00000000-…`. Foi exatamente esse o defeito
    # que a api-personas levou 13 dias para enxergar (`project_personas_tenant_na_escrita`).
    # Sem o default, o mesmo esquecimento vira `NotNullViolation` no INSERT.
    #
    # Indexada porque é predicado de TODA leitura escopada (`list_sessions`, `get_session`,
    # `find_alive_by_client_key`).
    #
    # Sem FK: é a convenção deste bloco de tabelas (FK lógico, ver o aviso no topo do
    # arquivo) e `public.users`/`mjv_customer_assignments` são de outro serviço.
    tenant_id: Mapped[str] = mapped_column(Text, nullable=False, index=True)


class ArtifactORM(ORMBase):
    __tablename__ = "artifacts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(Text, index=True)
    ordinal: Mapped[int] = mapped_column(Integer)
    phase_id: Mapped[str | None] = mapped_column(Text)
    name: Mapped[str | None] = mapped_column(Text)
    primitive: Mapped[str | None] = mapped_column(Text)
    text: Mapped[str | None] = mapped_column(Text)
    contributors: Mapped[str | None] = mapped_column(Text)         # JSON list[str]

    # Rastreio de degradação por fase (necessário para a retomada reconstruir o painel).
    contributors_ok: Mapped[int | None] = mapped_column(Integer, default=0)
    contributors_total: Mapped[int | None] = mapped_column(Integer, default=0)
    phase_ok: Mapped[int | None] = mapped_column(Integer, default=1)


class ChatORM(ORMBase):
    __tablename__ = "chat"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[str] = mapped_column(Text, index=True)
    ordinal: Mapped[int] = mapped_column(Integer)
    role: Mapped[str | None] = mapped_column(Text)
    text: Mapped[str | None] = mapped_column(Text)


# ── Catálogo (aira-squad-catalog-backend) ────────────────────────────────────
# Persistência dos catálogos que o front mantinha em mock (Experts, Squads e
# satélites de triagem/sugestão/permissão). Mesmas convenções de tipo das tabelas
# acima: flags 0/1 em Integer; JSON em Text (o store faz json.dumps/loads); ids de
# negócio (slug) em Text; ordem de exibição em `ordinal`; `deleted` para soft-delete.


class ExpertORM(ORMBase):
    __tablename__ = "experts"

    id: Mapped[str] = mapped_column(Text, primary_key=True)          # slug
    name: Mapped[str | None] = mapped_column(Text)                   # = a expertise
    role: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    traits: Mapped[str | None] = mapped_column(Text)                 # JSON list[str]
    kind: Mapped[str | None] = mapped_column(Text)                   # expert|stakeholder (None⇒expert)
    group: Mapped[str | None] = mapped_column(Text)                  # Design/Pesquisa/...
    recipe_role: Mapped[str | None] = mapped_column(Text)
    archetype: Mapped[str | None] = mapped_column(Text)
    avatar_url: Mapped[str | None] = mapped_column(Text)
    knowledge_ids: Mapped[str | None] = mapped_column(Text)          # JSON list[str] (opaco)
    sexo: Mapped[str | None] = mapped_column(Text)
    idade: Mapped[int | None] = mapped_column(Integer)
    tone: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer, index=True)        # ordem no catálogo
    deleted: Mapped[int | None] = mapped_column(Integer, default=0)


class ExpertSkillORM(ORMBase):
    __tablename__ = "expert_skills"

    # Identidade COMPOSTA: o id da skill é único só DENTRO do expert (o mesmo id de
    # skill — ex.: "causes-diagram" — reaparece em experts diferentes). PK (expert_id, id),
    # com expert_id à esquerda para cobrir o filtro `WHERE expert_id = …`.
    expert_id: Mapped[str] = mapped_column(Text, primary_key=True)   # FK lógico → experts.id
    id: Mapped[str] = mapped_column(Text, primary_key=True)          # id da skill (escopado ao expert)
    name: Mapped[str | None] = mapped_column(Text)
    description: Mapped[str | None] = mapped_column(Text)
    icon: Mapped[str | None] = mapped_column(Text)                   # SkillIconKey
    aira_native: Mapped[int | None] = mapped_column(Integer, default=0)
    files: Mapped[str | None] = mapped_column(Text)                  # JSON list[str]
    folders: Mapped[str | None] = mapped_column(Text)               # JSON list[{name, files[]}]
    ordinal: Mapped[int] = mapped_column(Integer)                    # ordem dentro do expert


class SquadORM(ORMBase):
    __tablename__ = "squads"

    id: Mapped[str] = mapped_column(Text, primary_key=True)          # id do hub
    name: Mapped[str | None] = mapped_column(Text)
    mission: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str | None] = mapped_column(Text, default="live")  # live|preview
    category: Mapped[str | None] = mapped_column(Text)
    lead_id: Mapped[str | None] = mapped_column(Text)               # FK lógico → experts.id
    lead_title: Mapped[str | None] = mapped_column(Text)
    keywords: Mapped[str | None] = mapped_column(Text)              # JSON list[str] (triagem)
    knowledge_ids: Mapped[str | None] = mapped_column(Text)         # JSON list[str] (opaco)
    engine_slug: Mapped[str | None] = mapped_column(Text)          # receita/time do motor
    ordinal: Mapped[int] = mapped_column(Integer, index=True)
    deleted: Mapped[int | None] = mapped_column(Integer, default=0)


class SquadMemberORM(ORMBase):
    __tablename__ = "squad_members"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    squad_id: Mapped[str] = mapped_column(Text, index=True)         # FK lógico → squads.id
    expert_id: Mapped[str] = mapped_column(Text)                    # FK lógico → experts.id
    skill_ids: Mapped[str | None] = mapped_column(Text)             # JSON list[str]
    ordinal: Mapped[int] = mapped_column(Integer)                   # ordem de exibição


class SquadSuggestionORM(ORMBase):
    __tablename__ = "squad_suggestions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    squad_id: Mapped[str | None] = mapped_column(Text)             # FK lógico → squads.id
    message: Mapped[str | None] = mapped_column(Text)
    active: Mapped[int | None] = mapped_column(Integer, default=1)  # endpoint devolve a 1ª ativa


class TriageScriptLineORM(ORMBase):
    __tablename__ = "triage_script_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    phase: Mapped[str] = mapped_column(Text, index=True)           # analysis|match|finalize|checkpoint
    ordinal: Mapped[int] = mapped_column(Integer)                  # ordem dentro da fase
    template: Mapped[str | None] = mapped_column(Text)            # com placeholders {prompt}/{squad}


class SquadEditGrantORM(ORMBase):
    __tablename__ = "squad_edit_grants"

    user_sub: Mapped[str] = mapped_column(Text, primary_key=True)  # identidade (x-user-sub)
    granted: Mapped[int | None] = mapped_column(Integer, default=0)


# ── Corpus (crew-data-corpus-entidades) ──────────────────────────────────────
# O framework conceitual de `crew_data/` + `crew_data/squads/` como tabelas: agentes,
# receitas, métodos, dossiês, artefatos visuais, manifestos e os bindings entre eles.
#
# ⚠ CONVENÇÃO DIFERENTE DAS TABELAS ACIMA: este bloco tem **chaves estrangeiras reais**.
# As 10 tabelas anteriores usam "FK lógico" — só um comentário ao lado da coluna
# (`expert_id`, `squad_id`, `lead_id`). Aqui a integridade é do banco: o corpus é um grafo
# e uma referência quebrada hoje só aparece no meio de uma sessão, depois de gastar LLM.
# Nenhuma FK deste bloco aponta para as tabelas acima — elas ficam intactas.
#
# Duas PKs usam `ordinal` porque a chave "natural" NÃO é única no corpus real:
# `crew_agent_dossiers` (4 agentes repetem o mesmo dossiê em linhas com agrupamentos e
# propósitos diferentes) e `crew_squad_manifest_members` (`panelist` ×3 num manifesto).
#
# Listas continuam JSON em Text quando NÃO são referências (`sources`, `modes`,
# `participants`, `tasks`, `rounds`, `slots`, `posture`); quando são, viram tabela de
# junção (`crew_agent_tensions`, `crew_agent_methods`, `crew_agent_dossiers`).


def _fk(alvo: str, *, name: str, ondelete: str) -> ForeignKey:
    """FK para uma tabela do MESMO schema. Nome explícito: gerado pelo banco não é
    previsível e inviabiliza alterar/derrubar a constraint numa migration futura."""
    return ForeignKey(f"{SCHEMA}.{alvo}", name=name, ondelete=ondelete)


# Alvos de FK, um por tabela-pai. Constante e não literal porque este serviço tem FK
# REAIS (14 tabelas `crew_*`), rompendo a convenção "FK lógico" do resto do monorepo:
# um alvo trocado por copy-paste não quebra teste unitário — aparece na migration, no
# ambiente.
FK_AGENTE = "crew_agents.slug"
FK_DOSSIE = "crew_dossiers.slug"
FK_RECEITA = "crew_recipes.slug"


class CrewVisualArtifactORM(ORMBase):
    __tablename__ = "crew_visual_artifacts"

    # PK é o `path` (não o filename): é EXATAMENTE a string que `visual-artifact:` e
    # `readout-template:` guardam, então a FK casa sem transformação.
    path: Mapped[str] = mapped_column(Text, primary_key=True)
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(Text, nullable=False)   # method|readout|partial
    html: Mapped[str] = mapped_column(Text, nullable=False)
    context_schema: Mapped[str | None] = mapped_column(Text)      # JSON — só os 7 readouts
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("path", name="pk_crew_visual_artifacts"),
        CheckConstraint(
            "category IN ('method', 'readout', 'partial')",
            name="ck_crew_visual_artifacts_category",
        ),
    )


class CrewAgentORM(ORMBase):
    __tablename__ = "crew_agents"

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    archetype: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # ⚠ SENSÍVEL: identificador de modelo de LLM. Nunca serializar para o cliente —
    # `/squad/*` está exposto sem autenticação.
    model: Mapped[str | None] = mapped_column(Text)
    # `methods:`/`dossiers:`/`datasets:` do frontmatter são BOOLEANOS (a lista real vem
    # das tabelas de prosa). 0/1 em Integer, como as flags das tabelas acima.
    uses_methods: Mapped[int | None] = mapped_column(Integer, default=0)
    uses_dossiers: Mapped[int | None] = mapped_column(Integer, default=0)
    uses_datasets: Mapped[int | None] = mapped_column(Integer, default=0)
    default_knowledge: Mapped[str | None] = mapped_column(Text)   # JSON list[str]
    # ⚠ SENSÍVEL: o corpo do markdown vira o system prompt do spawn.
    persona: Mapped[str | None] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("slug", name="pk_crew_agents"),
        CheckConstraint(
            "archetype IN ('expert', 'thinking-lens', 'stakeholder', 'evaluator', "
            "'synthesizer')",
            name="ck_crew_agents_archetype",
        ),
    )


class CrewMethodORM(ORMBase):
    __tablename__ = "crew_methods"

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    kind: Mapped[str] = mapped_column(Text, nullable=False)       # technique|framework|rubric
    description: Mapped[str | None] = mapped_column(Text)
    sources: Mapped[str | None] = mapped_column(Text)             # JSON list[str]
    # `visual-artifact: none` (11 dos 42) grava NULL: a string literal violaria a FK.
    visual_artifact_path: Mapped[str | None] = mapped_column(
        Text,
        _fk("crew_visual_artifacts.path", name="fk_crew_methods_visual_artifact_path",
            ondelete="RESTRICT"),
    )
    modes: Mapped[str | None] = mapped_column(Text)               # JSON list[str]
    body: Mapped[str | None] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("slug", name="pk_crew_methods"),
        CheckConstraint(
            "kind IN ('technique', 'framework', 'rubric')", name="ck_crew_methods_kind"
        ),
        Index(f"ix_{SCHEMA}_crew_methods_visual_artifact_path", "visual_artifact_path"),
    )


class CrewDossierORM(ORMBase):
    __tablename__ = "crew_dossiers"

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    sources: Mapped[str | None] = mapped_column(Text)             # JSON list[str]
    index_body: Mapped[str | None] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (PrimaryKeyConstraint("slug", name="pk_crew_dossiers"),)


class CrewDossierSliceORM(ORMBase):
    __tablename__ = "crew_dossier_slices"

    dossier_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_DOSSIE, name="fk_crew_dossier_slices_dossier_slug",
            ondelete="CASCADE"),
        primary_key=True,
    )
    slice: Mapped[str] = mapped_column(Text, primary_key=True)
    filename: Mapped[str] = mapped_column(Text, nullable=False)
    sources: Mapped[str | None] = mapped_column(Text)             # JSON list[str]
    body: Mapped[str | None] = mapped_column(Text)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("dossier_slug", "slice", name="pk_crew_dossier_slices"),
    )


class CrewRecipeORM(ORMBase):
    __tablename__ = "crew_recipes"

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    backbone: Mapped[str | None] = mapped_column(Text)
    readout_template: Mapped[str | None] = mapped_column(
        Text,
        _fk("crew_visual_artifacts.path", name="fk_crew_recipes_readout_template",
            ondelete="RESTRICT"),
    )
    body: Mapped[str | None] = mapped_column(Text)
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("slug", name="pk_crew_recipes"),
        Index(f"ix_{SCHEMA}_crew_recipes_readout_template", "readout_template"),
    )


class CrewRecipeRoleORM(ORMBase):
    __tablename__ = "crew_recipe_roles"

    recipe_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_RECEITA, name="fk_crew_recipe_roles_recipe_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    role_id: Mapped[str] = mapped_column(Text, primary_key=True)
    archetype: Mapped[str | None] = mapped_column(Text)
    hint: Mapped[str | None] = mapped_column(Text)
    # Nullable de propósito: só 3 dos 34 papéis declaram cardinalidade. `0` mentiria.
    min_count: Mapped[int | None] = mapped_column(Integer)
    max_count: Mapped[int | None] = mapped_column(Integer)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("recipe_slug", "role_id", name="pk_crew_recipe_roles"),
    )


class CrewRecipePhaseORM(ORMBase):
    __tablename__ = "crew_recipe_phases"

    recipe_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_RECEITA, name="fk_crew_recipe_phases_recipe_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    # Text porque o `engine/loader.py` já estringifica (`str(p["id"])`) — preserva a
    # semântica do motor, mesmo o YAML trazendo inteiro.
    phase_id: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str | None] = mapped_column(Text)
    primitive: Mapped[str | None] = mapped_column(Text)
    participants: Mapped[str | None] = mapped_column(Text)        # JSON list[str]
    tasks: Mapped[str | None] = mapped_column(Text)               # JSON {papel: tarefa}
    rounds: Mapped[str | None] = mapped_column(Text)              # JSON list[str]
    # `slots` existe em 1 fase e o motor NÃO tem o campo — descarta em silêncio. Aqui não.
    slots: Mapped[str | None] = mapped_column(Text)               # JSON {papel: papel}
    artifact: Mapped[str | None] = mapped_column(Text)
    variant: Mapped[str | None] = mapped_column(Text)
    gate: Mapped[str | None] = mapped_column(Text)
    hitl: Mapped[int | None] = mapped_column(Integer, default=0)
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("recipe_slug", "phase_id", name="pk_crew_recipe_phases"),
    )


class CrewAgentTensionORM(ORMBase):
    __tablename__ = "crew_agent_tensions"

    agent_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_agent_tensions_agent_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    tension_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_agent_tensions_tension_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("agent_slug", "tension_slug", name="pk_crew_agent_tensions"),
        # A FK auto-referencial aceitaria a linha; tensão consigo mesmo não é tensão.
        CheckConstraint("agent_slug <> tension_slug", name="ck_crew_agent_tensions_no_self"),
        Index(f"ix_{SCHEMA}_crew_agent_tensions_tension_slug", "tension_slug"),
    )


class CrewAgentMethodORM(ORMBase):
    __tablename__ = "crew_agent_methods"

    agent_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_agent_methods_agent_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    # RESTRICT: apagar um método ainda usado por um agente tem de FALHAR, não sumir com o
    # instrumento em cascata.
    method_slug: Mapped[str] = mapped_column(
        Text,
        _fk("crew_methods.slug", name="fk_crew_agent_methods_method_slug", ondelete="RESTRICT"),
        primary_key=True,
    )
    purpose: Mapped[str | None] = mapped_column(Text)
    modes: Mapped[str | None] = mapped_column(Text)               # JSON list[str]
    ordinal: Mapped[int] = mapped_column(Integer, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("agent_slug", "method_slug", name="pk_crew_agent_methods"),
        Index(f"ix_{SCHEMA}_crew_agent_methods_method_slug", "method_slug"),
    )


class CrewAgentDossierORM(ORMBase):
    __tablename__ = "crew_agent_dossiers"

    agent_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_agent_dossiers_agent_slug", ondelete="CASCADE"),
        primary_key=True,
    )
    # `ordinal` na PK, NÃO `dossier_slug`: 4 agentes declaram o mesmo dossiê em 2-3 linhas,
    # cada uma com um grupo de arquivos e um propósito distintos (11 linhas / 6 pares).
    ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)
    dossier_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_DOSSIE, name="fk_crew_agent_dossiers_dossier_slug",
            ondelete="RESTRICT"),
        nullable=False,
    )
    files: Mapped[str | None] = mapped_column(Text)               # JSON list[str]
    purpose: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        PrimaryKeyConstraint("agent_slug", "ordinal", name="pk_crew_agent_dossiers"),
        Index(f"ix_{SCHEMA}_crew_agent_dossiers_dossier_slug", "dossier_slug"),
    )


class CrewSquadManifestORM(ORMBase):
    __tablename__ = "crew_squad_manifests"

    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text, nullable=False)
    recipe_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_RECEITA, name="fk_crew_squad_manifests_recipe_slug",
            ondelete="RESTRICT"),
        nullable=False,
    )
    description: Mapped[str | None] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(Text, default="pt-BR")
    orchestrator_title: Mapped[str | None] = mapped_column(Text)
    # Papel interno de consolidação — é um slug de AGENTE, não um papel da receita.
    synthesizer_agent: Mapped[str | None] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_squad_manifests_synthesizer_agent",
            ondelete="RESTRICT"),
    )
    quality_gate_enabled: Mapped[int | None] = mapped_column(Integer, default=0)
    # Rubrica de domínio: método com `kind: rubric`.
    quality_gate_rubric: Mapped[str | None] = mapped_column(
        Text,
        _fk("crew_methods.slug", name="fk_crew_squad_manifests_quality_gate_rubric",
            ondelete="RESTRICT"),
    )
    context: Mapped[str | None] = mapped_column(Text)
    posture: Mapped[str | None] = mapped_column(Text)             # JSON list[str]
    source_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(Text, nullable=False)

    __table_args__ = (
        PrimaryKeyConstraint("slug", name="pk_crew_squad_manifests"),
        # Logicamente redundante (slug já é PK), FISICAMENTE necessário: é o alvo da FK
        # composta vinda de `crew_squad_manifest_members`, e o Postgres exige que o alvo
        # de uma FK tenha índice único sobre exatamente aquelas colunas.
        UniqueConstraint("slug", "recipe_slug", name="uq_crew_squad_manifests_slug_recipe_slug"),
        Index(f"ix_{SCHEMA}_crew_squad_manifests_recipe_slug", "recipe_slug"),
        Index(f"ix_{SCHEMA}_crew_squad_manifests_synthesizer_agent", "synthesizer_agent"),
        Index(f"ix_{SCHEMA}_crew_squad_manifests_quality_gate_rubric", "quality_gate_rubric"),
    )


class CrewSquadManifestMemberORM(ORMBase):
    __tablename__ = "crew_squad_manifest_members"

    manifest_slug: Mapped[str] = mapped_column(Text, primary_key=True)
    # `ordinal` na PK: o mesmo papel se repete num manifesto (`panelist` ×3).
    ordinal: Mapped[int] = mapped_column(Integer, primary_key=True)
    # Denormalizado de propósito: é a metade esquerda da FK composta para
    # `crew_recipe_roles`, que torna IMPOSSÍVEL plugar um agente num papel que a receita
    # não tem — hoje esse erro só aparece no meio de uma sessão.
    recipe_slug: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(Text, nullable=False)
    agent_slug: Mapped[str] = mapped_column(
        Text,
        _fk(FK_AGENTE, name="fk_crew_squad_manifest_members_agent_slug",
            ondelete="RESTRICT"),
        nullable=False,
    )
    dossier_slug: Mapped[str | None] = mapped_column(
        Text,
        _fk(FK_DOSSIE, name="fk_crew_squad_manifest_members_dossier_slug",
            ondelete="RESTRICT"),
    )

    __table_args__ = (
        PrimaryKeyConstraint("manifest_slug", "ordinal", name="pk_crew_squad_manifest_members"),
        # Carrega o vínculo com o manifesto E garante que `recipe_slug` do membro é o
        # mesmo do manifesto. Por isso não há FK simples para `manifest_slug`.
        ForeignKeyConstraint(
            ["manifest_slug", "recipe_slug"],
            [f"{SCHEMA}.crew_squad_manifests.slug", f"{SCHEMA}.crew_squad_manifests.recipe_slug"],
            name="fk_crew_squad_manifest_members_manifest_slug_recipe_slug",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["recipe_slug", "role"],
            [f"{SCHEMA}.crew_recipe_roles.recipe_slug", f"{SCHEMA}.crew_recipe_roles.role_id"],
            name="fk_crew_squad_manifest_members_recipe_slug_role",
            ondelete="RESTRICT",
        ),
        Index(f"ix_{SCHEMA}_crew_squad_manifest_members_agent_slug", "agent_slug"),
        Index(f"ix_{SCHEMA}_crew_squad_manifest_members_dossier_slug", "dossier_slug"),
        Index(f"ix_{SCHEMA}_crew_squad_manifest_members_recipe_slug_role", "recipe_slug", "role"),
    )


class CrewIngestRunORM(ORMBase):
    __tablename__ = "crew_ingest_runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    started: Mapped[str] = mapped_column(Text, nullable=False)
    finished: Mapped[str | None] = mapped_column(Text)
    source_dir: Mapped[str] = mapped_column(Text, nullable=False)
    squads_dir: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)      # ok|error
    error: Mapped[str | None] = mapped_column(Text)
    totals: Mapped[str | None] = mapped_column(Text)               # JSON {familia: n}
    corpus_hash: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (PrimaryKeyConstraint("id", name="pk_crew_ingest_runs"),)
