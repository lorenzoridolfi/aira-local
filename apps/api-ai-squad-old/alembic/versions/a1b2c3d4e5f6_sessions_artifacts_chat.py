"""sessions, artifacts e chat (schema do serviço, default `crew`)

Revision ID: a1b2c3d4e5f6
Revises:
Create Date: 2026-07-23 00:00:00.000000

Primeira revisão do protótipo "Crew Engine" após a migração SQLite → Postgres/RDS.
Cria as 3 tabelas que o `store.py` mantinha em SQLite, agora no schema dedicado do
serviço (`crew` por default, overridável por `CREW_DB_SCHEMA` — isolado do `ai_squad` do
api-ai-squad-legacy que coexiste no mesmo RDS). Os nomes de índice acompanham o schema
via f-string, casando com os que o SQLAlchemy gera a partir de `models.py`
(`ix_<schema>_<tabela>_<coluna>`), para uma futura `--autogenerate` não divergir.
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Mesmo default/override que `models.SCHEMA` e `Settings.db_schema` (fonte única: env).
_SCHEMA = (os.environ.get("CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o schema `ai_squad` do api-ai-squad-legacy)."
    )


def upgrade() -> None:
    op.execute(f'CREATE SCHEMA IF NOT EXISTS "{_SCHEMA}"')

    op.create_table(
        "sessions",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("squad", sa.Text(), nullable=True),
        sa.Column("recipe", sa.Text(), nullable=True),
        sa.Column("challenge", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("readout", sa.Text(), nullable=True),
        sa.Column("created", sa.Text(), nullable=True),
        sa.Column("readout_format", sa.Text(), nullable=True),
        sa.Column("degraded", sa.Integer(), nullable=True),
        sa.Column("panel_ok", sa.Integer(), nullable=True),
        sa.Column("panel_total", sa.Integer(), nullable=True),
        sa.Column("deliverable_data", sa.Text(), nullable=True),
        sa.Column("gate_kind", sa.Text(), nullable=True),
        sa.Column("gate_phase_id", sa.Text(), nullable=True),
        sa.Column("hitl", sa.Integer(), nullable=True),
        sa.Column("gate_adjustments", sa.Text(), nullable=True),
        sa.Column("squad_slug", sa.Text(), nullable=True),
        sa.Column("models", sa.Text(), nullable=True),
        sa.Column("client_key", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_sessions"),
        schema=_SCHEMA,
    )
    op.create_index(
        f"ix_{_SCHEMA}_sessions_status", "sessions", ["status"], unique=False, schema=_SCHEMA
    )
    op.create_index(
        f"ix_{_SCHEMA}_sessions_created", "sessions", ["created"], unique=False, schema=_SCHEMA
    )
    op.create_index(
        f"ix_{_SCHEMA}_sessions_client_key", "sessions", ["client_key"], unique=False, schema=_SCHEMA
    )

    op.create_table(
        "artifacts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("session_id", sa.Text(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("phase_id", sa.Text(), nullable=True),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("primitive", sa.Text(), nullable=True),
        sa.Column("text", sa.Text(), nullable=True),
        sa.Column("contributors", sa.Text(), nullable=True),
        sa.Column("contributors_ok", sa.Integer(), nullable=True),
        sa.Column("contributors_total", sa.Integer(), nullable=True),
        sa.Column("phase_ok", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_artifacts"),
        schema=_SCHEMA,
    )
    op.create_index(
        f"ix_{_SCHEMA}_artifacts_session_id", "artifacts", ["session_id"], unique=False, schema=_SCHEMA
    )

    op.create_table(
        "chat",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("session_id", sa.Text(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("role", sa.Text(), nullable=True),
        sa.Column("text", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_chat"),
        schema=_SCHEMA,
    )
    op.create_index(
        f"ix_{_SCHEMA}_chat_session_id", "chat", ["session_id"], unique=False, schema=_SCHEMA
    )


def downgrade() -> None:
    op.drop_index(f"ix_{_SCHEMA}_chat_session_id", table_name="chat", schema=_SCHEMA)
    op.drop_table("chat", schema=_SCHEMA)
    op.drop_index(f"ix_{_SCHEMA}_artifacts_session_id", table_name="artifacts", schema=_SCHEMA)
    op.drop_table("artifacts", schema=_SCHEMA)
    op.drop_index(f"ix_{_SCHEMA}_sessions_client_key", table_name="sessions", schema=_SCHEMA)
    op.drop_index(f"ix_{_SCHEMA}_sessions_created", table_name="sessions", schema=_SCHEMA)
    op.drop_index(f"ix_{_SCHEMA}_sessions_status", table_name="sessions", schema=_SCHEMA)
    op.drop_table("sessions", schema=_SCHEMA)
