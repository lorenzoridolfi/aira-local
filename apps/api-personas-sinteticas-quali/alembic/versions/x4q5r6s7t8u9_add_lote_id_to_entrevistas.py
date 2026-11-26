"""add lote_id to entrevistas

Teto "Pesquisas quali" da Capacidade do tenant: conta 1 por clique em "Criar
questionário"/"Usar questionário salvo", não 1 por grupo. Cada grupo do setup vira
uma linha em `entrevistas`; o `lote_id` (cunhado pelo servidor no clique) é o que
junta as linhas de um mesmo clique.

- `lote_id` (varchar(36), nullable): NULL nas pesquisas antigas — cada uma conta
  sozinha (`COALESCE(lote_id, id)`), sem backfill.
- índice `(tenant_id, lote_id)`: a contagem é por tenant.

Upgrade idempotente, como a `v2o3q4r5s6t7`.

Revision ID: x4q5r6s7t8u9
Revises: w3p4q5r6s7t8
Create Date: 2026-10-21 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'x4q5r6s7t8u9'
down_revision: Union[str, Sequence[str], None] = 'w3p4q5r6s7t8'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

INDICE = "ix_entrevistas_tenant_lote"


def _inspector():
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    insp = _inspector()
    if "lote_id" not in {c["name"] for c in insp.get_columns("entrevistas", schema="personas")}:
        op.add_column(
            'entrevistas',
            sa.Column('lote_id', sa.String(36), nullable=True),
            schema='personas',
        )
    if INDICE not in {i["name"] for i in insp.get_indexes("entrevistas", schema="personas")}:
        op.create_index(INDICE, 'entrevistas', ['tenant_id', 'lote_id'], schema='personas')


def downgrade() -> None:
    insp = _inspector()
    if INDICE in {i["name"] for i in insp.get_indexes("entrevistas", schema="personas")}:
        op.drop_index(INDICE, table_name='entrevistas', schema='personas')
    if "lote_id" in {c["name"] for c in insp.get_columns("entrevistas", schema="personas")}:
        op.drop_column('entrevistas', 'lote_id', schema='personas')
