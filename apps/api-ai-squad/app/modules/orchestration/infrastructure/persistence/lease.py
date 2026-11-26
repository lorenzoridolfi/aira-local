"""``RunLeaseManager`` on PostgreSQL (``PostgresRunLeaseManager``, FONTE §11).

Leases live in the database so exclusivity survives a cache outage. Every call is one
atomic statement in its own transaction, using the database clock (``now()``) so instances
with skewed clocks agree on expiry. Changing the status (claim, release of a running run,
recovery) bumps ``version``, which makes a stale worker's next write fail; renewing only
moves ``lease_expires_at``. No session state and no advisory locks: RDS Proxy friendly.

FILA: a tenant has at most one run in progress (``RUNNING``, ``WAITING_HUMAN``, ``PAUSED`` or
``REWINDING``).
Only the head of a tenant's queue (its oldest ``QUEUED`` run) of a tenant with nothing in progress
can be taken. Two claimers racing for the same head meet on ``SKIP LOCKED`` (the loser never
falls back to the next run of the tenant, which is not a head); the partial unique index
``uq_orch_run_tenant_em_andamento`` (``v4_0016``) closes what the snapshot cannot see, and
its violation means "the tenant is busy": nothing is taken this time.
"""

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import (
    ColumnElement,
    FromClause,
    Interval,
    Row,
    Table,
    Update,
    and_,
    bindparam,
    case,
    exists,
    func,
    select,
    update,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import IN_PROGRESS_STATUSES, RunStatus
from app.shared.domain.ids import EntityId
from app.shared.infrastructure.db.unit_of_work import is_unique_violation

from .own_models import RunModel

logger = logging.getLogger(__name__)

RUNS = cast(Table, RunModel.__table__)
_QUEUED = RunStatus.QUEUED.value
_RUNNING = RunStatus.RUNNING.value
_PAUSED = RunStatus.PAUSED.value
_REWINDING = RunStatus.REWINDING.value
#: A run being rewound is let go like a running one (AD-18): back to the queue, no lease.
_RUNNING_LIKE = (_RUNNING, _REWINDING)
_IN_PROGRESS = tuple(sorted(status.value for status in IN_PROGRESS_STATUSES))
_TENANT_BUSY_INDEX = "uq_orch_run_tenant_em_andamento"


def _expiry(ttl: timedelta) -> ColumnElement[datetime]:
    return func.now() + bindparam("ttl", ttl, type_=Interval())


def _takeable(run: FromClause) -> ColumnElement[bool]:
    """``run`` is the head of its tenant's queue and the tenant has nothing in progress."""
    other = RUNS.alias("other")
    older_queued = exists().where(
        other.c.tenant_id == run.c.tenant_id,
        other.c.status == _QUEUED,
        (other.c.created_at < run.c.created_at)
        | and_(other.c.created_at == run.c.created_at, other.c.id < run.c.id),
    )
    in_progress = exists().where(
        other.c.tenant_id == run.c.tenant_id, other.c.status.in_(_IN_PROGRESS)
    )
    return and_(run.c.status == _QUEUED, ~older_queued, ~in_progress)


def _is_tenant_busy(exc: IntegrityError) -> bool:
    return is_unique_violation(exc) and _TENANT_BUSY_INDEX in str(exc.orig)


class PostgresRunLeaseManager:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._session_factory = session_factory

    async def claim(self, *, owner: str, limit: int, ttl: timedelta) -> list[EntityId]:
        if limit <= 0:
            return []
        # SPEC_DEVIATION: FONTE §11 suggests ``UPDATE ... WHERE id IN (SELECT ... LIMIT :n FOR
        # UPDATE SKIP LOCKED)``. PostgreSQL may plan that IN as a semi-join and evaluate the
        # limited subquery more than once, claiming more than ``limit`` rows (caught by
        # test_claim_takes_oldest_queued_up_to_limit). A MATERIALIZED CTE runs it exactly once.
        # SPEC_DEVIATION: design.md writes the head of each tenant's queue as a ``DISTINCT ON
        # (tenant_id)`` CTE joined here. ``NOT EXISTS`` (an older ``QUEUED`` of the tenant) is
        # the same set under the same snapshot, and lets ``acquire`` share the predicate.
        run = RUNS.alias("r")
        oldest_queued = (
            select(run.c.id)
            .where(_takeable(run))
            .order_by(run.c.created_at, run.c.id)
            .limit(limit)
            .with_for_update(of=run, skip_locked=True)
            .cte("claimable")
            .prefix_with("MATERIALIZED")
        )
        statement = (
            update(RUNS)
            .where(RUNS.c.id == oldest_queued.c.id, RUNS.c.status == _QUEUED)
            .values(
                status=_RUNNING,
                lease_owner=owner,
                lease_expires_at=_expiry(ttl),
                version=RUNS.c.version + 1,
                updated_at=func.now(),
            )
            .returning(RUNS.c.id, RUNS.c.created_at)
        )
        try:
            rows = await self._execute(statement)
        except IntegrityError as exc:
            if not _is_tenant_busy(exc):
                raise
            logger.info("run_claim_tenant_busy", extra={"owner": owner})
            return []
        return [row.id for row in sorted(rows, key=lambda row: (row.created_at, row.id))]

    async def acquire(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        was_queued = RUNS.c.status == _QUEUED
        statement = (
            update(RUNS)
            .where(
                RUNS.c.id == run_id,
                _takeable(RUNS) | and_(RUNS.c.status == _RUNNING, RUNS.c.lease_owner == owner),
            )
            .values(
                status=_RUNNING,
                lease_owner=owner,
                lease_expires_at=_expiry(ttl),
                version=case((was_queued, RUNS.c.version + 1), else_=RUNS.c.version),
                updated_at=case((was_queued, func.now()), else_=RUNS.c.updated_at),
            )
            .returning(RUNS.c.id)
        )
        try:
            return bool(await self._execute(statement))
        except IntegrityError as exc:
            if not _is_tenant_busy(exc):
                raise
            logger.info("run_claim_tenant_busy", extra={"run_id": str(run_id), "owner": owner})
            return False

    async def renew(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        statement = (
            update(RUNS)
            .where(
                RUNS.c.id == run_id,
                RUNS.c.status == _RUNNING,
                RUNS.c.lease_owner == owner,
            )
            .values(lease_expires_at=_expiry(ttl))
            .returning(RUNS.c.id)
        )
        return bool(await self._execute(statement))

    async def release(self, run_id: EntityId, *, owner: str) -> None:
        # Besides RUNNING, the rows that still carry this owner's lease are PAUSED and
        # REWINDING ones (both keep the lease until the worker lets go, AD-2/AD-18). REWINDING
        # goes back to the queue like RUNNING, so the next claim applies the rewind; PAUSED
        # stays paused. Both bump the version, so an API write that read the lease alive
        # (unpause, a context choice) retries and sees the worker stopped.
        running = RUNS.c.status.in_(_RUNNING_LIKE)
        changed = RUNS.c.status.in_((*_RUNNING_LIKE, _PAUSED))
        statement = (
            update(RUNS)
            .where(RUNS.c.id == run_id, RUNS.c.lease_owner == owner)
            .values(
                status=case((running, _QUEUED), else_=RUNS.c.status),
                lease_owner=None,
                lease_expires_at=None,
                version=case((changed, RUNS.c.version + 1), else_=RUNS.c.version),
                updated_at=case((changed, func.now()), else_=RUNS.c.updated_at),
            )
            .returning(RUNS.c.id)
        )
        await self._execute(statement)

    async def recover_expired(self) -> list[EntityId]:
        statement = (
            update(RUNS)
            .where(RUNS.c.status.in_(_RUNNING_LIKE), RUNS.c.lease_expires_at < func.now())
            .values(
                status=_QUEUED,
                lease_owner=None,
                lease_expires_at=None,
                version=RUNS.c.version + 1,
                updated_at=func.now(),
            )
            .returning(RUNS.c.id)
        )
        return [row.id for row in await self._execute(statement)]

    async def _execute(self, statement: Update) -> Sequence[Row[Any]]:
        async with self._session_factory() as session, session.begin():
            return (await session.execute(statement)).all()
