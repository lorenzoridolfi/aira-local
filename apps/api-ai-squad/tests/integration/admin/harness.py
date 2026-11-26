"""Two libraries behind the same ports: the in-memory spec and the SQL adapters.

Contract tests take a :class:`Harness` and run unchanged against both, so a divergence
between ``tests/fakes/admin_library.py`` and the ``ai_crew`` adapters fails a test.
"""

from dataclasses import dataclass, replace
from typing import Any, Protocol

from sqlalchemy import insert

from app.modules.admin.application.ports.library import LibraryUnitOfWork
from app.modules.admin.domain import acervo
from app.modules.admin.domain.canonical import content_hash
from app.modules.admin.domain.entities import (
    AgentBody,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityBody,
    EntityKind,
    InheritedValues,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    VersionStatus,
    kind_of,
)
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import next_version_number
from app.modules.admin.infrastructure.persistence.unit_of_work import (
    SqlAlchemyLibraryUnitOfWork,
    SqlAlchemyLibraryUnitOfWorkFactory,
)
from tests.fakes.admin_library import LibraryStore
from tests.integration.admin.sql_seed import Sql


class Harness(Protocol):
    name: str

    def uow(self) -> LibraryUnitOfWork: ...

    async def seed(
        self,
        body: EntityBody,
        *,
        scope: LibraryScope | None = None,
        status: VersionStatus = VersionStatus.PUBLISHED,
        inherited: InheritedValues | None = None,
        archived: bool = False,
    ) -> int: ...

    async def seed_visual_artifact(self, path: str, category: str) -> int: ...

    async def add_draft(self, identity_id: int, body: EntityBody) -> None:
        """A draft ``v{N+1}`` of a shared item beside its current version, pointer
        untouched (what the ingestor does)."""
        ...

    async def add_run(self, squad_id: int) -> None:
        """A run of the squad (an ``orch_run`` row on SQL)."""
        ...

    async def version_count(self, kind: EntityKind, identity_id: int) -> int: ...


@dataclass
class FakeHarness:
    store: LibraryStore
    name: str = "fake"

    def uow(self) -> LibraryUnitOfWork:
        return self.store.uow()

    async def seed(
        self,
        body: EntityBody,
        *,
        scope: LibraryScope | None = None,
        status: VersionStatus = VersionStatus.PUBLISHED,
        inherited: InheritedValues | None = None,
        archived: bool = False,
    ) -> int:
        return self.store.seed(
            body, scope=scope, status=status, inherited=inherited, archived=archived
        )

    async def seed_visual_artifact(self, path: str, category: str) -> int:
        return self.store.seed_visual_artifact(path, category)

    async def add_draft(self, identity_id: int, body: EntityBody) -> None:
        self.store.add_version(identity_id, body, status=VersionStatus.DRAFT)

    async def add_run(self, squad_id: int) -> None:
        self.store.add_run(squad_id)

    async def version_count(self, kind: EntityKind, identity_id: int) -> int:
        return len(self.store.versions_of(identity_id))


@dataclass
class SqlHarness:
    factory: SqlAlchemyLibraryUnitOfWorkFactory
    sql: Sql
    name: str = "sql"

    def uow(self) -> LibraryUnitOfWork:
        return self.factory()

    async def seed(
        self,
        body: EntityBody,
        *,
        scope: LibraryScope | None = None,
        status: VersionStatus = VersionStatus.PUBLISHED,
        inherited: InheritedValues | None = None,
        archived: bool = False,
    ) -> int:
        scope = scope or LibraryScope.shared()
        kind = kind_of(body)
        inherited = inherited or InheritedValues.initial(kind)
        async with self.factory() as uow:
            identity_id = await uow.identities.create(kind, body.slug, scope, created_by="seed")
            refs = await uow.references.resolve(body, scope)
            if status is VersionStatus.PUBLISHED:
                await uow.versions.insert_published(
                    kind,
                    identity_id,
                    body=body,
                    refs=refs,
                    inherited=inherited,
                    content_hash=content_hash(body),
                )
            else:
                await _insert_draft(
                    uow, kind, identity_id=identity_id, body=body, refs=refs, inherited=inherited
                )
            if isinstance(body, DossierBody):
                await uow.versions.save_slices(identity_id, body.slices)
            if archived:
                await uow.identities.archive(kind, identity_id, archived_by="seed")
            await uow.commit()
        return identity_id

    async def seed_visual_artifact(self, path: str, category: str) -> int:
        return await self.sql.visual_artifact(path, category)

    async def add_draft(self, identity_id: int, body: EntityBody) -> None:
        kind = kind_of(body)
        async with self.factory() as uow:
            refs = await uow.references.resolve(body, LibraryScope.shared())
            await _insert_draft(
                uow,
                kind,
                identity_id=identity_id,
                body=body,
                refs=refs,
                inherited=InheritedValues.initial(kind),
            )
            await uow.commit()

    async def add_run(self, squad_id: int) -> None:
        await self.sql.execute(
            "INSERT INTO ai_crew.orch_run (squad_id, squad_version_id, workflow_key,"
            " workflow_version, tenant_id, status, limits, created_by)"
            " SELECT s.id, v.id, s.slug, v.version, 't', 'COMPLETED', '{}', 'u'"
            " FROM ai_crew.squad s JOIN ai_crew.squad_version v ON v.squad_id = s.id"
            " WHERE s.id = :squad ORDER BY v.version LIMIT 1",
            squad=squad_id,
        )

    async def version_count(self, kind: EntityKind, identity_id: int) -> int:
        kt = t.KIND_TABLES[kind]
        return int(
            await self.sql.scalar(
                f"SELECT count(*) FROM ai_crew.{kt.version.name} WHERE {kt.fk} = :i",  # noqa: S608
                i=identity_id,
            )
        )


async def _insert_draft(
    uow: SqlAlchemyLibraryUnitOfWork,
    kind: EntityKind,
    *,
    identity_id: int,
    body: EntityBody,
    refs: Any,
    inherited: InheritedValues,
) -> None:
    """A draft written the way the ingestor does (no pointer), through the writer's own
    column and edge builders."""
    kt = t.KIND_TABLES[kind]
    writer = uow.versions
    columns = await writer._columns(body, refs, inherited)
    version_id = await uow.session.scalar(
        insert(kt.version)
        .values(
            **columns,
            **{kt.fk: identity_id},
            version=next_version_number(kt.version, kt.fk, identity_id),
            status=VersionStatus.DRAFT.value,
            content_hash="seed",
        )
        .returning(kt.version.c.id)
    )
    assert version_id is not None
    await writer._write_edges(body, int(version_id), refs)


# ── body builders and helpers shared by the contract tests ───────────────────

SHARED = LibraryScope.shared()
ACME = LibraryScope.of_customer("acme")


def method(slug: str = "swot", **kw: object) -> MethodBody:
    return replace(MethodBody(slug=slug, name=slug.upper(), kind=MethodKind.TECHNIQUE), **kw)  # type: ignore[arg-type]


def agent(slug: str = "analista", **kw: object) -> AgentBody:
    return replace(AgentBody(slug=slug, name=slug.title(), archetype=Archetype.EXPERT), **kw)  # type: ignore[arg-type]


def dossier(slug: str = "dos", *slices: DossierSlice, **kw: object) -> DossierBody:
    return replace(DossierBody(slug=slug, name=slug.title(), slices=slices), **kw)  # type: ignore[arg-type]


def squad(
    slug: str = "comite",
    members: tuple[str, ...] = ("analista",),
    roles: tuple[SquadRole, ...] = (SquadRole("r", 0, archetype=Archetype.EXPERT, hint="h"),),
    **kw: object,
) -> SquadBody:
    """v3 terms: ``members`` sit in the first role (a role with none is a vacant seat)."""
    body = acervo.from_v3(
        SquadBody(
            slug=slug,
            name=slug.title(),
            phases=(SquadPhase("p1", 0, name="Fase", completion_criteria="feito"),),
        ),
        roles,
        tuple(SquadMember(a, roles[0].role_id, i) for i, a in enumerate(members)) if roles else (),
    )
    return replace(body, **kw)  # type: ignore[arg-type]


async def create(
    h: Harness, body: EntityBody, kind: EntityKind, scope: LibraryScope = SHARED
) -> None:
    async with h.uow() as uow:
        identity = await uow.identities.create(kind, body.slug, scope, created_by="ana")
        refs = await uow.references.resolve(body, scope)
        await uow.versions.insert_published(
            kind,
            identity,
            body=body,
            refs=refs,
            inherited=InheritedValues.initial(kind),
            content_hash=content_hash(body),
        )
        if isinstance(body, DossierBody):
            await uow.versions.save_slices(identity, body.slices)
        await uow.commit()


async def sheet_body(
    h: Harness, kind: EntityKind, slug: str, scope: LibraryScope = SHARED
) -> EntityBody:
    async with h.uow() as uow:
        sheet = await uow.reader.sheet(kind, slug, scope)
    assert sheet is not None
    return sheet.body
