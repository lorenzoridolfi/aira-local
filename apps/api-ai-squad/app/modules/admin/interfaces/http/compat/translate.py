"""Translation between the admin use cases and the api-ai-squad contract.

- ``acao``: ``created → criar_identidade``, ``new_version → nova_versao``,
  ``draft_saved → salvar_rascunho``, ``unchanged → inalterado`` (AD-2 in reverse). The
  Studio's squad save (draft mode, AD-15) has its own words: ``draft_created →
  criar_rascunho`` and ``draft_saved → atualizar_rascunho`` (``PANEL_ACAO``).
- entity names of the v3: an agent is an ``expert`` (``EntityKind.table``).
- the 409 "in use" body, and that of a blocked purge (PFS-04): ``referenciado_por``
  (``/squad/v1``, dossiers included since AD-18). Every other error keeps the v4
  problem+json, whose ``detail`` is what the Studio reads.
"""

from fastapi import status
from fastapi.responses import JSONResponse

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.errors import InUseError, PurgeBlockedError
from app.modules.admin.domain.results import Reference, SaveAction
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Summary
from app.modules.admin.interfaces.http.dependencies import AdminApi
from app.shared.application.pagination import MAX_PAGE_SIZE, PageRequest
from app.shared.application.principal import Principal

ACAO: dict[SaveAction, str] = {
    SaveAction.CREATED: "criar_identidade",
    SaveAction.NEW_VERSION: "nova_versao",
    SaveAction.DRAFT_SAVED: "salvar_rascunho",
    SaveAction.DRAFT_CREATED: "criar_rascunho",
    SaveAction.UNCHANGED: "inalterado",
}

# ``writer.gravar_squad``'s vocabulary. A draft-mode save never yields ``new_version``; it is
# mapped only so the table is total.
PANEL_ACAO: dict[SaveAction, str] = {
    SaveAction.CREATED: "criar_identidade",
    SaveAction.DRAFT_CREATED: "criar_rascunho",
    SaveAction.DRAFT_SAVED: "atualizar_rascunho",
    SaveAction.UNCHANGED: "inalterado",
    SaveAction.NEW_VERSION: "nova_versao",
}


def entidade(kind: EntityKind) -> str:
    """v3 name of an entity (its ``ai_crew`` table): ``agent → expert``."""
    return kind.table


def references(refs: tuple[Reference, ...]) -> list[dict[str, str]]:
    """``referenciado_por`` items: ``{entidade, slug, name}``."""
    return [{"entidade": entidade(r.entity), "slug": r.slug, "name": r.name} for r in refs]


def in_use(exc: InUseError) -> JSONResponse:
    """409 of the v3 archive: ``{detail, referenciado_por}``."""
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"detail": str(exc), "referenciado_por": references(exc.references)},
    )


def purge_blocked(exc: PurgeBlockedError) -> JSONResponse:
    """409 of the v3 purge refused because something still pins the item, in the shape of
    the archive's 409: ``{detail, referenciado_por}``."""
    return JSONResponse(
        status_code=status.HTTP_409_CONFLICT,
        content={"detail": str(exc), "referenciado_por": references(exc.references)},
    )


async def list_all(
    admin: AdminApi, kind: EntityKind, principal: Principal, scope: LibraryScope
) -> list[Summary]:
    """Every active item of the scope's library (the v3 lists are not paginated)."""
    items: list[Summary] = []
    cursor: str | None = None
    while True:
        page = await admin.list_entities.execute(
            kind, PageRequest(cursor=cursor, limit=MAX_PAGE_SIZE), principal, scope
        )
        items.extend(page.items)
        if page.next_cursor is None:
            return items
        cursor = page.next_cursor
