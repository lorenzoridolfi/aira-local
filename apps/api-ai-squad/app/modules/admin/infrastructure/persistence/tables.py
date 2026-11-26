"""Core mirror of the ``ai_crew`` tables the admin module reads and writes.

Names and types are those of the real schema (``tests/fixtures/ai_crew_schema.sql``). The
metadata is private to this module: these tables are never created, altered or dropped by
this project, and Alembic never sees them. The ``orch_*_settings`` extensions are declared by
name too (they belong to the v4 baseline migration, not to this metadata).

``expert_version.avatar_url``/``group_label``/``traits`` come from a later migration of the
current app that a database may not have yet (``docs/schema-mapping.md``, MAP-5). They are
declared in :data:`EXPERT_BADGE_COLUMNS` and only used when :class:`AiCrewFeatures` finds
them in the database.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    Integer,
    MetaData,
    Table,
    Text,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID

from app.modules.admin.domain.entities import EntityKind
from app.shared.infrastructure.db.base import AI_CREW_SCHEMA

admin_metadata = MetaData(schema=AI_CREW_SCHEMA)

#: A nullable JSONB column whose Python ``None`` is SQL ``NULL`` (the default writes the JSON
#: ``null``, which the vault's "absent" must never be — e.g. ``quality_gate``).
NULLABLE_JSONB = JSONB(none_as_null=True)


def _identity(name: str, *extra: Column[Any], library: bool = True) -> Table:
    """Identity table. ``library=False`` (``squad`` since ``v4_0004_squad_audience``, D-1/D-8):
    no ``tenant_id`` — the slug is global and the audience lives in :data:`squad_tenant`."""
    columns: list[Column[Any]] = [
        Column("id", BigInteger, primary_key=True),
        Column("slug", Text, nullable=False),
        Column("published_version_id", BigInteger),
        Column("created_at", DateTime(timezone=True)),
    ]
    if library:
        columns.append(Column("tenant_id", Text))
    columns += [
        Column("created_by", Text),
        Column("archived_at", DateTime(timezone=True)),
        Column("archived_by", Text),
        *extra,
    ]
    return Table(name, admin_metadata, *columns)


def _version_header() -> list[Column[Any]]:
    return [
        Column("id", BigInteger, primary_key=True),
        Column("version", Integer, nullable=False),
        Column("status", Text, nullable=False),
        Column("content_hash", Text, nullable=False),
        Column("source_path", Text),
        Column("created_at", DateTime(timezone=True)),
        Column("published_at", DateTime(timezone=True)),
    ]


expert = _identity("expert")
method = _identity("method")
dossier = _identity("dossier")
squad = _identity(
    "squad",
    Column("all_clients", Boolean, nullable=False),
    Column("personalizar", Boolean, nullable=False),
    library=False,
)

# Squad audience (AUD-01): N:N squad ↔ customer. Owned by the v4 migration
# ``v4_0004_squad_audience``; declared here by name, like the ``orch_*_settings``.
squad_tenant = Table(
    "squad_tenant",
    admin_metadata,
    Column("squad_id", BigInteger, primary_key=True),
    Column("tenant_id", Text, primary_key=True),
    Column("created_at", DateTime(timezone=True)),
    Column("created_by", Text),
)

# Client layer: guidelines and context documents per customer (and squad x customer). Owned
# by the v4 migration ``v4_0014_client_layer``; declared here by name, like ``squad_tenant``.
client_layer_doc = Table(
    "client_layer_doc",
    admin_metadata,
    Column("id", UUID(as_uuid=True), primary_key=True),
    Column("tenant_id", Text, nullable=False),
    Column("squad_slug", Text),
    Column("kind", Text, nullable=False),
    Column("nome", Text, nullable=False),
    Column("descricao", Text, nullable=False),
    Column("corpo_md", Text, nullable=False),
    Column("origem", Text, nullable=False),
    Column("fonte", JSONB),
    Column("created_at", DateTime(timezone=True)),
    Column("created_by", Text),
    Column("updated_at", DateTime(timezone=True), nullable=False),
    Column("updated_by", Text),
)

EXPERT_BADGE_COLUMNS = ("avatar_url", "group_label", "traits")

expert_version = Table(
    "expert_version",
    admin_metadata,
    *_version_header(),
    Column("expert_id", BigInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("archetype", Text, nullable=False),
    Column("description", Text),
    Column("model", Text),
    Column("uses_methods", Boolean, nullable=False),
    Column("uses_dossiers", Boolean, nullable=False),
    Column("uses_datasets", Boolean, nullable=False),
    Column("default_knowledge", ARRAY(Text), nullable=False),
    Column("persona", Text),
    Column("tensions", ARRAY(Text), nullable=False),
    Column("avatar_url", Text),
    Column("group_label", Text),
    Column("traits", ARRAY(Text)),
)

method_version = Table(
    "method_version",
    admin_metadata,
    *_version_header(),
    Column("method_id", BigInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("kind", Text, nullable=False),
    Column("description", Text),
    Column("sources", ARRAY(Text), nullable=False),
    Column("modes", ARRAY(Text), nullable=False),
    Column("body", Text),
    # v4_0012 (acervo conforme o vault)
    Column("sources_v2", JSONB, nullable=False),
    Column("gera", ARRAY(Text), nullable=False),
    Column("human_validation", NULLABLE_JSONB),
)

dossier_version = Table(
    "dossier_version",
    admin_metadata,
    *_version_header(),
    Column("dossier_id", BigInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("description", Text),
    Column("sources", ARRAY(Text), nullable=False),
    Column("index_body", Text),
    Column("sources_v2", JSONB, nullable=False),  # v4_0012
)

squad_version = Table(
    "squad_version",
    admin_metadata,
    *_version_header(),
    Column("squad_id", BigInteger, nullable=False),
    Column("name", Text, nullable=False),
    Column("description", Text),
    Column("language", Text, nullable=False),
    Column("origin", Text, nullable=False),
    Column("orchestrator_title", Text),
    Column("context", Text),
    Column("posture", ARRAY(Text), nullable=False),
    Column("backbone", Text),
    Column("recipe_origin", Text),
    Column("quality_gate_enabled", Boolean, nullable=False),
    Column("quality_gate_judge_model", Text),
    Column("synthesizer_fallback_expert_id", BigInteger),
    Column("objective_goal", Text),
    Column("objective_decision", Text),
    Column("objective_truth", Text),
    Column("context_strategic", Text),
    # The deliverable layout the author chose (v4_0013): ``{cabecalho, abas}``; NULL = none.
    Column("deliverable_layout", JSONB(none_as_null=True)),
    # v4_0012 (acervo conforme o vault)
    Column("deliverable_modules", ARRAY(Text), nullable=False),
    Column("deliverable_format", Text, nullable=False),
    Column("quality_gate", NULLABLE_JSONB),
    Column("copied_from", Text),
)

dossier_slice = Table(
    "dossier_slice",
    admin_metadata,
    Column("id", BigInteger, primary_key=True),
    Column("dossier_id", BigInteger, nullable=False),
    Column("filename", Text, nullable=False),
    Column("published_version_id", BigInteger),
    # A removed slice (v4_0015) is out of the library; its versions and old edges stay.
    Column("removed_at", DateTime(timezone=True)),
)

dossier_slice_version = Table(
    "dossier_slice_version",
    admin_metadata,
    *_version_header(),
    Column("dossier_slice_id", BigInteger, nullable=False),
    Column("slice", Text, nullable=False),
    Column("sources", ARRAY(Text), nullable=False),
    Column("body", Text),
    Column("ordinal", Integer, nullable=False),
    Column("sources_v2", JSONB, nullable=False),  # v4_0012
    Column("description", Text),  # v4_0018
)

visual_artifact = Table(
    "visual_artifact",
    admin_metadata,
    Column("id", BigInteger, primary_key=True),
    Column("path", Text, nullable=False),
    Column("category", Text, nullable=False),
    Column("published_version_id", BigInteger),
)

# ── edges ────────────────────────────────────────────────────────────────────

expert_method = Table(
    "expert_method",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("method_id", BigInteger, primary_key=True),
    Column("purpose", Text),
    Column("modes", ARRAY(Text), nullable=False),
    Column("ordinal", Integer, nullable=False),
)

expert_dossier = Table(
    "expert_dossier",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("dossier_id", BigInteger, primary_key=True),
)

expert_dossier_slice = Table(
    "expert_dossier_slice",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("dossier_slice_id", BigInteger, primary_key=True),
    Column("purpose", Text),
)

method_visual_artifact = Table(
    "method_visual_artifact",
    admin_metadata,
    Column("method_version_id", BigInteger, primary_key=True),
    Column("visual_artifact_id", BigInteger, primary_key=True),
)

squad_role = Table(
    "squad_role",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("role_id", Text, primary_key=True),
    Column("archetype", Text),
    Column("hint", Text),
    Column("min_count", Integer),
    Column("max_count", Integer),
    Column("ordinal", Integer, nullable=False),
)

squad_phase = Table(
    "squad_phase",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("phase_id", Text, primary_key=True),
    Column("name", Text),
    Column("primitive", Text),
    Column("participants", ARRAY(Text), nullable=False),
    Column("tasks", JSONB, nullable=False),
    Column("rounds", ARRAY(Text), nullable=False),
    Column("slots", JSONB, nullable=False),
    Column("artifact", Text),
    Column("variant", Text),
    Column("gate", Text),
    Column("hitl", Text, nullable=False),
    Column("ordinal", Integer, nullable=False),
    Column("task", Text),
    Column("budget", Integer),
    Column("consolidate", Text),
    Column("writer", Text),
    # v4_0012 (acervo conforme o vault): leitura, contrato, participação e saída
    Column("participants_all", Boolean, nullable=False),
    Column("includes_synthesizer", Boolean, nullable=False),
    Column("inject_dossier", Integer),
    Column("inject_record", Integer),
    Column("inject_direct", Integer),
    Column("inject_prior", ARRAY(Text)),
    Column("inject_lens", NULLABLE_JSONB),
    Column("units", NULLABLE_JSONB),
    Column("unit_label", NULLABLE_JSONB),
    Column("units_from", Text),
    Column("budget_words", Integer),
    Column("per_unit", NULLABLE_JSONB),
    Column("phase_level", ARRAY(Text), nullable=False),
    Column("field_notes", JSONB, nullable=False),
    Column("example", NULLABLE_JSONB),
    Column("participation", Text),
    Column("checkpoint", Text),
    Column("gate_required", Boolean, nullable=False),
    Column("deliverable_blocks", NULLABLE_JSONB),
    Column("rationale", JSONB, nullable=False),
    Column("copied_from", Text),
)

squad_expert = Table(
    "squad_expert",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("expert_id", BigInteger, primary_key=True),
    Column("role_id", Text, nullable=False),
    Column("dossier_id", BigInteger),
    Column("ordinal", Integer, nullable=False),
)

# ── v4_0012: the vault's shape (seat, phase seat, dossier line, tension) ──────
# Owned by the v4 migration (``OWN_TABLES``); declared here by name, like ``squad_tenant``.

squad_seat = Table(
    "squad_seat",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("ordinal", Integer, primary_key=True),
    Column("expert_id", BigInteger),
    Column("archetype", Text),
    Column("focus", Text),
    Column("dossier_id", BigInteger),
    Column("sustain", Text),
    Column("legacy_role_id", Text),
)

squad_phase_seat = Table(
    "squad_phase_seat",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("phase_id", Text, primary_key=True),
    Column("seat_ordinal", Integer, primary_key=True),
)

expert_dossier_line = Table(
    "expert_dossier_line",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("ordinal", Integer, primary_key=True),
    Column("dossier_id", BigInteger, nullable=False),
    Column("purpose", Text, nullable=False),
)

expert_dossier_line_slice = Table(
    "expert_dossier_line_slice",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("line_ordinal", Integer, primary_key=True),
    Column("dossier_slice_id", BigInteger, primary_key=True),
    Column("ordinal", Integer, nullable=False),
)

expert_tension = Table(
    "expert_tension",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("other_expert_id", BigInteger, primary_key=True),
)

squad_method = Table(
    "squad_method",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("method_id", BigInteger, primary_key=True),
    Column("link_kind", Text, nullable=False),
)

squad_visual_artifact = Table(
    "squad_visual_artifact",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("visual_artifact_id", BigInteger, primary_key=True),
    Column("link_kind", Text, nullable=False),
)

# ── v4 execution settings (orch_*), by version ───────────────────────────────

orch_expert_settings = Table(
    "orch_expert_settings",
    admin_metadata,
    Column("expert_version_id", BigInteger, primary_key=True),
    Column("system_prompt", Text),
    Column("max_tool_calls", Integer),
)

orch_method_settings = Table(
    "orch_method_settings",
    admin_metadata,
    Column("method_version_id", BigInteger, primary_key=True),
    Column("output_schema", JSONB),
    Column("instructions", Text),
)

orch_phase_settings = Table(
    "orch_phase_settings",
    admin_metadata,
    Column("squad_version_id", BigInteger, primary_key=True),
    Column("phase_id", Text, primary_key=True),
    Column("completion_criteria", Text),
    Column("max_delegations", Integer),
    Column("inject_methods", Integer),
)

# A run pins its squad and squad version (``RESTRICT``): the purge refuses a squad that has
# one. Only the two columns the admin reads; the table belongs to the orchestration module.
orch_run = Table(
    "orch_run",
    admin_metadata,
    Column("id", Text, primary_key=True),
    Column("squad_id", BigInteger, nullable=False),
    Column("squad_version_id", BigInteger, nullable=False),
)

QUALITY_GATE_RUBRIC = "quality_gate_rubric"
READOUT_TEMPLATE = "readout_template"


@dataclass(frozen=True, slots=True)
class KindTables:
    """Identity table, version table and the version's foreign key to its identity."""

    identity: Table
    version: Table
    fk: str


KIND_TABLES: dict[EntityKind, KindTables] = {
    EntityKind.AGENT: KindTables(expert, expert_version, "expert_id"),
    EntityKind.METHOD: KindTables(method, method_version, "method_id"),
    EntityKind.DOSSIER: KindTables(dossier, dossier_version, "dossier_id"),
    EntityKind.SQUAD: KindTables(squad, squad_version, "squad_id"),
}
