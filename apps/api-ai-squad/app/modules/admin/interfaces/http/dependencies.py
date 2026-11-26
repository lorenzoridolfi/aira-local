"""Authorization of the admin routes: only ``mjv-admin``, and which library the call acts on.

``require_mjv_admin`` authenticates with the request authenticator of the composition root
(401 without a valid token), then demands the ``mjv-admin`` **role** of the token (403). The
role, not a scope: ``ROLE_SCOPES`` is configurable and must not open the admin to another
role (decision AD-1). Both run before the body is validated, so an anonymous or unauthorized
caller never learns anything about the body contract.

The library scope comes from ``x-customer-id`` (A-6): absent → the shared MJV library
(``tenant_id IS NULL``); present → that customer's library. A squad has no library (squad
audience D-8/D-9): the scope does not narrow its reads and writes; creating one with a
customer only associates the new squad with that customer (AUD-12). This differs on purpose from the
execution routes, where an absent header means the tenant of the token.
"""

from dataclasses import dataclass
from typing import Annotated, Protocol, cast

from fastapi import Depends, Request

from app.modules.admin.application.ports.inbound.audience import (
    GetAudienceMap,
    ReplaceSquadAudience,
    SetSquadPersonalizar,
)
from app.modules.admin.application.ports.inbound.cast import SuggestCast
from app.modules.admin.application.ports.inbound.catalog import (
    ListCatalogExperts,
    ListCatalogSquads,
)
from app.modules.admin.application.ports.inbound.client_layer import ClientLayerApi
from app.modules.admin.application.ports.inbound.entities import (
    ArchiveEntity,
    DossierSlices,
    GetEntity,
    GetUsage,
    ListArchivedEntities,
    ListEntities,
    ListReadouts,
    PurgeEntity,
    RestoreEntity,
    SaveEntity,
)
from app.modules.admin.application.ports.inbound.participants import (
    ListParticipantGroups,
    ListParticipants,
)
from app.modules.admin.application.ports.inbound.workflows import (
    ActivateWorkflowVersion,
    GetWorkflow,
    GetWorkflowVersion,
    PublishWorkflowVersion,
    UnpublishWorkflow,
)
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin as require_mjv_admin_role
from app.shared.interfaces.http.auth import CUSTOMER_HEADER, current_principal


@dataclass(frozen=True, slots=True)
class AdminCaller:
    principal: Principal
    scope: LibraryScope


def library_scope(customer_id: str | None) -> LibraryScope:
    customer = (customer_id or "").strip()
    return LibraryScope.of_customer(customer) if customer else LibraryScope.shared()


async def require_mjv_admin(request: Request) -> AdminCaller:
    principal = await current_principal(request)
    require_mjv_admin_role(principal)
    return AdminCaller(principal, library_scope(request.headers.get(CUSTOMER_HEADER)))


MjvAdmin = Annotated[AdminCaller, Depends(require_mjv_admin)]


class AdminApi(Protocol):
    """The admin use cases the composition root stores in ``app.state.admin``."""

    @property
    def list_entities(self) -> ListEntities: ...
    @property
    def get_entity(self) -> GetEntity: ...
    @property
    def save_entity(self) -> SaveEntity: ...
    @property
    def archive_entity(self) -> ArchiveEntity: ...
    @property
    def restore_entity(self) -> RestoreEntity: ...
    @property
    def list_archived(self) -> ListArchivedEntities: ...
    @property
    def list_readouts(self) -> ListReadouts: ...
    @property
    def dossier_slices(self) -> DossierSlices: ...
    @property
    def purge_entity(self) -> PurgeEntity: ...
    @property
    def get_usage(self) -> GetUsage: ...
    @property
    def get_workflow(self) -> GetWorkflow: ...
    @property
    def get_workflow_version(self) -> GetWorkflowVersion: ...
    @property
    def publish_workflow_version(self) -> PublishWorkflowVersion: ...
    @property
    def activate_workflow_version(self) -> ActivateWorkflowVersion: ...
    @property
    def unpublish_workflow(self) -> UnpublishWorkflow: ...
    @property
    def list_participants(self) -> ListParticipants: ...
    @property
    def list_participant_groups(self) -> ListParticipantGroups: ...
    @property
    def list_catalog_experts(self) -> ListCatalogExperts: ...
    @property
    def list_catalog_squads(self) -> ListCatalogSquads: ...
    @property
    def suggest_cast(self) -> SuggestCast: ...
    @property
    def get_audience_map(self) -> GetAudienceMap: ...
    @property
    def replace_squad_audience(self) -> ReplaceSquadAudience: ...
    @property
    def set_squad_personalizar(self) -> SetSquadPersonalizar: ...
    @property
    def client_layer(self) -> ClientLayerApi: ...


def _admin(request: Request) -> AdminApi:
    return cast(AdminApi, request.app.state.admin)


Admin = Annotated[AdminApi, Depends(_admin)]
