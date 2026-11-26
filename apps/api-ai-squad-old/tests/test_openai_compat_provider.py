"""Paridade de capacidades do api-personas no OpenAICompatProvider — sem rede.

Cobre (cliente fake que captura kwargs):
  · roteamento de reasoning model (o1/o3/o4/gpt-5): sem temperature, com
    max_completion_tokens; não-reasoning mantém temperature + max_tokens (DEV-1).
  · structured(): caminho strict response_format, caminho beta.parse, fallback manual.
  · provider Azure via build_provider('azure:<deployment>') + endpoint normalizado.
  · T7 — extração de tokens e publicação no ledger de custo, nos quatro caminhos deste
    provider (chat.completions, streaming, laço de ferramenta, Responses API).
"""

from __future__ import annotations

import logging
from contextlib import contextmanager

import pytest
from pydantic import BaseModel

from llm import provider as provider_module
from llm.provider import (
    OpenAICompatProvider,
    _extrai_tokens,
    _normalize_endpoint,
    _origem_do_provider,
    medindo,
)
from llm.usage import OP_SYNTHESIS, OP_TRIAGE, UsageIdentity


class _Payload(BaseModel):
    veredito: str
    nota: int


# ── Fakes do cliente OpenAI/Azure (mesma árvore .chat/.beta.chat) ────────────

class _Msg:
    def __init__(self, content=None, parsed=None, refusal=None, tool_calls=None):
        self.content = content
        self.parsed = parsed
        self.refusal = refusal
        self.tool_calls = tool_calls


class _Choice:
    def __init__(self, message):
        self.message = message


class _Resp:
    """Resposta de `chat.completions`.

    `usage`, `resp_id` e `resp_model` são opcionais e default `None` de propósito: os 12
    testes de roteamento abaixo constroem `_Resp(msg)` e continuam produzindo uma resposta
    SEM contagem, que é o predicado de "não gastou token" e o que os mantém intocados.
    """

    def __init__(self, message, *, usage=None, resp_id=None, resp_model=None):
        self.choices = [_Choice(message)]
        self.usage = usage
        self.id = resp_id
        self.model = resp_model


class _Completions:
    def __init__(self, parent, resp, *, raise_parse=False):
        self._parent = parent
        self._resp = resp
        self._raise_parse = raise_parse

    def create(self, **kw):
        self._parent.captured = kw
        return self._resp

    def parse(self, **kw):
        self._parent.beta_captured = kw
        if self._raise_parse:
            raise RuntimeError("beta.parse indisponível (fake)")
        return self._resp


class _CChat:
    def __init__(self, completions):
        self.completions = completions


class _Beta:
    def __init__(self, completions):
        self.chat = _CChat(completions)


class _FakeClient:
    """Fake do cliente OpenAI/Azure. NÃO tem `responses` (espelha o openai 1.58.1),
    então o caminho da Responses API é ignorado como em produção."""

    def __init__(self, content="ok", message=None, raise_parse=False,
                 usage=None, resp_id=None, resp_model=None):
        self.captured: dict = {}
        self.beta_captured: dict = {}
        msg = message if message is not None else _Msg(content=content)
        resp = _Resp(msg, usage=usage, resp_id=resp_id, resp_model=resp_model)
        self.chat = _CChat(_Completions(self, resp))
        self.beta = _Beta(_Completions(self, resp, raise_parse=raise_parse))


# ── Fakes dos outros três caminhos (streaming, tool-use, Responses API) ──────

class _Delta:
    def __init__(self, content=None):
        self.content = content
        self.reasoning_content = None
        self.reasoning = None


class _ChunkChoice:
    def __init__(self, delta):
        self.delta = delta


class _Chunk:
    """Chunk de stream. ⚠ O chunk que carrega o `usage` vem com `choices` VAZIO — é
    exatamente essa a forma que o guard de `complete()` descarta, e a razão pela qual o
    usage tem de ser lido antes dele."""

    def __init__(self, content=None, usage=None, resp_id=None, model=None):
        self.choices = [_ChunkChoice(_Delta(content))] if content is not None else []
        self.usage = usage
        self.id = resp_id
        self.model = model


class _StreamCompletions:
    def __init__(self, parent, chunks):
        self._parent = parent
        self._chunks = chunks

    def create(self, **kw):
        self._parent.captured = kw
        return iter(self._chunks)


class _FakeStreamClient:
    def __init__(self, chunks):
        self.captured: dict = {}
        self.chat = _CChat(_StreamCompletions(self, chunks))


class _Funcao:
    def __init__(self, name, arguments):
        self.name = name
        self.arguments = arguments


class _ToolCall:
    def __init__(self, name, arguments, call_id="call-1"):
        self.id = call_id
        self.function = _Funcao(name, arguments)


class _ToolsCompletions:
    def __init__(self, respostas):
        self._respostas = list(respostas)
        self.chamadas = 0

    def create(self, **_kw):
        # Uma resposta por rodada, na ordem. A última se repete se o laço insistir — o
        # teste que importa é o número de EVENTOS, não o de rodadas.
        i = min(self.chamadas, len(self._respostas) - 1)
        self.chamadas += 1
        return self._respostas[i]


class _FakeToolsClient:
    def __init__(self, respostas):
        self.chat = _CChat(_ToolsCompletions(respostas))


class _RespostaResponses:
    """Resposta de `client.responses.parse` — outra forma, outros nomes de usage."""

    def __init__(self, parsed, output_text, usage, resp_id, model):
        self.output_parsed = parsed
        self.output_text = output_text
        self.usage = usage
        self.id = resp_id
        self.model = model


class _Responses:
    def __init__(self, resposta):
        self._resposta = resposta
        self.captured: dict = {}

    def parse(self, **kw):
        self.captured = kw
        return self._resposta


class _FakeResponsesClient:
    """Cliente COM `responses` — é o atributo que roteia `_structured_once` para a
    Responses API (gpt-5+). O `_FakeClient` acima não o tem, de propósito."""

    def __init__(self, parsed=None, output_text="", usage=None, resp_id=None, model=None):
        self.responses = _Responses(
            _RespostaResponses(parsed, output_text, usage, resp_id, model)
        )


# ── Reasoning routing (R1) ───────────────────────────────────────────────────

@pytest.mark.parametrize("model", ["gpt-5", "gpt-5-mini", "o1", "o3-mini", "o4"])
def test_reasoning_model_omits_temperature_uses_max_completion_tokens(model):
    client = _FakeClient(content="resposta")
    p = OpenAICompatProvider(client, model=model, temperature=0.7, max_tokens=1000)
    p.complete("SYS", "USR")
    c = client.captured
    assert "temperature" not in c              # reasoning models rejeitam (400)
    assert c.get("max_completion_tokens") == 1000
    assert "max_tokens" not in c
    assert p.is_reasoning() is True


@pytest.mark.parametrize("model", ["gpt-4o-mini", "qwen3:8b", "openai/gpt-oss-120b"])
def test_non_reasoning_keeps_temperature_and_max_tokens(model):
    client = _FakeClient()
    p = OpenAICompatProvider(client, model=model, temperature=0.8, max_tokens=2048)
    p.complete("s", "u")
    c = client.captured
    assert c["temperature"] == 0.8            # comportamento de hoje, sem regressão
    assert c["max_tokens"] == 2048
    assert "max_completion_tokens" not in c
    assert p.is_reasoning() is False


# ── structured() (R2) ────────────────────────────────────────────────────────

def test_structured_strict_response_format_returns_parsed():
    payload = _Payload(veredito="pass", nota=9)
    client = _FakeClient(message=_Msg(parsed=payload))
    p = OpenAICompatProvider(client, model="gpt-4o-mini", temperature=0.0, max_tokens=500)
    out = p.structured("SYS", "USR", _Payload)
    assert out == payload
    assert "response_format" in client.captured       # caminho strict
    assert client.captured["temperature"] == 0.0      # não-reasoning envia temperature


def test_structured_parses_content_json_when_no_parsed():
    client = _FakeClient(message=_Msg(content='{"veredito": "fail", "nota": 3}'))
    p = OpenAICompatProvider(client, model="gpt-4o-mini", temperature=0.0, max_tokens=500)
    out = p.structured("s", "u", _Payload)
    assert out.veredito == "fail" and out.nota == 3


def test_structured_reasoning_omits_temperature():
    payload = _Payload(veredito="pass", nota=1)
    client = _FakeClient(message=_Msg(parsed=payload))
    p = OpenAICompatProvider(client, model="gpt-5", temperature=0.9, max_tokens=100)
    p.structured("s", "u", _Payload)
    assert "temperature" not in client.captured        # reasoning: sem temperature


def test_structured_beta_parse_path(monkeypatch):
    """Sem o helper interno do SDK (_strict_response_format=None) cai em beta.parse."""
    import llm.provider as prov

    monkeypatch.setattr(prov, "_strict_response_format", lambda m: None)
    payload = _Payload(veredito="pass", nota=8)
    client = _FakeClient(message=_Msg(parsed=payload))
    p = OpenAICompatProvider(client, model="gpt-4o-mini", temperature=0.0, max_tokens=500)
    out = p.structured("s", "u", _Payload)
    assert out == payload
    assert client.beta_captured                        # beta.parse foi usado
    assert "response_format" in client.beta_captured


def test_structured_manual_fallback(monkeypatch):
    """beta.parse levanta em todas as tentativas → fallback complete() + JSON manual."""
    import llm.provider as prov

    monkeypatch.setattr(prov, "_strict_response_format", lambda m: None)
    client = _FakeClient(content='{"veredito": "pass", "nota": 5}', raise_parse=True)
    p = OpenAICompatProvider(client, model="gpt-4o-mini", temperature=0.0, max_tokens=500)
    out = p.structured("s", "u", _Payload, retries=1)  # retries=1 evita sleeps
    assert out.veredito == "pass" and out.nota == 5


# ── Provider Azure (R3) ──────────────────────────────────────────────────────

def test_normalize_endpoint():
    assert _normalize_endpoint(
        "https://foo.openai.azure.com/openai/deployments/x"
    ) == "https://foo.openai.azure.com/"
    assert _normalize_endpoint("https://foo.openai.azure.com") == "https://foo.openai.azure.com/"


def test_build_provider_azure_resolves(monkeypatch):
    import config
    from llm.provider import build_provider

    monkeypatch.setattr(config, "AZURE_OPENAI_API_KEY", "az-key")
    monkeypatch.setattr(config, "AZURE_OPENAI_ENDPOINT", "https://foo.openai.azure.com/")
    monkeypatch.setattr(config, "AZURE_OPENAI_API_VERSION", "2024-10-21")
    p = build_provider("azure:my-deploy")
    assert isinstance(p, OpenAICompatProvider)
    assert p.model == "my-deploy"          # deployment vira o "model"


def test_build_provider_azure_without_key_raises(monkeypatch):
    import config
    from llm.provider import build_provider

    monkeypatch.setattr(config, "AZURE_OPENAI_API_KEY", "")
    with pytest.raises(RuntimeError, match="AZURE_OPENAI_API_KEY"):
        build_provider("azure:dep")


def test_make_provider_azure_without_deployment_raises(monkeypatch):
    import config
    from llm.provider import _make_provider

    monkeypatch.setattr(config, "AZURE_OPENAI_API_KEY", "az-key")
    monkeypatch.setattr(config, "AZURE_OPENAI_ENDPOINT", "https://foo.openai.azure.com/")
    monkeypatch.setattr(config, "AZURE_OPENAI_MODEL", "")
    with pytest.raises(RuntimeError, match="CREW_AZURE_OPENAI_MODEL"):
        _make_provider("azure")


# ── Provider LiteLLM (gateway OpenAI-compatível) ─────────────────────────────

def _config_litellm(monkeypatch, **over):
    import config

    valores = {
        "LITELLM_BASE_URL": "https://litellm.exemplo/v1",
        "LITELLM_API_KEY": "sk-litellm",
        "LITELLM_MODEL": "gpt-5.4",
    }
    valores.update(over)
    for chave, valor in valores.items():
        monkeypatch.setattr(config, chave, valor)


def test_make_provider_litellm_aponta_para_o_gateway(monkeypatch):
    from llm.provider import _make_provider

    _config_litellm(monkeypatch)
    p = _make_provider("litellm")
    assert isinstance(p, OpenAICompatProvider)
    assert p.model == "gpt-5.4"
    assert p.provider_name == "litellm"   # é o que vai para o ledger de consumo
    assert str(p._client.base_url).rstrip("/") == "https://litellm.exemplo/v1"
    assert p._client.api_key == "sk-litellm"
    assert p._stream_usage is True


def test_build_provider_litellm_com_alias_explicito(monkeypatch):
    from llm.provider import build_provider

    _config_litellm(monkeypatch)
    p = build_provider("litellm:claude-sonnet")
    assert isinstance(p, OpenAICompatProvider)
    assert p.model == "claude-sonnet"
    assert p.provider_name == "litellm"
    assert p._stream_usage is True


@pytest.mark.parametrize("chave", ["LITELLM_BASE_URL", "LITELLM_API_KEY"])
def test_build_provider_litellm_sem_credencial_levanta(monkeypatch, chave):
    from llm.provider import build_provider

    _config_litellm(monkeypatch, **{chave: ""})
    with pytest.raises(RuntimeError, match=chave):
        build_provider("litellm:alias")


def test_make_provider_litellm_sem_modelo_levanta(monkeypatch):
    from llm.provider import _make_provider

    _config_litellm(monkeypatch, LITELLM_MODEL="")
    with pytest.raises(RuntimeError, match="CREW_LITELLM_MODEL"):
        _make_provider("litellm")


# ═══════════════════════════════════════════════════════════════════════════════
# T7 — Extração de tokens e publicação no ledger (RN-016, RN-018, RN-020, RN-021)
# ═══════════════════════════════════════════════════════════════════════════════
#
# ⚠ POR QUE ESTE BLOCO EXISTE. A extração é o único ponto da feature que erra em
# SILÊNCIO: um nome trocado não levanta, não loga e não muda o texto gerado — só faz o
# ledger receber `None` onde havia número, e o evento ser descartado por "o provedor não
# contou". A OpenAI usa DOIS conjuntos de nomes para a mesma grandeza (`prompt_tokens` em
# chat.completions, `input_tokens` na Responses API), e cada caminho deste provider passa
# por um deles. Nenhum teste de geração nota a diferença.
#
# Os casos ponta a ponta usam o provider REAL com um sink em memória: é a única forma de
# provar que o par (provider, model, response_id) chega ao evento, porque essa ligação
# mora nos call sites e não no helper.


class _Detalhes:
    """Bloco `*_tokens_details`. Só os campos passados existem — um provedor que não
    reporta detalhes não tem o atributo, e é isso que o helper precisa enfrentar."""

    def __init__(self, **campos):
        self.__dict__.update(campos)


class _UsageChat:
    """Forma de `chat.completions`: prompt/completion + blocos `*_tokens_details`."""

    def __init__(self, prompt=11, completion=7, *, cached=None, reasoning=None):
        self.prompt_tokens = prompt
        self.completion_tokens = completion
        if cached is not None:
            self.prompt_tokens_details = _Detalhes(cached_tokens=cached)
        if reasoning is not None:
            self.completion_tokens_details = _Detalhes(reasoning_tokens=reasoning)


class _UsageResponses:
    """Forma da Responses API: input/output + blocos `input_/output_tokens_details`."""

    def __init__(self, entrada=13, saida=5, *, cached=None, reasoning=None):
        self.input_tokens = entrada
        self.output_tokens = saida
        if cached is not None:
            self.input_tokens_details = _Detalhes(cached_tokens=cached)
        if reasoning is not None:
            self.output_tokens_details = _Detalhes(reasoning_tokens=reasoning)


class _SinkFalso:
    """Coletor em memória — sem rede, sem thread. Igual ao de `test_llm_usage_scope`."""

    def __init__(self):
        self.eventos: list = []

    def enqueue(self, evento) -> None:
        self.eventos.append(evento)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    """Coleta LIGADA, com escopo de tenant aberto e strict desligado.

    Substitui `get_usage_sink` no namespace do `provider` (é de lá que `_publica_usage` o
    resolve), e não o singleton de `llm.usage` — nenhum teste daqui depende do estado de
    processo do sink real.

    ⚠ A ausência desta fixture é o que mantém os 12 testes acima intocados: sem sink, a
    guarda 2 de `_publica_usage` sai antes de qualquer montagem. Ligar a coleta é sempre
    opt-in explícito, nunca default de arquivo.
    """
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


@contextmanager
def _com_escopo(operation=OP_TRIAGE):
    """Abre o escopo remoto que `_publica_usage` exige. Sem ele nada é publicado — o que
    é justamente o comportamento verificado em `test_llm_usage_scope`."""
    with medindo(
        usage_id=UsageIdentity(
            tenant_id="3f1b6c2a-0000-4000-8000-000000000001",
            correlation_id="corr-t7",
            operation=operation,
        )
    ):
        yield


def _provider(client, model="gpt-4o-mini", *, nome="azure", stream_usage=False):
    prov = OpenAICompatProvider(client, model, 0.3, 256, stream_usage=stream_usage)
    # As factories carimbam o nome (`_named`); construído direto ele fica vazio, e um
    # provider vazio é descartado por `usage_origem_ausente`.
    prov.provider_name = nome
    return prov


# ── _extrai_tokens: os dois conjuntos de nomes ───────────────────────────────

def test_extrai_nomes_de_chat_completions():
    tokens = _extrai_tokens(_UsageChat(prompt=11, completion=7))
    assert (tokens["input_tokens"], tokens["output_tokens"]) == (11, 7)


def test_extrai_nomes_da_responses_api():
    """A MESMA grandeza com outro nome. Sem esta tolerância, todo evento da rota gpt-5
    sairia com as duas contagens obrigatórias nulas e seria descartado."""
    tokens = _extrai_tokens(_UsageResponses(entrada=13, saida=5))
    assert (tokens["input_tokens"], tokens["output_tokens"]) == (13, 5)


def test_extrai_detalhes_de_chat_completions():
    tokens = _extrai_tokens(_UsageChat(cached=8, reasoning=64))
    assert tokens["cached_tokens"] == 8
    assert tokens["reasoning_tokens"] == 64


def test_extrai_detalhes_da_responses_api():
    """`input_tokens_details` / `output_tokens_details` — os blocos trocam de nome junto
    com as contagens, e é o mesmo helper que os cobre (design §5)."""
    tokens = _extrai_tokens(_UsageResponses(cached=3, reasoning=128))
    assert tokens["cached_tokens"] == 3
    assert tokens["reasoning_tokens"] == 128


def test_usage_sem_blocos_de_detalhe_da_none_nos_opcionais():
    """Provedor que não reporta detalhes (Ollama, compat locais): os opcionais saem
    `None`, nunca `0`. RN-018 — zero afirmaria "não houve cache", que é outra coisa."""
    tokens = _extrai_tokens(_UsageChat(prompt=4, completion=2))
    assert tokens["cached_tokens"] is None
    assert tokens["cache_write_tokens"] is None
    assert tokens["reasoning_tokens"] is None


def test_cache_de_zero_permanece_zero():
    """⚠ A armadilha do `or`: `0 or None` devolve `None`. Um provedor que reporta
    `cached_tokens=0` está MEDINDO ("nada veio do cache"), e transformar isso em ausência
    apagaria a informação de que o cache foi consultado e não ajudou."""
    tokens = _extrai_tokens(_UsageChat(cached=0, reasoning=0))
    assert tokens["cached_tokens"] == 0
    assert tokens["reasoning_tokens"] == 0


def test_valor_nao_inteiro_e_tratado_como_ausente():
    """Um dublê de cliente devolve objeto para qualquer atributo. Sem o `isinstance`, esse
    objeto viajaria até a soma de `total_tokens` e até o JSON do payload — falhando a três
    camadas de distância de quem o produziu."""

    class _UsageMentiroso:
        prompt_tokens = "muitos"
        completion_tokens = 7

    tokens = _extrai_tokens(_UsageMentiroso())
    assert tokens["input_tokens"] is None
    assert tokens["output_tokens"] == 7


def test_usage_sem_nenhuma_contagem_da_none_nos_obrigatorios():
    tokens = _extrai_tokens(object())
    assert tokens["input_tokens"] is None
    assert tokens["output_tokens"] is None


def test_nome_do_proprio_campo_do_evento_e_aceito_direto():
    """A porta que T8 usa: uma forma comum (`_Usage`) entrega o valor já traduzido, sem
    que este helper precise de um ramo por provider."""

    class _UsageTraduzido:
        prompt_tokens = 2
        completion_tokens = 1
        cached_tokens = 9
        cache_write_tokens = 4

    tokens = _extrai_tokens(_UsageTraduzido())
    assert tokens["cached_tokens"] == 9
    assert tokens["cache_write_tokens"] == 4


def test_nomes_de_cache_do_anthropic_sao_aceitos():
    """Terceira coluna do design §5. Cobrir os nomes aqui é o que deixa T8 ser só a
    passagem dos campos pelo `_Usage`, sem uma segunda extração."""

    class _UsageAnthropic:
        input_tokens = 100
        output_tokens = 20
        cache_read_input_tokens = 80
        cache_creation_input_tokens = 15

    tokens = _extrai_tokens(_UsageAnthropic())
    assert tokens["cached_tokens"] == 80
    assert tokens["cache_write_tokens"] == 15


# ── _origem_do_provider: model e response_id ─────────────────────────────────

def test_model_da_resposta_vence_o_configurado():
    """⚠ O que precifica é o modelo que RESPONDEU. Um deployment Azure é um alias e um
    `-latest` é resolvido no servidor: registrar o pedido atribuiria custo a um modelo que
    não rodou."""
    origem = _origem_do_provider(_Resp(_Msg(), resp_model="gpt-4o-2024-11-20"), "meu-deploy")
    assert origem["model"] == "gpt-4o-2024-11-20"


def test_model_ausente_cai_no_configurado():
    """Ollama e boa parte dos compat locais não devolvem `model`. O DTO exige o campo
    não-vazio, então cair para o configurado é o que evita o descarte."""
    origem = _origem_do_provider(_Resp(_Msg()), "qwen2.5:7b")
    assert origem["model"] == "qwen2.5:7b"


def test_response_id_ausente_vira_none():
    assert _origem_do_provider(_Resp(_Msg()), "m")["response_id"] is None


def test_response_id_nao_string_vira_none():
    """Mesmo motivo do `isinstance` das contagens: um Mock no `event_key` viraria uma
    chave de deduplicação diferente a cada execução."""
    origem = _origem_do_provider(_Resp(_Msg(), resp_id=object()), "m")
    assert origem["response_id"] is None


# ── Ponta a ponta: complete(), caminho não-streaming ─────────────────────────

def test_complete_publica_evento_com_a_origem_da_resposta(sink):
    client = _FakeClient(
        usage=_UsageChat(prompt=11, completion=7, cached=8, reasoning=64),
        resp_id="chatcmpl-abc",
        resp_model="gpt-4o-2024-11-20",
    )
    prov = _provider(client, "meu-deploy", nome="azure")

    with _com_escopo():
        prov.complete("sys", "user")

    (evento,) = sink.eventos
    assert evento.provider == "azure"
    assert evento.model == "gpt-4o-2024-11-20"
    assert evento.provider_response_id == "chatcmpl-abc"
    assert (evento.input_tokens, evento.output_tokens) == (11, 7)
    assert (evento.cached_tokens, evento.reasoning_tokens) == (8, 64)


def test_event_key_usa_provider_e_response_id(sink):
    """RN-016 — é a chave por onde o api-app deduplica. Um retry de rede do sink que
    reenvie o mesmo evento não pode cobrar duas vezes."""
    client = _FakeClient(usage=_UsageChat(), resp_id="chatcmpl-abc")
    with _com_escopo():
        _provider(client, nome="openai").complete("sys", "user")

    assert sink.eventos[0].event_key == "openai:chatcmpl-abc"


def test_sem_response_id_a_chave_cai_no_uuid(sink):
    """Ollama não devolve id. Sem a chave sintética o evento sairia com `event_key`
    vazio e o api-app deduplicaria chamadas DISTINTAS como se fossem a mesma."""
    client = _FakeClient(usage=_UsageChat())
    with _com_escopo():
        _provider(client, nome="ollama").complete("sys", "user")

    evento = sink.eventos[0]
    assert evento.provider_response_id is None
    assert evento.event_key.startswith("ollama:call:")


def test_operacao_e_tenant_vem_do_escopo_nao_do_provider(sink):
    """A divisão de responsabilidade da feature: o provider sabe o que gastou, o escopo
    sabe de quem é a conta. Nenhum dos dois deriva o outro."""
    client = _FakeClient(usage=_UsageChat())
    with _com_escopo(operation=OP_SYNTHESIS):
        _provider(client).complete("sys", "user")

    evento = sink.eventos[0]
    assert evento.operation == OP_SYNTHESIS
    assert evento.correlation_id == "corr-t7"
    assert evento.tenant_id == "3f1b6c2a-0000-4000-8000-000000000001"


def test_usage_sem_contagem_obrigatoria_nao_publica(sink, caplog):
    """RN-018: descarte COM LOG, não publicação com zero. Um `0` seria uma medição, e a
    soma da sessão passaria a mentir para baixo em silêncio."""

    class _UsageVazio:
        total_tokens = 42  # o provedor contou o total, mas não a divisão

    client = _FakeClient(usage=_UsageVazio())
    with caplog.at_level(logging.ERROR, logger="llm.provider"), _com_escopo():
        _provider(client).complete("sys", "user")

    assert sink.eventos == []
    assert "usage_contagem_ausente" in caplog.text


def test_resposta_sem_usage_nao_publica(sink):
    """Provedor que não reporta contagem nenhuma: `usage is None` é a guarda 1, e é ela
    que faz os 12 testes de roteamento acima passarem sem alteração."""
    with _com_escopo():
        _provider(_FakeClient()).complete("sys", "user")

    assert sink.eventos == []


def test_publicar_nao_altera_o_texto_gerado(sink):
    """A troca desta feature, em uma linha: medir custo nunca custa a geração."""
    client = _FakeClient(content="resposta íntegra", usage=_UsageChat())
    with _com_escopo():
        texto = _provider(client).complete("sys", "user")

    assert texto == "resposta íntegra"
    assert len(sink.eventos) == 1


# ── Ponta a ponta: complete(), caminho streaming ─────────────────────────────

def test_streaming_publica_com_o_id_do_stream(sink):
    """O `usage` vem no chunk FINAL (`stream_options.include_usage`), que chega com
    `choices` vazio; o `id` vem em todo chunk. Ler os dois no mesmo lugar perderia um
    dos dois."""
    client = _FakeStreamClient(
        chunks=[
            _Chunk(content="oi", resp_id="chatcmpl-stream", model="gpt-4o"),
            _Chunk(usage=_UsageChat(prompt=3, completion=2), resp_id="chatcmpl-stream"),
        ]
    )
    prov = _provider(client, "gpt-4o-mini", nome="openai", stream_usage=True)

    with _com_escopo():
        prov.complete("sys", "user", on_delta=lambda _k, _t: None)

    (evento,) = sink.eventos
    assert evento.event_key == "openai:chatcmpl-stream"
    assert evento.model == "gpt-4o"
    assert (evento.input_tokens, evento.output_tokens) == (3, 2)


def test_streaming_sem_stream_options_nao_publica(sink):
    """`stream_usage=False` é o default de todo provider compat local: o servidor não
    manda usage, e um evento não pode ser inventado a partir do texto."""
    client = _FakeStreamClient(chunks=[_Chunk(content="oi", resp_id="x")])
    with _com_escopo():
        _provider(client, stream_usage=False).complete(
            "sys", "user", on_delta=lambda _k, _t: None
        )

    assert sink.eventos == []


def test_streaming_pega_a_origem_do_primeiro_chunk(sink):
    """O chunk de usage pode vir SEM `id` (servidores compat variam). Esperar por ele
    para ler a origem faria o evento cair na chave de uuid e perder a deduplicação."""
    client = _FakeStreamClient(
        chunks=[
            _Chunk(content="oi", resp_id="chatcmpl-primeiro", model="gpt-4o"),
            _Chunk(usage=_UsageChat(prompt=1, completion=1)),  # sem id, sem model
        ]
    )
    with _com_escopo():
        _provider(client, "gpt-4o-mini", stream_usage=True).complete(
            "sys", "user", on_delta=lambda _k, _t: None
        )

    assert sink.eventos[0].provider_response_id == "chatcmpl-primeiro"
    assert sink.eventos[0].model == "gpt-4o"


# ── Ponta a ponta: complete_tools(), uma emissão por rodada ──────────────────

def test_complete_tools_publica_uma_vez_por_rodada(sink):
    """RN-005/design §7.3: um evento por RESPOSTA do provedor, não por bloco. Um laço de
    ferramenta com 2 rodadas gastou tokens duas vezes, com dois ids — somá-los num evento
    esconderia o custo real do tool-use, que é a fase mais cara do motor."""
    client = _FakeToolsClient(
        respostas=[
            _Resp(
                _Msg(content="", tool_calls=[_ToolCall("busca", '{"q":"x"}')]),
                usage=_UsageChat(prompt=10, completion=4),
                resp_id="chatcmpl-r1",
            ),
            _Resp(
                _Msg(content="final"),
                usage=_UsageChat(prompt=30, completion=9),
                resp_id="chatcmpl-r2",
            ),
        ]
    )
    prov = _provider(client, nome="openai")

    with _com_escopo():
        texto = prov.complete_tools(
            "sys", "user", tools=[{"type": "function"}], dispatch=lambda _n, _a: "resultado"
        )

    assert texto == "final"
    assert [e.event_key for e in sink.eventos] == ["openai:chatcmpl-r1", "openai:chatcmpl-r2"]
    assert [e.input_tokens for e in sink.eventos] == [10, 30]


# ── Ponta a ponta: structured() ──────────────────────────────────────────────

def test_structured_response_format_strict_publica(sink):
    """⚠ Esta rota não emitia NADA antes de T7 — nem local, nem remoto. É a via das duas
    rotas de triagem (spec R1/R2) e do provider compat não-gpt-5, isto é, a configuração
    de produção mais comum. Sem esta emissão, T13/T14 propagariam um tenant para um custo
    que ninguém conta."""
    client = _FakeClient(
        message=_Msg(parsed=_Payload(veredito="ok", nota=9)),
        usage=_UsageChat(prompt=50, completion=12),
        resp_id="chatcmpl-struct",
    )
    with _com_escopo():
        _provider(client, nome="azure").structured("sys", "user", _Payload)

    (evento,) = sink.eventos
    assert evento.event_key == "azure:chatcmpl-struct"
    assert (evento.input_tokens, evento.output_tokens) == (50, 12)


def test_structured_beta_parse_publica(sink, monkeypatch):
    """A rota de fallback do SDK antigo. Mesma emissão — o custo é igual."""
    monkeypatch.setattr(provider_module, "_strict_response_format", lambda _m: None)
    client = _FakeClient(
        message=_Msg(parsed=_Payload(veredito="ok", nota=1)),
        usage=_UsageChat(prompt=6, completion=2),
        resp_id="chatcmpl-beta",
    )
    with _com_escopo():
        _provider(client).structured("sys", "user", _Payload)

    assert [e.event_key for e in sink.eventos] == ["azure:chatcmpl-beta"]


def test_responses_api_publica_com_os_nomes_da_responses_api(sink):
    """RN-020 — a rota gpt-5+. Os nomes do `usage` são os OUTROS, e o bloco de detalhes
    também; é o mesmo helper que os cobre, sem ramo próprio."""
    client = _FakeResponsesClient(
        parsed=_Payload(veredito="ok", nota=5),
        usage=_UsageResponses(entrada=200, saida=40, cached=180, reasoning=256),
        resp_id="resp-abc",
        model="gpt-5-2025-08-07",
    )
    with _com_escopo():
        _provider(client, "gpt-5", nome="openai").structured("sys", "user", _Payload)

    (evento,) = sink.eventos
    assert evento.event_key == "openai:resp-abc"
    assert evento.model == "gpt-5-2025-08-07"
    assert (evento.input_tokens, evento.output_tokens) == (200, 40)
    assert (evento.cached_tokens, evento.reasoning_tokens) == (180, 256)


def test_responses_api_publica_mesmo_quando_o_parse_nao_vem_pronto(sink):
    """⚠ O custo já foi pago quer o `output_parsed` tenha vindo ou não. Um `return`
    antecipado antes da emissão seria dinheiro saindo do ledger justamente na chamada
    que deu mais trabalho."""
    client = _FakeResponsesClient(
        parsed=None,
        output_text='{"veredito": "ok", "nota": 3}',
        usage=_UsageResponses(entrada=7, saida=3),
        resp_id="resp-cru",
    )
    with _com_escopo():
        resultado = _provider(client, "gpt-5").structured("sys", "user", _Payload)

    assert resultado.nota == 3
    assert len(sink.eventos) == 1


def test_structured_alimenta_o_timing_local_agora():
    """A consequência DESEJADA de instrumentar `_structured_once`: as chamadas de
    structured passam a contar no bloco `medindo()` também. Antes de T7 elas eram
    invisíveis nos dois coletores, e uma fase de quality gate aparecia no timing com zero
    token gasto.

    SEM a fixture `sink`, de propósito: o coletor 1 é local e não pode passar a depender
    de a coleta remota estar ligada. É a ordem normativa de `_emit_usage` (RN-003) vista
    do outro lado."""
    client = _FakeClient(
        message=_Msg(parsed=_Payload(veredito="ok", nota=2)),
        usage=_UsageChat(prompt=40, completion=8),
        resp_id="chatcmpl-x",
    )
    prov = _provider(client)

    with medindo(session="s1", bloco="quality_gate"):
        prov.structured("sys", "user", _Payload)
        alvo = provider_module._medicao.alvo

    assert alvo["rodadas"] == 1
    assert (alvo["prompt_tokens"], alvo["completion_tokens"]) == (40, 8)


# ── RN-021: o stub segue de fora ─────────────────────────────────────────────

def test_stub_provider_nao_publica(sink):
    """RN-021 — `_emit_usage(on_usage, None)` e `usage=None` já é o predicado de "não
    gastou token". Se o stub publicasse, toda sessão de demonstração entraria no ledger
    de custo do tenant, com número inventado."""
    from llm.provider import StubProvider

    with _com_escopo():
        StubProvider().complete("sys", "user")

    assert sink.eventos == []


# ── Degradação de um call site novo ──────────────────────────────────────────

def test_provider_sem_nome_e_descartado_com_log(sink, caplog):
    """Um provider construído direto (sem passar pelas factories) tem `provider_name`
    vazio, e o DTO exige `z.string().min(1)`. Descartar aqui evita gastar um POST para
    tomar 400 — e 5 desses abririam o breaker do sink, calando a coleta LEGÍTIMA."""
    prov = OpenAICompatProvider(_FakeClient(usage=_UsageChat()), "m", 0.3, 256)

    with caplog.at_level(logging.ERROR, logger="llm.provider"), _com_escopo():
        prov.complete("sys", "user")

    assert sink.eventos == []
    assert "usage_origem_ausente" in caplog.text
