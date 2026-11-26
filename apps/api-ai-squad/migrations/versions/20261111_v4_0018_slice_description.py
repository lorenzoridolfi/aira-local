"""descrição própria da fatia de dossiê

Só aditiva, em ``dossier_slice_version``:

* ``description`` (``text NULL``): descrição da fatia, editada pelo curador no Studio.
  ``NULL`` = sem descrição própria (a tela volta ao texto derivado das ``sources``).

As versões existentes ficam com ``NULL``; sem backfill, o trigger de imutabilidade não entra.

``downgrade``: remove a coluna.

Revision ID: v4_0018_slice_description
Revises: v4_0017_attachment_summary
Create Date: 2026-11-11
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "v4_0018_slice_description"
down_revision: str | None = "v4_0017_attachment_summary"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = "dossier_slice_version"


def upgrade() -> None:
    op.add_column(TABLE, sa.Column("description", sa.Text(), nullable=True), schema=SCHEMA)


def downgrade() -> None:
    op.drop_column(TABLE, "description", schema=SCHEMA)
