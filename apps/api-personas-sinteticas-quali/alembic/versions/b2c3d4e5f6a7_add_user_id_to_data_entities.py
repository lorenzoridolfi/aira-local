"""add user_id to data entities

Revision ID: b2c3d4e5f6a7
Revises: a81d87e05bca
Create Date: 2026-05-23 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b2c3d4e5f6a7'
down_revision: Union[str, Sequence[str], None] = 'a81d87e05bca'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('personas',         sa.Column('user_id', sa.String(36), nullable=True), schema='personas')
    op.add_column('entrevistas',      sa.Column('user_id', sa.String(36), nullable=True), schema='personas')
    op.add_column('preview_personas', sa.Column('user_id', sa.String(36), nullable=True), schema='personas')
    op.create_index('ix_personas_user_id',         'personas',         ['user_id'], schema='personas')
    op.create_index('ix_entrevistas_user_id',      'entrevistas',      ['user_id'], schema='personas')
    op.create_index('ix_preview_personas_user_id', 'preview_personas', ['user_id'], schema='personas')


def downgrade() -> None:
    op.drop_index('ix_preview_personas_user_id', table_name='preview_personas', schema='personas')
    op.drop_index('ix_entrevistas_user_id',      table_name='entrevistas',      schema='personas')
    op.drop_index('ix_personas_user_id',         table_name='personas',         schema='personas')
    op.drop_column('preview_personas', 'user_id', schema='personas')
    op.drop_column('entrevistas',      'user_id', schema='personas')
    op.drop_column('personas',         'user_id', schema='personas')
