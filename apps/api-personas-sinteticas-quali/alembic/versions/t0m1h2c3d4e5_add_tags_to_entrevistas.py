"""add tags to entrevistas

Adiciona `personas.entrevistas.tags` (ARRAY(Text), nullable), na mesma forma de
`personas.grupos_persona.tags`: a pesquisa quali passa a ser marcada como o grupo.
`PUT /entrevistas/{id}` grava; lista vazia limpa. NULL = pesquisa sem tag (todas as
antigas); não há backfill.

Upgrade idempotente (checa a coluna antes de adicionar), como a `m3f4a5b6c7d8`: o
banco dev pode já estar à frente do histórico de migrations.

Revision ID: t0m1h2c3d4e5
Revises: q7j8e9f0a1b2
Create Date: 2026-10-06 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 't0m1h2c3d4e5'
# Descende da ponta da develop. Se as migrations do UX lab (r8k9f0a1b2c3,
# s9l0g1b2c3d4) entrarem antes desta, ela passa a descender da s9l0g1b2c3d4.
down_revision: Union[str, Sequence[str], None] = 'q7j8e9f0a1b2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _tem_coluna_tags() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("entrevistas", schema="personas")}
    return "tags" in cols


def upgrade() -> None:
    if _tem_coluna_tags():
        return
    op.add_column(
        'entrevistas',
        sa.Column('tags', sa.ARRAY(sa.Text), nullable=True),
        schema='personas',
    )


def downgrade() -> None:
    if not _tem_coluna_tags():
        return
    op.drop_column('entrevistas', 'tags', schema='personas')
