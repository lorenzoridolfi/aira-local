"""SQLAlchemy repositories of the execution state (runs, steps, artifacts, human requests).

Statements are Core statements on the ``orch_*`` tables, executed on the unit of work's
session; nothing is visible to others before ``commit()``. Behaviour mirrors the in-memory
fakes in ``tests/fakes/orchestration_store.py``, which are the executable specification.

Run writes are fenced (FONTE §8 and §11): ``UPDATE ... WHERE id = :id AND version = :read``
plus ``AND lease_owner = :owner`` for engine writes. The row lock taken by the UPDATE lasts
until commit, so a concurrent writer waits and then finds the version moved.
"""

from collections.abc import Sequence
from typing import Any, cast
from uuid import UUID

from sqlalchemy import Table, column, delete, func, insert, or_, select, table, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest, HumanRequestStatus
from app.modules.orchestration.domain.run import (
    ACTIVE_STATUSES,
    IN_PROGRESS_STATUSES,
    Run,
    RunStatus,
)
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.application.pagination import Page, PageRequest, encode_cursor
from app.shared.domain.errors import (
    ConcurrentModificationError,
    LeaseLostError,
    NotFoundError,
    ValidationError,
)
from app.shared.domain.ids import EntityId
from app.shared.infrastructure.db.base import AI_CREW_SCHEMA
from app.shared.infrastructure.db.unit_of_work import conflict_on_duplicate

from .mappers import (
    artifact_from_row,
    artifact_values,
    human_from_row,
    human_values,
    run_from_row,
    run_values,
    step_from_row,
    step_values,
)
from .own_models import ArtifactModel, HumanRequestModel, RunModel, RunStepModel

RUNS = cast(Table, RunModel.__table__)
STEPS = cast(Table, RunStepModel.__table__)
ARTIFACTS = cast(Table, ArtifactModel.__table__)
# Statuses that keep the worker's lease on save: a paused or rewinding run keeps it until the
# worker that has not stopped yet lets go (AD-2, AD-18).
_LEASE_KEEPING = frozenset({RunStatus.RUNNING, RunStatus.PAUSED, RunStatus.REWINDING})
HUMAN_REQUESTS = cast(Table, HumanRequestModel.__table__)
# Read-only view of ``ai_crew.squad_version``: ``orch_run.squad_id`` is derived from the
# version the run executes (the domain only knows ``workflow_id`` = squad_version.id).
SQUAD_VERSION = table("squad_version", column("id"), column("squad_id"), schema=AI_CREW_SCHEMA)


def _uuid_from_cursor(value: object) -> UUID:
    try:
        return UUID(str(value))
    except ValueError:
        raise ValidationError("invalid cursor") from None


def _int_from_cursor(value: object) -> int:
    try:
        return int(str(value))
    except ValueError:
        raise ValidationError("invalid cursor") from None


class SqlAlchemyRunRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session
        # Runs inserted by this unit of work: like the fake, saving them again before the
        # first commit neither checks nor bumps ``version``.
        self._added: set[UUID] = set()

    async def add(self, run: Run) -> None:
        squad_id = (
            select(SQUAD_VERSION.c.squad_id)
            .where(SQUAD_VERSION.c.id == run.workflow_id)
            .scalar_subquery()
        )
        values = run_values(run) | {
            "id": run.id,
            "squad_id": squad_id,
            "version": run.version,
            "lease_owner": run.lease_owner,
            "lease_expires_at": run.lease_expires_at,
        }
        async with conflict_on_duplicate(self._session, f"run {run.id} already exists"):
            await self._session.execute(insert(RUNS).values(values))
        self._added.add(run.id)

    async def get(self, run_id: EntityId) -> Run | None:
        row = (await self._session.execute(select(RUNS).where(RUNS.c.id == run_id))).first()
        return run_from_row(row._mapping) if row is not None else None

    async def get_by_client_request_id(self, client_request_id: str) -> Run | None:
        statement = select(RUNS).where(RUNS.c.client_request_id == client_request_id)
        row = (await self._session.execute(statement)).first()
        return run_from_row(row._mapping) if row is not None else None

    async def find_active_by_client_request_prefix(self, prefix: str) -> Run | None:
        statement = (
            select(RUNS)
            .where(
                RUNS.c.client_request_id.startswith(prefix, autoescape=True),
                RUNS.c.status.in_([status.value for status in ACTIVE_STATUSES]),
            )
            .order_by(RUNS.c.created_at.desc(), RUNS.c.id.desc())
            .limit(1)
        )
        row = (await self._session.execute(statement)).first()
        return run_from_row(row._mapping) if row is not None else None

    async def save(self, run: Run, *, owner: str | None) -> None:
        values = run_values(run)
        # A paused or rewinding run keeps the lease of the worker that has not stopped yet (AD-2
        # and AD-18 of spec ``api-ai-squad-v4-pausar-sessao``); that worker clears it on
        # ``release``.
        if run.status not in _LEASE_KEEPING:
            values |= {"lease_owner": None, "lease_expires_at": None}

        if run.id in self._added:
            statement = update(RUNS).where(RUNS.c.id == run.id).values(values)
            await self._session.execute(statement)
            return

        conditions = [RUNS.c.id == run.id, RUNS.c.version == run.version]
        if owner is not None:
            conditions.append(RUNS.c.lease_owner == owner)
        statement = (
            update(RUNS)
            .where(*conditions)
            .values(values | {"version": RUNS.c.version + 1})
            .returning(RUNS.c.version)
        )
        new_version = (await self._session.execute(statement)).scalar_one_or_none()
        if new_version is None:
            await self._raise_write_rejected(run, owner)
        run.version = int(cast(int, new_version))

    async def _raise_write_rejected(self, run: Run, owner: str | None) -> None:
        statement = select(RUNS.c.version, RUNS.c.lease_owner).where(RUNS.c.id == run.id)
        row = (await self._session.execute(statement)).first()
        if row is None:
            raise NotFoundError(f"run {run.id} not found")
        if row.version != run.version:
            raise ConcurrentModificationError(f"run {run.id} changed concurrently")
        raise LeaseLostError(f"run {run.id} lease is not held by {owner}")

    async def list_for_tenant(
        self,
        *,
        tenant_id: str,
        page: PageRequest,
        status: RunStatus | None = None,
        workflow_key: str | None = None,
    ) -> Page[Run]:
        statement = select(RUNS).where(RUNS.c.tenant_id == tenant_id)
        if status is not None:
            statement = statement.where(RUNS.c.status == status.value)
        if workflow_key is not None:
            statement = statement.where(RUNS.c.workflow_key == workflow_key)
        position = page.position()
        if position is not None:
            statement = statement.where(RUNS.c.id < _uuid_from_cursor(position.get("id")))
        # UUID v7 ids are time ordered: id order is creation order.
        statement = statement.order_by(RUNS.c.id.desc()).limit(page.limit + 1)
        rows = (await self._session.execute(statement)).all()
        runs = [run_from_row(row._mapping) for row in rows]
        return _page(runs, page, lambda run: {"id": str(run.id)})

    async def list_queued_ids(self, *, limit: int) -> list[EntityId]:
        statement = (
            select(RUNS.c.id)
            .where(RUNS.c.status == RunStatus.QUEUED.value)
            .order_by(RUNS.c.created_at, RUNS.c.id)
            .limit(limit)
        )
        return list((await self._session.execute(statement)).scalars().all())

    async def queue_positions(self, run_ids: Sequence[EntityId]) -> dict[EntityId, int]:
        if not run_ids:
            return {}
        run, ahead = RUNS.alias("r"), RUNS.alias("a")
        queued = RunStatus.QUEUED.value
        count_ahead = (
            select(func.count())
            .where(
                ahead.c.tenant_id == run.c.tenant_id,
                or_(
                    ahead.c.status.in_([status.value for status in IN_PROGRESS_STATUSES]),
                    (ahead.c.status == queued)
                    & (tuple_(ahead.c.created_at, ahead.c.id) < tuple_(run.c.created_at, run.c.id)),
                ),
            )
            .scalar_subquery()
        )
        statement = select(run.c.id, count_ahead).where(
            run.c.id.in_(list(run_ids)), run.c.status == queued
        )
        return {row[0]: row[1] for row in (await self._session.execute(statement)).all()}

    async def delete(self, run_id: EntityId) -> None:
        # Steps, artifacts, human requests and chat go with it: ``ON DELETE CASCADE``.
        statement = delete(RUNS).where(RUNS.c.id == run_id).returning(RUNS.c.id)
        if (await self._session.execute(statement)).scalar_one_or_none() is None:
            raise NotFoundError(f"run {run_id} not found")
        self._added.discard(run_id)


def _page[T](items: list[T], page: PageRequest, cursor_of: Any) -> Page[T]:
    chunk = items[: page.limit]
    next_cursor = encode_cursor(cursor_of(chunk[-1])) if len(items) > page.limit else None
    return Page(items=tuple(chunk), next_cursor=next_cursor)


class SqlAlchemyRunStepRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, step: RunStep) -> None:
        values = step_values(step) | {"id": step.id}
        message = f"step {step.idempotency_key} already exists"
        async with conflict_on_duplicate(self._session, message):
            await self._session.execute(insert(STEPS).values(values))

    async def save(self, step: RunStep) -> None:
        statement = (
            update(STEPS)
            .where(STEPS.c.id == step.id)
            .values(step_values(step))
            .returning(STEPS.c.id)
        )
        if (await self._session.execute(statement)).first() is None:
            raise NotFoundError(f"step {step.id} not found")

    async def get(self, step_id: EntityId) -> RunStep | None:
        row = (await self._session.execute(select(STEPS).where(STEPS.c.id == step_id))).first()
        return step_from_row(row._mapping) if row is not None else None

    async def get_by_idempotency_key(self, idempotency_key: str) -> RunStep | None:
        statement = select(STEPS).where(STEPS.c.idempotency_key == idempotency_key)
        row = (await self._session.execute(statement)).first()
        return step_from_row(row._mapping) if row is not None else None

    async def list_for_run(self, run_id: EntityId) -> list[RunStep]:
        statement = select(STEPS).where(STEPS.c.run_id == run_id).order_by(STEPS.c.sequence)
        rows = (await self._session.execute(statement)).all()
        return [step_from_row(row._mapping) for row in rows]

    async def page_for_run(self, run_id: EntityId, page: PageRequest) -> Page[RunStep]:
        statement = select(STEPS).where(STEPS.c.run_id == run_id)
        position = page.position()
        if position is not None:
            statement = statement.where(STEPS.c.sequence > _int_from_cursor(position.get("seq")))
        statement = statement.order_by(STEPS.c.sequence).limit(page.limit + 1)
        rows = (await self._session.execute(statement)).all()
        steps = [step_from_row(row._mapping) for row in rows]
        return _page(steps, page, lambda step: {"seq": step.sequence})

    async def list_for_phase(
        self, run_id: EntityId, *, workflow_step_key: str, kind: StepKind | None = None
    ) -> list[RunStep]:
        statement = select(STEPS).where(
            STEPS.c.run_id == run_id, STEPS.c.workflow_step_key == workflow_step_key
        )
        if kind is not None:
            statement = statement.where(STEPS.c.kind == kind.value)
        rows = (await self._session.execute(statement.order_by(STEPS.c.sequence))).all()
        return [step_from_row(row._mapping) for row in rows]

    async def delete_for_phases(self, run_id: EntityId, keys: Sequence[str]) -> int:
        if not keys:
            return 0
        # Artifacts and gate requests of those steps go with them: ``ON DELETE CASCADE``.
        statement = (
            delete(STEPS)
            .where(STEPS.c.run_id == run_id, STEPS.c.workflow_step_key.in_(list(keys)))
            .returning(STEPS.c.id)
        )
        return len((await self._session.execute(statement)).all())


class SqlAlchemyArtifactStore:
    """``ArtifactStore`` on ``orch_artifact`` (``PostgresArtifactStore`` of FONTE §7)."""

    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def put(self, artifact: Artifact) -> None:
        message = f"artifact {artifact.id} already exists"
        async with conflict_on_duplicate(self._session, message):
            await self._session.execute(insert(ARTIFACTS).values(artifact_values(artifact)))

    async def get(self, artifact_id: EntityId) -> Artifact | None:
        statement = select(ARTIFACTS).where(ARTIFACTS.c.id == artifact_id)
        row = (await self._session.execute(statement)).first()
        return artifact_from_row(row._mapping) if row is not None else None


class SqlAlchemyHumanRequestRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, request: HumanRequest) -> None:
        values = human_values(request) | {"id": request.id}
        message = f"human request {request.id} already exists"
        async with conflict_on_duplicate(self._session, message):
            await self._session.execute(insert(HUMAN_REQUESTS).values(values))

    async def save(self, request: HumanRequest) -> None:
        statement = (
            update(HUMAN_REQUESTS)
            .where(HUMAN_REQUESTS.c.id == request.id)
            .values(human_values(request))
            .returning(HUMAN_REQUESTS.c.id)
        )
        if (await self._session.execute(statement)).first() is None:
            raise NotFoundError(f"human request {request.id} not found")

    async def get(self, request_id: EntityId) -> HumanRequest | None:
        statement = select(HUMAN_REQUESTS).where(HUMAN_REQUESTS.c.id == request_id)
        row = (await self._session.execute(statement)).first()
        return human_from_row(row._mapping) if row is not None else None

    async def list_for_run(self, run_id: EntityId) -> list[HumanRequest]:
        statement = (
            select(HUMAN_REQUESTS)
            .where(HUMAN_REQUESTS.c.run_id == run_id)
            .order_by(HUMAN_REQUESTS.c.created_at, HUMAN_REQUESTS.c.id)
        )
        rows = (await self._session.execute(statement)).all()
        return [human_from_row(row._mapping) for row in rows]

    async def get_open_for_run(self, run_id: EntityId) -> HumanRequest | None:
        statement = (
            select(HUMAN_REQUESTS)
            .where(
                HUMAN_REQUESTS.c.run_id == run_id,
                HUMAN_REQUESTS.c.status == HumanRequestStatus.OPEN.value,
            )
            .order_by(HUMAN_REQUESTS.c.created_at, HUMAN_REQUESTS.c.id)
            .limit(1)
        )
        row = (await self._session.execute(statement)).first()
        return human_from_row(row._mapping) if row is not None else None


__all__ = [
    "SqlAlchemyArtifactStore",
    "SqlAlchemyHumanRequestRepository",
    "SqlAlchemyRunRepository",
    "SqlAlchemyRunStepRepository",
]
