"""Inbound ports of the library CRUD (squads, agents, methods, dossiers).

Every use case receives the authenticated :class:`~app.shared.application.principal.Principal`
and the :class:`~app.modules.admin.domain.scope.LibraryScope` the request acts on. Only
``mjv-admin`` may use them (decision A-2); the use cases check it themselves too.
"""

from dataclasses import dataclass
from typing import Protocol

from app.modules.admin.domain.entities import EntityBody, EntityKind
from app.modules.admin.domain.results import Reference, SaveResult
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Sheet, Summary
from app.shared.application.pagination import Page, PageRequest
from app.shared.application.principal import Principal


@dataclass(frozen=True, slots=True)
class EntitySheet:
    """The sheet of one item. For a dossier, ``ingestion_status`` is its RAG status (DOS-A-03;
    its numeric id is ``sheet.identity_id``); ``None`` for the other kinds or when unknown."""

    sheet: Sheet[EntityBody]
    ingestion_status: str | None = None


class ListEntities(Protocol):
    async def execute(
        self, kind: EntityKind, page: PageRequest, principal: Principal, scope: LibraryScope
    ) -> Page[Summary]: ...


class GetEntity(Protocol):
    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> EntitySheet: ...


class SaveEntity(Protocol):
    async def create(
        self, body: EntityBody, principal: Principal, scope: LibraryScope, *, draft: bool = False
    ) -> SaveResult:
        """Identity + v1, published; ``draft=True`` keeps the v1 a draft (the Studio's
        "create squad", AD-21)."""
        ...

    async def update(
        self,
        kind: EntityKind,
        slug: str,
        body: EntityBody,
        principal: Principal,
        scope: LibraryScope,
    ) -> SaveResult: ...

    async def save_draft(
        self,
        kind: EntityKind,
        slug: str,
        body: EntityBody,
        principal: Principal,
        scope: LibraryScope,
    ) -> SaveResult:
        """Upsert that never publishes (AD-15): creates the identity with a v1 draft, rewrites
        the current draft, or inserts ``max + 1`` as a draft beside the published version;
        ``unchanged`` when the draft (else the published version) has the same content."""
        ...


class ArchiveEntity(Protocol):
    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> None: ...


class DossierSlices(Protocol):
    async def remove(
        self, slug: str, filename: str, principal: Principal, scope: LibraryScope
    ) -> None:
        """Take a document out of the dossier: 404 when missing, 409 ``in_use`` while the
        current version of an active agent declares it by name."""
        ...

    async def move(
        self, slug: str, filename: str, target: str, principal: Principal, scope: LibraryScope
    ) -> None:
        """Hand a document to another dossier, keeping its id, versions and agent links: 404
        when either is missing, 409 when the target has a document with that name."""
        ...


class ListReadouts(Protocol):
    async def execute(self, principal: Principal) -> tuple[str, ...]:
        """The deliverable templates a squad may use (paths of the published readouts)."""
        ...


class ListArchivedEntities(Protocol):
    async def execute(
        self, kind: EntityKind, principal: Principal, scope: LibraryScope
    ) -> tuple[Summary, ...]:
        """Archived items of the scope's library, with ``archived_at``/``archived_by``."""
        ...


class PurgeEntity(Protocol):
    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> None:
        """Delete an archived squad or agent for good, with every version (PFS-04): 404 when
        missing, 409 ``not_archived`` when active, 409 ``purge_blocked`` when an agent is
        cast in some squad version or a squad has runs."""
        ...


class RestoreEntity(Protocol):
    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> EntitySheet: ...


class GetUsage(Protocol):
    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> tuple[Reference, ...]:
        """Who references the active item of the scope (empty = free to archive); 404 when
        it is missing or archived. Same rule as the 409 of the archive."""
        ...
