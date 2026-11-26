"""Entidades do corpus (`src/corpus/entities.py`) — T1 da spec crew-data-corpus-entidades.

O que estes testes fixam, e por quê:

- `extra="forbid"` em TODOS os modelos (CORPUS-02). O motor hoje descarta campo
  desconhecido em silêncio — foi assim que `slots:` sumiu. Aqui, campo novo no corpus
  quebra o parse e obriga a decisão explícita.
- As normalizações que a spec exige (CORPUS-05/19): `participants` string→lista,
  `visual-artifact: none` → None, `min`/`max` ausentes ≠ 0.
- Que `model` e `persona` do agente existem mas são marcados como sensíveis — o teste
  de não-vazamento (CORPUS-11) vive em `test_nao_vaza_llm.py`; aqui só garantimos que
  a marcação existe para quem for serializar.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from corpus.entities import (
    SENSITIVE_AGENT_FIELDS,
    AgentDoc,
    AgentDossierBinding,
    AgentMethodBinding,
    AgentTension,
    CorpusError,
    DossierDoc,
    DossierSliceDoc,
    IngestRun,
    ManifestDoc,
    ManifestMemberDoc,
    MethodDoc,
    RecipeDoc,
    RecipePhaseDoc,
    RecipeRoleDoc,
    VisualArtifactDoc,
)

ALL_MODELS = [
    VisualArtifactDoc,
    AgentDoc,
    AgentTension,
    AgentMethodBinding,
    AgentDossierBinding,
    MethodDoc,
    DossierDoc,
    DossierSliceDoc,
    RecipeDoc,
    RecipeRoleDoc,
    RecipePhaseDoc,
    ManifestDoc,
    ManifestMemberDoc,
    IngestRun,
]


def test_catorze_modelos_declarados():
    """A spec fixa 14 entidades — uma por tabela do schema."""
    assert len(ALL_MODELS) == 14
    assert len({m.__name__ for m in ALL_MODELS}) == 14


@pytest.mark.parametrize("model", ALL_MODELS, ids=lambda m: m.__name__)
def test_todo_modelo_proibe_campo_extra(model):
    """CORPUS-02: campo desconhecido FALHA. Sem isto, um campo novo no corpus é
    descartado em silêncio (foi o que aconteceu com `slots`)."""
    assert model.model_config.get("extra") == "forbid"


# ── Agente ──────────────────────────────────────────────────────────────────


def _agent(**over) -> dict:
    base = dict(
        slug="analista-de-mercado",
        name="Analista de Mercado",
        archetype="expert",
        description="Lente de tamanho e captura de oportunidade.",
        model="haiku",
        uses_methods=True,
        uses_dossiers=True,
        uses_datasets=False,
        default_knowledge=[],
        persona="# Analista de Mercado\n\nVocê é o(a) Analista de Mercado.",
        source_path="crew_data/library/agents/analista-de-mercado.md",
        content_hash="a" * 64,
    )
    base.update(over)
    return base


def test_agent_doc_aceita_os_cinco_arquetipos_do_corpus():
    for arq in ("expert", "thinking-lens", "stakeholder", "evaluator", "synthesizer"):
        assert AgentDoc(**_agent(archetype=arq)).archetype == arq


def test_agent_doc_recusa_arquetipo_fora_do_corpus():
    with pytest.raises(ValidationError):
        AgentDoc(**_agent(archetype="orquestrador"))


def test_agent_doc_recusa_campo_extra():
    with pytest.raises(ValidationError):
        AgentDoc(**_agent(datasets=True))


def test_agent_doc_model_e_persona_sao_marcados_sensiveis():
    """CORPUS-11: `model` identifica o modelo de LLM e `persona` é o system prompt.
    Nenhum dos dois pode sair numa resposta ao cliente."""
    assert SENSITIVE_AGENT_FIELDS == frozenset({"model", "persona"})
    for campo in SENSITIVE_AGENT_FIELDS:
        assert campo in AgentDoc.model_fields


def test_agent_doc_model_e_opcional():
    """6 dos 22 agentes não declaram `model:`."""
    assert AgentDoc(**_agent(model=None)).model is None


def test_agent_tension_recusa_auto_referencia():
    """Tensão consigo mesmo não é tensão — e a FK auto-referencial aceitaria a linha."""
    with pytest.raises(ValidationError):
        AgentTension(agent_slug="avaliador-critico", tension_slug="avaliador-critico", ordinal=0)


def test_agent_tension_aceita_par_distinto():
    t = AgentTension(agent_slug="avaliador-critico", tension_slug="catalisador-criativo", ordinal=0)
    assert t.tension_slug == "catalisador-criativo"


# ── Bindings do agente ──────────────────────────────────────────────────────


def test_agent_method_binding_carrega_proposito_e_modos():
    b = AgentMethodBinding(
        agent_slug="analista-de-mercado",
        method_slug="market-sizing",
        purpose="Estimar tamanho de oportunidade com premissas explícitas",
        modes=["inquiry", "convergence"],
        ordinal=1,
    )
    assert b.modes == ["inquiry", "convergence"]


def test_agent_dossier_binding_usa_ordinal_como_identidade():
    """4 agentes repetem o MESMO dossiê em linhas diferentes (agrupamentos de arquivo e
    propósitos distintos). A identidade é (agente, ordinal), nunca (agente, dossiê)."""
    linha0 = AgentDossierBinding(
        agent_slug="analista-de-mercado",
        dossier_slug="setor-financeiro",
        files=["comportamento-pme.md"],
        purpose="Base factual do segmento PME",
        ordinal=0,
    )
    linha1 = AgentDossierBinding(
        agent_slug="analista-de-mercado",
        dossier_slug="setor-financeiro",
        files=["tendencias-economicas.md", "tendencias-sociais-demograficas.md"],
        purpose="Forças macro que redefinem o tamanho de mercado",
        ordinal=1,
    )
    assert linha0.dossier_slug == linha1.dossier_slug
    assert linha0.ordinal != linha1.ordinal


# ── Método ──────────────────────────────────────────────────────────────────


def _method(**over) -> dict:
    base = dict(
        slug="market-sizing",
        name="market-sizing",
        kind="technique",
        description="Estimativa do tamanho de uma oportunidade de mercado.",
        sources=["Damodaran on Valuation"],
        visual_artifact_path="library/visual-artifacts/market-sizing.html",
        modes=["inquiry", "convergence"],
        body="# Market Sizing",
        source_path="crew_data/library/knowledge/methods/market-sizing.md",
        content_hash="b" * 64,
    )
    base.update(over)
    return base


def test_method_doc_converte_visual_artifact_none_em_null():
    """CORPUS-19: a string literal "none" violaria a FK para crew_visual_artifacts."""
    assert MethodDoc(**_method(visual_artifact_path="none")).visual_artifact_path is None


def test_method_doc_preserva_path_real():
    m = MethodDoc(**_method())
    assert m.visual_artifact_path == "library/visual-artifacts/market-sizing.html"


def test_method_doc_aceita_os_kinds_do_corpus():
    for kind in ("technique", "framework", "rubric"):
        assert MethodDoc(**_method(kind=kind)).kind == kind


def test_method_doc_recusa_kind_desconhecido():
    with pytest.raises(ValidationError):
        MethodDoc(**_method(kind="receita"))


# ── Receita ─────────────────────────────────────────────────────────────────


def test_recipe_phase_normaliza_participants_string_em_lista():
    """`participants: all` aparece como string no YAML de ideation-workshop."""
    f = RecipePhaseDoc(recipe_slug="ideation-workshop", phase_id="2", primitive="parallel-diverge", participants="all", ordinal=2)
    assert f.participants == ["all"]


def test_recipe_phase_preserva_lista_de_participants():
    f = RecipePhaseDoc(recipe_slug="decision-council", phase_id="1", primitive="parallel-inquiry", participants=["advisor"], ordinal=1)
    assert f.participants == ["advisor"]


def test_recipe_phase_preserva_slots():
    """`slots` existe em ideation-workshop fase 2 e o RecipePhase do motor NÃO tem o
    campo — o loader descarta em silêncio. A entidade nova preserva."""
    f = RecipePhaseDoc(
        recipe_slug="ideation-workshop",
        phase_id="2",
        primitive="parallel-diverge",
        slots={"provocateur": "provocateur", "critic": "critic"},
        ordinal=2,
    )
    assert f.slots == {"provocateur": "provocateur", "critic": "critic"}


def test_recipe_phase_defaults_vazios_nao_none():
    f = RecipePhaseDoc(recipe_slug="r", phase_id="0", primitive="frame-challenge", ordinal=0)
    assert f.participants == [] and f.tasks == {} and f.rounds == [] and f.slots == {}
    assert f.artifact is None and f.variant is None and f.gate is None
    assert f.hitl is False


def test_recipe_role_min_max_ausentes_ficam_none():
    """Só 3 dos 34 papéis declaram min/max. `0` mentiria sobre o corpus."""
    r = RecipeRoleDoc(recipe_slug="ideation-workshop", role_id="researcher", archetype="expert", hint="…", ordinal=0)
    assert r.min_count is None and r.max_count is None


def test_recipe_role_preserva_min_max_declarados():
    r = RecipeRoleDoc(recipe_slug="decision-council", role_id="advisor", archetype="thinking-lens", hint="…", min_count=4, max_count=6, ordinal=0)
    assert (r.min_count, r.max_count) == (4, 6)


def test_recipe_doc_readout_template_opcional():
    r = RecipeDoc(slug="x", name="X", backbone="", body="# X", source_path="p", content_hash="c" * 64)
    assert r.readout_template is None


# ── Dossiê ──────────────────────────────────────────────────────────────────


def test_dossier_e_slice():
    d = DossierDoc(
        slug="setor-financeiro",
        name="setor-financeiro",
        description="Dossiê do mercado financeiro brasileiro.",
        sources=["Relatório de Estabilidade Financeira BCB Abr/2025"],
        index_body="# Dossiê",
        source_path="crew_data/library/knowledge/dossiers/setor-financeiro/INDEX.md",
        content_hash="d" * 64,
    )
    s = DossierSliceDoc(
        dossier_slug=d.slug,
        slice="comportamento-pme",
        filename="comportamento-pme.md",
        sources=[],
        body="# Comportamento PME",
        ordinal=0,
        content_hash="e" * 64,
    )
    assert s.dossier_slug == d.slug


# ── Artefato visual ─────────────────────────────────────────────────────────


def test_visual_artifact_aceita_as_tres_categorias():
    for cat in ("method", "readout", "partial"):
        va = VisualArtifactDoc(
            path=f"library/visual-artifacts/x-{cat}.html",
            filename=f"x-{cat}.html",
            category=cat,
            html="<div></div>",
            source_path="p",
            content_hash="f" * 64,
        )
        assert va.category == cat


def test_visual_artifact_recusa_categoria_desconhecida():
    with pytest.raises(ValidationError):
        VisualArtifactDoc(
            path="library/visual-artifacts/x.html",
            filename="x.html",
            category="componente",
            html="",
            source_path="p",
            content_hash="f" * 64,
        )


def test_visual_artifact_context_schema_so_no_readout():
    va = VisualArtifactDoc(
        path="library/visual-artifacts/readout-decision-council.html",
        filename="readout-decision-council.html",
        category="readout",
        html="<div></div>",
        context_schema='{"titulo": "…"}',
        source_path="p",
        content_hash="f" * 64,
    )
    assert va.context_schema is not None


# ── Manifesto ───────────────────────────────────────────────────────────────


def test_manifest_member_ordinal_permite_papel_repetido():
    """`panelist` ×3 nos comitês de crise: (manifesto, papel) colidiria."""
    membros = [
        ManifestMemberDoc(
            manifest_slug="comite-de-crise-risco",
            recipe_slug="crisis-committee",
            role="panelist",
            agent_slug=slug,
            ordinal=i,
        )
        for i, slug in enumerate(["gestora-de-risco-e-compliance", "expert-em-tecnologia", "avaliador-critico"])
    ]
    assert len({m.role for m in membros}) == 1
    assert len({m.ordinal for m in membros}) == 3


def test_manifest_doc_quality_gate_opcional():
    m = ManifestDoc(
        slug="comite-de-crise-risco",
        name="Comitê de Crise — Risco",
        recipe_slug="crisis-committee",
        description="",
        language="pt-BR",
        orchestrator_title="Facilitador",
        source_path="crew_data/squads/comite-de-crise-risco.yaml",
        content_hash="0" * 64,
    )
    assert m.quality_gate_enabled is False
    assert m.quality_gate_rubric is None
    assert m.synthesizer_agent is None
    assert m.posture == []


# ── Auditoria ───────────────────────────────────────────────────────────────


def test_ingest_run_status_restrito():
    run = IngestRun(
        started="2026-07-26T10:00:00",
        finished="2026-07-26T10:00:04",
        source_dir="crew_data",
        squads_dir="crew_data/squads",
        status="ok",
        totals={"agents": 22},
        corpus_hash="9" * 64,
    )
    assert run.status == "ok"
    with pytest.raises(ValidationError):
        IngestRun(
            started="x", finished="y", source_dir="a", squads_dir="b",
            status="parcial", totals={}, corpus_hash="9" * 64,
        )


# ── Erro do domínio ─────────────────────────────────────────────────────────


def test_corpus_error_carrega_origem_e_campo():
    err = CorpusError("frontmatter ausente", origin="crew_data/library/agents/x.md", field="---")
    assert err.origin == "crew_data/library/agents/x.md"
    assert err.field == "---"
    assert "crew_data/library/agents/x.md" in str(err)


def test_corpus_error_sem_campo():
    err = CorpusError("pasta de dossiê sem INDEX.md", origin="crew_data/library/knowledge/dossiers/x")
    assert err.field is None
    assert "INDEX.md" in str(err)
