"""Dossier RAG routes (FONTE §10): add documents (background ingestion), inspect, search.

Creating, editing and archiving a dossier belongs to the admin module
(``/api/v1/admin/dossiers``, decision A-3); this module only feeds and queries the RAG.

Scopes (the source spec names none for dossiers): adding a document needs
``runs:write`` and reading/searching needs ``runs:read`` — dossiers exist to feed runs.
"""

from typing import Annotated

from fastapi import APIRouter, Path, status

from app.modules.dossiers.application.use_cases.add_document import AddDocumentCommand
from app.modules.dossiers.application.use_cases.search_dossiers import SearchDossiersQuery
from app.modules.dossiers.interfaces.http.dependencies import Dossiers
from app.modules.dossiers.interfaces.http.schemas import (
    AddDocumentRequest,
    AddDocumentResponse,
    DossierDetailsOut,
    SearchHitOut,
    SearchRequest,
)
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal
from app.shared.interfaces.http.problems import COMMON_PROBLEMS, problem_example

router = APIRouter(prefix="/dossiers", tags=["dossiers"], responses=COMMON_PROBLEMS)

DossierId = Annotated[int, Path(ge=1)]
NOT_FOUND = problem_example(404, "not_found", "dossier not found")


@router.post(
    "/{dossier_id}/documents",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=AddDocumentResponse,
    summary="Envia documento em texto ou Markdown; a ingestão roda em segundo plano",
    description=(
        "Corpo JSON com `title`, `content_type` (`text/plain` ou `text/markdown`) e `content`. "
        "Acompanhe o status em `GET /dossiers/{id}`. O mesmo conteúdo não é reingerido."
    ),
    responses={
        403: problem_example(403, "forbidden", "shared dossiers are read-only"),
        404: NOT_FOUND,
        413: problem_example(413, "payload_too_large", "dossier would exceed 5242880 bytes"),
        422: problem_example(
            422, "validation_error", "only text/plain and text/markdown documents are accepted"
        ),
    },
)
async def add_document(
    dossier_id: DossierId,
    body: AddDocumentRequest,
    principal: WritePrincipal,
    dossiers: Dossiers,
) -> AddDocumentResponse:
    result = await dossiers.add_document.execute(
        AddDocumentCommand(
            dossier_id=dossier_id,
            title=body.title,
            content=body.content,
            content_type=body.content_type,
        ),
        principal,
    )
    return AddDocumentResponse.from_result(result)


@router.get(
    "/{dossier_id}",
    response_model=DossierDetailsOut,
    summary="Dados do dossiê e status de ingestão dos documentos",
    responses={404: NOT_FOUND},
)
async def get_dossier(
    dossier_id: DossierId, principal: ReadPrincipal, dossiers: Dossiers
) -> DossierDetailsOut:
    return DossierDetailsOut.from_details(await dossiers.get_dossier.execute(dossier_id, principal))


@router.post(
    "/{dossier_id}/search",
    response_model=list[SearchHitOut],
    summary="Busca de depuração (mesma lógica do RAG dos participantes)",
    responses={404: NOT_FOUND},
)
async def search_dossier(
    dossier_id: DossierId, body: SearchRequest, principal: ReadPrincipal, dossiers: Dossiers
) -> list[SearchHitOut]:
    hits = await dossiers.search_dossiers.execute(
        SearchDossiersQuery(dossier_ids=(dossier_id,), query=body.query, top_k=body.top_k),
        principal,
    )
    return [SearchHitOut.from_hit(hit) for hit in hits]
