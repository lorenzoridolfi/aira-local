"""initial schema

Revision ID: a81d87e05bca
Revises:
Create Date: 2026-05-22 10:42:05.446486

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'a81d87e05bca'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE SCHEMA IF NOT EXISTS personas")

    op.create_table(
        "settings",
        sa.Column("key", sa.String(255), primary_key=True),
        sa.Column("value", sa.Text, nullable=True),
        schema="personas",
    )

    op.create_table(
        "personas",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("nome", sa.Text, nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        sa.Column("dados", sa.Text(), nullable=True),
        sa.Column("grupo", sa.Text, nullable=True),
        sa.Column("prompt_simulacao", sa.Text(), nullable=True),
        schema="personas",
    )

    op.create_table(
        "entrevistas",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("nome", sa.Text, nullable=True),
        sa.Column("arquivo_path", sa.Text, nullable=True),
        sa.Column("status", sa.String(50), nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        sa.Column("total_personas", sa.Integer, server_default="0"),
        sa.Column("processadas", sa.Integer, server_default="0"),
        sa.Column("roteiro", sa.Text(), nullable=True),
        schema="personas",
    )

    op.create_table(
        "respostas_entrevista",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("entrevista_id", sa.String(36), nullable=True),
        sa.Column("persona_id", sa.String(36), nullable=True),
        sa.Column("bloco", sa.Text, nullable=True),
        sa.Column("pergunta", sa.Text, nullable=True),
        sa.Column("resposta", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        schema="personas",
    )
    op.create_index("ix_respostas_entrevista_entrevista_id", "respostas_entrevista", ["entrevista_id"], schema="personas")
    op.create_index("ix_respostas_entrevista_persona_id", "respostas_entrevista", ["persona_id"], schema="personas")

    op.create_table(
        "sinteses_entrevista",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("entrevista_id", sa.String(36), nullable=True),
        sa.Column("bloco", sa.Text, nullable=True),
        sa.Column("sintese", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        schema="personas",
    )
    op.create_index("ix_sinteses_entrevista_entrevista_id", "sinteses_entrevista", ["entrevista_id"], schema="personas")

    op.create_table(
        "sinteses_perguntas",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("entrevista_id", sa.String(36), nullable=True),
        sa.Column("bloco", sa.Text, nullable=True),
        sa.Column("pergunta", sa.Text, nullable=True),
        sa.Column("sintese", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        schema="personas",
    )
    op.create_index("ix_sinteses_perguntas_entrevista_id", "sinteses_perguntas", ["entrevista_id"], schema="personas")

    op.create_table(
        "preview_personas",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("perfil", sa.Text(), nullable=True),
        sa.Column("criado_em", sa.String(50), nullable=True),
        sa.Column("instrucoes", sa.Text(), nullable=True),
        sa.Column("grupo", sa.Text, nullable=True),
        schema="personas",
    )

    op.create_table(
        "users",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("google_sub", sa.String(255), nullable=True, unique=True),
        sa.Column("email", sa.String(255), nullable=True),
        sa.Column("name", sa.Text, nullable=True),
        sa.Column("picture", sa.Text, nullable=True),
        sa.Column("password_hash", sa.Text, nullable=True),
        sa.Column("created_at", sa.String(50), nullable=True),
        sa.Column("last_login_at", sa.String(50), nullable=True),
        schema="personas",
    )


def downgrade() -> None:
    op.drop_table("users", schema="personas")
    op.drop_table("preview_personas", schema="personas")
    op.drop_index("ix_sinteses_perguntas_entrevista_id", table_name="sinteses_perguntas", schema="personas")
    op.drop_table("sinteses_perguntas", schema="personas")
    op.drop_index("ix_sinteses_entrevista_entrevista_id", table_name="sinteses_entrevista", schema="personas")
    op.drop_table("sinteses_entrevista", schema="personas")
    op.drop_index("ix_respostas_entrevista_persona_id", table_name="respostas_entrevista", schema="personas")
    op.drop_index("ix_respostas_entrevista_entrevista_id", table_name="respostas_entrevista", schema="personas")
    op.drop_table("respostas_entrevista", schema="personas")
    op.drop_table("entrevistas", schema="personas")
    op.drop_table("personas", schema="personas")
    op.drop_table("settings", schema="personas")
    op.execute("DROP SCHEMA IF EXISTS personas CASCADE")
