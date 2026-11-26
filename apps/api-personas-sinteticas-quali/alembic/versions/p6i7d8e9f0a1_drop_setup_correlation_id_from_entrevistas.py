"""drop setup_correlation_id from entrevistas

Remove `personas.entrevistas.setup_correlation_id`, a coluna-ponte criada por
`o5h6c7d8e9f0`. Ela existia porque uma pesquisa tinha DOIS `correlation_id`: o
roteiro era gerado antes de a entrevista existir, sob o `setup_id` do front, e a
pesquisa corria sob o `entrevista_id`. Toda pergunta de auditoria exigia um join
entre schemas.

A feature `quali-correlation-id-unico` inverteu a ordem — o id nasce no início
do setup, cunhado pelo servidor, e a entrevista o adota como PK. Q1 a Q5 caem num
`correlation_id` só, e a coluna deixa de ter função. Mantê-la nullable e
deprecada convidaria alguém a reintroduzir o join.

⚠️ **`downgrade` recria a coluna, mas NÃO os dados.** Não há migração possível de
volta: o `correlation_id` dos eventos `quali_questionnaire` antigos é o `setup_id`,
e depois deste drop nada no ledger o liga ao `entrevista_id`. As pesquisas já
criadas perdem a auditoria do custo de setup — custo aceito em D-04, mitigado pela
exportação obrigatória (RN-011) que precede este drop.

⚠️ **Ordem de deploy (RN-014).** Aplicar SOMENTE depois de o front estar em
produção. Rodar antes abre uma janela em que nem a coluna nem o id unificado
existem, e nessa janela o custo de setup é irrecuperável.

Upgrade idempotente (checa a coluna antes de agir), no mesmo padrão de
`o5h6c7d8e9f0`: o banco dev pode já estar à frente do histórico de migrations.

Revision ID: p6i7d8e9f0a1
Revises: o5h6c7d8e9f0
Create Date: 2026-08-27 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'p6i7d8e9f0a1'
down_revision: Union[str, Sequence[str], None] = 'o5h6c7d8e9f0'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _tem_coluna_setup_correlation_id() -> bool:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    cols = {c["name"] for c in inspector.get_columns("entrevistas", schema="personas")}
    return "setup_correlation_id" in cols


def upgrade() -> None:
    if not _tem_coluna_setup_correlation_id():
        return
    op.drop_column('entrevistas', 'setup_correlation_id', schema='personas')


def downgrade() -> None:
    # Recria a coluna VAZIA. Os vínculos antigos só existem no artefato exportado
    # antes do upgrade (RN-011) — restaurá-los é trabalho manual, não deste script.
    if _tem_coluna_setup_correlation_id():
        return
    op.add_column(
        'entrevistas',
        sa.Column('setup_correlation_id', sa.Text(), nullable=True),
        schema='personas',
    )
