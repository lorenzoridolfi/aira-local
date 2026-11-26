"""Fixtures of the admin use case tests: the in-memory library, recording ports, principals."""

from dataclasses import dataclass, replace
from datetime import UTC, datetime

import pytest

from app.modules.admin.application.use_cases.entities import (
    ArchiveEntityUseCase,
    GetEntityUseCase,
    GetUsageUseCase,
    ListArchivedEntitiesUseCase,
    ListEntitiesUseCase,
    PurgeEntityUseCase,
    RestoreEntityUseCase,
    SaveEntityUseCase,
)
from app.modules.admin.application.use_cases.workflows import (
    ActivateWorkflowVersionUseCase,
    GetWorkflowUseCase,
    GetWorkflowVersionUseCase,
    PublishWorkflowVersionUseCase,
)
from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    AgentBody,
    Archetype,
    DossierBody,
    DossierSlice,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
)
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import (
    InMemoryExecutableWorkflowView,
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
    SimpleSchemaChecker,
)

SHARED = LibraryScope.shared()
ACME = LibraryScope.of_customer("acme")
T0 = datetime(2026, 10, 5, 12, tzinfo=UTC)

ADMIN = Principal(sub="admin-1", tenant_id="mjv", roles=frozenset({"mjv-admin"}))
MEMBER = Principal(
    sub="member-1",
    tenant_id="mjv",
    scopes=frozenset({"catalog:admin", "runs:read", "runs:write"}),
    roles=frozenset({"mjv-member"}),
)


def method(slug: str = "swot", **kw: object) -> MethodBody:
    return replace(MethodBody(slug=slug, name=slug.upper(), kind=MethodKind.TECHNIQUE), **kw)  # type: ignore[arg-type]


def agent(slug: str = "analista", **kw: object) -> AgentBody:
    return replace(AgentBody(slug=slug, name=slug.title(), archetype=Archetype.EXPERT), **kw)  # type: ignore[arg-type]


def dossier(slug: str = "mercado", *slices: DossierSlice, **kw: object) -> DossierBody:
    return replace(DossierBody(slug=slug, name=slug.title(), slices=slices), **kw)  # type: ignore[arg-type]


def piece(filename: str, body: str = "texto", ordinal: int = 0) -> DossierSlice:
    return DossierSlice(
        filename=filename, slice=filename.removesuffix(".md"), ordinal=ordinal, body=body
    )


def squad(
    slug: str = "comite",
    members: tuple[str, ...] = ("analista",),
    roles: tuple[SquadRole, ...] = (SquadRole("r", 0),),
    **kw: object,
) -> SquadBody:
    """v3 terms: ``members`` sit in the first role; the phases convene it by name."""
    base = SquadBody(slug=slug, name=slug.title(), phases=(SquadPhase("p1", 0),))
    base = replace(base, **kw)  # type: ignore[arg-type]
    first = roles[0].role_id if roles else "r"
    return acervo.from_v3(
        base,
        roles,
        tuple(SquadMember(a, first, i) for i, a in enumerate(members)),
        {p.phase_id: (first,) for p in base.phases},
    )


@dataclass
class Admin:
    store: LibraryStore
    listener: RecordingCatalogChangeListener
    slice_sync: RecordingDossierSliceSync
    view: InMemoryExecutableWorkflowView
    list: ListEntitiesUseCase
    get: GetEntityUseCase
    save: SaveEntityUseCase
    archive: ArchiveEntityUseCase
    restore: RestoreEntityUseCase
    list_archived: ListArchivedEntitiesUseCase
    purge: PurgeEntityUseCase
    usage: GetUsageUseCase
    get_workflow: GetWorkflowUseCase
    get_version: GetWorkflowVersionUseCase
    publish: PublishWorkflowVersionUseCase
    activate: ActivateWorkflowVersionUseCase


@pytest.fixture
def admin() -> Admin:
    store = LibraryStore(now=lambda: T0)
    listener = RecordingCatalogChangeListener()
    slice_sync = RecordingDossierSliceSync()
    view = InMemoryExecutableWorkflowView()
    uow = store.uow
    return Admin(
        store=store,
        listener=listener,
        slice_sync=slice_sync,
        view=view,
        list=ListEntitiesUseCase(uow_factory=uow),
        get=GetEntityUseCase(uow_factory=uow, slice_sync=slice_sync),
        save=SaveEntityUseCase(
            uow_factory=uow,
            schema_checker=SimpleSchemaChecker(),
            listener=listener,
            slice_sync=slice_sync,
        ),
        archive=ArchiveEntityUseCase(uow_factory=uow, listener=listener),
        restore=RestoreEntityUseCase(uow_factory=uow, listener=listener, slice_sync=slice_sync),
        list_archived=ListArchivedEntitiesUseCase(uow_factory=uow),
        purge=PurgeEntityUseCase(uow_factory=uow, listener=listener),
        usage=GetUsageUseCase(uow_factory=uow),
        get_workflow=GetWorkflowUseCase(uow_factory=uow),
        get_version=GetWorkflowVersionUseCase(uow_factory=uow, view=view),
        publish=PublishWorkflowVersionUseCase(uow_factory=uow, listener=listener),
        activate=ActivateWorkflowVersionUseCase(uow_factory=uow, listener=listener),
    )
