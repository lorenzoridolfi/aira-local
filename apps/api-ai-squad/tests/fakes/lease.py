"""In-memory ``RunLeaseManager`` acting directly on the committed state (each call is atomic)."""

from datetime import timedelta

from app.modules.orchestration.domain.run import IN_PROGRESS_STATUSES, Run, RunStatus
from app.shared.domain.clock import Clock
from app.shared.domain.ids import EntityId

from .orchestration_store import OrchestrationState

_IN_PROGRESS = IN_PROGRESS_STATUSES


class InMemoryLeaseManager:
    def __init__(self, state: OrchestrationState, clock: Clock) -> None:
        self._state = state
        self._clock = clock
        self.recovered: list[EntityId] = []

    async def claim(self, *, owner: str, limit: int, ttl: timedelta) -> list[EntityId]:
        queued = sorted(
            (run for run in self._state.runs.values() if self._takeable(run)),
            key=lambda run: (run.created_at, run.id),
        )[:limit]
        for run in queued:
            self._start(run, owner, ttl)
        return [run.id for run in queued]

    async def acquire(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        run = self._state.runs.get(run_id)
        if run is None:
            return False
        if self._takeable(run):
            self._start(run, owner, ttl)
            return True
        if run.status is RunStatus.RUNNING and run.lease_owner == owner:
            run.lease_expires_at = self._clock.now() + ttl
            return True
        return False

    async def renew(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        run = self._state.runs.get(run_id)
        if run is None or run.status is not RunStatus.RUNNING or run.lease_owner != owner:
            return False
        run.lease_expires_at = self._clock.now() + ttl
        return True

    async def release(self, run_id: EntityId, *, owner: str) -> None:
        run = self._state.runs.get(run_id)
        if run is None or run.lease_owner != owner:
            return
        if run.status in (RunStatus.RUNNING, RunStatus.REWINDING):  # as Postgres (AD-18)
            run.requeue(now=self._clock.now())
            run.version += 1
        else:
            run.lease_owner = None
            run.lease_expires_at = None
            if run.status is RunStatus.PAUSED:  # as the Postgres release: bump (AD-2)
                run.version += 1
                run.updated_at = self._clock.now()

    async def recover_expired(self) -> list[EntityId]:
        now = self._clock.now()
        expired = [
            run
            for run in self._state.runs.values()
            if run.status in (RunStatus.RUNNING, RunStatus.REWINDING)
            and run.lease_expires_at is not None
            and run.lease_expires_at < now
        ]
        for run in expired:
            run.requeue(now=now)
            run.version += 1
        ids = [run.id for run in expired]
        self.recovered.extend(ids)
        return ids

    def _takeable(self, run: Run) -> bool:
        """FILA: the head of its tenant's queue, and the tenant has nothing in progress."""
        if run.status is not RunStatus.QUEUED:
            return False
        same_tenant = [
            other for other in self._state.runs.values() if other.tenant_id == run.tenant_id
        ]
        if any(other.status in _IN_PROGRESS for other in same_tenant):
            return False
        return not any(
            other.status is RunStatus.QUEUED
            and (other.created_at, other.id) < (run.created_at, run.id)
            for other in same_tenant
        )

    def _start(self, run: Run, owner: str, ttl: timedelta) -> None:
        now = self._clock.now()
        run.start(owner=owner, lease_expires_at=now + ttl, now=now)
        run.version += 1
