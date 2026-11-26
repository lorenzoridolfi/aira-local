"""The choice on the card of new context (spec ``api-ai-squad-v4-pausar-sessao``, Parte 2:
CTX-08..15, AD-16..AD-18, AD-20, AD-23), and what cancel/pause do with a ``REWINDING`` run."""

from collections.abc import Callable
from datetime import timedelta
from typing import Self

import pytest

from app.modules.orchestration.application.ports.inbound.session_actions import (
    ContextChoiceCommand,
)
from app.modules.orchestration.application.ports.outbound.messaging import RunEventType
from app.modules.orchestration.application.use_cases.cancel_run import CancelRunUseCase
from app.modules.orchestration.application.use_cases.choose_context import ChooseContextUseCase
from app.modules.orchestration.application.use_cases.pause_run import (
    PauseRunUseCase,
    UnpauseRunUseCase,
)
from app.modules.orchestration.domain.chat import ChatIntent, ChatRole
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.run_context import (
    ContextChoice,
    RunContext,
    RunContextStatus,
)
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ForbiddenError,
    InvalidTransitionError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.orchestration_store import InMemoryUnitOfWork, OrchestrationState

from .conftest import EVENT_STREAM_TTL, OTHER_TENANT, principal
from .test_session_chat import FRAME
from .test_session_stream_graph import OWNER, close_phase, start_graph_run

AHEAD = ContextChoice.AHEAD
REDO = ContextChoice.REDO


def choose_use_case(
    ports: FakePorts, uow_factory: UnitOfWorkFactory[InMemoryUnitOfWork] | None = None
) -> ChooseContextUseCase:
    return ChooseContextUseCase(
        uow_factory=uow_factory or ports.uow_factory,
        workflows=ports.workflows,
        events=ports.events,
        notifier=ports.notifier,
        clock=ports.clock,
    )


@pytest.fixture
def choose(ports: FakePorts) -> ChooseContextUseCase:
    return choose_use_case(ports)


async def on_second_phase(ports: FakePorts) -> EntityId:
    """``abertura`` closed, the run RUNNING on ``analise`` (no step yet)."""
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    # The lease as the worker's claim leaves it (the store keeps it out of ``save``).
    stored = ports.uow_factory.state.runs[run_id]
    stored.lease_owner = OWNER
    stored.lease_expires_at = ports.clock.now() + timedelta(minutes=1)
    ports.notifier.notified.clear()
    return run_id


async def propose(ports: FakePorts, run_id: EntityId, index: int = 1) -> EntityId:
    context = RunContext.propose(
        context_id=ports.ids.new_id(),
        run_id=run_id,
        text="O orçamento caiu.",
        summary="Orçamento menor.",
        suggested_phase_key=None,
        reason=None,
        phase_index_at_proposal=index,
        now=ports.clock.now(),
    )
    async with ports.uow_factory() as uow:
        await uow.contexts.add(context)
        await uow.commit()
    return context.id


async def begin_phase(ports: FakePorts, run_id: EntityId, key: str, sequence: int) -> None:
    """What the engine's ``begin`` of a phase writes: a step of the phase, the run saved."""
    async with ports.uow_factory() as uow:
        await uow.steps.add(
            RunStep.begin_phase_scoped(
                step_id=ports.ids.new_id(),
                run_id=run_id,
                sequence=sequence,
                kind=StepKind.ORCHESTRATION,
                phase_key=key,
                now=ports.clock.now(),
                key_parts=("convocacao",),
            )
        )
        run = await uow.runs.get(run_id)
        assert run is not None
        await uow.runs.save(run, owner=OWNER)
        await uow.commit()


async def change(ports: FakePorts, run_id: EntityId, edit: Callable[[Run], None]) -> None:
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        edit(run)
        await uow.runs.save(run, owner=None)
        await uow.commit()


def stored_run(ports: FakePorts, run_id: EntityId) -> Run:
    return ports.uow_factory.state.runs[run_id]


def stored_context(ports: FakePorts, context_id: EntityId) -> RunContext:
    return ports.uow_factory.state.contexts[context_id]


async def last_message(ports: FakePorts, run_id: EntityId) -> tuple[ChatRole, str, object]:
    async with ports.uow_factory() as uow:
        message = (await uow.chats.list_for_run(run_id))[-1]
    assert message.intent is ChatIntent.CONTEXTO_NOVO
    return message.role, message.text, message.effect


# ── Só dali em diante (CTX-08, AD-17) ─────────────────────────────────────────


async def test_ahead_is_from_the_first_phase_without_a_step_and_fences_the_engine(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    version = stored_run(ports, run_id).version

    result = await choose.execute(run_id, ContextChoiceCommand(context_id, AHEAD), principal())

    message = "Anotado. Entra a partir da fase 2 (analise); a fase 1 fica como está."
    assert (result.from_phase, result.phase_key, result.message) == (2, "analise", message)
    assert result.run.status is RunStatus.RUNNING
    context = stored_context(ports, context_id)
    assert (context.status, context.choice, context.since_phase) == (
        RunContextStatus.ACCEPTED,
        AHEAD,
        1,
    )
    assert context.accepted_by == "user-1"
    run = stored_run(ports, run_id)
    assert run.version == version + 1  # saved: a concurrent ``begin`` loses (AD-17)
    assert run.lease_owner == OWNER  # the worker keeps the run
    assert await last_message(ports, run_id) == (
        ChatRole.ASSISTANT,
        message,
        {
            "contexto": {
                "id": str(context_id),
                "desde_fase": 2,
                "fase": "analise",
                "opcao": "adiante",
            }
        },
    )
    assert ports.events.types(run_id)[-1:] != [RunEventType.RUN_REWIND_REQUESTED]


async def test_ahead_with_every_phase_started_is_for_the_deliverable(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    await begin_phase(ports, run_id, "analise", 1)
    context_id = await propose(ports, run_id)

    result = await choose.execute(run_id, ContextChoiceCommand(context_id, AHEAD), principal())

    assert (result.from_phase, result.phase_key) == (None, None)
    assert result.message == "Anotado. Entra no entregável; as fases ficam como estão."
    assert stored_context(ports, context_id).since_phase == 2


async def test_ahead_recomputes_when_the_engine_began_a_phase_meanwhile(
    ports: FakePorts,
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    state = ports.uow_factory.state
    races = 0

    class _Racing(InMemoryUnitOfWork):
        """Lets the engine begin ``analise`` right after the first read of the run."""

        async def __aenter__(self) -> Self:
            await super().__aenter__()
            read = self.runs.get

            async def get_then_race(target: EntityId) -> Run | None:
                nonlocal races
                found = await read(target)
                if races == 0:
                    races += 1
                    await begin_phase(ports, target, "analise", 1)
                return found

            self.runs.get = get_then_race  # type: ignore[method-assign]
            return self

    def factory() -> InMemoryUnitOfWork:
        return _Racing(state) if races == 0 else InMemoryUnitOfWork(state)

    result = await choose_use_case(ports, factory).execute(  # type: ignore[arg-type]
        run_id, ContextChoiceCommand(context_id, AHEAD), principal()
    )

    assert races == 1
    assert result.from_phase is None  # re-read: ``analise`` had started, so the deliverable
    assert stored_context(ports, context_id).since_phase == 2


async def test_three_lost_races_are_a_conflict(ports: FakePorts) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    state = ports.uow_factory.state

    class _AlwaysRacing(InMemoryUnitOfWork):
        def __init__(self, inner: OrchestrationState) -> None:
            super().__init__(inner)

        async def __aenter__(self) -> Self:
            await super().__aenter__()
            read = self.runs.get

            async def get_then_race(target: EntityId) -> Run | None:
                found = await read(target)
                await change(ports, target, lambda run: None)
                return found

            self.runs.get = get_then_race  # type: ignore[method-assign]
            return self

    with pytest.raises(ConcurrentModificationError):
        await choose_use_case(ports, lambda: _AlwaysRacing(state)).execute(  # type: ignore[arg-type]
            run_id, ContextChoiceCommand(context_id, AHEAD), principal()
        )
    assert stored_context(ports, context_id).status is RunContextStatus.PROPOSED


# ── Refazer (CTX-09, CTX-11, AD-18) ───────────────────────────────────────────


async def test_redo_while_running_rewinds_keeping_the_lease_and_wakes_the_stream(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)

    result = await choose.execute(
        run_id, ContextChoiceCommand(context_id, REDO, from_phase=1), principal()
    )

    message = "Refazendo desde a fase 1 (abertura) com o contexto novo."
    assert (result.from_phase, result.phase_key, result.message) == (1, "abertura", message)
    run = stored_run(ports, run_id)
    assert (run.status, run.rewind_from_phase, run.lease_owner) == (
        RunStatus.REWINDING,
        0,
        OWNER,
    )
    context = stored_context(ports, context_id)
    assert (context.choice, context.since_phase) == (REDO, 0)
    (event,) = [
        e for e in ports.events.events[run_id] if e.type is RunEventType.RUN_REWIND_REQUESTED
    ]
    assert event.data == {
        "status": "REWINDING",
        "desde_fase": 1,
        "fase": "abertura",
        "by": "user-1",
    }
    assert ports.uow_factory.state.steps  # nothing removed: the worker does it (AD-19)
    assert (await last_message(ports, run_id))[1] == message
    assert ports.notifier.notified == []  # the worker still holds the run


async def test_redo_while_paused_stays_paused_with_the_phase_recorded(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    await change(ports, run_id, lambda run: run.pause(now=ports.clock.now()))
    context_id = await propose(ports, run_id)

    result = await choose.execute(
        run_id, ContextChoiceCommand(context_id, REDO, from_phase=1), principal()
    )

    assert result.run.status is RunStatus.PAUSED
    run = stored_run(ports, run_id)
    assert (run.status, run.rewind_from_phase) == (RunStatus.PAUSED, 0)


async def test_an_earlier_pending_rewind_wins_in_the_confirmation(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    await begin_phase(ports, run_id, "analise", 1)
    first = await propose(ports, run_id)
    second = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(first, REDO, from_phase=1), principal())

    result = await choose.execute(
        run_id, ContextChoiceCommand(second, REDO, from_phase=2), principal()
    )

    assert result.from_phase == 1
    assert stored_run(ports, run_id).rewind_from_phase == 0
    assert stored_context(ports, second).since_phase == 1


async def test_ahead_during_a_pending_rewind_starts_at_the_rewound_phase(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    first = await propose(ports, run_id)
    second = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(first, REDO, from_phase=1), principal())

    result = await choose.execute(run_id, ContextChoiceCommand(second, AHEAD), principal())

    assert result.from_phase == 1  # ``abertura`` runs again, so it reads the context
    assert stored_context(ports, second).since_phase == 0


# ── 404 / 409 / 422 (CTX-14, CTX-15, AD-16) ───────────────────────────────────


async def test_another_tenant_or_another_run_is_not_found(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    other_run = await start_graph_run(ports)
    context_id = await propose(ports, other_run, 0)

    with pytest.raises(NotFoundError):
        await choose.execute(
            other_run, ContextChoiceCommand(context_id, AHEAD), principal(OTHER_TENANT)
        )
    with pytest.raises(NotFoundError):
        await choose.execute(run_id, ContextChoiceCommand(context_id, AHEAD), principal())
    with pytest.raises(NotFoundError):
        await choose.execute(run_id, ContextChoiceCommand(ports.ids.new_id(), AHEAD), principal())


@pytest.mark.parametrize("action", ["wait_for_human", "complete", "cancel"])
async def test_a_session_not_in_course_is_a_conflict_and_nothing_is_written(
    ports: FakePorts, choose: ChooseContextUseCase, action: str
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    await change(ports, run_id, lambda run: getattr(run, action)(now=ports.clock.now()))
    version = stored_run(ports, run_id).version

    with pytest.raises(InvalidTransitionError):
        await choose.execute(run_id, ContextChoiceCommand(context_id, AHEAD), principal())

    assert stored_context(ports, context_id).status is RunContextStatus.PROPOSED
    assert stored_run(ports, run_id).version == version


async def test_choosing_twice_is_a_conflict_without_a_second_effect(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(context_id, AHEAD), principal())

    with pytest.raises(InvalidTransitionError):
        await choose.execute(
            run_id, ContextChoiceCommand(context_id, REDO, from_phase=1), principal()
        )

    assert stored_run(ports, run_id).status is RunStatus.RUNNING
    assert stored_context(ports, context_id).choice is AHEAD


@pytest.mark.parametrize("from_phase", [None, 0, 3, 2])
async def test_a_redo_phase_missing_out_of_the_plan_or_not_started_is_invalid(
    ports: FakePorts, choose: ChooseContextUseCase, from_phase: int | None
) -> None:
    run_id = await on_second_phase(ports)  # ``analise`` (2) has no step yet
    context_id = await propose(ports, run_id)

    with pytest.raises(ValidationError):
        await choose.execute(
            run_id, ContextChoiceCommand(context_id, REDO, from_phase=from_phase), principal()
        )

    assert stored_run(ports, run_id).status is RunStatus.RUNNING
    assert stored_context(ports, context_id).is_open


async def test_a_choice_requires_the_write_scope(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)

    with pytest.raises(ForbiddenError):
        await choose.execute(
            run_id,
            ContextChoiceCommand(context_id, AHEAD),
            principal(scopes=frozenset({"runs:read"})),
        )


# ── cancel and pause of a rewinding run (AD-20, AD-23) ─────────────────────────


async def test_cancelling_a_rewinding_run_frees_the_queue_and_expires_open_cards(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    chosen = await propose(ports, run_id)
    still_open = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(chosen, REDO, from_phase=1), principal())
    cancel = CancelRunUseCase(
        uow_factory=ports.uow_factory,
        events=ports.events,
        notifier=ports.notifier,
        clock=ports.clock,
        event_stream_ttl=EVENT_STREAM_TTL,
    )

    run = await cancel.execute(run_id, principal())

    assert run.status is RunStatus.CANCELLED
    assert ports.notifier.notified == [run_id]  # REWINDING held the tenant's slot
    assert stored_context(ports, still_open).status is RunContextStatus.EXPIRED
    assert stored_context(ports, chosen).status is RunContextStatus.ACCEPTED
    assert ports.uow_factory.state.steps  # nothing of the rewind is removed


async def test_pausing_a_rewinding_run_is_a_conflict(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    context_id = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(context_id, REDO, from_phase=1), principal())
    pause = PauseRunUseCase(uow_factory=ports.uow_factory, events=ports.events, clock=ports.clock)

    with pytest.raises(InvalidTransitionError):
        await pause.execute(run_id, principal())

    assert stored_run(ports, run_id).status is RunStatus.REWINDING


async def test_unpausing_with_a_pending_rewind_and_a_live_lease_is_rewinding(
    ports: FakePorts, choose: ChooseContextUseCase
) -> None:
    run_id = await on_second_phase(ports)
    await change(ports, run_id, lambda run: run.pause(now=ports.clock.now()))
    context_id = await propose(ports, run_id)
    await choose.execute(run_id, ContextChoiceCommand(context_id, REDO, from_phase=1), principal())
    unpause = UnpauseRunUseCase(
        uow_factory=ports.uow_factory,
        events=ports.events,
        notifier=ports.notifier,
        clock=ports.clock,
    )
    assert stored_run(ports, run_id).lease_expires_at is not None
    assert stored_run(ports, run_id).lease_expires_at > ports.clock.now()  # type: ignore[operator]

    result = await unpause.execute(run_id, principal())

    assert result.run.status is RunStatus.REWINDING
    assert result.queue_position == 0
    unpaused = ports.events.events[run_id][-1]
    assert (unpaused.type, unpaused.data["status"]) == (RunEventType.RUN_UNPAUSED, "REWINDING")
    assert ports.notifier.notified == []  # the worker still holds it; it lets go itself
