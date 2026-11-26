"""``DeliverableService`` (W5): the legacy ``build_deliverable`` flow over the fakes
(DLV-01, DLV-03, DLV-04, DLV-07, DLV-08, QG-01..QG-05)."""

import asyncio
import json
from collections import Counter
from typing import Any

import pytest

from app.modules.orchestration.application.engine.deliverable.service import (
    ATTEMPTS_EXHAUSTED,
    RENDER_FAILED,
    DeliverableSettings,
)
from app.modules.orchestration.application.engine.deliverable.structuring import gather_bounded
from app.modules.orchestration.application.engine.phases.steps import deliverable_slot
from app.modules.orchestration.application.ports.inbound.phase_execution import RunStopped
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmRequest,
    LlmResult,
    LlmTerminalError,
)
from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.readout_bundle import GateConfig
from app.modules.orchestration.domain.run import RunStatus, Usage
from app.modules.orchestration.domain.step import StepStatus
from app.modules.orchestration.infrastructure.llm.usage_reporting import UsageReportingLlmGateway
from app.shared.application.llm_usage import usage_scope
from tests.fakes.deliverable_catalog import RecordingTemplateRenderer
from tests.unit.orchestration.application.engine.deliverable.deliverable_harness import (
    OWNER,
    DeliverableHarness,
    SeedLens,
    SeedPhase,
    answer,
    data_of,
    structured_answer,
    system_of,
    user_of,
)

SYNTH = LlmCallRole.SYNTHESIS
JUDGE = LlmCallRole.JUDGE

EXAMPLE: dict[str, Any] = {
    "_opcionais": [],
    "titulo": "Título curto do entregável",
    "decisao": {
        "criterios": [{"nome": "Impacto"}, {"nome": "Viabilidade"}],
        "matriz": [{"ideia": "Nome da ideia", "celulas": [4, 3], "total": 70}],
        "ranking": [{"ideia": "Nome da ideia", "score": 70}],
    },
    "recomendacao": {"principal": "o que recomendar", "racional": "por quê"},
    "riscos": ["risco principal"],
}

DECISAO = {
    "decisao": {
        "criterios": [{"nome": "Impacto"}, {"nome": "Viabilidade"}],
        "matriz": [
            {"ideia": "Limite pré-aprovado", "celulas": [5, 4], "total": 90},
            {"ideia": "Antecipação via Pix", "celulas": [3, 3], "total": 60},
        ],
        "ranking": [
            {"ideia": "Limite pré-aprovado", "score": 90},
            {"ideia": "Antecipação via Pix", "score": 60},
        ],
    }
}
RECOMENDACAO = {
    "recomendacao": {
        "principal": "Limite pré-aprovado",
        "racional": "Fluxo de caixa do Open Finance reduz a inadimplência.",
    }
}
RISCOS = {"riscos": ["Concorrência das fintechs"]}
TITULO = {"titulo": "Crédito PME com Open Finance"}

PHASES = (
    SeedPhase(
        key="enquadrar",
        name="Enquadramento",
        primitive="frame-challenge",
        text="## Resumo\nO banco quer receita nova.",
        artifact="01-enquadramento",
    ),
    SeedPhase(
        key="priorizar",
        name="Priorização",
        primitive="converge-decision-matrix",
        text="## Resumo\nVencedora: limite pré-aprovado, 90.",
        artifact="05-priorizacao",
        contributors_ok=2,
        contributors_total=2,
        lenses=(
            SeedLens("Voz do Cliente", "cliente", "NOTA Voz do Cliente — Limite: 5"),
            SeedLens("Analista de Risco", "risco", "NOTA Analista de Risco — Limite: 4"),
        ),
    ),
    SeedPhase(
        key="sintese",
        name="Síntese",
        primitive="synthesis",
        text="## Resumo\nRecomendamos o limite pré-aprovado.",
    ),
)

VERDICT_PASS: dict[str, Any] = {
    "veredito": "pass",
    "dimensoes": [{"dimensao": "Consistência interna", "status": "ok", "observacao": "ok"}],
    "itens": [],
}
VERDICT_FAIL: dict[str, Any] = {
    "veredito": "fail",
    "dimensoes": [
        {
            "dimensao": "Consistência interna",
            "status": "falha",
            "observacao": "a recomendação diverge da matriz",
        }
    ],
    "itens": [{"severidade": "alta", "item": "alinhar a recomendação", "citacao": ""}],
}
GROUNDED: dict[str, Any] = {"claims": []}


def harness(**overrides: Any) -> DeliverableHarness:
    values: dict[str, Any] = {"phases": PHASES, "example": EXAMPLE}
    values.update(overrides)
    return DeliverableHarness(**values)


def script_sections(h: DeliverableHarness) -> None:
    h.llm.route(SYNTH, "entregável final: decisao.", answer(DECISAO))
    h.llm.route(SYNTH, "entregável final: recomendacao.", answer(RECOMENDACAO))
    h.llm.route(SYNTH, "entregável final: riscos.", answer(RISCOS))
    h.llm.route(SYNTH, "entregável final: titulo.", answer(TITULO))


def repairs(h: DeliverableHarness) -> int:
    """How many gate repair waves ran (one request per fragment with the repair extra)."""
    return len(h.llm.requests_for(SYNTH, "Um verificador independente")) // 4


# ── DLV-08: no template ─────────────────────────────────────────────────────────


async def test_no_template_is_a_no_op() -> None:
    h = harness(example=None)
    run_id = await h.start_run()

    assert await h.build(run_id) is None
    assert h.llm.requests == []
    assert h.deliverable_steps(run_id) == []
    assert h.status(run_id) is RunStatus.RUNNING


async def test_an_unusable_bundle_degrades_to_the_markdown_readout() -> None:
    h = harness()
    h.deliverables.add_artifact("outro/readout-teste.html", "<p>outro</p>", category="partial")
    run_id = await h.start_run()

    assert await h.build(run_id) is None
    assert h.llm.requests == []
    assert h.deliverable_steps(run_id) == []


async def test_without_a_deliverable_service_the_phase_api_has_no_deliverable() -> None:
    h = harness()
    run_id = await h.start_run()
    h.phase_service._deliverable = None

    assert await h.build(run_id) is None


# ── DLV-01, DLV-03, DLV-04: the happy path ───────────────────────────────────────


async def test_happy_path_structures_finalizes_and_renders() -> None:
    h = harness()
    script_sections(h)
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.rendered
    assert content.html == "<html></html>"
    assert not content.degraded and content.degraded_reason == ""
    assert (content.panel_ok, content.panel_total) == (2, 2)
    data = data_of(content)
    assert data["meta"]["recipe"] == "opportunity-committee"
    assert data["meta"]["squad"] == "Comitê de Oportunidades"
    assert data["meta"]["question"] == h.challenge
    assert data["meta"]["date"] == "9 de outubro de 2026"
    assert data["meta"]["members"] == [
        {"name": "Voz do Cliente", "lens": "p1"},
        {"name": "Analista de Risco", "lens": "p2"},
    ]
    assert data["titulo"] == "Crédito PME com Open Finance"
    assert data["recomendacao"]["principal"] == "Limite pré-aprovado"
    ranking = data["decisao"]["ranking"]
    assert ranking[0]["ideia"] == "Limite pré-aprovado" and ranking[0]["vencedora"] is True
    assert data["degradacao"]["degraded"] is False
    assert "verificacao" not in data  # no gate
    # The renderer got the bundle and the very context stored as ``data``.
    ((bundle, context),) = h.renderer.calls
    assert bundle.entry == "readout-teste.html" and context == data
    # DLV-07: one DELIVERABLE step with the artifact.
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.SUCCEEDED
    assert DeliverableArtifactContent.from_json(h.stored(step)) == content
    assert h.status(run_id) is RunStatus.RUNNING  # ``finish`` completes it (W6)


async def test_waves_use_the_legacy_call_shape_and_the_winner_reaches_wave_two() -> None:
    h = harness()
    script_sections(h)
    run_id = await h.start_run()

    await h.build(run_id)

    requests = h.llm.requests_for(SYNTH)
    assert len(requests) == 4
    assert all(r.response_format is None and r.max_output_tokens == 4000 for r in requests)
    assert all(r.temperature is None and r.model_id is None for r in requests)
    assert system_of(requests[0]).startswith("Você estrutura o entregável final")
    # Wave 1 (the winner-defining section) first, alone.
    assert "entregável final: decisao." in user_of(requests[0])
    winner = "A ideia vencedora da priorização desta sessão é «Limite pré-aprovado»"
    assert winner not in user_of(requests[0])
    assert all(winner in user_of(r) for r in requests[1:])
    # The real member names go to every prompt.
    assert all("Voz do Cliente, Analista de Risco." in user_of(r) for r in requests)
    # DLV-04: ``decisao`` reads only its focused phases; ``riscos`` too (prior focus).
    assert "## Priorização\n## Resumo\nVencedora" in user_of(requests[0])
    assert "## Enquadramento" not in user_of(requests[0])
    # Usage accounted on the run, one limiter slot per call.
    assert h.run(run_id).usage.llm_calls == 4
    assert h.limiter.slots == 4
    (step,) = h.deliverable_steps(run_id)
    assert step.usage.llm_calls == 4


async def test_unfocused_fragment_reads_the_whole_prior() -> None:
    h = harness(example={"anexos": ["item"]})
    h.llm.route(SYNTH, "entregável final: anexos.", answer({"anexos": ["a"]}))
    run_id = await h.start_run()

    await h.build(run_id)

    (request,) = h.llm.requests_for(SYNTH)
    prompt = user_of(request)
    # compose_prior with direct=3: every phase, whole.
    assert "## Enquadramento\n## Resumo\nO banco quer receita nova." in prompt
    assert "## Síntese\n## Resumo\nRecomendamos o limite pré-aprovado." in prompt


async def test_wave_width_bounds_the_parallel_fragments() -> None:
    in_flight = 0
    peak = 0

    async def slow(value: int) -> int:
        nonlocal in_flight, peak
        in_flight += 1
        peak = max(peak, in_flight)
        await asyncio.sleep(0)
        in_flight -= 1
        return value

    factories = [lambda v=v: slow(v) for v in range(7)]
    assert await gather_bounded(factories, 4) == list(range(7))
    assert peak == 4


# ── DLV-03: retries and fail-soft ──────────────────────────────────────────────


async def test_a_fragment_is_retried_once_and_a_lost_one_degrades_alone() -> None:
    h = harness()
    h.llm.route(SYNTH, "entregável final: decisao.", answer(DECISAO))
    h.llm.route(SYNTH, "entregável final: recomendacao.", answer("sem json"), answer(RECOMENDACAO))
    h.llm.route(SYNTH, "entregável final: riscos.", answer(RISCOS))
    h.llm.route(SYNTH, "entregável final: titulo.", LlmError("boom"), answer("nada"))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.data is not None
    assert len(h.llm.requests_for(SYNTH, "entregável final: recomendacao.")) == 2
    assert len(h.llm.requests_for(SYNTH, "entregável final: titulo.")) == 2
    assert data_of(content)["recomendacao"]["principal"] == "Limite pré-aprovado"
    assert data_of(content)["titulo"] == "não disponível"
    assert content.missing_slots == ("titulo",)
    assert not content.degraded  # a missing slot is not degradation


async def test_every_fragment_lost_degrades_the_deliverable() -> None:
    h = harness()
    h.llm.route(SYNTH, "", answer("nada estruturado"))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.rendered
    assert content.degraded
    assert content.degraded_reason == "estruturação falhou: nenhum fragmento voltou estruturado"
    assert len(h.llm.requests_for(SYNTH)) == 8  # 4 fragments x 2 attempts


async def test_a_terminal_provider_error_fails_the_run() -> None:
    h = harness()
    h.llm.route(SYNTH, "", LlmTerminalError("insufficient_quota"))
    run_id = await h.start_run()

    with pytest.raises(RunStopped) as stopped:
        await h.build(run_id)

    assert stopped.value.status is RunStatus.FAILED
    assert h.status(run_id) is RunStatus.FAILED
    error = h.run(run_id).error
    assert error is not None and error.reason == "llm_provider_unavailable"
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.FAILED
    assert len(h.llm.requests_for(SYNTH)) == 1


async def test_degraded_phases_and_an_incomplete_panel_are_reported() -> None:
    phases = (
        SeedPhase(
            key="priorizar",
            name="Priorização",
            primitive="converge-decision-matrix",
            text="## Resumo\nParcial.",
            contributors_ok=1,
            contributors_total=2,
            phase_ok=False,
        ),
    )
    h = harness(phases=phases)
    script_sections(h)
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.degraded
    assert content.degraded_reason == "painel incompleto: 1 de 2 membros"
    assert content.data is not None
    assert data_of(content)["degradacao"]["motivos"] == [
        "painel incompleto: 1 de 2 membros",
        "fase sem sucesso: Priorização",
    ]


# ── DLV-07: render failure, resume, cancel ──────────────────────────────────────


async def test_render_failure_keeps_the_markdown_readout() -> None:
    h = harness(renderer=RecordingTemplateRenderer(error=ValueError("template quebrado")))
    script_sections(h)
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and not content.rendered
    assert content.data is None and content.degraded
    assert content.degraded_reason == RENDER_FAILED
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.SUCCEEDED


async def test_a_succeeded_deliverable_is_not_rebuilt_on_resume() -> None:
    h = harness()
    script_sections(h)
    run_id = await h.start_run()
    first = await h.build(run_id)
    calls = len(h.llm.requests)

    again = await h.build(run_id)

    assert again == first
    assert len(h.llm.requests) == calls
    assert len(h.renderer.calls) == 1
    assert len(h.deliverable_steps(run_id)) == 1


async def test_a_step_left_running_too_many_times_degrades_without_a_call() -> None:
    h = harness()
    run_id = await h.start_run()
    slot = deliverable_slot(len(PHASES))
    for _ in range(3):  # three workers crashed mid-build: the step is left RUNNING
        await h.service._steps.begin(run_id, owner=OWNER, slot=slot)

    content = await h.build(run_id)

    assert content is not None and not content.rendered
    assert content.degraded_reason == ATTEMPTS_EXHAUSTED
    assert h.llm.requests == []
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.SUCCEEDED


async def test_the_deliverable_runs_to_the_end_past_the_run_limits() -> None:
    """Once the phases are done the deliverable is never cut by ``max_total_tokens`` (nor
    cost or steps): its calls are a fixed number, and the cut used to throw the whole
    session away right at the end (23/10). Its usage still counts on the run."""
    h = harness()
    script_sections(h)
    run_id = await h.start_run()
    run = h.run(run_id)
    run.usage = Usage(input_tokens=run.limits.max_total_tokens, output_tokens=1)

    content = await h.build(run_id)

    assert content is not None and content.rendered
    assert h.status(run_id) is RunStatus.RUNNING
    assert h.run(run_id).usage.total_tokens > run.limits.max_total_tokens + 1


async def test_cancel_mid_waves_stops_the_build() -> None:
    h = harness()
    run_id = await h.start_run()

    def cancel_then_answer(request: LlmRequest) -> LlmResult:
        h.cancel(run_id)
        return answer(DECISAO)

    h.llm.route(SYNTH, "entregável final: decisao.", cancel_then_answer)
    script_sections(h)

    with pytest.raises(RunStopped) as stopped:
        await h.build(run_id)

    assert stopped.value.status is RunStatus.CANCELLED
    assert h.status(run_id) is RunStatus.CANCELLED
    (step,) = h.deliverable_steps(run_id)
    assert step.status is StepStatus.FAILED
    # Nothing ran after the cancel: wave 2 never started.
    assert len(h.llm.requests_for(SYNTH)) == 1
    assert h.renderer.calls == []


async def test_a_run_not_running_is_stopped_before_anything() -> None:
    h = harness()
    run_id = await h.start_run()
    h.cancel(run_id)

    with pytest.raises(RunStopped):
        await h.build(run_id)
    assert h.deliverable_steps(run_id) == []


# ── QG-01..QG-04: quality gate ──────────────────────────────────────────────────


def gated(**overrides: Any) -> DeliverableHarness:
    values: dict[str, Any] = {"gate": GateConfig(enabled=True)}
    values.update(overrides)
    h = harness(**values)
    script_sections(h)
    return h


async def test_gate_pass_stamps_the_verdict_without_repair() -> None:
    h = gated(gate=GateConfig(enabled=True, judge_model="gpt-juiz"))
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and not content.degraded
    verificacao = data_of(content)["verificacao"]
    assert verificacao["veredito"] == "pass" and verificacao["ok"] is True
    assert verificacao["dimensoes"][0]["severidade"] == "alta"
    assert repairs(h) == 0
    (judge,) = h.llm.requests_for(JUDGE, "Entregável a verificar")
    assert judge.model_id == "gpt-juiz" and judge.temperature == 0.0
    assert judge.max_output_tokens == 4000
    assert judge.response_format is not None
    assert judge.response_format.name == "veredito_do_verificador"
    assert "Entregável final da sessão do time «Comitê de Oportunidades»" in user_of(judge)
    assert "Devolva SOMENTE este JSON" not in user_of(judge)  # structured: no prose schema
    assert system_of(judge).startswith("Você é o Verificador Independente")
    (grounding,) = h.llm.requests_for(JUDGE, "Afirmações-chave do entregável")
    assert grounding.response_format is None and grounding.temperature == 0.0
    # QG-02: the phases with their trail headers.
    assert "## 05-priorizacao.md — Priorização\n" in user_of(grounding)
    assert "## sintese.md — Síntese\n" in user_of(grounding)
    assert "1. Recomendação: Limite pré-aprovado. Racional:" in user_of(grounding)


async def test_sections_and_judge_read_the_context_and_the_question_stays_typed() -> None:
    """ANX-08/09: the attachments' context reaches the section and judge prompts; the
    deliverable's "question" keeps only the typed challenge."""
    context = "## Contexto dos documentos anexados\n\n### [anexo: contrato.pdf]\nPrazo de 12 meses."
    h = gated(challenge_context=context)
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None
    assert data_of(content)["meta"]["question"] == h.challenge
    sections = h.llm.requests_for(SYNTH, "entregável final:")
    assert sections and all(f"{h.challenge}\n\n{context}" in user_of(r) for r in sections)
    (judge,) = h.llm.requests_for(JUDGE, "Entregável a verificar")
    assert f"{h.challenge}\n\n{context}" in user_of(judge)


async def test_deliverable_calls_reach_the_usage_ledger_with_their_operations() -> None:
    """LU-05: structuring → ``squad_synthesis``, judge → ``squad_quality_gate``, the grounding
    check (also a JUDGE call) → ``squad_grounding``."""
    h = gated(gate=GateConfig(enabled=True))
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    events: list[UsageEvent] = []

    class _Recorder:
        def publish(self, event: UsageEvent) -> None:
            events.append(event)

    h.service._llm = UsageReportingLlmGateway(h.llm, _Recorder())
    run_id = await h.start_run()

    with usage_scope(tenant_id="tenant-a", correlation_id=str(run_id)):
        await h.build(run_id)

    operations = Counter(e.operation for e in events)
    assert operations == {
        "squad_synthesis": len(h.llm.requests_for(LlmCallRole.SYNTHESIS)),
        "squad_quality_gate": 1,
        "squad_grounding": 1,
    }
    assert {e.correlation_id for e in events} == {str(run_id)}


async def test_gate_fail_triggers_exactly_one_repair_and_rechecks() -> None:
    h = gated()
    h.llm.once(JUDGE, "Entregável a verificar", structured_answer(VERDICT_FAIL))
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and not content.degraded
    assert content.data is not None and data_of(content)["verificacao"]["veredito"] == "pass"
    assert repairs(h) == 1
    repair = h.llm.requests_for(SYNTH, "Um verificador independente")[0]
    assert (
        "aplique-as ao estruturar: alinhar a recomendação; dimensão «Consistência interna» "
        "reprovada: a recomendação diverge da matriz." in user_of(repair)
    )
    assert len(h.llm.requests_for(JUDGE, "Entregável a verificar")) == 2


async def test_a_persistent_fail_degrades_with_the_reason() -> None:
    h = gated()
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_FAIL))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.degraded
    assert content.degraded_reason == "reprovado no quality-gate: Consistência interna"
    assert content.data is not None
    assert data_of(content)["degradacao"]["motivo"] == content.degraded_reason
    assert data_of(content)["verificacao"]["veredito"] == "fail"
    assert repairs(h) == 1
    assert len(h.llm.requests_for(JUDGE, "Entregável a verificar")) == 2


async def test_judge_falls_back_to_the_text_contract() -> None:
    h = gated()
    h.llm.once(JUDGE, "Entregável a verificar", LlmError("json_schema not supported"))
    h.llm.route(JUDGE, "Entregável a verificar", answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and not content.degraded
    first, second = h.llm.requests_for(JUDGE, "Entregável a verificar")
    assert first.response_format is not None and second.response_format is None
    assert "Devolva SOMENTE este JSON" in user_of(second)
    assert "Em `dimensao`, copie o nome EXATAMENTE" in user_of(second)


async def test_judge_without_schema_setting_asks_text_first() -> None:
    h = gated(settings=DeliverableSettings(gate_json_schema=False))
    h.llm.route(
        JUDGE, "Entregável a verificar", answer("```json\n" + json.dumps(VERDICT_PASS) + "\n```")
    )
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and not content.degraded
    (judge,) = h.llm.requests_for(JUDGE, "Entregável a verificar")
    assert judge.response_format is None


async def test_an_unreadable_verdict_is_reread_once() -> None:
    h = gated()
    h.llm.once(JUDGE, "Entregável a verificar", answer("não sei"))
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.data is not None
    assert data_of(content)["verificacao"]["amostras_relidas"] == 1
    assert data_of(content)["verificacao"]["veredito"] == "pass"


async def test_a_judge_that_never_answers_leaves_the_deliverable_unverified() -> None:
    h = gated()
    h.llm.route(JUDGE, "Entregável a verificar", LlmTerminalError("401"))
    run_id = await h.start_run()

    content = await h.build(run_id)

    # Legacy: after the deliverable exists, the provider dying only degrades.
    assert h.status(run_id) is RunStatus.RUNNING
    assert content is not None and content.degraded
    assert content.degraded_reason == "quality-gate indisponível: entregável não verificado"
    assert content.data is not None
    assert data_of(content)["verificacao"]["ok"] is False
    assert data_of(content)["verificacao"]["veredito"] == "não disponível"
    assert repairs(h) == 0


async def test_grounding_marks_unsupported_claims() -> None:
    h = gated()
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    sem_lastro = {
        "claims": [
            {
                "claim": "Recomendação: Limite pré-aprovado",
                "suporte": "sem-lastro",
                "fonte": "",
            }
        ]
    }
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(sem_lastro))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.data is not None
    verificacao = data_of(content)["verificacao"]
    assert verificacao["grounding_ok"] is False
    assert verificacao["claims"][0]["suporte"] == "sem-lastro"
    assert verificacao["itens"][-1]["item"].startswith("afirmação sem lastro nos registros")
    assert verificacao["veredito"] == "fail"
    assert content.degraded_reason == "reprovado no quality-gate: itens de severidade alta"
    assert repairs(h) == 1


async def test_source_tooth_uses_the_lens_citations_and_the_acervo() -> None:
    phases = (
        PHASES[0],
        SeedPhase(
            key="priorizar",
            name="Priorização",
            primitive="converge-decision-matrix",
            text="## Resumo\nVencedora: limite pré-aprovado, 90.",
            lenses=(
                SeedLens(
                    "Voz do Cliente",
                    "cliente",
                    "NOTA",
                    citations=("setor/credito-pme.md", "credito-pme.md"),
                ),
            ),
        ),
    )
    h = gated(
        phases=phases,
        acervo=(
            ("setor", "credito-pme.md", "# Crédito PME\ncorpo"),
            ("setor", "outro.md", "# Outro estudo\ncorpo"),
        ),
    )
    h.llm.rules.clear()
    h.llm.route(SYNTH, "entregável final: decisao.", answer(DECISAO))
    h.llm.route(
        SYNTH,
        "entregável final: recomendacao.",
        answer(
            {
                "recomendacao": {
                    "principal": "Limite pré-aprovado",
                    "racional": "Carteira de R$ 1 tri [fonte: setor/outro.md].",
                }
            }
        ),
    )
    h.llm.route(SYNTH, "entregável final: riscos.", answer(RISCOS))
    h.llm.route(SYNTH, "entregável final: titulo.", answer(TITULO))
    h.llm.route(JUDGE, "Entregável a verificar", structured_answer(VERDICT_PASS))
    h.llm.route(JUDGE, "Afirmações-chave do entregável", answer(GROUNDED))
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert content is not None and content.degraded
    assert content.degraded_reason == (
        "reprovado no quality-gate: fonte citada mas não injetada neste spawn: outro.md"
    )
    repair = h.llm.requests_for(SYNTH, "Um verificador independente")[0]
    assert "Cite APENAS as fontes que aparecem no bloco de dossiê recebido" in user_of(repair)
    assert content.data is not None
    (fonte,) = data_of(content)["fontes"]
    assert fonte["ref"] == "setor/outro.md"
    assert fonte["rotulo"] == "Outro estudo"
