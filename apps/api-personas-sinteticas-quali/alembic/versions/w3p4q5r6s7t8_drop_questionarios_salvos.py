"""drop questionarios_salvos

Remove `personas.questionarios_salvos`, a biblioteca de questionários criada na
`u1n2i3d4e5f6`. O reaproveitamento passou a vir de `entrevistas.questionario`
(`v2o3q4r5s6t7`): o setup lista o questionário das outras pesquisas do tenant, e a
biblioteca com nome saiu da aplicação. Os itens salvos nela se perdem.

Upgrade idempotente (checa a tabela antes de apagar), como a `u1n2i3d4e5f6`: o
banco dev pode já estar à frente do histórico de migrations. O downgrade recria a
tabela vazia, com a mesma DDL da criação.

Revision ID: w3p4q5r6s7t8
Revises: v2o3q4r5s6t7
Create Date: 2026-10-13 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'w3p4q5r6s7t8'
down_revision: Union[str, Sequence[str], None] = 'v2o3q4r5s6t7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABELA = 'questionarios_salvos'


def _tem_tabela() -> bool:
    inspector = sa.inspect(op.get_bind())
    return _TABELA in inspector.get_table_names(schema='personas')


def upgrade() -> None:
    if not _tem_tabela():
        return
    op.execute('DROP INDEX IF EXISTS personas.ix_questionarios_salvos_tenant_id')
    op.drop_table(_TABELA, schema='personas')


def downgrade() -> None:
    if _tem_tabela():
        return
    op.create_table(
        _TABELA,
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('tenant_id', sa.String(36), nullable=False),
        sa.Column('user_id', sa.Uuid(as_uuid=False), nullable=False),
        sa.Column('nome', sa.Text(), nullable=False),
        sa.Column('blocos', postgresql.JSONB(), nullable=False),
        sa.Column('criado_em', sa.String(50), nullable=False),
        sa.Column('atualizado_em', sa.String(50), nullable=False),
        sa.UniqueConstraint('tenant_id', 'nome', name='uq_questionarios_salvos_tenant_nome'),
        schema='personas',
    )
    op.create_index(
        'ix_questionarios_salvos_tenant_id', _TABELA, ['tenant_id'], schema='personas'
    )
