"""``SquadAudienceRepository`` over ``squad`` (``all_clients``, ``personalizar``) and the N:N
``squad_tenant`` (AUD-05..07).

Each call is one short transaction of its own. ``replace`` locks the squad row
(``SELECT … FOR UPDATE``), so two concurrent replacements of the same squad serialize and the
last one wins whole — never a mix of both lists. Kept rows are not rewritten (their
``created_at``/``created_by`` stay); only the removed ones are deleted and the new ones
inserted.
"""

from collections import defaultdict
from collections.abc import Mapping

from sqlalchemy import delete, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.audience import SquadAudience
from app.modules.admin.infrastructure.persistence import tables as t


class SqlAlchemySquadAudienceRepository:
    def __init__(self, session_factory: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = session_factory

    async def map(self) -> Mapping[str, SquadAudience]:
        s, st = t.squad, t.squad_tenant
        async with self._sessions() as session:
            squads = (
                await session.execute(
                    select(s.c.id, s.c.slug, s.c.all_clients, s.c.personalizar)
                    .where(s.c.archived_at.is_(None))
                    .order_by(s.c.slug)
                )
            ).all()
            links = (
                await session.execute(
                    select(st.c.squad_id, st.c.tenant_id)
                    .select_from(st.join(s, s.c.id == st.c.squad_id))
                    .where(s.c.archived_at.is_(None))
                )
            ).all()
        tenants: dict[int, set[str]] = defaultdict(set)
        for squad_id, tenant_id in links:
            tenants[int(squad_id)].add(tenant_id)
        return {
            row.slug: SquadAudience(
                tenant_ids=frozenset(tenants.get(int(row.id), ())),
                all_clients=bool(row.all_clients),
                personalizar=bool(row.personalizar),
            )
            for row in squads
        }

    async def get(self, slug: str) -> SquadAudience | None:
        async with self._sessions() as session:
            squad_id = await _active_squad_id(session, slug, lock=False)
            return None if squad_id is None else await _audience(session, squad_id)

    async def replace(
        self, slug: str, *, tenant_ids: frozenset[str], all_clients: bool, by: str
    ) -> SquadAudience | None:
        st = t.squad_tenant
        async with self._sessions() as session, session.begin():
            squad_id = await _active_squad_id(session, slug, lock=True)
            if squad_id is None:
                return None
            await session.execute(
                update(t.squad).where(t.squad.c.id == squad_id).values(all_clients=all_clients)
            )
            await session.execute(
                delete(st).where(st.c.squad_id == squad_id, st.c.tenant_id.not_in(tenant_ids))
            )
            if tenant_ids:
                await session.execute(
                    insert(st)
                    .values(
                        [
                            {"squad_id": squad_id, "tenant_id": tenant_id, "created_by": by}
                            for tenant_id in sorted(tenant_ids)
                        ]
                    )
                    .on_conflict_do_nothing(index_elements=[st.c.squad_id, st.c.tenant_id])
                )
            return await _audience(session, squad_id)

    async def set_personalizar(self, slug: str, *, ligado: bool) -> SquadAudience | None:
        async with self._sessions() as session, session.begin():
            squad_id = await _active_squad_id(session, slug, lock=True)
            if squad_id is None:
                return None
            await session.execute(
                update(t.squad).where(t.squad.c.id == squad_id).values(personalizar=ligado)
            )
            return await _audience(session, squad_id)


async def _active_squad_id(session: AsyncSession, slug: str, *, lock: bool) -> int | None:
    s = t.squad
    query = select(s.c.id).where(s.c.slug == slug, s.c.archived_at.is_(None))
    if lock:
        query = query.with_for_update()
    found = await session.scalar(query)
    return int(found) if found is not None else None


async def _audience(session: AsyncSession, squad_id: int) -> SquadAudience:
    s, st = t.squad, t.squad_tenant
    head = (
        await session.execute(select(s.c.all_clients, s.c.personalizar).where(s.c.id == squad_id))
    ).one()
    tenant_ids = (
        await session.scalars(select(st.c.tenant_id).where(st.c.squad_id == squad_id))
    ).all()
    return SquadAudience(
        tenant_ids=frozenset(tenant_ids),
        all_clients=bool(head.all_clients),
        personalizar=bool(head.personalizar),
    )
