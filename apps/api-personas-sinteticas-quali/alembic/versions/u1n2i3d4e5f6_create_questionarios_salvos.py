"""create questionarios_salvos

Cria `personas.questionarios_salvos`: a biblioteca de questionários da pesquisa
quali, por cliente. `blocos` é JSONB com a lista `{titulo_bloco, perguntas}` do
roteiro da v2. A UNIQUE (tenant_id, nome) é o que impede dois homônimos no mesmo
cliente, inclusive quando dois salvamentos correm juntos; o nome chega aqui já
sem espaços nas pontas.

`user_id` é uuid como nas outras tabelas, sem FK para `public.users`: guarda
quem salvou por último, e a linha pertence ao tenant, não a ele.

Upgrade idempotente (checa a tabela antes de criar), como a `t0m1h2c3d4e5`: o
banco dev pode já estar à frente do histórico de migrations.

Revision ID: u1n2i3d4e5f6
Revises: t0m1h2c3d4e5
Create Date: 2026-10-06 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'u1n2i3d4e5f6'
down_revision: Union[str, Sequence[str], None] = 't0m1h2c3d4e5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_TABELA = 'questionarios_salvos'


def _tem_tabela() -> bool:
    inspector = sa.inspect(op.get_bind())
    return _TABELA in inspector.get_table_names(schema='personas')


def upgrade() -> None:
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


def downgrade() -> None:
    if not _tem_tabela():
        return
    op.drop_index('ix_questionarios_salvos_tenant_id', table_name=_TABELA, schema='personas')
    op.drop_table(_TABELA, schema='personas')
