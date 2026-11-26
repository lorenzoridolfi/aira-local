"""add citacoes column to sinteses_entrevista

Adiciona a coluna `citacoes` (Text, nullable) em `personas.sinteses_entrevista`
para armazenar, em JSON, os destaques (respostas verbatim das personas) extraídos
junto com a síntese de cada bloco. Registros existentes ficam com `null`
(o frontend trata como `[]`).

Idempotente: verifica a existência da coluna antes de criar/remover para
convergir o alembic_version sem erro em bancos onde já tenha sido aplicada.

Revision ID: i9d0e1f2a3b4
Revises: h8c9d0e1f2a3
Create Date: 2026-06-26 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'i9d0e1f2a3b4'
down_revision: Union[str, Sequence[str], None] = 'h8c9d0e1f2a3'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_column(inspector, table: str, column: str, schema: str) -> bool:
    if not inspector.has_table(table, schema=schema):
        return False
    return any(c['name'] == column for c in inspector.get_columns(table, schema=schema))


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if _has_column(inspector, 'sinteses_entrevista', 'citacoes', 'personas'):
        return
    op.add_column(
        'sinteses_entrevista',
        sa.Column('citacoes', sa.Text(), nullable=True),
        schema='personas',
    )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not _has_column(inspector, 'sinteses_entrevista', 'citacoes', 'personas'):
        return
    op.drop_column('sinteses_entrevista', 'citacoes', schema='personas')
