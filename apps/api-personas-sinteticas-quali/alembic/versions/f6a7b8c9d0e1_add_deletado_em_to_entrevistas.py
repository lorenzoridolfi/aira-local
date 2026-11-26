"""add deletado_em (soft-delete) to entrevistas

Adiciona a coluna `personas.entrevistas.deletado_em` (String(50) ISO, nullable,
indexada) para suportar soft-delete de entrevistas. NULL = ativa; sem backfill.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-06-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f6a7b8c9d0e1'
down_revision: Union[str, Sequence[str], None] = 'e5f6a7b8c9d0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'entrevistas',
        sa.Column('deletado_em', sa.String(50), nullable=True),
        schema='personas',
    )
    op.create_index(
        'ix_personas_entrevistas_deletado_em',
        'entrevistas',
        ['deletado_em'],
        schema='personas',
    )


def downgrade() -> None:
    op.drop_index(
        'ix_personas_entrevistas_deletado_em',
        table_name='entrevistas',
        schema='personas',
    )
    op.drop_column('entrevistas', 'deletado_em', schema='personas')
