"""add questionario e grupo_id to entrevistas

A pesquisa quali passa a nascer como rascunho no `POST /pesquisas/setup`, e o
questionário fica gravado nela desde a geração:

- `questionario` (JSONB, nullable): a versão atual do questionário, na forma
  `[{titulo_bloco, perguntas}]` (a mesma de `questionarios_salvos.blocos`). Cada
  geração sobrescreve; não há histórico. NULL nas pesquisas antigas: a listagem
  converte o `roteiro` delas, não há backfill.
- `grupo_id` (varchar(36), nullable): o grupo do setup. Hoje o grupo da pesquisa sai
  das respostas, e o rascunho ainda não tem nenhuma.

Upgrade idempotente (checa cada coluna antes de adicionar), como a `t0m1h2c3d4e5`: o
banco dev pode já estar à frente do histórico de migrations.

Revision ID: v2o3q4r5s6t7
Revises: u1n2i3d4e5f6
Create Date: 2026-10-08 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'v2o3q4r5s6t7'
down_revision: Union[str, Sequence[str], None] = 'u1n2i3d4e5f6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _colunas() -> set[str]:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return {c["name"] for c in inspector.get_columns("entrevistas", schema="personas")}


def upgrade() -> None:
    cols = _colunas()
    if "questionario" not in cols:
        op.add_column(
            'entrevistas',
            sa.Column('questionario', postgresql.JSONB(), nullable=True),
            schema='personas',
        )
    if "grupo_id" not in cols:
        op.add_column(
            'entrevistas',
            sa.Column('grupo_id', sa.String(36), nullable=True),
            schema='personas',
        )


def downgrade() -> None:
    cols = _colunas()
    if "grupo_id" in cols:
        op.drop_column('entrevistas', 'grupo_id', schema='personas')
    if "questionario" in cols:
        op.drop_column('entrevistas', 'questionario', schema='personas')
