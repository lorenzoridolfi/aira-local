"""Run routes (FONTE §10): start, list, inspect, steps, artifacts, cancel.

Routes only translate HTTP into use case calls: the run is executed by the background worker,
never inside a request.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Query, Response, status

from app.modules.orchestration.application.ports.inbound.runs import ListRunsQuery
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.interfaces.http.dependencies import Orchestration
from app.modules.orchestration.interfaces.http.schemas import (
    ArtifactOut,
    CancelRunResponse,
    Links,
    RunOut,
    RunPage,
    RunSummaryOut,
    StartRunRequest,
    StartRunResponse,
    StepOut,
    StepPage,
    runs_path,
)
from app.shared.application.pagination import DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, PageRequest
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal
from app.shared.interfaces.http.problems import COMMON_PROBLEMS, problem_example

router = APIRouter(prefix="/runs", tags=["runs"], responses=COMMON_PROBLEMS)

RUN_NOT_FOUND = problem_example(404, "not_found", "run 0199a1b2-... not found")

Cursor = Annotated[str | None, Query(description="Cursor opaco devolvido pela página anterior")]
Limit = Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)]


@router.post(
    "",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=StartRunResponse,
    summary="Inicia um run",
    description=(
        "Cria o run em `QUEUED` e devolve imediatamente; o worker o executa em segundo plano. "
        "Reenviar com o mesmo `Idempotency-Key` devolve o mesmo run."
    ),
    responses={
        202: {"headers": {"Location": {"description": "URL do run", "schema": {"type": "string"}}}},
        404: problem_example(404, "not_found", "workflow opportunity-committee not found"),
        413: problem_example(413, "payload_too_large", "run input exceeds 65536 bytes"),
        422: problem_example(422, "validation_error", "dossiers not ready: 12"),
    },
)
async def start_run(
    *,
    body: StartRunRequest,
    response: Response,
    principal: WritePrincipal,
    orchestration: Orchestration,
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=255)] = None,
) -> StartRunResponse:
    result = await orchestration.start_run.execute(body.to_command(idempotency_key), principal)
    response.headers["Location"] = runs_path(result.run_id)
    return StartRunResponse(
        run_id=result.run_id, status=result.status, links=Links.for_run(result.run_id)
    )


@router.get("", response_model=RunPage, summary="Lista os runs do tenant")
async def list_runs(
    *,
    principal: ReadPrincipal,
    orchestration: Orchestration,
    run_status: Annotated[RunStatus | None, Query(alias="status")] = None,
    workflow_key: Annotated[str | None, Query(max_length=200)] = None,
    cursor: Cursor = None,
    limit: Limit = DEFAULT_PAGE_SIZE,
) -> RunPage:
    page = await orchestration.list_runs.execute(
        ListRunsQuery(
            page=PageRequest(cursor=cursor, limit=limit),
            status=run_status,
            workflow_key=workflow_key,
        ),
        principal,
    )
    return RunPage(
        items=[RunSummaryOut.from_domain(run) for run in page.items],
        next_cursor=page.next_cursor,
    )


@router.get(
    "/{run_id}",
    response_model=RunOut,
    summary="Estado do run, etapa atual, uso e pendência humana aberta",
    responses={404: RUN_NOT_FOUND},
)
async def get_run(run_id: UUID, principal: ReadPrincipal, orchestration: Orchestration) -> RunOut:
    return RunOut.from_view(await orchestration.get_run.execute(run_id, principal))


@router.get(
    "/{run_id}/steps",
    response_model=StepPage,
    summary="Histórico de passos com resumos e citações",
    responses={404: RUN_NOT_FOUND},
)
async def list_steps(
    *,
    run_id: UUID,
    principal: ReadPrincipal,
    orchestration: Orchestration,
    cursor: Cursor = None,
    limit: Limit = DEFAULT_PAGE_SIZE,
) -> StepPage:
    page = await orchestration.list_run_steps.execute(
        run_id, PageRequest(cursor=cursor, limit=limit), principal
    )
    return StepPage(
        items=[StepOut.from_domain(step) for step in page.items], next_cursor=page.next_cursor
    )


@router.get(
    "/{run_id}/artifacts/{artifact_id}",
    response_model=ArtifactOut,
    summary="Saída completa de um passo",
    responses={404: problem_example(404, "not_found", "artifact not found")},
)
async def get_artifact(
    run_id: UUID, artifact_id: UUID, principal: ReadPrincipal, orchestration: Orchestration
) -> ArtifactOut:
    artifact = await orchestration.get_artifact.execute(run_id, artifact_id, principal)
    return ArtifactOut.from_domain(artifact)


@router.post(
    "/{run_id}/cancel",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=CancelRunResponse,
    summary="Cancela o run",
    description="O motor para antes do próximo passo. Run já terminal responde 409.",
    responses={
        404: RUN_NOT_FOUND,
        409: problem_example(409, "invalid_transition", "run is already COMPLETED"),
    },
)
async def cancel_run(
    run_id: UUID, principal: WritePrincipal, orchestration: Orchestration
) -> CancelRunResponse:
    run = await orchestration.cancel_run.execute(run_id, principal)
    return CancelRunResponse(run_id=run.id, status=run.status)
