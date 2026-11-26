"""Web Search routes forwarded unchanged by the gateway."""

from uuid import UUID

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse

from app.modules.web_search.interfaces.http.dependencies import Service
from app.modules.web_search.interfaces.http.schemas import (
    Accepted,
    Progress,
    RequestError,
    RequestStatus,
    Result,
    Submission,
)
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal

router = APIRouter(prefix="/squad/v1/web-search")


@router.post("", status_code=202, response_model=Accepted)
async def submit(
    body: Submission,
    request: Request,
    response: Response,
    principal: WritePrincipal,
    service: Service,
) -> Accepted:
    """Validate the fixture and commit its original JSON before dispatch."""
    request_id = await service.submit(principal, (await request.body()).decode("utf-8"))
    response.headers["Location"] = f"{router.prefix}/{request_id}"
    return Accepted(request_id=request_id, status="QUEUED")


@router.get("/{request_id}", response_model=RequestStatus)
async def get_status(
    request_id: UUID,
    principal: ReadPrincipal,
    service: Service,
) -> RequestStatus:
    """Return progress and only the client-visible fields of a terminal error."""
    row = await service.get(principal, request_id)
    return RequestStatus(
        request_id=row.request_id,
        status=row.status,
        progress=Progress(total=row.questions_total, done=row.questions_done),
        quality_status=row.quality_status,
        created_at=row.created_at,
        finished_at=row.finished_at,
        error=RequestError.model_validate(row.error) if row.status == "FAILED" else None,
    )


@router.get("/{request_id}/result", response_model=Result)
async def get_result(
    request_id: UUID,
    principal: ReadPrincipal,
    service: Service,
) -> Result | JSONResponse:
    """Return the persisted report only for a completed request."""
    row = await service.get(principal, request_id)
    if row.status != "COMPLETED":
        return JSONResponse(
            status_code=409, content={"request_id": str(row.request_id), "status": row.status}
        )
    if row.result is None:
        raise RuntimeError("Completed Web Search request has no result")
    return Result(
        request_id=row.request_id,
        quality_status=row.quality_status,
        quality_issues=row.quality_issues,
        result=row.result,
    )
