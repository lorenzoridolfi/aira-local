"""anexos da home: etapa, resumo e código de falha do documento (ANX-03, ANX-04, ANX-25)

Só aditiva, em ``orch_document``:

* ``stage`` (``varchar(16) NULL``): etapa do pipeline do anexo (``stored``, ``extracting``,
  ``indexing``, ``summarizing``); ``NULL`` em estado terminal ou fora de anexo.
* ``summary`` (``text NULL``): resumo do anexo; nunca sai em rota pública (D-3).
* ``summary_status`` (``varchar(16) NULL``): ``PENDING``, ``READY``, ``FAILED``; ``NULL`` = sem
  resumo (anexos antigos, dossiês, entregáveis).
* ``failure_code`` (``varchar(32) NULL``): código fechado da falha (design §3.5).

As linhas existentes ficam com as quatro colunas ``NULL``.

``downgrade``: remove as quatro colunas.

Revision ID: v4_0017_attachment_summary
Revises: v4_0016_fila_por_tenant
Create Date: 2026-10-28
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0017_attachment_summary"
down_revision: str | None = "v4_0016_fila_por_tenant"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = "orch_document"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("stage", sa.String(16), nullable=True), schema=SCHEMA)
    op.add_column(TABLE, sa.Column("summary", sa.Text(), nullable=True), schema=SCHEMA)
    op.add_column(TABLE, sa.Column("summary_status", sa.String(16), nullable=True), schema=SCHEMA)
    op.add_column(TABLE, sa.Column("failure_code", sa.String(32), nullable=True), schema=SCHEMA)


def downgrade() -> None:
    for column in ("failure_code", "summary_status", "summary", "stage"):
        op.drop_column(TABLE, column, schema=SCHEMA)
