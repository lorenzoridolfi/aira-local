"""add sinteses_gerais_entrevista table

Adiciona a tabela `personas.sinteses_gerais_entrevista` para armazenar
a síntese geral de uma entrevista (payload JSON/texto único por entrevista).

Idempotente: esta migração originalmente compartilhava o revision id
`g7b8c9d0e1f2` com a migração de grupos_persona, então em bancos onde ela já
havia sido aplicada sob aquele id a tabela já existe. O upgrade verifica a
existência antes de criar para convergir o alembic_version sem `DuplicateTable`,
mantendo o comportamento correto em bancos novos.

Revision ID: h8c9d0e1f2a3
Revises: g7b8c9d0e1f2
Create Date: 2026-06-24 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'h8c9d0e1f2a3'
down_revision: Union[str, Sequence[str], None] = 'g7b8c9d0e1f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())

    if inspector.has_table('sinteses_gerais_entrevista', schema='personas'):
        # Já aplicada sob o revision id antigo (g7b8c9d0e1f2): garante apenas o
        # índice e deixa o Alembic carimbar a versão (no-op de schema).
        existing_indexes = {
            ix['name']
            for ix in inspector.get_indexes(
                'sinteses_gerais_entrevista', schema='personas'
            )
        }
        if 'ix_sinteses_gerais_entrevista_entrevista_id' not in existing_indexes:
            op.create_index(
                'ix_sinteses_gerais_entrevista_entrevista_id',
                'sinteses_gerais_entrevista',
                ['entrevista_id'],
                schema='personas',
            )
        return

    op.create_table(
        'sinteses_gerais_entrevista',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('entrevista_id', sa.String(36), nullable=True),
        sa.Column('payload', sa.Text(), nullable=True),
        sa.Column('criado_em', sa.String(50), nullable=True),
        schema='personas',
    )
    op.create_index(
        'ix_sinteses_gerais_entrevista_entrevista_id',
        'sinteses_gerais_entrevista',
        ['entrevista_id'],
        schema='personas',
    )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table('sinteses_gerais_entrevista', schema='personas'):
        return
    op.drop_index(
        'ix_sinteses_gerais_entrevista_entrevista_id',
        table_name='sinteses_gerais_entrevista',
        schema='personas',
    )
    op.drop_table('sinteses_gerais_entrevista', schema='personas')
