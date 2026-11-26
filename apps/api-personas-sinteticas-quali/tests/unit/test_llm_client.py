"""Unit do adapter LLM — roteamento do structured output e fábrica.

O cliente async subjacente (OpenAI/Azure) é simulado por um fake que registra
as chamadas e devolve respostas canônicas. Sem rede.
"""

import json

import pytest
from openai import AsyncAzureOpenAI, AsyncOpenAI
from pydantic import BaseModel

from personas_sinteticas_quali.adapters.llm import openai_client as mod
from personas_sinteticas_quali.adapters.llm.litellm_http import LiteLLMHttpClient
from personas_sinteticas_quali.adapters.llm.openai_client import (
    OpenAILLMClient,
    _is_responses_api_model,
    _normalize_endpoint,
    _parse_json_response,
    _strict_response_format,
    get_llm_client,
    is_reasoning_model,
)
from personas_sinteticas_quali.config import Settings
from personas_sinteticas_quali.domain.errors import ProviderNaoConfigurado


# --- modelos de teste --------------------------------------------------------

class _Inner(BaseModel):
    x: int


class _Outer(BaseModel):
    name: str
    inner: _Inner


# --- fakes do cliente async --------------------------------------------------

class _Msg:
    def __init__(self, *, content=None, parsed=None, refusal=None):
        self.content = content
        self.parsed = parsed
        self.refusal = refusal


class _Completion:
    def __init__(self, message):
        self.choices = [type("C", (), {"message": message})()]


class _RespObj:
    def __init__(self, *, output_parsed=None, output_text=None):
        self.output_parsed = output_parsed
        self.output_text = output_text


class _FakeAsyncClient:
    def __init__(self, *, has_responses=True, chat_return=None, beta_return=None, resp_return=None):
        self.calls = []
        outer = self

        class _ChatCompletions:
            async def create(self, **kw):
                outer.calls.append(("chat.create", kw))
                return chat_return

        class _Chat:
            completions = _ChatCompletions()

        class _BetaChatCompletions:
            async def parse(self, **kw):
                outer.calls.append(("beta.parse", kw))
                return beta_return

        class _BetaChat:
            completions = _BetaChatCompletions()

        class _Beta:
            chat = _BetaChat()

        class _Responses:
            async def parse(self, **kw):
                outer.calls.append(("responses.parse", kw))
                return resp_return

        self.chat = _Chat()
        self.beta = _Beta()
        if has_responses:
            self.responses = _Responses()

    def call_names(self):
        return [name for name, _ in self.calls]


# --- helpers de puros --------------------------------------------------------

@pytest.mark.parametrize(
    "model,expected",
    [("o1-mini", True), ("o3", True), ("o4-x", True), ("gpt-5", True),
     ("gpt-4o", False), ("", False), (None, False)],
)
def test_is_reasoning_model(model, expected):
    assert is_reasoning_model(model) is expected


def test_is_responses_api_model():
    assert _is_responses_api_model("gpt-5") is True
    assert _is_responses_api_model("gpt-6-mini") is True
    assert _is_responses_api_model("gpt-4o") is False
    assert _is_responses_api_model("o1") is False


def test_normalize_endpoint():
    assert _normalize_endpoint("https://x.openai.azure.com/openai/deployments/y") == "https://x.openai.azure.com/"
    assert _normalize_endpoint("https://x.openai.azure.com") == "https://x.openai.azure.com/"


def test_strict_response_format_recursive_additional_properties():
    rf = _strict_response_format(_Outer)
    assert rf is not None
    schema = rf["json_schema"]["schema"]

    def _all_objects_strict(node):
        if isinstance(node, dict):
            if node.get("type") == "object" and "properties" in node:
                assert node.get("additionalProperties") is False
            for v in node.values():
                _all_objects_strict(v)
        elif isinstance(node, list):
            for v in node:
                _all_objects_strict(v)

    _all_objects_strict(schema)


# --- roteamento do structured ------------------------------------------------

async def test_structured_gpt5_uses_responses_parse():
    expected = _Outer(name="a", inner=_Inner(x=1))
    fake = _FakeAsyncClient(has_responses=True, resp_return=_RespObj(output_parsed=expected))
    client = OpenAILLMClient(fake, model="gpt-5")
    out = await client.structured([{"role": "user", "content": "x"}], _Outer)
    assert out is expected
    assert fake.call_names() == ["responses.parse"]


async def test_structured_gpt4o_uses_chat_create_with_strict_format():
    expected = _Outer(name="b", inner=_Inner(x=2))
    fake = _FakeAsyncClient(chat_return=_Completion(_Msg(parsed=expected)))
    client = OpenAILLMClient(fake, model="gpt-4o")
    out = await client.structured([{"role": "user", "content": "x"}], _Outer)
    assert out is expected
    assert fake.call_names() == ["chat.create"]
    _, kwargs = fake.calls[0]
    assert "response_format" in kwargs
    assert kwargs["temperature"] == 0.0  # gpt-4o não é reasoning


async def test_structured_reasoning_model_omits_temperature():
    expected = _Outer(name="c", inner=_Inner(x=3))
    fake = _FakeAsyncClient(has_responses=False, chat_return=_Completion(_Msg(parsed=expected)))
    client = OpenAILLMClient(fake, model="o1-mini")  # reasoning, não responses-api
    await client.structured([{"role": "user", "content": "x"}], _Outer)
    _, kwargs = fake.calls[0]
    assert "temperature" not in kwargs


async def test_structured_falls_back_to_beta_parse_when_no_strict_format(monkeypatch):
    monkeypatch.setattr(mod, "_strict_response_format", lambda m: None)
    expected = _Outer(name="d", inner=_Inner(x=4))
    fake = _FakeAsyncClient(has_responses=False, beta_return=_Completion(_Msg(parsed=expected)))
    client = OpenAILLMClient(fake, model="gpt-4o")
    out = await client.structured([{"role": "user", "content": "x"}], _Outer)
    assert out is expected
    assert fake.call_names() == ["beta.parse"]


# --- chat --------------------------------------------------------------------

async def test_chat_returns_stripped_content():
    fake = _FakeAsyncClient(chat_return=_Completion(_Msg(content="  olá  ")))
    client = OpenAILLMClient(fake, model="gpt-4o")
    out = await client.chat([{"role": "user", "content": "x"}])
    assert out == "olá"


async def test_chat_retries_then_raises(monkeypatch):
    async def _no_sleep(*a):
        return None

    monkeypatch.setattr(mod.asyncio, "sleep", _no_sleep)

    class _Boom:
        def __init__(self):
            self.calls = 0
            outer = self

            class _CC:
                async def create(self, **kw):
                    outer.calls += 1
                    raise RuntimeError("boom")

            class _Chat:
                completions = _CC()

            self.chat = _Chat()

    boom = _Boom()
    client = OpenAILLMClient(boom, model="gpt-4o")
    with pytest.raises(RuntimeError):
        await client.chat([{"role": "user", "content": "x"}], retries=3)
    assert boom.calls == 3


# --- fábrica -----------------------------------------------------------------

def _settings(**env) -> Settings:
    # `API_APP_URL` é obrigatória desde que o destino do ledger deixou de ter
    # default de laptop (`config._validate_usage_sink_url`).
    base = {
        "DATABASE_URL": "postgresql://u:p@h:5432/db",
        "API_APP_URL": "http://api-app.test:3001",
    }
    base.update(env)
    import os

    for k, v in base.items():
        os.environ[k] = v
    try:
        return Settings(_env_file=None)
    finally:
        for k in base:
            os.environ.pop(k, None)


def test_get_llm_client_openai():
    s = _settings(LLM_PROVIDER="openai", LLM_MODEL="gpt-4o", OPENAI_API_KEY="sk-x")
    client = get_llm_client(s)
    assert client.model == "gpt-4o"
    assert isinstance(client._client, AsyncOpenAI)


def test_get_llm_client_openai_missing_key_raises():
    s = _settings(LLM_PROVIDER="openai", OPENAI_API_KEY="")
    with pytest.raises(ProviderNaoConfigurado):
        get_llm_client(s)


def test_get_llm_client_azure():
    s = _settings(
        LLM_PROVIDER="azure",
        LLM_MODEL="meu-deploy",
        AZURE_OPENAI_API_KEY="k",
        AZURE_OPENAI_ENDPOINT="https://x.openai.azure.com/openai/",
    )
    client = get_llm_client(s)
    assert client.model == "meu-deploy"  # deployment = model
    assert isinstance(client._client, AsyncAzureOpenAI)


@pytest.mark.parametrize(
    "env",
    [
        {"LLM_PROVIDER": "azure", "AZURE_OPENAI_API_KEY": "", "AZURE_OPENAI_ENDPOINT": "https://x/", "LLM_MODEL": "d"},
        {"LLM_PROVIDER": "azure", "AZURE_OPENAI_API_KEY": "k", "AZURE_OPENAI_ENDPOINT": "", "LLM_MODEL": "d"},
        {"LLM_PROVIDER": "azure", "AZURE_OPENAI_API_KEY": "k", "AZURE_OPENAI_ENDPOINT": "https://x/", "LLM_MODEL": ""},
    ],
)
def test_get_llm_client_azure_missing_config_raises(env):
    s = _settings(**env)
    with pytest.raises(ProviderNaoConfigurado):
        get_llm_client(s)


def test_get_llm_client_litellm():
    s = _settings(
        LLM_PROVIDER="litellm",
        LLM_MODEL="gpt-5.4",
        LITELLM_BASE_URL="https://litellm.test/v1",
        LITELLM_API_KEY="sk-litellm",
    )
    client = get_llm_client(s)
    assert client.model == "gpt-5.4"  # alias do gateway
    assert isinstance(client, LiteLLMHttpClient)
    assert client._client is None  # HTTP puro, sem cliente do SDK
    assert client.base_url == "https://litellm.test/v1"
    assert client._api_key == "sk-litellm"
    assert client._provider == "litellm"  # é o que vai para o ledger de consumo


def test_get_llm_client_litellm_usa_litellm_chat_model():
    """LLM_MODEL é o deployment do Azure (compartilhado); o gateway quer o alias dele."""
    s = _settings(
        LLM_PROVIDER="litellm",
        LLM_MODEL="gpt-5.4",
        LITELLM_CHAT_MODEL="aira-gpt-5.4",
        LITELLM_BASE_URL="https://litellm.test/v1",
        LITELLM_API_KEY="sk-litellm",
    )
    client = get_llm_client(s)
    assert client.model == "aira-gpt-5.4"
    assert client.is_reasoning()  # alias com prefixo continua reasoning: sem temperature
    assert client.via_gateway  # a geração não troca o alias por `gpt-5.4`


async def test_litellm_structured_vai_por_chat_completions_mesmo_em_gpt5():
    """A Responses API do gateway falha (Azure com api-version antiga)."""
    s = _settings(
        LLM_PROVIDER="litellm",
        LLM_MODEL="gpt-5.4",
        LITELLM_BASE_URL="https://litellm.test/v1",
        LITELLM_API_KEY="sk-litellm",
    )
    client = get_llm_client(s)
    chamadas: list[str] = []

    async def via_chat(messages, response_model, temp, model):
        chamadas.append("chat")
        return None

    async def via_responses(messages, response_model, model):
        chamadas.append("responses")

    client._structured_via_chat = via_chat
    client._structured_via_responses = via_responses
    client._extrair_structured = lambda completion, response_model: "ok"

    assert await client._structured_uma_tentativa([], _Outer, 0.0, "gpt-5.4") == "ok"
    assert chamadas == ["chat"]


@pytest.mark.parametrize(
    ("model", "esperado"),
    [
        ("gpt-5.4", True),
        ("aira-gpt-5.4", True),
        ("o3-mini", True),
        ("aira-gpt-4o-mini", False),
        ("aira-sonnet", False),
        ("gpt-4o", False),
        ("", False),
    ],
)
def test_is_reasoning_model_reconhece_alias_do_gateway(model, esperado):
    assert is_reasoning_model(model) is esperado


@pytest.mark.parametrize(
    "env",
    [
        {"LLM_PROVIDER": "litellm", "LITELLM_BASE_URL": "", "LITELLM_API_KEY": "k", "LLM_MODEL": "m"},
        {"LLM_PROVIDER": "litellm", "LITELLM_BASE_URL": "https://x/v1", "LITELLM_API_KEY": "", "LLM_MODEL": "m"},
        {"LLM_PROVIDER": "litellm", "LITELLM_BASE_URL": "https://x/v1", "LITELLM_API_KEY": "k", "LLM_MODEL": ""},
    ],
)
def test_get_llm_client_litellm_missing_config_raises(env):
    s = _settings(**env)
    with pytest.raises(ProviderNaoConfigurado):
        get_llm_client(s)


# --- saneamento do byte NUL (RF-01) ------------------------------------------
#
# O NUL entra pelo escape JSON \u0000: json.loads o decodifica em NUL real, e o
# Postgres recusa o byte em coluna text (CharacterNotInRepertoireError). Incidente
# de 19/08/2026. São QUATRO saídas do adapter, e todas passam por aqui.

NUL = "\x00"


_DUMPS: list[int] = []


class _Espiao(_Outer):
    """_Outer que registra cada model_dump(), para provar que a guarda o evita."""

    def model_dump(self, *a, **kw):
        _DUMPS.append(1)
        return super().model_dump(*a, **kw)


def test_parse_json_response_decodifica_escape_e_saneia():
    """A premissa: o escape vira NUL real; o parse não pode deixar passar."""
    bruto = r'{"prompt_simulacao": "Voce e Mariana.\u0000 Responda."}'
    assert NUL in json.loads(bruto)["prompt_simulacao"]
    assert NUL not in _parse_json_response(bruto)["prompt_simulacao"]


def test_parse_json_response_recusa_nul_cru_como_o_json_faz():
    """NUL cru dentro de JSON nunca chega ao adapter — json.loads barra antes."""
    with pytest.raises(json.JSONDecodeError):
        _parse_json_response(f'{{"a": "x{NUL}y"}}')


def test_parse_json_response_com_fence_markdown_e_escape():
    bruto = '```json\n' + r'{"a": "x\u0000y"}' + '\n```'
    assert _parse_json_response(bruto) == {"a": "xy"}


async def test_chat_saneia_nul_cru_da_resposta():
    """chat() é a única saída onde um NUL CRU pode aparecer (não passa por json.loads)."""
    fake = _FakeAsyncClient(chat_return=_Completion(_Msg(content=f"  ola{NUL}mundo  ")))
    client = OpenAILLMClient(fake, model="gpt-4o")
    assert await client.chat([{"role": "user", "content": "x"}]) == "olamundo"


async def test_structured_via_responses_saneia_output_parsed():
    """Fast path do responses.parse — output_parsed vem do SDK, com NUL dentro."""
    sujo = _Outer(name=f"Maria{NUL}na", inner=_Inner(x=1))
    fake = _FakeAsyncClient(
        resp_return=_RespObj(
            output_parsed=sujo,
            output_text=r'{"name": "Maria\u0000na", "inner": {"x": 1}}',
        )
    )
    client = OpenAILLMClient(fake, model="gpt-5")
    out = await client.structured([{"role": "user", "content": "x"}], _Outer)
    assert out.name == "Mariana"


async def test_structured_via_beta_parse_saneia_msg_parsed(monkeypatch):
    """Fast path do .beta...parse — vivo quando _strict_response_format devolve None."""
    monkeypatch.setattr(mod, "_strict_response_format", lambda _m: None)
    sujo = _Outer(name=f"Ed{NUL}son", inner=_Inner(x=2))
    fake = _FakeAsyncClient(
        beta_return=_Completion(
            _Msg(content=r'{"name": "Ed\u0000son", "inner": {"x": 2}}', parsed=sujo)
        )
    )
    client = OpenAILLMClient(fake, model="gpt-4o")
    out = await client.structured([{"role": "user", "content": "x"}], _Outer)
    assert "beta.parse" in fake.call_names()
    assert out.name == "Edson"


async def test_structured_sem_escape_nao_faz_round_trip():
    """Guarda barata (RNF-03): sem o escape no bruto, model_dump NÃO é chamado."""
    _DUMPS.clear()
    limpo = _Espiao(name="Mariana", inner=_Inner(x=1))
    fake = _FakeAsyncClient(
        resp_return=_RespObj(
            output_parsed=limpo,
            output_text=r'{"name": "Mariana", "inner": {"x": 1}}',
        )
    )
    client = OpenAILLMClient(fake, model="gpt-5")
    out = await client.structured([{"role": "user", "content": "x"}], _Espiao)
    assert out is limpo
    assert _DUMPS == []
