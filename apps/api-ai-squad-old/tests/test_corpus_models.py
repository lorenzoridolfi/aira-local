"""ORM das 14 tabelas `crew_*` — T7. Verificação pela metadata, sem banco.

O que estes testes protegem é a decisão mais arriscada da feature: as tabelas novas têm
**FK reais**, enquanto as 10 existentes não têm nenhuma ("FK lógico" em comentário). Um
`ondelete` errado aqui vira comportamento destrutivo em produção — CASCADE onde deveria
ser RESTRICT apaga instrumento junto com método.

Também garante que nenhuma FK nova aponta para as tabelas antigas: a spec exige que elas
fiquem sem nenhuma alteração de estrutura.
"""

from __future__ import annotations

import pytest

from models import SCHEMA, ORMBase

TABELAS_NOVAS = {
    "crew_visual_artifacts",
    "crew_agents",
    "crew_agent_tensions",
    "crew_agent_methods",
    "crew_agent_dossiers",
    "crew_methods",
    "crew_dossiers",
    "crew_dossier_slices",
    "crew_recipes",
    "crew_recipe_roles",
    "crew_recipe_phases",
    "crew_squad_manifests",
    "crew_squad_manifest_members",
    "crew_ingest_runs",
}

TABELAS_ANTIGAS = {
    "sessions", "artifacts", "chat", "experts", "expert_skills", "squads",
    "squad_members", "squad_suggestions", "triage_script_lines", "squad_edit_grants",
}

# (tabela, colunas da FK) → (tabela alvo, colunas alvo, ondelete)
FKS_ESPERADAS = {
    ("crew_methods", ("visual_artifact_path",)): ("crew_visual_artifacts", ("path",), "RESTRICT"),
    ("crew_recipes", ("readout_template",)): ("crew_visual_artifacts", ("path",), "RESTRICT"),
    ("crew_dossier_slices", ("dossier_slug",)): ("crew_dossiers", ("slug",), "CASCADE"),
    ("crew_recipe_roles", ("recipe_slug",)): ("crew_recipes", ("slug",), "CASCADE"),
    ("crew_recipe_phases", ("recipe_slug",)): ("crew_recipes", ("slug",), "CASCADE"),
    ("crew_agent_methods", ("agent_slug",)): ("crew_agents", ("slug",), "CASCADE"),
    ("crew_agent_methods", ("method_slug",)): ("crew_methods", ("slug",), "RESTRICT"),
    ("crew_agent_dossiers", ("agent_slug",)): ("crew_agents", ("slug",), "CASCADE"),
    ("crew_agent_dossiers", ("dossier_slug",)): ("crew_dossiers", ("slug",), "RESTRICT"),
    ("crew_agent_tensions", ("agent_slug",)): ("crew_agents", ("slug",), "CASCADE"),
    ("crew_agent_tensions", ("tension_slug",)): ("crew_agents", ("slug",), "CASCADE"),
    ("crew_squad_manifests", ("recipe_slug",)): ("crew_recipes", ("slug",), "RESTRICT"),
    ("crew_squad_manifests", ("synthesizer_agent",)): ("crew_agents", ("slug",), "RESTRICT"),
    ("crew_squad_manifests", ("quality_gate_rubric",)): ("crew_methods", ("slug",), "RESTRICT"),
    ("crew_squad_manifest_members", ("manifest_slug", "recipe_slug")):
        ("crew_squad_manifests", ("slug", "recipe_slug"), "CASCADE"),
    ("crew_squad_manifest_members", ("recipe_slug", "role")):
        ("crew_recipe_roles", ("recipe_slug", "role_id"), "RESTRICT"),
    ("crew_squad_manifest_members", ("agent_slug",)): ("crew_agents", ("slug",), "RESTRICT"),
    ("crew_squad_manifest_members", ("dossier_slug",)): ("crew_dossiers", ("slug",), "RESTRICT"),
}

PKS_ESPERADAS = {
    "crew_visual_artifacts": ["path"],
    "crew_agents": ["slug"],
    "crew_methods": ["slug"],
    "crew_dossiers": ["slug"],
    "crew_recipes": ["slug"],
    "crew_squad_manifests": ["slug"],
    "crew_ingest_runs": ["id"],
    "crew_dossier_slices": ["dossier_slug", "slice"],
    "crew_recipe_roles": ["recipe_slug", "role_id"],
    "crew_recipe_phases": ["recipe_slug", "phase_id"],
    "crew_agent_tensions": ["agent_slug", "tension_slug"],
    "crew_agent_methods": ["agent_slug", "method_slug"],
    "crew_agent_dossiers": ["agent_slug", "ordinal"],
    "crew_squad_manifest_members": ["manifest_slug", "ordinal"],
}


def tabela(nome: str):
    return ORMBase.metadata.tables[f"{SCHEMA}.{nome}"]


def test_as_14_tabelas_estao_na_metadata():
    presentes = {t.name for t in ORMBase.metadata.tables.values()}
    assert TABELAS_NOVAS <= presentes
    assert len(TABELAS_NOVAS) == 14


def test_todas_as_tabelas_novas_no_schema_do_servico():
    for nome in TABELAS_NOVAS:
        assert tabela(nome).schema == SCHEMA


def test_as_10_tabelas_antigas_continuam_presentes():
    presentes = {t.name for t in ORMBase.metadata.tables.values()}
    assert TABELAS_ANTIGAS <= presentes


def test_nenhuma_fk_aponta_para_as_tabelas_antigas():
    """A spec exige as 10 tabelas sem nenhuma alteração de estrutura. Uma FK nova
    apontando para `squads`/`experts` travaria o seed do front."""
    for nome in TABELAS_NOVAS:
        for fk in tabela(nome).foreign_keys:
            assert fk.column.table.name not in TABELAS_ANTIGAS, (
                f"{nome} aponta para a tabela antiga {fk.column.table.name}"
            )


def test_tabelas_antigas_continuam_sem_nenhuma_fk():
    """Convenção do serviço preservada onde ela já vale."""
    for nome in TABELAS_ANTIGAS:
        assert list(tabela(nome).foreign_keys) == [], f"{nome} ganhou FK"


@pytest.mark.parametrize("nome,colunas", sorted(PKS_ESPERADAS.items()))
def test_chave_primaria(nome, colunas):
    t = tabela(nome)
    assert [c.name for c in t.primary_key.columns] == colunas
    assert t.primary_key.name == f"pk_{nome}"


def test_pk_de_dossies_do_agente_usa_ordinal_e_nao_o_slug():
    """4 agentes repetem o mesmo dossiê em linhas distintas — (agente, dossiê) colidiria."""
    colunas = [c.name for c in tabela("crew_agent_dossiers").primary_key.columns]
    assert colunas == ["agent_slug", "ordinal"]
    assert "dossier_slug" not in colunas


def test_pk_de_membros_usa_ordinal_e_nao_o_papel():
    """`panelist` ×3 no mesmo manifesto."""
    colunas = [c.name for c in tabela("crew_squad_manifest_members").primary_key.columns]
    assert colunas == ["manifest_slug", "ordinal"]
    assert "role" not in colunas


def test_todas_as_fks_esperadas_existem_com_o_ondelete_certo():
    encontradas = {}
    for nome in TABELAS_NOVAS:
        t = tabela(nome)
        for fkc in t.foreign_key_constraints:
            origem = tuple(c.name for c in fkc.columns)
            alvo_tabela = fkc.elements[0].column.table.name
            alvo_cols = tuple(e.column.name for e in fkc.elements)
            encontradas[(nome, origem)] = (alvo_tabela, alvo_cols, fkc.ondelete)
    assert encontradas == FKS_ESPERADAS


def test_toda_fk_tem_ondelete_explicito():
    """Sem `ondelete`, o Postgres assume NO ACTION — a política vira acidente."""
    for nome in TABELAS_NOVAS:
        for fkc in tabela(nome).foreign_key_constraints:
            assert fkc.ondelete in ("CASCADE", "RESTRICT"), f"{nome}.{fkc.name}"


def test_toda_fk_tem_nome_no_padrao():
    for nome in TABELAS_NOVAS:
        for fkc in tabela(nome).foreign_key_constraints:
            assert fkc.name and fkc.name.startswith(f"fk_{nome}_"), f"{nome}: {fkc.name}"


def test_unique_composto_do_manifesto_existe():
    """Alvo da FK composta vinda dos membros — sem ele o Postgres recusa a FK."""
    from sqlalchemy import UniqueConstraint

    t = tabela("crew_squad_manifests")
    uniques = [c for c in t.constraints if isinstance(c, UniqueConstraint)]
    assert any(
        [col.name for col in u.columns] == ["slug", "recipe_slug"] for u in uniques
    ), "falta UNIQUE(slug, recipe_slug)"


def test_check_de_tensao_reflexiva():
    from sqlalchemy import CheckConstraint

    nomes = {
        c.name
        for c in tabela("crew_agent_tensions").constraints
        if isinstance(c, CheckConstraint)
    }
    assert "ck_crew_agent_tensions_no_self" in nomes


def test_checks_de_vocabulario():
    from sqlalchemy import CheckConstraint

    def checks(nome):
        return {c.name for c in tabela(nome).constraints if isinstance(c, CheckConstraint)}

    assert "ck_crew_agents_archetype" in checks("crew_agents")
    assert "ck_crew_visual_artifacts_category" in checks("crew_visual_artifacts")
    assert "ck_crew_methods_kind" in checks("crew_methods")


def test_indices_do_lado_filho_das_fks():
    """PK cobre o que está mais à esquerda; o resto precisa de índice para o RESTRICT
    não virar seq scan a cada DELETE."""
    esperados = {
        ("crew_agent_methods", "method_slug"),
        ("crew_agent_dossiers", "dossier_slug"),
        ("crew_agent_tensions", "tension_slug"),
        ("crew_methods", "visual_artifact_path"),
        ("crew_recipes", "readout_template"),
        ("crew_squad_manifests", "recipe_slug"),
        ("crew_squad_manifests", "synthesizer_agent"),
        ("crew_squad_manifests", "quality_gate_rubric"),
        ("crew_squad_manifest_members", "agent_slug"),
        ("crew_squad_manifest_members", "dossier_slug"),
    }
    for nome, coluna in esperados:
        indices = {
            tuple(c.name for c in ix.columns) for ix in tabela(nome).indexes
        }
        assert any(coluna in cols for cols in indices), f"falta índice em {nome}.{coluna}"


def test_indices_seguem_o_prefixo_de_schema():
    """Convenção existente: índice é objeto de schema e o banco é compartilhado com o
    `ai_squad` do legacy."""
    for nome in TABELAS_NOVAS:
        for ix in tabela(nome).indexes:
            assert ix.name.startswith(f"ix_{SCHEMA}_{nome}_"), ix.name


def test_flags_booleanas_sao_integer():
    """Convenção do serviço: 0/1 em Integer, como `degraded`/`hitl` das tabelas antigas."""
    from sqlalchemy import Integer

    for nome, coluna in (
        ("crew_agents", "uses_methods"),
        ("crew_agents", "uses_dossiers"),
        ("crew_agents", "uses_datasets"),
        ("crew_recipe_phases", "hitl"),
        ("crew_squad_manifests", "quality_gate_enabled"),
    ):
        assert isinstance(tabela(nome).c[coluna].type, Integer), f"{nome}.{coluna}"


def test_procedencia_nas_tabelas_raiz():
    for nome in (
        "crew_agents", "crew_methods", "crew_dossiers", "crew_recipes",
        "crew_visual_artifacts", "crew_squad_manifests",
    ):
        assert "source_path" in tabela(nome).c
        assert "content_hash" in tabela(nome).c


# ── `sessions.tenant_id` (feature squad-sessoes-por-tenant) ─────────────────
# Aqui, e não num arquivo novo, porque este módulo já É o lugar da verificação de metadata
# sem banco. O comportamento da migration (backfill e downgrade) é afirmado em
# `test_pg_tenant_migration.py`, contra Postgres.

def test_sessions_tem_tenant_id_not_null_indexado_e_sem_default():
    """As três propriedades que sustentam o isolamento, na ordem em que importam.

    `NOT NULL` é o que impede uma sessão órfã de escopo (visível para ninguém — ou, pior,
    para todos, dependendo de como o predicado for escrito). O índice é o que mantém
    `list_sessions` e `find_alive_by_client_key` baratos, já que o tenant é predicado de toda
    leitura.

    ⚠ A TERCEIRA propriedade INVERTEU de sinal (SQTR-06, feature
    `squad-sessoes-tenant-real-do-token`): a versão anterior deste teste EXIGIA o
    `server_default` com o tenant de bypass, porque o default do servidor era o backfill do
    `ADD COLUMN` (C-2). Cumprida essa função de uma vez só, o que sobrava era rede: um
    caminho de escrita que esquecesse `tenant_id` cairia calado no balde `00000000-…`, que é
    o defeito que a api-personas levou 13 dias para enxergar. Agora o mesmo esquecimento é
    `NotNullViolation` no INSERT — e é isto que este teste passa a proteger.
    """
    from sqlalchemy import Text

    coluna = tabela("sessions").c["tenant_id"]

    assert isinstance(coluna.type, Text)
    assert coluna.nullable is False, "uma sessão sem tenant não tem escopo definido"
    assert coluna.server_default is None, (
        "o server_default do tenant de bypass foi removido (migration f6a7b8c9d0e1): "
        "com ele, escrita sem tenant vira vazamento silencioso em vez de erro"
    )

    indexadas = {c.name for ix in tabela("sessions").indexes for c in ix.columns}
    assert "tenant_id" in indexadas


def test_artifacts_e_chat_nao_ganharam_tenant_id():
    """Decisão de desenho, afirmada para não ser desfeita por conveniência.

    Todo acesso a `artifacts`/`chat` passa por `fetch_session`, que já é escopado.
    Denormalizar o tenant abriria dois lugares para a mesma verdade — e o dia em que eles
    divergissem, o predicado de uma tabela contradiria o da outra em silêncio.
    """
    for nome in ("artifacts", "chat"):
        assert "tenant_id" not in tabela(nome).c, f"{nome} não deve carregar tenant_id"
