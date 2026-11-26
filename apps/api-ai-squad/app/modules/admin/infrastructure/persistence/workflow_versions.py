"""``WorkflowVersionRepository``: the version cycle of a squad (decision A-5).

``publish`` turns a draft into ``published`` (``published_at = now``) and points the squad to
it — the promotion the v3 never exposed (``versioning.publish``). ``activate`` points the squad
to a version that is already published (rolling back is activating an older one).
``unpublish`` clears the pointer (the versions stay as they are: INV-10). The
INV-11 gate (:meth:`publish_blockers`) lists what prevents a draft from being published: no
phases, or a referenced agent/method/dossier that is archived or has no published version.
"""

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports.library import IdentityRow, WorkflowVersionInfo
from app.modules.admin.domain.entities import EntityKind, VersionStatus
from app.modules.admin.domain.rules import vacant_seat_problems
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import active_in_library, owner_of
from app.shared.domain.errors import InvalidTransitionError


class SqlAlchemyWorkflowVersionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def _squad(self, slug: str, scope: LibraryScope, *, lock: bool) -> IdentityRow | None:
        s = t.squad
        query = select(s.c.id, s.c.slug, owner_of(s), s.c.published_version_id).where(
            s.c.slug == slug, active_in_library(s, scope)
        )
        if lock:
            query = query.with_for_update()
        row = (await self._session.execute(query)).first()
        if row is None:
            return None
        return IdentityRow(
            id=int(row.id),
            kind=EntityKind.SQUAD,
            slug=row.slug,
            tenant_id=row.tenant_id,
            archived=False,
            published_version_id=row.published_version_id,
        )

    async def _versions(
        self, squad: IdentityRow, version: int | None = None
    ) -> tuple[WorkflowVersionInfo, ...]:
        v = t.squad_version
        query = (
            select(v.c.id, v.c.version, v.c.status, v.c.created_at, v.c.published_at)
            .where(v.c.squad_id == squad.id)
            .order_by(v.c.version)
        )
        if version is not None:
            query = query.where(v.c.version == version)
        rows = (await self._session.execute(query)).all()
        return tuple(
            WorkflowVersionInfo(
                version_id=int(r.id),
                version=int(r.version),
                status=VersionStatus(r.status),
                created_at=r.created_at,
                published_at=r.published_at,
                is_active=squad.published_version_id == r.id,
            )
            for r in rows
        )

    async def list_versions(
        self, slug: str, scope: LibraryScope
    ) -> tuple[WorkflowVersionInfo, ...] | None:
        squad = await self._squad(slug, scope, lock=False)
        return None if squad is None else await self._versions(squad)

    async def lock_version(
        self, slug: str, version: int, scope: LibraryScope
    ) -> tuple[IdentityRow, WorkflowVersionInfo] | None:
        squad = await self._squad(slug, scope, lock=True)
        if squad is None:
            return None
        found = await self._versions(squad, version)
        return (squad, found[0]) if found else None

    async def publish_blockers(self, version_id: int) -> tuple[str, ...]:
        blockers: list[str] = []
        phases = await self._session.scalar(
            select(func.count())
            .select_from(t.squad_phase)
            .where(t.squad_phase.c.squad_version_id == version_id)
        )
        if not phases:
            blockers.append("the version has no phases")
        st = t.squad_seat
        vacant = await self._session.scalars(
            select(st.c.ordinal)
            .where(st.c.squad_version_id == version_id, st.c.expert_id.is_(None))
            .order_by(st.c.ordinal)
        )
        blockers += vacant_seat_problems(vacant)
        for kind, slug, archived, pointer in await self._targets(version_id):
            if archived or pointer is None:
                blockers.append(f"{kind.value} '{slug}' is not published")
        return tuple(blockers)

    async def _targets(self, version_id: int) -> list[tuple[EntityKind, str, bool, int | None]]:
        """Agents (cast, then fallback), methods (rubric) and dossiers (members') of a
        version, each once, in that order."""
        se, sv, sm = t.squad_seat, t.squad_version, t.squad_method
        e, m, d = t.expert, t.method, t.dossier
        agents = (
            await self._session.execute(
                select(e.c.slug, e.c.archived_at, e.c.published_version_id)
                .select_from(se.join(e, e.c.id == se.c.expert_id))
                .where(se.c.squad_version_id == version_id)
                .order_by(se.c.ordinal, e.c.slug)
            )
        ).all()
        fallback = (
            await self._session.execute(
                select(e.c.slug, e.c.archived_at, e.c.published_version_id)
                .select_from(sv.join(e, e.c.id == sv.c.synthesizer_fallback_expert_id))
                .where(sv.c.id == version_id)
            )
        ).all()
        methods = (
            await self._session.execute(
                select(m.c.slug, m.c.archived_at, m.c.published_version_id)
                .select_from(sm.join(m, m.c.id == sm.c.method_id))
                .where(sm.c.squad_version_id == version_id)
                .order_by(m.c.slug)
            )
        ).all()
        dossiers = (
            await self._session.execute(
                select(d.c.slug, d.c.archived_at, d.c.published_version_id)
                .select_from(se.join(d, d.c.id == se.c.dossier_id))
                .where(se.c.squad_version_id == version_id)
                .order_by(se.c.ordinal, d.c.slug)
            )
        ).all()
        targets: dict[tuple[EntityKind, str], tuple[bool, int | None]] = {}
        for kind, rows in (
            (EntityKind.AGENT, [*agents, *fallback]),
            (EntityKind.METHOD, methods),
            (EntityKind.DOSSIER, dossiers),
        ):
            for slug, archived_at, pointer in rows:
                targets.setdefault((kind, slug), (archived_at is not None, pointer))
        return [
            (kind, slug, archived, pointer) for (kind, slug), (archived, pointer) in targets.items()
        ]

    async def publish(self, identity_id: int, version_id: int) -> None:
        v = t.squad_version
        published = await self._session.scalar(
            update(v)
            .where(v.c.id == version_id, v.c.status == VersionStatus.DRAFT.value)
            .values(status=VersionStatus.PUBLISHED.value, published_at=func.now())
            .returning(v.c.id)
        )
        if published is None:
            raise InvalidTransitionError("only a draft can be published")
        await self._point(identity_id, version_id)

    async def activate(self, identity_id: int, version_id: int) -> None:
        v = t.squad_version
        status = await self._session.scalar(select(v.c.status).where(v.c.id == version_id))
        if status != VersionStatus.PUBLISHED.value:
            raise InvalidTransitionError("only a published version can be activated")
        await self._point(identity_id, version_id)

    async def unpublish(self, identity_id: int) -> None:
        await self._session.execute(
            update(t.squad).where(t.squad.c.id == identity_id).values(published_version_id=None)
        )

    async def _point(self, identity_id: int, version_id: int) -> None:
        await self._session.execute(
            update(t.squad)
            .where(t.squad.c.id == identity_id)
            .values(published_version_id=version_id)
        )
