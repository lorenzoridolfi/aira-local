"""align personas indexes to schema-prefixed convention and entrevistas NOT NULL

Realinha o banco ao models.py (fonte da verdade), eliminando o drift detectado:
- 8 índices renomeados para a convenção `ix_personas_<tabela>_<col>` (auto-naming
  do SQLAlchemy após as tabelas passarem ao schema `personas`). Mesmas colunas,
  só o nome muda.
- `entrevistas.total_personas` e `entrevistas.processadas` -> NOT NULL.
  Decisão DBDRIFT-04 (conservador): mantém o DEFAULT 0 no banco; só remove a
  nulabilidade. Tabela vazia no momento do apply -> SET NOT NULL sem backfill.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-06-14 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e5f6a7b8c9d0'
down_revision: Union[str, Sequence[str], None] = 'd4e5f6a7b8c9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# (nome_antigo, nome_novo) — todos no schema personas
INDEX_RENAMES = [
    ('ix_entrevistas_tenant_id', 'ix_personas_entrevistas_tenant_id'),
    ('ix_entrevistas_user_id', 'ix_personas_entrevistas_user_id'),
    ('ix_personas_user_id', 'ix_personas_personas_user_id'),
    ('ix_preview_personas_user_id', 'ix_personas_preview_personas_user_id'),
    ('ix_respostas_entrevista_entrevista_id', 'ix_personas_respostas_entrevista_entrevista_id'),
    ('ix_respostas_entrevista_persona_id', 'ix_personas_respostas_entrevista_persona_id'),
    ('ix_sinteses_entrevista_entrevista_id', 'ix_personas_sinteses_entrevista_entrevista_id'),
    ('ix_sinteses_perguntas_entrevista_id', 'ix_personas_sinteses_perguntas_entrevista_id'),
]


def upgrade() -> None:
    for old, new in INDEX_RENAMES:
        op.execute(f'ALTER INDEX personas."{old}" RENAME TO "{new}"')

    # NOT NULL mantendo o DEFAULT 0 existente (DBDRIFT-04 conservador)
    op.alter_column('entrevistas', 'total_personas',
                    existing_type=sa.Integer(),
                    nullable=False,
                    existing_server_default=sa.text('0'),
                    schema='personas')
    op.alter_column('entrevistas', 'processadas',
                    existing_type=sa.Integer(),
                    nullable=False,
                    existing_server_default=sa.text('0'),
                    schema='personas')


def downgrade() -> None:
    op.alter_column('entrevistas', 'processadas',
                    existing_type=sa.Integer(),
                    nullable=True,
                    existing_server_default=sa.text('0'),
                    schema='personas')
    op.alter_column('entrevistas', 'total_personas',
                    existing_type=sa.Integer(),
                    nullable=True,
                    existing_server_default=sa.text('0'),
                    schema='personas')

    for old, new in INDEX_RENAMES:
        op.execute(f'ALTER INDEX personas."{new}" RENAME TO "{old}"')
