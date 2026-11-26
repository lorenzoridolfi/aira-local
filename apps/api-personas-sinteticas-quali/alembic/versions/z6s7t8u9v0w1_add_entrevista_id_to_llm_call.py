"""add entrevista_id to personas.llm_call

Relatório de uso da LLM da geração de pesquisa (PRP-01): cada chamada da pesquisa
(questionário, entrevista, sínteses) passa a carregar o id da entrevista.

- Coluna `entrevista_id` text NULL, sem FK (o log sobrevive à exclusão da pesquisa).
- Índice `(entrevista_id, created_at)`: o relatório lê por pesquisa, em ordem.
- Backfill: as linhas `quali_*` gravadas antes desta revision têm o id da entrevista
  no `correlation_id` (as rotas abrem `generation_usage_scope(..., entrevista_id)`);
  copia-se só quando esse id existe em `personas.entrevistas`.

Upgrade idempotente, como a `y5r6s7t8u9v0` (o banco dev pode estar à frente).

Revision ID: z6s7t8u9v0w1
Revises: y5r6s7t8u9v0
Create Date: 2026-11-09 12:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'z6s7t8u9v0w1'
down_revision: Union[str, Sequence[str], None] = 'y5r6s7t8u9v0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABELA = "llm_call"
SCHEMA = "personas"
COLUNA = "entrevista_id"
INDICE = "ix_llm_call_entrevista_created"

# Só preenche o que ainda está vazio: rodar de novo não muda nada.
BACKFILL = sa.text(
    r"""
    UPDATE personas.llm_call AS c
       SET entrevista_id = c.correlation_id
     WHERE c.entrevista_id IS NULL
       AND c.operation LIKE 'quali\_%'
       AND EXISTS (
           SELECT 1 FROM personas.entrevistas e WHERE e.id = c.correlation_id
       )
    """
)


def _inspector():
    return sa.inspect(op.get_bind())


def _tem_coluna() -> bool:
    return any(c["name"] == COLUNA for c in _inspector().get_columns(TABELA, schema=SCHEMA))


def _tem_indice() -> bool:
    return any(i["name"] == INDICE for i in _inspector().get_indexes(TABELA, schema=SCHEMA))


def upgrade() -> None:
    if not _tem_coluna():
        op.add_column(TABELA, sa.Column(COLUNA, sa.Text(), nullable=True), schema=SCHEMA)
    if not _tem_indice():
        op.create_index(INDICE, TABELA, [COLUNA, "created_at"], schema=SCHEMA)
    op.execute(BACKFILL)


def downgrade() -> None:
    if _tem_indice():
        op.drop_index(INDICE, table_name=TABELA, schema=SCHEMA)
    if _tem_coluna():
        op.drop_column(TABELA, COLUNA, schema=SCHEMA)
