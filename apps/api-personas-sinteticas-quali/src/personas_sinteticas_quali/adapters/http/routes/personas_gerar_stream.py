"""SSE de gerar-direto via EventSource nativo. Montado sob /personas SEM guard.

A auth aqui é só o ticket de curta duração (query param `ticket`) — o EventSource
do browser não envia headers customizados, então não há get_current_user_id. O
payload da geração foi guardado no Redis no POST /gerar-direto/ticket e é carregado
pelo `jti` do ticket. TicketInvalido → 401 via error_handlers.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Request

from personas_sinteticas_quali.adapters.http.sse import sse_response
from personas_sinteticas_quali.application.gerar_direto_stream_service import GerarDiretoStreamService
from personas_sinteticas_quali.application.llm_usage_context import stream_com_escopo_de_uso
from personas_sinteticas_quali.application.persona_generation import PersonaGenerationService
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import (
    get_gerar_direto_stream_service,
    get_llm,
    get_persona_generation_service,
)
from personas_sinteticas_quali.ports import LLMClient

router = APIRouter()


@router.get("/gerar-direto/stream")
async def stream_gerar_direto(
    ticket: str,
    request: Request,
    svc: GerarDiretoStreamService = Depends(get_gerar_direto_stream_service),
    gen: PersonaGenerationService = Depends(get_persona_generation_service),
    llm: LLMClient = Depends(get_llm),
):
    """Consome o ticket e executa a geracao dentro do contexto de usage."""
    user_id, tenant_id, correlation_id, payload = await svc.validar_e_carregar(ticket)
    user_name = svc.user_name_do_payload(payload)

    agen = gen.gerar_direto_sse(
        payload["quantidade"],
        payload["instrucoes"],
        llm=llm,
        atributos=payload.get("atributos"),
        grupo=payload.get("grupo"),
        user_id=user_id,
        grupo_id=payload.get("grupo_id"),
        contexto_produto=payload.get("contexto_produto"),
        tenant_id=tenant_id,
        # BG-01: ticket emitido antes do deploy não tem estes campos → None.
        resumo_grupo=payload.get("resumo_grupo"),
        nome_grupo=payload.get("nome_grupo"),
        resumo_contexto_produto=payload.get("resumo_contexto_produto"),
    )
    return sse_response(
        stream_com_escopo_de_uso(
            agen,
            tenant_id=tenant_id,
            user_id=user_id,
            correlation_id=correlation_id,
            user_name=user_name,
            grupo_id=payload.get("grupo_id"),
        ),
        request,
        heartbeat=get_settings().sse_heartbeat_interval_seconds,
    )
