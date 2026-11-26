"""In-memory persistence of the orchestration module with real unit-of-work semantics.

``OrchestrationState`` plays the database. A unit of work reads from a snapshot taken when it
opens and applies its writes to the shared state only on ``commit()``; leaving the block
without committing discards them. Run writes check ``version`` and ``lease_owner`` against
the committed state, like the SQL adapter does.
"""

import copy
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from types import TracebackType
from typing import Self
from uuid import UUID

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.chat import ChatMessage
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_version import PhaseVersion
from app.modules.orchestration.domain.run import (
    ACTIVE_STATUSES,
    IN_PROGRESS_STATUSES,
    Run,
    RunStatus,
)
from app.modules.orchestration.domain.run_context import RunContext, RunContextStatus
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.application.pagination import CursorValue, Page, PageRequest, encode_cursor
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    LeaseLostError,
    NotFoundError,
)
from app.shared.domain.ids import EntityId


@dataclass
class OrchestrationState:
    runs: dict[UUID, Run] = field(default_factory=dict)
    steps: dict[UUID, RunStep] = field(default_factory=dict)
    artifacts: dict[UUID, Artifact] = field(default_factory=dict)
    human_requests: dict[UUID, HumanRequest] = field(default_factory=dict)
    #: ``orch_chat`` rows: ``(run_id, ordinal) -> message``.
    chats: dict[tuple[UUID, int], ChatMessage] = field(default_factory=dict)
    #: ``orch_run_context`` rows (AD-13).
    contexts: dict[UUID, RunContext] = field(default_factory=dict)
    #: ``orch_phase_version`` rows: ``(run_id, phase_key, version) -> version``.
    phase_versions: dict[tuple[UUID, str, int], PhaseVersion] = field(default_factory=dict)
    commits: int = 0


class _Tx:
    """Working copy of one unit of work."""

    def __init__(self, state: OrchestrationState) -> None:
        self.state = state
        self.snapshot = copy.deepcopy(state)
        self.run_writes: dict[UUID, tuple[Run, int]] = {}
        self.new_runs: dict[UUID, Run] = {}
        self.step_writes: dict[UUID, RunStep] = {}
        self.new_step_ids: set[UUID] = set()
        self.artifact_writes: dict[UUID, Artifact] = {}
        self.human_writes: dict[UUID, HumanRequest] = {}
        self.chat_writes: dict[tuple[UUID, int], ChatMessage] = {}
        self.context_writes: dict[UUID, RunContext] = {}
        self.version_writes: dict[tuple[UUID, str, int], PhaseVersion] = {}
        self.deleted_runs: set[UUID] = set()
        self.deleted_steps: set[UUID] = set()

    # reads see the snapshot plus this transaction's own writes
    def run(self, run_id: UUID) -> Run | None:
        if run_id in self.deleted_runs:
            return None
        if run_id in self.new_runs:
            return self.new_runs[run_id]
        if run_id in self.run_writes:
            return self.run_writes[run_id][0]
        return self.snapshot.runs.get(run_id)

    def all_runs(self) -> list[Run]:
        merged = dict(self.snapshot.runs)
        merged.update({rid: run for rid, (run, _) in self.run_writes.items()})
        merged.update(self.new_runs)
        return [run for rid, run in merged.items() if rid not in self.deleted_runs]

    def all_steps(self) -> list[RunStep]:
        merged = dict(self.snapshot.steps)
        merged.update(self.step_writes)
        return [
            step
            for step in merged.values()
            if step.run_id not in self.deleted_runs and step.id not in self.deleted_steps
        ]

    def all_humans(self) -> list[HumanRequest]:
        merged = dict(self.snapshot.human_requests)
        merged.update(self.human_writes)
        return [
            r
            for r in merged.values()
            if r.run_id not in self.deleted_runs and r.step_id not in self.deleted_steps
        ]

    def all_contexts(self) -> list[RunContext]:
        merged = dict(self.snapshot.contexts)
        merged.update(self.context_writes)
        return [c for c in merged.values() if c.run_id not in self.deleted_runs]

    def all_versions(self) -> list[PhaseVersion]:
        merged = dict(self.snapshot.phase_versions)
        merged.update(self.version_writes)
        return [v for v in merged.values() if v.run_id not in self.deleted_runs]

    def all_chats(self) -> dict[tuple[UUID, int], ChatMessage]:
        merged = dict(self.snapshot.chats)
        merged.update(self.chat_writes)
        return {key: m for key, m in merged.items() if key[0] not in self.deleted_runs}

    def commit(self) -> None:
        for run_id, (_, read_version) in self.run_writes.items():
            stored = self.state.runs.get(run_id)
            if stored is None or stored.version != read_version:
                raise ConcurrentModificationError(f"run {run_id} changed concurrently")
        for run_id in self.new_runs:
            if run_id in self.state.runs:
                raise ConflictError(f"run {run_id} already exists")
        # UNIQUE(run_id, sequence) and UNIQUE(idempotency_key) of ``orch_run_step``, checked
        # again at commit: two units of work may insert concurrently from the same snapshot.
        kept = [st for st in self.state.steps.values() if st.id not in self.deleted_steps]
        for step_id in self.new_step_ids:
            _check_step_unique(self.step_writes[step_id], kept)
        self._check_chats_and_deletes()
        for run_id, (run, _) in self.run_writes.items():
            stored = self.state.runs[run_id]
            new = copy.deepcopy(run)
            # PAUSED and REWINDING keep it until the worker lets go (AD-2, AD-18)
            if new.status in (RunStatus.RUNNING, RunStatus.PAUSED, RunStatus.REWINDING):
                new.lease_owner = stored.lease_owner
                new.lease_expires_at = stored.lease_expires_at
            else:
                new.lease_owner = None
                new.lease_expires_at = None
            self.state.runs[run_id] = new
        for run_id, run in self.new_runs.items():
            self.state.runs[run_id] = copy.deepcopy(run)
        for step_id, step in self.step_writes.items():
            self.state.steps[step_id] = copy.deepcopy(step)
        for artifact_id, artifact in self.artifact_writes.items():
            self.state.artifacts[artifact_id] = copy.deepcopy(artifact)
        for request_id, request in self.human_writes.items():
            self.state.human_requests[request_id] = copy.deepcopy(request)
        self._apply_chats_and_deletes()
        self.state.commits += 1

    def _check_chats_and_deletes(self) -> None:
        # UNIQUE(run_id, ordinal) of ``orch_chat``: two appends may allocate from one snapshot.
        for key in self.chat_writes:
            if key in self.state.chats:
                raise ConflictError(f"chat ordinal {key[1]} already used in run {key[0]}")
        for run_id in self.deleted_runs:
            if run_id not in self.state.runs:
                raise NotFoundError(f"run {run_id} not found")
        # UNIQUE(run_id, phase_key, version) of ``orch_phase_version``.
        for version_key in self.version_writes:
            if version_key in self.state.phase_versions:
                raise ConflictError(
                    f"phase {version_key[1]} version {version_key[2]} already archived"
                )

    def _apply_chats_and_deletes(self) -> None:
        self.state.chats.update(self.chat_writes)
        self.state.phase_versions.update(copy.deepcopy(self.version_writes))
        for context_id, context in self.context_writes.items():
            self.state.contexts[context_id] = copy.deepcopy(context)
        for step_id in self.deleted_steps:
            _cascade_delete_step(self.state, step_id)
        for run_id in self.deleted_runs:
            _cascade_delete(self.state, run_id)


def _cascade_delete(state: OrchestrationState, run_id: UUID) -> None:
    """``DELETE FROM orch_run`` with its ``ON DELETE CASCADE`` children."""
    state.runs.pop(run_id, None)
    for steps in (state.steps, state.artifacts, state.human_requests):
        for key in [k for k, row in steps.items() if row.run_id == run_id]:
            del steps[key]
    for chat_key in [k for k in state.chats if k[0] == run_id]:
        del state.chats[chat_key]
    for context_id in [k for k, c in state.contexts.items() if c.run_id == run_id]:
        del state.contexts[context_id]
    for version_key in [k for k in state.phase_versions if k[0] == run_id]:
        del state.phase_versions[version_key]


def _cascade_delete_step(state: OrchestrationState, step_id: UUID) -> None:
    """``DELETE FROM orch_run_step`` with its artifacts and gate requests (``CASCADE``)."""
    state.steps.pop(step_id, None)
    for rows in (state.artifacts, state.human_requests):
        for key in [k for k, row in rows.items() if row.step_id == step_id]:
            del rows[key]


def _check_step_unique(step: RunStep, others: Iterable[RunStep]) -> None:
    for other in others:
        if other.id == step.id:
            raise ConflictError(f"step {step.id} already exists")
        if other.idempotency_key == step.idempotency_key:
            raise ConflictError(f"step {step.idempotency_key} already exists")
        if other.run_id == step.run_id and other.sequence == step.sequence:
            raise ConflictError(f"step sequence {step.sequence} already used in run {step.run_id}")


class InMemoryRunRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def add(self, run: Run) -> None:
        if self._tx.run(run.id) is not None or run.id in self._tx.state.runs:
            raise ConflictError(f"run {run.id} already exists")
        if run.client_request_id is not None and any(
            other.client_request_id == run.client_request_id
            for other in [*self._tx.all_runs(), *self._tx.state.runs.values()]
        ):
            raise ConflictError(f"client_request_id {run.client_request_id} already used")
        self._tx.new_runs[run.id] = copy.deepcopy(run)

    async def get(self, run_id: EntityId) -> Run | None:
        found = self._tx.run(run_id)
        return copy.deepcopy(found) if found is not None else None

    async def get_by_client_request_id(self, client_request_id: str) -> Run | None:
        for run in self._tx.all_runs():
            if run.client_request_id == client_request_id:
                return copy.deepcopy(run)
        return None

    async def find_active_by_client_request_prefix(self, prefix: str) -> Run | None:
        active = [
            run
            for run in self._tx.all_runs()
            if run.status in ACTIVE_STATUSES
            and run.client_request_id is not None
            and run.client_request_id.startswith(prefix)
        ]
        if not active:
            return None
        return copy.deepcopy(max(active, key=lambda run: (run.created_at, run.id)))

    async def save(self, run: Run, *, owner: str | None) -> None:
        if run.id in self._tx.new_runs:
            self._tx.new_runs[run.id] = copy.deepcopy(run)
            return
        stored = self._tx.state.runs.get(run.id)
        if stored is None:
            raise NotFoundError(f"run {run.id} not found")
        pending = self._tx.run_writes.get(run.id)
        expected_version = pending[0].version if pending else stored.version
        if expected_version != run.version:
            raise ConcurrentModificationError(f"run {run.id} changed concurrently")
        if owner is not None and stored.lease_owner != owner:
            raise LeaseLostError(f"run {run.id} lease is not held by {owner}")
        read_version = pending[1] if pending else stored.version
        run.version += 1
        self._tx.run_writes[run.id] = (copy.deepcopy(run), read_version)

    async def list_for_tenant(
        self,
        *,
        tenant_id: str,
        page: PageRequest,
        status: RunStatus | None = None,
        workflow_key: str | None = None,
    ) -> Page[Run]:
        runs = [
            run
            for run in self._tx.all_runs()
            if run.tenant_id == tenant_id
            and (status is None or run.status is status)
            and (workflow_key is None or run.workflow_key == workflow_key)
        ]
        runs.sort(key=lambda run: run.id, reverse=True)
        position = page.position()
        if position is not None:
            last = UUID(str(position["id"]))
            runs = [run for run in runs if run.id < last]
        return _page(runs, page, lambda run: {"id": str(run.id)})

    async def list_queued_ids(self, *, limit: int) -> list[EntityId]:
        queued = sorted(
            (run for run in self._tx.all_runs() if run.status is RunStatus.QUEUED),
            key=lambda run: (run.created_at, run.id),
        )
        return [run.id for run in queued[:limit]]

    async def queue_positions(self, run_ids: Sequence[EntityId]) -> dict[EntityId, int]:
        runs = list(self._tx.all_runs())
        in_progress = IN_PROGRESS_STATUSES
        positions: dict[EntityId, int] = {}
        for run_id in run_ids:
            run = self._tx.run(run_id)
            if run is None or run.status is not RunStatus.QUEUED:
                continue
            positions[run_id] = sum(
                1
                for other in runs
                if other.tenant_id == run.tenant_id
                and (
                    other.status in in_progress
                    or (
                        other.status is RunStatus.QUEUED
                        and (other.created_at, other.id) < (run.created_at, run.id)
                    )
                )
            )
        return positions

    async def delete(self, run_id: EntityId) -> None:
        if self._tx.run(run_id) is None:
            raise NotFoundError(f"run {run_id} not found")
        self._tx.new_runs.pop(run_id, None)
        self._tx.run_writes.pop(run_id, None)
        self._tx.deleted_runs.add(run_id)


def _page[T](
    items: list[T], page: PageRequest, cursor_of: Callable[[T], dict[str, CursorValue]]
) -> Page[T]:
    chunk = items[: page.limit]
    next_cursor = encode_cursor(cursor_of(chunk[-1])) if len(items) > page.limit else None
    return Page(items=tuple(copy.deepcopy(chunk)), next_cursor=next_cursor)


class InMemoryRunStepRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def add(self, step: RunStep) -> None:
        committed = [
            st for st in self._tx.state.steps.values() if st.id not in self._tx.deleted_steps
        ]
        _check_step_unique(step, [*self._tx.all_steps(), *committed])
        self._tx.step_writes[step.id] = copy.deepcopy(step)
        self._tx.new_step_ids.add(step.id)

    async def save(self, step: RunStep) -> None:
        if step.id not in self._tx.step_writes and step.id not in self._tx.snapshot.steps:
            raise NotFoundError(f"step {step.id} not found")
        self._tx.step_writes[step.id] = copy.deepcopy(step)

    async def get(self, step_id: EntityId) -> RunStep | None:
        for step in self._tx.all_steps():
            if step.id == step_id:
                return copy.deepcopy(step)
        return None

    async def get_by_idempotency_key(self, idempotency_key: str) -> RunStep | None:
        for step in self._tx.all_steps():
            if step.idempotency_key == idempotency_key:
                return copy.deepcopy(step)
        return None

    async def list_for_run(self, run_id: EntityId) -> list[RunStep]:
        steps = sorted(
            (step for step in self._tx.all_steps() if step.run_id == run_id),
            key=lambda step: step.sequence,
        )
        return copy.deepcopy(steps)

    async def page_for_run(self, run_id: EntityId, page: PageRequest) -> Page[RunStep]:
        steps = await self.list_for_run(run_id)
        position = page.position()
        if position is not None:
            after = int(str(position["seq"]))
            steps = [step for step in steps if step.sequence > after]
        return _page(steps, page, lambda step: {"seq": step.sequence})

    async def list_for_phase(
        self, run_id: EntityId, *, workflow_step_key: str, kind: StepKind | None = None
    ) -> list[RunStep]:
        return [
            step
            for step in await self.list_for_run(run_id)
            if step.workflow_step_key == workflow_step_key and (kind is None or step.kind is kind)
        ]

    async def delete_for_phases(self, run_id: EntityId, keys: Sequence[str]) -> int:
        doomed = [
            step.id
            for step in self._tx.all_steps()
            if step.run_id == run_id and step.workflow_step_key in set(keys)
        ]
        for step_id in doomed:
            self._tx.step_writes.pop(step_id, None)
            self._tx.new_step_ids.discard(step_id)
            self._tx.deleted_steps.add(step_id)
        return len(doomed)


class InMemoryArtifactStore:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def put(self, artifact: Artifact) -> None:
        if artifact.id in self._tx.snapshot.artifacts or artifact.id in self._tx.artifact_writes:
            raise ConflictError(f"artifact {artifact.id} already exists")
        self._tx.artifact_writes[artifact.id] = copy.deepcopy(artifact)

    async def get(self, artifact_id: EntityId) -> Artifact | None:
        found = self._tx.artifact_writes.get(artifact_id) or self._tx.snapshot.artifacts.get(
            artifact_id
        )
        if found is None or found.step_id in self._tx.deleted_steps:
            return None
        return copy.deepcopy(found)


class InMemoryHumanRequestRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def add(self, request: HumanRequest) -> None:
        if any(other.id == request.id for other in self._tx.all_humans()):
            raise ConflictError(f"human request {request.id} already exists")
        self._tx.human_writes[request.id] = copy.deepcopy(request)

    async def save(self, request: HumanRequest) -> None:
        if not any(other.id == request.id for other in self._tx.all_humans()):
            raise NotFoundError(f"human request {request.id} not found")
        self._tx.human_writes[request.id] = copy.deepcopy(request)

    async def get(self, request_id: EntityId) -> HumanRequest | None:
        for request in self._tx.all_humans():
            if request.id == request_id:
                return copy.deepcopy(request)
        return None

    async def list_for_run(self, run_id: EntityId) -> list[HumanRequest]:
        requests = sorted(
            (r for r in self._tx.all_humans() if r.run_id == run_id),
            key=lambda r: (r.created_at, r.id),
        )
        return copy.deepcopy(requests)

    async def get_open_for_run(self, run_id: EntityId) -> HumanRequest | None:
        for request in await self.list_for_run(run_id):
            if request.status is HumanRequestStatus.OPEN:
                return request
        return None


class InMemoryChatRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def list_for_run(self, run_id: EntityId) -> list[ChatMessage]:
        rows = sorted((k[1], m) for k, m in self._tx.all_chats().items() if k[0] == run_id)
        return [message for _, message in rows]

    async def append(self, run_id: EntityId, messages: Sequence[ChatMessage]) -> None:
        used = [k[1] for k in self._tx.all_chats() if k[0] == run_id]
        first = max(used) + 1 if used else 0
        for offset, message in enumerate(messages):
            self._tx.chat_writes[(run_id, first + offset)] = message


class InMemoryRunContextRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def add(self, context: RunContext) -> None:
        if context.id in self._tx.state.contexts or any(
            other.id == context.id for other in self._tx.all_contexts()
        ):
            raise ConflictError(f"context {context.id} already exists")
        self._tx.context_writes[context.id] = copy.deepcopy(context)

    async def get_for_run(self, run_id: EntityId, context_id: EntityId) -> RunContext | None:
        for context in self._tx.all_contexts():
            if context.id == context_id and context.run_id == run_id:
                return copy.deepcopy(context)
        return None

    async def save(self, context: RunContext) -> None:
        if not any(other.id == context.id for other in self._tx.all_contexts()):
            raise NotFoundError(f"context {context.id} not found")
        self._tx.context_writes[context.id] = copy.deepcopy(context)

    async def list_accepted(self, run_id: EntityId, *, up_to_phase: int) -> list[RunContext]:
        accepted = [
            c
            for c in self._tx.all_contexts()
            if c.run_id == run_id
            and c.status is RunContextStatus.ACCEPTED
            and c.since_phase is not None
            and c.since_phase <= up_to_phase
        ]
        accepted.sort(key=lambda c: (c.accepted_at or c.created_at, c.id))
        return copy.deepcopy(accepted)

    async def expire_open(self, run_id: EntityId, *, now: datetime) -> int:
        open_ = [c for c in self._tx.all_contexts() if c.run_id == run_id and c.is_open]
        for context in open_:
            expired = copy.deepcopy(context)
            expired.expire(now=now)
            self._tx.context_writes[context.id] = expired
        return len(open_)


class InMemoryPhaseVersionRepository:
    def __init__(self, tx: _Tx) -> None:
        self._tx = tx

    async def archive(
        self,
        run_id: EntityId,
        phase_key: str,
        content: JsonObject,
        *,
        created_at: datetime,
        superseded_at: datetime,
    ) -> int:
        used = [
            v.version
            for v in self._tx.all_versions()
            if v.run_id == run_id and v.phase_key == phase_key
        ]
        version = max(used, default=0) + 1
        self._tx.version_writes[(run_id, phase_key, version)] = PhaseVersion(
            run_id=run_id,
            phase_key=phase_key,
            version=version,
            content=copy.deepcopy(content),
            created_at=created_at,
            superseded_at=superseded_at,
        )
        return version

    async def counts(self, run_id: EntityId) -> dict[str, int]:
        counts: dict[str, int] = {}
        for v in self._tx.all_versions():
            if v.run_id == run_id:
                counts[v.phase_key] = counts.get(v.phase_key, 0) + 1
        return counts

    async def list_for_phase(self, run_id: EntityId, phase_key: str) -> list[PhaseVersion]:
        found = [
            v for v in self._tx.all_versions() if v.run_id == run_id and v.phase_key == phase_key
        ]
        return copy.deepcopy(sorted(found, key=lambda v: -v.version))


class InMemoryUnitOfWork:
    """One use of the unit of work. Build a fresh one per transaction via the factory."""

    runs: InMemoryRunRepository
    steps: InMemoryRunStepRepository
    artifacts: InMemoryArtifactStore
    human_requests: InMemoryHumanRequestRepository
    chats: InMemoryChatRepository
    contexts: InMemoryRunContextRepository
    phase_versions: InMemoryPhaseVersionRepository

    def __init__(self, state: OrchestrationState) -> None:
        self._state = state
        self._tx: _Tx | None = None

    async def __aenter__(self) -> Self:
        self._tx = _Tx(self._state)
        self.runs = InMemoryRunRepository(self._tx)
        self.steps = InMemoryRunStepRepository(self._tx)
        self.artifacts = InMemoryArtifactStore(self._tx)
        self.human_requests = InMemoryHumanRequestRepository(self._tx)
        self.chats = InMemoryChatRepository(self._tx)
        self.contexts = InMemoryRunContextRepository(self._tx)
        self.phase_versions = InMemoryPhaseVersionRepository(self._tx)
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        self._tx = None

    async def commit(self) -> None:
        if self._tx is None:
            raise RuntimeError("unit of work is not open")
        self._tx.commit()
        self._tx = _Tx(self._state)
        self.runs = InMemoryRunRepository(self._tx)
        self.steps = InMemoryRunStepRepository(self._tx)
        self.artifacts = InMemoryArtifactStore(self._tx)
        self.human_requests = InMemoryHumanRequestRepository(self._tx)
        self.chats = InMemoryChatRepository(self._tx)
        self.contexts = InMemoryRunContextRepository(self._tx)
        self.phase_versions = InMemoryPhaseVersionRepository(self._tx)

    async def rollback(self) -> None:
        if self._tx is not None:
            self._tx = _Tx(self._state)
            self.runs = InMemoryRunRepository(self._tx)
            self.steps = InMemoryRunStepRepository(self._tx)
            self.artifacts = InMemoryArtifactStore(self._tx)
            self.human_requests = InMemoryHumanRequestRepository(self._tx)
            self.chats = InMemoryChatRepository(self._tx)
            self.contexts = InMemoryRunContextRepository(self._tx)
            self.phase_versions = InMemoryPhaseVersionRepository(self._tx)


class InMemoryUnitOfWorkFactory:
    def __init__(self, state: OrchestrationState | None = None) -> None:
        self.state = state if state is not None else OrchestrationState()

    def __call__(self) -> InMemoryUnitOfWork:
        return InMemoryUnitOfWork(self.state)
