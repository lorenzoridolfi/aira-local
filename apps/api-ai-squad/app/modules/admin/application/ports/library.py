"""Persistence ports of the admin module: the ``ai_crew`` library seen as identities + versions.

Every method runs inside the :class:`LibraryUnitOfWork` that owns it (one transaction). The
semantics are the v3 ones (``v3-reference.md``); the adapters translate database errors into
domain errors (unique slug → ``SlugTakenError``, version sequence → ``ConcurrentModification
Error``, update of a published version → ``InvalidTransitionError``).

**Current version** of an identity: the published one its pointer names; with no
pointer, the highest version (it may be a draft). **Scope**: lists, sheets, locks, archive and
restore act on the exact library of the :class:`LibraryScope`; slug references resolve in the
shared library plus, for a customer scope, the customer's one (the customer's item wins).
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Protocol

from app.modules.admin.domain.cast import CastCandidate
from app.modules.admin.domain.entities import (
    DossierSlice,
    EntityBody,
    EntityKind,
    InheritedValues,
    VersionStatus,
)
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Sheet, Summary
from app.shared.application.pagination import Page, PageRequest
from app.shared.application.unit_of_work import UnitOfWork


@dataclass(frozen=True, slots=True)
class IdentityRow:
    """The identity line of an item, active or archived."""

    id: int
    kind: EntityKind
    slug: str
    tenant_id: str | None
    archived: bool
    published_version_id: int | None


@dataclass(frozen=True, slots=True)
class ResolvedReferences:
    """Internal ids of the slugs a body references (only the maps its kind uses).

    ``slices`` is keyed by ``(dossier_slug, filename)``; ``visual_artifacts`` by path.
    For a squad, ``agents`` holds the cast and the synthesizer fallback, ``dossiers`` the
    members' dossiers and ``methods`` the ``quality_gate_rubric``. For an agent, ``agents``
    holds the ``tensions`` that name a visible agent (wave A: the others stay prose only).
    """

    agents: Mapping[str, int] = field(default_factory=dict)
    methods: Mapping[str, int] = field(default_factory=dict)
    dossiers: Mapping[str, int] = field(default_factory=dict)
    slices: Mapping[tuple[str, str], int] = field(default_factory=dict)
    visual_artifacts: Mapping[str, int] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class VersionRef:
    version_id: int
    version: int
    status: VersionStatus


@dataclass(frozen=True, slots=True)
class SliceChange:
    """A dossier slice that got a new version on save (it must be re-ingested in the RAG)."""

    slice_id: int
    version: int
    slice: DossierSlice


@dataclass(frozen=True, slots=True)
class WorkflowVersionInfo:
    """One version of a squad, as the ``workflows`` resource shows it."""

    version_id: int
    version: int
    status: VersionStatus
    created_at: datetime
    published_at: datetime | None
    is_active: bool


class LibraryReader(Protocol):
    async def list_page(
        self, kind: EntityKind, scope: LibraryScope, page: PageRequest
    ) -> Page[Summary]:
        """Active identities of the scope's library, ordered by slug."""
        ...

    async def list_archived(self, kind: EntityKind, scope: LibraryScope) -> tuple[Summary, ...]:
        """Archived identities of the scope's library, ordered by slug, each with its current
        version and ``archived_at``/``archived_by`` (not paginated: the archive is small)."""
        ...

    async def list_readouts(self) -> tuple[str, ...]:
        """Paths of the deliverable templates (``visual_artifact`` of ``category='readout'``
        with a published version), sorted: what a squad's ``readout_template`` may name."""
        ...

    async def sheet(
        self, kind: EntityKind, slug: str, scope: LibraryScope
    ) -> Sheet[EntityBody] | None:
        """The current version of an active identity of the scope; ``None`` if missing or
        archived. ``model``/``quality_gate_judge_model`` are never part of it."""
        ...

    async def draft_sheet(self, kind: EntityKind, identity_id: int) -> Sheet[EntityBody] | None:
        """The draft version of the identity (INV-08: at most one), whatever the pointer says;
        ``None`` when it has none. Used by the draft-mode save, which edits the draft."""
        ...

    async def existing_slice_filenames(self, dossier_id: int) -> frozenset[str]:
        """Filenames of every live slice of the dossier identity: a dossier save cannot drop
        one (removing is :meth:`VersionWriter.remove_slice`)."""
        ...

    async def live_slice(self, dossier_id: int, filename: str) -> SliceChange | None:
        """The live (not removed) slice of the dossier with that filename, in its current
        version; ``None`` when there is none."""
        ...

    async def cast_candidates(self, scope: LibraryScope) -> tuple[CastCandidate, ...]:
        """Active agents a squad of the scope may seat (what the reference resolver accepts:
        shared plus the customer's own, the customer's winning on a slug), in their current
        version, ordered by slug. Never ``persona`` or ``model`` (AD-22)."""
        ...


class IdentityRepository(Protocol):
    async def lock(self, kind: EntityKind, slug: str, scope: LibraryScope) -> IdentityRow | None:
        """``SELECT … FOR UPDATE`` of the identity in the scope's library, active or archived."""
        ...

    async def create(
        self, kind: EntityKind, slug: str, scope: LibraryScope, *, created_by: str
    ) -> int:
        """Insert the identity; a concurrent creation of the same slug → ``SlugTakenError``."""
        ...

    async def archive(self, kind: EntityKind, identity_id: int, *, archived_by: str) -> None: ...

    async def restore(self, kind: EntityKind, slug: str, scope: LibraryScope) -> bool:
        """Unarchive; ``False`` when there is no archived identity with that slug."""
        ...

    async def purge(self, kind: EntityKind, identity_id: int) -> None:
        """Delete an archived identity for good with every version, its edges and its v4
        settings (a squad also loses its audience), freeing the slug. The caller has checked
        that it is archived and that nothing pins it (:class:`UsageQuery`)."""
        ...


class ReferenceResolver(Protocol):
    async def resolve(self, body: EntityBody, scope: LibraryScope) -> ResolvedReferences:
        """Ids of every slug the body references, among **active** items visible in the
        scope. Every missing reference is reported at once in ``InvalidReferenceError``."""
        ...


class VersionWriter(Protocol):
    async def inherited(self, kind: EntityKind, version_id: int) -> InheritedValues:
        """Columns a new version copies from the current one (``model``, judge, origin)."""
        ...

    async def rewrite_draft(
        self,
        kind: EntityKind,
        version_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> None:
        """Overwrite a draft in place (same number, still draft, pointer untouched), with its
        edges and execution settings."""
        ...

    async def insert_published(
        self,
        kind: EntityKind,
        identity_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        """Insert version ``max + 1`` as ``published``, with edges and settings, and point the
        identity to it. A sequence collision → ``ConcurrentModificationError``."""
        ...

    async def insert_draft(
        self,
        kind: EntityKind,
        identity_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        """Insert version ``max + 1`` as ``draft`` (no ``published_at``), with edges and
        settings; the identity's pointer is **not** moved. A second draft (INV-08) or a
        sequence collision → ``ConcurrentModificationError``."""
        ...

    async def remove_slice(self, slice_id: int) -> None:
        """Take the slice out of the library (``removed_at``): its versions and the edges of
        older agent versions stay (INV-10), nothing reads it any more."""
        ...

    async def move_slice(self, slice_id: int, dossier_id: int) -> None:
        """Hand the slice to another dossier, keeping its id, versions and agent edges. The
        target must not have a live slice with the same filename (``ConflictError``)."""
        ...

    async def save_slices(
        self, dossier_id: int, slices: Sequence[DossierSlice]
    ) -> tuple[SliceChange, ...]:
        """v3 slice rule: new slice → v1 published; existing one gets a new published version
        when its current version is not published or its content differs."""
        ...


class UsageQuery(Protocol):
    async def who_uses(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        """Active identities of **any** library whose current version references the item,
        unique and ordered by ``(entity, slug)``. A squad is never in use."""
        ...

    async def who_uses_slice(self, slice_id: int) -> tuple[Reference, ...]:
        """Agents whose current version (active identity) declares the slice by name: what
        blocks removing it. An agent that uses the whole dossier does not block it."""
        ...

    async def who_pins(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        """Identities of any library, **active or archived**, with **any** version that
        references the item (what the ``RESTRICT`` edges forbid deleting), unique and ordered
        by ``(entity, slug)``, named by their current version."""
        ...

    async def has_runs(self, squad_id: int) -> bool:
        """Whether a run (``orch_run``) points to the squad or one of its versions."""
        ...


class WorkflowVersionRepository(Protocol):
    async def list_versions(
        self, slug: str, scope: LibraryScope
    ) -> tuple[WorkflowVersionInfo, ...] | None:
        """Every version of an active squad of the scope (``None`` if there is no such squad)."""
        ...

    async def lock_version(
        self, slug: str, version: int, scope: LibraryScope
    ) -> tuple[IdentityRow, WorkflowVersionInfo] | None: ...

    async def publish_blockers(self, version_id: int) -> tuple[str, ...]:
        """Why a draft cannot be published: no phases, or a referenced item that is archived
        or has no published version (INV-11). Empty when it can."""
        ...

    async def publish(self, identity_id: int, version_id: int) -> None:
        """Draft → published (``published_at = now``) and point the squad to it."""
        ...

    async def activate(self, identity_id: int, version_id: int) -> None:
        """Point the squad to an already published version."""
        ...

    async def unpublish(self, identity_id: int) -> None:
        """The squad has no active version any more: the engine stops running it. Versions
        are untouched — a published one is immutable (INV-10)."""
        ...


class LibraryUnitOfWork(UnitOfWork, Protocol):
    @property
    def reader(self) -> LibraryReader: ...

    @property
    def identities(self) -> IdentityRepository: ...

    @property
    def references(self) -> ReferenceResolver: ...

    @property
    def versions(self) -> VersionWriter: ...

    @property
    def usage(self) -> UsageQuery: ...

    @property
    def workflows(self) -> WorkflowVersionRepository: ...
