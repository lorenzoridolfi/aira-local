"""Bare FastAPI app with the admin routers over the in-memory library, for route tests."""

from dataclasses import dataclass

import httpx
from fastapi import FastAPI

from app.modules.admin.application.use_cases.cast import SuggestCastUseCase
from app.modules.admin.application.use_cases.entities import (
    ArchiveEntityUseCase,
    GetEntityUseCase,
    GetUsageUseCase,
    ListArchivedEntitiesUseCase,
    ListEntitiesUseCase,
    ListReadoutsUseCase,
    PurgeEntityUseCase,
    RestoreEntityUseCase,
    SaveEntityUseCase,
)
from app.modules.admin.application.use_cases.slices import SliceUseCase
from app.modules.admin.application.use_cases.workflows import (
    ActivateWorkflowVersionUseCase,
    GetWorkflowUseCase,
    GetWorkflowVersionUseCase,
    PublishWorkflowVersionUseCase,
    UnpublishWorkflowUseCase,
)
from app.modules.admin.interfaces.http.agents_router import router as agents_router
from app.modules.admin.interfaces.http.compat.router import router as compat_router
from app.modules.admin.interfaces.http.dossiers_router import router as dossiers_router
from app.modules.admin.interfaces.http.methods_router import router as methods_router
from app.modules.admin.interfaces.http.squads_router import router as squads_router
from app.modules.admin.interfaces.http.workflows_router import router as workflows_router
from app.shared.application.auth import AuthPolicy, TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwtExpectations, PemTokenVerifier
from app.shared.interfaces.http.problems import install_problem_handlers
from tests.fakes.admin_library import LibraryStore
from tests.fakes.admin_ports import (
    InMemoryExecutableWorkflowView,
    RecordingCatalogChangeListener,
    RecordingDossierSliceSync,
    ScriptedCastAdvisor,
    SimpleSchemaChecker,
)
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer

BASE = "/api/v1/admin"
POLICY = AuthPolicy(
    role_scopes={}, default_role_scopes=frozenset({"runs:read", "runs:write", "catalog:admin"})
)


@dataclass(frozen=True, slots=True)
class AdminUseCases:
    list_entities: ListEntitiesUseCase
    get_entity: GetEntityUseCase
    save_entity: SaveEntityUseCase
    archive_entity: ArchiveEntityUseCase
    restore_entity: RestoreEntityUseCase
    list_archived: ListArchivedEntitiesUseCase
    list_readouts: ListReadoutsUseCase
    dossier_slices: SliceUseCase
    purge_entity: PurgeEntityUseCase
    get_usage: GetUsageUseCase
    get_workflow: GetWorkflowUseCase
    get_workflow_version: GetWorkflowVersionUseCase
    publish_workflow_version: PublishWorkflowVersionUseCase
    activate_workflow_version: ActivateWorkflowVersionUseCase
    unpublish_workflow: UnpublishWorkflowUseCase
    suggest_cast: SuggestCastUseCase


def admin_use_cases(
    store: LibraryStore,
    listener: RecordingCatalogChangeListener,
    sync: RecordingDossierSliceSync,
    view: InMemoryExecutableWorkflowView,
    advisor: ScriptedCastAdvisor | None = None,
) -> AdminUseCases:
    uow = store.uow
    return AdminUseCases(
        list_entities=ListEntitiesUseCase(uow_factory=uow),
        get_entity=GetEntityUseCase(uow_factory=uow, slice_sync=sync),
        save_entity=SaveEntityUseCase(
            uow_factory=uow,
            schema_checker=SimpleSchemaChecker(),
            listener=listener,
            slice_sync=sync,
        ),
        archive_entity=ArchiveEntityUseCase(uow_factory=uow, listener=listener),
        restore_entity=RestoreEntityUseCase(uow_factory=uow, listener=listener, slice_sync=sync),
        list_archived=ListArchivedEntitiesUseCase(uow_factory=uow),
        list_readouts=ListReadoutsUseCase(uow_factory=uow),
        dossier_slices=SliceUseCase(uow_factory=uow, listener=listener, slice_sync=sync),
        purge_entity=PurgeEntityUseCase(uow_factory=uow, listener=listener),
        get_usage=GetUsageUseCase(uow_factory=uow),
        get_workflow=GetWorkflowUseCase(uow_factory=uow),
        get_workflow_version=GetWorkflowVersionUseCase(uow_factory=uow, view=view),
        publish_workflow_version=PublishWorkflowVersionUseCase(uow_factory=uow, listener=listener),
        activate_workflow_version=ActivateWorkflowVersionUseCase(
            uow_factory=uow, listener=listener
        ),
        unpublish_workflow=UnpublishWorkflowUseCase(uow_factory=uow, listener=listener),
        suggest_cast=SuggestCastUseCase(
            uow_factory=uow, advisor=advisor if advisor is not None else ScriptedCastAdvisor()
        ),
    )


@dataclass
class Env:
    store: LibraryStore
    http: httpx.AsyncClient
    issuer: TokenIssuer
    sync: RecordingDossierSliceSync
    listener: RecordingCatalogChangeListener
    view: InMemoryExecutableWorkflowView
    advisor: ScriptedCastAdvisor

    def admin(self, customer: str | None = None) -> dict[str, str]:
        headers = self.issuer.bearer(roles=("mjv-admin",))
        if customer is not None:
            headers["x-customer-id"] = customer
        return headers


def make_app(issuer: TokenIssuer, use_cases: AdminUseCases) -> FastAPI:
    app = FastAPI()
    install_problem_handlers(app)
    app.state.authenticator = TokenAuthenticator(
        PemTokenVerifier(
            issuer.public_pem,
            JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",)),
        ),
        POLICY,
    )
    app.state.admin = use_cases
    for router in (agents_router, methods_router, dossiers_router, squads_router, workflows_router):
        app.include_router(router, prefix="/api/v1")
    app.include_router(compat_router, include_in_schema=False)
    return app
