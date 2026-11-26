"""associate personas entities to public.users (by email) + drop personas.users

Transfere as associações das entidades de personas para o usuário canônico em
`public.users` (api-app/Prisma), usando o **email** como chave de correspondência.
`public.users` é apenas lido/atualizado em dado; sua ESTRUTURA não é tocada.

upgrade():
  1. Deleta as linhas das 4 tabelas cujo `user_id` não mapeia por email
     (lixo: dono inexistente em `personas.users` ou email sem match em `public.users`).
  2. Remapeia `user_id`: `personas.users.id` -> `public.users.id` (join por email).
  3. Adiciona a coluna `tenant_id` (constante dev `0000*`) a `grupos_persona`,
     `personas`, `preview_personas` (Entrevista já tem `tenant_id`).
  4. Dropa a tabela `personas.users` (store de usuário local, agora obsoleto).

downgrade(): recria a estrutura de `personas.users` e remove as colunas/índices
`tenant_id`. ATENÇÃO: o remap de `user_id` e o delete de lixo NÃO são reversíveis
(ids públicos e linhas apagadas) — esta é uma migração de dados unidirecional.

Revision ID: j0e1f2a3b4c5
Revises: i9d0e1f2a3b4
Create Date: 2026-07-04 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'j0e1f2a3b4c5'
down_revision: Union[str, Sequence[str], None] = 'i9d0e1f2a3b4'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"

# Tabelas do schema personas que carregam `user_id`.
USER_TABLES = ["grupos_persona", "personas", "entrevistas", "preview_personas"]
# Subconjunto que ganha a NOVA coluna `tenant_id` (entrevistas já tem).
NEW_TENANT_TABLES = ["grupos_persona", "personas", "preview_personas"]


def upgrade() -> None:
    # 1. Remove linhas cujo dono não mapeia para public.users por email
    #    (dangling em personas.users ou email sem correspondência em public).
    for t in USER_TABLES:
        op.execute(
            f"""
            DELETE FROM personas.{t} AS e
            WHERE e.user_id IS NOT NULL
              AND NOT EXISTS (
                SELECT 1
                FROM personas.users pu
                JOIN public.users p ON lower(p.email) = lower(pu.email)
                WHERE pu.id = e.user_id
              )
            """
        )

    # 2. Remapeia user_id: personas.users.id -> public.users.id (join por email).
    for t in USER_TABLES:
        op.execute(
            f"""
            UPDATE personas.{t} AS e
            SET user_id = p.id
            FROM personas.users pu
            JOIN public.users p ON lower(p.email) = lower(pu.email)
            WHERE pu.id = e.user_id
            """
        )

    # 3. Adiciona `tenant_id` (constante dev) às tabelas que ainda não têm.
    for t in NEW_TENANT_TABLES:
        op.add_column(
            t,
            sa.Column("tenant_id", sa.String(36), nullable=False,
                      server_default=DEV_TENANT_ID),
            schema="personas",
        )
        op.create_index(
            f"ix_personas_{t}_tenant_id", t, ["tenant_id"], schema="personas"
        )

    # 4. Dropa o store de usuário local, agora obsoleto.
    op.drop_table("users", schema="personas")


def downgrade() -> None:
    # Recria a estrutura de personas.users (dados NÃO são restaurados).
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
    # Remove a coluna/índice tenant_id das tabelas que a ganharam.
    for t in NEW_TENANT_TABLES:
        op.drop_index(f"ix_personas_{t}_tenant_id", table_name=t, schema="personas")
        op.drop_column(t, "tenant_id", schema="personas")
    # O remap de user_id e o delete de lixo não são reversíveis.
