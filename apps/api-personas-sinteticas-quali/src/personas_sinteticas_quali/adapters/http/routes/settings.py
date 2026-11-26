"""Configurações de LLM + listagem de providers/models. Sob /personas.

Paridade com o original EXCETO export/import SQLite (cortado — legado do banco
antigo, decisão registrada no plano). Router protegido por gateway-trust.
"""

from __future__ import annotations

import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException

from personas_sinteticas_quali.adapters.http.auth import get_current_user
from personas_sinteticas_quali.adapters.http.schemas import SettingsPayload
from personas_sinteticas_quali.application.settings_service import SettingsService
from personas_sinteticas_quali.config import get_settings as get_config
from personas_sinteticas_quali.dependencies import get_settings_service

logger = logging.getLogger(__name__)

router = APIRouter(dependencies=[Depends(get_current_user)])

_OPENAI_FALLBACK_MODELS = [
    {"value": "gpt-4o", "label": "GPT-4o"},
    {"value": "gpt-4o-mini", "label": "GPT-4o Mini"},
    {"value": "gpt-4-turbo", "label": "GPT-4 Turbo"},
    {"value": "gpt-4", "label": "GPT-4"},
]
_AZURE_FALLBACK_MODELS = [
    {"value": "gpt-5.4", "label": "gpt-5.4"},
    {"value": "gpt-5-mini", "label": "gpt-5-mini"},
    {"value": "gpt-5-nano", "label": "gpt-5-nano"},
    {"value": "gpt-4.1-mini", "label": "gpt-4.1-mini"},
    {"value": "gpt-4o", "label": "gpt-4o"},
    {"value": "gpt-4o-mini", "label": "gpt-4o-mini"},
    {"value": "Assistants", "label": "Assistants (gpt-4o)"},
]
_PROVIDERS_STATIC = [
    {"id": "openai", "label": "OpenAI", "fallback_models": _OPENAI_FALLBACK_MODELS},
    {"id": "azure", "label": "Azure AI Foundry", "fallback_models": _AZURE_FALLBACK_MODELS},
    # Os modelos do gateway são aliases definidos pelo infra; o fallback é o
    # LITELLM_CHAT_MODEL (ou LLM_MODEL).
    {"id": "litellm", "label": "LiteLLM (gateway)", "fallback_models": []},
]


@router.get("/settings")
async def get_settings(svc: SettingsService = Depends(get_settings_service)):
    return await svc.get_settings()


@router.post("/settings")
async def save_settings(
    payload: SettingsPayload, svc: SettingsService = Depends(get_settings_service)
):
    result = await svc.save_settings(
        temperature=payload.temperature, max_tokens=payload.max_tokens, top_p=payload.top_p
    )
    if result is None:
        raise HTTPException(
            status_code=422,
            detail="Este provider não está configurado no servidor. Contate o administrador.",
        )
    return result


@router.get("/settings/providers")
async def list_providers():
    return {"providers": _PROVIDERS_STATIC}


@router.get("/settings/providers/{provider_id}/models")
async def list_provider_models(provider_id: str):
    if provider_id == "openai":
        return await _fetch_openai_models()
    if provider_id == "azure":
        return {"source": "fallback", "models": _AZURE_FALLBACK_MODELS}
    if provider_id == "litellm":
        return await _fetch_litellm_models()
    raise HTTPException(status_code=404, detail=f"Provider '{provider_id}' não encontrado.")


async def _fetch_openai_models():
    api_key = get_config().openai_api_key
    if not api_key:
        return {"source": "fallback", "reason": "OPENAI_API_KEY não configurado", "models": _OPENAI_FALLBACK_MODELS}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                "https://api.openai.com/v1/models",
                headers={"Authorization": f"Bearer {api_key}"},
            )
            resp.raise_for_status()
            data = resp.json()
        gpt_models = sorted(m["id"] for m in data.get("data", []) if m["id"].startswith("gpt-"))
        return {"source": "dynamic", "models": [{"value": m, "label": m} for m in gpt_models]}
    except Exception as exc:
        logger.warning("Falha ao buscar modelos OpenAI dinamicamente: %s", exc)
        return {"source": "fallback", "reason": str(exc), "models": _OPENAI_FALLBACK_MODELS}


async def _fetch_litellm_models():
    cfg = get_config()
    model = cfg.litellm_model
    fallback = [{"value": model, "label": model}] if model else []
    if not (cfg.litellm_base_url and cfg.litellm_api_key):
        return {"source": "fallback", "reason": "LITELLM_BASE_URL/LITELLM_API_KEY não configurados", "models": fallback}
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.get(
                f"{cfg.litellm_base_url.rstrip('/')}/models",
                headers={"Authorization": f"Bearer {cfg.litellm_api_key}"},
            )
            resp.raise_for_status()
            data = resp.json()
        models = sorted(m["id"] for m in data.get("data", []))
        return {"source": "dynamic", "models": [{"value": m, "label": m} for m in models]}
    except Exception as exc:
        logger.warning("Falha ao buscar modelos do LiteLLM dinamicamente: %s", exc)
        return {"source": "fallback", "reason": str(exc), "models": fallback}
