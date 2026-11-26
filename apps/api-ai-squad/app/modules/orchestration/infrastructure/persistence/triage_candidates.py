"""``TriageCandidateReader`` over ``squad`` joined to its published ``squad_version`` (AUD-09).

Only the squads ASSOCIATED with the tenant (TSA-01): active, with a published version and a
``squad_tenant`` row for the tenant. A "Geral" squad (``all_clients``) with no row for the
tenant is not a candidate, although ``start_run`` would still run it: the triage offers the
customer's own teams only. "MJV sem cliente" sees every one.

One short read-only session per call; only the columns the prompt needs are selected.
"""

from collections.abc import Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.triage_suggestion import TriageCandidate

from .ai_crew_models import SquadRow, SquadVersionRow
from .workflow_projection import squad_associated_to


class SqlAlchemyTriageCandidateReader:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def for_tenant(
        self, tenant_id: str, *, unscoped: bool = False
    ) -> Sequence[TriageCandidate]:
        statement = (
            select(SquadRow.slug, SquadVersionRow.name, SquadVersionRow.description)
            .join(SquadVersionRow, SquadVersionRow.id == SquadRow.published_version_id)
            .where(squad_associated_to(tenant_id, unscoped=unscoped))
            .order_by(SquadRow.slug)
        )
        async with self._sessions() as session:
            rows = (await session.execute(statement)).all()
        return [
            TriageCandidate(slug=slug, name=name, mission=description or "")
            for slug, name, description in rows
        ]
