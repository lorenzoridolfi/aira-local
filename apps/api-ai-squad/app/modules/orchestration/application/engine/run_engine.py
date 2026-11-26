"""``RunEngine``: executes a run step by step (FONTE §6, ENG-01).

Loop of ``execute(run_id, owner=...)``:

1. Take the lease (``RunLeaseManager.acquire``); if another instance holds it, do nothing.
2. Load the run; anything but ``RUNNING`` ends the execution.
3. While the run is ``RUNNING``:
   a. check ``RunLimits`` (fail the run with the reason);
   b. pick the next step from the ``RunStep`` history: no steps, a finished ``TASK`` or a
      non-delegating decision → orchestrator turn; a ``DELEGATE`` decision → participant
      turn; a step left ``RUNNING`` (crash, provider error) → re-run it with
      ``attempts + 1`` up to ``max_step_attempts``;
   c. write the step as ``RUNNING`` and commit (the run is saved too, which fences the
      write and surfaces a concurrent cancel);
   d. run the turn — model calls are never inside a database transaction;
   e. in one transaction: the step result, the run (optimistic ``version`` + ``lease_owner``
      fencing), the accumulated usage; events are published after the commit;
   f. renew the lease; if that fails, stop without writing anything else.
4. Release the lease when leaving, also on errors.

Idempotency: a step is finished and its effect applied to the run in the same transaction,
so a ``SUCCEEDED`` step found in the history is never executed again — the next step is
derived from it. Only steps left ``RUNNING`` are re-run.

A concurrent change (``ConcurrentModificationError``, e.g. ``CancelRun``) discards the turn
result and reloads the run; a ``CANCELLED`` run stops before its next step. Losing the lease
(``LeaseLostError`` or a failed renewal) stops immediately.
"""

import logging
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import timedelta
from enum import StrEnum

from app.modules.orchestration.application.engine.orchestrator_turn import (
    OrchestratorOutcome,
    OrchestratorTurn,
)
from app.modules.orchestration.application.engine.participant_turn import (
    ParticipantTurn,
    TaskOutcome,
)
from app.modules.orchestration.application.ports.outbound.catalog import WorkflowRepository
from app.modules.orchestration.application.ports.outbound.lease import RunLeaseManager
from app.modules.orchestration.application.ports.outbound.llm import LlmError
from app.modules.orchestration.application.ports.outbound.messaging import (
    RunEventPublisher,
    RunEventType,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.modules.orchestration.domain.run import FailureReason, Run, RunStatus
from app.modules.orchestration.domain.services.run_limits import (
    attempts_exhausted,
    check_limits,
    delegation_hashes,
    detect_loop,
)
from app.modules.orchestration.domain.session_summary import challenge_from_input
from app.modules.orchestration.domain.step import MAX_SUMMARY_CHARS, RunStep, StepKind
from app.modules.orchestration.domain.workflow import Workflow
from app.shared.application.llm_call_context import call_context
from app.shared.application.llm_usage import usage_scope, user_id_from_sub
from app.shared.application.log_context import log_context
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import ConcurrentModificationError, LeaseLostError
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)

RUN_NOT_RUNNING = "run_not_running"
_LEASED_STATUSES = frozenset({RunStatus.RUNNING, RunStatus.QUEUED})
LLM_ERROR = "llm_error"
WORKFLOW_UNAVAILABLE = "workflow_unavailable"


class ExecutionEnd(StrEnum):
    """Why ``execute`` returned."""

    NOT_ACQUIRED = "not_acquired"
    """Another instance holds the lease, or the run is not runnable."""
    STOPPED = "stopped"
    """The run left ``RUNNING`` (terminal, waiting for a human, or requeued)."""
    LEASE_LOST = "lease_lost"


@dataclass(frozen=True, slots=True)
class ExecutionResult:
    end: ExecutionEnd
    status: RunStatus | None = None


@dataclass(frozen=True, slots=True)
class EngineSettings:
    lease_ttl: timedelta
    max_step_attempts: int
    event_stream_ttl: timedelta


@dataclass(frozen=True, slots=True)
class _NextStep:
    """The step to execute: ``existing`` when re-running one left ``RUNNING``."""

    sequence: int
    kind: StepKind
    decision: OrchestratorDecision | None
    existing: RunStep | None


class _LeaseLostError(Exception):
    pass


def _clip(text: str) -> str:
    return text if len(text) <= MAX_SUMMARY_CHARS else text[: MAX_SUMMARY_CHARS - 1] + "…"


def _decision_summary(decision: OrchestratorDecision) -> str:
    target = f" {decision.method_ref}" if decision.method_ref else ""
    return _clip(f"{decision.action}{target}: {decision.rationale}".strip())


class RunEngine:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        lease: RunLeaseManager,
        workflows: WorkflowRepository,
        events: RunEventPublisher,
        orchestrator_turn: OrchestratorTurn,
        participant_turn: ParticipantTurn,
        clock: Clock,
        ids: IdGenerator,
        settings: EngineSettings,
    ) -> None:
        if settings.max_step_attempts < 1:
            raise ValueError("max_step_attempts must be >= 1")
        self._uow_factory = uow_factory
        self._lease = lease
        self._workflows = workflows
        self._events = events
        self._orchestrator = orchestrator_turn
        self._participant = participant_turn
        self._clock = clock
        self._ids = ids
        self._settings = settings

    # --- entry point ------------------------------------------------------------------------

    async def execute(self, run_id: EntityId, *, owner: str) -> ExecutionResult:
        with log_context(run_id=str(run_id)):
            if not await self._lease.acquire(run_id, owner=owner, ttl=self._settings.lease_ttl):
                logger.info("run_lease_not_acquired")
                return ExecutionResult(ExecutionEnd.NOT_ACQUIRED)
            try:
                return await self._execute(run_id, owner)
            except (_LeaseLostError, LeaseLostError):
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
        run, steps, _ = await self._load(run_id)
        if run is None or run.status is not RunStatus.RUNNING:
            return ExecutionResult(ExecutionEnd.NOT_ACQUIRED, run.status if run else None)
        workflow = await self._workflows.get_by_id(run.workflow_id, tenant_id=run.tenant_id)
        if workflow is None:
            await self._fail_run(
                run_id, owner, WORKFLOW_UNAVAILABLE, "workflow version is not available"
            )
            return await self._stopped(run_id)
        if not steps:
            await self._publish(
                run_id, RunEventType.RUN_STARTED, {"workflow_key": run.workflow_key}
            )
        with (
            usage_scope(
                tenant_id=run.tenant_id,
                correlation_id=str(run.id),
                user_id=user_id_from_sub(run.created_by),
            ),
            call_context(
                run_id=str(run.id),
                user_name=run.created_by_name,
                challenge=challenge_from_input(run.input),
            ),
        ):
            return await self._loop(run_id, owner, workflow)

    async def _loop(self, run_id: EntityId, owner: str, workflow: Workflow) -> ExecutionResult:
        while True:
            run, steps, humans = await self._load(run_id)
            if run is None or run.status is not RunStatus.RUNNING:
                if run is not None and run.is_terminal:
                    await self._close_dangling(steps)
                return ExecutionResult(ExecutionEnd.STOPPED, run.status if run else None)
            try:
                await self._advance(run, steps, humans, workflow, owner)
            except ConcurrentModificationError:
                logger.info("run_changed_concurrently")
                continue
            if not await self._lease.renew(run_id, owner=owner, ttl=self._settings.lease_ttl):
                # A run that just finished or paused no longer has a lease to renew.
                current, _, _ = await self._load(run_id)
                if current is not None and current.status in _LEASED_STATUSES:
                    raise _LeaseLostError

    # --- one step ---------------------------------------------------------------------------

    async def _advance(
        self,
        run: Run,
        steps: Sequence[RunStep],
        humans: Sequence[HumanRequest],
        workflow: Workflow,
        owner: str,
    ) -> None:
        finished = sum(1 for step in steps if step.is_finished)
        reason = check_limits(run, steps_executed=finished)
        if reason is not None:
            await self._fail_run(run.id, owner, reason, f"limit reached: {reason}")
            return
        nxt = self._next_step(steps)
        if nxt.existing is not None and attempts_exhausted(
            nxt.existing, max_attempts=self._settings.max_step_attempts
        ):
            await self._fail_run(
                run.id,
                owner,
                FailureReason.MAX_STEP_ATTEMPTS_EXCEEDED,
                f"step {nxt.sequence} failed {nxt.existing.attempts} times",
            )
            return

        step = await self._begin(run, nxt, workflow, owner)
        with log_context(
            step_sequence=step.sequence,
            step_kind=str(step.kind),
            participant_key=step.participant_key,
            method_key=step.method_key,
        ):
            await self._publish(run.id, RunEventType.STEP_STARTED, self._step_data(step))
            try:
                if step.kind is StepKind.ORCHESTRATION:
                    outcome = await self._orchestrator.run(
                        run=run, workflow=workflow, steps=steps, human_requests=humans
                    )
                    await self._finish_orchestration(run.id, step.id, outcome, workflow, owner)
                else:
                    if nxt.decision is None:
                        raise RuntimeError("a TASK step needs the delegation it executes")
                    task = await self._participant.run(
                        run=run,
                        step=workflow.step_at(run.current_step_index),
                        decision=nxt.decision,
                    )
                    await self._finish_task(run.id, step.id, task, owner)
            except LlmError as exc:
                # The step stays RUNNING: the next iteration re-runs it with attempts + 1.
                logger.warning("llm_call_failed", extra={"error_type": type(exc).__name__})

    def _next_step(self, steps: Sequence[RunStep]) -> _NextStep:
        if not steps:
            return _NextStep(0, StepKind.ORCHESTRATION, None, None)
        last = steps[-1]
        if not last.is_finished:
            return _NextStep(last.sequence, last.kind, last.decision, last)
        decision = last.decision
        if (
            last.kind is StepKind.ORCHESTRATION
            and decision is not None
            and decision.action is DecisionAction.DELEGATE
        ):
            return _NextStep(last.sequence + 1, StepKind.TASK, decision, None)
        return _NextStep(last.sequence + 1, StepKind.ORCHESTRATION, None, None)

    async def _begin(self, run: Run, nxt: _NextStep, workflow: Workflow, owner: str) -> RunStep:
        now = self._clock.now()
        async with self._uow_factory() as uow:
            if nxt.existing is not None:
                step = nxt.existing
                step.retry(now=now)
                await uow.steps.save(step)
            else:
                decision = nxt.decision
                step = RunStep.begin(
                    step_id=self._ids.new_id(),
                    run_id=run.id,
                    sequence=nxt.sequence,
                    kind=nxt.kind,
                    workflow_step_key=workflow.step_at(run.current_step_index).key,
                    now=now,
                    decision=decision if nxt.kind is StepKind.TASK else None,
                    participant_key=decision.participant_key if decision else None,
                    method_key=decision.method_key if decision else None,
                )
                await uow.steps.add(step)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
        return step

    # --- applying results -------------------------------------------------------------------

    async def _finish_orchestration(
        self,
        run_id: EntityId,
        step_id: EntityId,
        outcome: OrchestratorOutcome,
        workflow: Workflow,
        owner: str,
    ) -> None:
        now = self._clock.now()
        events: list[tuple[RunEventType, JsonObject]] = []
        async with self._uow_factory() as uow:
            run, step = await self._reload(uow, run_id, step_id)
            if run is None or step is None:
                return
            step.prompt_version = outcome.prompt_version
            run.add_usage(outcome.usage, now=now)
            decision = outcome.decision
            if decision is None:
                message = outcome.error or "invalid decision"
                step.fail(FailureReason.INVALID_DECISION, message, usage=outcome.usage, now=now)
                run.fail(FailureReason.INVALID_DECISION, message, now=now)
                events.append((RunEventType.STEP_FAILED, self._step_data(step)))
            else:
                history = await uow.steps.list_for_run(run_id)
                if detect_loop(
                    delegation_hashes(history), decision, run.limits.max_repeated_delegations
                ):
                    message = f"delegation {decision.method_ref} repeated too many times"
                    step.fail(FailureReason.LOOP_DETECTED, message, usage=outcome.usage, now=now)
                    run.fail(FailureReason.LOOP_DETECTED, message, now=now)
                    events.append((RunEventType.STEP_FAILED, self._step_data(step)))
                else:
                    step.succeed_orchestration(
                        decision, summary=_decision_summary(decision), usage=outcome.usage, now=now
                    )
                    events.append((RunEventType.DECISION_MADE, self._decision_data(step, decision)))
                    events.append((RunEventType.STEP_COMPLETED, self._step_data(step)))
                    await self._apply_decision(
                        uow, run=run, step=step, decision=decision, workflow=workflow, events=events
                    )
            if run.is_terminal:
                # AD-23: the context cards still open close with the run, in the same commit.
                await uow.contexts.expire_open(run_id, now=now)
            await uow.steps.save(step)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
        await self._after_commit(run, events)

    async def _apply_decision(
        self,
        uow: OrchestrationUnitOfWork,
        *,
        run: Run,
        step: RunStep,
        decision: OrchestratorDecision,
        workflow: Workflow,
        events: list[tuple[RunEventType, JsonObject]],
    ) -> None:
        clock_now = self._clock.now()
        match decision.action:
            case DecisionAction.DELEGATE:
                return
            case DecisionAction.ADVANCE_STEP:
                run.advance_step(total_steps=workflow.step_count, now=clock_now)
            case DecisionAction.FINISH:
                run.complete(now=clock_now)
            case DecisionAction.REQUEST_HUMAN:
                request = HumanRequest.open(
                    request_id=self._ids.new_id(),
                    run_id=run.id,
                    step_id=step.id,
                    question=decision.instructions or "",
                    now=clock_now,
                )
                await uow.human_requests.add(request)
                run.wait_for_human(now=clock_now)
                events.append(
                    (
                        RunEventType.HUMAN_REQUESTED,
                        {"request_id": str(request.id), "step_sequence": step.sequence},
                    )
                )

    async def _finish_task(
        self, run_id: EntityId, step_id: EntityId, outcome: TaskOutcome, owner: str
    ) -> None:
        now = self._clock.now()
        events: list[tuple[RunEventType, JsonObject]] = []
        async with self._uow_factory() as uow:
            run, step = await self._reload(uow, run_id, step_id)
            if run is None or step is None:
                return
            step.prompt_version = outcome.prompt_version
            step.participant_version = outcome.participant_version
            run.add_usage(outcome.usage, now=now)
            output = outcome.output
            if output is None:
                step.fail(
                    outcome.error_reason or "task_failed",
                    outcome.error or "",
                    usage=outcome.usage,
                    now=now,
                    summary=outcome.failure_summary,
                )
                events.append((RunEventType.STEP_FAILED, self._step_data(step)))
            else:
                content: JsonObject = {
                    "result": output.result,
                    "summary": output.summary,
                    "citations": list[JsonValue](output.citations),
                }
                artifact = Artifact.create(
                    artifact_id=self._ids.new_id(),
                    run_id=run_id,
                    step_id=step_id,
                    content=content,
                    now=now,
                )
                await uow.artifacts.put(artifact)
                step.succeed_task(
                    summary=output.summary,
                    citations=output.citations,
                    artifact_id=artifact.id,
                    usage=outcome.usage,
                    now=now,
                )
                events.append((RunEventType.STEP_COMPLETED, self._step_data(step)))
            await uow.steps.save(step)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
        await self._after_commit(run, events)

    async def _reload(
        self, uow: OrchestrationUnitOfWork, run_id: EntityId, step_id: EntityId
    ) -> tuple[Run | None, RunStep | None]:
        """Fresh run and step inside the result transaction. A run that left ``RUNNING``
        meanwhile (cancelled) discards the result; the dangling step is closed later."""
        run = await uow.runs.get(run_id)
        step = await uow.steps.get(step_id)
        if run is None or run.status is not RunStatus.RUNNING:
            return None, None
        return run, step

    async def _fail_run(
        self, run_id: EntityId, owner: str, reason: FailureReason | str, message: str
    ) -> None:
        now = self._clock.now()
        events: list[tuple[RunEventType, JsonObject]] = []
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
            if run is None or run.status is not RunStatus.RUNNING:
                return
            for step in await uow.steps.list_for_run(run_id):
                if not step.is_finished:
                    step.fail(str(reason), message, usage=step.usage, now=now)
                    await uow.steps.save(step)
                    events.append((RunEventType.STEP_FAILED, self._step_data(step)))
            run.fail(reason, message, now=now)
            await uow.contexts.expire_open(run_id, now=now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
        logger.warning("run_failed", extra={"reason": str(reason)})
        await self._after_commit(run, events)

    async def _close_dangling(self, steps: Sequence[RunStep]) -> None:
        """Close a step left ``RUNNING`` by a run that stopped (cancelled meanwhile)."""
        dangling = [step for step in steps if not step.is_finished]
        if not dangling:
            return
        now = self._clock.now()
        async with self._uow_factory() as uow:
            for step in dangling:
                step.fail(RUN_NOT_RUNNING, "run left RUNNING", usage=step.usage, now=now)
                await uow.steps.save(step)
            await uow.commit()

    async def _after_commit(self, run: Run, events: list[tuple[RunEventType, JsonObject]]) -> None:
        for event_type, data in events:
            await self._publish(run.id, event_type, data)
        terminal_data: JsonObject = {"status": str(run.status)}
        terminal_event = {
            RunStatus.COMPLETED: RunEventType.RUN_COMPLETED,
            RunStatus.FAILED: RunEventType.RUN_FAILED,
        }.get(run.status)
        if terminal_event is not None:
            if run.error is not None:
                terminal_data["reason"] = run.error.reason
            await self._publish(run.id, terminal_event, terminal_data)
            try:
                await self._events.expire(run.id, after=self._settings.event_stream_ttl)
            except Exception:
                logger.warning("run_event_expire_failed", exc_info=True)

    # --- helpers ----------------------------------------------------------------------------

    async def _load(self, run_id: EntityId) -> tuple[Run | None, list[RunStep], list[HumanRequest]]:
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
            if run is None:
                return None, [], []
            steps = await uow.steps.list_for_run(run_id)
            humans = await uow.human_requests.list_for_run(run_id)
            return run, steps, humans

    async def _fail_unrecoverable(
        self, run_id: EntityId, owner: str, exc: Exception
    ) -> ExecutionResult:
        try:
            await self._fail_run(
                run_id,
                owner,
                FailureReason.UNRECOVERABLE_ERROR,
                f"unexpected error: {type(exc).__name__}",
            )
        except (LeaseLostError, ConcurrentModificationError):
            return ExecutionResult(ExecutionEnd.LEASE_LOST)
        return await self._stopped(run_id)

    async def _stopped(self, run_id: EntityId) -> ExecutionResult:
        run, _, _ = await self._load(run_id)
        return ExecutionResult(ExecutionEnd.STOPPED, run.status if run else None)

    async def _publish(self, run_id: EntityId, event_type: RunEventType, data: JsonObject) -> None:
        try:
            await self._events.publish(run_id, event_type, data, timestamp=self._clock.now())
        except Exception:
            logger.warning("run_event_publish_failed", exc_info=True)

    @staticmethod
    def _step_data(step: RunStep) -> JsonObject:
        data: JsonObject = {
            "step_id": str(step.id),
            "sequence": step.sequence,
            "kind": str(step.kind),
            "status": str(step.status),
            "workflow_step_key": step.workflow_step_key,
            "attempts": step.attempts,
        }
        if step.participant_key is not None:
            data["participant_key"] = step.participant_key
            data["method_key"] = step.method_key
        if step.error is not None:
            data["reason"] = step.error.reason
        return data

    @staticmethod
    def _decision_data(step: RunStep, decision: OrchestratorDecision) -> JsonObject:
        return {
            "step_sequence": step.sequence,
            "workflow_step_key": step.workflow_step_key,
            "action": str(decision.action),
            "participant_key": decision.participant_key,
            "method_key": decision.method_key,
        }
