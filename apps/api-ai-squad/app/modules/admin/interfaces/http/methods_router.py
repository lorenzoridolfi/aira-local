"""`/api/v1/admin/methods`: the six CRUD routes of the method entity (see ``entity_router``)."""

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
    MethodIn,
    MethodPage,
    MethodSheetOut,
    MethodSummaryOut,
    SaveOut,
)

SPEC = EntitySpec(
    kind=EntityKind.METHOD,
    path="methods",
    label="métodos",
    example_slug="swot",
    sheet_model=MethodSheetOut,
    page_model=MethodPage,
    to_sheet=MethodSheetOut.from_sheet,
    to_summary=MethodSummaryOut.from_summary,
    missing_reference="visual artifact 'swot.html' of category 'method'",
)


async def create(body: MethodIn, caller: MjvAdmin, admin: Admin, response: Response) -> SaveOut:
    return await create_entity(SPEC, body.to_domain(), caller, admin, response)


async def update(slug: Slug, body: MethodIn, caller: MjvAdmin, admin: Admin) -> SaveOut:
    return await update_entity(SPEC, slug, body.to_domain(), caller, admin)


router = build_entity_router(SPEC, create=create, update=update)
