"""merge squad_phase e participants

Revision ID: 7712d60036fe
Revises: e2b7d4c1a9f3, c5e8a1f4d7b2
Create Date: 2026-10-01 11:52:52.072289

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '7712d60036fe'
down_revision: Union[str, Sequence[str], None] = ('e2b7d4c1a9f3', 'c5e8a1f4d7b2')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass
