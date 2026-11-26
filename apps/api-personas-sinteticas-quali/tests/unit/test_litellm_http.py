"""Unit do LLMClient do LiteLLM por HTTP (sem o SDK `openai`).

O gateway é um `httpx.MockTransport` que registra as requisições. Sem rede.
"""

import json

import httpx
import pytest
from pydantic import BaseModel

from personas_sinteticas_quali.adapters.llm import openai_client
from personas_sinteticas_quali.adapters.llm.litellm_http import (
    LiteLLMHttpClient,
    LiteLLMHttpError,
)
from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    llm_operation_scope,
)
from personas_sinteticas_quali.ports import LLMCallContext, LLMUsage


class _Persona(BaseModel):
    nome: str
    idade: int


class _Sink:
    def __init__(self) -> None:
        self.events: list[tuple[LLMCallContext, LLMUsage]] = []

    async def publish(self, context: LLMCallContext, usage: LLMUsage) -> None:
        self.events.append((context, usage))


def _completion(content: str, *, usage: dict | None = None) -> dict:
    return {
        "id": "chatcmpl-1",
        "model": "aira-gpt-5.4",
        "choices": [
            {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": content}}
        ],
        "usage": usage
        or {
            "prompt_tokens": 12,
            "completion_tokens": 5,
            "total_tokens": 17,
            "prompt_tokens_details": {"cached_tokens": 3},
        },
    }


def _gateway(respostas: list[httpx.Response]) -> tuple[httpx.MockTransport, list[httpx.Request]]:
    """Transporte que devolve as respostas na ordem (repete a última) e guarda as requisições."""
    feitas: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        feitas.append(request)
        return respostas[min(len(feitas) - 1, len(respostas) - 1)]

    return httpx.MockTransport(handler), feitas


def _client(transport: httpx.MockTransport, **kwargs) -> LiteLLMHttpClient:
    return LiteLLMHttpClient(
        "https://litellm.test/v1/", "sk-litellm", "aira-gpt-5.4", transport=transport, **kwargs
    )


@pytest.fixture(autouse=True)
def _sem_espera(monkeypatch):
    """Os retries do adapter dormem 1s entre tentativas."""

    async def _sleep(_segundos: float) -> None:
        return None

    monkeypatch.setattr(openai_client.asyncio, "sleep", _sleep)


async def test_chat_faz_post_no_gateway_com_bearer():
    transport, feitas = _gateway([httpx.Response(200, json=_completion(" olá "))])

    resposta = await _client(transport).chat([{"role": "user", "content": "oi"}])

    assert resposta == "olá"
    req = feitas[0]
    assert req.method == "POST"
    assert str(req.url) == "https://litellm.test/v1/chat/completions"
    assert req.headers["Authorization"] == "Bearer sk-litellm"
    corpo = json.loads(req.content)
    assert corpo["model"] == "aira-gpt-5.4"
    assert corpo["messages"] == [{"role": "user", "content": "oi"}]
    assert "temperature" not in corpo  # alias de reasoning model
    assert "timeout" not in corpo  # vai para o httpx, não para o payload


async def test_chat_json_mode_envia_response_format():
    transport, feitas = _gateway([httpx.Response(200, json=_completion("{}"))])

    await _client(transport).chat([{"role": "user", "content": "json"}], json_mode=True)

    assert json.loads(feitas[0].content)["response_format"] == {"type": "json_object"}


async def test_structured_envia_json_schema_strict_e_valida_o_modelo():
    transport, feitas = _gateway(
        [httpx.Response(200, json=_completion('{"nome": "Ana", "idade": 30}'))]
    )

    persona = await _client(transport).structured(
        [{"role": "user", "content": "gere"}], _Persona
    )

    assert persona == _Persona(nome="Ana", idade=30)
    assert len(feitas) == 1  # Chat Completions, nunca Responses API
    rf = json.loads(feitas[0].content)["response_format"]
    assert rf["type"] == "json_schema"
    assert rf["json_schema"]["strict"] is True
    assert rf["json_schema"]["schema"]["additionalProperties"] is False


async def test_structured_sem_helper_do_sdk_manda_schema_do_pydantic(monkeypatch):
    monkeypatch.setattr(openai_client, "_strict_response_format", lambda _model: None)
    transport, feitas = _gateway(
        [httpx.Response(200, json=_completion('{"nome": "Bia", "idade": 41}'))]
    )

    persona = await _client(transport).structured([{"role": "user", "content": "gere"}], _Persona)

    assert persona == _Persona(nome="Bia", idade=41)
    rf = json.loads(feitas[0].content)["response_format"]
    assert rf == {
        "type": "json_schema",
        "json_schema": {"name": "_Persona", "schema": _Persona.model_json_schema()},
    }


async def test_usage_publicado_com_provider_litellm():
    sink = _Sink()
    transport, _ = _gateway([httpx.Response(200, json=_completion("ok"))])

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope("persona_narrative"):
            await _client(transport, usage_sink=sink).chat([{"role": "user", "content": "x"}])

    _, usage = sink.events[0]
    assert usage.provider == "litellm"
    assert usage.event_key == "litellm:chatcmpl-1"
    assert usage.model == "aira-gpt-5.4"
    assert (usage.input_tokens, usage.output_tokens, usage.total_tokens) == (12, 5, 17)
    assert usage.cached_tokens == 3


async def test_erro_http_tenta_de_novo_e_recupera():
    transport, feitas = _gateway(
        [httpx.Response(502, text="bad gateway"), httpx.Response(200, json=_completion("ok"))]
    )

    assert await _client(transport).chat([{"role": "user", "content": "x"}]) == "ok"
    assert len(feitas) == 2


async def test_erro_http_persistente_levanta_com_status_e_sem_a_key():
    transport, feitas = _gateway([httpx.Response(403, text="<html>blocked</html>")])

    with pytest.raises(LiteLLMHttpError) as exc:
        await _client(transport).chat([{"role": "user", "content": "x"}])

    assert exc.value.status_code == 403
    assert "blocked" in str(exc.value)
    assert "sk-litellm" not in str(exc.value)
    assert len(feitas) == openai_client.LLM_RETRIES
