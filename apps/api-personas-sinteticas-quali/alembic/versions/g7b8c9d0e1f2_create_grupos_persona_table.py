"""create grupos_persona table and add grupo_id to personas

Cria a tabela `personas.grupos_persona` com CHECK constraint em `tipo`.
Adiciona coluna `grupo_id` (nullable, indexada) em `personas.personas`.
Data migration: converte valores distintos de `personas.grupo` em registros
de `grupos_persona` e preenche `grupo_id`.

Revision ID: g7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-06-22 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy import text


# revision identifiers, used by Alembic.
revision: str = 'g7b8c9d0e1f2'
down_revision: Union[str, Sequence[str], None] = 'f6a7b8c9d0e1'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Fase 1 — DDL
    op.create_table(
        'grupos_persona',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('label', sa.Text(), nullable=False),
        sa.Column('description', sa.Text(), nullable=True),
        sa.Column('tipo', sa.String(10), nullable=False),
        sa.Column('tags', sa.ARRAY(sa.Text), nullable=True),
        sa.Column('attributes', sa.Text(), nullable=True),
        sa.Column('participantes', sa.Integer(), nullable=True),
        sa.Column('briefing', sa.Text(), nullable=True),
        sa.Column('user_id', sa.String(36), nullable=False),
        sa.Column('criado_em', sa.String(50), nullable=False),
        sa.Column('atualizado_em', sa.String(50), nullable=True),
        sa.CheckConstraint("tipo IN ('b2b', 'b2c')", name='ck_grupos_persona_tipo'),
        schema='personas',
    )
    op.create_index(
        'ix_personas_grupos_persona_user_id',
        'grupos_persona',
        ['user_id'],
        schema='personas',
    )

    op.add_column(
        'personas',
        sa.Column('grupo_id', sa.String(36), nullable=True),
        schema='personas',
    )
    op.create_index(
        'ix_personas_personas_grupo_id',
        'personas',
        ['grupo_id'],
        schema='personas',
    )

    # Fase 2 — Data migration
    conn = op.get_bind()
    distinct_groups = conn.execute(text("""
        SELECT DISTINCT TRIM(grupo) as grupo_label, user_id
        FROM personas.personas
        WHERE grupo IS NOT NULL AND TRIM(grupo) != ''
    """)).fetchall()

    for row in distinct_groups:
        grupo_label = row[0]
        user_id = row[1]
        grupo_id = conn.execute(text("""
            INSERT INTO personas.grupos_persona (id, label, tipo, user_id, criado_em)
            VALUES (gen_random_uuid()::varchar(36), :label, 'b2c', :user_id, NOW()::text)
            RETURNING id
        """), {"label": grupo_label, "user_id": user_id}).scalar()

        conn.execute(text("""
            UPDATE personas.personas
            SET grupo_id = :grupo_id
            WHERE TRIM(grupo) = :label AND user_id = :user_id
        """), {"grupo_id": grupo_id, "label": grupo_label, "user_id": user_id})


def downgrade() -> None:
    # Restore grupo text from grupos_persona.label
    conn = op.get_bind()
    conn.execute(text("""
        UPDATE personas.personas p
        SET grupo = (SELECT gp.label FROM personas.grupos_persona gp WHERE gp.id = p.grupo_id)
        WHERE p.grupo_id IS NOT NULL
    """))

    op.drop_index(
        'ix_personas_personas_grupo_id',
        table_name='personas',
        schema='personas',
    )
    op.drop_column('personas', 'grupo_id', schema='personas')

    op.drop_index(
        'ix_personas_grupos_persona_user_id',
        table_name='grupos_persona',
        schema='personas',
    )
    op.drop_table('grupos_persona', schema='personas')
