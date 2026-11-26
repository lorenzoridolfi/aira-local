"""``SessionPhaseService.convene`` (T9): CONV-01, 02, 04, 05, 11..14, 17."""

from dataclasses import replace
from typing import Any

import pytest

from app.modules.orchestration.application.engine.phases.service import (
    LLM_PROVIDER_UNAVAILABLE,
    PhaseServiceSettings,
)
from app.modules.orchestration.application.engine.phases.steps import convene_sequence
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    RunStopped,
    seat_key,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.domain.convocation import (
    CONVENE_SCHEMA_NAME,
    REASON_DISABLED,
    REASON_INVALID_OUTPUT,
    REASON_LEGACY_RUN,
    REASON_LLM_ERROR,
    Convocation,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_plan import (
    PhaseSpec,
    SeatMethod,
    SessionPlan,
    StrategicContext,
)
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.shared.application.llm_call_context import call_context
from app.shared.domain.ids import EntityId
from tests.fakes.llm import fake_usage, structured, text, tool_calls

from .phase_harness import ANALISTA, CRITICO, OWNER, PESQUISADORA, PhaseHarness, phase, plan

FRAME = phase("enquadramento", "frame-challenge")
INQUIRY = phase(
    "leituras",
    "parallel-inquiry",
    ANALISTA,
    CRITICO,
    PESQUISADORA,
    tasks={"critic": "Ataque a tese."},
)
SOLO = phase("solo", "parallel-inquiry", PESQUISADORA)
STRATEGIC = StrategicContext(context_strategic="Mirar PMEs do Nordeste", goal="Crescer 20%")
ON = PhaseServiceSettings(max_step_attempts=3, convene=True)


def _plan(*phases: object) -> SessionPlan:
    return replace(plan(*phases), strategic=STRATEGIC)  # type: ignore[arg-type]


def _answer(*seats: str, rationale: str = "Porque sim.") -> JsonObject:
    return {
        "convocados": [{"assento": key} for key in seats],
        "dispensados": [],
        "justificativa": rationale,
    }


def _convene_step(h: PhaseHarness, run_id: object) -> RunStep:
    (step,) = [s for s in h.steps(run_id) if s.kind is StepKind.ORCHESTRATION]  # type: ignore[arg-type]
    return step


async def test_convenes_a_subset_and_stores_the_step() -> None:
    h = PhaseHarness(_plan(FRAME, INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(
        structured(
            _answer(seat_key(PESQUISADORA), seat_key(CRITICO), rationale="segredo: mirar PMEs"),
            usage=fake_usage(40, 10),
        )
    )

    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    # Plan seat order, not the answer's.
    assert [s.key for s in convocation.convened] == [seat_key(CRITICO), seat_key(PESQUISADORA)]
    assert convocation.discards == ()

    step = _convene_step(h, run_id)
    assert step.status is StepStatus.SUCCEEDED
    assert step.sequence == convene_sequence(1)
    assert step.workflow_step_key == "leituras"
    assert step.prompt_version and "convene_system@v2" in step.prompt_version
    assert Convocation.from_json(h.artifact(step).content) == convocation
    assert h.run(run_id).usage.llm_calls == 1

    (event,) = [e for e in h.events.events[run_id] if str(e.type) == "decision.made"]
    assert event.data["phase_key"] == "leituras"
    assert "segredo" not in str(event.data)
    # MET-06: the published convocation names seats only.
    assert "methods" not in str(event.data)


async def test_the_orchestrator_sees_the_strategic_context_and_the_repertoire() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(structured(_answer(seat_key(ANALISTA))))

    await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    (request,) = h.requests(LlmCallRole.ORCHESTRATOR)
    assert request.response_format is not None
    assert request.response_format.name == CONVENE_SCHEMA_NAME
    system, user = request.messages
    assert system.role is MessageRole.SYSTEM
    assert "Contexto estratégico: Mirar PMEs do Nordeste" in system.content
    assert "Objetivo maior: Crescer 20%" in system.content
    assert f"### assento: {seat_key(PESQUISADORA)}" in user.content
    assert "- `swot` · para quê: matriz SWOT" in user.content
    assert f"- {seat_key(CRITICO)}: Ataque a tese." in user.content
    # The persona never reaches the convocation prompt.
    assert "Você pesquisa." not in user.content + system.content


async def test_the_only_candidate_is_convened_even_if_the_answer_drops_it() -> None:
    h = PhaseHarness(_plan(SOLO), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(structured({"convocados": [], "dispensados": [], "justificativa": ""}))

    convocation = await h.service.convene(run_id, owner=OWNER, phase=SOLO)

    assert convocation.convened_keys() == frozenset({seat_key(PESQUISADORA)})
    assert not convocation.degraded
    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == 1


async def test_invalid_answers_are_retried_with_the_error_then_everyone_is_convened() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    bad = _answer("fantasma/x")
    h.orchestrator(structured(bad), structured(bad), structured(bad))

    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert convocation.degraded
    assert convocation.reason == REASON_INVALID_OUTPUT
    assert convocation.convened_keys() == frozenset(seat_key(s) for s in INQUIRY.members)
    requests = h.requests(LlmCallRole.ORCHESTRATOR)
    assert len(requests) == 3
    assert "rejeitada" in requests[1].messages[-1].content
    assert h.run(run_id).usage.llm_calls == 3
    assert Convocation.from_json(h.artifact(_convene_step(h, run_id)).content).degraded


async def test_a_second_valid_answer_after_a_rejection_wins() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(structured(_answer("fantasma/x")), structured(_answer(seat_key(ANALISTA))))

    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert convocation.convened_keys() == frozenset({seat_key(ANALISTA)})
    assert not convocation.degraded


async def test_each_convocation_attempt_says_its_phase_and_attempt_in_the_call_log() -> None:
    """RL-07: ``fase X · convocação · tentativa n`` under the run's call context."""
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(structured(_answer("fantasma/x")), structured(_answer(seat_key(ANALISTA))))

    with call_context(run_id=str(run_id)):
        await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert [c.detail if c else None for c in h.llm.contexts] == [
        "fase leituras · convocação · tentativa 1",
        "fase leituras · convocação · tentativa 2",
    ]


async def test_resume_reads_the_stored_convocation_without_a_call() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(structured(_answer(seat_key(ANALISTA))))
    first = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    again = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert again == first
    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == 1
    assert [str(t) for t in h.events.types(run_id)].count("decision.made") == 1


async def test_a_terminal_provider_error_fails_the_run() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(LlmTerminalError("quota"))

    with pytest.raises(RunStopped):
        await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert h.status(run_id) is RunStatus.FAILED
    assert h.run(run_id).error is not None
    assert h.run(run_id).error.reason == LLM_PROVIDER_UNAVAILABLE


async def test_a_provider_error_degrades_to_everyone() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.orchestrator(LlmError("timeout"))

    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert convocation.degraded
    assert convocation.reason == REASON_LLM_ERROR


async def test_feature_off_convenes_everyone_without_a_call_or_a_step() -> None:
    h = PhaseHarness(_plan(INQUIRY))

    run_id = await h.start_run()
    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert convocation.reason == REASON_DISABLED
    assert convocation.convened_keys() == frozenset(seat_key(s) for s in INQUIRY.members)
    assert h.requests(LlmCallRole.ORCHESTRATOR) == []
    assert h.steps(run_id) == []


async def test_a_phase_with_lenses_from_before_the_feature_is_not_convened() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    h.participant(text("Leitura antiga."))
    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    convocation = await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert convocation.reason == REASON_LEGACY_RUN
    assert h.requests(LlmCallRole.ORCHESTRATOR) == []
    assert not [s for s in h.steps(run_id) if s.kind is StepKind.ORCHESTRATION]


async def test_a_cancelled_run_stops_before_the_call() -> None:
    h = PhaseHarness(_plan(INQUIRY), settings=ON)
    run_id = await h.start_run()
    await h.service.resume_state(run_id, owner=OWNER)
    h.cancel(run_id)

    with pytest.raises(RunStopped):
        await h.service.convene(run_id, owner=OWNER, phase=INQUIRY)

    assert h.requests(LlmCallRole.ORCHESTRATOR) == []


# --- the lens picks from its whole repertoire, cut by ``inject_methods`` (MET-03, 04, 12..15) ---

STRATEGIST = replace(
    PESQUISADORA, methods=(SeatMethod("swot", "matriz SWOT"), SeatMethod("pestel", "macro"))
)


def _inquiry(inject_methods: int | None = None) -> PhaseSpec:
    return phase(
        "leituras",
        "parallel-inquiry",
        CRITICO,
        STRATEGIST,
        inject_methods=inject_methods,
    )


def _lens_prompt(h: PhaseHarness) -> str:
    request = h.requests(LlmCallRole.PARTICIPANT)[0]
    return "\n".join(m.content for m in request.messages)


def _tool_names(h: PhaseHarness) -> list[str]:
    request = h.requests(LlmCallRole.PARTICIPANT)[0]
    return [tool.name for tool in request.tools]


def _method_enum(h: PhaseHarness) -> list[str]:
    request = h.requests(LlmCallRole.PARTICIPANT)[0]
    (tool,) = [t for t in request.tools if t.name == "abrir_metodo"]
    parameters: Any = tool.parameters
    return list(parameters["properties"]["metodo"]["enum"])


def _lens_content(h: PhaseHarness, run_id: object) -> JsonObject:
    (step,) = [s for s in h.steps(run_id) if s.kind is StepKind.LENS]  # type: ignore[arg-type]
    return h.artifact(step).content


async def _convened_harness(
    inquiry: PhaseSpec, *, settings: PhaseServiceSettings = ON
) -> tuple[PhaseHarness, EntityId]:
    """A run whose phase convocation was stored WITH methods for the strategist (the model
    may still send ``metodos``; a run from before the deploy has them stored)."""
    h = PhaseHarness(_plan(inquiry), settings=settings)
    h.material.add_method("swot", "Passo a passo do SWOT.")
    h.material.add_method("pestel", "Passo a passo do PESTEL.")
    run_id = await h.start_run()
    answer = _answer(seat_key(STRATEGIST), rationale="segredo: mirar PMEs")
    answer["convocados"] = [
        {"assento": seat_key(STRATEGIST), "metodos": [{"slug": "pestel", "para_que": "só"}]}
    ]
    h.orchestrator(structured(answer))
    await h.service.convene(run_id, owner=OWNER, phase=inquiry)
    return h, run_id


async def test_the_lens_gets_its_whole_repertoire_whatever_the_convocation_says() -> None:
    inquiry = _inquiry()
    h, run_id = await _convened_harness(inquiry)
    h.participant(text("Leitura da estrategista."))

    await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=STRATEGIST)

    prompt = _lens_prompt(h)
    assert _tool_names(h) == ["abrir_dossie", "abrir_metodo"]
    assert _method_enum(h) == ["pestel", "swot"]
    assert "Seu repertório de métodos (até 2 aberturas)" in prompt
    assert prompt.index("`swot` — matriz SWOT") < prompt.index("`pestel` — macro")
    assert "designou" not in prompt
    # CONV-10: nothing of the convocation rationale or the strategy reaches the lens.
    for leak in ("segredo", "Mirar PMEs", "Crescer 20%"):
        assert leak not in prompt


async def test_inject_methods_zero_offers_no_method_tool() -> None:
    inquiry = _inquiry(inject_methods=0)
    h, run_id = await _convened_harness(inquiry)
    h.participant(text("Leitura."))

    await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=STRATEGIST)

    assert _tool_names(h) == ["abrir_dossie"]
    assert "abrir_metodo" not in _lens_prompt(h)
    assert _lens_content(h, run_id)["methods"] == []


async def test_inject_methods_one_refuses_the_second_opening_and_records_the_opened() -> None:
    inquiry = _inquiry(inject_methods=1)
    h, run_id = await _convened_harness(inquiry)
    h.participant(
        tool_calls(("abrir_metodo", {"metodo": "pestel"})),
        tool_calls(("abrir_metodo", {"metodo": "swot"})),
        text("Leitura com PESTEL."),
    )

    contribution = await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=STRATEGIST)

    assert _method_enum(h) == ["pestel", "swot"]
    assert "(até 1 aberturas)" in _lens_prompt(h)
    last = h.requests(LlmCallRole.PARTICIPANT)[-1]
    tool_answers = [m.content for m in last.messages if m.role is MessageRole.TOOL]
    assert "Passo a passo do PESTEL." in tool_answers[0]
    assert tool_answers[1] == "Você atingiu o número de aberturas de método desta fase."
    # MET-17: the LENS step records what the lens opened; a resumed lens reads it back.
    assert contribution.methods == ("pestel",)
    assert _lens_content(h, run_id)["methods"] == ["pestel"]
    again = await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=STRATEGIST)
    assert again.methods == ("pestel",)


@pytest.mark.parametrize(
    ("inject_methods", "injected"),
    [(None, ["swot", "pestel"]), (0, []), (1, ["swot"])],
)
async def test_preinjection_follows_inject_methods_in_ordinal_order(
    inject_methods: int | None, injected: list[str]
) -> None:
    inquiry = _inquiry(inject_methods=inject_methods)
    h, run_id = await _convened_harness(inquiry, settings=replace(ON, spawn_tools=False))
    h.participant(text("Leitura."))

    await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=STRATEGIST)

    prompt = _lens_prompt(h)
    assert ("Passo a passo do SWOT." in prompt) is ("swot" in injected)
    assert ("Passo a passo do PESTEL." in prompt) is ("pestel" in injected)
    assert _lens_content(h, run_id)["methods"] == injected


async def test_a_degraded_convocation_gives_the_lens_the_same_material() -> None:
    inquiry = _inquiry()
    convened, convened_run = await _convened_harness(inquiry)
    convened.participant(text("Leitura."))
    await convened.service.run_lens(convened_run, owner=OWNER, phase=inquiry, seat=STRATEGIST)
    degraded = PhaseHarness(_plan(inquiry), settings=ON)
    degraded_run = await degraded.start_run()
    degraded.orchestrator(LlmError("timeout"))
    assert (await degraded.service.convene(degraded_run, owner=OWNER, phase=inquiry)).degraded
    degraded.participant(text("Leitura."))

    await degraded.service.run_lens(degraded_run, owner=OWNER, phase=inquiry, seat=STRATEGIST)

    assert _lens_prompt(degraded) == _lens_prompt(convened)
    assert _tool_names(degraded) == _tool_names(convened)


# --- visibility (MET-17) -----------------------------------------------------------------------


async def test_the_consolidated_artifact_names_the_methods_each_lens_opened() -> None:
    inquiry = _inquiry()
    h, run_id = await _convened_harness(inquiry)
    h.orchestrator(text("Consolidado."))
    h.participant(
        text("Crítica."),
        tool_calls(("abrir_metodo", {"metodo": "swot"})),
        text("Pesquisa."),
    )
    contributions = [
        await h.service.run_lens(run_id, owner=OWNER, phase=inquiry, seat=seat)
        for seat in (CRITICO, STRATEGIST)
    ]

    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=inquiry, contributions=contributions
    )

    # Only who opened something is named; the stored convocation methods play no part.
    assert content.used_methods == ((STRATEGIST.name, ("swot",)),)
    assert content.to_json()["used_methods"] == {STRATEGIST.name: ["swot"]}
