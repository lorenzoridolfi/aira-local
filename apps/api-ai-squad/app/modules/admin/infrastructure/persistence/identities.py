"""``IdentityRepository``: the identity rows of the library (``expert``, ``method``…).

``lock`` is ``SELECT … FOR UPDATE`` on the identity of the scope's library, active or archived
(an archived slug stays reserved). A ``squad`` has no library (D-8): its slug is global, the
scope never narrows it, and creating one with a customer scope also inserts the audience row of
that customer (``squad_tenant``, AUD-12). A concurrent creation of the same slug blocks on the
partial unique index until the other transaction ends and then fails; that failure, in a
savepoint, becomes ``SlugTakenError``.

``purge`` (PFS-04) deletes explicitly, child first, instead of trusting the cascade: the v4
settings (``orch_*_settings``) point to the versions with ``RESTRICT``, ``squad_expert``
points to ``squad_role`` with ``RESTRICT``, and the INV-10 trigger
(``v4_0008_purge_archived``) lets a published version go only while its identity still
exists and is archived — so the pointer is cleared, the versions go, and only then the
identity (the squad audience, ``squad_tenant``, goes with it by cascade).
"""

from sqlalchemy import delete, func, insert, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports.library import IdentityRow
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.errors import SlugTakenError
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import (
    has_library,
    in_library,
    is_slug_violation,
    owner_of,
)


class SqlAlchemyIdentityRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def lock(self, kind: EntityKind, slug: str, scope: LibraryScope) -> IdentityRow | None:
        i = t.KIND_TABLES[kind].identity
        row = (
            await self._session.execute(
                select(i.c.id, i.c.slug, owner_of(i), i.c.archived_at, i.c.published_version_id)
                .where(i.c.slug == slug, in_library(i, scope))
                .with_for_update()
            )
        ).first()
        if row is None:
            return None
        return IdentityRow(
            id=int(row.id),
            kind=kind,
            slug=row.slug,
            tenant_id=row.tenant_id,
            archived=row.archived_at is not None,
            published_version_id=row.published_version_id,
        )

    async def create(
        self, kind: EntityKind, slug: str, scope: LibraryScope, *, created_by: str
    ) -> int:
        i = t.KIND_TABLES[kind].identity
        values: dict[str, object] = {"slug": slug, "created_by": created_by}
        if has_library(i):
            values["tenant_id"] = scope.tenant_id
        try:
            async with self._session.begin_nested():
                identity_id = await self._session.scalar(
                    insert(i).values(**values).returning(i.c.id)
                )
        except IntegrityError as exc:
            if is_slug_violation(exc):
                raise SlugTakenError(kind, slug) from None
            raise
        if identity_id is None:
            return _never()
        if kind is EntityKind.SQUAD and scope.tenant_id is not None:
            await self._session.execute(
                insert(t.squad_tenant).values(
                    squad_id=identity_id, tenant_id=scope.tenant_id, created_by=created_by
                )
            )
        return int(identity_id)

    async def archive(self, kind: EntityKind, identity_id: int, *, archived_by: str) -> None:
        i = t.KIND_TABLES[kind].identity
        await self._session.execute(
            update(i)
            .where(i.c.id == identity_id)
            .values(archived_at=func.now(), archived_by=archived_by)
        )

    async def restore(self, kind: EntityKind, slug: str, scope: LibraryScope) -> bool:
        i = t.KIND_TABLES[kind].identity
        restored = await self._session.scalar(
            update(i)
            .where(i.c.slug == slug, in_library(i, scope), i.c.archived_at.is_not(None))
            .values(archived_at=None, archived_by=None)
            .returning(i.c.id)
        )
        return restored is not None

    async def purge(self, kind: EntityKind, identity_id: int) -> None:
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        versions = select(v.c.id).where(v.c[kt.fk] == identity_id).scalar_subquery()
        for table, column in _VERSION_CHILDREN[kind]:
            await self._session.execute(delete(table).where(table.c[column].in_(versions)))
        await self._session.execute(
            update(i).where(i.c.id == identity_id).values(published_version_id=None)
        )
        await self._session.execute(delete(v).where(v.c[kt.fk] == identity_id))
        await self._session.execute(delete(i).where(i.c.id == identity_id))


# Rows hanging from a version, in delete order (``squad_expert`` before ``squad_role``, the
# settings before ``squad_phase``). Only the purgeable kinds (``EntityKind.purgeable``).
_VERSION_CHILDREN = {
    EntityKind.SQUAD: (
        (t.orch_phase_settings, "squad_version_id"),
        (t.squad_expert, "squad_version_id"),
        (t.squad_method, "squad_version_id"),
        (t.squad_visual_artifact, "squad_version_id"),
        (t.squad_phase, "squad_version_id"),
        (t.squad_role, "squad_version_id"),
    ),
    EntityKind.AGENT: (
        (t.orch_expert_settings, "expert_version_id"),
        (t.expert_method, "expert_version_id"),
        (t.expert_dossier, "expert_version_id"),
        (t.expert_dossier_slice, "expert_version_id"),
    ),
    EntityKind.METHOD: (),
    EntityKind.DOSSIER: (),
}


def _never() -> int:
    raise RuntimeError("INSERT … RETURNING returned no row")
