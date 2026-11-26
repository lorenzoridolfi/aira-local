"""baseline: extensão vector + tabelas de lacuna orch_* no ai_crew

Baseline sobre um banco que JÁ contém o schema ``ai_crew``: não recria nem altera nada
pré-existente (FONTE §8). Cria apenas a extensão ``vector`` (se faltar) e as 10 tabelas
listadas em ``own_tables.OWN_TABLES`` (DDL de referência em ``docs/schema-mapping.md`` §4).

Escrita à mão a partir do autogenerate e revisada: o tipo ``vector(N)``, a coluna gerada
``tsv`` e os índices HNSW/GIN são explícitos.

``downgrade`` remove só as tabelas ``orch_*``; a extensão ``vector`` fica, porque é objeto
do banco e pode ser usada por outros schemas (MAP-7).

Revision ID: v4_0001_baseline
Revises:
Create Date: 2026-10-05
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector
from sqlalchemy.dialects import postgresql

revision: str = "v4_0001_baseline"
down_revision: str | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
# EMBEDDING_DIMENSIONS no momento da geração (.env.example). Trocar exige migração nova
# e reindexação dos chunks.
EMBEDDING_DIMENSIONS = 1024

UUID_PK_DEFAULT = sa.text("uuidv7()")
NOW = sa.text("now()")
EMPTY_JSON_OBJECT = sa.text("'{}'::jsonb")


def _uuid_pk() -> sa.Column[object]:
    return sa.Column("id", sa.UUID(), server_default=UUID_PK_DEFAULT, nullable=False)


def _ts(name: str, *, default: bool) -> sa.Column[object]:
    return sa.Column(
        name, sa.DateTime(timezone=True), server_default=NOW if default else None,
        nullable=not default,
    )


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")

    # ── Execução ────────────────────────────────────────────────────────────
    op.create_table(
        "orch_run",
        _uuid_pk(),
        sa.Column("squad_id", sa.BigInteger(), nullable=False),
        sa.Column("squad_version_id", sa.BigInteger(), nullable=False),
        sa.Column("workflow_key", sa.Text(), nullable=False),
        sa.Column("workflow_version", sa.Integer(), nullable=False),
        sa.Column("tenant_id", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("current_step_index", sa.Integer(), server_default=sa.text("0"), nullable=False),
        sa.Column(
            "dossier_ids", postgresql.ARRAY(sa.BigInteger()), server_default=sa.text("'{}'"),
            nullable=False,
        ),
        sa.Column("input", postgresql.JSONB(), server_default=EMPTY_JSON_OBJECT, nullable=False),
        sa.Column("limits", postgresql.JSONB(), nullable=False),
        sa.Column("usage", postgresql.JSONB(), server_default=EMPTY_JSON_OBJECT, nullable=False),
        sa.Column("version", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("lease_owner", sa.Text(), nullable=True),
        sa.Column("lease_expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("error", postgresql.JSONB(), nullable=True),
        sa.Column("created_by", sa.Text(), nullable=False),
        sa.Column("client_request_id", sa.Text(), nullable=True),
        _ts("created_at", default=True),
        _ts("updated_at", default=True),
        _ts("finished_at", default=False),
        sa.CheckConstraint(
            "status IN ('QUEUED', 'RUNNING', 'WAITING_HUMAN', 'COMPLETED', 'FAILED', 'CANCELLED')",
            name="ck_orch_run_status",
        ),
        sa.CheckConstraint("current_step_index >= 0", name="ck_orch_run_current_step_index"),
        sa.ForeignKeyConstraint(
            ["squad_id"], [f"{SCHEMA}.squad.id"], name="fk_orch_run_squad_id_squad",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["squad_version_id"], [f"{SCHEMA}.squad_version.id"],
            name="fk_orch_run_squad_version_id_squad_version", ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_run"),
        sa.UniqueConstraint("client_request_id", name="uq_orch_run_client_request_id"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_run_status_lease_expires_at", "orch_run", ["status", "lease_expires_at"],
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_run_tenant_id_created_at", "orch_run", ["tenant_id", "created_at"],
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_run_queued_created_at", "orch_run", ["created_at"], schema=SCHEMA,
        postgresql_where=sa.text("status = 'QUEUED'"),
    )

    op.create_table(
        "orch_run_step",
        _uuid_pk(),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("workflow_step_key", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("idempotency_key", sa.Text(), nullable=False),
        sa.Column("decision", postgresql.JSONB(), nullable=True),
        sa.Column("participant_key", sa.Text(), nullable=True),
        sa.Column("participant_version", sa.Integer(), nullable=True),
        sa.Column("method_key", sa.Text(), nullable=True),
        sa.Column("result_summary", sa.Text(), nullable=True),
        sa.Column(
            "citations", postgresql.JSONB(), server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
        sa.Column("artifact_id", sa.UUID(), nullable=True),
        sa.Column("usage", postgresql.JSONB(), server_default=EMPTY_JSON_OBJECT, nullable=False),
        sa.Column("attempts", sa.Integer(), server_default=sa.text("1"), nullable=False),
        sa.Column("error", postgresql.JSONB(), nullable=True),
        sa.Column("prompt_version", sa.Text(), nullable=True),
        _ts("started_at", default=True),
        _ts("finished_at", default=False),
        sa.CheckConstraint("kind IN ('ORCHESTRATION', 'TASK')", name="ck_orch_run_step_kind"),
        sa.CheckConstraint(
            "status IN ('RUNNING', 'SUCCEEDED', 'FAILED')", name="ck_orch_run_step_status"
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], [f"{SCHEMA}.orch_run.id"], name="fk_orch_run_step_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_run_step"),
        sa.UniqueConstraint("run_id", "sequence", name="uq_orch_run_step_run_id_sequence"),
        sa.UniqueConstraint("idempotency_key", name="uq_orch_run_step_idempotency_key"),
        schema=SCHEMA,
    )

    op.create_table(
        "orch_artifact",
        _uuid_pk(),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("step_id", sa.UUID(), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("content", postgresql.JSONB(), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        _ts("created_at", default=True),
        sa.ForeignKeyConstraint(
            ["run_id"], [f"{SCHEMA}.orch_run.id"], name="fk_orch_artifact_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["step_id"], [f"{SCHEMA}.orch_run_step.id"],
            name="fk_orch_artifact_step_id_orch_run_step", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_artifact"),
        schema=SCHEMA,
    )
    op.create_index("ix_orch_artifact_run_id", "orch_artifact", ["run_id"], schema=SCHEMA)
    # Ciclo orch_run_step <-> orch_artifact: este lado entra depois das duas tabelas.
    op.create_foreign_key(
        "fk_orch_run_step_artifact_id_orch_artifact", "orch_run_step", "orch_artifact",
        ["artifact_id"], ["id"], source_schema=SCHEMA, referent_schema=SCHEMA,
        ondelete="SET NULL",
    )

    op.create_table(
        "orch_human_request",
        _uuid_pk(),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("step_id", sa.UUID(), nullable=False),
        sa.Column("question", sa.Text(), nullable=False),
        sa.Column("answer", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("answered_by", sa.Text(), nullable=True),
        _ts("created_at", default=True),
        _ts("answered_at", default=False),
        sa.CheckConstraint(
            "status IN ('OPEN', 'ANSWERED', 'CANCELLED')", name="ck_orch_human_request_status"
        ),
        sa.ForeignKeyConstraint(
            ["run_id"], [f"{SCHEMA}.orch_run.id"], name="fk_orch_human_request_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["step_id"], [f"{SCHEMA}.orch_run_step.id"],
            name="fk_orch_human_request_step_id_orch_run_step", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_human_request"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_human_request_run_id_status", "orch_human_request", ["run_id", "status"],
        schema=SCHEMA,
    )

    # ── Extensões do catálogo, por versão (C-3..C-5) ───────────────────────
    op.create_table(
        "orch_expert_settings",
        sa.Column("expert_version_id", sa.BigInteger(), nullable=False),
        sa.Column("system_prompt", sa.Text(), nullable=True),
        sa.Column("max_tool_calls", sa.Integer(), nullable=True),
        sa.CheckConstraint(
            "max_tool_calls IS NULL OR max_tool_calls >= 0",
            name="ck_orch_expert_settings_max_tool_calls",
        ),
        sa.ForeignKeyConstraint(
            ["expert_version_id"], [f"{SCHEMA}.expert_version.id"],
            name="fk_orch_expert_settings_expert_version_id_expert_version", ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("expert_version_id", name="pk_orch_expert_settings"),
        schema=SCHEMA,
    )
    op.create_table(
        "orch_method_settings",
        sa.Column("method_version_id", sa.BigInteger(), nullable=False),
        sa.Column("output_schema", postgresql.JSONB(), nullable=True),
        sa.Column("instructions", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(
            ["method_version_id"], [f"{SCHEMA}.method_version.id"],
            name="fk_orch_method_settings_method_version_id_method_version", ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("method_version_id", name="pk_orch_method_settings"),
        schema=SCHEMA,
    )
    op.create_table(
        "orch_phase_settings",
        sa.Column("squad_version_id", sa.BigInteger(), nullable=False),
        sa.Column("phase_id", sa.Text(), nullable=False),
        sa.Column("completion_criteria", sa.Text(), nullable=True),
        sa.Column("max_delegations", sa.Integer(), nullable=True),
        sa.CheckConstraint(
            "max_delegations IS NULL OR max_delegations >= 0",
            name="ck_orch_phase_settings_max_delegations",
        ),
        sa.ForeignKeyConstraint(
            ["squad_version_id", "phase_id"],
            [f"{SCHEMA}.squad_phase.squad_version_id", f"{SCHEMA}.squad_phase.phase_id"],
            name="fk_orch_phase_settings_squad_version_id_squad_phase", ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("squad_version_id", "phase_id", name="pk_orch_phase_settings"),
        schema=SCHEMA,
    )

    # ── Dossiês: ingestão, documentos e chunks (C-6) ───────────────────────
    op.create_table(
        "orch_dossier_ingestion",
        sa.Column("dossier_id", sa.BigInteger(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("total_bytes", sa.BigInteger(), server_default=sa.text("0"), nullable=False),
        _ts("updated_at", default=True),
        sa.CheckConstraint(
            "status IN ('INGESTING', 'READY', 'FAILED')", name="ck_orch_dossier_ingestion_status"
        ),
        sa.CheckConstraint("total_bytes >= 0", name="ck_orch_dossier_ingestion_total_bytes"),
        sa.ForeignKeyConstraint(
            ["dossier_id"], [f"{SCHEMA}.dossier.id"],
            name="fk_orch_dossier_ingestion_dossier_id_dossier", ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("dossier_id", name="pk_orch_dossier_ingestion"),
        schema=SCHEMA,
    )
    op.create_table(
        "orch_document",
        _uuid_pk(),
        sa.Column("dossier_id", sa.BigInteger(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("content_type", sa.Text(), nullable=False),
        sa.Column("checksum", sa.Text(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        _ts("created_at", default=True),
        sa.CheckConstraint(
            "content_type IN ('text/plain', 'text/markdown')",
            name="ck_orch_document_content_type",
        ),
        sa.CheckConstraint(
            "status IN ('PENDING', 'READY', 'FAILED')", name="ck_orch_document_status"
        ),
        sa.ForeignKeyConstraint(
            ["dossier_id"], [f"{SCHEMA}.dossier.id"], name="fk_orch_document_dossier_id_dossier",
            ondelete="RESTRICT",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_document"),
        sa.UniqueConstraint("dossier_id", "checksum", name="uq_orch_document_dossier_id_checksum"),
        schema=SCHEMA,
    )
    op.create_table(
        "orch_chunk",
        _uuid_pk(),
        sa.Column("dossier_id", sa.BigInteger(), nullable=False),
        sa.Column("document_id", sa.UUID(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column(
            "section_path", postgresql.ARRAY(sa.Text()), server_default=sa.text("'{}'"),
            nullable=False,
        ),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("token_count", sa.Integer(), nullable=False),
        sa.Column(
            "tsv", postgresql.TSVECTOR(),
            sa.Computed("to_tsvector('portuguese'::regconfig, content)", persisted=True),
            nullable=True,
        ),
        sa.Column("embedding", Vector(EMBEDDING_DIMENSIONS), nullable=False),
        sa.Column("embedding_model", sa.Text(), nullable=False),
        sa.Column("metadata", postgresql.JSONB(), server_default=EMPTY_JSON_OBJECT, nullable=False),
        sa.ForeignKeyConstraint(
            ["dossier_id"], [f"{SCHEMA}.dossier.id"], name="fk_orch_chunk_dossier_id_dossier",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["document_id"], [f"{SCHEMA}.orch_document.id"],
            name="fk_orch_chunk_document_id_orch_document", ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_chunk"),
        sa.UniqueConstraint("document_id", "ordinal", name="uq_orch_chunk_document_id_ordinal"),
        schema=SCHEMA,
    )
    op.create_index("ix_orch_chunk_dossier_id", "orch_chunk", ["dossier_id"], schema=SCHEMA)
    op.create_index(
        "ix_orch_chunk_tsv", "orch_chunk", ["tsv"], schema=SCHEMA, postgresql_using="gin"
    )
    op.create_index(
        "ix_orch_chunk_embedding", "orch_chunk", ["embedding"], schema=SCHEMA,
        postgresql_using="hnsw", postgresql_ops={"embedding": "vector_cosine_ops"},
    )


def downgrade() -> None:
    # Ordem inversa das dependências; os índices caem junto com as tabelas.
    op.drop_constraint(
        "fk_orch_run_step_artifact_id_orch_artifact", "orch_run_step", schema=SCHEMA,
        type_="foreignkey",
    )
    for table in (
        "orch_chunk",
        "orch_document",
        "orch_dossier_ingestion",
        "orch_phase_settings",
        "orch_method_settings",
        "orch_expert_settings",
        "orch_human_request",
        "orch_artifact",
        "orch_run_step",
        "orch_run",
    ):
        op.drop_table(table, schema=SCHEMA)
    # A extensão vector NÃO é removida (MAP-7).
