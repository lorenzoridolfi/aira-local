"""`/api/v1/admin/squads`: the six CRUD routes of the squad entity (see ``entity_router``)."""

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
    SaveOut,
    SquadIn,
    SquadPage,
    SquadSheetOut,
    SquadSummaryOut,
)

SPEC = EntitySpec(
    kind=EntityKind.SQUAD,
    path="squads",
    label="squads",
    example_slug="comite-de-credito",
    sheet_model=SquadSheetOut,
    page_model=SquadPage,
    to_sheet=SquadSheetOut.from_sheet,
    to_summary=SquadSummaryOut.from_summary,
    missing_reference="agent 'analista-de-credito'",
)


async def create(body: SquadIn, caller: MjvAdmin, admin: Admin, response: Response) -> SaveOut:
    return await create_entity(SPEC, body.to_domain(), caller, admin, response)


async def update(slug: Slug, body: SquadIn, caller: MjvAdmin, admin: Admin) -> SaveOut:
    return await update_entity(SPEC, slug, body.to_domain(), caller, admin)


router = build_entity_router(SPEC, create=create, update=update)
