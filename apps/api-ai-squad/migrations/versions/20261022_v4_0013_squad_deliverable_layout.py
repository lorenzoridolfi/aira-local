"""layout do entregável escolhido pelo squad: ai_crew.squad_version.deliverable_layout

O Estúdio deixa o autor escolher as abas do entregável e os componentes de cada uma, mas
até aqui isso só vivia na aba do navegador. ``deliverable_layout`` guarda a escolha no
formato que a sala desenha (``ReadoutComposto``): ``{"cabecalho": slug, "abas": [{"value",
"label", "modulos": [slug | [slug, ...]]}]}``. ``NULL`` = não declarado: a sala segue com o
desenho do template.

Faz parte do conteúdo da versão (entra no ``content_hash``): trocar de abas é versão nova,
como trocar de fase.

``downgrade``: tira a coluna; os layouts gravados se perdem.

Revision ID: v4_0013_squad_deliverable_layout
Revises: v4_0012_acervo_aditivo
Create Date: 2026-10-22
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0013_squad_deliverable_layout"
down_revision: str | None = "v4_0012_acervo_aditivo"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

TABLE = "ai_crew.squad_version"


def upgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} ADD COLUMN deliverable_layout JSONB NULL")


def downgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN deliverable_layout")
