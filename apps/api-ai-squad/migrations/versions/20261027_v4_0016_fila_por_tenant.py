"""fila por tenant: no máximo uma run em andamento por tenant (FILA-04)

O worker só toma a cabeça da fila de um tenant sem run ``RUNNING``/``WAITING_HUMAN``
(``PostgresRunLeaseManager.claim``). O índice único parcial
``uq_orch_run_tenant_em_andamento`` é a garantia no banco para a corrida que a consulta não
fecha (várias instâncias de worker).

O índice não nasce sobre o legado do paralelismo (tenant com 2+ runs em andamento). Antes de
criá-lo, a migration confere as duplicatas e **aborta** com a lista dos tenants (FILA-17): o
claim novo já impede novas, então basta esperar as duplicatas terminarem e reaplicar.

``downgrade``: remove o índice; nada mais muda.

Revision ID: v4_0016_fila_por_tenant
Revises: v4_0015_dossier_slice_removed
Create Date: 2026-10-27
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0016_fila_por_tenant"
down_revision: str | None = "v4_0015_dossier_slice_removed"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "ai_crew.orch_run"
INDEX = "uq_orch_run_tenant_em_andamento"
IN_PROGRESS = "status IN ('RUNNING', 'WAITING_HUMAN')"


def upgrade() -> None:
    duplicates = (
        op.get_bind()
        .execute(
            sa.text(
                f"SELECT tenant_id, count(*) AS runs FROM {TABLE} "  # noqa: S608
                f"WHERE {IN_PROGRESS} GROUP BY tenant_id HAVING count(*) > 1 ORDER BY tenant_id"
            )
        )
        .all()
    )
    if duplicates:
        found = ", ".join(f"{row.tenant_id} ({row.runs})" for row in duplicates)
        raise RuntimeError(
            f"v4_0016: tenants com mais de uma run em andamento: {found}. Aguarde terminarem "
            "(o claim novo já impede novas) e reaplique."
        )
    op.execute(f"CREATE UNIQUE INDEX {INDEX} ON {TABLE} (tenant_id) WHERE {IN_PROGRESS}")


def downgrade() -> None:
    op.execute(f"DROP INDEX ai_crew.{INDEX}")
