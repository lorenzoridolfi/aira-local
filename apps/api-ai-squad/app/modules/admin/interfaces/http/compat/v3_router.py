"""``/squad/v1/{squads,agents,methods,dossiers}``: the v3 generic CRUD (COMPAT-01..06).

Same six routes as ``apps/api-ai-squad/src/v3/routes/_crud.py``, always on the shared
library (the v3 ignored ``x-customer-id``): bare lists with every page, the sheet, create
(201) and update with ``{slug, version, status, acao}``, archive (204, or 409 with
``referenciado_por``) and restore (the sheet). Only ``mjv-admin``.

The Studio's archive (PFS-04, port of the flint-squads ``a65fdb4``) adds ``GET …/archived``
to every entity (bare list of the v3 ``ResumoArquivado``: the summary plus ``archived_at``/
``archived_by``) and, for squads and agents, ``DELETE …/{slug}/purge`` (204; 404 missing;
409 when active or pinned).

Methods absorb the Studio's shelf (``/squad/studio/methods``, AD-17): their list items carry
``sources``/``modes``/``visual_artifact_path``/``published_at``/``size``/``shared``; the list,
the sheet and the new ``GET …/{slug}/usage`` read the shared library plus, with
``x-customer-id``, that customer's (its copy wins, ``shared: false``). Their writes stay on
the shared library.

Dossiers absorb the Studio's dossier library (``/squad/studio/dossiers``, AD-18): their list
items carry ``sources``/``origin``/``slices`` (metadata, no bodies) and two slice routes join
the six — ``GET``/``PUT …/{slug}/slices/{filename}`` (read-merge-save of the whole dossier,
AD-10; a new slice is 201, an edited one 200). Still the shared library only. A dossier
update may not drop a slice (domain rule), so removing and moving one have routes of their
own (23/10): ``DELETE …/{slug}/slices/{filename}`` (204, or the archive's 409 with
``referenciado_por`` while an agent declares it) and ``POST …/slices/{filename}/move``
(``{para}``, 204; 409 when the target has that filename).
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, replace
from typing import Annotated, Any, Protocol

from fastapi import APIRouter, Path, Response, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.modules.admin.application.ports.inbound.entities import EntitySheet
from app.modules.admin.domain.entities import DossierBody, DossierSlice, EntityBody, EntityKind
from app.modules.admin.domain.errors import InUseError, PurgeBlockedError
from app.modules.admin.domain.results import Reference, SaveAction
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Summary
from app.modules.admin.interfaces.http.compat.schemas import (
    DossierListItemV3,
    DossierSheetV3,
    MethodListItemV3,
    SaveOutV3,
    SliceContentOut,
    SliceIn,
    SliceMoveIn,
)
from app.modules.admin.interfaces.http.compat.translate import (
    ACAO,
    in_use,
    list_all,
    purge_blocked,
    references,
)
from app.modules.admin.interfaces.http.dependencies import Admin, AdminCaller, MjvAdmin
from app.modules.admin.interfaces.http.entity_router import Slug
from app.modules.admin.interfaces.http.schemas import (
    AgentIn,
    AgentSheetOut,
    AgentSummaryOut,
    ArchivedSummaryOut,
    DossierIn,
    DossierSummaryOut,
    MethodIn,
    MethodSheetOut,
    MethodSummaryOut,
    SquadIn,
    SquadSheetOut,
    SquadSummaryOut,
)
from app.shared.domain.errors import NotFoundError

V3_PREFIX = "/squad/v1"
SHARED = LibraryScope.shared()


class _BodyIn(Protocol):
    def to_domain(self) -> EntityBody: ...


@dataclass(frozen=True, slots=True)
class V3Spec:
    kind: EntityKind
    path: str
    to_sheet: Callable[[EntitySheet], BaseModel]
    to_summary: Callable[[Summary], BaseModel]


def _json(model: BaseModel, status_code: int = status.HTTP_200_OK) -> JSONResponse:
    return JSONResponse(
        status_code=status_code, content=model.model_dump(mode="json", by_alias=True)
    )


async def _create(body: _BodyIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    result = await admin.save_entity.create(body.to_domain(), caller.principal, SHARED)
    return _json(SaveOutV3.from_result(result), status.HTTP_201_CREATED)


async def _update(
    spec: V3Spec, slug: str, body: _BodyIn, caller: MjvAdmin, admin: Admin
) -> JSONResponse:
    result = await admin.save_entity.update(
        spec.kind, slug, body.to_domain(), caller.principal, SHARED
    )
    return _json(SaveOutV3.from_result(result))


type Handler = Callable[..., Awaitable[JSONResponse]]


def build_v3_router(
    spec: V3Spec,
    *,
    create: Handler,
    update: Handler,
    list_items: Handler | None = None,
    get_item: Handler | None = None,
    sheet_path: str | None = None,
) -> APIRouter:
    """The six routes of one entity; ``list_items``/``get_item`` replace the generic reads
    (the methods' customer-aware ones, the dossiers' enriched list). ``sheet_path`` serves
    the sheet ``GET`` under another collection name (squads: ``/squad/v1/squad/{slug}``,
    AD-19); the writes stay under ``spec.path``."""
    router = APIRouter(prefix=f"{V3_PREFIX}/{spec.path}", tags=["compat-v3"])

    async def list_shared(caller: MjvAdmin, admin: Admin) -> JSONResponse:
        items = await list_all(admin, spec.kind, caller.principal, SHARED)
        content: list[Any] = [
            spec.to_summary(item).model_dump(mode="json", by_alias=True) for item in items
        ]
        return JSONResponse(content=content)

    async def get_shared(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
        sheet = await admin.get_entity.execute(spec.kind, slug, caller.principal, SHARED)
        return _json(spec.to_sheet(sheet))

    async def archive_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> Response:
        try:
            await admin.archive_entity.execute(spec.kind, slug, caller.principal, SHARED)
        except InUseError as exc:
            return in_use(exc)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    async def restore_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
        sheet = await admin.restore_entity.execute(spec.kind, slug, caller.principal, SHARED)
        return _json(spec.to_sheet(sheet))

    async def list_archived(caller: MjvAdmin, admin: Admin) -> JSONResponse:
        items = await admin.list_archived.execute(spec.kind, caller.principal, SHARED)
        content: list[Any] = [
            ArchivedSummaryOut.from_summary(item).model_dump(mode="json") for item in items
        ]
        return JSONResponse(content=content)

    async def purge_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> Response:
        try:
            await admin.purge_entity.execute(spec.kind, slug, caller.principal, SHARED)
        except PurgeBlockedError as exc:
            return purge_blocked(exc)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    router.add_api_route(
        "", list_items or list_shared, methods=["GET"], summary=f"v3: lista {spec.path}"
    )
    # Before ``/{slug}``: otherwise "archived" would be read as a slug.
    router.add_api_route(
        "/archived", list_archived, methods=["GET"], summary=f"v3: {spec.path} arquivados"
    )
    router.add_api_route("", create, methods=["POST"], summary=f"v3: cria em {spec.path}")
    sheet = get_item or get_shared
    if sheet_path is None:
        router.add_api_route("/{slug}", sheet, methods=["GET"], summary="v3: ficha")
    router.add_api_route("/{slug}", update, methods=["PUT"], summary="v3: atualiza")
    router.add_api_route(
        "/{slug}",
        archive_item,
        methods=["DELETE"],
        response_class=Response,
        summary="v3: arquiva",
    )
    router.add_api_route("/{slug}/restore", restore_item, methods=["POST"], summary="v3: restaura")
    if spec.kind.purgeable:
        router.add_api_route(
            "/{slug}/purge",
            purge_item,
            methods=["DELETE"],
            response_class=Response,
            summary="v3: exclui de vez o arquivado",
        )
    if sheet_path is None:
        return router
    outer = APIRouter(tags=["compat-v3"])
    outer.include_router(router)
    outer.add_api_route(
        f"{V3_PREFIX}/{sheet_path}/{{slug}}", sheet, methods=["GET"], summary="v3: ficha"
    )
    return outer


# POST/PUT carry a body whose model FastAPI must see in the signature: one pair per entity.

SQUADS = V3Spec(EntityKind.SQUAD, "squads", SquadSheetOut.from_sheet, SquadSummaryOut.from_summary)
AGENTS = V3Spec(EntityKind.AGENT, "agents", AgentSheetOut.from_sheet, AgentSummaryOut.from_summary)
METHODS = V3Spec(
    EntityKind.METHOD, "methods", MethodSheetOut.from_sheet, MethodSummaryOut.from_summary
)
DOSSIERS = V3Spec(
    EntityKind.DOSSIER, "dossiers", DossierSheetV3.from_sheet, DossierSummaryOut.from_summary
)


async def create_squad(body: SquadIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    """The Studio's "create squad" registers it as a draft (AD-21): v1 ``draft``, nothing
    published until ``/api/v1/admin/workflows/{key}/versions/{v}/publish``."""
    result = await admin.save_entity.create(body.to_domain(), caller.principal, SHARED, draft=True)
    return _json(SaveOutV3.from_result(result), status.HTTP_201_CREATED)


async def update_squad(slug: Slug, body: SquadIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _update(SQUADS, slug, body, caller, admin)


async def create_agent(body: AgentIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _create(body, caller, admin)


async def update_agent(slug: Slug, body: AgentIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _update(AGENTS, slug, body, caller, admin)


async def create_method(body: MethodIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _create(body, caller, admin)


async def update_method(slug: Slug, body: MethodIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _update(METHODS, slug, body, caller, admin)


# ── methods: reads see the shared library plus the ``x-customer-id`` one (AD-17) ──


def _method_scopes(caller: AdminCaller) -> list[LibraryScope]:
    """Where a method read looks, the winning library first (the customer's copy beats the
    shared one with the same slug)."""
    return [SHARED] if caller.scope.is_shared else [caller.scope, SHARED]


async def list_methods(caller: MjvAdmin, admin: Admin) -> JSONResponse:
    found: dict[str, MethodListItemV3] = {}
    for scope in reversed(_method_scopes(caller)):  # shared first, so the customer's copy wins
        for item in await list_all(admin, EntityKind.METHOD, caller.principal, scope):
            try:
                sheet = await admin.get_entity.execute(
                    EntityKind.METHOD, item.slug, caller.principal, scope
                )
            except NotFoundError:  # archived between the list and the sheet
                continue
            found[item.slug] = MethodListItemV3.from_sheet(sheet, shared=scope.is_shared)
    content: list[Any] = [found[slug].model_dump(mode="json") for slug in sorted(found)]
    return JSONResponse(content=content)


# AD-20: the Studio drops the "squad-" prefix from the slug in the sheet URL
# (page /canvas/studio/squads/squad-novo → GET /squad/v1/squad/novo).
SQUAD_SLUG_PREFIX = "squad-"


async def get_squad(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    """The squad sheet at ``/squad/v1/squad/{slug}``: ``squad-{slug}`` first, then ``{slug}``."""
    for candidate in (f"{SQUAD_SLUG_PREFIX}{slug}", slug):
        try:
            sheet = await admin.get_entity.execute(
                EntityKind.SQUAD, candidate, caller.principal, SHARED
            )
        except NotFoundError:
            continue
        return _json(SquadSheetOut.from_sheet(sheet))
    raise NotFoundError(f"squad '{slug}' not found")


async def get_method(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    for scope in _method_scopes(caller):
        try:
            sheet = await admin.get_entity.execute(EntityKind.METHOD, slug, caller.principal, scope)
        except NotFoundError:
            continue
        return _json(MethodSheetOut.from_sheet(sheet))
    raise NotFoundError(f"method '{slug}' not found")


async def method_usage(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    for scope in _method_scopes(caller):
        refs: tuple[Reference, ...]
        try:
            refs = await admin.get_usage.execute(EntityKind.METHOD, slug, caller.principal, scope)
        except NotFoundError:
            continue
        return JSONResponse(content={"referenciado_por": references(refs)})
    raise NotFoundError(f"method '{slug}' not found")


def _methods_router() -> APIRouter:
    methods = build_v3_router(
        METHODS,
        create=create_method,
        update=update_method,
        list_items=list_methods,
        get_item=get_method,
    )
    methods.add_api_route(
        "/{slug}/usage", method_usage, methods=["GET"], summary="v3: quem usa o método"
    )
    return methods


async def create_dossier(body: DossierIn, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    return await _create(body, caller, admin)


async def update_dossier(
    slug: Slug, body: DossierIn, caller: MjvAdmin, admin: Admin
) -> JSONResponse:
    return await _update(DOSSIERS, slug, body, caller, admin)


# ── dossiers: the Studio's library list and its slice routes (AD-18) ──

Filename = Annotated[str, Path(min_length=1, max_length=500)]


async def list_dossiers(caller: MjvAdmin, admin: Admin) -> JSONResponse:
    content: list[Any] = []
    for item in await list_all(admin, EntityKind.DOSSIER, caller.principal, SHARED):
        try:
            sheet = await admin.get_entity.execute(
                EntityKind.DOSSIER, item.slug, caller.principal, SHARED
            )
        except NotFoundError:  # archived between the list and the sheet
            continue
        content.append(DossierListItemV3.from_sheet(sheet).model_dump(mode="json"))
    return JSONResponse(content=content)


async def _current_dossier(slug: str, caller: MjvAdmin, admin: Admin) -> DossierBody:
    sheet = await admin.get_entity.execute(EntityKind.DOSSIER, slug, caller.principal, SHARED)
    body = sheet.sheet.body
    if not isinstance(body, DossierBody):
        raise TypeError(f"expected a dossier sheet, got {type(body).__name__}")
    return body


async def get_slice(slug: Slug, filename: Filename, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    current = await _current_dossier(slug, caller, admin)
    piece = next((p for p in current.slices if p.filename == filename), None)
    if piece is None:
        raise NotFoundError(f"document '{filename}' not found in dossier '{slug}'")
    return _json(
        SliceContentOut(
            dossier=slug,
            filename=filename,
            slice=piece.slice,
            body=piece.body or "",
            description=piece.description,
        )
    )


async def save_slice(
    slug: Slug, filename: Filename, body: SliceIn, caller: MjvAdmin, admin: Admin
) -> JSONResponse:
    """Reads the dossier, puts the slice in (kept ordinal, or the next one when new) and saves
    the whole dossier back (AD-10)."""
    current = await _current_dossier(slug, caller, admin)
    existing = next((p for p in current.slices if p.filename == filename), None)
    if existing is not None:
        edited = replace(existing, slice=body.slice, body=body.body, sources=tuple(body.sources))
        if "description" in body.model_fields_set:
            edited = replace(edited, description=body.description)
        slices = tuple(edited if p.filename == filename else p for p in current.slices)
    else:
        ordinal = max((p.ordinal for p in current.slices), default=-1) + 1
        new = DossierSlice(
            filename=filename,
            slice=body.slice,
            ordinal=ordinal,
            sources=tuple(body.sources),
            body=body.body,
            description=body.description,
        )
        slices = (*current.slices, new)
    result = await admin.save_entity.update(
        EntityKind.DOSSIER, slug, replace(current, slices=slices), caller.principal, SHARED
    )
    created = existing is None
    # ``version``/``status`` are the dossier's (the v4 versions the slice with it); a new
    # slice reads ``criar_identidade``, as in v3.
    acao = ACAO[SaveAction.CREATED] if created else ACAO[result.action]
    return JSONResponse(
        status_code=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        content={
            "dossier": slug,
            "filename": filename,
            "version": result.version,
            "status": result.status.value,
            "acao": acao,
        },
    )


async def remove_slice(slug: Slug, filename: Filename, caller: MjvAdmin, admin: Admin) -> Response:
    try:
        await admin.dossier_slices.remove(slug, filename, caller.principal, SHARED)
    except InUseError as exc:
        return in_use(exc)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


async def move_slice(
    slug: Slug, filename: Filename, body: SliceMoveIn, caller: MjvAdmin, admin: Admin
) -> Response:
    await admin.dossier_slices.move(slug, filename, body.para, caller.principal, SHARED)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def _dossiers_router() -> APIRouter:
    dossiers = build_v3_router(
        DOSSIERS, create=create_dossier, update=update_dossier, list_items=list_dossiers
    )
    dossiers.add_api_route(
        "/{slug}/slices/{filename}", get_slice, methods=["GET"], summary="v3: corpo de uma fatia"
    )
    dossiers.add_api_route(
        "/{slug}/slices/{filename}",
        save_slice,
        methods=["PUT"],
        summary="v3: cria (201) ou edita (200) uma fatia",
    )
    dossiers.add_api_route(
        "/{slug}/slices/{filename}",
        remove_slice,
        methods=["DELETE"],
        summary="v3: tira uma fatia do dossiê (204; 409 se um agente a declara)",
    )
    dossiers.add_api_route(
        "/{slug}/slices/{filename}/move",
        move_slice,
        methods=["POST"],
        summary="v3: passa uma fatia para outro dossiê (204), com vínculos e versões",
    )
    return dossiers


def _templates_router() -> APIRouter:
    """``GET /squad/v1/templates`` (22/10): the deliverable templates the library has, so the
    Studio offers only these — a template missing from the database was a 422 on save."""
    templates = APIRouter(prefix=f"{V3_PREFIX}/templates", tags=["compat-v3"])

    async def list_templates(caller: MjvAdmin, admin: Admin) -> JSONResponse:
        paths = await admin.list_readouts.execute(caller.principal)
        return JSONResponse(content=[{"path": p} for p in paths])

    templates.add_api_route(
        "", list_templates, methods=["GET"], summary="v3: templates do entregável"
    )
    return templates


router = APIRouter()
router.include_router(_templates_router())
router.include_router(
    build_v3_router(
        SQUADS, create=create_squad, update=update_squad, get_item=get_squad, sheet_path="squad"
    )
)
router.include_router(build_v3_router(AGENTS, create=create_agent, update=update_agent))
router.include_router(_methods_router())
router.include_router(_dossiers_router())
