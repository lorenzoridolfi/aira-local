"""Human request routes (``REQUEST_HUMAN``): list a run's requests and answer one."""

from uuid import UUID

from fastapi import APIRouter, status

from app.modules.orchestration.application.ports.inbound.human import AnswerHumanRequestCommand
from app.modules.orchestration.interfaces.http.dependencies import Orchestration
from app.modules.orchestration.interfaces.http.schemas import AnswerRequest, HumanRequestOut
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal
from app.shared.interfaces.http.problems import COMMON_PROBLEMS, problem_example

router = APIRouter(prefix="/runs", tags=["human-requests"], responses=COMMON_PROBLEMS)


@router.get(
    "/{run_id}/human-requests",
    response_model=list[HumanRequestOut],
    summary="Pendências humanas do run",
    responses={404: problem_example(404, "not_found", "run not found")},
)
async def list_human_requests(
    run_id: UUID, principal: ReadPrincipal, orchestration: Orchestration
) -> list[HumanRequestOut]:
    requests = await orchestration.list_human_requests.execute(run_id, principal)
    return [HumanRequestOut.from_domain(request) for request in requests]


@router.post(
    "/{run_id}/human-requests/{request_id}/answer",
    status_code=status.HTTP_202_ACCEPTED,
    response_model=HumanRequestOut,
    summary="Responde a pendência e retoma o run",
    description="O run volta para `QUEUED` e o worker o retoma com a resposta no contexto.",
    responses={
        404: problem_example(404, "not_found", "human request not found"),
        409: problem_example(409, "invalid_transition", "human request already answered"),
    },
)
async def answer_human_request(
    run_id: UUID,
    request_id: UUID,
    body: AnswerRequest,
    principal: WritePrincipal,
    orchestration: Orchestration,
) -> HumanRequestOut:
    answered = await orchestration.answer_human_request.execute(
        AnswerHumanRequestCommand(run_id=run_id, request_id=request_id, answer=body.answer),
        principal,
    )
    return HumanRequestOut.from_domain(answered)
