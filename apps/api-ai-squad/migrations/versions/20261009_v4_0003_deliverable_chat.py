"""deliverable e chat: o kind DELIVERABLE em orch_run_step e a tabela orch_chat

Onda 2 do motor graph (DLV-07, RT-01):

* ``ck_orch_run_step_kind`` passa a aceitar ``DELIVERABLE``: o entregável do run é um passo
  único, com chave ``"{run_id}:__deliverable__:deliverable"`` e o entregável como artefato
  (``orch_artifact``).
* ``orch_chat``: o histórico do chat de follow-up de uma sessão (``role`` ``user`` |
  ``assistant``, ``ordinal`` único por run). ``ON DELETE CASCADE`` no run: apagar a sessão
  leva o chat junto.

``downgrade``: os passos ``DELIVERABLE`` (e, por cascata, os artefatos deles) são APAGADOS,
porque o CHECK antigo não os representa; o run e as fases ficam. A tabela ``orch_chat`` é
removida com o histórico.

Revision ID: v4_0003_deliverable_chat
Revises: v4_0002_graph_engine
Create Date: 2026-10-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0003_deliverable_chat"
down_revision: str | None = "v4_0002_graph_engine"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"

OLD_STEP_KINDS = "kind IN ('ORCHESTRATION', 'TASK', 'LENS', 'PHASE', 'TURN')"
NEW_STEP_KINDS = "kind IN ('ORCHESTRATION', 'TASK', 'LENS', 'PHASE', 'TURN', 'DELIVERABLE')"


def upgrade() -> None:
    op.drop_constraint("ck_orch_run_step_kind", "orch_run_step", schema=SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_orch_run_step_kind", "orch_run_step", NEW_STEP_KINDS, schema=SCHEMA
    )

    op.create_table(
        "orch_chat",
        sa.Column("id", sa.UUID(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("role IN ('user', 'assistant')", name="ck_orch_chat_role"),
        sa.ForeignKeyConstraint(
            ["run_id"],
            [f"{SCHEMA}.orch_run.id"],
            name="fk_orch_chat_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_chat"),
        sa.UniqueConstraint("run_id", "ordinal", name="uq_orch_chat_run_id_ordinal"),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table("orch_chat", schema=SCHEMA)

    op.execute(
        f"DELETE FROM {SCHEMA}.orch_run_step WHERE kind = 'DELIVERABLE'"  # noqa: S608
    )
    op.drop_constraint("ck_orch_run_step_kind", "orch_run_step", schema=SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_orch_run_step_kind", "orch_run_step", OLD_STEP_KINDS, schema=SCHEMA
    )
