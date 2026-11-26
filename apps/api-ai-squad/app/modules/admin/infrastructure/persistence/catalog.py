"""``CatalogCardReader`` over the base tables of ``ai_crew`` (LIB-01/02/04).

The same "current version" and "archived" rules as ``GET /squad/v1/agents`` (spec §4.0), from
:mod:`~app.modules.admin.infrastructure.persistence.common`: :func:`current_version_id` (the
published version its pointer names, else the highest ``version``), ``archived_at IS
NULL`` and :func:`visible_from` — shared library plus the tenant's. Agent precedence is a
``DISTINCT ON (slug)`` with the tenant's copy first. Squads have no library (squad audience
D-8): their slug is global, so there is no precedence; a squad is listed when it is active,
published (``published_version_id IS NOT NULL``, read in the published version) and in the
audience of the tenant (:func:`squad_in_audience`, D-10/AUD-08) — "MJV sem cliente" sees every
published squad. Badge columns only where the database has them (MAP-5,
:class:`AiCrewFeatures`).

No N+1: one query for the items, then at most one per child table for the whole list
(``expert_method``; ``squad_seat`` and the members' methods), grouped in
memory. Never selected: ``expert_version.model``/``persona``, ``squad_version.context``/
``posture``/``quality_gate_*``.

``squad_method`` is not read: it only links the quality-gate rubric
(``ck_squad_method_link_kind``), so a member's ``skillIds`` are all of its methods.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from typing import Any

from sqlalchemy import ColumnElement, Select, Text, and_, cast, func, literal_column, null, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.admin.domain.catalog import (
    ExpertRow,
    MethodRow,
    SquadMemberRow,
    SquadRow,
)
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import (
    AiCrewFeatures,
    current_version_id,
    squad_in_audience,
    visible_from,
)

_AGENT = t.KIND_TABLES[EntityKind.AGENT]
_METHOD = t.KIND_TABLES[EntityKind.METHOD]
_SQUAD = t.KIND_TABLES[EntityKind.SQUAD]


def _visible(identity: Any, tenant_id: str) -> ColumnElement[bool]:
    """Active and in the shared library or the tenant's."""
    return and_(
        identity.c.archived_at.is_(None),
        visible_from(identity, LibraryScope.of_customer(tenant_id)),
    )


def _by_slug_tenant_first(stmt: Select[Any], identity: Any) -> Select[Any]:
    """One row per slug, the tenant's copy before the shared one."""
    return stmt.ext(distinct_on(identity.c.slug)).order_by(
        identity.c.slug,
        identity.c.tenant_id.is_(None),  # false first: the tenant's copy
    )


def _badge_columns(badge: bool) -> list[Any]:
    v = _AGENT.version
    if badge:
        return [v.c.avatar_url, v.c.group_label, v.c.traits]
    return [
        cast(null(), Text).label("avatar_url"),
        cast(null(), Text).label("group_label"),
        literal_column("'{}'::text[]").label("traits"),
    ]


class SqlAlchemyCatalogCardReader:
    def __init__(
        self, session_factory: async_sessionmaker[AsyncSession], features: AiCrewFeatures
    ) -> None:
        self._sessions = session_factory
        self._features = features

    async def experts(self, tenant_id: str) -> Sequence[ExpertRow]:
        i, v = _AGENT.identity, _AGENT.version
        async with self._sessions() as session:
            badge = await self._features.expert_badge(session)
            visible = _by_slug_tenant_first(
                select(
                    i.c.slug,
                    v.c.id.label("version_id"),
                    v.c.name,
                    v.c.archetype,
                    v.c.description,
                    *_badge_columns(badge),
                )
                .select_from(i.join(v, v.c.id == current_version_id(_AGENT)))
                .where(_visible(i, tenant_id)),
                i,
            ).subquery("a")
            rows = (
                (
                    await session.execute(
                        select(visible).order_by(func.lower(visible.c.name), visible.c.slug)
                    )
                )
                .mappings()
                .all()
            )
            methods = await _methods_of(session, [r["version_id"] for r in rows])
        return [
            ExpertRow(
                slug=r["slug"],
                name=r["name"],
                archetype=r["archetype"],
                description=r["description"],
                avatar_url=r["avatar_url"],
                group_label=r["group_label"],
                traits=tuple(r["traits"] or ()),
                methods=tuple(methods.get(r["version_id"], ())),
            )
            for r in rows
        ]

    async def squads(self, tenant_id: str, *, unscoped: bool = False) -> Sequence[SquadRow]:
        i, v = _SQUAD.identity, _SQUAD.version
        async with self._sessions() as session:
            visible = (
                select(
                    i.c.slug,
                    i.c.published_version_id,
                    v.c.id.label("version_id"),
                    v.c.name,
                    v.c.description,
                    v.c.orchestrator_title,
                )
                .select_from(i.join(v, v.c.id == current_version_id(_SQUAD)))
                .where(
                    i.c.archived_at.is_(None),
                    i.c.published_version_id.is_not(None),
                    squad_in_audience(tenant_id, unscoped=unscoped),
                )
            ).subquery("s")
            stmt = select(visible).order_by(func.lower(visible.c.name), visible.c.slug)
            rows = (await session.execute(stmt)).mappings().all()
            version_ids = [r["version_id"] for r in rows]
            members = await _members_of(session, version_ids, tenant_id)
            member_methods = await _methods_of(
                session, {m["expert_version_id"] for ms in members.values() for m in ms}
            )
        return [
            SquadRow(
                slug=r["slug"],
                name=r["name"],
                description=r["description"],
                published_version_id=r["published_version_id"],
                orchestrator_title=r["orchestrator_title"],
                members=tuple(
                    SquadMemberRow(
                        expert_slug=m["slug"],
                        available=bool(m["available"]),
                        method_slugs=tuple(
                            mr.slug for mr in member_methods.get(m["expert_version_id"], ())
                        ),
                    )
                    for m in members.get(r["version_id"], ())
                ),
            )
            for r in rows
        ]


async def _methods_of(
    session: AsyncSession, expert_version_ids: Iterable[int]
) -> dict[int, list[MethodRow]]:
    """Active linked methods of the agent versions, current version, ``expert_method`` order.
    The skill's text is the link's ``purpose``, else the method's description."""
    ids = list(expert_version_ids)
    if not ids:
        return {}
    em, m, mv = t.expert_method, _METHOD.identity, _METHOD.version
    rows = await session.execute(
        select(em.c.expert_version_id, m.c.slug, mv.c.name, em.c.purpose, mv.c.description)
        .select_from(
            em.join(m, m.c.id == em.c.method_id).join(mv, mv.c.id == current_version_id(_METHOD))
        )
        .where(em.c.expert_version_id.in_(ids), m.c.archived_at.is_(None))
        .order_by(em.c.expert_version_id, em.c.ordinal, m.c.slug)
    )
    out: dict[int, list[MethodRow]] = defaultdict(list)
    for version_id, slug, name, purpose, description in rows:
        out[version_id].append(MethodRow(slug=slug, name=name, description=purpose or description))
    return out


async def _members_of(
    session: AsyncSession, squad_version_ids: list[int], tenant_id: str
) -> dict[int, list[Any]]:
    """Seats of the squad versions in ``ordinal`` order, each with its agent's slug, current
    version and whether the agent is active and visible in the scope."""
    if not squad_version_ids:
        return {}
    se, e = t.squad_seat, _AGENT.identity
    rows = await session.execute(
        select(
            se.c.squad_version_id,
            e.c.slug,
            _visible(e, tenant_id).label("available"),
            current_version_id(_AGENT, e).label("expert_version_id"),
        )
        .select_from(se.join(e, e.c.id == se.c.expert_id))
        .where(se.c.squad_version_id.in_(squad_version_ids))
        .order_by(se.c.squad_version_id, se.c.ordinal, e.c.slug)
    )
    out: dict[int, list[Any]] = defaultdict(list)
    for row in rows.mappings():
        out[row["squad_version_id"]].append(row)
    return out
