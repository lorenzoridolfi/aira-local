"""Disparo, status e SSE da orquestração assíncrona (SQS + Redis).

Montado sob /personas/orquestracao. O POST e o GET de status usam a auth de
usuário do resto do app; o SSE (`/{job_id}/stream`) NÃO — o `EventSource` do
browser é GET-only e não envia headers, então a credencial dele é o ticket
emitido no POST (mesmo desenho de `/personas/gerar-direto/stream`).

Diferença em relação ao ticket de gerar-direto: este é REUTILIZÁVEL. Lá, um 2º
GET re-dispararia a geração; aqui o job já foi disparado e roda nas lambdas —
reconectar depois de uma queda é o comportamento desejado (ROLL-09).
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request
from redis.exceptions import RedisError

from personas_sinteticas_quali.adapters.http.auth import get_current_user_id
from personas_sinteticas_quali.adapters.http.capacidade import CapacidadeDoRequest, get_capacidade
from personas_sinteticas_quali.adapters.http.schemas import OrquestracaoPayload
from personas_sinteticas_quali.adapters.http.sse import sse_response
from personas_sinteticas_quali.application.job_ticket_service import JobTicketService
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.orquestracao_stream_service import (
    OrquestracaoStreamService,
)
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import (
    get_job_ticket_service,
    get_orquestracao_service,
    get_orquestracao_stream_service,
)

router = APIRouter()

MAX_PERSONAS_POR_REQUISICAO = 20


@router.post("", status_code=202)
@router.post("/", status_code=202)
async def solicitar_orquestracao(
    payload: OrquestracaoPayload,
    user_id: str = Depends(get_current_user_id),
    svc: OrquestracaoService = Depends(get_orquestracao_service),
    tickets: JobTicketService = Depends(get_job_ticket_service),
    capacidade: CapacidadeDoRequest = Depends(get_capacidade),
):
    """Dispara o job e devolve o ticket do SSE junto.

    O ticket sai daqui (e não de um endpoint separado) porque só existe job para
    acompanhar depois que a publicação na fila deu certo: falha de publicação
    (503/FilaNaoConfigurada, 502/FalhaAoPublicar) propaga antes, e o cliente não
    recebe nem `job_id` nem ticket.
    """
    if payload.quantidade < 1 or payload.quantidade > MAX_PERSONAS_POR_REQUISICAO:
        raise HTTPException(
            status_code=400,
            detail=f"Quantidade de personas deve ser entre 1 e {MAX_PERSONAS_POR_REQUISICAO}.",
        )
    # Teto de personas por grupo: checado no disparo. O callback da lambda
    # persiste o que foi aprovado aqui, sem rechecar.
    await capacidade.personas_no_grupo(payload.grupo_id, payload.quantidade)
    job_id = await svc.solicitar(
        quantidade=payload.quantidade,
        instrucoes=payload.instrucoes,
        grupo=payload.grupo,
        grupo_id=payload.grupo_id,
        atributos=payload.atributos,
        contexto_produto=payload.contexto_produto,
        user_id=user_id,
        resumo_grupo=payload.resumo_grupo,
        nome_grupo=payload.nome_grupo,
        resumo_contexto_produto=payload.resumo_contexto_produto,
    )
    return {"job_id": job_id, **tickets.emitir(user_id, job_id)}


@router.get("/{job_id}/status")
async def consultar_status_orquestracao(
    job_id: str,
    user_id: str = Depends(get_current_user_id),
    svc: OrquestracaoService = Depends(get_orquestracao_service),
):
    try:
        status = await svc.status(job_id)
    except RedisError:
        raise HTTPException(status_code=502, detail="Redis indisponível")
    if status is None:
        raise HTTPException(status_code=404, detail="Job não encontrado")
    return status


@router.get("/{job_id}/stream")
async def stream_orquestracao(
    job_id: str,
    ticket: str,
    request: Request,
    tickets: JobTicketService = Depends(get_job_ticket_service),
    svc: OrquestracaoService = Depends(get_orquestracao_service),
    stream_svc: OrquestracaoStreamService = Depends(get_orquestracao_stream_service),
):
    """SSE do progresso do job. Sem guard de usuário — a credencial é o ticket.

    TicketInvalido → 401 e TicketDeOutroJob → 403, ambos via `error_handlers`.
    O 404 de job inexistente é resolvido ANTES de abrir o stream: depois que a
    `StreamingResponse` começa, não há mais como devolver status code.
    """
    tickets.validar(ticket, job_id)

    try:
        status = await svc.status(job_id)
    except RedisError:
        raise HTTPException(status_code=502, detail="Redis indisponível")
    if status is None:
        raise HTTPException(status_code=404, detail="Job não encontrado")

    return sse_response(
        stream_svc.stream(job_id),
        request,
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )
