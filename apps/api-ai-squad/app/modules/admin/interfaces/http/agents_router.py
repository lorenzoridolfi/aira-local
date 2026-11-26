"""`/api/v1/admin/agents`: the six CRUD routes of the agent entity (see ``entity_router``)."""

from fastapi import Response

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.interfaces.http.dependencies import Admin, MjvAdmin
from app.modules.admin.interfaces.http.entity_router import (
    EntitySpec,
    Slug,
    build_entity_router,
    create_entity,
    update_entity,
)
from app.modules.admin.interfaces.http.schemas import (
    AgentIn,
    AgentPage,
    AgentSheetOut,
    AgentSummaryOut,
    SaveOut,
)

SPEC = EntitySpec(
    kind=EntityKind.AGENT,
    path="agents",
    label="agentes",
    example_slug="analista-de-credito",
    sheet_model=AgentSheetOut,
    page_model=AgentPage,
    to_sheet=AgentSheetOut.from_sheet,
    to_summary=AgentSummaryOut.from_summary,
    missing_reference="method 'swot'",
)


async def create(body: AgentIn, caller: MjvAdmin, admin: Admin, response: Response) -> SaveOut:
    return await create_entity(SPEC, body.to_domain(), caller, admin, response)


async def update(slug: Slug, body: AgentIn, caller: MjvAdmin, admin: Admin) -> SaveOut:
    return await update_entity(SPEC, slug, body.to_domain(), caller, admin)


router = build_entity_router(SPEC, create=create, update=update)
