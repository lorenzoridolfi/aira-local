"""catálogo aira-squad: experts, squads e satélites (schema do serviço, default `crew`) + seed

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-07-24 00:00:00.000000

Persiste os catálogos que o front mantinha em mock (feature `aira-squad-catalog-backend`):
`experts` (+ `expert_skills`), `squads` (+ `squad_members`), `squad_suggestions`,
`triage_script_lines` e `squad_edit_grants`. Mesmas convenções da primeira revisão:
schema por f-string (`CREW_DB_SCHEMA`, default `crew`), índices `ix_<schema>_<tabela>_<coluna>`,
flags 0/1 em Integer, JSON em Text.

O `upgrade()` também **semeia** as tabelas a partir de `alembic/catalog_seed.py` (tradução fiel
do mock TS), com guard idempotente: se `experts` já tem linhas, não re-semeia (re-run seguro).
"""

import json
import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, Sequence[str], None] = "a1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Mesmo default/override que `models.SCHEMA` e `Settings.db_schema` (fonte única: env).
_SCHEMA = (os.environ.get("CREW_DB_SCHEMA") or "").strip()
if not _SCHEMA:
    raise RuntimeError(
        "CREW_DB_SCHEMA não definida: esta migration não assume um schema (o banco é "
        "compartilhado com o schema `ai_squad` do api-ai-squad-legacy)."
    )


def _ix(table: str, column: str) -> str:
    return f"ix_{_SCHEMA}_{table}_{column}"


def upgrade() -> None:
    op.create_table(
        "experts",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("role", sa.Text(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("traits", sa.Text(), nullable=True),
        sa.Column("kind", sa.Text(), nullable=True),
        sa.Column("group", sa.Text(), nullable=True),
        sa.Column("recipe_role", sa.Text(), nullable=True),
        sa.Column("archetype", sa.Text(), nullable=True),
        sa.Column("avatar_url", sa.Text(), nullable=True),
        sa.Column("knowledge_ids", sa.Text(), nullable=True),
        sa.Column("sexo", sa.Text(), nullable=True),
        sa.Column("idade", sa.Integer(), nullable=True),
        sa.Column("tone", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_experts"),
        schema=_SCHEMA,
    )
    op.create_index(_ix("experts", "ordinal"), "experts", ["ordinal"], unique=False, schema=_SCHEMA)

    op.create_table(
        "expert_skills",
        sa.Column("expert_id", sa.Text(), nullable=False),
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("icon", sa.Text(), nullable=True),
        sa.Column("aira_native", sa.Integer(), nullable=True),
        sa.Column("files", sa.Text(), nullable=True),
        sa.Column("folders", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        # PK composta: o id da skill só é único DENTRO do expert (ver models.py).
        # (expert_id à esquerda cobre o filtro por expert_id — sem índice extra.)
        sa.PrimaryKeyConstraint("expert_id", "id", name="pk_expert_skills"),
        schema=_SCHEMA,
    )

    op.create_table(
        "squads",
        sa.Column("id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("mission", sa.Text(), nullable=True),
        sa.Column("status", sa.Text(), nullable=True),
        sa.Column("category", sa.Text(), nullable=True),
        sa.Column("lead_id", sa.Text(), nullable=True),
        sa.Column("lead_title", sa.Text(), nullable=True),
        sa.Column("keywords", sa.Text(), nullable=True),
        sa.Column("knowledge_ids", sa.Text(), nullable=True),
        sa.Column("engine_slug", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("deleted", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_squads"),
        schema=_SCHEMA,
    )
    op.create_index(_ix("squads", "ordinal"), "squads", ["ordinal"], unique=False, schema=_SCHEMA)

    op.create_table(
        "squad_members",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("squad_id", sa.Text(), nullable=False),
        sa.Column("expert_id", sa.Text(), nullable=False),
        sa.Column("skill_ids", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_squad_members"),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("squad_members", "squad_id"), "squad_members", ["squad_id"], unique=False, schema=_SCHEMA
    )

    op.create_table(
        "squad_suggestions",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("squad_id", sa.Text(), nullable=True),
        sa.Column("message", sa.Text(), nullable=True),
        sa.Column("active", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_squad_suggestions"),
        schema=_SCHEMA,
    )

    op.create_table(
        "triage_script_lines",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("phase", sa.Text(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("template", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_triage_script_lines"),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("triage_script_lines", "phase"), "triage_script_lines", ["phase"], unique=False, schema=_SCHEMA
    )

    op.create_table(
        "squad_edit_grants",
        sa.Column("user_sub", sa.Text(), nullable=False),
        sa.Column("granted", sa.Integer(), nullable=True),
        sa.PrimaryKeyConstraint("user_sub", name="pk_squad_edit_grants"),
        schema=_SCHEMA,
    )

    _seed()


# ── Seed (idempotente) ───────────────────────────────────────────────────────


def _seed() -> None:
    """Semeia o catálogo a partir de `catalog_seed` (tradução do mock). Guard: se
    `experts` já tem linhas, não faz nada — re-run/`stamp`+`upgrade` seguros."""
    bind = op.get_bind()
    already = bind.execute(sa.text(f'SELECT count(*) FROM "{_SCHEMA}".experts')).scalar()
    if already:
        return

    import catalog_seed as seed  # vive em alembic/; alembic.ini: prepend_sys_path = src alembic

    def _j(value) -> str:
        return json.dumps(value, ensure_ascii=False)

    # Tabelas leves só para o INSERT (colunas autoincrement omitidas p/ o PG gerar).
    experts_t = sa.table(
        "experts",
        sa.column("id"), sa.column("name"), sa.column("role"), sa.column("description"),
        sa.column("traits"), sa.column("kind"), sa.column("group"), sa.column("recipe_role"),
        sa.column("archetype"), sa.column("avatar_url"), sa.column("knowledge_ids"),
        sa.column("sexo"), sa.column("idade"), sa.column("tone"), sa.column("ordinal"),
        sa.column("deleted"),
        schema=_SCHEMA,
    )
    skills_t = sa.table(
        "expert_skills",
        sa.column("id"), sa.column("expert_id"), sa.column("name"), sa.column("description"),
        sa.column("icon"), sa.column("aira_native"), sa.column("files"), sa.column("folders"),
        sa.column("ordinal"),
        schema=_SCHEMA,
    )
    squads_t = sa.table(
        "squads",
        sa.column("id"), sa.column("name"), sa.column("mission"), sa.column("status"),
        sa.column("category"), sa.column("lead_id"), sa.column("lead_title"),
        sa.column("keywords"), sa.column("knowledge_ids"), sa.column("engine_slug"),
        sa.column("ordinal"), sa.column("deleted"),
        schema=_SCHEMA,
    )
    members_t = sa.table(
        "squad_members",
        sa.column("squad_id"), sa.column("expert_id"), sa.column("skill_ids"), sa.column("ordinal"),
        schema=_SCHEMA,
    )
    suggestions_t = sa.table(
        "squad_suggestions",
        sa.column("squad_id"), sa.column("message"), sa.column("active"),
        schema=_SCHEMA,
    )
    triage_t = sa.table(
        "triage_script_lines",
        sa.column("phase"), sa.column("ordinal"), sa.column("template"),
        schema=_SCHEMA,
    )
    grants_t = sa.table(
        "squad_edit_grants",
        sa.column("user_sub"), sa.column("granted"),
        schema=_SCHEMA,
    )

    expert_rows = []
    skill_rows = []
    for i, e in enumerate(seed.EXPERTS):
        expert_rows.append({
            "id": e["id"], "name": e["name"], "role": e["role"], "description": e["description"],
            "traits": _j(e.get("traits", [])), "kind": e.get("kind"), "group": e.get("group"),
            "recipe_role": e.get("recipe_role"), "archetype": e.get("archetype"),
            "avatar_url": e.get("avatar_url"), "knowledge_ids": _j(e.get("knowledge_ids", [])),
            "sexo": e.get("sexo"), "idade": e.get("idade"), "tone": e.get("tone"),
            "ordinal": i, "deleted": 0,
        })
        for j, sk in enumerate(e.get("skills", [])):
            skill_rows.append({
                "id": sk["id"], "expert_id": e["id"], "name": sk["name"],
                "description": sk["description"], "icon": sk["icon"],
                "aira_native": 1 if sk.get("aira_native") else 0,
                "files": _j(sk.get("files", [])), "folders": _j(sk.get("folders", [])),
                "ordinal": j,
            })

    squad_rows = []
    member_rows = []
    for i, q in enumerate(seed.SQUADS):
        squad_rows.append({
            "id": q["id"], "name": q["name"], "mission": q["mission"],
            "status": q.get("status", "live"), "category": q.get("category"),
            "lead_id": q.get("lead_id"), "lead_title": q.get("lead_title"),
            "keywords": _j(q.get("keywords", [])), "knowledge_ids": _j(q.get("knowledge_ids", [])),
            "engine_slug": q.get("engine_slug"), "ordinal": i, "deleted": 0,
        })
        for j, m in enumerate(q.get("members", [])):
            member_rows.append({
                "squad_id": q["id"], "expert_id": m["expert_id"],
                "skill_ids": _j(m.get("skill_ids", [])), "ordinal": j,
            })

    suggestion_rows = [
        {"squad_id": s.get("squad_id"), "message": s.get("message"),
         "active": 1 if s.get("active") else 0}
        for s in seed.SUGGESTIONS
    ]

    triage_rows = []
    for phase in ("analysis", "match", "finalize"):
        for k, tpl in enumerate(seed.TRIAGE_SCRIPT.get(phase, [])):
            triage_rows.append({"phase": phase, "ordinal": k, "template": tpl})
    checkpoint = seed.TRIAGE_SCRIPT.get("checkpoint")
    if checkpoint:
        triage_rows.append({"phase": "checkpoint", "ordinal": 0, "template": checkpoint})

    grant_rows = [{"user_sub": g["user_sub"], "granted": 1 if g.get("granted") else 0}
                  for g in seed.EDIT_GRANTS]

    if expert_rows:
        op.bulk_insert(experts_t, expert_rows)
    if skill_rows:
        op.bulk_insert(skills_t, skill_rows)
    if squad_rows:
        op.bulk_insert(squads_t, squad_rows)
    if member_rows:
        op.bulk_insert(members_t, member_rows)
    if suggestion_rows:
        op.bulk_insert(suggestions_t, suggestion_rows)
    if triage_rows:
        op.bulk_insert(triage_t, triage_rows)
    if grant_rows:
        op.bulk_insert(grants_t, grant_rows)


def downgrade() -> None:
    op.drop_table("squad_edit_grants", schema=_SCHEMA)
    op.drop_index(_ix("triage_script_lines", "phase"), table_name="triage_script_lines", schema=_SCHEMA)
    op.drop_table("triage_script_lines", schema=_SCHEMA)
    op.drop_table("squad_suggestions", schema=_SCHEMA)
    op.drop_index(_ix("squad_members", "squad_id"), table_name="squad_members", schema=_SCHEMA)
    op.drop_table("squad_members", schema=_SCHEMA)
    op.drop_index(_ix("squads", "ordinal"), table_name="squads", schema=_SCHEMA)
    op.drop_table("squads", schema=_SCHEMA)
    op.drop_table("expert_skills", schema=_SCHEMA)
    op.drop_index(_ix("experts", "ordinal"), table_name="experts", schema=_SCHEMA)
    op.drop_table("experts", schema=_SCHEMA)
