"""add FKs (NOT VALID, ON DELETE RESTRICT) + alinha user_id para uuid

PKs já existem em todas as tabelas do schema `personas` (id/key com primary_key na
DDL desde a `a81d87e05bca`) — NADA a criar aqui; esta migration só adiciona FKs e
alinha o tipo de `user_id`.

upgrade():
  1. Sondagem: aborta com mensagem clara se algum `user_id` não-nulo não for uuid
     válido (evita a falha crua do ALTER ... TYPE uuid).
  2. `ALTER COLUMN user_id TYPE uuid USING user_id::uuid` em personas/grupos_persona/
     entrevistas/preview_personas (referência cross-schema a public.users, que é uuid).
  3. Cria 12 FKs `ON DELETE RESTRICT` como `NOT VALID` (não falham por dado legado;
     valem para escritas novas). 8 intra-schema + 4 cross-schema (user_id→public.users).
  4. `VALIDATE CONSTRAINT` best-effort: cada uma isolada por SAVEPOINT; se houver órfão,
     loga aviso e segue (constraint permanece NOT VALID). O deploy nunca aborta.

downgrade(): dropa as 12 FKs e reverte `user_id` para varchar(36). PKs intactas.

Requisitos de ambiente:
  - O role da migration precisa de privilégio REFERENCES em public.users (cross-schema).
  - public.users deve existir (owned pelo api-app/Prisma).

Revision ID: k1f2a3b4c5d6
Revises: j0e1f2a3b4c5
Create Date: 2026-07-04 00:00:00.000000

"""
import logging
from typing import Sequence, Union

from alembic import op
from sqlalchemy import text

# revision identifiers, used by Alembic.
revision: str = 'k1f2a3b4c5d6'
down_revision: Union[str, Sequence[str], None] = 'j0e1f2a3b4c5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

log = logging.getLogger("alembic.runtime.migration")

# Tabelas cujo user_id referencia public.users.id (uuid).
USER_ID_TABLES = ["personas", "grupos_persona", "entrevistas", "preview_personas"]

# (nome, tabela_filha, coluna, schema_pai, tabela_pai, coluna_pai)
FKS = [
    ("fk_personas_grupo_id", "personas", "grupo_id", "personas", "grupos_persona", "id"),
    ("fk_respostas_entrevista_entrevista_id", "respostas_entrevista", "entrevista_id", "personas", "entrevistas", "id"),
    ("fk_respostas_entrevista_persona_id", "respostas_entrevista", "persona_id", "personas", "personas", "id"),
    ("fk_sinteses_entrevista_entrevista_id", "sinteses_entrevista", "entrevista_id", "personas", "entrevistas", "id"),
    ("fk_sinteses_perguntas_entrevista_id", "sinteses_perguntas", "entrevista_id", "personas", "entrevistas", "id"),
    ("fk_sinteses_gerais_entrevista_entrevista_id", "sinteses_gerais_entrevista", "entrevista_id", "personas", "entrevistas", "id"),
    ("fk_entrevista_persona_status_entrevista_id", "entrevista_persona_status", "entrevista_id", "personas", "entrevistas", "id"),
    ("fk_entrevista_persona_status_persona_id", "entrevista_persona_status", "persona_id", "personas", "personas", "id"),
    ("fk_personas_user_id", "personas", "user_id", "public", "users", "id"),
    ("fk_grupos_persona_user_id", "grupos_persona", "user_id", "public", "users", "id"),
    ("fk_entrevistas_user_id", "entrevistas", "user_id", "public", "users", "id"),
    ("fk_preview_personas_user_id", "preview_personas", "user_id", "public", "users", "id"),
]

_UUID_RE = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Sondagem de segurança: user_id não-nulo que não seja uuid válido inviabiliza o cast.
    ofensores = []
    for t in USER_ID_TABLES:
        n = conn.execute(
            text(
                f"SELECT count(*) FROM personas.{t} "
                f"WHERE user_id IS NOT NULL AND user_id !~ :re"
            ),
            {"re": _UUID_RE},
        ).scalar()
        if n:
            ofensores.append(f"{t}={n}")
    if ofensores:
        raise RuntimeError(
            "Abortado: user_id não-uuid encontrado ("
            + ", ".join(ofensores)
            + "). Corrija/normalize esses valores antes de aplicar (ver j0e1f2a3b4c5)."
        )

    # 2. Alinha user_id -> uuid (referência cross-schema a public.users.id, que é uuid).
    for t in USER_ID_TABLES:
        op.execute(
            f"ALTER TABLE personas.{t} "
            f"ALTER COLUMN user_id TYPE uuid USING user_id::uuid"
        )

    # 3. FKs ON DELETE RESTRICT, adicionadas NOT VALID (não checam dado legado).
    for name, table, col, ref_schema, ref_table, ref_col in FKS:
        op.execute(
            f'ALTER TABLE personas.{table} '
            f'ADD CONSTRAINT "{name}" FOREIGN KEY ({col}) '
            f'REFERENCES {ref_schema}.{ref_table} ({ref_col}) '
            f'ON DELETE RESTRICT NOT VALID'
        )

    # 4. VALIDATE best-effort: cada uma isolada por SAVEPOINT; órfão -> aviso + segue.
    for name, table, *_ in FKS:
        try:
            with conn.begin_nested():
                conn.execute(
                    text(f'ALTER TABLE personas.{table} VALIDATE CONSTRAINT "{name}"')
                )
        except Exception as e:  # noqa: BLE001 — best-effort por design (D2)
            log.warning(
                "VALIDATE %s falhou (órfãos?), mantida NOT VALID: %s", name, e
            )


def downgrade() -> None:
    for name, table, *_ in FKS:
        op.execute(f'ALTER TABLE personas.{table} DROP CONSTRAINT IF EXISTS "{name}"')

    for t in USER_ID_TABLES:
        op.execute(
            f"ALTER TABLE personas.{t} "
            f"ALTER COLUMN user_id TYPE varchar(36) USING user_id::text"
        )
