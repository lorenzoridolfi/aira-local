"""One builder for the six routes of every library entity (spec CRUD-01..09), plus the list
of archived items and, for squads and agents, the purge of an archived one (PFS-04).

The four entities differ in their *data* (body, sheet, summary), never in the flow, so the
list / sheet / archive / restore routes are built here once. ``POST`` and ``PUT`` carry a
body whose type FastAPI must see in the handler signature, so each entity module declares
those two handlers (two lines each, calling :func:`create_entity` / :func:`update_entity`)
and hands them to :func:`build_entity_router`, which registers them with the same paths,
status codes and documented problems as the rest.

Gate order on every route: 401 (no valid token) → 403 (not ``mjv-admin``) → 422 (body); the
dependency resolves before the body is validated.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import APIRouter, Path, Query, Response, status
from pydantic import BaseModel

from app.modules.admin.application.ports.inbound.entities import EntitySheet
from app.modules.admin.domain.entities import EntityBody, EntityKind
from app.modules.admin.domain.sheet import Summary
from app.modules.admin.interfaces.http.dependencies import Admin, MjvAdmin
from app.modules.admin.interfaces.http.schemas import ArchivedList, ArchivedSummaryOut, SaveOut
from app.shared.application.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PageRequest
from app.shared.interfaces.http.problems import (
    COMMON_PROBLEMS,
    PROBLEM_JSON,
    PROBLEM_TYPE_PREFIX,
    Problem,
    problem_example,
)

ADMIN_PREFIX = "/admin"

# Lookups accept any slug already in ``ai_crew`` (the ingestor wrote some); the body rules
# of the domain decide what a new slug may look like.
Slug = Annotated[str, Path(min_length=1, max_length=200)]
Cursor = Annotated[str | None, Query(description="Cursor opaco devolvido pela página anterior")]
Limit = Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)]

ADMIN_PROBLEMS: dict[int | str, dict[str, Any]] = {
    **COMMON_PROBLEMS,
    403: problem_example(403, "forbidden", "requires the mjv-admin role"),
}


def in_use_example(kind: EntityKind, slug: str) -> dict[str, Any]:
    """409 of an archive refused because the item is referenced (``referenced_by``)."""
    return {
        "model": Problem,
        "description": "Conflict",
        "content": {
            PROBLEM_JSON: {
                "example": {
                    "type": f"{PROBLEM_TYPE_PREFIX}in_use",
                    "title": "Conflict",
                    "status": 409,
                    "detail": f"{kind.value} '{slug}' is in use and cannot be archived; "
                    "remove it from the items that reference it first",
                    "code": "in_use",
                    "referenced_by": [
                        {"entity": "squad", "slug": "comite-de-credito", "name": "Comitê"}
                    ],
                }
            }
        },
    }


def invalid_body_example(problem: str, *, code: str = "invalid_reference") -> dict[str, Any]:
    """422 of a library rule, with the list of every problem found (``problems``)."""
    detail = (
        f"missing or archived reference in this library: {problem}"
        if code == "invalid_reference"
        else problem
    )
    return {
        "model": Problem,
        "description": "Unprocessable Content",
        "content": {
            PROBLEM_JSON: {
                "example": {
                    "type": f"{PROBLEM_TYPE_PREFIX}{code}",
                    "title": "Unprocessable Content",
                    "status": 422,
                    "detail": detail,
                    "code": code,
                    "problems": [problem],
                }
            }
        },
    }


@dataclass(frozen=True, slots=True)
class EntitySpec:
    """How one entity is exposed: its path, models and converters."""

    kind: EntityKind
    path: str
    label: str
    example_slug: str
    sheet_model: type[BaseModel]
    page_model: type[BaseModel]
    to_sheet: Callable[[EntitySheet], BaseModel]
    to_summary: Callable[[Summary], BaseModel]
    missing_reference: str

    @property
    def base(self) -> str:
        return f"/api/v1{ADMIN_PREFIX}/{self.path}"


async def create_entity(
    spec: EntitySpec, body: EntityBody, caller: MjvAdmin, admin: Admin, response: Response
) -> SaveOut:
    result = await admin.save_entity.create(body, caller.principal, caller.scope)
    response.headers["Location"] = f"{spec.base}/{result.slug}"
    return SaveOut.from_result(result)


async def update_entity(
    spec: EntitySpec, slug: str, body: EntityBody, caller: MjvAdmin, admin: Admin
) -> SaveOut:
    result = await admin.save_entity.update(spec.kind, slug, body, caller.principal, caller.scope)
    return SaveOut.from_result(result)


type CreateHandler = Callable[..., Awaitable[SaveOut]]
type UpdateHandler = Callable[..., Awaitable[SaveOut]]


def build_entity_router(
    spec: EntitySpec, *, create: CreateHandler, update: UpdateHandler
) -> APIRouter:
    router = APIRouter(
        prefix=f"{ADMIN_PREFIX}/{spec.path}", tags=["admin"], responses=ADMIN_PROBLEMS
    )
    not_found = problem_example(
        404, "not_found", f"{spec.kind.value} '{spec.example_slug}' not found"
    )
    label = spec.label

    async def list_items(
        caller: MjvAdmin, admin: Admin, cursor: Cursor = None, limit: Limit = DEFAULT_PAGE_SIZE
    ) -> BaseModel:
        page = await admin.list_entities.execute(
            spec.kind, PageRequest(cursor=cursor, limit=limit), caller.principal, caller.scope
        )
        return spec.page_model(
            items=[spec.to_summary(item) for item in page.items], next_cursor=page.next_cursor
        )

    async def get_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> BaseModel:
        sheet = await admin.get_entity.execute(spec.kind, slug, caller.principal, caller.scope)
        return spec.to_sheet(sheet)

    async def archive_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> Response:
        await admin.archive_entity.execute(spec.kind, slug, caller.principal, caller.scope)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    async def restore_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> BaseModel:
        sheet = await admin.restore_entity.execute(spec.kind, slug, caller.principal, caller.scope)
        return spec.to_sheet(sheet)

    async def list_archived(caller: MjvAdmin, admin: Admin) -> ArchivedList:
        items = await admin.list_archived.execute(spec.kind, caller.principal, caller.scope)
        return ArchivedList(items=[ArchivedSummaryOut.from_summary(item) for item in items])

    async def purge_item(slug: Slug, caller: MjvAdmin, admin: Admin) -> Response:
        await admin.purge_entity.execute(spec.kind, slug, caller.principal, caller.scope)
        return Response(status_code=status.HTTP_204_NO_CONTENT)

    router.add_api_route(
        "",
        list_items,
        methods=["GET"],
        response_model=spec.page_model,
        response_model_by_alias=True,
        summary=f"Lista {label} ativos do acervo",
        description=(
            "Acervo compartilhado da MJV sem `x-customer-id`; com o header, o do cliente. "
            "Ordenado por slug, paginado por cursor."
        ),
    )
    router.add_api_route(
        "",
        create,
        methods=["POST"],
        status_code=status.HTTP_201_CREATED,
        response_model=SaveOut,
        summary=f"Cria {label[:-1]} (v1 publicada)",
        responses={
            201: {
                "headers": {
                    "Location": {"description": "URL da ficha", "schema": {"type": "string"}}
                }
            },
            409: problem_example(
                409, "slug_taken", f"{spec.kind.value} '{spec.example_slug}' already exists"
            ),
            422: invalid_body_example(spec.missing_reference),
        },
    )
    # Before ``/{slug}``: otherwise "archived" would be read as a slug.
    router.add_api_route(
        "/archived",
        list_archived,
        methods=["GET"],
        response_model=ArchivedList,
        summary=f"Lista {label} arquivados do acervo",
        description="Ordenado por slug, sem paginação, com `archived_at` e `archived_by`.",
    )
    router.add_api_route(
        "/{slug}",
        get_item,
        methods=["GET"],
        response_model=spec.sheet_model,
        response_model_by_alias=True,
        summary=f"Ficha de {label[:-1]} (versão vigente)",
        description="Exatamente o corpo que o `PUT` aceita, mais os metadados da versão.",
        responses={404: not_found},
    )
    router.add_api_route(
        "/{slug}",
        update,
        methods=["PUT"],
        response_model=SaveOut,
        summary=f"Atualiza {label[:-1]} (substituição total)",
        description=(
            "Conteúdo igual ao vigente → `unchanged`; vigente em rascunho → reescreve o "
            "rascunho (`draft_saved`); senão cria a próxima versão publicada (`new_version`)."
        ),
        responses={404: not_found, 422: invalid_body_example(spec.missing_reference)},
    )
    router.add_api_route(
        "/{slug}",
        archive_item,
        methods=["DELETE"],
        status_code=status.HTTP_204_NO_CONTENT,
        response_class=Response,
        summary=f"Arquiva {label[:-1]}",
        description="Recusado com 409 enquanto a versão vigente de outro item o referencia.",
        responses={404: not_found, 409: in_use_example(spec.kind, spec.example_slug)},
    )
    router.add_api_route(
        "/{slug}/restore",
        restore_item,
        methods=["POST"],
        response_model=spec.sheet_model,
        response_model_by_alias=True,
        summary=f"Restaura {label[:-1]} arquivado",
        responses={
            404: problem_example(
                404, "not_found", f"{spec.kind.value} '{spec.example_slug}' is not archived"
            )
        },
    )
    if spec.kind.purgeable:
        router.add_api_route(
            "/{slug}/purge",
            purge_item,
            methods=["DELETE"],
            status_code=status.HTTP_204_NO_CONTENT,
            response_class=Response,
            summary=f"Exclui de vez {label[:-1]} arquivado",
            description=(
                "Apaga o item com todas as versões e libera o slug. Só vale para arquivado "
                "(senão 409 `not_archived`); 409 `purge_blocked` quando um agente está no "
                "elenco de alguma versão de squad ou quando o squad tem execuções."
            ),
            responses={
                404: not_found,
                409: problem_example(
                    409,
                    "not_archived",
                    f"{spec.kind.value} '{spec.example_slug}' is active; archive it before purging",
                ),
            },
        )
    return router
