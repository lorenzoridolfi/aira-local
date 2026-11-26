"""Checkpoint writes of the ``graph`` engine (LG-03, LG-04, LG-05): the ``RunEngine`` pattern
applied to phase-scoped steps.

Each LLM-backed unit of work (a lens, a debate turn, a phase artifact) goes through:

1. :meth:`PhaseSteps.begin` — own transaction: find the step by its idempotency key; a
   ``SUCCEEDED`` one is returned as cached (never re-run), one left ``RUNNING`` by a crashed
   worker is retried (``attempts + 1``) or reported exhausted, a missing one is inserted at its
   deterministic ``sequence``. The run is saved with the lease owner (fencing).
2. :meth:`PhaseSteps.guard` — before EVERY model call: reload the run (``RunStopped`` when it
   left ``RUNNING``) and check the run limits with the usage still in flight (exceeded → the
   run is failed with the limit reason and ``RunStopped`` is raised).
3. the model call, outside any transaction;
4. :meth:`PhaseSteps.succeed` / :meth:`PhaseSteps.record_usage` — one transaction: reload,
   discard when the run left ``RUNNING`` (``RunStopped``), write the artifact, the step and the
   run (usage, and for a ``PHASE`` close the step advance). Events are published after commit.

Parallel lenses write the same run row from separate units of work, so every transaction is
retried on ``ConcurrentModificationError`` with a fresh read (the result in memory is kept).
"""

import logging
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, replace
from datetime import datetime, timedelta

from app.modules.orchestration.application.ports.inbound.phase_execution import RunStopped
from app.modules.orchestration.application.ports.outbound.messaging import (
    RunEventPublisher,
    RunEventType,
)
from app.modules.orchestration.application.ports.outbound.unit_of_work import (
    OrchestrationUnitOfWork,
)
from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import (
    HumanRequest,
    HumanRequestStatus,
    gate_adjustment,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import FailureReason, Run, RunStatus, Usage
from app.modules.orchestration.domain.services.run_limits import attempts_exhausted, check_limits
from app.modules.orchestration.domain.step import (
    CONVENE_KEY_PART,
    DELIVERABLE_PHASE_KEY,
    GATE_QUESTION_KEY_PART,
    MAX_SUMMARY_CHARS,
    RunStep,
    StepKind,
    StepStatus,
    phase_idempotency_key,
)
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.clock import Clock, IdGenerator
from app.shared.domain.errors import ConcurrentModificationError, ValidationError
from app.shared.domain.ids import EntityId

logger = logging.getLogger(__name__)

RUN_NOT_RUNNING = "run_not_running"
_MAX_TX_RETRIES = 20

# Deterministic ``sequence`` of the graph steps (``orch_run_step`` has UNIQUE(run_id,
# sequence) and parallel lenses insert from separate units of work): one block per phase,
# the convocation first, then the lenses, the debate turns, the gate question (a phase that
# pauses) and the phase artifact last.
PHASE_SEQUENCE_BLOCK = 10_000
CONVENE_SLOT = 0
LENS_SLOT_BASE = 1
TURN_SLOT_BASE = 1_000
PHASE_SLOT = PHASE_SEQUENCE_BLOCK - 1
GATE_QUESTION_SLOT = PHASE_SLOT - 1
MAX_LENS_SLOTS = TURN_SLOT_BASE - LENS_SLOT_BASE
MAX_TURN_SLOTS = GATE_QUESTION_SLOT - TURN_SLOT_BASE


def lens_sequence(phase_index: int, member_index: int) -> int:
    if not 0 <= member_index < MAX_LENS_SLOTS:
        raise ValidationError(f"a phase holds at most {MAX_LENS_SLOTS} lenses")
    return phase_index * PHASE_SEQUENCE_BLOCK + LENS_SLOT_BASE + member_index


def convene_sequence(phase_index: int) -> int:
    """The phase convocation (CONV-05): the free slot 0 of the phase block, before the lenses."""
    return phase_index * PHASE_SEQUENCE_BLOCK + CONVENE_SLOT


def turn_sequence(phase_index: int, turn_index: int) -> int:
    if not 0 <= turn_index < MAX_TURN_SLOTS:
        raise ValidationError(f"a debate holds at most {MAX_TURN_SLOTS} turns")
    return phase_index * PHASE_SEQUENCE_BLOCK + TURN_SLOT_BASE + turn_index


def phase_sequence(phase_index: int) -> int:
    return phase_index * PHASE_SEQUENCE_BLOCK + PHASE_SLOT


def gate_question_sequence(phase_index: int) -> int:
    """The gate question of a phase that pauses: right before its ``PHASE`` step."""
    return phase_index * PHASE_SEQUENCE_BLOCK + GATE_QUESTION_SLOT


def deliverable_sequence(phase_count: int) -> int:
    """The ``DELIVERABLE`` step comes after every phase: first slot of the block past the last
    phase, so it never collides with a phase step."""
    if phase_count < 0:
        raise ValidationError("phase_count must be >= 0")
    return phase_count * PHASE_SEQUENCE_BLOCK


def clip_summary(text: str) -> str:
    """``RunStep.result_summary`` fits ``MAX_SUMMARY_CHARS``."""
    text = text.strip()
    return text if len(text) <= MAX_SUMMARY_CHARS else text[: MAX_SUMMARY_CHARS - 1] + "…"


@dataclass(frozen=True, slots=True)
class StepSlot:
    """Where a graph step lives: its kind, phase, key parts and sequence."""

    kind: StepKind
    phase_key: str
    sequence: int
    key_parts: tuple[str | int, ...] = ()
    participant_key: str | None = None
    participant_version: int | None = None

    def idempotency_key(self, run_id: EntityId) -> str:
        return phase_idempotency_key(
            run_id, phase_key=self.phase_key, kind=self.kind, parts=self.key_parts
        )


def convene_slot(phase_index: int, phase_key: str) -> StepSlot:
    """Slot of a phase convocation: an ``ORCHESTRATION`` step keyed
    ``"{run_id}:{phase_key}:orchestration:convene"`` (no DDL: the kind exists since v4_0001)."""
    return StepSlot(
        kind=StepKind.ORCHESTRATION,
        phase_key=phase_key,
        sequence=convene_sequence(phase_index),
        key_parts=(CONVENE_KEY_PART,),
    )


def gate_question_slot(phase_index: int, phase_key: str) -> StepSlot:
    """Slot of a gate question: an ``ORCHESTRATION`` step keyed
    ``"{run_id}:{phase_key}:orchestration:gate_question"`` (no DDL, as the convocation)."""
    return StepSlot(
        kind=StepKind.ORCHESTRATION,
        phase_key=phase_key,
        sequence=gate_question_sequence(phase_index),
        key_parts=(GATE_QUESTION_KEY_PART,),
    )


def deliverable_slot(phase_count: int) -> StepSlot:
    """Slot of the run deliverable (DLV-07): key ``"{run_id}:__deliverable__:deliverable"``."""
    return StepSlot(
        kind=StepKind.DELIVERABLE,
        phase_key=DELIVERABLE_PHASE_KEY,
        sequence=deliverable_sequence(phase_count),
    )


@dataclass(frozen=True, slots=True)
class Begun:
    """Outcome of :meth:`PhaseSteps.begin`.

    ``cached`` is the artifact content of a step already ``SUCCEEDED`` (nothing to run);
    ``exhausted`` marks a step left ``RUNNING`` too many times (fail-soft without a call).
    """

    step: RunStep
    cached: JsonObject | None = None
    exhausted: bool = False


@dataclass(frozen=True, slots=True)
class StepsSettings:
    max_step_attempts: int
    event_stream_ttl: timedelta


class PhaseSteps:
    def __init__(
        self,
        *,
        uow_factory: UnitOfWorkFactory[OrchestrationUnitOfWork],
        events: RunEventPublisher,
        clock: Clock,
        ids: IdGenerator,
        settings: StepsSettings,
    ) -> None:
        if settings.max_step_attempts < 1:
            raise ValueError("max_step_attempts must be >= 1")
        self._uow_factory = uow_factory
        self._events = events
        self._clock = clock
        self._ids = ids
        self._settings = settings

    # --- reads ------------------------------------------------------------------------------

    async def running_run(self, run_id: EntityId) -> Run:
        """The run, or ``RunStopped`` when it is gone or not ``RUNNING``."""
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
        if run is None or run.status is not RunStatus.RUNNING:
            raise RunStopped(run.status if run else None, RUN_NOT_RUNNING)
        return run

    async def history(
        self, run_id: EntityId
    ) -> tuple[Run | None, list[RunStep], dict[EntityId, JsonObject], dict[str, str]]:
        """The run, every step, the artifact content of each step that has one and the gate
        adjustments the user approved, by phase key (HITL-05)."""
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
            if run is None:
                return None, [], {}, {}
            steps = await uow.steps.list_for_run(run_id)
            contents: dict[EntityId, JsonObject] = {}
            for step in steps:
                if step.artifact_id is not None:
                    artifact = await uow.artifacts.get(step.artifact_id)
                    if artifact is not None:
                        contents[step.id] = artifact.content
            requests = await uow.human_requests.list_for_run(run_id)
            return run, steps, contents, gate_adjustments(steps, requests)

    async def contexts_for(self, run_id: EntityId, phase_index: int) -> list[str]:
        """The texts of the contexts the user accepted that hold for the phase ``phase_index``
        (``since_phase <= phase_index``), in the order they were accepted (CTX-16, AD-22).
        ``phase_index = len(phases)`` is the deliverable: every accepted context. Read fresh
        by each node, so a context accepted mid-run reaches the next phase of this worker."""
        async with self._uow_factory() as uow:
            contexts = await uow.contexts.list_accepted(run_id, up_to_phase=phase_index)
        return [context.text for context in contexts]

    async def find(
        self, run_id: EntityId, slot: StepSlot
    ) -> tuple[RunStep | None, JsonObject | None]:
        """The step of ``slot`` and, when it succeeded, its artifact content."""
        async with self._uow_factory() as uow:
            step = await uow.steps.get_by_idempotency_key(slot.idempotency_key(run_id))
            if step is None or step.status is not StepStatus.SUCCEEDED or step.artifact_id is None:
                return step, None
            artifact = await uow.artifacts.get(step.artifact_id)
            return step, artifact.content if artifact is not None else None

    # --- rewind -----------------------------------------------------------------------------

    async def apply_rewind(
        self, run_id: EntityId, *, owner: str, phase_keys: Sequence[str]
    ) -> int | None:
        """Apply a pending rewind (CTX-09, AD-19), under the lease: keep the document of every
        closed phase from ``rewind_from_phase`` (K) on as a superseded version (VER-01), then
        delete the steps of those phases and the deliverable's (the cascade takes their
        artifacts and gate requests) and move the run back to K. The redone phase becomes the
        next version. ``phase_keys`` are the plan's phase keys in order. Returns K, or ``None``
        when no rewind was pending."""
        applied: list[tuple[int, int, int]] = []

        async def body(uow: OrchestrationUnitOfWork) -> None:
            applied.clear()
            run = await self._running(uow, run_id)
            from_phase = run.rewind_from_phase
            if from_phase is None:
                return
            now = self._clock.now()
            archived = await self._archive_phases(uow, run_id, phase_keys[from_phase:], now=now)
            keys = [*phase_keys[from_phase:], DELIVERABLE_PHASE_KEY]
            deleted = await uow.steps.delete_for_phases(run_id, keys)
            run.apply_rewind(now=now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            applied.append((from_phase, deleted, archived))

        await self._transact(body)
        if not applied:
            return None
        [(from_phase, deleted, archived)] = applied
        logger.info(
            "run_rewind_applied",
            extra={
                "from_phase": from_phase,
                "deleted_steps": deleted,
                "archived_versions": archived,
            },
        )
        return from_phase

    @staticmethod
    async def _archive_phases(
        uow: OrchestrationUnitOfWork, run_id: EntityId, keys: Sequence[str], *, now: datetime
    ) -> int:
        """Copy the ``PHASE`` artifact of each closed phase of ``keys`` to its next superseded
        version (VER-01); a phase that did not close has no document and is skipped."""
        wanted = set(keys)
        archived = 0
        for step in await uow.steps.list_for_run(run_id):
            if (
                step.kind is not StepKind.PHASE
                or step.status is not StepStatus.SUCCEEDED
                or step.workflow_step_key not in wanted
                or step.artifact_id is None
            ):
                continue
            artifact = await uow.artifacts.get(step.artifact_id)
            if artifact is None:
                continue
            await uow.phase_versions.archive(
                run_id,
                step.workflow_step_key,
                artifact.content,
                created_at=step.finished_at or step.started_at,
                superseded_at=now,
            )
            archived += 1
        return archived

    # --- begin ------------------------------------------------------------------------------

    async def begin(
        self, run_id: EntityId, *, owner: str, slot: StepSlot, prompt_version: str | None = None
    ) -> Begun:
        started: list[RunStep] = []

        async def body(uow: OrchestrationUnitOfWork) -> Begun:
            started.clear()
            run = await self._running(uow, run_id)
            now = self._clock.now()
            step = await uow.steps.get_by_idempotency_key(slot.idempotency_key(run_id))
            if step is not None and step.is_finished:
                content = await self._content(uow, step)
                return Begun(step=step, cached=content)
            if step is not None:
                if attempts_exhausted(step, max_attempts=self._settings.max_step_attempts):
                    return Begun(step=step, exhausted=True)
                step.retry(now=now)
                await uow.steps.save(step)
            else:
                step = RunStep.begin_phase_scoped(
                    step_id=self._ids.new_id(),
                    run_id=run_id,
                    sequence=slot.sequence,
                    kind=slot.kind,
                    phase_key=slot.phase_key,
                    now=now,
                    key_parts=slot.key_parts,
                    prompt_version=prompt_version,
                    participant_key=slot.participant_key,
                    participant_version=slot.participant_version,
                )
                await uow.steps.add(step)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            started.append(step)
            return Begun(step=step)

        begun = await self._transact(body)
        for step in started:
            await self._publish(run_id, RunEventType.STEP_STARTED, step_data(step))
        return begun

    # --- before each model call -------------------------------------------------------------

    async def guard(
        self,
        run_id: EntityId,
        *,
        owner: str,
        slot: StepSlot,
        in_flight: Usage,
        enforce_limits: bool = True,
    ) -> None:
        """Cancellation (LG-04) and run limits (LG-05) before one model call.

        ``in_flight`` is the usage this unit already spent and has not persisted (earlier
        tool rounds), so a limit is honored per call, not per step. ``enforce_limits=False``
        keeps only the cancellation: the deliverable runs to the end once the phases are
        done (its calls are a fixed number, and cutting it threw the whole session away).
        """
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
            steps = await uow.steps.list_for_run(run_id) if run is not None else []
        if run is None or run.status is not RunStatus.RUNNING:
            await self._close_if_terminal(run, run_id, slot)
            raise RunStopped(run.status if run else None, RUN_NOT_RUNNING)
        if not enforce_limits:
            return
        finished = sum(1 for step in steps if step.is_finished)
        projected = replace(run, usage=run.usage + in_flight)
        reason = check_limits(projected, steps_executed=finished)
        if reason is not None:
            await self.fail_run(
                run_id, owner=owner, reason=reason, message=f"limit reached: {reason}"
            )
            raise RunStopped(RunStatus.FAILED, str(reason))

    # --- finishing --------------------------------------------------------------------------

    async def record_usage(
        self,
        run_id: EntityId,
        *,
        owner: str,
        slot: StepSlot,
        usage: Usage,
        prompt_version: str | None,
    ) -> None:
        """Account a model call on a step that stays ``RUNNING`` (the ``PHASE`` step between
        the consolidation and :meth:`succeed`)."""

        async def body(uow: OrchestrationUnitOfWork) -> bool:
            run = await uow.runs.get(run_id)
            step = await uow.steps.get_by_idempotency_key(slot.idempotency_key(run_id))
            if run is None or run.status is not RunStatus.RUNNING or step is None:
                return False
            now = self._clock.now()
            if step.status is StepStatus.RUNNING:
                step.usage = step.usage + usage
                if prompt_version:
                    step.prompt_version = prompt_version
                await uow.steps.save(step)
            run.add_usage(usage, now=now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            return True

        if not await self._transact(body):
            await self._stopped(run_id, slot)

    async def succeed(
        self,
        run_id: EntityId,
        *,
        owner: str,
        slot: StepSlot,
        content: JsonObject,
        summary: str,
        usage: Usage,
        prompt_version: str | None,
        advance_total: int | None = None,
        expected_index: int | None = None,
        citations: tuple[str, ...] = (),
        pause_question: str | None = None,
    ) -> bool:
        """Finish the step of ``slot`` as ``SUCCEEDED`` with ``content`` as its artifact.

        The step is created when missing (a ``PHASE`` with no model call). ``advance_total``
        also advances the run past the phase (``expected_index`` guards a double advance).
        ``citations`` goes to ``orch_run_step.citations`` (a LENS records its citable refs,
        IN-02). ``pause_question`` (a phase that pauses, HITL-02) opens a human request on this
        step and moves the run to ``WAITING_HUMAN`` in the same transaction, so the run never
        moves past the phase without waiting. Returns ``False`` when the step had already
        succeeded (idempotent no-op).
        """
        events: list[tuple[RunEventType, JsonObject]] = []
        final: list[Run] = []

        async def body(uow: OrchestrationUnitOfWork) -> bool | None:
            events.clear()
            final.clear()
            run = await uow.runs.get(run_id)
            if run is None or run.status is not RunStatus.RUNNING:
                return None
            now = self._clock.now()
            step = await uow.steps.get_by_idempotency_key(slot.idempotency_key(run_id))
            if step is not None and step.is_finished:
                return False
            if expected_index is not None and run.current_step_index != expected_index:
                raise ValidationError(
                    f"phase {slot.phase_key} is not the current phase of run {run_id}"
                )
            if step is None:
                step = RunStep.begin_phase_scoped(
                    step_id=self._ids.new_id(),
                    run_id=run_id,
                    sequence=slot.sequence,
                    kind=slot.kind,
                    phase_key=slot.phase_key,
                    now=now,
                    key_parts=slot.key_parts,
                    participant_key=slot.participant_key,
                    participant_version=slot.participant_version,
                )
                await uow.steps.add(step)
            if prompt_version:
                step.prompt_version = prompt_version
            artifact = Artifact.create(
                artifact_id=self._ids.new_id(),
                run_id=run_id,
                step_id=step.id,
                content=content,
                now=now,
            )
            await uow.artifacts.put(artifact)
            step.succeed_with_artifact(
                summary=clip_summary(summary),
                artifact_id=artifact.id,
                usage=step.usage + usage,
                now=now,
                citations=citations,
            )
            await uow.steps.save(step)
            run.add_usage(usage, now=now)
            if advance_total is not None:
                run.advance_step(total_steps=advance_total, now=now)
            pause: HumanRequest | None = None
            if pause_question and run.status is RunStatus.RUNNING:
                pause = HumanRequest.open(
                    request_id=self._ids.new_id(),
                    run_id=run_id,
                    step_id=step.id,
                    question=pause_question,
                    now=now,
                )
                await uow.human_requests.add(pause)
                run.wait_for_human(now=now)
            await _expire_open_if_terminal(uow, run, now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            events.append((RunEventType.STEP_COMPLETED, step_data(step)))
            if pause is not None:
                events.append(
                    (
                        RunEventType.HUMAN_REQUESTED,
                        {"request_id": str(pause.id), "step_sequence": step.sequence},
                    )
                )
            final.append(run)
            return True

        done = await self._transact(body)
        if done is None:
            await self._stopped(run_id, slot)
            return False
        for run in final:
            await self._after_commit(run, events)
        return done

    async def advance(
        self, run_id: EntityId, *, owner: str, total_steps: int, expected_index: int
    ) -> None:
        """Move the run past a phase without artifact (``PhaseRoute.SKIP``)."""
        final: list[Run] = []

        async def body(uow: OrchestrationUnitOfWork) -> bool:
            final.clear()
            run = await self._running(uow, run_id)
            if run.current_step_index != expected_index:
                return False
            now = self._clock.now()
            run.advance_step(total_steps=total_steps, now=now)
            await _expire_open_if_terminal(uow, run, now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            final.append(run)
            return True

        await self._transact(body)
        for run in final:
            await self._after_commit(run, [])

    async def complete(self, run_id: EntityId, *, owner: str) -> None:
        """``RUNNING`` → ``COMPLETED``; a run already ``COMPLETED`` is left as is."""
        final: list[Run] = []

        async def body(uow: OrchestrationUnitOfWork) -> RunStatus | None:
            final.clear()
            run = await uow.runs.get(run_id)
            if run is None or run.status is not RunStatus.RUNNING:
                return run.status if run is not None else None
            now = self._clock.now()
            run.complete(now=now)
            await _expire_open_if_terminal(uow, run, now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            final.append(run)
            return RunStatus.COMPLETED

        status = await self._transact(body)
        if status is not RunStatus.COMPLETED:
            raise RunStopped(status, RUN_NOT_RUNNING)
        for run in final:
            await self._after_commit(run, [])

    async def fail_run(
        self, run_id: EntityId, *, owner: str, reason: FailureReason | str, message: str
    ) -> None:
        """Fail the run and every step left ``RUNNING`` (same as the ``RunEngine``)."""
        events: list[tuple[RunEventType, JsonObject]] = []
        final: list[Run] = []

        async def body(uow: OrchestrationUnitOfWork) -> None:
            events.clear()
            final.clear()
            run = await uow.runs.get(run_id)
            if run is None or run.status is not RunStatus.RUNNING:
                return
            now = self._clock.now()
            for step in await uow.steps.list_for_run(run_id):
                if not step.is_finished:
                    step.fail(str(reason), message, usage=step.usage, now=now)
                    await uow.steps.save(step)
                    events.append((RunEventType.STEP_FAILED, step_data(step)))
            run.fail(reason, message, now=now)
            await _expire_open_if_terminal(uow, run, now)
            await uow.runs.save(run, owner=owner)
            await uow.commit()
            final.append(run)

        await self._transact(body)
        logger.warning("run_failed", extra={"reason": str(reason)})
        for run in final:
            await self._after_commit(run, events)

    async def publish_started(self, run_id: EntityId, data: JsonObject) -> None:
        await self._publish(run_id, RunEventType.RUN_STARTED, data)

    async def publish_decision(self, run_id: EntityId, data: JsonObject) -> None:
        """``decision.made`` after a phase convocation is committed (CONV-17). ``data`` must be
        the public view of the convocation: never the rationale."""
        await self._publish(run_id, RunEventType.DECISION_MADE, data)

    # --- helpers ----------------------------------------------------------------------------

    async def _transact[T](self, body: Callable[[OrchestrationUnitOfWork], Awaitable[T]]) -> T:
        for _ in range(_MAX_TX_RETRIES - 1):
            try:
                async with self._uow_factory() as uow:
                    return await body(uow)
            except ConcurrentModificationError:
                logger.info("run_changed_concurrently")
        async with self._uow_factory() as uow:
            return await body(uow)

    @staticmethod
    async def _running(uow: OrchestrationUnitOfWork, run_id: EntityId) -> Run:
        run = await uow.runs.get(run_id)
        if run is None or run.status is not RunStatus.RUNNING:
            raise RunStopped(run.status if run else None, RUN_NOT_RUNNING)
        return run

    @staticmethod
    async def _content(uow: OrchestrationUnitOfWork, step: RunStep) -> JsonObject | None:
        if step.status is not StepStatus.SUCCEEDED or step.artifact_id is None:
            return None
        artifact = await uow.artifacts.get(step.artifact_id)
        return artifact.content if artifact is not None else None

    async def _stopped(self, run_id: EntityId, slot: StepSlot) -> None:
        """The result in flight is discarded: close the step if the run ended, then stop."""
        async with self._uow_factory() as uow:
            run = await uow.runs.get(run_id)
        await self._close_if_terminal(run, run_id, slot)
        raise RunStopped(run.status if run else None, RUN_NOT_RUNNING)

    async def _close_if_terminal(self, run: Run | None, run_id: EntityId, slot: StepSlot) -> None:
        """A step left ``RUNNING`` by a run that ended (cancelled) is closed; a run requeued by
        lease recovery keeps it ``RUNNING`` for the next worker to retry."""
        if run is None or not run.is_terminal:
            return
        async with self._uow_factory() as uow:
            step = await uow.steps.get_by_idempotency_key(slot.idempotency_key(run_id))
            if step is None or step.is_finished:
                return
            step.fail(RUN_NOT_RUNNING, "run left RUNNING", usage=step.usage, now=self._clock.now())
            await uow.steps.save(step)
            await uow.commit()

    async def _after_commit(self, run: Run, events: list[tuple[RunEventType, JsonObject]]) -> None:
        for event_type, data in events:
            await self._publish(run.id, event_type, data)
        terminal_event = {
            RunStatus.COMPLETED: RunEventType.RUN_COMPLETED,
            RunStatus.FAILED: RunEventType.RUN_FAILED,
        }.get(run.status)
        if terminal_event is None:
            return
        terminal_data: JsonObject = {"status": str(run.status)}
        if run.error is not None:
            terminal_data["reason"] = run.error.reason
        await self._publish(run.id, terminal_event, terminal_data)
        try:
            await self._events.expire(run.id, after=self._settings.event_stream_ttl)
        except Exception:
            logger.warning("run_event_expire_failed", exc_info=True)

    async def _publish(self, run_id: EntityId, event_type: RunEventType, data: JsonObject) -> None:
        try:
            await self._events.publish(run_id, event_type, data, timestamp=self._clock.now())
        except Exception:
            logger.warning("run_event_publish_failed", exc_info=True)


async def _expire_open_if_terminal(uow: OrchestrationUnitOfWork, run: Run, now: datetime) -> None:
    """A run the engine just ended (completed or failed) closes every context card still open,
    in the same commit as the terminal status (AD-23)."""
    if run.is_terminal:
        await uow.contexts.expire_open(run.id, now=now)


def gate_adjustments(steps: Sequence[RunStep], requests: Sequence[HumanRequest]) -> dict[str, str]:
    """The approved gate adjustments by phase key: the answered requests opened on a ``PHASE``
    step (a plain approval adds nothing, :func:`gate_adjustment`)."""
    phases = {step.id: step.workflow_step_key for step in steps if step.kind is StepKind.PHASE}
    adjustments: dict[str, str] = {}
    for request in requests:
        key = phases.get(request.step_id)
        if key is None or request.status is not HumanRequestStatus.ANSWERED:
            continue
        adjustment = gate_adjustment(request.answer)
        if adjustment is not None:
            adjustments[key] = adjustment
    return adjustments


def step_data(step: RunStep) -> JsonObject:
    """Event payload of a step (same shape as the ``RunEngine`` one; never prompts/models)."""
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
    if step.error is not None:
        data["reason"] = step.error.reason
    return data
