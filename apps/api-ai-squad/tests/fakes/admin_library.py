"""In-memory ``ai_crew`` library for the admin module, with the v3 semantics.

It is the executable specification of the admin persistence ports (``v3-reference.md``):
current version (pointer, else the highest), draft rewrite versus published ``v{N+1}``, inherited
columns, slug references among active items visible in the scope (customer wins), "in use"
by the current version of an active identity of **any** owner, slices versioned on their own.

Units of work run on a deep copy of the committed state; ``commit`` publishes it. When
another unit committed in between, the commit fails: ``SlugTakenError`` if both created the
same slug in the same library (what the unique index does), ``ConcurrentModification
Error`` otherwise — stricter than PostgreSQL, which only fails on a real collision.
"""

import copy
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from types import TracebackType
from typing import Self

from app.modules.admin.application.ports.library import (
    IdentityRow,
    ResolvedReferences,
    SliceChange,
    VersionRef,
    WorkflowVersionInfo,
)
from app.modules.admin.domain.cast import CastCandidate
from app.modules.admin.domain.entities import (
    AgentBody,
    DossierBody,
    DossierSlice,
    EntityBody,
    EntityKind,
    InheritedValues,
    MethodBody,
    SquadBody,
    VersionStatus,
    kind_of,
)
from app.modules.admin.domain.errors import InvalidReferenceError, SlugTakenError
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.rules import vacant_seat_problems
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Sheet, Summary
from app.shared.application.pagination import Page, PageRequest, encode_cursor
from app.shared.domain.errors import (
    ConcurrentModificationError,
    ConflictError,
    InvalidTransitionError,
)


@dataclass
class _Identity:
    id: int
    kind: EntityKind
    slug: str
    tenant_id: str | None
    created_by: str | None
    published_version_id: int | None = None
    archived_at: datetime | None = None
    archived_by: str | None = None


@dataclass
class _Version:
    id: int
    identity_id: int
    version: int
    status: VersionStatus
    body: EntityBody
    refs: ResolvedReferences
    inherited: InheritedValues
    content_hash: str
    created_at: datetime
    published_at: datetime | None


@dataclass
class _SliceVersion:
    id: int
    version: int
    status: VersionStatus
    data: DossierSlice


@dataclass
class _Slice:
    id: int
    dossier_id: int
    filename: str
    versions: list[_SliceVersion] = field(default_factory=list)
    removed: bool = False

    def current(self) -> _SliceVersion:
        published = [v for v in self.versions if v.status is VersionStatus.PUBLISHED]
        return max(published or self.versions, key=lambda v: v.version)


@dataclass
class LibraryState:
    identities: dict[int, _Identity] = field(default_factory=dict)
    versions: dict[int, _Version] = field(default_factory=dict)
    slices: dict[int, _Slice] = field(default_factory=dict)
    # id → (path, category)
    visual_artifacts: dict[int, tuple[str, str]] = field(default_factory=dict)
    # squad audience (``squad_tenant``): squad id → customers (AUD-12)
    squad_tenants: dict[int, set[str]] = field(default_factory=dict)
    # squads with at least one run (``orch_run``): the purge refuses them
    squads_with_runs: set[int] = field(default_factory=set)
    next_id: int = 1

    def new_id(self) -> int:
        value = self.next_id
        self.next_id += 1
        return value

    # ── queries shared by the sub-ports ──

    def current(self, identity: _Identity) -> _Version | None:
        if identity.published_version_id is not None:
            return self.versions[identity.published_version_id]
        own = [v for v in self.versions.values() if v.identity_id == identity.id]
        return max(own, key=lambda v: v.version) if own else None

    def in_library(self, kind: EntityKind, slug: str, scope: LibraryScope) -> _Identity | None:
        """A squad has no library (squad audience D-8): its slug is global."""
        for identity in self.identities.values():
            if (identity.kind, identity.slug) != (kind, slug):
                continue
            if kind is EntityKind.SQUAD or identity.tenant_id == scope.tenant_id:
                return identity
        return None

    def visible_active(self, kind: EntityKind, scope: LibraryScope) -> dict[str, _Identity]:
        """slug → identity among active items the scope may reference (customer wins)."""
        found: dict[str, _Identity] = {}
        for identity in sorted(self.identities.values(), key=lambda i: i.tenant_id is not None):
            if (
                identity.kind is kind
                and identity.archived_at is None
                and scope.sees(identity.tenant_id)
            ):
                found[identity.slug] = identity
        return found

    def live_slices(self) -> Iterable[_Slice]:
        return (x for x in self.slices.values() if not x.removed)

    def body_of(self, version: _Version) -> EntityBody:
        body = version.body
        if isinstance(body, DossierBody):
            slices = sorted(
                (
                    s.current().data
                    for s in self.live_slices()
                    if s.dossier_id == version.identity_id
                ),
                key=lambda s: (s.ordinal, s.filename),
            )
            body = replace(body, slices=tuple(slices))
        return body


class LibraryStore:
    """Committed state shared by every unit of work it creates."""

    def __init__(self, *, now: Callable[[], datetime] | None = None) -> None:
        self.state = LibraryState()
        self.revision = 0
        self.commits = 0
        self._now = now or (lambda: datetime.now(UTC))

    def now(self) -> datetime:
        return self._now()

    def uow(self) -> "InMemoryLibraryUnitOfWork":
        return InMemoryLibraryUnitOfWork(self)

    # ── seeding (committed directly, for test arrangement) ──

    def seed(
        self,
        body: EntityBody,
        *,
        scope: LibraryScope | None = None,
        status: VersionStatus = VersionStatus.PUBLISHED,
        inherited: InheritedValues | None = None,
        archived: bool = False,
    ) -> int:
        """Create an identity with one version; references resolve leniently (missing slugs
        are skipped). Returns the identity id."""
        scope = scope or LibraryScope.shared()
        kind = kind_of(body)
        s = self.state
        identity = _Identity(s.new_id(), kind, body.slug, _owner(kind, scope), "seed")
        s.identities[identity.id] = identity
        _associate(s, identity, scope)
        self.add_version(identity.id, body, status=status, inherited=inherited, scope=scope)
        if archived:
            identity.archived_at = self.now()
            identity.archived_by = "seed"
        return identity.id

    def add_version(
        self,
        identity_id: int,
        body: EntityBody,
        *,
        status: VersionStatus,
        inherited: InheritedValues | None = None,
        scope: LibraryScope | None = None,
        move_pointer: bool = True,
    ) -> int:
        """Append a committed version (e.g. the ingestor's draft beside a published one)."""
        s = self.state
        identity = s.identities[identity_id]
        refs = _resolve(s, body, scope or LibraryScope(identity.tenant_id), strict=False)
        number = 1 + max(
            (v.version for v in s.versions.values() if v.identity_id == identity_id), default=0
        )
        now = self.now()
        version = _Version(
            s.new_id(),
            identity_id,
            number,
            status,
            body,
            refs,
            inherited or InheritedValues.initial(identity.kind),
            "seed",
            now,
            now if status is VersionStatus.PUBLISHED else None,
        )
        s.versions[version.id] = version
        if status is VersionStatus.PUBLISHED and move_pointer:
            identity.published_version_id = version.id
        if isinstance(body, DossierBody):
            _save_slices(s, identity_id, body.slices)
        return version.id

    def seed_visual_artifact(self, path: str, category: str) -> int:
        artifact_id = self.state.new_id()
        self.state.visual_artifacts[artifact_id] = (path, category)
        return artifact_id

    def identity(self, kind: EntityKind, slug: str, scope: LibraryScope | None = None) -> int:
        found = self.state.in_library(kind, slug, scope or LibraryScope.shared())
        if found is None:
            raise KeyError(slug)
        return found.id

    def versions_of(self, identity_id: int) -> list[tuple[int, VersionStatus]]:
        return sorted(
            (v.version, v.status)
            for v in self.state.versions.values()
            if v.identity_id == identity_id
        )

    def inherited_of(self, identity_id: int) -> InheritedValues:
        identity = self.state.identities[identity_id]
        current = self.state.current(identity)
        assert current is not None
        return current.inherited

    def is_archived(self, identity_id: int) -> bool:
        return self.state.identities[identity_id].archived_at is not None

    def add_run(self, squad_id: int) -> None:
        """A run of the squad (what an ``orch_run`` row is for the SQL library)."""
        self.state.squads_with_runs.add(squad_id)

    def exists(self, identity_id: int) -> bool:
        return identity_id in self.state.identities


def _owner(kind: EntityKind, scope: LibraryScope) -> str | None:
    """The identity's library: none for a squad (D-1/D-8), the scope's for the rest."""
    return None if kind is EntityKind.SQUAD else scope.tenant_id


def _associate(s: LibraryState, identity: _Identity, scope: LibraryScope) -> None:
    """A squad created with a customer scope is associated with that customer (AUD-12)."""
    if identity.kind is EntityKind.SQUAD and scope.tenant_id is not None:
        s.squad_tenants.setdefault(identity.id, set()).add(scope.tenant_id)


# ───────────────────────── reference resolution ─────────────────────────


def _resolve(
    s: LibraryState, body: EntityBody, scope: LibraryScope, *, strict: bool
) -> ResolvedReferences:
    missing: list[str] = []
    if isinstance(body, SquadBody):
        scope = LibraryScope.shared()  # D-9: a squad's references resolve in the shared library

    def pick(kind: EntityKind, slugs: Iterable[str], label: str) -> dict[str, int]:
        visible = s.visible_active(kind, scope)
        found: dict[str, int] = {}
        for slug in dict.fromkeys(slugs):
            if slug in visible:
                found[slug] = visible[slug].id
            else:
                missing.append(f"{label} '{slug}'")
        return found

    def artifact(path: str, category: str) -> dict[str, int]:
        for artifact_id, (p, c) in s.visual_artifacts.items():
            if (p, c) == (path, category):
                return {path: artifact_id}
        missing.append(f"visual artifact '{path}' of category '{category}'")
        return {}

    refs = ResolvedReferences()
    match body:
        case AgentBody():
            methods = pick(EntityKind.METHOD, (m.method_slug for m in body.methods), "method")
            dossiers = pick(EntityKind.DOSSIER, (d.dossier_slug for d in body.dossiers), "dossier")
            slices: dict[tuple[str, str], int] = {}
            for link in body.dossiers:
                for sl in link.slices:
                    slice_id = next(
                        (
                            x.id
                            for x in s.live_slices()
                            if x.dossier_id == dossiers.get(link.dossier_slug)
                            and x.filename == sl.filename
                        ),
                        None,
                    )
                    if slice_id is None:
                        missing.append(f"slice of dossier '{link.dossier_slug}': '{sl.filename}'")
                    else:
                        slices[(link.dossier_slug, sl.filename)] = slice_id
            refs = ResolvedReferences(methods=methods, dossiers=dossiers, slices=slices)
        case MethodBody():
            arts = (
                artifact(body.visual_artifact_path, "method") if body.visual_artifact_path else {}
            )
            refs = ResolvedReferences(visual_artifacts=arts)
        case SquadBody():
            agent_slugs = [s.agent_slug for s in body.seats if s.agent_slug]
            if body.synthesizer_fallback_agent_slug:
                agent_slugs.append(body.synthesizer_fallback_agent_slug)
            agents = pick(EntityKind.AGENT, agent_slugs, "agent")
            dossiers = pick(
                EntityKind.DOSSIER,
                (s.dossier_slug for s in body.seats if s.dossier_slug),
                "dossier",
            )
            methods = (
                pick(EntityKind.METHOD, [body.quality_gate_rubric], "method")
                if body.quality_gate_rubric
                else {}
            )
            arts = artifact(body.readout_template, "readout") if body.readout_template else {}
            refs = ResolvedReferences(
                agents=agents, methods=methods, dossiers=dossiers, visual_artifacts=arts
            )
        case DossierBody():
            refs = ResolvedReferences()
    if missing and strict:
        raise InvalidReferenceError(missing)
    return refs


def _save_slices(
    s: LibraryState, dossier_id: int, slices: Sequence[DossierSlice]
) -> tuple[SliceChange, ...]:
    changes: list[SliceChange] = []
    for data in slices:
        existing = _live_slice(s, dossier_id, data.filename)
        if existing is None:
            existing = _Slice(s.new_id(), dossier_id, data.filename)
            s.slices[existing.id] = existing
        elif (
            existing.current().status is VersionStatus.PUBLISHED
            and not existing.current().data.content_differs(data)
        ):
            continue
        number = 1 + max((v.version for v in existing.versions), default=0)
        existing.versions.append(_SliceVersion(s.new_id(), number, VersionStatus.PUBLISHED, data))
        changes.append(SliceChange(existing.id, number, data))
    return tuple(changes)


def _live_slice(s: LibraryState, dossier_id: int, filename: str) -> _Slice | None:
    return next(
        (x for x in s.live_slices() if x.dossier_id == dossier_id and x.filename == filename),
        None,
    )


# ───────────────────────── sub-ports ─────────────────────────


class _Reader:
    def __init__(self, s: LibraryState) -> None:
        self._s = s

    async def list_page(
        self, kind: EntityKind, scope: LibraryScope, page: PageRequest
    ) -> Page[Summary]:
        position = page.position()
        after = str(position["slug"]) if position and position.get("slug") is not None else None
        rows = sorted(
            (
                i
                for i in self._s.identities.values()
                if i.kind is kind
                and (kind is EntityKind.SQUAD or i.tenant_id == scope.tenant_id)
                and i.archived_at is None
            ),
            key=lambda i: i.slug,
        )
        if after is not None:
            rows = [i for i in rows if i.slug > after]
        summaries = [x for x in (self._summary(i) for i in rows) if x is not None]
        items = summaries[: page.limit]
        more = len(summaries) > page.limit
        cursor = encode_cursor({"slug": items[-1].slug}) if more and items else None
        return Page(tuple(items), cursor)

    async def list_readouts(self) -> tuple[str, ...]:
        return tuple(sorted(p for p, c in self._s.visual_artifacts.values() if c == "readout"))

    async def list_archived(self, kind: EntityKind, scope: LibraryScope) -> tuple[Summary, ...]:
        rows = sorted(
            (
                i
                for i in self._s.identities.values()
                if i.kind is kind
                and (kind is EntityKind.SQUAD or i.tenant_id == scope.tenant_id)
                and i.archived_at is not None
            ),
            key=lambda i: i.slug,
        )
        found: list[Summary] = []
        for identity in rows:
            summary = self._summary(identity)
            if summary is not None:
                found.append(
                    replace(
                        summary,
                        archived_at=identity.archived_at,
                        archived_by=identity.archived_by,
                    )
                )
        return tuple(found)

    def _summary(self, identity: _Identity) -> Summary | None:
        version = self._s.current(identity)
        if version is None:
            return None
        body = version.body
        summary = Summary(
            kind=identity.kind,
            identity_id=identity.id,
            slug=identity.slug,
            name=body.name,
            description=body.description,
            version=version.version,
            status=version.status,
            updated_at=version.created_at,
        )
        match body:
            case AgentBody():
                return replace(
                    summary,
                    archetype=body.archetype.value,
                    avatar_url=body.avatar_url,
                    group_label=body.group_label,
                    traits=body.traits,
                )
            case MethodBody():
                return replace(summary, method_kind=body.kind.value)
            case DossierBody():
                count = sum(1 for x in self._s.live_slices() if x.dossier_id == identity.id)
                return replace(summary, slices_count=count)
            case SquadBody():
                return replace(
                    summary,
                    origin=version.inherited.origin,
                    members_count=sum(1 for s in body.seats if s.agent_slug),
                )

    async def sheet(
        self, kind: EntityKind, slug: str, scope: LibraryScope
    ) -> Sheet[EntityBody] | None:
        identity = self._s.in_library(kind, slug, scope)
        if identity is None or identity.archived_at is not None:
            return None
        version = self._s.current(identity)
        if version is None:
            return None
        return Sheet(
            body=self._s.body_of(version),
            identity_id=identity.id,
            version_id=version.id,
            version=version.version,
            status=version.status,
            updated_at=version.created_at,
            published_at=version.published_at,
        )

    async def draft_sheet(self, kind: EntityKind, identity_id: int) -> Sheet[EntityBody] | None:
        drafts = [
            v
            for v in self._s.versions.values()
            if v.identity_id == identity_id and v.status is VersionStatus.DRAFT
        ]
        if not drafts:
            return None
        version = max(drafts, key=lambda v: v.version)
        return Sheet(
            body=self._s.body_of(version),
            identity_id=identity_id,
            version_id=version.id,
            version=version.version,
            status=version.status,
            updated_at=version.created_at,
            published_at=version.published_at,
        )

    async def existing_slice_filenames(self, dossier_id: int) -> frozenset[str]:
        return frozenset(x.filename for x in self._s.live_slices() if x.dossier_id == dossier_id)

    async def live_slice(self, dossier_id: int, filename: str) -> SliceChange | None:
        found = _live_slice(self._s, dossier_id, filename)
        if found is None:
            return None
        current = found.current()
        return SliceChange(found.id, current.version, current.data)

    async def cast_candidates(self, scope: LibraryScope) -> tuple[CastCandidate, ...]:
        candidates: list[CastCandidate] = []
        for slug, identity in sorted(self._s.visible_active(EntityKind.AGENT, scope).items()):
            version = self._s.current(identity)
            if version is None:
                continue
            body = self._s.body_of(version)
            if not isinstance(body, AgentBody):
                continue
            candidates.append(
                CastCandidate(
                    slug=slug,
                    name=body.name,
                    archetype=body.archetype.value,
                    description=body.description or "",
                    tensions=body.tensions,
                )
            )
        return tuple(candidates)


class _Identities:
    def __init__(self, s: LibraryState, uow: "InMemoryLibraryUnitOfWork") -> None:
        self._s = s
        self._uow = uow

    async def lock(self, kind: EntityKind, slug: str, scope: LibraryScope) -> IdentityRow | None:
        identity = self._s.in_library(kind, slug, scope)
        return _row(identity) if identity is not None else None

    async def create(
        self, kind: EntityKind, slug: str, scope: LibraryScope, *, created_by: str
    ) -> int:
        if self._s.in_library(kind, slug, scope) is not None:
            raise SlugTakenError(kind, slug)
        identity = _Identity(self._s.new_id(), kind, slug, _owner(kind, scope), created_by)
        self._s.identities[identity.id] = identity
        _associate(self._s, identity, scope)
        self._uow.created.append((kind, slug, scope.tenant_id))
        return identity.id

    async def archive(self, kind: EntityKind, identity_id: int, *, archived_by: str) -> None:
        identity = self._s.identities[identity_id]
        identity.archived_at = self._uow.store.now()
        identity.archived_by = archived_by

    async def restore(self, kind: EntityKind, slug: str, scope: LibraryScope) -> bool:
        identity = self._s.in_library(kind, slug, scope)
        if identity is None or identity.archived_at is None:
            return False
        identity.archived_at = None
        identity.archived_by = None
        return True

    async def purge(self, kind: EntityKind, identity_id: int) -> None:
        s = self._s
        for version_id in [v.id for v in s.versions.values() if v.identity_id == identity_id]:
            del s.versions[version_id]
        del s.identities[identity_id]
        s.squad_tenants.pop(identity_id, None)
        s.squads_with_runs.discard(identity_id)


def _row(identity: _Identity) -> IdentityRow:
    return IdentityRow(
        id=identity.id,
        kind=identity.kind,
        slug=identity.slug,
        tenant_id=identity.tenant_id,
        archived=identity.archived_at is not None,
        published_version_id=identity.published_version_id,
    )


class _References:
    def __init__(self, s: LibraryState) -> None:
        self._s = s

    async def resolve(self, body: EntityBody, scope: LibraryScope) -> ResolvedReferences:
        return _resolve(self._s, body, scope, strict=True)


class _Versions:
    def __init__(self, s: LibraryState, uow: "InMemoryLibraryUnitOfWork") -> None:
        self._s = s
        self._uow = uow

    async def inherited(self, kind: EntityKind, version_id: int) -> InheritedValues:
        return self._s.versions[version_id].inherited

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
        version = self._s.versions[version_id]
        if version.status is not VersionStatus.DRAFT:
            raise InvalidTransitionError("a published version is immutable")
        version.body = body
        version.refs = refs
        version.inherited = inherited
        version.content_hash = content_hash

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
        ref = self._insert(
            identity_id,
            VersionStatus.PUBLISHED,
            body=body,
            refs=refs,
            inherited=inherited,
            content_hash=content_hash,
        )
        self._s.identities[identity_id].published_version_id = ref.version_id
        return ref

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
        if any(
            v.identity_id == identity_id and v.status is VersionStatus.DRAFT
            for v in self._s.versions.values()
        ):  # INV-08: one draft per identity
            raise ConcurrentModificationError("the item changed concurrently; retry")
        return self._insert(
            identity_id,
            VersionStatus.DRAFT,
            body=body,
            refs=refs,
            inherited=inherited,
            content_hash=content_hash,
        )

    def _insert(
        self,
        identity_id: int,
        status: VersionStatus,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        s = self._s
        number = 1 + max(
            (v.version for v in s.versions.values() if v.identity_id == identity_id), default=0
        )
        now = self._uow.store.now()
        version = _Version(
            s.new_id(),
            identity_id,
            number,
            status,
            body,
            refs,
            inherited,
            content_hash,
            now,
            now if status is VersionStatus.PUBLISHED else None,
        )
        s.versions[version.id] = version
        return VersionRef(version.id, number, status)

    async def save_slices(
        self, dossier_id: int, slices: Sequence[DossierSlice]
    ) -> tuple[SliceChange, ...]:
        return _save_slices(self._s, dossier_id, slices)

    async def remove_slice(self, slice_id: int) -> None:
        self._s.slices[slice_id].removed = True

    async def move_slice(self, slice_id: int, dossier_id: int) -> None:
        moving = self._s.slices[slice_id]
        if _live_slice(self._s, dossier_id, moving.filename) is not None:
            raise ConflictError("the target dossier already has a document with this name")
        moving.dossier_id = dossier_id


class _Usage:
    def __init__(self, s: LibraryState) -> None:
        self._s = s

    async def who_uses(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        found: set[Reference] = set()
        for identity in self._s.identities.values():
            if identity.archived_at is not None:
                continue
            version = self._s.current(identity)
            if version is None or not self._references(version, kind, identity_id):
                continue
            found.add(Reference(identity.kind, identity.slug, version.body.name))
        return tuple(sorted(found))

    async def who_uses_slice(self, slice_id: int) -> tuple[Reference, ...]:
        found: set[Reference] = set()
        for identity in self._s.identities.values():
            if identity.archived_at is not None or identity.kind is not EntityKind.AGENT:
                continue
            version = self._s.current(identity)
            if version is not None and slice_id in version.refs.slices.values():
                found.add(Reference(identity.kind, identity.slug, version.body.name))
        return tuple(sorted(found))

    async def who_pins(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        found: set[Reference] = set()
        for identity in self._s.identities.values():
            versions = [v for v in self._s.versions.values() if v.identity_id == identity.id]
            if not any(self._references(v, kind, identity_id) for v in versions):
                continue
            current = self._s.current(identity)
            assert current is not None
            found.add(Reference(identity.kind, identity.slug, current.body.name))
        return tuple(sorted(found))

    async def has_runs(self, squad_id: int) -> bool:
        return squad_id in self._s.squads_with_runs

    def _references(self, version: _Version, kind: EntityKind, target: int) -> bool:
        refs = version.refs
        match kind:
            case EntityKind.AGENT:
                return target in refs.agents.values()
            case EntityKind.METHOD:
                return target in refs.methods.values()
            case EntityKind.DOSSIER:
                via_slice = any(
                    self._s.slices[slice_id].dossier_id == target
                    for slice_id in refs.slices.values()
                )
                return target in refs.dossiers.values() or via_slice
            case EntityKind.SQUAD:
                return False


class _Workflows:
    def __init__(self, s: LibraryState, uow: "InMemoryLibraryUnitOfWork") -> None:
        self._s = s
        self._uow = uow

    def _squad(self, slug: str, scope: LibraryScope) -> _Identity | None:
        identity = self._s.in_library(EntityKind.SQUAD, slug, scope)
        return identity if identity is not None and identity.archived_at is None else None

    def _info(self, identity: _Identity, version: _Version) -> WorkflowVersionInfo:
        return WorkflowVersionInfo(
            version_id=version.id,
            version=version.version,
            status=version.status,
            created_at=version.created_at,
            published_at=version.published_at,
            is_active=identity.published_version_id == version.id,
        )

    async def list_versions(
        self, slug: str, scope: LibraryScope
    ) -> tuple[WorkflowVersionInfo, ...] | None:
        identity = self._squad(slug, scope)
        if identity is None:
            return None
        own = sorted(
            (v for v in self._s.versions.values() if v.identity_id == identity.id),
            key=lambda v: v.version,
        )
        return tuple(self._info(identity, v) for v in own)

    async def lock_version(
        self, slug: str, version: int, scope: LibraryScope
    ) -> tuple[IdentityRow, WorkflowVersionInfo] | None:
        identity = self._squad(slug, scope)
        if identity is None:
            return None
        for v in self._s.versions.values():
            if v.identity_id == identity.id and v.version == version:
                return _row(identity), self._info(identity, v)
        return None

    async def publish_blockers(self, version_id: int) -> tuple[str, ...]:
        version = self._s.versions[version_id]
        body = version.body
        blockers: list[str] = []
        if isinstance(body, SquadBody):
            if not body.phases:
                blockers.append("the version has no phases")
            blockers += vacant_seat_problems(s.ordinal for s in body.seats if not s.agent_slug)
        targets = [
            *((EntityKind.AGENT, slug, i) for slug, i in version.refs.agents.items()),
            *((EntityKind.METHOD, slug, i) for slug, i in version.refs.methods.items()),
            *((EntityKind.DOSSIER, slug, i) for slug, i in version.refs.dossiers.items()),
        ]
        for kind, slug, target_id in targets:
            target = self._s.identities[target_id]
            if target.archived_at is not None or target.published_version_id is None:
                blockers.append(f"{kind.value} '{slug}' is not published")
        return tuple(blockers)

    async def publish(self, identity_id: int, version_id: int) -> None:
        version = self._s.versions[version_id]
        if version.status is not VersionStatus.DRAFT:
            raise InvalidTransitionError("only a draft can be published")
        version.status = VersionStatus.PUBLISHED
        version.published_at = self._uow.store.now()
        self._s.identities[identity_id].published_version_id = version_id

    async def activate(self, identity_id: int, version_id: int) -> None:
        if self._s.versions[version_id].status is not VersionStatus.PUBLISHED:
            raise InvalidTransitionError("only a published version can be activated")
        self._s.identities[identity_id].published_version_id = version_id

    async def unpublish(self, identity_id: int) -> None:
        self._s.identities[identity_id].published_version_id = None


# ───────────────────────── unit of work ─────────────────────────


class InMemoryLibraryUnitOfWork:
    def __init__(self, store: LibraryStore) -> None:
        self.store = store
        self.created: list[tuple[EntityKind, str, str | None]] = []
        self._base = store.revision
        self._s = copy.deepcopy(store.state)
        self.committed = False

    async def __aenter__(self) -> Self:
        self._base = self.store.revision
        self._s = copy.deepcopy(self.store.state)
        self.created = []
        return self

    async def __aexit__(
        self,
        exc_type: type[BaseException] | None,
        exc: BaseException | None,
        tb: TracebackType | None,
    ) -> None:
        return None

    async def commit(self) -> None:
        if self.store.revision != self._base:
            committed = self.store.state
            for kind, slug, tenant_id in self.created:
                if committed.in_library(kind, slug, LibraryScope(tenant_id)) is not None:
                    raise SlugTakenError(kind, slug)
            raise ConcurrentModificationError("the library changed since this unit of work began")
        self.store.state = self._s
        self.store.revision += 1
        self.store.commits += 1
        self.committed = True

    async def rollback(self) -> None:
        self._s = copy.deepcopy(self.store.state)

    @property
    def reader(self) -> _Reader:
        return _Reader(self._s)

    @property
    def identities(self) -> _Identities:
        return _Identities(self._s, self)

    @property
    def references(self) -> _References:
        return _References(self._s)

    @property
    def versions(self) -> _Versions:
        return _Versions(self._s, self)

    @property
    def usage(self) -> _Usage:
        return _Usage(self._s)

    @property
    def workflows(self) -> _Workflows:
        return _Workflows(self._s, self)
