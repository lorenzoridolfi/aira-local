"""log de chamadas da LLM: a tabela orch_llm_call e o nome de quem pediu a sessão

Relatório de uso da LLM por sessão (D-2, D-5, RL-10):

* ``orch_llm_call``: uma linha por chamada à LLM (sucesso ou erro) com a entrada enviada,
  a saída recebida, o modelo, os tokens, a latência, o motivo (``purpose``) e quem pediu
  (``user_id``, ``user_name``). ``run_id`` NÃO tem FK: o log sobrevive ao delete da sessão
  e o insert no caminho quente não trava no ``orch_run``. ``status`` só aceita ``ok`` |
  ``error``. Índices por sessão ``(run_id, created_at)`` e para achar a sugestão de squads
  ``(tenant_id, user_id, challenge_digest, created_at)``.
* ``orch_run.created_by_name``: o nome de exibição de quem criou a sessão (``text NULL``;
  sessões antigas ficam sem nome).

``downgrade``: a tabela ``orch_llm_call`` é removida com todo o log, e a coluna
``created_by_name`` sai de ``orch_run`` (os nomes gravados são perdidos).

Revision ID: v4_0005_llm_call_log
Revises: v4_0004_squad_audience
Create Date: 2026-10-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "v4_0005_llm_call_log"
down_revision: str | None = "v4_0004_squad_audience"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"


def upgrade() -> None:
    op.create_table(
        "orch_llm_call",
        sa.Column("id", sa.UUID(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("tenant_id", sa.Text(), nullable=False),
        sa.Column("correlation_id", sa.Text(), nullable=False),
        sa.Column("run_id", sa.UUID(), nullable=True),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.Column("call_role", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=False),
        sa.Column("model", sa.Text(), nullable=True),
        sa.Column("input", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column(
            "request_meta",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'{}'::jsonb"),
            nullable=False,
        ),
        sa.Column("output", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("latency_ms", sa.Integer(), nullable=True),
        sa.Column("user_id", sa.Text(), nullable=True),
        sa.Column("user_name", sa.Text(), nullable=True),
        sa.Column("challenge_digest", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("status IN ('ok', 'error')", name="ck_orch_llm_call_status"),
        sa.PrimaryKeyConstraint("id", name="pk_orch_llm_call"),
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_llm_call_run_id_created_at",
        "orch_llm_call",
        ["run_id", "created_at"],
        schema=SCHEMA,
    )
    op.create_index(
        "ix_orch_llm_call_tenant_id_user_id_challenge_digest_created_at",
        "orch_llm_call",
        ["tenant_id", "user_id", "challenge_digest", "created_at"],
        schema=SCHEMA,
    )

    op.add_column("orch_run", sa.Column("created_by_name", sa.Text(), nullable=True), schema=SCHEMA)


def downgrade() -> None:
    op.drop_column("orch_run", "created_by_name", schema=SCHEMA)

    op.drop_index(
        "ix_orch_llm_call_tenant_id_user_id_challenge_digest_created_at",
        table_name="orch_llm_call",
        schema=SCHEMA,
    )
    op.drop_index("ix_orch_llm_call_run_id_created_at", table_name="orch_llm_call", schema=SCHEMA)
    op.drop_table("orch_llm_call", schema=SCHEMA)
