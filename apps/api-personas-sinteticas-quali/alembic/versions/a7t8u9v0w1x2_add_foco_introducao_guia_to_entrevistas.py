"""add foco, introducao e guia to entrevistas

Coerência da pesquisa quali (PC-03): além do objetivo, a entrevista guarda o que o
setup e o gerador de roteiro definiram, para a entrevista de cada persona e as
sínteses saberem do que é a pesquisa.

- `foco` (text, nullable): a chave do foco do setup (`FOCOS`), ou texto livre.
- `introducao` (text, nullable): o texto que a validação mostra ao entrevistado
  (marca, conceito ou proposta) antes das perguntas.
- `guia` (JSONB, nullable): a saída completa do processo do foco (follow-ups,
  perguntas de pesquisa, tópicos), como o gerador devolveu.

NULL nas pesquisas antigas, sem backfill: a entrevista e a síntese só usam o que
tem valor. Upgrade idempotente (checa cada coluna antes de adicionar), como a
`v2o3q4r5s6t7`: o banco dev pode já estar à frente do histórico de migrations.

Revision ID: a7t8u9v0w1x2
Revises: z6s7t8u9v0w1
Create Date: 2026-11-09 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'a7t8u9v0w1x2'
down_revision: Union[str, Sequence[str], None] = 'z6s7t8u9v0w1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABELA = "entrevistas"
SCHEMA = "personas"


def _colunas_novas() -> list[sa.Column]:
    # Construídas a cada chamada: um `sa.Column` não pode ser reaproveitado entre
    # duas tabelas (rodar o upgrade duas vezes no mesmo processo, como nos testes).
    return [
        sa.Column("foco", sa.Text(), nullable=True),
        sa.Column("introducao", sa.Text(), nullable=True),
        sa.Column("guia", postgresql.JSONB(), nullable=True),
    ]


def _colunas() -> set[str]:
    inspector = sa.inspect(op.get_bind())
    return {c["name"] for c in inspector.get_columns(TABELA, schema=SCHEMA)}


def upgrade() -> None:
    existentes = _colunas()
    for coluna in _colunas_novas():
        if coluna.name not in existentes:
            op.add_column(TABELA, coluna, schema=SCHEMA)


def downgrade() -> None:
    existentes = _colunas()
    for coluna in reversed(_colunas_novas()):
        if coluna.name in existentes:
            op.drop_column(TABELA, coluna.name, schema=SCHEMA)
