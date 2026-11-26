"""``workflows`` use cases: list, inspect, publish and activate versions of a squad (WF-01..04).

Publishing has no v3 route; it follows the mechanics v3 keeps unused
(``versioning.publish`` + the INV-11 gate of ``validators.publish_gate``): a draft becomes
``published`` and the squad points to it, only if it has phases and every item it references
is active and published. Activating re-points the squad to an already published version, so
an admin can roll back. Unpublishing leaves the squad with no active version (the engine stops
running it) and a draft to edit and republish: the one there is, or a copy of the latest
version as version N+1 — a published version is immutable (INV-10), so it is never turned
back. Runs already started keep the version they reference.
"""

from app.modules.admin.application.ports.inbound.workflows import (
    WorkflowDetails,
    WorkflowVersionDetails,
)
from app.modules.admin.application.ports.integrations import (
    CatalogChangeListener,
    ExecutableWorkflowView,
)
from app.modules.admin.application.ports.library import (
    IdentityRow,
    LibraryUnitOfWork,
    WorkflowVersionInfo,
)
from app.modules.admin.domain.canonical import content_hash
from app.modules.admin.domain.entities import EntityKind, VersionStatus
from app.modules.admin.domain.errors import InvalidBodyError
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.application.unit_of_work import UnitOfWorkFactory
from app.shared.domain.errors import InvalidTransitionError, NotFoundError

from ._common import announce_change

type LibraryUowFactory = UnitOfWorkFactory[LibraryUnitOfWork]


def _workflow_not_found(key: str) -> NotFoundError:
    return NotFoundError(f"workflow '{key}' not found")


def _version_not_found(key: str, version: int) -> NotFoundError:
    return NotFoundError(f"workflow '{key}' has no version {version}")


async def _lock(
    uow: LibraryUnitOfWork, key: str, version: int, scope: LibraryScope
) -> tuple[IdentityRow, WorkflowVersionInfo]:
    found = await uow.workflows.lock_version(key, version, scope)
    if found is None:
        if await uow.workflows.list_versions(key, scope) is None:
            raise _workflow_not_found(key)
        raise _version_not_found(key, version)
    return found


async def _info_after(
    uow: LibraryUnitOfWork, key: str, version: int, scope: LibraryScope
) -> WorkflowVersionInfo:
    versions = await uow.workflows.list_versions(key, scope) or ()
    return next(v for v in versions if v.version == version)


class GetWorkflowUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory) -> None:
        self._uow_factory = uow_factory

    async def execute(self, key: str, principal: Principal, scope: LibraryScope) -> WorkflowDetails:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            versions = await uow.workflows.list_versions(key, scope)
        if versions is None:
            raise _workflow_not_found(key)
        active = next((v for v in versions if v.is_active), None)
        return WorkflowDetails(key=key, active=active, versions=versions)


class GetWorkflowVersionUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, view: ExecutableWorkflowView) -> None:
        self._uow_factory = uow_factory
        self._view = view

    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionDetails:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            versions = await uow.workflows.list_versions(key, scope)
        if versions is None:
            raise _workflow_not_found(key)
        info = next((v for v in versions if v.version == version), None)
        if info is None:
            raise _version_not_found(key, version)
        executable = await self._view.get(info.version_id, scope)
        return WorkflowVersionDetails(key=key, info=info, executable=executable)


class PublishWorkflowVersionUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, listener: CatalogChangeListener) -> None:
        self._uow_factory = uow_factory
        self._listener = listener

    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            identity, info = await _lock(uow, key, version, scope)
            if info.status is not VersionStatus.DRAFT:
                raise InvalidTransitionError(
                    f"workflow '{key}' version {version} is already published"
                )
            blockers = await uow.workflows.publish_blockers(info.version_id)
            if blockers:
                raise InvalidBodyError(blockers)
            await uow.workflows.publish(identity.id, info.version_id)
            published = await _info_after(uow, key, version, scope)
            await uow.commit()
        await announce_change(self._listener, EntityKind.SQUAD, key, scope)
        return published


class ActivateWorkflowVersionUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, listener: CatalogChangeListener) -> None:
        self._uow_factory = uow_factory
        self._listener = listener

    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo:
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            identity, info = await _lock(uow, key, version, scope)
            if info.status is not VersionStatus.PUBLISHED:
                raise InvalidTransitionError(
                    f"workflow '{key}' version {version} is a draft; publish it first"
                )
            await uow.workflows.activate(identity.id, info.version_id)
            activated = await _info_after(uow, key, version, scope)
            await uow.commit()
        await announce_change(self._listener, EntityKind.SQUAD, key, scope)
        return activated


class UnpublishWorkflowUseCase:
    def __init__(self, *, uow_factory: LibraryUowFactory, listener: CatalogChangeListener) -> None:
        self._uow_factory = uow_factory
        self._listener = listener

    async def execute(
        self, key: str, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo:
        """The draft the squad is left with. No active version → 409."""
        require_mjv_admin(principal)
        async with self._uow_factory() as uow:
            versions = await uow.workflows.list_versions(key, scope)
            if versions is None:
                raise _workflow_not_found(key)
            active = next((v for v in versions if v.is_active), None)
            if active is None:
                raise InvalidTransitionError(f"workflow '{key}' is not published")
            identity, _ = await _lock(uow, key, active.version, scope)
            await uow.workflows.unpublish(identity.id)
            if not any(v.status is VersionStatus.DRAFT for v in versions):
                await _copy_latest_as_draft(uow, identity.id, key, scope)
            after = await uow.workflows.list_versions(key, scope) or ()
            draft = next(v for v in after if v.status is VersionStatus.DRAFT)
            await uow.commit()
        await announce_change(self._listener, EntityKind.SQUAD, key, scope)
        return draft


async def _copy_latest_as_draft(
    uow: LibraryUnitOfWork, identity_id: int, key: str, scope: LibraryScope
) -> None:
    """Version N+1 as a draft, same content as N. With the pointer cleared, the sheet is the
    latest version."""
    sheet = await uow.reader.sheet(EntityKind.SQUAD, key, scope)
    if sheet is None:
        raise _workflow_not_found(key)
    await uow.versions.insert_draft(
        EntityKind.SQUAD,
        identity_id,
        body=sheet.body,
        refs=await uow.references.resolve(sheet.body, scope),
        inherited=await uow.versions.inherited(EntityKind.SQUAD, sheet.version_id),
        content_hash=content_hash(sheet.body),
    )
