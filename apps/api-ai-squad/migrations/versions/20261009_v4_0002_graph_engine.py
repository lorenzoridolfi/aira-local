"""graph engine: orch_run.engine e os kinds LENS/PHASE/TURN em orch_run_step

Motor LangGraph do v4 (D-7, LG-01, LG-03):

* ``orch_run.engine text not null default 'loop'`` com CHECK (``loop`` | ``graph``). Runs que
  já existem ficam ``loop``, que é o único motor que os executou.
* ``ck_orch_run_step_kind`` passa a aceitar ``LENS``, ``PHASE`` e ``TURN`` além de
  ``ORCHESTRATION`` e ``TASK``.
* ``idempotency_key`` já é ``text`` sem limite de tamanho, com unique global
  (``uq_orch_run_step_idempotency_key``): a chave por fase
  ``"{run_id}:{phase_key}:{lens|turn|phase}[:...]"`` cabe sem alteração de coluna.

``downgrade``: o schema antigo não representa um run ``graph`` (nem o motor ``loop``
saberia retomá-lo), então os runs ``engine = 'graph'`` são APAGADOS — o ``ON DELETE CASCADE``
leva junto passos, artefatos e pedidos humanos. Qualquer passo LENS/PHASE/TURN que reste
(não deveria haver) também é apagado antes de o CHECK antigo voltar.

Revision ID: v4_0002_graph_engine
Revises: v4_0001_baseline
Create Date: 2026-10-09
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0002_graph_engine"
down_revision: str | None = "v4_0001_baseline"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"

OLD_STEP_KINDS = "kind IN ('ORCHESTRATION', 'TASK')"
NEW_STEP_KINDS = "kind IN ('ORCHESTRATION', 'TASK', 'LENS', 'PHASE', 'TURN')"


def upgrade() -> None:
    op.add_column(
        "orch_run",
        sa.Column("engine", sa.Text(), server_default=sa.text("'loop'"), nullable=False),
        schema=SCHEMA,
    )
    op.create_check_constraint(
        "ck_orch_run_engine", "orch_run", "engine IN ('loop', 'graph')", schema=SCHEMA
    )

    op.drop_constraint("ck_orch_run_step_kind", "orch_run_step", schema=SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_orch_run_step_kind", "orch_run_step", NEW_STEP_KINDS, schema=SCHEMA
    )


def downgrade() -> None:
    op.execute(f"DELETE FROM {SCHEMA}.orch_run WHERE engine = 'graph'")  # noqa: S608
    op.execute(
        f"DELETE FROM {SCHEMA}.orch_run_step "  # noqa: S608
        "WHERE kind IN ('LENS', 'PHASE', 'TURN')"
    )
    op.drop_constraint("ck_orch_run_step_kind", "orch_run_step", schema=SCHEMA, type_="check")
    op.create_check_constraint(
        "ck_orch_run_step_kind", "orch_run_step", OLD_STEP_KINDS, schema=SCHEMA
    )

    op.drop_constraint("ck_orch_run_engine", "orch_run", schema=SCHEMA, type_="check")
    op.drop_column("orch_run", "engine", schema=SCHEMA)
