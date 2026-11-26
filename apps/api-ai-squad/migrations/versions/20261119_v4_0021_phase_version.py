"""refazer a fase guarda a versão anterior do documento: ``orch_phase_version``

Spec ``api-ai-squad-v4-versao-da-fase-refeita`` (VER-01, VER-05), revisando a D-11 da
``api-ai-squad-v4-pausar-sessao``: ao refazer desde a fase K, o worker copia o artefato ``PHASE``
de cada fase ≥ K para cá antes de apagar os passos. A fase refeita vira a versão seguinte.

* ``orch_phase_version``: ``(run_id, phase_key, version)`` único, ``version >= 1``,
  ``content`` (jsonb, o artefato como estava), ``created_at`` (quando a versão nasceu) e
  ``superseded_at`` (quando foi substituída); ``ON DELETE CASCADE`` no run.

Só cria tabela: nenhuma linha existente muda. ``downgrade`` apaga a tabela (as versões guardadas
se perdem; a versão atual de cada fase continua no passo vivo).

Revision ID: v4_0021_phase_version
Revises: v4_0020_run_context
Create Date: 2026-11-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "v4_0021_phase_version"
down_revision: str | None = "v4_0020_run_context"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

SCHEMA = "ai_crew"
TABLE = "orch_phase_version"


def upgrade() -> None:
    op.create_table(
        TABLE,
        sa.Column("id", sa.UUID(), server_default=sa.text("uuidv7()"), nullable=False),
        sa.Column("run_id", sa.UUID(), nullable=False),
        sa.Column("phase_key", sa.Text(), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("content", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "superseded_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("version >= 1", name="ck_orch_phase_version_version"),
        sa.ForeignKeyConstraint(
            ["run_id"],
            [f"{SCHEMA}.orch_run.id"],
            name="fk_orch_phase_version_run_id_orch_run",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name="pk_orch_phase_version"),
        sa.UniqueConstraint(
            "run_id",
            "phase_key",
            "version",
            name="uq_orch_phase_version_run_id_phase_key_version",
        ),
        schema=SCHEMA,
    )


def downgrade() -> None:
    op.drop_table(TABLE, schema=SCHEMA)
