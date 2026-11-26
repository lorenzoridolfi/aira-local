import json
import os

import pytest

import config
from corpus_files import run_bundle_from_files
# O corpus destes casos é o de ARQUIVO — era o que a fixture `corpus_do_disco`
# injetava no `engine.loader` por monkeypatch. Com o loader por entidade removido
# (o motor recebe um RunBundle pronto), a origem passa a ser explícita no import.
import corpus_files as loader
from engine.runner import CrewRunner
from llm.provider import StubProvider


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_do_disco):
    """Corpus de ARQUIVO para este módulo: ele testa o MOTOR, não a origem do corpus.
    O caminho real (tabelas `crew_*`) é coberto por `test_pg_store_corpus.py`."""


# Catálogo do produto: crew_data/squads/ espelha 1:1 os manifestos da fonte.
#
# A troca da pasta pelo corpus do demo (T3 de `.specs/features/squad-endpoints-v2/`) trouxe
# outros 5 manifestos, e eles NÃO estão aqui: vivem em `crew_data/squads-inprogress/`, a
# gaveta versionada dos que ainda não executam. Promover é mover o arquivo para `squads/` E
# virar o `status` para `live` no seed — ver o comentário em `tests/test_corpus_load.py`.
PRODUCT_SQUADS = {
    "opportunity-committee",
    "simulacao-de-impactos",
}

# Manifestos que NÃO são produto: versões aposentadas da Inovação e as três
# receitas sem time (conselho, debate, focus group). Saíram do catálogo do motor
# e vivem aqui só como fixture — é o que mantém essas receitas e as primitivas
# que só elas exercitam (round-robin, papel multi-agente) cobertas no CI.
FIXTURE_SQUADS = [
    "innovation-crew",
    "innovation-crew-v2",
    "decision-council",
    "structured-debate",
    "synthetic-focus-group",
]

FIXTURE_SQUADS_DIR = os.path.join(os.path.dirname(__file__), "fixtures", "squads")


@pytest.fixture
def fixture_squads(monkeypatch):
    """Aponta o loader para os manifestos-fixture (fora do catálogo do produto)."""
    monkeypatch.setattr(config, "SQUADS_DIR", FIXTURE_SQUADS_DIR)


@pytest.mark.parametrize("squad", FIXTURE_SQUADS)
def test_pipeline_all_recipes(squad, fixture_squads):
    """Cada receita roda ponta a ponta offline (stub) e termina em síntese."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(
        bundle=run_bundle_from_files(squad),
        challenge="Reduzir o desperdício de alimentos em supermercados de médio porte",
        session_id=f"t-{squad}",
    )
    assert result.artifacts, f"{squad} não produziu artefatos"
    assert result.readout.strip()
    for a in result.artifacts:
        assert a.text.strip(), f"{squad}: fase {a.name} sem texto"
        assert a.contributors, f"{squad}: fase {a.name} sem contribuidores"
    assert result.artifacts[-1].primitive == "synthesis"


def test_synthesizer_runs_converge_cluster():
    """A clusterização roda como a lente synthesizer (analisador-de-padroes), não
    como fallback do orquestrador. O synthesizer é campo de topo do manifesto, não
    membro, então _resolve_members([synthesizer]) dava [] e o orquestrador clusterizava.
    Bindado sob demanda, a lente dedicada passa a aplicar."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="t-synth")
    cluster = next(a for a in result.artifacts if a.primitive == "converge-cluster")
    synth = loader.load_agent("analisador-de-padroes")
    assert synth.name in cluster.contributors, cluster.contributors


def test_multi_agent_role_expands(fixture_squads):
    """Papel com vários agentes (advisor) spawna todos — não colapsa em um."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(
        bundle=run_bundle_from_files("decision-council"),
        challenge="Entrar ou não no mercado X",
        session_id="t-council",
    )
    # A fase de aconselhamento independente tem 5 advisors distintos.
    advisor_phase = next(a for a in result.artifacts if a.primitive == "parallel-inquiry")
    assert len(advisor_phase.contributors) >= 4


def test_orchestrator_task_injected_into_consolidation():
    """tasks['orchestrator'] da receita (condução autoral) chega ao prompt de
    consolidação da fase, em vez de ser carregado e descartado (P1-2). Roda em modo
    manual (interactive=True) porque é assim que a condução autoral é exercitada."""
    captured: list[str] = []

    class CapStub(StubProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            captured.append(user)
            return super().complete(
                system, user, temperature=temperature, max_tokens=max_tokens, on_delta=on_delta
            )

    runner = CrewRunner(provider=CapStub(), max_workers=2)
    runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="t-orch", interactive=True)
    # A fase 1 do opportunity-committee declara tasks.orchestrator com esta condução.
    assert any("Consolidar a leitura setorial e a voz do cliente" in u for u in captured)


# ── Condução sensível ao modo: fallback de gate em modo auto ──────────────────


def _gate_phase(tasks: dict) -> "RecipePhase":
    from engine.models import RecipePhase

    return RecipePhase(id="0", primitive="frame-challenge", gate="framing", tasks=tasks)


def test_auto_gate_phase_without_auto_variant_falls_back():
    """Rede de segurança: em modo auto, fase de GATE cuja condução autoral
    pressupõe usuário presente nunca chega ao prompt — entra o fallback genérico
    (derivar do desafio, sem perguntar). Cobre receitas futuras por esquecimento."""
    runner = CrewRunner(provider=StubProvider())
    g = runner._phase_guidance(_gate_phase({"orchestrator": "Turno 1: pergunte ao usuário o cenário."}))
    assert "Turno 1" not in g
    assert "não faça perguntas" in g.lower()


def test_auto_gate_phase_prefers_dedicated_auto_variant():
    """Com tasks.orchestrator_auto declarada, ela vence o fallback genérico."""
    runner = CrewRunner(provider=StubProvider())
    g = runner._phase_guidance(
        _gate_phase({"orchestrator": "Turno 1: pergunte.", "orchestrator_auto": "Derive o recorte X."})
    )
    assert "Derive o recorte X" in g
    assert "Turno 1" not in g


def test_manual_gate_phase_keeps_interactive_script():
    """Modo manual: o roteiro interativo autoral segue intacto."""
    runner = CrewRunner(provider=StubProvider())
    runner._interactive = True
    g = runner._phase_guidance(_gate_phase({"orchestrator": "Turno 1: pergunte ao usuário."}))
    assert "Turno 1" in g


def test_auto_non_gate_phase_keeps_orchestrator():
    """Fase SEM gate: a condução autoral é neutra de modo e vale também no auto
    (ex.: critérios ponderados no briefing do opportunity-committee)."""
    from engine.models import RecipePhase

    runner = CrewRunner(provider=StubProvider())
    phase = RecipePhase(id="2", primitive="synthesis", tasks={"orchestrator": "Monte a matriz."})
    assert "Monte a matriz" in runner._phase_guidance(phase)


def test_focus_group_runs_nominal_debate(fixture_squads):
    """synthetic-focus-group roda ponta a ponta: posições nominais → round-robin de
    negociação com os 5 stakeholders → mapa de acordo → síntese."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(
        bundle=run_bundle_from_files("synthetic-focus-group"),
        challenge="Adotar embalagem retornável na rede de supermercados",
        session_id="t-focus",
    )
    debate = next(a for a in result.artifacts if a.primitive == "round-robin")
    assert len(debate.contributors) >= 4, debate.contributors  # 4-6 stakeholders nominais
    assert result.artifacts[-1].primitive == "synthesis"


def test_catalog_lists_exactly_the_product_squads():
    """O catálogo do motor é só o produto: os 2 manifestos de `crew_data/squads/`.
    Manifestos aposentados, receitas sem time e os de `squads-inprogress/` não voltam para
    lá por descuido."""
    slugs = {t["slug"] for t in loader.list_squads()}
    assert slugs == PRODUCT_SQUADS
    assert not slugs & set(FIXTURE_SQUADS)


# ── Quality-gate: verificação independente do entregável ──────────────────────


def test_quality_gate_injects_verdict_into_deliverable():
    """O time com quality_gate (innovation-crew-v3) injeta o veredito da verificação
    independente em deliverable.data['verificacao']. Com stub (não devolve JSON), o
    veredito vem fail-soft (ok=False), mas o passo rodou e o campo está presente."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="t-v3")
    assert result.deliverable is not None
    assert result.deliverable.data is not None
    assert "verificacao" in result.deliverable.data
    assert result.deliverable.data["verificacao"]["ok"] is False  # stub → fail-soft


def test_quality_gate_parses_verdict_when_provider_returns_json():
    """Quando o provider de síntese devolve JSON de veredito, o motor o parseia e
    expõe veredito + dimensões no entregável (o caminho real com qwen local)."""

    class _VerifyStub(StubProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            if "Verificador Independente" in system:
                return json.dumps(
                    {
                        "veredito": "pass-com-ressalvas",
                        "dimensoes": [
                            {"dimensao": "Acionabilidade", "status": "ressalva", "observacao": "plano sem prazo"}
                        ],
                        "itens": [{"severidade": "media", "item": "definir prazo"}],
                    },
                    ensure_ascii=False,
                )
            return super().complete(
                system, user, temperature=temperature, max_tokens=max_tokens, on_delta=on_delta
            )

    runner = CrewRunner(provider=StubProvider(), synth_provider=_VerifyStub(), max_workers=2)
    result = runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="t-v3j")
    verif = result.deliverable.data["verificacao"]
    assert verif["ok"] is True
    assert verif["veredito"] == "pass-com-ressalvas"
    assert verif["dimensoes"][0]["dimensao"] == "Acionabilidade"


def test_no_quality_gate_means_no_verdict(fixture_squads):
    """Time sem quality_gate não roda verificação — o campo nem aparece.

    Usa manifesto-FIXTURE: os 2 times do corpus declaram gate, então não há mais caso
    real no produto. O mecanismo já existia neste arquivo (FIXTURE_SQUADS) justamente
    para manter coberto o que saiu do catálogo."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    result = runner.run(bundle=run_bundle_from_files("decision-council"), challenge="x", session_id="t-noqg")
    assert result.deliverable is not None
    assert "verificacao" not in (result.deliverable.data or {})


# ── Gates HITL: pausa e retomada ──────────────────────────────────────────────

_ALWAYS = lambda phase: bool(phase.gate)  # noqa: E731 — pausa em toda fase com gate


def test_run_pauses_at_first_gate():
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    res = runner.run(
        bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="s1", gate_pause=_ALWAYS
    )
    assert res.status == "paused"
    assert res.paused_gate is not None
    assert res.paused_gate.kind == "framing"
    assert res.paused_gate.phase_id == "0"
    assert res.deliverable is None
    assert [a.phase_id for a in res.artifacts] == ["0"]  # parou logo após o gate


def test_resume_continues_to_next_gate():
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    first = runner.run(
        bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="s1", gate_pause=_ALWAYS
    )
    second = runner.run(
        bundle=run_bundle_from_files("opportunity-committee", done_artifacts=first.artifacts), challenge="x", session_id="s1",
        gate_pause=_ALWAYS,
    )
    assert second.status == "paused"
    assert second.paused_gate.kind == "winner"
    ids = [a.phase_id for a in second.artifacts]
    assert ids[:2] == ["0", "1"]   # preserva as fases já concluídas
    assert "5" in ids              # avançou até o gate do vencedor
    assert "6" not in ids          # parou antes de planejar o teste


def test_resume_to_completion_builds_deliverable():
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    a = runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="s1", gate_pause=_ALWAYS)
    b = runner.run(bundle=run_bundle_from_files("opportunity-committee", done_artifacts=a.artifacts), challenge="x", session_id="s1",
                   gate_pause=_ALWAYS)
    c = runner.run(bundle=run_bundle_from_files("opportunity-committee", done_artifacts=b.artifacts), challenge="x", session_id="s1",
                   gate_pause=_ALWAYS)
    assert c.status == "running"        # rodou até o fim sem pausar de novo
    assert c.paused_gate is None
    assert c.artifacts[-1].primitive == "synthesis"
    assert c.deliverable is not None    # stub estrutura o entregável (ver test_api_flow)


def test_adjustment_injected_into_prior():
    """O ajuste do usuário no gate vira contexto autoritativo nas fases seguintes."""
    captured: list[str] = []

    class CapStub(StubProvider):
        def complete(self, system, user, *, temperature=None, max_tokens=None, on_delta=None,
                on_usage=None):
            captured.append(user)
            return super().complete(
                system, user, temperature=temperature, max_tokens=max_tokens, on_delta=on_delta
            )

    runner = CrewRunner(provider=CapStub(), max_workers=2)
    first = runner.run(
        bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="s1", gate_pause=_ALWAYS
    )
    captured.clear()  # só interessa o que as fases PÓS-retomada enxergam
    runner.run(
        bundle=run_bundle_from_files(
            "opportunity-committee",
            done_artifacts=first.artifacts,
            adjustments={"1": "CRITERIO AJUSTADO ZZZ"},
        ),
        challenge="x",
        session_id="s1",
        gate_pause=_ALWAYS,
    )
    assert any("CRITERIO AJUSTADO ZZZ" in u for u in captured)


def test_no_gate_pause_runs_autonomously():
    """Sem gate_pause (default), a sessão roda do início ao fim como hoje."""
    runner = CrewRunner(provider=StubProvider(), max_workers=2)
    res = runner.run(bundle=run_bundle_from_files("opportunity-committee"), challenge="x", session_id="s1")
    assert res.status == "running"
    assert res.paused_gate is None
    assert res.artifacts[-1].primitive == "synthesis"
