"""Adapter do port LLMClient sobre o gateway LiteLLM por HTTP, sem o SDK `openai`.

Herda de `OpenAILLMClient` toda a lógica (retries, medição de consumo, saneamento de
NUL, structured e fallback JSON) e troca só a ida à rede: `POST {base_url}/chat/completions`
com `Authorization: Bearer`. A resposta JSON vira objeto de atributos, que é o que o
resto do adapter lê (`resp.choices[0].message.content`, `resp.usage.prompt_tokens`...).

Structured sempre por Chat Completions: a Responses API do gateway falha no Azure por
trás dele (api-version antiga), e o json_schema strict do chat funciona.
"""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import TYPE_CHECKING, Any

import httpx
from pydantic import BaseModel

from personas_sinteticas_quali.adapters.llm.openai_client import LLM_TIMEOUT, OpenAILLMClient
from personas_sinteticas_quali.ports import LLMUsageSink

if TYPE_CHECKING:
    from personas_sinteticas_quali.adapters.llm.call_log import LlmCallRecorder

# O WAF do gateway devolve página HTML inteira no 403; o log não precisa dela toda.
_MAX_CORPO_ERRO = 500


class LiteLLMHttpError(RuntimeError):
    """Resposta HTTP de erro do gateway LiteLLM."""

    def __init__(self, status_code: int, corpo: str) -> None:
        super().__init__(f"LiteLLM /chat/completions falhou ({status_code}): {corpo}")
        self.status_code = status_code


class LiteLLMHttpClient(OpenAILLMClient):
    """LLMClient que fala com o LiteLLM por requisição HTTP."""

    def __init__(
        self,
        base_url: str,
        api_key: str,
        model: str,
        *,
        temperature: float = 0.8,
        max_tokens: int = 4096,
        top_p: float = 1.0,
        usage_sink: LLMUsageSink | None = None,
        strict_usage: bool = False,
        transport: httpx.AsyncBaseTransport | None = None,
        call_recorder: "LlmCallRecorder | None" = None,
    ) -> None:
        """Inicializa o adapter.

        Args:
            base_url: URL do gateway com o `/v1` (ex.: `https://gateway/v1`).
            api_key: Key do LiteLLM, enviada como Bearer.
            model: Alias do modelo no gateway (ex.: `aira-gpt-5.4`).
            transport: Transporte httpx alternativo, só para testes (`MockTransport`).
            call_recorder: Destino do log de chamadas; a gravação é herdada do
                `OpenAILLMClient` (os pontos de rede passam por `_create_completion`).
        """
        super().__init__(
            None,  # sem cliente SDK: a rede é feita aqui
            model,
            temperature=temperature,
            max_tokens=max_tokens,
            top_p=top_p,
            provider="litellm",
            usage_sink=usage_sink,
            strict_usage=strict_usage,
            use_responses_api=False,
            call_recorder=call_recorder,
        )
        self.base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._transport = transport

    async def _create_completion(self, **kwargs: Any) -> Any:
        timeout = kwargs.pop("timeout", LLM_TIMEOUT)
        # Um cliente por chamada, como em `routes/settings.py`: o adapter é criado por
        # requisição (dependencies.get_llm) e não teria quem fechasse um cliente compartilhado.
        async with httpx.AsyncClient(timeout=timeout, transport=self._transport) as client:
            resp = await client.post(
                f"{self.base_url}/chat/completions",
                json=kwargs,
                headers={"Authorization": f"Bearer {self._api_key}"},
            )
        if resp.is_error:
            raise LiteLLMHttpError(resp.status_code, resp.text[:_MAX_CORPO_ERRO])
        return json.loads(resp.text, object_hook=lambda d: SimpleNamespace(**d))

    async def _parse_completion(self, **kwargs: Any) -> Any:
        """Sem o helper strict do SDK: manda o JSON schema do pydantic, sem `strict`."""
        response_model: type[BaseModel] = kwargs.pop("response_format")
        kwargs["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": response_model.__name__,
                "schema": response_model.model_json_schema(),
            },
        }
        return await self._create_completion(**kwargs)
