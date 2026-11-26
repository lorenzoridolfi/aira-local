"""sessão pausada: status ``PAUSED`` do run, que segura a vaga do tenant (PAU-03, PAU-06)

Spec ``api-ai-squad-v4-pausar-sessao`` (D-2/D-6): a sessão pausada continua "em andamento"
para a fila por tenant, como a ``WAITING_HUMAN``.

* ``ck_orch_run_status`` passa a aceitar ``PAUSED``;
* ``uq_orch_run_tenant_em_andamento`` (FILA-04, v4_0016) passa a cobrir
  ``RUNNING``/``WAITING_HUMAN``/``PAUSED``. Nenhuma linha é ``PAUSED`` antes desta migration,
  então o índice novo não encontra duplicatas que o antigo não encontrava.

``downgrade``: **aborta** se houver run ``PAUSED`` (o CHECK antigo não a aceitaria; retome ou
cancele essas sessões e reaplique); senão restaura o CHECK e o índice da v4_0016.

Revision ID: v4_0019_run_paused
Revises: v4_0018_slice_description
Create Date: 2026-11-16
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0019_run_paused"
down_revision: str | None = "v4_0018_slice_description"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = f"{SCHEMA}.orch_run"
CHECK = "ck_orch_run_status"
INDEX = "uq_orch_run_tenant_em_andamento"
STATUSES = "'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED'"
OLD_STATUSES = "'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'COMPLETED', 'FAILED', 'CANCELLED'"
IN_PROGRESS = "status IN ('RUNNING', 'WAITING_HUMAN', 'PAUSED')"
OLD_IN_PROGRESS = "status IN ('RUNNING', 'WAITING_HUMAN')"


def _replace(statuses: str, in_progress: str) -> None:
    # Same calls as v4_0002 for ``ck_orch_run_step_kind``: alembic resolves the name through
    # the ``OwnBase`` naming convention, as the baseline did when it created it.
    op.drop_constraint(CHECK, "orch_run", schema=SCHEMA, type_="check")
    op.create_check_constraint(CHECK, "orch_run", f"status IN ({statuses})", schema=SCHEMA)
    op.execute(f"DROP INDEX {SCHEMA}.{INDEX}")
    op.execute(f"CREATE UNIQUE INDEX {INDEX} ON {TABLE} (tenant_id) WHERE {in_progress}")


def upgrade() -> None:
    _replace(STATUSES, IN_PROGRESS)


def downgrade() -> None:
    paused = (
        op.get_bind()
        .execute(sa.text(f"SELECT count(*) FROM {TABLE} WHERE status = 'PAUSED'"))  # noqa: S608
        .scalar_one()
    )
    if paused:
        raise RuntimeError(
            f"v4_0019: {paused} run(s) PAUSED. Retome ou cancele essas sessões e reaplique o "
            "downgrade."
        )
    _replace(OLD_STATUSES, OLD_IN_PROGRESS)
