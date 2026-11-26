"""`/api/v1/admin/dossiers`: the six CRUD routes of the dossier entity (see ``entity_router``)."""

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
    DossierIn,
    DossierPage,
    DossierSheetOut,
    DossierSummaryOut,
    SaveOut,
)

SPEC = EntitySpec(
    kind=EntityKind.DOSSIER,
    path="dossiers",
    label="dossiês",
    example_slug="setor-financeiro",
    sheet_model=DossierSheetOut,
    page_model=DossierPage,
    to_sheet=DossierSheetOut.from_sheet,
    to_summary=DossierSummaryOut.from_summary,
    missing_reference="dossier slices are not references",
)


async def create(body: DossierIn, caller: MjvAdmin, admin: Admin, response: Response) -> SaveOut:
    return await create_entity(SPEC, body.to_domain(), caller, admin, response)


async def update(slug: Slug, body: DossierIn, caller: MjvAdmin, admin: Admin) -> SaveOut:
    return await update_entity(SPEC, slug, body.to_domain(), caller, admin)


router = build_entity_router(SPEC, create=create, update=update)
