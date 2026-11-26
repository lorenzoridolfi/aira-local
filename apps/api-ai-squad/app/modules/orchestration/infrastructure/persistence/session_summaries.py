"""``SessionSummaryReader`` over ``orch_run`` joined to the ``squad_version`` each run executed.

One statement per call, served by the ``(tenant_id, created_at)`` index of ``orch_run``. Only
the columns a summary needs are selected: the run's tenant, limits and usage never leave the
database, and its ``input`` is reduced to the challenge in the domain.
"""

from collections.abc import Sequence
from typing import cast

from sqlalchemy import Table, column, select, table
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_summary import SessionSummary
from app.shared.infrastructure.db.base import AI_CREW_SCHEMA

from .own_models import RunModel

RUNS = cast(Table, RunModel.__table__)
# Read-only view of the executed version: its display name and the recipe it came from.
SQUAD_VERSION = table(
    "squad_version", column("id"), column("name"), column("recipe_origin"), schema=AI_CREW_SCHEMA
)


class SqlAlchemySessionSummaryReader:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def for_tenant(self, tenant_id: str) -> Sequence[SessionSummary]:
        statement = (
            select(
                RUNS.c.id,
                RUNS.c.workflow_key,
                RUNS.c.status,
                RUNS.c.input,
                RUNS.c.created_at,
                SQUAD_VERSION.c.name,
                SQUAD_VERSION.c.recipe_origin,
            )
            .join(SQUAD_VERSION, SQUAD_VERSION.c.id == RUNS.c.squad_version_id)
            .where(RUNS.c.tenant_id == tenant_id)
            # UUID v7 ids are time ordered: they break ties of the same instant.
            .order_by(RUNS.c.created_at.desc(), RUNS.c.id.desc())
        )
        async with self._sessions() as session:
            rows = (await session.execute(statement)).mappings().all()
        return [
            SessionSummary.of_run(
                run_id=row["id"],
                squad_name=row["name"],
                workflow_key=row["workflow_key"],
                recipe=row["recipe_origin"],
                run_input=dict(row["input"]),
                status=RunStatus(row["status"]),
                created_at=row["created_at"],
            )
            for row in rows
        ]
