"""add objetivo (briefing) to entrevistas

Adiciona a coluna `personas.entrevistas.objetivo` (Text, nullable) para persistir o
objetivo da pesquisa informado na geração (`POST /entrevistas/v2/gerar`). Antes o
objetivo só existia transitoriamente no prompt da síntese e se perdia — a ficha da
research (aba Síntese) exibia o campo vazio ao reabrir a pesquisa. NULL = pesquisa
antiga sem objetivo capturado; sem backfill possível.

Upgrade idempotente (checa a coluna antes de adicionar): o banco dev pode já estar à
frente do histórico de migrations. Ref: project_personas_alembic_dup_revision.

Revision ID: m3f4a5b6c7d8
Revises: l2f3a4b5c6d7
Create Date: 2026-07-07 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'm3f4a5b6c7d8'
down_revision: Union[str, Sequence[str], None] = 'l2f3a4b5c6d7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _tem_coluna_objetivo() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("entrevistas", schema="personas")}
    return "objetivo" in cols


def upgrade() -> None:
    if _tem_coluna_objetivo():
        return
    op.add_column(
        'entrevistas',
        sa.Column('objetivo', sa.Text(), nullable=True),
        schema='personas',
    )


def downgrade() -> None:
    if not _tem_coluna_objetivo():
        return
    op.drop_column('entrevistas', 'objetivo', schema='personas')
