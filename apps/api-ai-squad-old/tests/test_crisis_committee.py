"""Simulação de Impactos (receita crisis-committee) — manifesto e resolução de
receita/personas/readout no corpus vendorizado (`crew_data`).

A RECEITA sobreviveu à virada do corpus para setor financeiro; quem saiu foram os 3
comitês de crise que a usavam. `simulacao-de-impactos` a usa agora, então este arquivo
foi repontado — não removido: o que ele protege é a receita e o readout dela.

Os casos que pinavam o skill vivo (`docs/_Testes_V1.7_Times_Agentes_Claude_Code`)
foram removidos: aquele corpus era externo ao repo e deixou de existir, então as
falhas eram de ambiente, não regressão. A base segue pinada via monkeypatch — o
assert não pode depender do .env."""

import json
import os

import pytest

import config
# O corpus destes casos é o de ARQUIVO — era o que a fixture `corpus_do_disco`
# injetava no `engine.loader` por monkeypatch. Com o loader por entidade removido
# (o motor recebe um RunBundle pronto), a origem passa a ser explícita no import.
import corpus_files as loader

CREW_DATA = os.path.abspath(
    os.path.join(os.path.dirname(__file__), "..", "crew_data")
)


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


CRISIS_SQUADS = {
    "simulacao-de-impactos": [
        "estrategista-de-negocio", "gestora-de-risco-e-compliance", "regulador-compliance",
        "analista-de-mercado", "especialista-de-setor-financeiro", "pesquisador-de-design",
    ],
}

CRISIS_TEMPLATE = "library/visual-artifacts/readout-crisis-committee.html"


@pytest.fixture
def vendored_skill(monkeypatch):
    monkeypatch.setattr(config, "CREW_SKILL_DIR", CREW_DATA)


# ── manifestos ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("slug,agents", CRISIS_SQUADS.items())
def test_manifests_mirror_team_md(slug, agents):
    squad = loader.load_squad(slug)
    assert squad.recipe == "crisis-committee"
    assert squad.orchestrator_title == "Coordenador da Simulação"
    assert [m.role for m in squad.members] == ["panelist"] * len(agents)
    assert [m.agent for m in squad.members] == agents


# ── receita + personas resolvem no corpus vendorizado ────────────────────────


def test_recipe_and_agents_resolve(vendored_skill):
    recipe = loader.load_recipe("crisis-committee")
    assert recipe.readout_template == CRISIS_TEMPLATE
    prims = [p.primitive for p in recipe.phases]
    assert prims == ["frame-challenge", "parallel-inquiry", "synthesis"]
    # gate HITL de enquadramento na fase 0 (dois turnos com o usuário)
    assert recipe.phases[0].gate == "framing"
    for agents in CRISIS_SQUADS.values():
        for slug in agents:
            agent = loader.load_agent(slug)
            assert agent.name, f"persona '{slug}' sem nome"


def test_readout_template_and_context_exist():
    html = os.path.join(CREW_DATA, *CRISIS_TEMPLATE.split("/"))
    ctx = html.replace(".html", ".context.json")
    assert os.path.isfile(html), html
    assert os.path.isfile(ctx), ctx
    with open(ctx, encoding="utf-8") as fh:
        example = json.load(fh)
    assert {"titulo", "cenario", "matriz_impacto"} <= set(example)


# ── fase 0 sensível ao modo (auto × manual) ──────────────────────────────────


def test_phase0_declares_auto_variant(vendored_skill):
    """A fase 0 tem a variante de condução para modo auto (deriva cenário +
    preocupação + reenquadramento numa passada, sem roteiro de turnos) e nenhuma
    tarefa manda ecoar o rótulo cru do artefato no texto."""
    recipe = loader.load_recipe("crisis-committee")
    p0 = recipe.phases[0]
    auto = p0.tasks.get("orchestrator_auto", "")
    assert auto, "fase 0 sem tasks.orchestrator_auto"
    assert "Turno 1" not in auto and "Turno 2" not in auto  # sem roteiro de entrevista
    assert "100 palavras" in auto  # mesmo shape do reenquadramento manual
    assert "Turno 1" in p0.tasks["orchestrator"]  # roteiro manual preservado
    for task in p0.tasks.values():
        assert "00-briefing" not in task, "rótulo do artefato vaza pro modelo"
