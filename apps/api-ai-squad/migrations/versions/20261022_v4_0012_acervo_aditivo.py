"""acervo conforme o vault, onda A (aditiva): assento, linha de dossiê, fonte, fase e squad

Spec ``.specs/features/acervo-modelo-de-dados-vault`` (design §Onda A, D-1..D-9). Tudo é
ADITIVO: as colunas e tabelas antigas ficam, e o writer grava os dois lados até a onda C.

Tabelas novas (próprias, em ``OWN_TABLES``):

- ``squad_seat``: o assento ``(squad_version_id, ordinal)`` absorve o papel (D-9). Agente
  nulo é a vaga do rascunho; ``archetype``/``focus`` vêm do papel; ``legacy_role_id`` é a
  ponte até a onda C.
- ``squad_phase_seat``: quem do elenco senta na fase (D-2), com as flags
  ``participants_all``/``includes_synthesizer`` em ``squad_phase``.
- ``expert_dossier_line`` e ``expert_dossier_line_slice``: a linha de ``## Seus dossiês``
  (dossiê + propósito + N arquivos, identidade ``(expert_version_id, ordinal)``, D-7).
- ``expert_tension``: a aresta N:N das tensões.
- ``orch_run_pin``: as versões de agente/método/dossiê que o run usou (D-1).

Colunas novas: ``sources_v2`` (a ``Fonte`` estruturada) em dossiê, recorte e método;
``gera``/``human_validation`` no método; leitura, contrato, participação e saída na fase;
entregável, verificação e linhagem no squad.

Absorve a ``v4_0011_expert_dossier_ordinal``, que se perdeu antes do commit: a coluna
``ordinal`` de ``expert_dossier``/``expert_dossier_slice`` é criada só se faltar e serve
apenas para ordenar o backfill das linhas.

Backfill, sempre espelhando o motor de hoje:

- participante ``p`` da fase senta o assento cujo agente tem slug ``p`` OU cujo papel é ``p``
  (``session_plan.seat_in_phase``); ``all`` liga ``participants_all``; ``synthesizer`` liga
  ``includes_synthesizer`` e também senta o papel homônimo, como o motor faz. Participante
  sem destino aborta a migration com a lista;
- linha de dossiê: uma por ``(agente, dossiê, propósito)``; dossiê declarado sem arquivo vira
  linha de zero arquivos (= o dossiê inteiro);
- ``hitl``: ``nunca`` → ``none``, ``manual`` → ``gate``, ``sempre`` → ``gate`` +
  ``gate_required``; ``gate`` → ``checkpoint``; ``budget`` → ``budget_words``;
- ``quality_gate``: ``NULL`` quando o squad não liga nem nomeia juiz nem rubrica; senão o
  bloco com a rubrica de ``squad_method``.

Os ``UPDATE`` em tabela de versão desligam o trigger de imutabilidade (INV-10) só durante o
backfill, como na ``v4_0007``: a conversão é sem perda e o conteúdo da versão não muda.

``downgrade``: tira tabelas e colunas novas. Nada se perde, porque as antigas continuam
gravadas (dual-write).

Revision ID: v4_0012_acervo_aditivo
Revises: v4_0010_knowledge_corpus
Create Date: 2026-10-22
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.engine import Connection

revision: str = "v4_0012_acervo_aditivo"
down_revision: str | None = "v4_0010_knowledge_corpus"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

S = "ai_crew"
IMMUTABILITY_FUNCTION = "recusa_alterar_publicada"

ARCHETYPES = "'expert', 'thinking-lens', 'stakeholder', 'evaluator', 'synthesizer'"

# ── tabelas novas ────────────────────────────────────────────────────────────

_CREATE = (
    f"""CREATE TABLE {S}.squad_seat (
    squad_version_id bigint NOT NULL,
    ordinal integer NOT NULL,
    expert_id bigint,
    archetype text,
    focus text,
    dossier_id bigint,
    sustain text,
    legacy_role_id text,
    CONSTRAINT pk_squad_seat PRIMARY KEY (squad_version_id, ordinal),
    CONSTRAINT ck_squad_seat_ordinal CHECK (ordinal >= 0),
    CONSTRAINT ck_squad_seat_archetype CHECK (archetype IS NULL OR archetype IN ({ARCHETYPES})),
    CONSTRAINT ck_squad_seat_sustain
        CHECK (sustain IS NULL OR sustain IN ('low', 'medium', 'high')),
    CONSTRAINT fk_squad_seat_squad_version_id_squad_version FOREIGN KEY (squad_version_id)
        REFERENCES {S}.squad_version (id) ON DELETE CASCADE,
    CONSTRAINT fk_squad_seat_expert_id_expert FOREIGN KEY (expert_id)
        REFERENCES {S}.expert (id) ON DELETE RESTRICT,
    CONSTRAINT fk_squad_seat_dossier_id_dossier FOREIGN KEY (dossier_id)
        REFERENCES {S}.dossier (id) ON DELETE RESTRICT
)""",
    f"CREATE INDEX ix_squad_seat_expert_id ON {S}.squad_seat (expert_id)",
    f"""CREATE TABLE {S}.squad_phase_seat (
    squad_version_id bigint NOT NULL,
    phase_id text NOT NULL,
    seat_ordinal integer NOT NULL,
    CONSTRAINT pk_squad_phase_seat PRIMARY KEY (squad_version_id, phase_id, seat_ordinal),
    CONSTRAINT fk_squad_phase_seat_squad_version_id_squad_phase
        FOREIGN KEY (squad_version_id, phase_id)
        REFERENCES {S}.squad_phase (squad_version_id, phase_id) ON DELETE CASCADE,
    CONSTRAINT fk_squad_phase_seat_squad_version_id_squad_seat
        FOREIGN KEY (squad_version_id, seat_ordinal)
        REFERENCES {S}.squad_seat (squad_version_id, ordinal) ON DELETE CASCADE
)""",
    f"""CREATE TABLE {S}.expert_dossier_line (
    expert_version_id bigint NOT NULL,
    ordinal integer NOT NULL,
    dossier_id bigint NOT NULL,
    purpose text DEFAULT '' NOT NULL,
    CONSTRAINT pk_expert_dossier_line PRIMARY KEY (expert_version_id, ordinal),
    CONSTRAINT ck_expert_dossier_line_ordinal CHECK (ordinal >= 0),
    CONSTRAINT fk_expert_dossier_line_expert_version_id_expert_version
        FOREIGN KEY (expert_version_id) REFERENCES {S}.expert_version (id) ON DELETE CASCADE,
    CONSTRAINT fk_expert_dossier_line_dossier_id_dossier
        FOREIGN KEY (dossier_id) REFERENCES {S}.dossier (id) ON DELETE RESTRICT
)""",
    f"""CREATE TABLE {S}.expert_dossier_line_slice (
    expert_version_id bigint NOT NULL,
    line_ordinal integer NOT NULL,
    dossier_slice_id bigint NOT NULL,
    ordinal integer NOT NULL,
    CONSTRAINT pk_expert_dossier_line_slice
        PRIMARY KEY (expert_version_id, line_ordinal, dossier_slice_id),
    CONSTRAINT ck_expert_dossier_line_slice_ordinal CHECK (ordinal >= 0),
    CONSTRAINT fk_expert_dossier_line_slice_expert_version_id_expert_dossier_line
        FOREIGN KEY (expert_version_id, line_ordinal)
        REFERENCES {S}.expert_dossier_line (expert_version_id, ordinal) ON DELETE CASCADE,
    CONSTRAINT fk_expert_dossier_line_slice_dossier_slice_id_dossier_slice
        FOREIGN KEY (dossier_slice_id) REFERENCES {S}.dossier_slice (id) ON DELETE RESTRICT
)""",
    f"""CREATE TABLE {S}.expert_tension (
    expert_version_id bigint NOT NULL,
    other_expert_id bigint NOT NULL,
    CONSTRAINT pk_expert_tension PRIMARY KEY (expert_version_id, other_expert_id),
    CONSTRAINT fk_expert_tension_expert_version_id_expert_version
        FOREIGN KEY (expert_version_id) REFERENCES {S}.expert_version (id) ON DELETE CASCADE,
    CONSTRAINT fk_expert_tension_other_expert_id_expert
        FOREIGN KEY (other_expert_id) REFERENCES {S}.expert (id) ON DELETE RESTRICT
)""",
    f"""CREATE TABLE {S}.orch_run_pin (
    run_id uuid NOT NULL,
    kind text NOT NULL,
    version_id bigint NOT NULL,
    CONSTRAINT pk_orch_run_pin PRIMARY KEY (run_id, kind, version_id),
    CONSTRAINT ck_orch_run_pin_kind
        CHECK (kind IN ('expert', 'method', 'dossier', 'dossier_slice')),
    CONSTRAINT fk_orch_run_pin_run_id_orch_run
        FOREIGN KEY (run_id) REFERENCES {S}.orch_run (id) ON DELETE CASCADE
)""",
)

_NEW_TABLES = (
    "orch_run_pin",
    "expert_tension",
    "expert_dossier_line_slice",
    "expert_dossier_line",
    "squad_phase_seat",
    "squad_seat",
)

# ── colunas novas em tabelas existentes ──────────────────────────────────────

_SOURCES_TABLES = ("dossier_version", "dossier_slice_version", "method_version")

_ALTER = (
    *(
        f"ALTER TABLE {S}.{t} ADD COLUMN sources_v2 jsonb DEFAULT '[]'::jsonb NOT NULL, "
        f"ADD CONSTRAINT ck_{t}_sources_v2 CHECK (jsonb_typeof(sources_v2) = 'array')"
        for t in _SOURCES_TABLES
    ),
    f"""ALTER TABLE {S}.method_version
    ADD COLUMN gera text[] DEFAULT '{{}}'::text[] NOT NULL,
    ADD COLUMN human_validation jsonb,
    ADD CONSTRAINT ck_method_version_human_validation CHECK (
        human_validation IS NULL
        OR human_validation->>'grau' IN ('sugerida', 'obrigatoria'))""",
    f"""ALTER TABLE {S}.squad_phase
    ADD COLUMN participants_all boolean DEFAULT false NOT NULL,
    ADD COLUMN includes_synthesizer boolean DEFAULT false NOT NULL,
    ADD COLUMN inject_dossier integer,
    ADD COLUMN inject_record integer,
    ADD COLUMN inject_direct integer,
    ADD COLUMN inject_prior text[],
    ADD COLUMN inject_lens jsonb,
    ADD COLUMN units jsonb,
    ADD COLUMN unit_label jsonb,
    ADD COLUMN units_from text,
    ADD COLUMN budget_words integer,
    ADD COLUMN per_unit jsonb,
    ADD COLUMN phase_level text[] DEFAULT '{{}}'::text[] NOT NULL,
    ADD COLUMN field_notes jsonb DEFAULT '{{}}'::jsonb NOT NULL,
    ADD COLUMN example jsonb,
    ADD COLUMN participation text,
    ADD COLUMN checkpoint text,
    ADD COLUMN gate_required boolean DEFAULT false NOT NULL,
    ADD COLUMN deliverable_blocks jsonb,
    ADD COLUMN rationale jsonb DEFAULT '{{}}'::jsonb NOT NULL,
    ADD COLUMN copied_from text,
    ADD CONSTRAINT ck_squad_phase_inject_nonneg CHECK (
        coalesce(inject_dossier, 0) >= 0 AND coalesce(inject_record, 0) >= 0
        AND coalesce(inject_direct, 0) >= 0 AND coalesce(budget_words, 0) >= 0),
    ADD CONSTRAINT ck_squad_phase_units_from CHECK (units_from IS NULL OR units_from = 'prior'),
    ADD CONSTRAINT ck_squad_phase_participation CHECK (participation IS NULL
        OR participation IN ('none', 'observe', 'gate', 'contribute', 'collaborate'))""",
    f"""ALTER TABLE {S}.squad_version
    ADD COLUMN deliverable_modules text[] DEFAULT '{{}}'::text[] NOT NULL,
    ADD COLUMN deliverable_format text DEFAULT 'tela' NOT NULL,
    ADD COLUMN quality_gate jsonb,
    ADD COLUMN copied_from text,
    ADD CONSTRAINT ck_squad_version_deliverable_format
        CHECK (deliverable_format IN ('tela', 'documento', 'impressao', 'markdown')),
    ADD CONSTRAINT ck_squad_version_quality_gate
        CHECK (quality_gate IS NULL OR jsonb_typeof(quality_gate) = 'object')""",
)

_ABSORB_0011 = (
    f"ALTER TABLE {S}.expert_dossier ADD COLUMN IF NOT EXISTS ordinal integer DEFAULT 0 NOT NULL",
    f"ALTER TABLE {S}.expert_dossier_slice "
    "ADD COLUMN IF NOT EXISTS ordinal integer DEFAULT 0 NOT NULL",
)

_DROP_COLUMNS = (
    *(
        f"ALTER TABLE {S}.{t} DROP CONSTRAINT IF EXISTS ck_{t}_sources_v2, "
        "DROP COLUMN IF EXISTS sources_v2"
        for t in _SOURCES_TABLES
    ),
    f"""ALTER TABLE {S}.method_version
    DROP CONSTRAINT IF EXISTS ck_method_version_human_validation,
    DROP COLUMN IF EXISTS gera, DROP COLUMN IF EXISTS human_validation""",
    f"""ALTER TABLE {S}.squad_phase
    DROP CONSTRAINT IF EXISTS ck_squad_phase_inject_nonneg,
    DROP CONSTRAINT IF EXISTS ck_squad_phase_units_from,
    DROP CONSTRAINT IF EXISTS ck_squad_phase_participation,
    """
    + ", ".join(
        f"DROP COLUMN IF EXISTS {c}"
        for c in (
            "participants_all",
            "includes_synthesizer",
            "inject_dossier",
            "inject_record",
            "inject_direct",
            "inject_prior",
            "inject_lens",
            "units",
            "unit_label",
            "units_from",
            "budget_words",
            "per_unit",
            "phase_level",
            "field_notes",
            "example",
            "participation",
            "checkpoint",
            "gate_required",
            "deliverable_blocks",
            "rationale",
            "copied_from",
        )
    ),
    f"""ALTER TABLE {S}.squad_version
    DROP CONSTRAINT IF EXISTS ck_squad_version_deliverable_format,
    DROP CONSTRAINT IF EXISTS ck_squad_version_quality_gate,
    DROP COLUMN IF EXISTS deliverable_modules, DROP COLUMN IF EXISTS deliverable_format,
    DROP COLUMN IF EXISTS quality_gate, DROP COLUMN IF EXISTS copied_from""",
    f"ALTER TABLE {S}.expert_dossier DROP COLUMN IF EXISTS ordinal",
    f"ALTER TABLE {S}.expert_dossier_slice DROP COLUMN IF EXISTS ordinal",
)

# Os vocabulários fechados que o v3 ainda aceita como texto livre (``modes`` do método,
# ``consolidate`` da fase) NÃO ganham CHECK aqui: a onda A não muda contrato. Entram na
# onda B, junto da validação no domínio, para a API responder 422 e não 500.

# ── backfill ─────────────────────────────────────────────────────────────────

_BACKFILL_SOURCES = tuple(
    f"UPDATE {S}.{t} SET sources_v2 = COALESCE("  # noqa: S608
    "(SELECT jsonb_agg(jsonb_build_object('ref', s) ORDER BY n) "
    "FROM unnest(sources) WITH ORDINALITY AS u(s, n)), '[]'::jsonb) "
    "WHERE cardinality(sources) > 0"
    for t in _SOURCES_TABLES
)

# Um assento por membro, e um assento vazio por papel sem membro, na ordem papel → membro.
_BACKFILL_SEATS = f"""
INSERT INTO {S}.squad_seat
    (squad_version_id, ordinal, expert_id, archetype, focus, dossier_id, legacy_role_id)
SELECT squad_version_id,
       row_number() OVER (PARTITION BY squad_version_id
                          ORDER BY role_ordinal, role_id, member_ordinal NULLS FIRST) - 1,
       expert_id, archetype, focus, dossier_id, role_id
  FROM (
        SELECT r.squad_version_id, r.role_id, r.ordinal AS role_ordinal,
               e.ordinal AS member_ordinal, e.expert_id, NULLIF(r.archetype, '') AS archetype,
               NULLIF(r.hint, '') AS focus, e.dossier_id
          FROM {S}.squad_role r
          LEFT JOIN {S}.squad_expert e
            ON e.squad_version_id = r.squad_version_id AND e.role_id = r.role_id
       ) AS seats
"""  # noqa: S608

_BACKFILL_PHASE_FLAGS = f"""
UPDATE {S}.squad_phase SET
    participants_all = 'all' = ANY(participants),
    includes_synthesizer = 'synthesizer' = ANY(participants),
    participation = CASE hitl WHEN 'manual' THEN 'gate' WHEN 'sempre' THEN 'gate'
                              ELSE 'none' END,
    gate_required = hitl = 'sempre',
    checkpoint = NULLIF(gate, ''),
    budget_words = budget
"""  # noqa: S608

# ``seat_in_phase``: o participante senta o assento pelo slug do agente OU pelo papel.
_BACKFILL_PHASE_SEATS = f"""
INSERT INTO {S}.squad_phase_seat (squad_version_id, phase_id, seat_ordinal)
SELECT DISTINCT p.squad_version_id, p.phase_id, s.ordinal
  FROM {S}.squad_phase p
 CROSS JOIN LATERAL unnest(p.participants) AS part(name)
  JOIN {S}.squad_seat s ON s.squad_version_id = p.squad_version_id
  LEFT JOIN {S}.expert x ON x.id = s.expert_id
 WHERE part.name <> 'all'
   AND (part.name = s.legacy_role_id OR part.name = x.slug)
"""  # noqa: S608

_ORPHAN_PARTICIPANTS = f"""
SELECT p.squad_version_id::text || '/' || p.phase_id || ':' || part.name
  FROM {S}.squad_phase p
 CROSS JOIN LATERAL unnest(p.participants) AS part(name)
 WHERE part.name NOT IN ('all', 'synthesizer', '')
   AND NOT EXISTS (
        SELECT 1 FROM {S}.squad_seat s LEFT JOIN {S}.expert x ON x.id = s.expert_id
         WHERE s.squad_version_id = p.squad_version_id
           AND (part.name = s.legacy_role_id OR part.name = x.slug))
"""  # noqa: S608

# Uma linha por (agente, dossiê, propósito); dossiê declarado sem arquivo = linha vazia.
_BACKFILL_LINES = f"""
WITH grouped AS (
    SELECT s.expert_version_id, sl.dossier_id, coalesce(s.purpose, '') AS purpose,
           min(s.ordinal) AS first_slice, min(sl.filename) AS first_file
      FROM {S}.expert_dossier_slice s
      JOIN {S}.dossier_slice sl ON sl.id = s.dossier_slice_id
     GROUP BY 1, 2, 3
    UNION ALL
    SELECT d.expert_version_id, d.dossier_id, '', NULL, NULL
      FROM {S}.expert_dossier d
     WHERE NOT EXISTS (
            SELECT 1 FROM {S}.expert_dossier_slice s
              JOIN {S}.dossier_slice sl ON sl.id = s.dossier_slice_id
             WHERE s.expert_version_id = d.expert_version_id AND sl.dossier_id = d.dossier_id)
)
INSERT INTO {S}.expert_dossier_line (expert_version_id, ordinal, dossier_id, purpose)
SELECT g.expert_version_id,
       row_number() OVER (PARTITION BY g.expert_version_id
                          ORDER BY coalesce(d.ordinal, 0), g.first_slice NULLS LAST,
                                   g.first_file NULLS LAST, g.dossier_id, g.purpose) - 1,
       g.dossier_id, g.purpose
  FROM grouped g
  LEFT JOIN {S}.expert_dossier d
    ON d.expert_version_id = g.expert_version_id AND d.dossier_id = g.dossier_id
"""  # noqa: S608

_BACKFILL_LINE_SLICES = f"""
INSERT INTO {S}.expert_dossier_line_slice
    (expert_version_id, line_ordinal, dossier_slice_id, ordinal)
SELECT s.expert_version_id, l.ordinal, s.dossier_slice_id,
       row_number() OVER (PARTITION BY s.expert_version_id, l.ordinal
                          ORDER BY s.ordinal, sl.filename) - 1
  FROM {S}.expert_dossier_slice s
  JOIN {S}.dossier_slice sl ON sl.id = s.dossier_slice_id
  JOIN {S}.expert_dossier_line l
    ON l.expert_version_id = s.expert_version_id AND l.dossier_id = sl.dossier_id
   AND l.purpose = coalesce(s.purpose, '')
"""  # noqa: S608

# Só a tensão que nomeia um agente visível ao dono vira aresta (o do próprio cliente vence o
# compartilhado, como no ``ReferenceResolver``); prosa e auto-tensão ficam só no array.
# Arquivado conta: a versão antiga apontava para ele quando foi gravada.
_BACKFILL_TENSIONS = f"""
INSERT INTO {S}.expert_tension (expert_version_id, other_expert_id)
SELECT DISTINCT ON (v.id, t.tension) v.id, other.id
  FROM {S}.expert_version v
  JOIN {S}.expert self ON self.id = v.expert_id
 CROSS JOIN LATERAL unnest(v.tensions) AS t(tension)
  JOIN {S}.expert other
    ON other.slug = t.tension AND other.id <> self.id
   AND (other.tenant_id IS NULL OR other.tenant_id = self.tenant_id)
 ORDER BY v.id, t.tension, other.tenant_id IS NULL
"""  # noqa: S608

_BACKFILL_QUALITY_GATE = f"""
UPDATE {S}.squad_version v SET quality_gate = jsonb_strip_nulls(jsonb_build_object(
        'ativa', v.quality_gate_enabled,
        'rubrica', r.slug,
        'amostras', 1,
        'ancoragem', true,
        'juiz', NULLIF(v.quality_gate_judge_model, '')))
  FROM (SELECT v2.id, (SELECT m.slug FROM {S}.squad_method sm
                          JOIN {S}.method m ON m.id = sm.method_id
                        WHERE sm.squad_version_id = v2.id AND sm.link_kind = 'quality_gate_rubric'
                        ORDER BY m.slug LIMIT 1) AS slug
          FROM {S}.squad_version v2) AS r
 WHERE r.id = v.id
   AND (v.quality_gate_enabled OR NULLIF(v.quality_gate_judge_model, '') IS NOT NULL
        OR r.slug IS NOT NULL)
"""  # noqa: S608

# ── triggers de imutabilidade (como na v4_0007) ─────────────────────────────

_ENABLED_IMMUTABILITY_TRIGGERS = sa.text(
    "SELECT t.tgname FROM pg_trigger t "
    "JOIN pg_proc p ON p.oid = t.tgfoid "
    "JOIN pg_namespace n ON n.oid = p.pronamespace "
    "WHERE t.tgrelid = to_regclass(:qualified) AND NOT t.tgisinternal "
    "AND t.tgenabled <> 'D' AND n.nspname = :schema AND p.proname = :function "
    "ORDER BY t.tgname"
)


def _suspend_immutability(bind: Connection, table: str) -> list[str]:
    """Desliga os triggers de imutabilidade LIGADOS da tabela e devolve os nomes."""
    names = list(
        bind.execute(
            _ENABLED_IMMUTABILITY_TRIGGERS,
            {"qualified": f"{S}.{table}", "schema": S, "function": IMMUTABILITY_FUNCTION},
        ).scalars()
    )
    for name in names:
        op.execute(f'ALTER TABLE {S}.{table} DISABLE TRIGGER "{name}"')
    return names


def _restore_immutability(table: str, names: list[str]) -> None:
    for name in names:
        op.execute(f'ALTER TABLE {S}.{table} ENABLE TRIGGER "{name}"')


def _update_versions(bind: Connection, table: str, *statements: str) -> None:
    names = _suspend_immutability(bind, table)
    for statement in statements:
        op.execute(statement)
    _restore_immutability(table, names)


def _abort_if_any(bind: Connection, label: str, query: str) -> None:
    found = [row[0] for row in bind.execute(sa.text(query))]
    if found:
        raise RuntimeError(f"v4_0012: {label} ({len(found)}): {', '.join(found[:20])}")


def upgrade() -> None:
    bind = op.get_bind()
    for statement in (*_ABSORB_0011, *_CREATE, *_ALTER):
        op.execute(statement)

    for table, statement in zip(_SOURCES_TABLES, _BACKFILL_SOURCES, strict=True):
        _update_versions(bind, table, statement)
    _update_versions(bind, "squad_version", _BACKFILL_QUALITY_GATE)

    op.execute(_BACKFILL_SEATS)
    op.execute(_BACKFILL_PHASE_FLAGS)
    _abort_if_any(bind, "participante de fase sem assento", _ORPHAN_PARTICIPANTS)
    op.execute(_BACKFILL_PHASE_SEATS)

    op.execute(_BACKFILL_TENSIONS)
    op.execute(_BACKFILL_LINES)
    op.execute(_BACKFILL_LINE_SLICES)
    _abort_if_any(
        bind,
        "arquivo de dossiê do agente sem linha",
        f"SELECT s.expert_version_id::text || '/' || s.dossier_slice_id::text "  # noqa: S608
        f"FROM {S}.expert_dossier_slice s WHERE NOT EXISTS (SELECT 1 FROM "
        f"{S}.expert_dossier_line_slice l WHERE l.expert_version_id = s.expert_version_id "
        "AND l.dossier_slice_id = s.dossier_slice_id)",
    )


def downgrade() -> None:
    for table in _NEW_TABLES:
        op.execute(f"DROP TABLE IF EXISTS {S}.{table}")
    for statement in _DROP_COLUMNS:
        op.execute(statement)
