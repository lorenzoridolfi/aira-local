"""add setup_correlation_id to entrevistas

Adiciona `personas.entrevistas.setup_correlation_id` (Text, nullable): o `setup_id`
que o front gera na sessão de montagem do roteiro e envia tanto em
`POST /personas/questionarios/gerar` quanto ao iniciar a pesquisa.

O custo LLM da pesquisa é agregado por `correlation_id = entrevista_id`, mas o
roteiro é gerado ANTES de a entrevista existir e é regenerado várias vezes até o
usuário aprovar. Persistir o `setup_id` aqui é o que liga o custo do setup ao da
pesquisa que nasceu dele — sem isso, as gerações de roteiro ficam órfãs no ledger.

NULL = pesquisa criada sem `setup_id` (front antigo, ou fluxo v1 por upload); sem
backfill possível.

Upgrade idempotente (checa a coluna antes de adicionar): o banco dev pode já estar à
frente do histórico de migrations. Ref: project_personas_alembic_dup_revision.

Revision ID: o5h6c7d8e9f0
Revises: n4g5b6c7d8e9
Create Date: 2026-08-25 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'o5h6c7d8e9f0'
down_revision: Union[str, Sequence[str], None] = 'n4g5b6c7d8e9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _tem_coluna_setup_correlation_id() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("entrevistas", schema="personas")}
    return "setup_correlation_id" in cols


def upgrade() -> None:
    if _tem_coluna_setup_correlation_id():
        return
    op.add_column(
        'entrevistas',
        sa.Column('setup_correlation_id', sa.Text(), nullable=True),
        schema='personas',
    )


def downgrade() -> None:
    if not _tem_coluna_setup_correlation_id():
        return
    op.drop_column('entrevistas', 'setup_correlation_id', schema='personas')
