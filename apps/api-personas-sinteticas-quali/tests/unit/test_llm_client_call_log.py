"""Unit: cada ida à rede do `OpenAILLMClient` (e do LiteLLM) vira uma linha do log.

Cobre ok, erro (exceção original sobe inalterada), sem contexto (`unscoped`), as
três vias de rede (chat, structured via chat, structured via Responses API), o
fallback JSON (cada tentativa é uma linha) e o fail-open do recorder. O ledger de
usage (`usage_sink`) segue recebendo o mesmo evento. Sem rede.
"""

import httpx
import pytest
from pydantic import BaseModel

from personas_sinteticas_quali.adapters.llm import openai_client as mod
from personas_sinteticas_quali.adapters.llm.litellm_http import LiteLLMHttpClient
from personas_sinteticas_quali.adapters.llm.openai_client import OpenAILLMClient
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_PERSONA_NARRATIVE,
    OP_PERSONA_PROFILES,
    generation_usage_scope,
    llm_call_persona,
    llm_call_scope,
    llm_operation_scope,
)

_MSGS = [{"role": "system", "content": "sys"}, {"role": "user", "content": "gere"}]


class _Perfil(BaseModel):
    nome: str


class _Usage:
    prompt_tokens = 10
    completion_tokens = 4
    total_tokens = 14


class _Msg:
    def __init__(self, content=None, parsed=None, refusal=None):
        self.content = content
        self.parsed = parsed
        self.refusal = refusal


class _Completion:
    id = "cmpl-1"
    model = "gpt-4o-2026"
    usage = _Usage()

    def __init__(self, msg):
        self.choices = [type("C", (), {"message": msg})()]


class _Resp:
    id = "resp-1"
    model = "gpt-5-2026"

    class usage:
        input_tokens = 7
        output_tokens = 3
        total_tokens = 10

    def __init__(self, parsed, text):
        self.output_parsed = parsed
        self.output_text = text


class _Client:
    """SDK fake: `chat.completions.create` devolve/levanta na ordem dada."""

    def __init__(self, chat=(), resp=None):
        self._chat = list(chat)
        outer = self

        class _CC:
            async def create(self, **kw):
                item = outer._chat.pop(0) if len(outer._chat) > 1 else outer._chat[0]
                if isinstance(item, Exception):
                    raise item
                return item

        class _R:
            async def parse(self, **kw):
                if isinstance(resp, Exception):
                    raise resp
                return resp

        self.chat = type("Chat", (), {"completions": _CC()})()
        self.responses = _R()


class _Recorder:
    def __init__(self, falhar=False):
        self.entradas = []
        self._falhar = falhar

    def schedule(self, entry):
        if self._falhar:
            raise RuntimeError("recorder quebrado")
        self.entradas.append(entry)


class _Sink:
    def __init__(self):
        self.eventos = []

    async def publish(self, context, usage):
        self.eventos.append((context, usage))

    def registrar_descarte(self, motivo, **kw):
        pass


@pytest.fixture(autouse=True)
def _sem_espera(monkeypatch):
    async def _nada(*_a):
        return None

    monkeypatch.setattr(mod.asyncio, "sleep", _nada)


def _escopo():
    return (
        generation_usage_scope("t1", "u1", "c1"),
        llm_call_scope(user_name="Ana", grupo_id="g1"),
    )


async def test_chat_ok_grava_linha_completa_e_ledger_inalterado():
    rec, sink = _Recorder(), _Sink()
    client = OpenAILLMClient(
        _Client(chat=[_Completion(_Msg(content=" olá "))]), "gpt-4o",
        call_recorder=rec, usage_sink=sink,
    )
    g, s = _escopo()
    with g, s, llm_operation_scope(OP_PERSONA_NARRATIVE), llm_call_persona("p1", "persona 1/1 · Bia"):
        assert await client.chat(_MSGS) == "olá"

    (e,) = rec.entradas
    assert (e.tenant_id, e.user_id, e.correlation_id) == ("t1", "u1", "c1")
    assert (e.user_name, e.grupo_id, e.persona_id) == ("Ana", "g1", "p1")
    assert e.operation == OP_PERSONA_NARRATIVE
    assert e.purpose == "Escrever a narrativa da persona — persona 1/1 · Bia"
    assert e.status == "ok" and e.output == {"text": "olá"}
    assert e.request_meta == {"mode": "chat"}
    assert (e.input_tokens, e.output_tokens) == (10, 4)
    assert e.model == "gpt-4o-2026"
    assert e.input == _MSGS and e.prompt == "### system\nsys\n\n### user\ngere"
    assert e.latency_ms is not None and e.latency_ms >= 0
    # Ledger: o mesmo evento de sempre.
    assert len(sink.eventos) == 1
    assert sink.eventos[0][1].input_tokens == 10


async def test_chat_erro_grava_cada_tentativa_e_sobe_a_excecao_original():
    rec = _Recorder()
    boom = ConnectionError("provedor fora")
    client = OpenAILLMClient(_Client(chat=[boom]), "gpt-4o", call_recorder=rec)
    with pytest.raises(ConnectionError) as info:
        await client.chat(_MSGS, retries=2)
    assert info.value is boom
    assert [e.status for e in rec.entradas] == ["error", "error"]
    assert rec.entradas[0].error == "ConnectionError: provedor fora"
    assert rec.entradas[0].output is None


async def test_sem_contexto_grava_unscoped():
    rec = _Recorder()
    client = OpenAILLMClient(
        _Client(chat=[_Completion(_Msg(content="x"))]), "gpt-4o", call_recorder=rec
    )
    await client.chat(_MSGS)
    (e,) = rec.entradas
    assert e.tenant_id == "unscoped" and e.operation == "unknown" and e.user_id is None


async def test_json_mode_grava_saida_json():
    rec = _Recorder()
    client = OpenAILLMClient(
        _Client(chat=[_Completion(_Msg(content='{"a": 1}'))]), "gpt-4o", call_recorder=rec
    )
    await client.chat(_MSGS, json_mode=True)
    (e,) = rec.entradas
    assert e.request_meta == {"mode": "json"}
    assert e.output == {"json": {"a": 1}}


async def test_structured_via_chat_grava_schema_e_json():
    rec = _Recorder()
    client = OpenAILLMClient(
        _Client(chat=[_Completion(_Msg(content='{"nome": "Ana"}', parsed=_Perfil(nome="Ana")))]),
        "gpt-4o",
        call_recorder=rec,
    )
    with llm_operation_scope(OP_PERSONA_PROFILES):
        out = await client.structured(_MSGS, _Perfil)
    assert out.nome == "Ana"
    (e,) = rec.entradas
    assert e.request_meta == {"mode": "structured_chat", "response_format": "_Perfil"}
    assert e.output == {"json": {"nome": "Ana"}}
    assert e.operation == OP_PERSONA_PROFILES


async def test_structured_via_responses_grava_tokens_da_responses_api():
    rec = _Recorder()
    resp = _Resp(_Perfil(nome="Bia"), None)
    client = OpenAILLMClient(_Client(resp=resp), "gpt-5", call_recorder=rec)
    await client.structured(_MSGS, _Perfil)
    (e,) = rec.entradas
    assert e.request_meta == {"mode": "structured_responses", "response_format": "_Perfil"}
    assert e.output == {"json": {"nome": "Bia"}}
    assert (e.input_tokens, e.output_tokens) == (7, 3)


async def test_fallback_json_cada_tentativa_vira_linha():
    """3 tentativas structured falham na rede → 3 ERRO; o fallback vira linha `json` OK."""
    rec = _Recorder()
    falha = RuntimeError("schema recusado")
    client = OpenAILLMClient(
        _Client(chat=[falha, falha, falha, _Completion(_Msg(content='{"nome": "Caio"}'))]),
        "gpt-4o",
        call_recorder=rec,
    )
    out = await client.structured(_MSGS, _Perfil)
    assert out.nome == "Caio"
    assert [(e.status, e.request_meta["mode"]) for e in rec.entradas] == [
        ("error", "structured_chat"),
        ("error", "structured_chat"),
        ("error", "structured_chat"),
        ("ok", "json"),
    ]
    assert "Responda APENAS com JSON" in rec.entradas[-1].prompt


async def test_falha_do_recorder_nao_derruba_a_chamada(caplog):
    client = OpenAILLMClient(
        _Client(chat=[_Completion(_Msg(content="segue"))]), "gpt-4o",
        call_recorder=_Recorder(falhar=True),
    )
    assert await client.chat(_MSGS) == "segue"
    assert "llm_call_log_failed error_type=RuntimeError" in caplog.text


async def test_falha_do_recorder_nao_troca_a_excecao_do_provedor():
    boom = TimeoutError("lento")
    client = OpenAILLMClient(
        _Client(chat=[boom]), "gpt-4o", call_recorder=_Recorder(falhar=True)
    )
    with pytest.raises(TimeoutError) as info:
        await client.chat(_MSGS, retries=1)
    assert info.value is boom


async def test_litellm_grava_por_heranca():
    rec = _Recorder()

    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "id": "x",
                "model": "aira-gpt-5.4",
                "choices": [{"message": {"role": "assistant", "content": "oi"}}],
                "usage": {"prompt_tokens": 2, "completion_tokens": 1, "total_tokens": 3},
            },
        )

    client = LiteLLMHttpClient(
        "https://gw/v1", "k", "aira-gpt-5.4",
        transport=httpx.MockTransport(handler), call_recorder=rec,
    )
    assert await client.chat(_MSGS) == "oi"
    (e,) = rec.entradas
    assert e.status == "ok" and e.model == "aira-gpt-5.4"
    assert (e.input_tokens, e.output_tokens) == (2, 1)


def test_fabrica_repassa_o_recorder_nos_tres_provedores(monkeypatch):
    from personas_sinteticas_quali.adapters.llm.openai_client import get_llm_client
    from personas_sinteticas_quali.config import Settings

    rec = _Recorder()
    casos = [
        {"LLM_PROVIDER": "openai", "OPENAI_API_KEY": "sk"},
        {
            "LLM_PROVIDER": "azure", "AZURE_OPENAI_API_KEY": "k",
            "AZURE_OPENAI_ENDPOINT": "https://x.openai.azure.com/", "LLM_MODEL": "d",
        },
        {"LLM_PROVIDER": "litellm", "LITELLM_BASE_URL": "https://gw/v1", "LITELLM_API_KEY": "k"},
    ]
    for env in casos:
        base = {"DATABASE_URL": "postgresql://u:p@h:5432/db", "API_APP_URL": "http://a:1", **env}
        for k, v in base.items():
            monkeypatch.setenv(k, v)
        client = get_llm_client(Settings(_env_file=None), call_recorder=rec)
        assert client._call_recorder is rec, env["LLM_PROVIDER"]
        for k in env:
            monkeypatch.delenv(k)
