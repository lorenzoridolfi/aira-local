"""fatia de dossiê removível: ai_crew.dossier_slice.removed_at

O Estúdio apaga e move documentos de um dossiê, mas a fatia não tinha como sair: as versões
publicadas são imutáveis (INV-10) e o ``expert_dossier_slice`` de versões antigas de agente
aponta para ela. ``removed_at`` tira a fatia do acervo sem apagar nada: a ficha, a contagem,
os vínculos novos e o motor deixam de vê-la; o histórico fica.

O ``UNIQUE (dossier_id, filename)`` vira índice parcial sobre as fatias vivas, para que o
nome de uma fatia removida possa ser usado de novo (um documento novo, outra identidade) e
para que mover para um dossiê que já teve um documento com aquele nome não esbarre nele.

``downgrade``: as fatias removidas voltam ao acervo. Falha (o ``UNIQUE`` antigo não volta)
se um dossiê tiver uma fatia removida e uma viva com o mesmo nome.

Revision ID: v4_0015_dossier_slice_removed
Revises: v4_0014_client_layer
Create Date: 2026-10-23
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0015_dossier_slice_removed"
down_revision: str | None = "v4_0014_client_layer"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "ai_crew.dossier_slice"
UNIQUE = "uq_dossier_slice_arquivo"


def upgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} ADD COLUMN removed_at TIMESTAMPTZ NULL")
    op.execute(f"ALTER TABLE {TABLE} DROP CONSTRAINT {UNIQUE}")
    op.execute(
        f"CREATE UNIQUE INDEX {UNIQUE} ON {TABLE} (dossier_id, filename) WHERE removed_at IS NULL"
    )


def downgrade() -> None:
    op.execute(f"DROP INDEX ai_crew.{UNIQUE}")
    op.execute(f"ALTER TABLE {TABLE} ADD CONSTRAINT {UNIQUE} UNIQUE (dossier_id, filename)")
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN removed_at")
