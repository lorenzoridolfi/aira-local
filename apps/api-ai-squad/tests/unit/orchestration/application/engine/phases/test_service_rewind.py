"""C3 — the engine side of the new context (CTX-09, CTX-10, CTX-16; AD-18, AD-19, AD-22, AD-23):
``PhaseSteps.apply_rewind`` at the start of ``resume_state``, the accepted contexts read fresh
by every node, ``REWINDING`` stopping the worker like the pause, and the open cards expiring
with the run."""

import asyncio
from collections.abc import Callable
from datetime import timedelta
from uuid import uuid4

import pytest

from app.modules.orchestration.application.engine.phases.convene_prompts import (
    build_convene_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    DebateTurn,
    RenderedPrompt,
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.steps import (
    PhaseSteps,
    StepsSettings,
    deliverable_slot,
)
from app.modules.orchestration.application.engine.run_engine import ExecutionEnd
from app.modules.orchestration.application.ports.inbound.phase_execution import RunStopped
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.convocation import Candidate
from app.modules.orchestration.domain.human import HumanRequestStatus
from app.modules.orchestration.domain.run import FailureReason, RunStatus, Usage
from app.modules.orchestration.domain.run_context import (
    CONTEXT_BLOCK_HEADING,
    RunContext,
    RunContextStatus,
    context_block,
)
from app.modules.orchestration.domain.session_plan import Seat
from app.modules.orchestration.domain.session_text import LensContribution
from app.modules.orchestration.domain.step import (
    DELIVERABLE_PHASE_KEY,
    RunStep,
    StepKind,
    StepStatus,
)
from app.modules.orchestration.domain.workflow import HumanReview
from app.modules.orchestration.infrastructure.engine.graph.executor import (
    GraphExecutorSettings,
    LangGraphRunExecutor,
)
from app.shared.domain.ids import EntityId
from tests.fakes.llm import text
from tests.fakes.orchestration_store import OrchestrationState
from tests.unit.orchestration.application.engine.deliverable.deliverable_harness import (
    user_of,
)
from tests.unit.orchestration.application.engine.deliverable.test_deliverable_service import (
    SYNTH,
    script_sections,
)
from tests.unit.orchestration.application.engine.deliverable.test_deliverable_service import (
    harness as deliverable_harness,
)
from tests.unit.orchestration.infrastructure.engine.graph.test_executor import World

from .phase_harness import ANALISTA, CRITICO, OWNER, PhaseHarness, phase, plan

FRAME = phase("enquadramento", "frame-challenge")
IDEAS = phase("ideias", "synthesis")
GATED_IDEAS = phase("ideias", "synthesis", human_review=HumanReview.MANUAL)
SYNTHESIS = phase("sintese", "synthesis")
INQUIRY = phase("leituras", "parallel-inquiry", ANALISTA, CRITICO)
DEBATE = phase("debate", "round-robin", ANALISTA, CRITICO, rounds=("abertura",))


class _NoFailer:
    async def fail_run(
        self, run_id: EntityId, *, owner: str, reason: FailureReason | str, message: str
    ) -> None:
        raise AssertionError(f"unexpected failure: {reason} {message}")


def _executor(h: PhaseHarness) -> LangGraphRunExecutor:
    return LangGraphRunExecutor(
        api=h.service,
        lease=h.lease,
        uow_factory=h.uow_factory,
        failer=_NoFailer(),
        settings=GraphExecutorSettings(lease_ttl=timedelta(seconds=60), lens_concurrency=4),
    )


def _context(
    state: OrchestrationState,
    run_id: EntityId,
    body: str,
    *,
    since: int | None,
    h: PhaseHarness,
    redo: bool = False,
) -> RunContext:
    """A context row written behind the engine's back: ``since=None`` leaves it PROPOSED."""
    h.clock.advance(1)
    context = RunContext.propose(
        context_id=uuid4(),
        run_id=run_id,
        text=body,
        summary=body,
        suggested_phase_key=None,
        reason=None,
        phase_index_at_proposal=0,
        now=h.clock.now(),
    )
    if since is not None:
        accept = context.accept_redo if redo else context.accept_ahead
        accept(since, by="user-1", now=h.clock.now())
    state.contexts[context.id] = context
    return context


def _request_rewind(h: PhaseHarness, run_id: EntityId, from_phase: int, body: str) -> None:
    """The user's "refazer desde K" committed behind the worker's back (AD-18)."""
    run = h.uow_factory.state.runs[run_id]
    run.request_rewind(from_phase, now=h.clock.now())
    run.version += 1
    _context(h.uow_factory.state, run_id, body, since=from_phase, h=h, redo=True)


def _user(request: LlmRequest) -> str:
    return request.messages[1].content


def _phase_steps(h: PhaseHarness, run_id: EntityId) -> list[RunStep]:
    return [s for s in h.steps(run_id) if s.kind is StepKind.PHASE]


# ── rewind (CTX-09, CTX-10, AD-19) ───────────────────────────────────────────


async def test_rewind_keeps_the_earlier_phases_and_redoes_from_k() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS, SYNTHESIS))
    run_id = await h.start_run()

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 1, "Mudou o público: agora é varejo.")
        return text("Readout descartado.")

    h.orchestrator(
        text("Briefing."),
        text("Ideias v1."),
        rewind_then_answer,
        text("Ideias v2."),
        text("Readout v2."),
    )

    first = await _executor(h).execute(run_id, owner=OWNER)

    # Stopped like a pause: the cut step stays RUNNING, no lost lease, back in the queue.
    assert (first.end, first.status) == (ExecutionEnd.STOPPED, RunStatus.REWINDING)
    synthesis_step = _phase_steps(h, run_id)[-1]
    assert synthesis_step.workflow_step_key == SYNTHESIS.key
    assert synthesis_step.status is StepStatus.RUNNING
    assert h.status(run_id) is RunStatus.QUEUED and h.run(run_id).lease_owner is None
    frame_before = _phase_steps(h, run_id)[0]
    ideas_before = _phase_steps(h, run_id)[1]

    second = await _executor(h).execute(run_id, owner=OWNER)

    assert (second.end, second.status) == (ExecutionEnd.STOPPED, RunStatus.COMPLETED)
    phases = _phase_steps(h, run_id)
    assert [s.workflow_step_key for s in phases] == [FRAME.key, IDEAS.key, SYNTHESIS.key]
    assert all(s.status is StepStatus.SUCCEEDED for s in h.steps(run_id))
    # Phase 0 read back as it was (same step, no new call); phase 1 on redone.
    assert phases[0].id == frame_before.id and phases[0].finished_at == frame_before.finished_at
    assert phases[1].id != ideas_before.id
    assert h.artifact(phases[1]).content["text"] == "Ideias v2."
    requests = h.requests(LlmCallRole.ORCHESTRATOR)
    assert len(requests) == 5
    assert "Briefing." in _user(requests[3])  # the kept phase is the prior of the redo
    assert all(CONTEXT_BLOCK_HEADING not in _user(r) for r in requests[:3])
    assert all("Mudou o público: agora é varejo." in _user(r) for r in requests[3:])
    run = h.run(run_id)
    assert run.rewind_from_phase is None and run.current_step_index == 3


async def test_rewind_removes_the_deliverable_step_too() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()
    h.orchestrator(text("Briefing."), text("Ideias."))
    for spec in (FRAME, IDEAS):
        content = await h.service.run_orchestrator_phase(run_id, owner=OWNER, phase=spec)
        await h.service.close_phase(run_id, owner=OWNER, phase=spec, content=content)
    steps = PhaseSteps(
        uow_factory=h.uow_factory,
        events=h.events,
        clock=h.clock,
        ids=h.service._steps._ids,
        settings=StepsSettings(max_step_attempts=3, event_stream_ttl=timedelta(hours=1)),
    )
    await steps.succeed(
        run_id,
        owner=OWNER,
        slot=deliverable_slot(2),
        content={"html": None},
        summary="entregável",
        usage=Usage.zero(),
        prompt_version=None,
    )
    run = h.uow_factory.state.runs[run_id]
    run.request_rewind(1, now=h.clock.now())
    run.version += 1
    run.status = RunStatus.RUNNING  # the next claim already took it (QUEUED → RUNNING)

    assert await steps.apply_rewind(run_id, owner=OWNER, phase_keys=[FRAME.key, IDEAS.key]) == 1

    assert [s.workflow_step_key for s in h.steps(run_id)] == [FRAME.key]
    assert all(s.workflow_step_key != DELIVERABLE_PHASE_KEY for s in h.steps(run_id))
    assert h.run(run_id).current_step_index == 1 and h.run(run_id).rewind_from_phase is None
    # Nothing pending: a no-op, nothing deleted.
    assert await steps.apply_rewind(run_id, owner=OWNER, phase_keys=[FRAME.key, IDEAS.key]) is None
    assert [s.workflow_step_key for s in h.steps(run_id)] == [FRAME.key]


async def test_the_gate_of_a_redone_phase_opens_again() -> None:
    h = PhaseHarness(plan(FRAME, GATED_IDEAS, SYNTHESIS))
    run_id = await h.start_run()

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 1, "Inclua o canal digital.")
        return text("Readout descartado.")

    h.orchestrator(text("Briefing."), text("Ideias v1."), rewind_then_answer, text("Ideias v2."))
    executor = _executor(h)

    first = await executor.execute(run_id, owner=OWNER)
    assert first.status is RunStatus.WAITING_HUMAN
    await h.approve_gate(run_id, "Foque em PMEs.")
    [answered] = h.uow_factory.state.human_requests.values()

    second = await executor.execute(run_id, owner=OWNER)
    assert (second.end, second.status) == (ExecutionEnd.STOPPED, RunStatus.REWINDING)

    third = await executor.execute(run_id, owner=OWNER)

    assert (third.end, third.status) == (ExecutionEnd.STOPPED, RunStatus.WAITING_HUMAN)
    [request] = h.uow_factory.state.human_requests.values()
    assert request.id != answered.id and request.status is HumanRequestStatus.OPEN
    ideas = _phase_steps(h, run_id)[1]
    assert request.step_id == ideas.id
    assert h.artifact(ideas).content["text"] == "Ideias v2."
    assert h.run(run_id).current_step_index == 2


# ── REWINDING stops the worker like the pause (AD-18, AD-4) ──────────────────


async def test_rewinding_during_a_lens_call_discards_it_and_leaves_the_step_to_redo() -> None:
    h = PhaseHarness(plan(INQUIRY))
    run_id = await h.start_run()

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 0, "Contexto novo.")
        return text("Leitura em voo.")

    h.participant(rewind_then_answer)

    with pytest.raises(RunStopped) as stopped:
        await h.service.run_lens(run_id, owner=OWNER, phase=INQUIRY, seat=ANALISTA)

    assert stopped.value.status is RunStatus.REWINDING
    [step] = h.steps(run_id)
    assert step.status is StepStatus.RUNNING and step.artifact_id is None
    assert h.uow_factory.state.artifacts == {}
    assert h.run(run_id).usage == Usage.zero()


async def test_a_renewal_refused_by_a_rewind_is_not_a_lost_lease() -> None:
    """AD-18: ``REWINDING`` keeps the lease but stops its renewal, as the pause; the lease
    keeper must not take that for a takeover (no ``LEASE_LOST``)."""
    world = World(plan(INQUIRY), renew_interval=timedelta(milliseconds=5))
    released = asyncio.Event()

    async def rewind_then_wait(seat: Seat) -> None:
        if world.run.status is RunStatus.RUNNING:
            world.run.request_rewind(0, now=world.clock.now())
        await asyncio.sleep(0.05)  # several refused renewals
        released.set()
        # What the phase service raises at its next safe point (PhaseSteps.guard).
        raise RunStopped(RunStatus.REWINDING, "run_not_running")

    world.api.lens_hook = rewind_then_wait

    result = await asyncio.wait_for(world.execute(), timeout=2)

    assert released.is_set()
    assert (result.end, result.status) == (ExecutionEnd.STOPPED, RunStatus.REWINDING)
    # Released by the worker: back in the queue for the next claim to apply the rewind.
    assert world.run.status is RunStatus.QUEUED and world.run.lease_owner is None
    assert world.run.rewind_from_phase == 0


# ── contexts in the prompts (CTX-16, AD-22) ──────────────────────────────────


async def test_a_context_accepted_mid_run_reaches_the_next_phase_of_the_same_worker() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS, SYNTHESIS))
    run_id = await h.start_run()
    state = h.uow_factory.state

    def accept_then_answer(request: LlmRequest) -> LlmResult:
        _context(state, run_id, "Mercado mudou.", since=1, h=h)
        _context(state, run_id, "Só na síntese.", since=2, h=h)
        return text("Briefing.")

    h.orchestrator(accept_then_answer, text("Ideias."), text("Readout."))

    result = await _executor(h).execute(run_id, owner=OWNER)

    assert result.status is RunStatus.COMPLETED
    frame, ideas, synthesis = (_user(r) for r in h.requests(LlmCallRole.ORCHESTRATOR))
    assert CONTEXT_BLOCK_HEADING not in frame
    assert "Mercado mudou." in ideas and "Só na síntese." not in ideas
    assert ideas.endswith(context_block(["Mercado mudou."], 8000))
    assert synthesis.endswith(context_block(["Mercado mudou.", "Só na síntese."], 8000))


async def test_every_node_reads_the_context_after_its_prior() -> None:
    h = PhaseHarness(plan(FRAME, INQUIRY, DEBATE, SYNTHESIS))
    run_id = await h.start_run()
    _context(h.uow_factory.state, run_id, "Considere o Pix.", since=0, h=h)
    block = context_block(["Considere o Pix."], h.settings.prior_direct_max_chars)
    h.orchestrator(*(text(f"orq {n}") for n in range(4)))
    h.participant(*(text(f"lente {n}") for n in range(4)))

    result = await _executor(h).execute(run_id, owner=OWNER)

    assert result.status is RunStatus.COMPLETED
    requests = h.requests(LlmCallRole.ORCHESTRATOR) + h.requests(LlmCallRole.PARTICIPANT)
    assert len(requests) == 8
    assert all(block in _user(r) for r in requests)
    frame = _user(h.requests(LlmCallRole.ORCHESTRATOR)[0])
    assert frame.endswith(f'"{h.run(run_id).input["challenge"]}".\n\n{block}\n')
    lens = _user(h.requests(LlmCallRole.PARTICIPANT)[0])
    # Lens: the block follows the prior, before the task.
    assert lens.index("orq 0") < lens.index(block) < lens.index("Sua tarefa nesta fase")


async def test_without_contexts_the_prompts_are_byte_for_byte_the_same() -> None:
    """CTX-16 regression: a run with no accepted context (none, or only an open/expired
    card) sends exactly the prompts of a run before this feature."""

    async def prompts(with_cards: bool) -> list[tuple[str, ...]]:
        h = PhaseHarness(plan(FRAME, INQUIRY, DEBATE, SYNTHESIS))
        run_id = await h.start_run()
        if with_cards:
            _context(h.uow_factory.state, run_id, "Card aberto.", since=None, h=h)
            expired = _context(h.uow_factory.state, run_id, "Card vencido.", since=None, h=h)
            expired.expire(now=h.clock.now())
        h.orchestrator(*(text(f"orq {n}") for n in range(4)))
        h.participant(*(text(f"lente {n}") for n in range(4)))
        assert (await _executor(h).execute(run_id, owner=OWNER)).status is RunStatus.COMPLETED
        return [tuple(m.content for m in r.messages) for r in h.llm.requests]

    assert await prompts(with_cards=True) == await prompts(with_cards=False)


def test_the_builders_are_unchanged_without_a_block_and_put_it_after_the_prior() -> None:
    builder = build_session_prompt_builder(SessionPromptConfig(spawn_word_cap=250))
    convene = build_convene_prompt_builder(builder)
    block = context_block(["Novo dado."], 100)
    contribution = LensContribution("Ana", "analyst", "Leitura.")
    turn = DebateTurn("abertura", "Ana", "analyst", "Fala.")
    candidate = Candidate(role_id="analyst", expert_key="analista", name="Ana")
    renders: dict[str, Callable[[str], RenderedPrompt]] = {
        "frame": lambda a: builder.frame_challenge(phase=FRAME, challenge="D", added_context=a),
        "synthesis": lambda a: builder.synthesis(phase=SYNTHESIS, prior="P", added_context=a),
        "without": lambda a: builder.phase_without_members(phase=IDEAS, prior="P", added_context=a),
        "lens": lambda a: builder.lens_user(
            challenge="D", phase=INQUIRY, seat=ANALISTA, prior="P", added_context=a
        ),
        "consolidate": lambda a: builder.consolidate(
            phase=INQUIRY,
            contributions=[contribution],
            challenge="D",
            briefing="B",
            added_context=a,
        ),
        "turn": lambda a: builder.round_robin_turn(
            challenge="D",
            phase=DEBATE,
            seat=ANALISTA,
            round_name="abertura",
            prior="P",
            previous_turns=[],
            added_context=a,
        ),
        "debate": lambda a: builder.round_robin_consolidate(
            phase=DEBATE, turns=[turn], added_context=a
        ),
        "convene": lambda a: convene.user(
            challenge="D", phase=INQUIRY, candidates=[candidate], prior="P", added_context=a
        ),
    }
    defaults = {
        "frame": builder.frame_challenge(phase=FRAME, challenge="D"),
        "synthesis": builder.synthesis(phase=SYNTHESIS, prior="P"),
        "without": builder.phase_without_members(phase=IDEAS, prior="P"),
        "lens": builder.lens_user(challenge="D", phase=INQUIRY, seat=ANALISTA, prior="P"),
        "consolidate": builder.consolidate(
            phase=INQUIRY, contributions=[contribution], challenge="D", briefing="B"
        ),
        "turn": builder.round_robin_turn(
            challenge="D",
            phase=DEBATE,
            seat=ANALISTA,
            round_name="abertura",
            prior="P",
            previous_turns=[],
        ),
        "debate": builder.round_robin_consolidate(phase=DEBATE, turns=[turn]),
        "convene": convene.user(challenge="D", phase=INQUIRY, candidates=[candidate], prior="P"),
    }
    for name, render in renders.items():
        assert render("") == defaults[name], name
        with_block = render(block)
        assert with_block.versions == defaults[name].versions, name
        assert block in with_block.text, name
    # After the prior (or the challenge, the briefing, the transcript), before what follows.
    assert renders["synthesis"](block).text.endswith(f"P\n\n{block}")
    consolidate = renders["consolidate"](block).text
    assert consolidate.index("B") < consolidate.index(block) < consolidate.index("Fase: ")
    convene_text = renders["convene"](block).text
    assert convene_text.index("P\n\n" + block) < convene_text.index("Responda no formato")


async def test_the_deliverable_reads_every_accepted_context() -> None:
    h = deliverable_harness()
    script_sections(h)
    run_id = await h.start_run()
    for body, since in (("Vale para tudo.", 0), ("Só para o entregável.", len(h.phases))):
        h.clock.advance(1)
        context = RunContext.propose(
            context_id=uuid4(),
            run_id=run_id,
            text=body,
            summary=body,
            suggested_phase_key=None,
            reason=None,
            phase_index_at_proposal=0,
            now=h.clock.now(),
        )
        context.accept_ahead(since, by="user-1", now=h.clock.now())
        h.uow_factory.state.contexts[context.id] = context
    block = context_block(["Vale para tudo.", "Só para o entregável."], 8000)

    await h.build(run_id)

    requests = h.llm.requests_for(SYNTH)
    assert requests and all(block in user_of(r) for r in requests)


async def test_without_contexts_the_deliverable_prompts_have_no_block() -> None:
    h = deliverable_harness()
    script_sections(h)
    run_id = await h.start_run()

    await h.build(run_id)

    assert all(CONTEXT_BLOCK_HEADING not in user_of(r) for r in h.llm.requests_for(SYNTH))


# ── open cards expire with the run (AD-23) ───────────────────────────────────


async def test_completing_the_run_expires_the_open_cards_in_the_same_commit() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    card = _context(h.uow_factory.state, run_id, "Card aberto.", since=None, h=h)
    kept = _context(h.uow_factory.state, run_id, "Aceito.", since=0, h=h)
    h.orchestrator(text("Briefing."))

    assert (await _executor(h).execute(run_id, owner=OWNER)).status is RunStatus.COMPLETED

    contexts = h.uow_factory.state.contexts
    assert contexts[card.id].status is RunContextStatus.EXPIRED
    assert contexts[kept.id].status is RunContextStatus.ACCEPTED


async def test_failing_the_run_expires_the_open_cards() -> None:
    h = PhaseHarness(plan(FRAME))
    run_id = await h.start_run()
    card = _context(h.uow_factory.state, run_id, "Card aberto.", since=None, h=h)

    await h.service._steps.fail_run(
        run_id, owner=OWNER, reason=FailureReason.UNRECOVERABLE_ERROR, message="x"
    )

    assert h.status(run_id) is RunStatus.FAILED
    assert h.uow_factory.state.contexts[card.id].status is RunContextStatus.EXPIRED


async def test_a_run_that_only_stops_keeps_its_cards_open() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS))
    run_id = await h.start_run()
    card = _context(h.uow_factory.state, run_id, "Card aberto.", since=None, h=h)

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 0, "Refazer.")
        return text("Briefing.")

    h.orchestrator(rewind_then_answer)

    result = await _executor(h).execute(run_id, owner=OWNER)

    assert result.status is RunStatus.REWINDING
    assert h.uow_factory.state.contexts[card.id].status is RunContextStatus.PROPOSED


# ── versão da fase refeita (spec versao-da-fase-refeita, VER-01/VER-04) ───────


async def test_rewind_keeps_the_redone_phase_document_as_a_superseded_version() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS, SYNTHESIS))
    run_id = await h.start_run()

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 1, "Mudou o público: agora é varejo.")
        return text("Readout descartado.")

    h.orchestrator(
        text("Briefing."),
        text("Ideias v1."),
        rewind_then_answer,
        text("Ideias v2."),
        text("Readout v2."),
    )
    await _executor(h).execute(run_id, owner=OWNER)
    await _executor(h).execute(run_id, owner=OWNER)

    versions = h.uow_factory.state.phase_versions
    # Only the closed phase ≥ K is kept: the kept phase 0 and the cut synthesis (no document)
    # are not versioned.
    assert list(versions) == [(run_id, IDEAS.key, 1)]
    kept = versions[(run_id, IDEAS.key, 1)]
    assert kept.content["text"] == "Ideias v1."
    assert kept.superseded_at >= kept.created_at
    # VER-04: the live phase is the redone one.
    live = _phase_steps(h, run_id)[1]
    assert h.artifact(live).content["text"] == "Ideias v2."


async def test_a_second_rewind_of_the_same_phase_keeps_version_2() -> None:
    h = PhaseHarness(plan(FRAME, IDEAS, SYNTHESIS))
    run_id = await h.start_run()
    rewinds = iter(("Contexto A.", "Contexto B."))

    def rewind_then_answer(request: LlmRequest) -> LlmResult:
        _request_rewind(h, run_id, 1, next(rewinds))
        return text("Readout descartado.")

    h.orchestrator(
        text("Briefing."),
        text("Ideias v1."),
        rewind_then_answer,
        text("Ideias v2."),
        rewind_then_answer,
        text("Ideias v3."),
        text("Readout v3."),
    )
    for _ in range(3):
        await _executor(h).execute(run_id, owner=OWNER)

    versions = h.uow_factory.state.phase_versions
    assert sorted(versions) == [(run_id, IDEAS.key, 1), (run_id, IDEAS.key, 2)]
    assert versions[(run_id, IDEAS.key, 1)].content["text"] == "Ideias v1."
    assert versions[(run_id, IDEAS.key, 2)].content["text"] == "Ideias v2."
    assert h.artifact(_phase_steps(h, run_id)[1]).content["text"] == "Ideias v3."
