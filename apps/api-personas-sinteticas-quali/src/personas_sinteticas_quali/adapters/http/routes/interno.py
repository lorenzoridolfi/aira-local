"""Rotas internas (sem usuário): callback da lambda e diagnóstico de medição.

Montado sob /personas/interno; protegido só por verify_internal_token
(header X-Internal-Token) — quem chama é a lambda ou o operador, não um usuário.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response

from personas_sinteticas_quali.adapters.http.auth import verify_internal_token
from personas_sinteticas_quali.adapters.usage import get_usage_client
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.config import get_settings
from personas_sinteticas_quali.dependencies import get_orquestracao_service

router = APIRouter()


@router.post(
    "/orquestracao/{job_id}/concluido",
    status_code=204,
    dependencies=[Depends(verify_internal_token)],
)
async def concluir_orquestracao(
    job_id: str,
    svc: OrquestracaoService = Depends(get_orquestracao_service),
):
    try:
        await svc.persistir(job_id)
    except Exception:
        raise HTTPException(status_code=502, detail="Falha ao persistir personas geradas")
    return Response(status_code=204)


@router.get(
    "/llm-usage/stats",
    dependencies=[Depends(verify_internal_token)],
)
async def stats_llm_usage():
    """Contadores de publicação de consumo LLM do processo.

    Existe porque a publicação é fail-open: uma perda não produz sintoma nenhum
    no caminho do usuário. Sem esta rota, a única forma de descobrir que o ledger
    parou é comparar `llm_usage_events` com `personas.personas` — que foi como o
    defeito de 04–14/09/2026 acabou aparecendo, onze dias depois.

    Fica FORA de `/health` de propósito: aquele path é o health-check do target
    group do ALB e não deve crescer nem mudar de forma.
    """
    return get_usage_client(get_settings().api_app_internal_url).estatisticas()
