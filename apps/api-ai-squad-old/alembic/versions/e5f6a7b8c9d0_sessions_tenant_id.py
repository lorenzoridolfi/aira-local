"""sessions.tenant_id: vincula cada sessão ao cliente dono

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-08-17 00:00:00.000000

Parte da feature `squad-sessoes-por-tenant`. Até aqui as sessões do serviço não tinham
vínculo NENHUM com tenant — não era filtro faltando numa rota, o conceito não existia:
`GET /squad/sessions` devolvia as sessões de todos os clientes, com o texto do desafio.

A coluna nasce `NOT NULL` com `server_default` = tenant de dev
(`00000000-0000-0000-0000-000000000000`, a mesma constante de bypass que o gateway e o
personas já usam). O DEFAULT DO SERVIDOR **É** o backfill (decisão C-2): as linhas
existentes ganham o tenant de dev no mesmo passo do `ADD COLUMN`, sem `UPDATE` separado e
sem um `NULL` permanente que todo filtro tivesse de tratar. As sessões antigas seguem
existindo e ficam visíveis a quem estiver no tenant de dev — que é o mesmo balde onde o
gateway já joga qualquer JWT sem claim `tenant_id`.

`artifacts` e `chat` NÃO ganham a coluna, de propósito: todo acesso a elas passa por
`fetch_session`, que já é escopado. Denormalizar abriria divergência sem ganho.
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "e5f6a7b8c9d0"
down_revision: Union[str, Sequence[str], None] = "d4e5f6a7b8c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Mesma fonte de `models.SCHEMA` e `Settings.db_schema`. Sem default: o serviço exige
# CREW_DB_SCHEMA no boot, e uma migration que assumisse `crew` poderia criar a coluna no
# schema errado quando o operador usa outro.
_SCHEMA = os.environ.get("CREW_DB_SCHEMA") or ""
if not _SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o schema `ai_squad` do api-ai-squad-legacy)."
    )

# Cópia da constante de `models.py`/`tenant.py`. Uma migration não importa módulo da app:
# o valor dela é histórico e não pode mudar por edição de código meses depois.
_DEFAULT_DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"

_IX_TENANT = f"ix_{_SCHEMA}_sessions_tenant_id"


def upgrade() -> None:
    op.add_column(
        "sessions",
        sa.Column(
            "tenant_id",
            sa.Text(),
            nullable=False,
            server_default=_DEFAULT_DEV_TENANT_ID,
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _IX_TENANT, "sessions", ["tenant_id"], unique=False, schema=_SCHEMA
    )


def downgrade() -> None:
    op.drop_index(_IX_TENANT, table_name="sessions", schema=_SCHEMA)
    op.drop_column("sessions", "tenant_id", schema=_SCHEMA)
