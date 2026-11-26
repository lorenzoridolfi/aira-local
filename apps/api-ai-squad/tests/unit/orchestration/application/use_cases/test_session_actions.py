"""Canvas session actions (RT-02..RT-05): knowledge slice, rename, delete and rerun."""

from datetime import timedelta
from typing import Self

import pytest

from app.modules.orchestration.application.ports.inbound.runs import StartRunCommand
from app.modules.orchestration.application.use_cases.session_actions import (
    DeleteSessionUseCase,
    GetKnowledgeSliceUseCase,
    RenameSessionUseCase,
    RerunSessionUseCase,
)
from app.modules.orchestration.domain.chat import ChatMessage, ChatRole
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import FailureReason, RunStatus, Usage
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.modules.orchestration.domain.step import RunStep, StepKind, StepStatus
from app.shared.domain.errors import InvalidTransitionError, NotFoundError, ValidationError
from app.shared.domain.ids import EntityId
from tests.fakes.conformance import FakePorts
from tests.fakes.orchestration_store import InMemoryUnitOfWork
from tests.fakes.session_catalog import InMemorySessionMaterial

from .conftest import OTHER_TENANT, TENANT, UseCases, principal
from .test_session_stream_graph import OWNER, close_phase, start_graph_run

FRAME = PhaseArtifactContent(text="Pergunta afiada.", primitive="frame-challenge")


@pytest.fixture
def material() -> InMemorySessionMaterial:
    found = InMemorySessionMaterial()
    found.add_slice("setor", "tendencias.md", "---\nsources: x\n---\n# Tendências\n\nOpen finance.")
    found.add_slice("privado", "a.md", "# Segredo", tenant_id=OTHER_TENANT)
    return found


@pytest.fixture
def knowledge(material: InMemorySessionMaterial) -> GetKnowledgeSliceUseCase:
    return GetKnowledgeSliceUseCase(material=material)


@pytest.fixture
def rename(ports: FakePorts) -> RenameSessionUseCase:
    return RenameSessionUseCase(uow_factory=ports.uow_factory, clock=ports.clock)


@pytest.fixture
def delete(ports: FakePorts) -> DeleteSessionUseCase:
    return DeleteSessionUseCase(uow_factory=ports.uow_factory, notifier=ports.notifier)


@pytest.fixture
def rerun(ports: FakePorts) -> RerunSessionUseCase:
    return RerunSessionUseCase(
        uow_factory=ports.uow_factory, notifier=ports.notifier, clock=ports.clock
    )


async def loop_run(uc: UseCases) -> EntityId:
    command = StartRunCommand(
        workflow_key="squad-exemplo", dossier_ids=(), input={"challenge": "Entrar agora?"}
    )
    return (await uc.start.execute(command, principal())).run_id


async def lens_step(ports: FakePorts, run_id: EntityId, phase: str, *, fail: bool) -> RunStep:
    """A lens of ``phase`` left as the stop leaves it: ``FAILED`` (cut) or ``SUCCEEDED``."""
    now = ports.clock.now()
    step = RunStep.begin_phase_scoped(
        step_id=ports.ids.new_id(),
        run_id=run_id,
        sequence=100 + len(ports.uow_factory.state.steps),
        kind=StepKind.LENS,
        phase_key=phase,
        now=now,
        key_parts=("papel", f"agente-{len(ports.uow_factory.state.steps)}"),
        participant_key="agente",
    )
    if fail:
        step.fail("run_not_running", "run left RUNNING", usage=Usage.zero(), now=now)
    else:
        step.succeed_with_artifact(
            summary="ok", artifact_id=ports.ids.new_id(), usage=Usage.zero(), now=now
        )
    async with ports.uow_factory() as uow:
        await uow.steps.add(step)
        await uow.commit()
    return step


async def stop(ports: FakePorts, run_id: EntityId, *, cancel: bool) -> None:
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        now = ports.clock.now()
        if cancel:
            run.cancel(now=now)
        else:
            if run.status is RunStatus.QUEUED:
                run.start(owner=OWNER, lease_expires_at=now + timedelta(minutes=1), now=now)
            run.fail(FailureReason.UNRECOVERABLE_ERROR, "boom", now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def step_status(ports: FakePorts, step_id: EntityId) -> StepStatus:
    async with ports.uow_factory() as uow:
        step = await uow.steps.get(step_id)
    assert step is not None
    return step.status


# ── knowledge (RT-02) ───────────────────────────────────────────────────────


async def test_knowledge_returns_the_cleaned_slice_with_its_title(
    knowledge: GetKnowledgeSliceUseCase, material: InMemorySessionMaterial
) -> None:
    found = await knowledge.execute("setor", "tendencias.md", principal())

    assert found.ref == "setor/tendencias.md"
    assert (found.dossie, found.arquivo) == ("setor", "tendencias.md")
    assert found.titulo == "Tendências"
    assert found.markdown.endswith("# Tendências\n\nOpen finance.")
    assert material.opened == ["setor/tendencias.md"]


@pytest.mark.parametrize(
    ("dossier", "filename"),
    [("setor", "nao-existe.md"), ("privado", "a.md"), ("..", "x.md"), ("setor", ".env")],
)
async def test_knowledge_outside_what_the_tenant_sees_is_not_found(
    knowledge: GetKnowledgeSliceUseCase, dossier: str, filename: str
) -> None:
    with pytest.raises(NotFoundError, match="não encontrada"):
        await knowledge.execute(dossier, filename, principal())


async def test_knowledge_of_the_tenants_own_dossier_is_found(
    knowledge: GetKnowledgeSliceUseCase,
) -> None:
    found = await knowledge.execute("privado", "a.md", principal(OTHER_TENANT))

    assert found.titulo == "Segredo"


# ── rename (RT-03) ──────────────────────────────────────────────────────────


async def test_rename_rewrites_the_challenge_even_of_a_stopped_session(
    ports: FakePorts, uc: UseCases, rename: RenameSessionUseCase
) -> None:
    run_id = await loop_run(uc)
    await stop(ports, run_id, cancel=True)

    assert await rename.execute(run_id, "  Novo nome ", principal()) == "Novo nome"

    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
    assert run is not None
    assert run.input["challenge"] == "Novo nome" and run.status is RunStatus.CANCELLED


async def test_rename_refuses_blank_and_hides_other_tenants(
    uc: UseCases, rename: RenameSessionUseCase
) -> None:
    run_id = await loop_run(uc)

    with pytest.raises(ValidationError, match="challenge vazio"):
        await rename.execute(run_id, "  ", principal())
    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await rename.execute(run_id, "x", principal(OTHER_TENANT))


class _EngineWritesFirst(InMemoryUnitOfWork):
    """Opens its snapshot, then an engine write lands on every run (version bumped)."""

    async def __aenter__(self) -> Self:
        entered = await super().__aenter__()
        for run in self._state.runs.values():
            run.version += 1
        return entered


async def test_rename_retries_when_the_engine_wrote_the_run_meanwhile(
    ports: FakePorts, uc: UseCases
) -> None:
    run_id = await loop_run(uc)
    opened: list[int] = []
    state = ports.uow_factory.state

    def factory() -> InMemoryUnitOfWork:
        opened.append(1)
        return _EngineWritesFirst(state) if len(opened) == 1 else InMemoryUnitOfWork(state)

    rename = RenameSessionUseCase(uow_factory=factory, clock=ports.clock)

    assert await rename.execute(run_id, "Novo", principal()) == "Novo"
    assert len(opened) == 2
    assert state.runs[run_id].input["challenge"] == "Novo"


# ── delete (RT-04) ──────────────────────────────────────────────────────────


async def test_delete_takes_the_run_with_steps_artifacts_and_chat(
    ports: FakePorts, delete: DeleteSessionUseCase
) -> None:
    run_id = await start_graph_run(ports)  # RUNNING: the legacy deletes in any status
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    async with ports.uow_factory() as uow:
        await uow.chats.append(run_id, (ChatMessage(ChatRole.USER, "oi"),))
        await uow.commit()

    await delete.execute(run_id, principal())

    state = ports.uow_factory.state
    assert run_id not in state.runs
    assert not [s for s in state.steps.values() if s.run_id == run_id]
    assert not [a for a in state.artifacts.values() if a.run_id == run_id]
    assert not [k for k in state.chats if k[0] == run_id]
    with pytest.raises(NotFoundError):
        await delete.execute(run_id, principal())


async def test_delete_of_another_tenants_session_is_not_found_and_deletes_nothing(
    ports: FakePorts, uc: UseCases, delete: DeleteSessionUseCase
) -> None:
    run_id = await loop_run(uc)

    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await delete.execute(run_id, principal(OTHER_TENANT))
    assert run_id in ports.uow_factory.state.runs


async def test_delete_of_a_queued_session_wakes_the_workers(
    ports: FakePorts, uc: UseCases, delete: DeleteSessionUseCase
) -> None:
    run_id = await loop_run(uc)  # QUEUED
    ports.notifier.notified.clear()

    await delete.execute(run_id, principal())

    assert ports.notifier.notified == [run_id]


async def test_delete_of_a_running_session_wakes_the_workers(
    ports: FakePorts, delete: DeleteSessionUseCase
) -> None:
    """FILA-03: the row is gone, so the tenant's slot is free now; the worker executing it
    only notices at its next write, which may be a whole model call away."""
    run_id = await start_graph_run(ports)  # RUNNING
    ports.notifier.notified.clear()

    await delete.execute(run_id, principal())

    assert ports.notifier.notified == [run_id]


@pytest.mark.parametrize("cancel", [True, False])
async def test_delete_of_an_ended_session_does_not_wake_the_workers(
    ports: FakePorts, delete: DeleteSessionUseCase, cancel: bool
) -> None:
    run_id = await start_graph_run(ports)
    await stop(ports, run_id, cancel=cancel)
    ports.notifier.notified.clear()

    await delete.execute(run_id, principal())

    assert ports.notifier.notified == []


# ── rerun (RT-05) ───────────────────────────────────────────────────────────


async def test_rerun_of_a_graph_run_requeues_it_and_reopens_only_the_cut_steps(
    ports: FakePorts, rerun: RerunSessionUseCase
) -> None:
    run_id = await start_graph_run(ports)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    answered = await lens_step(ports, run_id, "analise", fail=False)
    cut = await lens_step(ports, run_id, "analise", fail=True)
    await stop(ports, run_id, cancel=False)
    ports.notifier.notified.clear()

    result = await rerun.execute(run_id, principal())

    assert result.run_id == run_id
    assert result.status is SessionStatus.RUNNING  # QUEUED, as the front words it
    assert result.resumed_from_phases == 1
    run = ports.uow_factory.state.runs[run_id]
    assert run.status is RunStatus.QUEUED
    assert run.error is None and run.finished_at is None
    assert await step_status(ports, cut.id) is StepStatus.RUNNING
    assert await step_status(ports, answered.id) is StepStatus.SUCCEEDED
    assert ports.notifier.notified == [run_id]


async def test_rerun_leaves_a_failed_step_of_a_closed_phase_alone(
    ports: FakePorts, rerun: RerunSessionUseCase
) -> None:
    run_id = await start_graph_run(ports)
    stale = await lens_step(ports, run_id, "abertura", fail=True)
    await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
    await stop(ports, run_id, cancel=False)

    await rerun.execute(run_id, principal())

    assert await step_status(ports, stale.id) is StepStatus.FAILED


async def test_rerun_of_a_loop_run_counts_the_steps_moved_past_and_keeps_its_steps(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase
) -> None:
    run_id = await loop_run(uc)
    async with ports.uow_factory() as uow:
        run = await uow.runs.get(run_id)
        assert run is not None
        now = ports.clock.now()
        run.start(owner=OWNER, lease_expires_at=now + timedelta(minutes=1), now=now)
        run.advance_step(total_steps=2, now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()
    task = await lens_step(ports, run_id, "analise", fail=True)
    await stop(ports, run_id, cancel=False)

    result = await rerun.execute(run_id, principal())

    assert result.resumed_from_phases == 1
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.QUEUED
    assert await step_status(ports, task.id) is StepStatus.FAILED  # the loop moves on


@pytest.mark.parametrize("state", ["queued", "completed"])
async def test_rerun_of_a_session_that_did_not_fail_is_a_conflict(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase, state: str
) -> None:
    if state == "queued":
        run_id = await loop_run(uc)
    else:
        run_id = await start_graph_run(ports)
        await close_phase(ports, run_id, "abertura", 0, FRAME.to_json())
        await close_phase(ports, run_id, "analise", 1, FRAME.to_json())
    status = ports.uow_factory.state.runs[run_id].status
    ports.notifier.notified.clear()

    with pytest.raises(InvalidTransitionError, match="não está com erro"):
        await rerun.execute(run_id, principal())
    assert ports.uow_factory.state.runs[run_id].status is status
    assert ports.notifier.notified == []


async def test_a_cancelled_session_is_final_and_is_not_rerun(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase
) -> None:
    """CAN-02 (D-5): cancelling is final; pausing is the reversible stop."""
    run_id = await loop_run(uc)
    await stop(ports, run_id, cancel=True)
    ports.notifier.notified.clear()

    with pytest.raises(InvalidTransitionError, match="cancelada não pode ser retomada"):
        await rerun.execute(run_id, principal())
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.CANCELLED
    assert ports.notifier.notified == []


async def test_rerun_of_another_tenants_session_is_not_found(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase
) -> None:
    run_id = await loop_run(uc)
    await stop(ports, run_id, cancel=True)

    with pytest.raises(NotFoundError):
        await rerun.execute(run_id, principal(OTHER_TENANT))
    assert ports.uow_factory.state.runs[run_id].tenant_id == TENANT
    assert ports.uow_factory.state.runs[run_id].status is RunStatus.CANCELLED


# --- FILA-10/11: the rerun answers whether the session waits in the tenant's queue ------------


async def test_rerun_on_a_busy_tenant_answers_queued_with_the_position(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase
) -> None:
    run_id = await loop_run(uc)
    await stop(ports, run_id, cancel=False)
    busy = await loop_run(uc)
    assert await ports.lease.claim(owner=OWNER, limit=5, ttl=timedelta(minutes=1)) == [busy]

    result = await rerun.execute(run_id, principal())

    assert (result.status, result.queue_position) == (SessionStatus.QUEUED, 1)


async def test_rerun_on_a_free_tenant_answers_running_with_position_zero(
    ports: FakePorts, uc: UseCases, rerun: RerunSessionUseCase
) -> None:
    run_id = await loop_run(uc)
    await stop(ports, run_id, cancel=False)

    result = await rerun.execute(run_id, principal())

    assert (result.status, result.queue_position) == (SessionStatus.RUNNING, 0)
