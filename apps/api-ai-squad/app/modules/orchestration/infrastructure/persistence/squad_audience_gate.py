"""``SquadAudienceGate`` over ``squad`` + ``squad_tenant`` (AUD-10, D-10).

One short read-only session per call; one query that answers both "is there an active,
published squad" (else ``None`` → 404, like a draft-only squad was before) and "is the tenant
in its audience".
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .ai_crew_models import SquadRow
from .workflow_projection import squad_active, squad_visible_to


class SqlAlchemySquadAudienceGate:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def can_run(self, slug: str, *, tenant_id: str, unscoped: bool) -> bool | None:
        statement = select(squad_visible_to(tenant_id, unscoped=unscoped)).where(
            SquadRow.slug == slug, squad_active(), SquadRow.published_version_id.is_not(None)
        )
        async with self._sessions() as session:
            visible = (await session.execute(statement)).scalar_one_or_none()
        return None if visible is None else bool(visible)
