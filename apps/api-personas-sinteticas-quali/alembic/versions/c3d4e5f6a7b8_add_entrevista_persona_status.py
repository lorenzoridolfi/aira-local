"""add entrevista persona status tracking

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-05-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c3d4e5f6a7b8'
down_revision: Union[str, Sequence[str], None] = 'b2c3d4e5f6a7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'entrevista_persona_status',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('entrevista_id', sa.String(36), nullable=True, index=True),
        sa.Column('persona_id', sa.String(36), nullable=True),
        sa.Column('persona_nome', sa.Text(), nullable=True),
        sa.Column('status', sa.String(50), nullable=True),
        sa.Column('iniciado_em', sa.String(50), nullable=True),
        sa.Column('concluido_em', sa.String(50), nullable=True),
        sa.Column('erro', sa.Text(), nullable=True),
        schema='personas',
    )


def downgrade() -> None:
    op.drop_table('entrevista_persona_status', schema='personas')
