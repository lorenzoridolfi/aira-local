"""``LangGraphRunExecutor``: the ``RunExecutor`` of ``graph`` runs (D-1, D-5; design §2, §3).

``execute(run_id, owner=...)`` mirrors the ``RunEngine`` contract so the scheduler (through
the ``EngineDispatcher``) treats both engines alike:

1. take the lease (``NOT_ACQUIRED`` when another instance holds it);
2. read the run back from ``orch_*`` (:meth:`PhaseExecutionApi.resume_state`: closed phases,
   the lenses and turns already persisted in the current phase) — the database is the
   checkpoint, there is no LangGraph checkpointer;
3. run the session graph with ``recursion_limit`` sized from the plan and
   ``max_concurrency = SESSION_LENS_CONCURRENCY``, renewing the lease in a background task
   (the phase service never renews it); a renewal refused while the run is still leased
   cancels the graph (``LEASE_LOST``);
4. map the way out to an :class:`ExecutionResult`:

   - the graph reached ``finish`` → ``STOPPED`` with the final status (``COMPLETED``);
   - ``RunStopped`` (cancelled, failed by a limit or a terminal provider error) → ``STOPPED``;
   - ``LeaseLostError`` → ``LEASE_LOST``;
   - ``ConcurrentModificationError`` → the graph is restarted from the database (the
     ``RunEngine`` reloads the run and goes on the same way);
   - ``CancelledError`` (shutdown) is never swallowed, so the scheduler requeues the run;
   - anything else fails the run with ``unrecoverable_error``.

5. release the lease, always (a run still ``RUNNING`` goes back to ``QUEUED``).
"""

import asyncio
import contextlib
import logging
from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Protocol

from langgraph.graph.state import CompiledStateGraph

from app.modules.orchestration.application.engine.phases.steps import RUN_NOT_RUNNING
from app.modules.orchestration.application.engine.run_engine import (
    ExecutionEnd,
    ExecutionResult,
)
from app.modules.orchestration.application.ports.inbound.phase_execution import (
    PhaseExecutionApi,
    RunStopped,
    SessionState,
)
from app.modules.orchestration.application.ports.outbound.lease import RunLeaseManager
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.run import FailureReason, RunStatus
from app.modules.orchestration.infrastructure.engine.graph.topology import (
    build_session_graph,
    recursion_limit,
)
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import usage_scope, user_id_from_sub
from app.shared.application.log_context import log_context
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import ConcurrentModificationError, LeaseLostError
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)

_LEASED_STATUSES = frozenset({RunStatus.RUNNING, RunStatus.QUEUED})
# A graph restarted this many times in a row by concurrent changes is treated as a bug.
MAX_GRAPH_RESTARTS = 20


class RunFailer(Protocol):
    """Fails a run and its dangling steps (``PhaseSteps.fail_run`` implements it)."""

    async def fail_run(
        self, run_id: EntityId, *, owner: str, reason: FailureReason | str, message: str
    ) -> None: ...


@dataclass(frozen=True, slots=True)
class GraphExecutorSettings:
    lease_ttl: timedelta
    lens_concurrency: int
    #: Lease renewal period; ``None`` = a third of ``lease_ttl`` (as the scheduler heartbeat).
    renew_interval: timedelta | None = None

    def __post_init__(self) -> None:
        if self.lease_ttl <= timedelta(0):
            raise ValueError("lease_ttl must be > 0")
        if self.lens_concurrency < 1:
            raise ValueError("lens_concurrency must be >= 1")
        if self.renew_interval is not None and self.renew_interval <= timedelta(0):
            raise ValueError("renew_interval must be > 0")

    @property
    def renew_every(self) -> float:
        interval = self.renew_interval or self.lease_ttl / 3
        return interval.total_seconds()


class LangGraphRunExecutor:
    """Runs a ``graph`` run as a LangGraph ``StateGraph`` over :class:`PhaseExecutionApi`."""

    def __init__(
        self,
        *,
        api: PhaseExecutionApi,
        lease: RunLeaseManager,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        failer: RunFailer,
        settings: GraphExecutorSettings,
    ) -> None:
        self._api = api
        self._lease = lease
        self._uow_factory = uow_factory
        self._failer = failer
        self._settings = settings
        self._graph: CompiledStateGraph[Any, Any, Any, Any] = build_session_graph(api)

    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult:
        with log_context(run_id=str(run_id), engine="graph"):
            if not await self._lease.acquire(run_id, owner=owner, ttl=self._settings.lease_ttl):
                logger.info("run_lease_not_acquired")
                return ExecutionResult(ExecutionEnd.NOT_ACQUIRED)
            try:
                return await self._execute(run_id, owner)
            except LeaseLostError:
                logger.warning("run_lease_lost")
                return ExecutionResult(ExecutionEnd.LEASE_LOST)
            except Exception as exc:
                # A bug or an unexpected adapter failure: fail the run instead of requeueing it
                # forever. Cancellation (shutdown) is a BaseException and is not caught here.
                logger.exception("run_unrecoverable_error")
                return await self._fail_unrecoverable(run_id, owner, exc)
            finally:
                await self._lease.release(run_id, owner=owner)

    async def _execute(self, run_id: EntityId, owner: str) -> ExecutionResult:
        for attempt in range(MAX_GRAPH_RESTARTS):
            # SPEC_DEVIATION (design §3, ``resume`` node): the state is read here, before the
            # invoke, because ``recursion_limit`` is sized from the plan; the ``resume`` node
            # seeds the graph state from it.
            try:
                session = await self._api.resume_state(run_id, owner=owner)
            except RunStopped as stop:
                # A run found not RUNNING before anything ran is "not acquired", as in the
                # ``RunEngine``; one stopped by the service (plan gone) is "stopped".
                first_look = attempt == 0 and stop.reason == RUN_NOT_RUNNING
                end = ExecutionEnd.NOT_ACQUIRED if first_look else ExecutionEnd.STOPPED
                return ExecutionResult(end, stop.status)
            try:
                await self._run_graph(session, owner)
            except RunStopped as stop:
                logger.info("run_stopped", extra={"reason": stop.reason})
                return ExecutionResult(ExecutionEnd.STOPPED, stop.status)
            except ConcurrentModificationError:
                logger.info("run_changed_concurrently")
                continue
            return await self._stopped(run_id)
        raise RuntimeError(f"graph restarted {MAX_GRAPH_RESTARTS} times by concurrent changes")

    async def _run_graph(self, session: SessionState, owner: str) -> None:
        """Invoke the graph in a child task while another one keeps the lease alive."""
        # A ``RunnableConfig`` (TypedDict of ``langchain_core``, not imported here).
        config: Any = {
            "recursion_limit": recursion_limit(session.plan),
            "max_concurrency": self._settings.lens_concurrency,
        }
        # The usage scope and the call context are bound BEFORE the task is created: the task
        # copies the context, and so do the LangGraph nodes it spawns (the parallel lenses).
        with (
            usage_scope(
                tenant_id=session.tenant_id,
                correlation_id=str(session.run_id),
                user_id=user_id_from_sub(session.created_by),
            ),
            call_context(
                run_id=str(session.run_id),
                user_name=session.created_by_name,
                challenge=session.challenge,
            ),
        ):
            work = asyncio.create_task(
                self._graph.ainvoke({"session": session, "owner": owner}, config)
            )
        lost = asyncio.Event()
        keeper = asyncio.create_task(self._keep_lease(session.run_id, owner, work, lost))
        try:
            await work
        except asyncio.CancelledError:
            current = asyncio.current_task()
            if lost.is_set() and (current is None or current.cancelling() == 0):
                # Cancelled by the keeper, not by a shutdown of this task.
                raise LeaseLostError("lease lost while the session graph ran") from None
            raise
        finally:
            keeper.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await keeper

    async def _keep_lease(
        self, run_id: EntityId, owner: str, work: asyncio.Task[Any], lost: asyncio.Event
    ) -> None:
        while not work.done():
            await asyncio.sleep(self._settings.renew_every)
            try:
                if await self._lease.renew(run_id, owner=owner, ttl=self._settings.lease_ttl):
                    continue
                status = await self._status(run_id)
            except Exception:
                logger.warning("lease_renew_failed", exc_info=True)
                continue
            # A run that just finished no longer has a lease to renew.
            if status in _LEASED_STATUSES:
                lost.set()
                work.cancel()
            return

    async def _status(self, run_id: EntityId) -> RunStatus | None:
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
        return run.status if run is not None else None

    async def _stopped(self, run_id: EntityId) -> ExecutionResult:
        return ExecutionResult(ExecutionEnd.STOPPED, await self._status(run_id))

    async def _fail_unrecoverable(
        self, run_id: EntityId, owner: str, exc: Exception
    ) -> ExecutionResult:
        try:
            await self._failer.fail_run(
                run_id,
                owner=owner,
                reason=FailureReason.UNRECOVERABLE_ERROR,
                message=f"unexpected error: {type(exc).__name__}",
            )
        except (LeaseLostError, ConcurrentModificationError):
            return ExecutionResult(ExecutionEnd.LEASE_LOST)
        return await self._stopped(run_id)


__all__ = ["MAX_GRAPH_RESTARTS", "GraphExecutorSettings", "LangGraphRunExecutor", "RunFailer"]
