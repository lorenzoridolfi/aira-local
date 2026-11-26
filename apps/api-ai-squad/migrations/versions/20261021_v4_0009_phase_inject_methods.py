"""corte autorado de métodos por fase: ai_crew.orch_phase_settings.inject_methods

MET-08 (C7). Quantos métodos da lente entram na fase, gravado pelo admin/Estúdio. ``NULL`` =
sem corte (todos os métodos da lente); ``0`` = nenhum; ``N`` = os N primeiros. Negativo é
recusado pelo ``CHECK`` (o nome segue a ``NAMING_CONVENTION`` do ``OwnBase``, para o
``PhaseSettingsModel`` bater sem diff no autogenerate).

``downgrade``: tira o ``CHECK`` e a coluna; o corte gravado se perde.

Revision ID: v4_0009_phase_inject_methods
Revises: v4_0008_purge_archived
Create Date: 2026-10-21
"""

from collections.abc import Sequence

from alembic import op

revision: str = "v4_0009_phase_inject_methods"
down_revision: str | None = "v4_0008_purge_archived"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = f"{SCHEMA}.orch_phase_settings"
CHECK = "ck_orch_phase_settings_inject_methods"


def upgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} ADD COLUMN inject_methods INTEGER NULL")
    op.execute(
        f"ALTER TABLE {TABLE} ADD CONSTRAINT {CHECK} "
        "CHECK (inject_methods IS NULL OR inject_methods >= 0)"
    )


def downgrade() -> None:
    op.execute(f"ALTER TABLE {TABLE} DROP CONSTRAINT {CHECK}")
    op.execute(f"ALTER TABLE {TABLE} DROP COLUMN inject_methods")
