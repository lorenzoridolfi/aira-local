"""sessions.models_effective: registra o modelo que de fato rodou a sessão

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-07-25 00:00:00.000000

Parte da feature `api-ai-squad-sem-defaults`. A coluna `models` guarda só o OVERRIDE
pedido pelo cliente — quase sempre nulo. O par que de fato rodou (fases e síntese) vinha
da config do processo, que muda quando o secret muda: não havia como, olhando uma sessão
antiga, dizer qual modelo produziu aquele entregável.

`models_effective` grava esse par na criação, resolvido de config + override:
`{"geral": "azure:gpt-5.4", "synth": "azure:gpt-5.4"}`.

Nullable de propósito: as sessões anteriores a esta revisão não têm como ser
retroalimentadas (a config do momento se perdeu), e inventar um valor seria pior que o
nulo honesto — o consumidor distingue "não registrado" de "rodou com X".
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "c3d4e5f6a7b8"
down_revision: Union[str, Sequence[str], None] = "b2c3d4e5f6a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Mesma fonte de `models.SCHEMA` e `Settings.db_schema`. Sem default: o serviço passou a
# exigir CREW_DB_SCHEMA no boot, e uma migration que assumisse `crew` poderia criar a coluna
# no schema errado quando o operador usa outro.
_SCHEMA = os.environ.get("CREW_DB_SCHEMA") or ""
if not _SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o schema `ai_squad` do api-ai-squad-legacy)."
    )


def upgrade() -> None:
    op.add_column(
        "sessions",
        sa.Column("models_effective", sa.Text(), nullable=True),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    op.drop_column("sessions", "models_effective", schema=_SCHEMA)
