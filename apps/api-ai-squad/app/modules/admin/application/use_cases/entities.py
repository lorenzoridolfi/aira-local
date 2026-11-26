"""Library CRUD use cases: list, sheet, create/update, archive and restore (spec CRUD-01..09).

The observable behaviour is the v3 one of ``apps/api-ai-squad`` (``v3-reference.md``); the
save algorithm (§2) runs in one unit of work:

1. lock the identity of the scope's library (active or archived);
2. existence: create over an active slug → 409, over an archived one → 409 ("restore it");
   update of a missing or archived one → 404;
3. resolve every slug reference (one 422 listing them all), **before** the "unchanged" check;
4. a dossier update must keep every existing slice;
5. same canonical content as the current version → ``unchanged``, nothing written;
6. current version is a draft → rewrite it in place (still draft); otherwise insert version
   ``max + 1`` as published and point the identity to it, inheriting ``model`` /
   ``quality_gate_judge_model`` / ``origin`` from the current version;
7. dossier slices are versioned on their own, on every save.

Archived items have their own list (``ListArchivedEntities``) and, for squads and agents,
a purge (``PurgeEntity``, PFS-04): only an archived item, with every version; an agent cast
in any squad version, or a squad that has runs, stays (409 ``purge_blocked``).

``SaveEntity.create(..., draft=True)`` (decision AD-21, the Studio's "create squad") is the
same create, but the v1 is inserted as a draft and the identity has no published version.

``SaveEntity.save_draft`` (decision AD-15, the Studio's squad save) runs the same steps
with another version decision (:func:`~app.modules.admin.domain.drafts.draft_save_action`):
it is an upsert (missing → identity + v1 draft; archived → 409), compares against the draft
when there is one, and only ever rewrites the draft or inserts ``max + 1`` as a draft.

After the commit, the engine's catalog cache is told about the change and, for a dossier, the
slices that got a new version are scheduled for RAG ingestion. Both are best effort.
"""

from app.modules.admin.application.ports.inbound.entities import EntitySheet
from app.modules.admin.application.ports.integrations import (
    CatalogChangeListener,
    DossierSliceSync,
    SchemaChecker,
)
from app.modules.admin.application.ports.library import LibraryUnitOfWork, SliceChange
from app.modules.admin.domain.canonical import content_hash, same_content
from app.modules.admin.domain.drafts import draft_save_action
from app.modules.admin.domain.entities import (
    DossierBody,
    EntityBody,
    EntityKind,
    InheritedValues,
    MethodBody,
    VersionStatus,
    kind_of,
)
from app.modules.admin.domain.errors import (
    InUseError,
    InvalidBodyError,
    NotArchivedError,
    PurgeBlockedError,
    SlugArchivedError,
    SlugTakenError,
)
from app.modules.admin.domain.results import Reference, SaveAction, SaveResult
from app.modules.admin.domain.rules import check_slices_kept, validate_body
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Summary
from app.shared.application.pagination import Page, PageRequest
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import NotFoundError, ValidationError

from ._common import announce_change, dossier_status, sync_slices

type LibraryUowFactory = UnitOfWorkFactory[LibraryUnitOfWork]


def _not_found(kind: EntityKind, slug: str) -> NotFoundError:
    return NotFoundError(f"{kind.value} '{slug}' not found")


def _check_target(kind: EntityKind, slug: str, body: EntityBody) -> None:
    if kind_of(body) is not kind:
        raise ValidationError(f"the body is not a {kind.value}")
    if body.slug != slug:
        # Renaming is not updating: the slug is the identity other items point to.
        raise ValidationError(f"the body slug ({body.slug!r}) differs from the path")


class ListEntitiesUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, kind: EntityKind, page: PageRequest, principal: Principal, scope: LibraryScope
    ) -> Page[Summary]:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            return await uow.reader.list_page(kind, scope, page)


class ListReadoutsUseCase:
    """The deliverable templates the library has (22/10): the Studio offers only these, so a
    template the database lacks never reaches the PUT as a 422."""

    def __init__(self, *, uow_factory: LibraryUowFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, principal: Principal) -> tuple[str, ...]:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            return await uow.reader.list_readouts()


class ListArchivedEntitiesUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, kind: EntityKind, principal: Principal, scope: LibraryScope
    ) -> tuple[Summary, ...]:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            return await uow.reader.list_archived(kind, scope)


class GetEntityUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, slice_sync: DossierSliceSync) -> None:
        self._uow_factory = uow_factory
        self._slice_sync = slice_sync

    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> EntitySheet:
        require_mjv_admin(principal)
        return await read_sheet(self._uow_factory, self._slice_sync, kind, slug, scope)


async def read_sheet(
    uow_factory: LibraryUowFactory,
    slice_sync: DossierSliceSync,
    kind: EntityKind,
    slug: str,
    scope: LibraryScope,
) -> EntitySheet:
    """The sheet of an active item of the scope; a dossier also carries its RAG status."""
    async with uow_factory() as uow:
        sheet = await uow.reader.sheet(kind, slug, scope)
    if sheet is None:
        raise _not_found(kind, slug)
    status = None
    if kind is EntityKind.DOSSIER:
        status = await dossier_status(slice_sync, sheet.identity_id)
    return EntitySheet(sheet=sheet, ingestion_status=status)


class SaveEntityUseCase:
    def __init__(
        self,
        *,
        uow_factory: LibraryUowFactory,
        schema_checker: SchemaChecker,
        listener: CatalogChangeListener,
        slice_sync: DossierSliceSync,
    ) -> None:
        self._uow_factory = uow_factory
        self._schema_checker = schema_checker
        self._listener = listener
        self._slice_sync = slice_sync

    async def create(
        self, body: EntityBody, principal: Principal, scope: LibraryScope, *, draft: bool = False
    ) -> SaveResult:
        require_mjv_admin(principal)
        self._validate(body)
        return await self._save(body, principal, scope, creating=True, draft=draft)

    async def update(
        self,
        kind: EntityKind,
        slug: str,
        body: EntityBody,
        principal: Principal,
        scope: LibraryScope,
    ) -> SaveResult:
        require_mjv_admin(principal)
        _check_target(kind, slug, body)
        self._validate(body)
        return await self._save(body, principal, scope, creating=False)

    async def save_draft(
        self,
        kind: EntityKind,
        slug: str,
        body: EntityBody,
        principal: Principal,
        scope: LibraryScope,
    ) -> SaveResult:
        """Draft-mode upsert (decision AD-15): same lock, validation and reference checks as
        :meth:`update`, but the version decision is :func:`draft_save_action` and nothing is
        ever published (publishing is ``PublishWorkflowVersion``)."""
        require_mjv_admin(principal)
        _check_target(kind, slug, body)
        self._validate(body)
        changes: tuple[SliceChange, ...] = ()
        async with self._uow_factory() as uow:
            row = await uow.identities.lock(kind, slug, scope)
            if row is not None and row.archived:
                raise SlugArchivedError(kind, slug)

            refs = await uow.references.resolve(body, scope)
            draft = current = None
            if row is not None:
                if isinstance(body, DossierBody):
                    existing = await uow.reader.existing_slice_filenames(row.id)
                    check_slices_kept(existing, body)
                draft = await uow.reader.draft_sheet(kind, row.id)
                if draft is None:
                    current = await uow.reader.sheet(kind, slug, scope)
            base = draft or current
            action = draft_save_action(
                body,
                exists=row is not None,
                draft=draft.body if draft is not None else None,
                published=current.body if current is not None else None,
            )
            if action is SaveAction.UNCHANGED and base is not None:
                return SaveResult(slug, base.version, base.status, SaveAction.UNCHANGED)

            digest = content_hash(body)
            inherited = (
                await uow.versions.inherited(kind, base.version_id)
                if base is not None
                else InheritedValues.initial(kind)
            )
            if row is None:
                identity_id = await uow.identities.create(
                    kind, slug, scope, created_by=principal.sub
                )
            else:
                identity_id = row.id
            if action is SaveAction.DRAFT_SAVED and draft is not None:
                await uow.versions.rewrite_draft(
                    kind,
                    draft.version_id,
                    body=body,
                    refs=refs,
                    inherited=inherited,
                    content_hash=digest,
                )
                result = SaveResult(slug, draft.version, VersionStatus.DRAFT, action)
            else:
                ref = await uow.versions.insert_draft(
                    kind,
                    identity_id,
                    body=body,
                    refs=refs,
                    inherited=inherited,
                    content_hash=digest,
                )
                result = SaveResult(slug, ref.version, ref.status, action)

            if isinstance(body, DossierBody):
                changes = await uow.versions.save_slices(identity_id, body.slices)
            await uow.commit()

        await announce_change(self._listener, kind, slug, scope)
        await sync_slices(self._slice_sync, identity_id, scope, changes)
        return result

    def _validate(self, body: EntityBody) -> None:
        validate_body(body)
        if isinstance(body, MethodBody) and body.output_schema is not None:
            problems = self._schema_checker.problems(body.output_schema)
            if problems:
                raise InvalidBodyError([f"output_schema: {p}" for p in problems])

    async def _save(
        self,
        body: EntityBody,
        principal: Principal,
        scope: LibraryScope,
        *,
        creating: bool,
        draft: bool = False,
    ) -> SaveResult:
        kind = kind_of(body)
        changes: tuple[SliceChange, ...] = ()
        async with self._uow_factory() as uow:
            row = await uow.identities.lock(kind, body.slug, scope)
            if creating and row is not None:
                if row.archived:
                    raise SlugArchivedError(kind, body.slug)
                raise SlugTakenError(kind, body.slug)
            if not creating and (row is None or row.archived):
                raise _not_found(kind, body.slug)

            refs = await uow.references.resolve(body, scope)
            digest = content_hash(body)

            if row is None:
                identity_id = await uow.identities.create(
                    kind, body.slug, scope, created_by=principal.sub
                )
                insert_first = uow.versions.insert_draft if draft else uow.versions.insert_published
                ref = await insert_first(
                    kind,
                    identity_id,
                    body=body,
                    refs=refs,
                    inherited=InheritedValues.initial(kind),
                    content_hash=digest,
                )
                result = SaveResult(body.slug, ref.version, ref.status, SaveAction.CREATED)
            else:
                identity_id = row.id
                if isinstance(body, DossierBody):
                    existing = await uow.reader.existing_slice_filenames(identity_id)
                    check_slices_kept(existing, body)
                current = await uow.reader.sheet(kind, body.slug, scope)
                if current is not None and same_content(current.body, body):
                    return SaveResult(
                        body.slug, current.version, current.status, SaveAction.UNCHANGED
                    )
                inherited = (
                    await uow.versions.inherited(kind, current.version_id)
                    if current is not None
                    else InheritedValues.initial(kind)
                )
                if current is not None and current.status is VersionStatus.DRAFT:
                    await uow.versions.rewrite_draft(
                        kind,
                        current.version_id,
                        body=body,
                        refs=refs,
                        inherited=inherited,
                        content_hash=digest,
                    )
                    result = SaveResult(
                        body.slug, current.version, VersionStatus.DRAFT, SaveAction.DRAFT_SAVED
                    )
                else:
                    ref = await uow.versions.insert_published(
                        kind,
                        identity_id,
                        body=body,
                        refs=refs,
                        inherited=inherited,
                        content_hash=digest,
                    )
                    result = SaveResult(body.slug, ref.version, ref.status, SaveAction.NEW_VERSION)

            if isinstance(body, DossierBody):
                changes = await uow.versions.save_slices(identity_id, body.slices)
            await uow.commit()

        await announce_change(self._listener, kind, body.slug, scope)
        await sync_slices(self._slice_sync, identity_id, scope, changes)
        return result


class ArchiveEntityUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, listener: CatalogChangeListener) -> None:
        self._uow_factory = uow_factory
        self._listener = listener

    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> None:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            row = await uow.identities.lock(kind, slug, scope)
            if row is None or row.archived:
                raise _not_found(kind, slug)
            references = await uow.usage.who_uses(kind, row.id)
            if references:
                raise InUseError(kind, slug, references)
            await uow.identities.archive(kind, row.id, archived_by=principal.sub)
            await uow.commit()
        await announce_change(self._listener, kind, slug, scope)


class GetUsageUseCase:
    """Who references an item: the warning shown before archiving it (the archive re-checks
    under the lock, since this answer may be stale by then)."""

    def __init__(self, *, uow_factory: LibraryUowFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> tuple[Reference, ...]:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            sheet = await uow.reader.sheet(kind, slug, scope)
            if sheet is None:
                raise _not_found(kind, slug)
            return await uow.usage.who_uses(kind, sheet.identity_id)


class RestoreEntityUseCase:
    def __init__(
        self,
        *,
        uow_factory: LibraryUowFactory,
        listener: CatalogChangeListener,
        slice_sync: DossierSliceSync,
    ) -> None:
        self._uow_factory = uow_factory
        self._listener = listener
        self._slice_sync = slice_sync

    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> EntitySheet:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            if not await uow.identities.restore(kind, slug, scope):
                # Missing and not archived are the same answer, as in v3.
                raise NotFoundError(f"{kind.value} '{slug}' is not archived")
            await uow.commit()
        await announce_change(self._listener, kind, slug, scope)
        return await read_sheet(self._uow_factory, self._slice_sync, kind, slug, scope)


class PurgeEntityUseCase:
    """Delete an archived squad or agent for good (PFS-04). Archiving reserves the slug;
    purging is the only way to free it."""

    def __init__(self, *, uow_factory: LibraryUowFactory, listener: CatalogChangeListener) -> None:
        self._uow_factory = uow_factory
        self._listener = listener

    async def execute(
        self, kind: EntityKind, slug: str, principal: Principal, scope: LibraryScope
    ) -> None:
        require_mjv_admin(principal)
        if not kind.purgeable:
            raise ValidationError(f"a {kind.value} is only archived, never purged")
        async with self._uow_factory() as uow:
            row = await uow.identities.lock(kind, slug, scope)
            if row is None:
                raise _not_found(kind, slug)
            if not row.archived:
                raise NotArchivedError(kind, slug)
            pins = await uow.usage.who_pins(kind, row.id)
            if pins:
                raise PurgeBlockedError(
                    kind, slug, "squad versions still cast it; purge those squads first", pins
                )
            if kind is EntityKind.SQUAD and await uow.usage.has_runs(row.id):
                raise PurgeBlockedError(kind, slug, "it has runs (session history)")
            await uow.identities.purge(kind, row.id)
            await uow.commit()
        await announce_change(self._listener, kind, slug, scope)
