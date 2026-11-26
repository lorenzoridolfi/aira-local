"""add tenant_id to entrevistas

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-06-14 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd4e5f6a7b8c9'
down_revision: Union[str, Sequence[str], None] = 'c3d4e5f6a7b8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Tenant default de dev (bypass multi-tenant) — alinhado ao DEFAULT_DEV_TENANT_ID
# do gateway. Entrevistas legadas (sem tenant) são atribuídas a este tenant.
DEV_TENANT = '00000000-0000-0000-0000-000000000000'


def upgrade() -> None:
    op.add_column('entrevistas', sa.Column('tenant_id', sa.String(36), nullable=True), schema='personas')
    op.execute(
        f"UPDATE personas.entrevistas SET tenant_id = '{DEV_TENANT}' WHERE tenant_id IS NULL"
    )
    op.create_index('ix_entrevistas_tenant_id', 'entrevistas', ['tenant_id'], schema='personas')


def downgrade() -> None:
    op.drop_index('ix_entrevistas_tenant_id', table_name='entrevistas', schema='personas')
    op.drop_column('entrevistas', 'tenant_id', schema='personas')
