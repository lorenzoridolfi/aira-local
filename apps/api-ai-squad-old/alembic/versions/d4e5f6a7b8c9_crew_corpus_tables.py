"""corpus do crew_data: agentes, receitas, metodos, dossies, artefatos e manifestos

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-07-26 00:00:00.000000

Cria as 14 tabelas `crew_*` da feature `crew-data-corpus-entidades`, **vazias**: quem
popula é `scripts/ingest_crew_data.py`, re-executável a cada mudança do corpus. Diferente
da `b2c3d4e5f6a7`, que embutiu o seed do catálogo — o corpus muda com frequência e um
snapshot congelado exigiria uma migration por edição.

⚠ Este bloco tem **FK reais**, ao contrário das 10 tabelas anteriores (que usam "FK
lógico" — só comentário no ORM). Nenhuma FK daqui aponta para elas: as tabelas de sessão e
de catálogo ficam sem nenhuma alteração.

A ordem dos `create_table` é topológica (o alvo de cada FK já existe quando ela é
declarada) e o `downgrade` derruba na ordem inversa. Sem `DEFERRABLE`: adiar a checagem
esconderia erro de ordem, que é exatamente o que a FK deve expor.
"""

import os
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "d4e5f6a7b8c9"
down_revision: Union[str, Sequence[str], None] = "c3d4e5f6a7b8"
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
    # 1. Artefatos visuais — sem dependência; alvo das FKs de método e receita.
    op.create_table(
        "crew_visual_artifacts",
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("filename", sa.Text(), nullable=False),
        sa.Column("category", sa.Text(), nullable=False),
        sa.Column("html", sa.Text(), nullable=False),
        sa.Column("context_schema", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("path", name="pk_crew_visual_artifacts"),
        sa.CheckConstraint(
            "category IN ('method', 'readout', 'partial')",
            name="ck_crew_visual_artifacts_category",
        ),
        schema=_SCHEMA,
    )

    # 2. Agentes e dossiês — raízes independentes.
    op.create_table(
        "crew_agents",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("archetype", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        # ⚠ SENSÍVEL: identificador de modelo de LLM; nunca serializar ao cliente.
        sa.Column("model", sa.Text(), nullable=True),
        sa.Column("uses_methods", sa.Integer(), nullable=True),
        sa.Column("uses_dossiers", sa.Integer(), nullable=True),
        sa.Column("uses_datasets", sa.Integer(), nullable=True),
        sa.Column("default_knowledge", sa.Text(), nullable=True),
        # ⚠ SENSÍVEL: vira o system prompt do spawn.
        sa.Column("persona", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("slug", name="pk_crew_agents"),
        sa.CheckConstraint(
            "archetype IN ('expert', 'thinking-lens', 'stakeholder', 'evaluator', "
            "'synthesizer')",
            name="ck_crew_agents_archetype",
        ),
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_dossiers",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("sources", sa.Text(), nullable=True),
        sa.Column("index_body", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("slug", name="pk_crew_dossiers"),
        schema=_SCHEMA,
    )

    # 3. Métodos e receitas — dependem dos artefatos visuais.
    op.create_table(
        "crew_methods",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("kind", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("sources", sa.Text(), nullable=True),
        # NULL quando o card declara `visual-artifact: none` (11 dos 42).
        sa.Column("visual_artifact_path", sa.Text(), nullable=True),
        sa.Column("modes", sa.Text(), nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("slug", name="pk_crew_methods"),
        sa.CheckConstraint(
            "kind IN ('technique', 'framework', 'rubric')", name="ck_crew_methods_kind"
        ),
        sa.ForeignKeyConstraint(
            ["visual_artifact_path"],
            [f"{_SCHEMA}.crew_visual_artifacts.path"],
            name="fk_crew_methods_visual_artifact_path",
            ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("crew_methods", "visual_artifact_path"),
        "crew_methods",
        ["visual_artifact_path"],
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_recipes",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("backbone", sa.Text(), nullable=True),
        sa.Column("readout_template", sa.Text(), nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("slug", name="pk_crew_recipes"),
        sa.ForeignKeyConstraint(
            ["readout_template"],
            [f"{_SCHEMA}.crew_visual_artifacts.path"],
            name="fk_crew_recipes_readout_template",
            ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("crew_recipes", "readout_template"), "crew_recipes", ["readout_template"],
        schema=_SCHEMA,
    )

    # 4. Filhas de dossiê e de receita.
    op.create_table(
        "crew_dossier_slices",
        sa.Column("dossier_slug", sa.Text(), nullable=False),
        sa.Column("slice", sa.Text(), nullable=False),
        sa.Column("filename", sa.Text(), nullable=False),
        sa.Column("sources", sa.Text(), nullable=True),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("dossier_slug", "slice", name="pk_crew_dossier_slices"),
        sa.ForeignKeyConstraint(
            ["dossier_slug"],
            [f"{_SCHEMA}.crew_dossiers.slug"],
            name="fk_crew_dossier_slices_dossier_slug",
            ondelete="CASCADE",
        ),
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_recipe_roles",
        sa.Column("recipe_slug", sa.Text(), nullable=False),
        sa.Column("role_id", sa.Text(), nullable=False),
        sa.Column("archetype", sa.Text(), nullable=True),
        sa.Column("hint", sa.Text(), nullable=True),
        # Nullable: só 3 dos 34 papéis declaram cardinalidade; `0` mentiria.
        sa.Column("min_count", sa.Integer(), nullable=True),
        sa.Column("max_count", sa.Integer(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("recipe_slug", "role_id", name="pk_crew_recipe_roles"),
        sa.ForeignKeyConstraint(
            ["recipe_slug"],
            [f"{_SCHEMA}.crew_recipes.slug"],
            name="fk_crew_recipe_roles_recipe_slug",
            ondelete="CASCADE",
        ),
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_recipe_phases",
        sa.Column("recipe_slug", sa.Text(), nullable=False),
        # Text porque o `engine/loader.py` já estringifica o id numérico do YAML.
        sa.Column("phase_id", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=True),
        sa.Column("primitive", sa.Text(), nullable=True),
        sa.Column("participants", sa.Text(), nullable=True),
        sa.Column("tasks", sa.Text(), nullable=True),
        sa.Column("rounds", sa.Text(), nullable=True),
        # Campo que o motor descarta em silêncio hoje.
        sa.Column("slots", sa.Text(), nullable=True),
        sa.Column("artifact", sa.Text(), nullable=True),
        sa.Column("variant", sa.Text(), nullable=True),
        sa.Column("gate", sa.Text(), nullable=True),
        sa.Column("hitl", sa.Integer(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("recipe_slug", "phase_id", name="pk_crew_recipe_phases"),
        sa.ForeignKeyConstraint(
            ["recipe_slug"],
            [f"{_SCHEMA}.crew_recipes.slug"],
            name="fk_crew_recipe_phases_recipe_slug",
            ondelete="CASCADE",
        ),
        schema=_SCHEMA,
    )

    # 5. Junções do agente.
    op.create_table(
        "crew_agent_tensions",
        sa.Column("agent_slug", sa.Text(), nullable=False),
        sa.Column("tension_slug", sa.Text(), nullable=False),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("agent_slug", "tension_slug", name="pk_crew_agent_tensions"),
        # A FK auto-referencial aceitaria a linha; tensão consigo mesmo não é tensão.
        sa.CheckConstraint("agent_slug <> tension_slug", name="ck_crew_agent_tensions_no_self"),
        sa.ForeignKeyConstraint(
            ["agent_slug"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_agent_tensions_agent_slug", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["tension_slug"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_agent_tensions_tension_slug", ondelete="CASCADE",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("crew_agent_tensions", "tension_slug"), "crew_agent_tensions", ["tension_slug"],
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_agent_methods",
        sa.Column("agent_slug", sa.Text(), nullable=False),
        sa.Column("method_slug", sa.Text(), nullable=False),
        sa.Column("purpose", sa.Text(), nullable=True),
        sa.Column("modes", sa.Text(), nullable=True),
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.PrimaryKeyConstraint("agent_slug", "method_slug", name="pk_crew_agent_methods"),
        sa.ForeignKeyConstraint(
            ["agent_slug"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_agent_methods_agent_slug", ondelete="CASCADE",
        ),
        # RESTRICT: apagar método ainda usado por agente tem de falhar.
        sa.ForeignKeyConstraint(
            ["method_slug"], [f"{_SCHEMA}.crew_methods.slug"],
            name="fk_crew_agent_methods_method_slug", ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("crew_agent_methods", "method_slug"), "crew_agent_methods", ["method_slug"],
        schema=_SCHEMA,
    )

    op.create_table(
        "crew_agent_dossiers",
        sa.Column("agent_slug", sa.Text(), nullable=False),
        # `ordinal` na PK, não `dossier_slug`: 4 agentes repetem o mesmo dossiê em linhas
        # com grupos de arquivo e propósitos distintos (11 linhas / 6 pares).
        sa.Column("ordinal", sa.Integer(), nullable=False),
        sa.Column("dossier_slug", sa.Text(), nullable=False),
        sa.Column("files", sa.Text(), nullable=True),
        sa.Column("purpose", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("agent_slug", "ordinal", name="pk_crew_agent_dossiers"),
        sa.ForeignKeyConstraint(
            ["agent_slug"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_agent_dossiers_agent_slug", ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["dossier_slug"], [f"{_SCHEMA}.crew_dossiers.slug"],
            name="fk_crew_agent_dossiers_dossier_slug", ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    op.create_index(
        _ix("crew_agent_dossiers", "dossier_slug"), "crew_agent_dossiers", ["dossier_slug"],
        schema=_SCHEMA,
    )

    # 6. Manifestos — dependem de receita, agente e método.
    op.create_table(
        "crew_squad_manifests",
        sa.Column("slug", sa.Text(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("recipe_slug", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("language", sa.Text(), nullable=True),
        sa.Column("orchestrator_title", sa.Text(), nullable=True),
        sa.Column("synthesizer_agent", sa.Text(), nullable=True),
        sa.Column("quality_gate_enabled", sa.Integer(), nullable=True),
        sa.Column("quality_gate_rubric", sa.Text(), nullable=True),
        sa.Column("context", sa.Text(), nullable=True),
        sa.Column("posture", sa.Text(), nullable=True),
        sa.Column("source_path", sa.Text(), nullable=False),
        sa.Column("content_hash", sa.Text(), nullable=False),
        sa.PrimaryKeyConstraint("slug", name="pk_crew_squad_manifests"),
        # Logicamente redundante, fisicamente obrigatório: alvo da FK composta dos membros
        # (o Postgres exige índice único sobre exatamente as colunas referenciadas).
        sa.UniqueConstraint("slug", "recipe_slug", name="uq_crew_squad_manifests_slug_recipe_slug"),
        sa.ForeignKeyConstraint(
            ["recipe_slug"], [f"{_SCHEMA}.crew_recipes.slug"],
            name="fk_crew_squad_manifests_recipe_slug", ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["synthesizer_agent"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_squad_manifests_synthesizer_agent", ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["quality_gate_rubric"], [f"{_SCHEMA}.crew_methods.slug"],
            name="fk_crew_squad_manifests_quality_gate_rubric", ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    for coluna in ("recipe_slug", "synthesizer_agent", "quality_gate_rubric"):
        op.create_index(
            _ix("crew_squad_manifests", coluna), "crew_squad_manifests", [coluna], schema=_SCHEMA
        )

    op.create_table(
        "crew_squad_manifest_members",
        sa.Column("manifest_slug", sa.Text(), nullable=False),
        # `ordinal` na PK: o mesmo papel se repete num manifesto (`panelist` ×3).
        sa.Column("ordinal", sa.Integer(), nullable=False),
        # Denormalizado: metade esquerda da FK composta para `crew_recipe_roles`.
        sa.Column("recipe_slug", sa.Text(), nullable=False),
        sa.Column("role", sa.Text(), nullable=False),
        sa.Column("agent_slug", sa.Text(), nullable=False),
        sa.Column("dossier_slug", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("manifest_slug", "ordinal", name="pk_crew_squad_manifest_members"),
        # Carrega o vínculo com o manifesto E garante que a receita do membro é a dele.
        sa.ForeignKeyConstraint(
            ["manifest_slug", "recipe_slug"],
            [f"{_SCHEMA}.crew_squad_manifests.slug", f"{_SCHEMA}.crew_squad_manifests.recipe_slug"],
            name="fk_crew_squad_manifest_members_manifest_slug_recipe_slug",
            ondelete="CASCADE",
        ),
        # Torna impossível plugar um agente num papel que a receita não tem.
        sa.ForeignKeyConstraint(
            ["recipe_slug", "role"],
            [f"{_SCHEMA}.crew_recipe_roles.recipe_slug", f"{_SCHEMA}.crew_recipe_roles.role_id"],
            name="fk_crew_squad_manifest_members_recipe_slug_role",
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["agent_slug"], [f"{_SCHEMA}.crew_agents.slug"],
            name="fk_crew_squad_manifest_members_agent_slug", ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["dossier_slug"], [f"{_SCHEMA}.crew_dossiers.slug"],
            name="fk_crew_squad_manifest_members_dossier_slug", ondelete="RESTRICT",
        ),
        schema=_SCHEMA,
    )
    for coluna in ("agent_slug", "dossier_slug"):
        op.create_index(
            _ix("crew_squad_manifest_members", coluna), "crew_squad_manifest_members",
            [coluna], schema=_SCHEMA,
        )
    op.create_index(
        _ix("crew_squad_manifest_members", "recipe_slug_role"), "crew_squad_manifest_members",
        ["recipe_slug", "role"], schema=_SCHEMA,
    )

    # 7. Auditoria — independente.
    op.create_table(
        "crew_ingest_runs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("started", sa.Text(), nullable=False),
        sa.Column("finished", sa.Text(), nullable=True),
        sa.Column("source_dir", sa.Text(), nullable=False),
        sa.Column("squads_dir", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("error", sa.Text(), nullable=True),
        sa.Column("totals", sa.Text(), nullable=True),
        sa.Column("corpus_hash", sa.Text(), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_crew_ingest_runs"),
        schema=_SCHEMA,
    )


def downgrade() -> None:
    # Ordem topológica INVERSA — nenhum DROP bloqueado por FK pendente.
    for tabela in (
        "crew_ingest_runs",
        "crew_squad_manifest_members",
        "crew_squad_manifests",
        "crew_agent_dossiers",
        "crew_agent_methods",
        "crew_agent_tensions",
        "crew_recipe_phases",
        "crew_recipe_roles",
        "crew_dossier_slices",
        "crew_recipes",
        "crew_methods",
        "crew_dossiers",
        "crew_agents",
        "crew_visual_artifacts",
    ):
        op.drop_table(tabela, schema=_SCHEMA)
