"""Configurações de LLM (params governados pela UI; provider/model pelo secret).

Porta services/settings.py. O export/import SQLite foi CORTADO (legado do banco
antigo). provider/model vêm das settings (Secret Manager); a UI só ajusta
temperature/max_tokens/top_p, persistidos na tabela `settings`.
"""

from __future__ import annotations

import logging
from typing import Optional

from personas_sinteticas_quali.config import Settings
from personas_sinteticas_quali.ports import UnitOfWork

logger = logging.getLogger(__name__)


class SettingsService:
    def __init__(self, uow: UnitOfWork, settings: Settings) -> None:
        self._uow = uow
        self._cfg = settings

    def _provider_status(self) -> dict:
        c = self._cfg
        return {
            "openai": bool(c.openai_api_key),
            "azure": bool(c.azure_openai_api_key and c.azure_openai_endpoint),
            "litellm": bool(c.litellm_base_url and c.litellm_api_key),
        }

    async def get_settings(self) -> dict:
        async with self._uow as u:
            temperature = float(await u.settings.get("llm_temperature", "0.8"))
            max_tokens = int(await u.settings.get("llm_max_tokens", "4096"))
            top_p = float(await u.settings.get("llm_top_p", "1.0"))
        status = self._provider_status()
        return {
            "provider": self._cfg.llm_provider,
            "model": (
                self._cfg.litellm_model
                if (self._cfg.llm_provider or "").strip().lower() == "litellm"
                else self._cfg.llm_model
            ),
            "temperature": temperature,
            "max_tokens": max_tokens,
            "top_p": top_p,
            "provider_status": {
                "openai": {"configured": status["openai"]},
                "azure": {"configured": status["azure"]},
                "litellm": {"configured": status["litellm"]},
            },
        }

    async def save_settings(
        self, *, temperature: float, max_tokens: int, top_p: float
    ) -> Optional[dict]:
        effective = self._cfg.llm_provider
        if not self._provider_status().get(effective):
            logger.warning("[Settings] provider '%s' (do secret) não configurado", effective)
            return None  # provider não configurado
        async with self._uow as u:
            await u.settings.set("llm_temperature", str(temperature))
            await u.settings.set("llm_max_tokens", str(max_tokens))
            await u.settings.set("llm_top_p", str(top_p))
            await u.commit()
        return {"status": "ok", "message": "Configurações salvas com sucesso."}
