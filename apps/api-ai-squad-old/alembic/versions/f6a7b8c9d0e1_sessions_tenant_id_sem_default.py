"""sessions.tenant_id perde o server_default de bypass

Revision ID: f6a7b8c9d0e1
Revises: 8b1e4c9a2d70 (a coluna nasceu na e5f6a7b8c9d0)
Create Date: 2026-09-02 00:00:00.000000

Parte da feature `squad-sessoes-tenant-real-do-token`.

A `e5f6a7b8c9d0` criou a coluna `NOT NULL` com `server_default` = tenant de bypass
(`00000000-0000-0000-0000-000000000000`) porque o default DO SERVIDOR **era** o backfill do
`ADD COLUMN`: as sessões que já existiam ganharam um tenant num passo só, sem `UPDATE`
separado e sem um `NULL` permanente que todo filtro tivesse de tratar. Aquela função está
cumprida e não se repete.

O que sobrou do default é rede: `store.create_session` exige `tenant_id` desde a feature
anterior, então o único efeito de mantê-lo seria transformar um caminho de escrita que
esquecesse o campo em vazamento SILENCIOSO para o balde compartilhado — exatamente o
defeito que a `api-personas` levou 13 dias para enxergar (personas e previews continuaram
nascendo no tenant `0000…` por meses, escondidos pelo `server_default` do ORM). Sem o
default, o mesmo esquecimento vira `NotNullViolation` no INSERT: alto e imediato.

⚠ ESTA MIGRATION NÃO TOCA DADO. O acervo existente (medido em 02/09/2026: 36 sessões, 100%
no tenant de bypass) é movido por RUNBOOK, não por migration — o tenant de destino é o UUID
de um cliente específico de um banco específico, e cravá-lo aqui o aplicaria a qualquer
ambiente que rodasse o Alembic, inclusive onde esse tenant não existe. A `api-personas` pôde
usar migration porque lá o destino era DERIVÁVEL (`JOIN public.users ON u.id = t.user_id`);
aqui `crew.sessions` não tem coluna de dono (decisão C-1). Ver
`.specs/features/squad-sessoes-tenant-real-do-token/runbook-backfill.md`.

`downgrade()` recoloca o default histórico, para que a `e5f6a7b8c9d0` continue reversível a
partir daqui.
"""

import os
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f6a7b8c9d0e1"
# ⚠ O head NÃO é a `e5f6a7b8c9d0` (a revisão que criou a coluna): depois dela vieram
# `707c3224e148` e `8b1e4c9a2d70`, do schema `ai_crew`. Encadear na revisão "temática"
# em vez de no head cria uma SEGUNDA cabeça, e o `upgrade head` passa a falhar com
# "Multiple head revisions are present" — em toda a suíte `-m pg` e no boot.
down_revision: Union[str, Sequence[str], None] = "8b1e4c9a2d70"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Mesma fonte de `models.SCHEMA` e `Settings.db_schema`. Sem default: o serviço exige
# CREW_DB_SCHEMA no boot, e uma migration que assumisse `crew` poderia alterar a coluna no
# schema errado quando o operador usa outro.
_SCHEMA = os.environ.get("CREW_DB_SCHEMA") or ""
if not _SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o schema `ai_squad` do api-ai-squad-legacy)."
    )

# O valor histórico do default. Cópia literal, e não import de `models.py`: o que uma
# migration grava é história, e não pode mudar por edição de código meses depois.
_DEFAULT_DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    op.alter_column(
        "sessions",
        "tenant_id",
        server_default=None,
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.alter_column(
        "sessions",
        "tenant_id",
        server_default=_DEFAULT_DEV_TENANT_ID,
        schema=_SCHEMA,
    )
