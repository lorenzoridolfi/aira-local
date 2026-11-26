"""``SessionPhaseService`` (T9): every method of ``PhaseExecutionApi`` over the fakes."""

import asyncio
from datetime import timedelta

import pytest

from app.modules.orchestration.application.engine.phases.prompts import DebateTurn
from app.modules.orchestration.application.engine.phases.service import (
    ATTEMPTS_EXHAUSTED,
    LLM_PROVIDER_UNAVAILABLE,
    WORKFLOW_UNAVAILABLE,
    PhaseServiceSettings,
    spawn_max_tokens,
)
from app.modules.orchestration.application.engine.phases.steps import (
    PhaseSteps,
    StepsSettings,
    clip_summary,
    deliverable_sequence,
    deliverable_slot,
    lens_sequence,
    phase_sequence,
    turn_sequence,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseRoute,
    RunStopped,
    phase_route,
    seat_key,
)
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmRequest,
    LlmResult,
    LlmTerminalError,
    MessageRole,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import FailureReason, RunStatus, Usage
from app.modules.orchestration.domain.session_plan import ConsolidateMode
from app.modules.orchestration.domain.session_text import (
    RECORD_HEADING,
    LensContribution,
    compile_record,
)
from app.modules.orchestration.domain.step import (
    DELIVERABLE_PHASE_KEY,
    MAX_SUMMARY_CHARS,
    RunStep,
    StepKind,
    StepStatus,
)
from app.shared.domain.errors import ConcurrentModificationError, ConflictError, ValidationError
from app.shared.domain.ids import EntityId
from tests.fakes.call_log import RecordingCallRecorder
from tests.fakes.llm import fake_usage, text, tool_calls

from .phase_harness import (
    ANALISTA,
    CHALLENGE,
    CRITICO,
    OWNER,
    PESQUISADORA,
    SINTETIZADOR,
    WORD_CAP,
    PhaseHarness,
    limits,
    phase,
    plan,
)

FRAME = phase("enquadramento", "frame-challenge")
INQUIRY = phase("leituras", "parallel-inquiry", ANALISTA, CRITICO)
SYNTHESIS = phase("sintese", "synthesis")
DEBATE = phase("debate", "round-robin", ANALISTA, CRITICO, rounds=("abertura", "réplica"))


def _orch_system(request: LlmRequest) -> str:
    return request.messages[0].content


def _user(request: LlmRequest) -> str:
    return request.messages[1].content


async def _close_frame(h: PhaseHarness, run_id: EntityId, briefing: str = "Briefing.") -> None:
    h.orchestrator(text(briefing))
    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)
    await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)


# ── pure helpers ─────────────────────────────────────────────────────────────


def test_phase_route_follows_the_legacy_precedence() -> None:
    assert phase_route(phase("f", "frame-challenge", ANALISTA)) is PhaseRoute.ORCHESTRATOR
    assert phase_route(SYNTHESIS) is PhaseRoute.ORCHESTRATOR
    assert phase_route(DEBATE) is PhaseRoute.ROUND_ROBIN
    assert phase_route(phase("d", "round-robin")) is PhaseRoute.SKIP
    assert phase_route(INQUIRY) is PhaseRoute.LENSES
    assert phase_route(phase("c", "converge-cluster")) is PhaseRoute.ORCHESTRATOR


def test_spawn_max_tokens_is_the_legacy_ceiling() -> None:
    assert spawn_max_tokens(0, llm_max_tokens=3500, headroom=1.4) is None
    assert spawn_max_tokens(250, llm_max_tokens=3500, headroom=1.4) == 1050
    assert spawn_max_tokens(2000, llm_max_tokens=3500, headroom=1.4) == 3500


def test_sequences_are_disjoint_per_phase_and_kind() -> None:
    assert lens_sequence(0, 0) == 1
    assert turn_sequence(0, 0) == 1000
    assert phase_sequence(0) == 9999
    assert lens_sequence(1, 0) == 10_001
    with pytest.raises(ValidationError):
        lens_sequence(0, 999)
    with pytest.raises(ValidationError):
        turn_sequence(0, 8999)
    # The deliverable sits past every phase block (DLV-07).
    assert deliverable_sequence(3) == 30_000 > phase_sequence(2)
    with pytest.raises(ValidationError):
        deliverable_sequence(-1)
    slot = deliverable_slot(3)
    assert (slot.kind, slot.phase_key, slot.sequence) == (
        StepKind.DELIVERABLE,
        DELIVERABLE_PHASE_KEY,
        30_000,
    )


def test_clip_summary_fits_the_step_column() -> None:
    assert len(clip_summary("x" * 2000)) == MAX_SUMMARY_CHARS
    assert clip_summary(" curto ") == "curto"


def test_settings_validate() -> None:
    with pytest.raises(ValidationError):
        PhaseServiceSettings(tool_rounds=0)
    with pytest.raises(ValidationError):
        PhaseServiceSettings(max_step_attempts=0)
    with pytest.raises(ValidationError):
        PhaseServiceSettings(llm_max_tokens=0)
    with pytest.raises(ValidationError):
        PhaseServiceSettings(prior_summary_max_chars=0)
    with pytest.raises(ValidationError):
        PhaseServiceSettings(prior_direct_synthesis=0)


# ── resume_state ─────────────────────────────────────────────────────────────


async def test_resume_state_of_a_fresh_run() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run()

    state = await h.service.resume_state(run_id, owner=OWNER)

    assert state.status is RunStatus.RUNNING
    assert state.current_step_index == 0
    assert state.current_phase is not None and state.current_phase.key == "enquadramento"
    assert state.challenge == CHALLENGE
    assert state.closed_phases == () and state.briefing == ""
    assert h.event_types(run_id) == ["run.started"]


async def test_resume_state_carries_who_started_the_run() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    h.run(run_id).created_by_name = "Ana Souza"

    state = await h.service.resume_state(run_id, owner=OWNER)

    assert state.tenant_id == h.run(run_id).tenant_id
    assert state.created_by == "user-1"
    assert state.created_by_name == "Ana Souza"


async def test_resume_state_stops_a_run_that_is_not_running() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    h.cancel(run_id)

    with pytest.raises(RunStopped) as stopped:
        await h.service.resume_state(run_id, owner=OWNER)

    assert stopped.value.status is RunStatus.CANCELLED


async def test_resume_state_fails_the_run_without_a_plan() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    h.catalog.plans.clear()

    with pytest.raises(RunStopped):
        await h.service.resume_state(run_id, owner=OWNER)

    assert h.status(run_id) is RunStatus.FAILED
    error = h.run(run_id).error
    assert error is not None and error.reason == WORKFLOW_UNAVAILABLE


async def test_resume_state_reads_closed_phases_and_half_done_lenses() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run()
    await _close_frame(h, run_id, "Briefing da sessão.")
    h.participant(text("Leitura da analista."))
    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    state = await h.service.resume_state(run_id, owner=OWNER)

    assert [c.key for c in state.closed_phases] == ["enquadramento"]
    assert state.briefing == "Briefing da sessão."
    assert state.current_phase is not None and state.current_phase.key == "leituras"
    assert dict(state.lenses_done) == {
        seat_key(ANALISTA): LensContribution("Ana Analista", "analyst", "Leitura da analista.")
    }
    assert "run.started" not in h.event_types(run_id)  # only for a run with no step


# ── orchestrator phases ──────────────────────────────────────────────────────


async def test_frame_challenge_and_close_phase() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run()
    h.orchestrator(text("<think>hmm</think>Problema real — e tensões.", usage=fake_usage(10, 5)))

    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)

    assert content == PhaseArtifactContent(
        text="Problema real, e tensões.",
        primitive="frame-challenge",
        contributors=("Facilitadora",),
    )
    [request] = h.requests(LlmCallRole.ORCHESTRATOR)
    assert "Facilitadora" in _orch_system(request)
    assert f'Desafio: "{CHALLENGE}".' in _user(request)
    assert request.response_format is None and request.max_output_tokens is None
    [step] = h.steps(run_id)
    assert step.kind is StepKind.PHASE and step.status is StepStatus.RUNNING
    assert step.usage.total_tokens == 15
    assert step.prompt_version is not None
    assert step.prompt_version.startswith("orchestrator_system@v1")
    assert "frame_challenge@v1" in step.prompt_version
    assert h.run(run_id).usage.total_tokens == 15

    await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)

    [step] = h.steps(run_id)
    assert step.status is StepStatus.SUCCEEDED and step.sequence == phase_sequence(0)
    assert step.usage.total_tokens == 15
    assert h.artifact(step).content == content.to_json()
    assert h.run(run_id).current_step_index == 1
    assert h.run(run_id).usage.total_tokens == 15
    assert h.event_types(run_id) == ["step.started", "step.completed"]
    assert h.limiter.slots == 1


async def test_close_phase_is_idempotent_and_guards_the_current_phase() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY, SYNTHESIS))
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    content = PhaseArtifactContent(text="x", primitive="frame-challenge")

    await h.service.close_phase(run_id, owner=OWNER, phase=FRAME, content=content)
    with pytest.raises(ValidationError):
        await h.service.close_phase(run_id, owner=OWNER, phase=SYNTHESIS, content=content)

    assert h.run(run_id).current_step_index == 1
    # A replayed orchestrator node returns the stored artifact without calling the model.
    again = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)
    assert again.text == "Briefing."
    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == 1


async def test_synthesis_reads_the_prior_and_the_last_close_leaves_the_run_to_finish() -> None:
    h = PhaseHarness(plan(FRAME, SYNTHESIS))
    run_id = await h.start_run()
    await _close_frame(h, run_id, "## Resumo\nO enquadramento.")
    h.orchestrator(text("Readout final."))

    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=SYNTHESIS)
    await h.service.close_phase(run_id, owner=OWNER, phase=SYNTHESIS, content=content)

    request = h.requests(LlmCallRole.ORCHESTRATOR)[-1]
    assert "Registros:\n## Fase enquadramento\n## Resumo\nO enquadramento." in _user(request)
    assert content.contributors == ("Facilitadora",) and content.phase_ok
    # W6: past the last phase the run stays RUNNING for the deliverable; finish completes it.
    assert h.status(run_id) is RunStatus.RUNNING
    assert h.run(run_id).current_step_index == 2
    assert "run.completed" not in h.event_types(run_id)

    state = await h.service.resume_state(run_id, owner=OWNER)
    assert state.current_step_index == 2 and state.current_phase is None
    assert [c.key for c in state.closed_phases] == [FRAME.key, SYNTHESIS.key]

    await h.service.finish(run_id, owner=OWNER)
    assert h.status(run_id) is RunStatus.COMPLETED
    assert h.event_types(run_id)[-1] == "run.completed"
    assert h.events.expirations[run_id] == h.settings.event_stream_ttl


async def test_phase_without_members_and_without_synthesizer() -> None:
    lonely = phase("agrupar", "converge-cluster", gate="approval")
    h = PhaseHarness(plan(FRAME, lonely))
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    h.orchestrator(text("Consolidado."))

    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=lonely)

    user = _user(h.requests(LlmCallRole.ORCHESTRATOR)[-1])
    assert "Registros:\n## Fase enquadramento" in user
    # A gate phase in autonomous mode without ``orchestrator_auto`` gets the auto guidance.
    assert "Modo autônomo, sem usuário presente" in user
    assert content.text == "Consolidado." and content.contributors == ("Facilitadora",)


async def test_memberless_phase_binds_the_synthesizer() -> None:
    cluster = phase(
        "agrupar",
        "converge-cluster",
        consolidate=ConsolidateMode.NONE,
        participants=("synthesizer",),
    )
    h = PhaseHarness(plan(FRAME, cluster, synthesizer=SINTETIZADOR))
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    h.participant(text("Clusters do sintetizador."))

    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=cluster)

    assert content.text == "### Sil Sintetizador (synthesizer)\nClusters do sintetizador."
    assert content.contributors == ("Sil Sintetizador",)
    assert (content.contributors_ok, content.contributors_total) == (1, 1)
    lens = [s for s in h.steps(run_id) if s.kind is StepKind.LENS]
    assert [s.sequence for s in lens] == [lens_sequence(1, 0)]
    assert len(h.requests(LlmCallRole.ORCHESTRATOR)) == 1  # only the frame


async def test_synthesizer_is_not_bound_unless_the_phase_lists_it() -> None:
    cluster = phase("agrupar", "converge-cluster", participants=("ghost-agent",))
    h = PhaseHarness(plan(FRAME, cluster, synthesizer=SINTETIZADOR))
    run_id = await h.start_run()
    await _close_frame(h, run_id)
    h.orchestrator(text("Consolidado pelo orquestrador."))

    content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=cluster)

    assert content.text == "Consolidado pelo orquestrador."
    assert content.contributors == ("Facilitadora",)
    assert h.requests(LlmCallRole.PARTICIPANT) == []
    assert "Registros:" in _user(h.requests(LlmCallRole.ORCHESTRATOR)[-1])
    with pytest.raises(ValidationError):  # the synthesizer does not sit in this phase
        await h.service.run_lens(run_id, owner=OWNER, phase=cluster, seat=SINTETIZADOR)


async def test_run_orchestrator_phase_rejects_a_lens_phase() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    with pytest.raises(ValidationError):
        await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=INQUIRY)


# ── lenses ───────────────────────────────────────────────────────────────────


async def test_parallel_lenses_then_synthesized_consolidation() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run()
    await _close_frame(h, run_id, "Briefing do desafio.")
    h.participant(text("Leitura A — forte."), text("Leitura B."))

    contributions = await asyncio.gather(
        h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA),
        h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=CRITICO),
    )

    assert contributions[0] == LensContribution("Ana Analista", "analyst", "Leitura A, forte.")
    lens_steps = [s for s in h.steps(run_id) if s.kind is StepKind.LENS]
    assert [s.sequence for s in lens_steps] == [lens_sequence(1, 0), lens_sequence(1, 1)]
    assert all(s.status is StepStatus.SUCCEEDED for s in lens_steps)
    assert lens_steps[0].participant_key == "analista" and lens_steps[0].participant_version == 2
    assert lens_steps[0].prompt_version is not None
    assert lens_steps[0].prompt_version.startswith("lens_system@v1")
    assert "lens_user@v1" in lens_steps[0].prompt_version
    assert [s.citations for s in lens_steps] == [(), ()]  # IN-02: no material, no source
    assert h.artifact(lens_steps[0]).content == {
        "text": "Leitura A, forte.",
        "ok": True,
        "agent_name": "Ana Analista",
        "role": "analyst",
        "seat_key": "analyst/analista",
        "methods": [],  # MET-17: nothing opened (no material)
    }
    first = h.requests(LlmCallRole.PARTICIPANT)[0]
    assert first.model_id is None
    assert first.max_output_tokens == spawn_max_tokens(WORD_CAP, llm_max_tokens=3500, headroom=1.4)
    assert first.tools == () and first.response_format is None
    assert "Registros das fases anteriores:\n## Fase enquadramento" in _user(first)
    assert "Você é a analista." in _orch_system(first)

    h.orchestrator(text("## Resumo\nConsolidado."))
    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=INQUIRY, contributions=contributions
    )

    consolidation = _user(h.requests(LlmCallRole.ORCHESTRATOR)[-1])
    assert "Briefing do desafio." in consolidation
    assert "### Ana Analista (analyst)\nLeitura A, forte." in consolidation
    assert content == PhaseArtifactContent(
        text="## Resumo\nConsolidado.",
        primitive="parallel-inquiry",
        contributors=("Ana Analista", "Caio Crítico"),
        contributors_ok=2,
        contributors_total=2,
        phase_ok=True,
    )
    await h.service.close_phase(run_id, owner=OWNER, phase=INQUIRY, content=content)
    assert h.status(run_id) is RunStatus.RUNNING  # the deliverable and finish come next
    assert h.run(run_id).current_step_index == 2
    assert h.run(run_id).usage.llm_calls == 4
    assert h.limiter.slots == 4


CONTEXT = "## Contexto dos documentos anexados\n\n### [anexo: contrato.pdf]\nPrazo de 12 meses."


async def test_the_prompts_read_the_challenge_with_the_attachments_context() -> None:
    """ANX-08/09: frame and lens prompts get the context block; the digest keeps the typed
    challenge only."""
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run(run_input={"challenge": CHALLENGE, "challenge_context": CONTEXT})
    await _close_frame(h, run_id)
    h.participant(text("Leitura."))

    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    [frame] = h.requests(LlmCallRole.ORCHESTRATOR)
    assert f'Desafio: "{CHALLENGE}\n\n{CONTEXT}".' in _user(frame)
    [lens] = h.requests(LlmCallRole.PARTICIPANT)
    assert f"{CHALLENGE}\n\n{CONTEXT}" in _user(lens)
    state = await h.service.resume_state(run_id, owner=OWNER)
    assert state.challenge == CHALLENGE


async def test_a_persisted_lens_is_not_called_again() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.participant(text("Leitura única."))
    first = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    again = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert again == first
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 1
    assert len([s for s in h.steps(run_id) if s.kind is StepKind.LENS]) == 1


async def test_a_lens_left_running_is_retried_with_one_more_attempt() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    # A worker that crashed mid-call: the step was begun and never finished.
    h.participant(_crash)
    with pytest.raises(_Crash):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)
    h.participant(text("Agora sim."))

    contribution = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    [step] = h.steps(run_id)
    assert contribution.text == "Agora sim."
    assert step.attempts == 2 and step.status is StepStatus.SUCCEEDED


async def test_a_lens_out_of_attempts_degrades_without_a_call() -> None:
    h = PhaseHarness(plan(INQUIRY), settings=PhaseServiceSettings(max_step_attempts=1))
    run_id = await h.start_run()
    h.participant(_crash)
    with pytest.raises(_Crash):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    contribution = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert contribution.ok is False
    assert contribution.text == f"_(contribuição indisponível: {ATTEMPTS_EXHAUSTED})_"
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 1
    [step] = h.steps(run_id)
    assert step.status is StepStatus.SUCCEEDED and h.artifact(step).content["ok"] is False


async def test_lens_fail_soft_keeps_the_phase_going() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.participant(LlmError("provider returned HTTP 500"), text("Leitura B."))

    failed = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)
    other = await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=CRITICO)

    assert failed == LensContribution(
        "Ana Analista",
        "analyst",
        "_(contribuição indisponível: provider returned HTTP 500)_",
        ok=False,
    )
    assert h.status(run_id) is RunStatus.RUNNING
    h.orchestrator(text("Consolidado."))
    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=INQUIRY, contributions=[failed, other]
    )
    assert (content.contributors_ok, content.contributors_total) == (1, 2)
    assert content.phase_ok is True


async def test_terminal_provider_error_fails_the_run() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.participant(LlmTerminalError("invalid key"))

    with pytest.raises(RunStopped) as stopped:
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert stopped.value.status is RunStatus.FAILED
    run = h.run(run_id)
    assert run.status is RunStatus.FAILED
    assert run.error is not None and run.error.reason == LLM_PROVIDER_UNAVAILABLE
    [step] = h.steps(run_id)
    assert step.status is StepStatus.FAILED
    assert h.event_types(run_id)[-2:] == ["step.failed", "run.failed"]


async def test_terminal_error_in_a_consolidation_fails_the_run() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    h.orchestrator(LlmTerminalError("quota"))

    with pytest.raises(RunStopped):
        await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=FRAME)

    assert h.status(run_id) is RunStatus.FAILED


async def test_tool_path_forces_the_first_round_and_dispatches() -> None:
    h = PhaseHarness(plan(phase("leituras", "parallel-inquiry", PESQUISADORA)))
    h.material.add_slice("mercado", "nordeste.md", "PIB cresce 3%.")
    run_id = await h.start_run()
    seat_phase = h.plan.phases[0]
    h.participant(
        tool_calls(("abrir_dossie", {"arquivo": "mercado/nordeste.md"})),
        text("Com base no dossiê [fonte: nordeste.md]."),
    )

    contribution = await h.service.run_lens(
        run_id, owner=OWNER, phase=seat_phase, seat=PESQUISADORA
    )

    first, second = h.requests(LlmCallRole.PARTICIPANT)
    assert [t.name for t in first.tools] == ["abrir_dossie", "abrir_metodo"]
    assert first.tool_choice == "required" and second.tool_choice == "auto"
    assert "abrir_dossie" in _user(first)  # the tool catalog in the user prompt
    assistant, tool = second.messages[2], second.messages[3]
    assert assistant.role is MessageRole.ASSISTANT and assistant.tool_calls
    assert tool.role is MessageRole.TOOL and tool.tool_call_id == "call_0"
    assert "PIB cresce 3%." in tool.content
    assert contribution.text == "Com base no dossiê [fonte: nordeste.md]."
    [step] = h.steps(run_id)
    assert step.usage.llm_calls == 2 and h.run(run_id).usage.llm_calls == 2
    # IN-02: the LENS step records the citable refs of what the lens opened, both forms.
    assert step.citations == ("mercado/nordeste.md", "nordeste.md")


async def test_every_tool_run_of_a_lens_is_call_logged() -> None:
    """CLT-01: the tool the LLM asked for, its arguments and the text that went back."""
    recorder = RecordingCallRecorder()
    h = PhaseHarness(
        plan(phase("leituras", "parallel-inquiry", PESQUISADORA)), call_recorder=recorder
    )
    h.material.add_slice("mercado", "nordeste.md", "PIB cresce 3%.")
    run_id = await h.start_run()
    h.participant(
        tool_calls(("abrir_dossie", {"arquivo": "mercado/nordeste.md"})),
        text("Com base no dossiê [fonte: nordeste.md]."),
    )

    await h.service.run_lens(run_id, owner=OWNER, phase=h.plan.phases[0], seat=PESQUISADORA)

    (entry,) = recorder.by_role("tool")
    assert entry.operation == "squad_tool" and entry.status == "ok"
    assert entry.purpose == "Executar a ferramenta pedida pela LLM — abrir_dossie"
    assert entry.input == [
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {
                    "id": "call_0",
                    "name": "abrir_dossie",
                    "arguments": {"arquivo": "mercado/nordeste.md"},
                }
            ],
        }
    ]
    assert entry.prompt == '### assistant\n→ abrir_dossie({"arquivo": "mercado/nordeste.md"})'
    assert entry.request_meta == {"tool": "abrir_dossie"}
    assert entry.output is not None and "PIB cresce 3%." in str(entry.output["text"])
    assert entry.created_at == h.clock.now()
    assert entry.model is None and entry.latency_ms is not None


async def test_tool_loop_closes_without_tools_after_the_last_round() -> None:
    h = PhaseHarness(
        plan(phase("leituras", "parallel-inquiry", PESQUISADORA)),
        settings=PhaseServiceSettings(tool_rounds=2, force_first_tool=False),
    )
    run_id = await h.start_run()
    h.participant(
        tool_calls(("abrir_metodo", {"metodo": "swot"})),
        tool_calls(("abrir_metodo", {"metodo": "swot"})),
        text("Resposta final."),
    )

    contribution = await h.service.run_lens(
        run_id, owner=OWNER, phase=h.plan.phases[0], seat=PESQUISADORA
    )

    requests = h.requests(LlmCallRole.PARTICIPANT)
    assert [len(r.tools) for r in requests] == [2, 2, 0]
    assert [r.tool_choice for r in requests] == ["auto", "auto", "auto"]
    assert contribution.text == "Resposta final."
    [step] = h.steps(run_id)
    assert step.citations == ()  # only a method was opened: methods are not sources


async def test_tool_loop_error_degrades_and_keeps_the_usage_spent() -> None:
    h = PhaseHarness(plan(phase("leituras", "parallel-inquiry", PESQUISADORA)))
    run_id = await h.start_run()
    h.participant(tool_calls(("abrir_metodo", {"metodo": "swot"})), LlmError("timeout"))

    contribution = await h.service.run_lens(
        run_id, owner=OWNER, phase=h.plan.phases[0], seat=PESQUISADORA
    )

    assert contribution.ok is False
    assert contribution.text == "_(contribuição indisponível: timeout)_"
    assert h.run(run_id).usage.llm_calls == 1


async def test_spawn_tools_off_preinjects_the_material() -> None:
    h = PhaseHarness(
        plan(phase("leituras", "parallel-inquiry", PESQUISADORA)),
        settings=PhaseServiceSettings(spawn_tools=False),
    )
    h.material.add_slice("mercado", "nordeste.md", "PIB cresce 3%.")
    h.material.add_method("swot", "Passo a passo do SWOT.")
    run_id = await h.start_run()
    h.participant(text("Leitura."))

    await h.service.run_lens(run_id, owner=OWNER, phase=h.plan.phases[0], seat=PESQUISADORA)

    [request] = h.requests(LlmCallRole.PARTICIPANT)
    assert request.tools == ()
    assert "PIB cresce 3%." in _user(request)
    assert "Passo a passo do SWOT." in _user(request)
    # IN-02: pre-injected slices are citable too (methods are not sources).
    [step] = h.steps(run_id)
    assert step.citations == ("mercado/nordeste.md", "nordeste.md")


async def test_run_lens_rejects_a_seat_outside_the_phase() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    with pytest.raises(ValidationError):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=PESQUISADORA)


# ── cancellation and limits ──────────────────────────────────────────────────


async def test_cancel_before_a_lens_stops_without_calling() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.participant(text("Leitura A."))
    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)
    h.cancel(run_id)

    with pytest.raises(RunStopped) as stopped:
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=CRITICO)

    assert stopped.value.status is RunStatus.CANCELLED
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 1


async def test_cancel_during_a_call_discards_the_result() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    def cancel_then_answer(request: LlmRequest) -> LlmResult:
        h.cancel(run_id)
        return text("Leitura em voo.")

    h.participant(cancel_then_answer)

    with pytest.raises(RunStopped):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    [step] = h.steps(run_id)
    assert step.status is StepStatus.FAILED and step.artifact_id is None
    assert h.uow_factory.state.artifacts == {}
    assert h.run(run_id).usage == Usage.zero()


async def test_pause_before_a_lens_stops_without_calling() -> None:
    """PAU-03: the pause is checked at the same safe point as the cancel."""
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.pause(run_id)

    with pytest.raises(RunStopped) as stopped:
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert stopped.value.status is RunStatus.PAUSED
    assert h.requests(LlmCallRole.PARTICIPANT) == []


async def test_pause_during_a_call_discards_the_result_and_leaves_the_step_to_redo() -> None:
    """PAU-04 (AD-4): unlike the cancel, the cut step is NOT closed — the run is not terminal,
    so the next execution redoes it."""
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    def pause_then_answer(request: LlmRequest) -> LlmResult:
        h.pause(run_id)
        return text("Leitura em voo.")

    h.participant(pause_then_answer)

    with pytest.raises(RunStopped) as stopped:
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert stopped.value.status is RunStatus.PAUSED
    [step] = h.steps(run_id)
    assert step.status is StepStatus.RUNNING and step.artifact_id is None
    assert h.uow_factory.state.artifacts == {}
    assert h.run(run_id).usage == Usage.zero()


async def test_cancel_during_a_round_robin_turn() -> None:
    h = PhaseHarness(plan(DEBATE))
    run_id = await h.start_run()

    def cancel_then_answer(request: LlmRequest) -> LlmResult:
        h.cancel(run_id)
        return text("Fala em voo.")

    h.participant(cancel_then_answer)

    with pytest.raises(RunStopped):
        await h.service.round_robin_turn(
            run_id, owner=OWNER, phase=DEBATE, round_index=0, seat=ANALISTA, transcript=()
        )

    assert h.status(run_id) is RunStatus.CANCELLED
    assert all(s.artifact_id is None for s in h.steps(run_id))


async def test_cancel_before_consolidation_stops() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.cancel(run_id)

    with pytest.raises(RunStopped):
        await h.service.consolidate(run_id, owner=OWNER, phase=INQUIRY, contributions=())


async def test_token_limit_fails_the_run_before_the_next_call() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run(limits=limits(max_total_tokens=100))
    h.participant(text("Leitura A.", usage=fake_usage(100, 50)))
    await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    with pytest.raises(RunStopped):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=CRITICO)

    run = h.run(run_id)
    assert run.status is RunStatus.FAILED
    assert run.error is not None
    assert run.error.reason == FailureReason.MAX_TOTAL_TOKENS_EXCEEDED
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 1


async def test_limits_count_the_usage_of_earlier_tool_rounds() -> None:
    h = PhaseHarness(plan(phase("leituras", "parallel-inquiry", PESQUISADORA)))
    run_id = await h.start_run(limits=limits(max_total_tokens=120))
    h.participant(tool_calls(("abrir_metodo", {"metodo": "swot"}), usage=fake_usage(100, 50)))

    with pytest.raises(RunStopped):
        await h.service.run_lens(run_id, owner=OWNER, phase=h.plan.phases[0], seat=PESQUISADORA)

    assert h.status(run_id) is RunStatus.FAILED
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 1


async def test_max_steps_limit() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY))
    run_id = await h.start_run(limits=limits(max_steps=1))
    await _close_frame(h, run_id)

    with pytest.raises(RunStopped):
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    error = h.run(run_id).error
    assert error is not None and error.reason == FailureReason.MAX_STEPS_EXCEEDED


# ── consolidation modes ──────────────────────────────────────────────────────

CONTRIBS = (
    LensContribution("Ana Analista", "analyst", "Texto A."),
    LensContribution("Caio Crítico", "critic", "Texto C.", ok=False),
)


async def test_consolidate_none_compiles_the_record_without_a_call() -> None:
    none_phase = phase("leituras", "parallel-inquiry", ANALISTA, consolidate=ConsolidateMode.NONE)
    h = PhaseHarness(plan(none_phase))
    run_id = await h.start_run()

    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=none_phase, contributions=CONTRIBS
    )

    assert content.text == compile_record(CONTRIBS)
    assert content.phase_ok is False  # one contribution is degraded
    assert h.llm.requests == []
    await h.service.close_phase(run_id, owner=OWNER, phase=none_phase, content=content)
    [step] = h.steps(run_id)
    assert step.kind is StepKind.PHASE and step.status is StepStatus.SUCCEEDED
    assert step.prompt_version is None and step.usage == Usage.zero()


async def test_consolidate_record_writes_header_plus_record() -> None:
    record = phase("leituras", "parallel-inquiry", ANALISTA, consolidate=ConsolidateMode.RECORD)
    h = PhaseHarness(plan(record))
    run_id = await h.start_run()
    h.orchestrator(text("## Resumo\nCabeçalho."))

    content = await h.service.consolidate(run_id, owner=OWNER, phase=record, contributions=CONTRIBS)

    assert content.text == (
        f"## Resumo\nCabeçalho.\n\n{RECORD_HEADING}\n\n{compile_record(CONTRIBS)}"
    )
    assert "Escreva SOMENTE o cabeçalho" in _user(h.requests(LlmCallRole.ORCHESTRATOR)[0])
    [step] = h.steps(run_id)
    assert step.prompt_version is not None and "consolidate_record@v1" in step.prompt_version


async def test_consolidation_fail_soft_keeps_the_record() -> None:
    record = phase("leituras", "parallel-inquiry", ANALISTA, consolidate=ConsolidateMode.RECORD)
    h = PhaseHarness(plan(record))
    run_id = await h.start_run()
    h.orchestrator(LlmError("boom"))

    content = await h.service.consolidate(run_id, owner=OWNER, phase=record, contributions=CONTRIBS)

    assert content.text.startswith("_(consolidação indisponível: boom)_\n\n" + RECORD_HEADING)
    assert content.phase_ok is False
    assert h.status(run_id) is RunStatus.RUNNING


async def test_synthesize_fail_soft_text() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.orchestrator(LlmError("boom"))

    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=INQUIRY, contributions=CONTRIBS[:1]
    )

    assert content.text == "_(consolidação indisponível: boom)_" and not content.phase_ok


async def test_a_consolidation_left_running_is_retried_on_the_same_phase_step() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()
    h.orchestrator(_crash, text("Consolidado."))
    with pytest.raises(_Crash):
        await h.service.consolidate(run_id, owner=OWNER, phase=INQUIRY, contributions=CONTRIBS)

    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=INQUIRY, contributions=CONTRIBS
    )
    await h.service.close_phase(run_id, owner=OWNER, phase=INQUIRY, content=content)

    [step] = h.steps(run_id)
    assert step.attempts == 2 and step.status is StepStatus.SUCCEEDED


async def test_consolidation_out_of_attempts_degrades() -> None:
    h = PhaseHarness(plan(INQUIRY), settings=PhaseServiceSettings(max_step_attempts=1))
    run_id = await h.start_run()
    h.orchestrator(_crash)
    with pytest.raises(_Crash):
        await h.service.consolidate(run_id, owner=OWNER, phase=INQUIRY, contributions=CONTRIBS)

    content = await h.service.consolidate(
        run_id, owner=OWNER, phase=INQUIRY, contributions=CONTRIBS
    )

    assert content.text == f"_(consolidação indisponível: {ATTEMPTS_EXHAUSTED})_"
    assert not content.phase_ok


# ── round-robin ──────────────────────────────────────────────────────────────


async def test_round_robin_turns_and_debate_consolidation() -> None:
    h = PhaseHarness(plan(DEBATE))
    run_id = await h.start_run()
    h.participant(text("Abro."), text("Discordo."), text("Replico."), text("Mantenho."))
    turns: list[DebateTurn] = []

    for round_index in range(2):
        for seat in (ANALISTA, CRITICO):
            turns.append(
                await h.service.round_robin_turn(
                    run_id,
                    owner=OWNER,
                    phase=DEBATE,
                    round_index=round_index,
                    seat=seat,
                    transcript=tuple(turns),
                )
            )

    assert turns[1] == DebateTurn("abertura", "Caio Crítico", "critic", "Discordo.")
    assert turns[2].round == "réplica"
    second_request = h.requests(LlmCallRole.PARTICIPANT)[1]
    assert "### [abertura] Ana Analista (analyst)\nAbro." in _user(second_request)
    turn_steps = [s for s in h.steps(run_id) if s.kind is StepKind.TURN]
    assert [s.sequence for s in turn_steps] == [turn_sequence(0, i) for i in range(4)]

    state = await h.service.resume_state(run_id, owner=OWNER)
    assert state.turns_done[(1, seat_key(CRITICO))] == turns[3]
    cached = await h.service.round_robin_turn(
        run_id, owner=OWNER, phase=DEBATE, round_index=0, seat=ANALISTA, transcript=()
    )
    assert cached == turns[0]
    assert len(h.requests(LlmCallRole.PARTICIPANT)) == 4

    h.orchestrator(text("Registro do debate."))
    content = await h.service.consolidate_debate(run_id, owner=OWNER, phase=DEBATE, turns=turns)

    assert content == PhaseArtifactContent(
        text="Registro do debate.",
        primitive="round-robin",
        contributors=("Ana Analista", "Caio Crítico"),
    )
    assert "Fase: Fase debate." in _user(h.requests(LlmCallRole.ORCHESTRATOR)[0])


async def test_round_robin_turn_fail_soft_and_bad_round() -> None:
    h = PhaseHarness(plan(DEBATE))
    run_id = await h.start_run()
    h.participant(LlmError("boom"))

    turn = await h.service.round_robin_turn(
        run_id, owner=OWNER, phase=DEBATE, round_index=0, seat=ANALISTA, transcript=()
    )

    assert turn.text == "_(contribuição indisponível: boom)_"
    [step] = h.steps(run_id)
    assert h.artifact(step).content["ok"] is False
    with pytest.raises(ValidationError):
        await h.service.round_robin_turn(
            run_id, owner=OWNER, phase=DEBATE, round_index=5, seat=ANALISTA, transcript=()
        )


async def test_round_robin_turn_out_of_attempts() -> None:
    h = PhaseHarness(plan(DEBATE), settings=PhaseServiceSettings(max_step_attempts=1))
    run_id = await h.start_run()
    h.participant(_crash)
    with pytest.raises(_Crash):
        await h.service.round_robin_turn(
            run_id, owner=OWNER, phase=DEBATE, round_index=0, seat=ANALISTA, transcript=()
        )

    turn = await h.service.round_robin_turn(
        run_id, owner=OWNER, phase=DEBATE, round_index=0, seat=ANALISTA, transcript=()
    )

    assert turn.text == f"_(contribuição indisponível: {ATTEMPTS_EXHAUSTED})_"


# ── skip and finish ──────────────────────────────────────────────────────────


async def test_skip_phase_advances_without_an_artifact() -> None:
    empty_debate = phase("debate", "round-robin")
    h = PhaseHarness(plan(empty_debate, SYNTHESIS))
    run_id = await h.start_run()

    await h.service.skip_phase(run_id, owner=OWNER, phase=empty_debate)
    await h.service.skip_phase(run_id, owner=OWNER, phase=empty_debate)  # replay: no-op

    assert h.run(run_id).current_step_index == 1
    assert h.steps(run_id) == []


async def test_skipping_the_last_phase_leaves_the_run_running() -> None:
    empty_debate = phase("debate", "round-robin")
    h = PhaseHarness(plan(FRAME, empty_debate))
    run_id = await h.start_run()
    await _close_frame(h, run_id, "Briefing.")

    await h.service.skip_phase(run_id, owner=OWNER, phase=empty_debate)

    assert h.status(run_id) is RunStatus.RUNNING
    assert h.run(run_id).current_step_index == 2


async def test_finish_completes_a_running_run_and_stops_a_cancelled_one() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()

    await h.service.finish(run_id, owner=OWNER)

    assert h.status(run_id) is RunStatus.COMPLETED
    assert h.event_types(run_id) == ["run.completed"]

    other = PhaseHarness(plan(FRAME))
    cancelled = await other.start_run()
    other.cancel(cancelled)
    with pytest.raises(RunStopped):
        await other.service.finish(cancelled, owner=OWNER)


# ── persistence details ──────────────────────────────────────────────────────


async def test_transactions_are_retried_on_a_concurrent_change() -> None:
    h = PhaseHarness(plan(FRAME))
    steps = PhaseSteps(
        uow_factory=h.uow_factory,
        events=h.events,
        clock=h.clock,
        ids=h.service._steps._ids,
        settings=StepsSettings(max_step_attempts=1, event_stream_ttl=timedelta(hours=1)),
    )
    calls = 0

    async def body(uow: OrchestrationUnitOfWork) -> int:
        nonlocal calls
        calls += 1
        if calls < 3:
            raise ConcurrentModificationError("changed")
        return calls

    assert await steps._transact(body) == 3


def test_steps_settings_need_one_attempt() -> None:
    h = PhaseHarness(plan(FRAME))
    with pytest.raises(ValueError, match="max_step_attempts"):
        PhaseSteps(
            uow_factory=h.uow_factory,
            events=h.events,
            clock=h.clock,
            ids=h.service._steps._ids,
            settings=StepsSettings(max_step_attempts=0, event_stream_ttl=timedelta(hours=1)),
        )


async def test_fake_store_enforces_unique_run_sequence() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    def lens(n: int, key: str) -> RunStep:
        return RunStep.begin_phase_scoped(
            step_id=h.service._steps._ids.new_id(),
            run_id=run_id,
            sequence=n,
            kind=StepKind.LENS,
            phase_key="leituras",
            now=h.clock.now(),
            key_parts=(key,),
            participant_key=key,
        )

    # Two units of work open on the same snapshot and insert the same sequence.
    first, second = h.uow_factory(), h.uow_factory()
    async with first as uow_a, second as uow_b:
        await uow_a.steps.add(lens(1, "a"))
        await uow_b.steps.add(lens(1, "b"))
        await uow_a.commit()
        with pytest.raises(ConflictError):
            await uow_b.commit()
    async with h.uow_factory() as uow:
        with pytest.raises(ConflictError):
            await uow.steps.add(lens(1, "c"))


class _Crash(Exception):  # noqa: N818
    """A worker dying mid-call (not an ``LlmError``: nothing degrades)."""


def _crash(request: LlmRequest) -> LlmResult:
    raise _Crash


# ── DELIVERABLE step (DLV-07) ───────────────────────────────────────────────


async def test_deliverable_step_begins_succeeds_and_is_cached_on_resume() -> None:
    h = PhaseHarness(plan(FRAME, SYNTHESIS))
    run_id = await h.start_run()
    steps = h.service._steps
    slot = deliverable_slot(len(h.plan.phases))

    begun = await steps.begin(run_id, owner=OWNER, slot=slot)
    assert begun.cached is None and begun.step.kind is StepKind.DELIVERABLE
    assert begun.step.idempotency_key == f"{run_id}:__deliverable__:deliverable"
    content: JsonObject = {"html": "<p/>", "data": {}, "degraded": False}
    assert await steps.succeed(
        run_id,
        owner=OWNER,
        slot=slot,
        content=content,
        summary="Entregável",
        usage=Usage.zero(),
        prompt_version=None,
    )

    [step] = h.steps(run_id)
    assert (step.kind, step.status, step.sequence) == (
        StepKind.DELIVERABLE,
        StepStatus.SUCCEEDED,
        20_000,
    )
    assert h.artifact(step).content == content
    again = await steps.begin(run_id, owner=OWNER, slot=slot)
    assert again.cached == content
