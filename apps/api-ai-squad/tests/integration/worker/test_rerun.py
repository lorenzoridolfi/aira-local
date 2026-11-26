"""RT-05 over Postgres: a failed run is rerun and its engine resumes it.

``graph``:
The provider fails terminally on the last lens of the ``todos`` phase, so the engine fails
the run (LG-06) with the framing, the parallel phase and the debate closed. The rerun use case
puts the SAME run back in the queue; executing it again calls only what had not succeeded
and completes the run with one ``PHASE`` artifact per phase.

``loop``: a participant that keeps failing exhausts its attempts and fails the run; after the
rerun the loop engine follows the failed task with a new orchestrator turn and completes.
"""

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncEngine

from app.bootstrap.container import Container
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmError,
    LlmGateway,
    LlmRequest,
    LlmResult,
    LlmTerminalError,
)
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_summary import SessionStatus
from tests.integration.worker.conftest import (
    PRINCIPAL,
    ContainerFactory,
    start_runs,
    steps_of,
)
from tests.integration.worker.test_graph_engine import (
    LAST_LENS,
    PHASES,
    committee,
    gate_llm,
    graph_steps,
    phase_artifacts,
    run_row,
    start_graph_run,
)

__all__ = ["committee"]

TODOS_PERSONAS = {
    "Persona do estrategista",
    "Persona do cético",
    "Persona do analista",
    "Persona do usuário",
}


class FailingLens:
    """The fake gateway, except that the lens ``persona`` hits a terminal provider error."""

    def __init__(self, inner: LlmGateway, persona: str) -> None:
        self._inner = inner
        self._persona = persona

    async def complete(self, request: LlmRequest) -> LlmResult:
        system = request.messages[0].content if request.messages else ""
        if request.call_role is LlmCallRole.PARTICIPANT and system.startswith(self._persona):
            raise LlmTerminalError("insufficient_quota")
        return await self._inner.complete(request)


def fail_lens(container: Container, persona: str) -> None:
    service: Any = container.graph_engine._api
    service._llm = FailingLens(service._llm, persona)


async def test_a_failed_graph_run_is_rerun_and_resumes_from_the_closed_phases(
    committee: AsyncEngine, make_container: ContainerFactory
) -> None:
    first = await make_container("graph-fails", app_mode="api", run_engine_default="graph")
    fail_lens(first, LAST_LENS)
    run_id = await start_graph_run(first)

    failed = await first.run_executor.execute(run_id, owner="graph-fails")

    assert failed.status is RunStatus.FAILED
    assert await run_row(committee, run_id) == ("FAILED", "graph", PHASES.index("todos"))
    before = await graph_steps(committee, run_id)
    assert ("LENS", "todos", "FAILED", 1) in before
    assert list(await phase_artifacts(committee, run_id)) == PHASES[:3]

    result = await first.orchestration.rerun_session.execute(run_id, PRINCIPAL)

    assert (result.status, result.resumed_from_phases) == (SessionStatus.RUNNING, 3)
    assert (await run_row(committee, run_id))[0] == "QUEUED"

    second = await make_container("graph-rerun", app_mode="api", run_engine_default="graph")
    counted = gate_llm(second)
    done = await second.run_executor.execute(run_id, owner="graph-rerun")

    assert done.status is RunStatus.COMPLETED
    # Only lenses of ``todos`` that had not succeeded are called again, the failed one
    # included; the framing, the parallel phase and the debate are read back.
    assert LAST_LENS in counted.participant_calls
    assert set(counted.participant_calls) <= TODOS_PERSONAS
    after = await graph_steps(committee, run_id)
    assert {status for _, _, status, _ in after} == {"SUCCEEDED"}
    retried = [s for s in after if s[:2] == ("LENS", "todos") and s[3] == 2]
    assert retried, after
    assert list(await phase_artifacts(committee, run_id)) == PHASES
    assert await run_row(committee, UUID(str(run_id))) == ("COMPLETED", "graph", len(PHASES))


class FailingParticipant:
    """The fake gateway, except that every participant call fails (non-terminal)."""

    def __init__(self, inner: LlmGateway) -> None:
        self._inner = inner

    async def complete(self, request: LlmRequest) -> LlmResult:
        if request.call_role is LlmCallRole.PARTICIPANT:
            raise LlmError("provider timeout")
        return await self._inner.complete(request)


async def test_a_failed_loop_run_is_rerun_and_completes(
    db: AsyncEngine, make_container: ContainerFactory
) -> None:
    first = await make_container("loop-fails", app_mode="api")
    engine: Any = first.run_engine
    engine._participant._llm = FailingParticipant(engine._participant._llm)
    (run_id,) = await start_runs(first, 1)

    failed = await first.run_executor.execute(run_id, owner="loop-fails")

    assert failed.status is RunStatus.FAILED
    steps_before = await steps_of(db, run_id)

    result = await first.orchestration.rerun_session.execute(run_id, PRINCIPAL)

    assert result.status is SessionStatus.RUNNING
    assert result.resumed_from_phases == (await run_row(db, run_id))[2]
    second = await make_container("loop-rerun", app_mode="api")
    done = await second.run_executor.execute(run_id, owner="loop-rerun")

    assert done.status is RunStatus.COMPLETED
    steps_after = await steps_of(db, run_id)
    assert steps_after[: len(steps_before)] == steps_before  # history kept as it was
    assert len(steps_after) > len(steps_before)
