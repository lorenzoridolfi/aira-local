"""create personas.llm_call

Log de toda chamada à LLM da api-personas (relatório de uso da LLM, PRL-01..06):
uma linha por ida à rede (cada tentativa, retry e fallback JSON), ok ou erro, com
as mensagens enviadas (`input`), o texto exato do prompt (`prompt`), a resposta
(`output`), tokens, latência e a ligação ao tenant/usuário/grupo/persona.

- Sem FK (nem para `grupos_persona`, nem para `personas`, nem cross-schema): o log
  sobrevive à exclusão do grupo/persona.
- `tenant_id = 'unscoped'` quando a chamada foi feita fora do contexto de geração
  (PRL-04) — nunca descartada.
- Índices: `(grupo_id, created_at)` (relatório por grupo), `(persona_id)` (personas
  que hoje estão no grupo) e `(tenant_id, user_id, operation, created_at)` (atributos
  sugeridos antes de o grupo existir, PRL-12).

Upgrade idempotente, como a `x4q5r6s7t8u9`.

Revision ID: y5r6s7t8u9v0
Revises: x4q5r6s7t8u9
Create Date: 2026-11-09 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'y5r6s7t8u9v0'
down_revision: Union[str, Sequence[str], None] = 'x4q5r6s7t8u9'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABELA = "llm_call"
SCHEMA = "personas"
INDICES = {
    "ix_llm_call_grupo_created": ["grupo_id", "created_at"],
    "ix_llm_call_persona": ["persona_id"],
    "ix_llm_call_tenant_user_op_created": ["tenant_id", "user_id", "operation", "created_at"],
}


def _inspector():
    return sa.inspect(op.get_bind())


def upgrade() -> None:
    insp = _inspector()
    if not insp.has_table(TABELA, schema=SCHEMA):
        op.create_table(
            TABELA,
            sa.Column('id', sa.Uuid(as_uuid=False), primary_key=True),
            sa.Column('tenant_id', sa.Text(), nullable=False),
            sa.Column('correlation_id', sa.Text(), nullable=False),
            sa.Column('operation', sa.Text(), nullable=False),
            sa.Column('purpose', sa.Text(), nullable=False),
            sa.Column('model', sa.Text(), nullable=True),
            sa.Column('input', postgresql.JSONB(), nullable=False),
            sa.Column('prompt', sa.Text(), nullable=False),
            sa.Column(
                'request_meta',
                postgresql.JSONB(),
                nullable=False,
                server_default=sa.text("'{}'::jsonb"),
            ),
            sa.Column('output', postgresql.JSONB(), nullable=True),
            sa.Column('status', sa.Text(), nullable=False),
            sa.Column('error', sa.Text(), nullable=True),
            sa.Column('input_tokens', sa.Integer(), nullable=True),
            sa.Column('output_tokens', sa.Integer(), nullable=True),
            sa.Column('latency_ms', sa.Integer(), nullable=True),
            sa.Column('user_id', sa.Text(), nullable=True),
            sa.Column('user_name', sa.Text(), nullable=True),
            sa.Column('grupo_id', sa.Text(), nullable=True),
            sa.Column('persona_id', sa.Text(), nullable=True),
            sa.Column(
                'created_at',
                sa.DateTime(timezone=True),
                nullable=False,
                server_default=sa.text('now()'),
            ),
            sa.CheckConstraint("status IN ('ok', 'error')", name='ck_llm_call_status'),
            schema=SCHEMA,
        )
        insp = _inspector()
    existentes = {i["name"] for i in insp.get_indexes(TABELA, schema=SCHEMA)}
    for nome, colunas in INDICES.items():
        if nome not in existentes:
            op.create_index(nome, TABELA, colunas, schema=SCHEMA)


def downgrade() -> None:
    insp = _inspector()
    if insp.has_table(TABELA, schema=SCHEMA):
        op.drop_table(TABELA, schema=SCHEMA)
