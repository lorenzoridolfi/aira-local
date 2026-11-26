"""``RunContextRepository`` over ``orch_run_context`` (AD-13, CTX-07/08/09/16).

Behaviour mirrors ``tests/fakes/orchestration_store.py``.
"""

from datetime import datetime
from typing import cast

from sqlalchemy import Table, insert, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.orchestration.domain.run_context import RunContext, RunContextStatus
from app.shared.domain.errors import NotFoundError
from app.shared.domain.ids import EntityId
from app.shared.infrastructure.db.unit_of_work import conflict_on_duplicate

from .mappers import context_from_row, context_values
from .own_models import RunContextModel

CONTEXTS = cast(Table, RunContextModel.__table__)


class SqlAlchemyRunContextRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def add(self, context: RunContext) -> None:
        values = context_values(context) | {"id": context.id}
        async with conflict_on_duplicate(self._session, f"context {context.id} already exists"):
            await self._session.execute(insert(CONTEXTS).values(values))

    async def get_for_run(self, run_id: EntityId, context_id: EntityId) -> RunContext | None:
        statement = select(CONTEXTS).where(CONTEXTS.c.id == context_id, CONTEXTS.c.run_id == run_id)
        row = (await self._session.execute(statement)).first()
        return context_from_row(row._mapping) if row is not None else None

    async def save(self, context: RunContext) -> None:
        statement = (
            update(CONTEXTS)
            .where(CONTEXTS.c.id == context.id)
            .values(context_values(context))
            .returning(CONTEXTS.c.id)
        )
        if (await self._session.execute(statement)).first() is None:
            raise NotFoundError(f"context {context.id} not found")

    async def list_accepted(self, run_id: EntityId, *, up_to_phase: int) -> list[RunContext]:
        statement = (
            select(CONTEXTS)
            .where(
                CONTEXTS.c.run_id == run_id,
                CONTEXTS.c.status == RunContextStatus.ACCEPTED.value,
                CONTEXTS.c.since_phase <= up_to_phase,
            )
            .order_by(CONTEXTS.c.accepted_at, CONTEXTS.c.id)
        )
        rows = (await self._session.execute(statement)).all()
        return [context_from_row(row._mapping) for row in rows]

    async def expire_open(self, run_id: EntityId, *, now: datetime) -> int:
        # ``now`` is the domain's clock for :meth:`RunContext.expire`; the table keeps no
        # expiry time, so the SQL adapter only flips the status.
        del now
        statement = (
            update(CONTEXTS)
            .where(
                CONTEXTS.c.run_id == run_id,
                CONTEXTS.c.status == RunContextStatus.PROPOSED.value,
            )
            .values(status=RunContextStatus.EXPIRED.value)
            .returning(CONTEXTS.c.id)
        )
        return len((await self._session.execute(statement)).all())
