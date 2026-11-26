"""Provider Claude via SDK oficial `anthropic` — parsing/sanitização e contrato de
chamada, sem rede nem API key (cliente fake).

Cobre também T8: a tradução do usage do SDK para a forma comum (`_Usage`), incluindo os
tokens de prompt caching, e a publicação no ledger de custo pelos dois caminhos.
"""

from contextlib import contextmanager

import pytest

from llm import provider as provider_module
from llm.provider import AnthropicProvider, _anthropic_usage, _Usage, medindo
from llm.usage import OP_SPAWN, UsageIdentity


class _Block:
    def __init__(self, text: str):
        self.type = "text"
        self.text = text


class _Msg:
    """Resposta do SDK anthropic.

    `usage`, `resp_id` e `resp_model` são opcionais e default `None` de propósito: os
    testes de parsing abaixo constroem `_Msg(blocks)` e seguem produzindo uma resposta SEM
    contagem — que é o predicado de "não gastou token" e o que os mantém intocados.
    """

    def __init__(self, blocks, *, usage=None, resp_id=None, model=None):
        self.content = blocks
        self.usage = usage
        self.id = resp_id
        self.model = model


class _CapClient:
    """Fake do cliente anthropic: `client.messages.create(**kw)` captura os kwargs e
    devolve uma mensagem fixa (mesma forma do SDK: .content = lista de blocos)."""

    def __init__(self, blocks, *, usage=None, resp_id=None, resp_model=None):
        self._blocks = blocks
        self._usage = usage
        self._resp_id = resp_id
        self._resp_model = resp_model
        self.captured: dict = {}
        self.messages = self  # client.messages.create -> self.create

    def create(self, **kw):
        self.captured = kw
        return _Msg(
            self._blocks, usage=self._usage, resp_id=self._resp_id, model=self._resp_model
        )


class _Stream:
    """Fake do stream anthropic: context manager com `text_stream` e
    `get_final_message()` — a mensagem final é a única que carrega usage, id e model."""

    def __init__(self, deltas, final):
        self.text_stream = deltas
        self._final = final

    def __enter__(self):
        return self

    def __exit__(self, *_exc):
        return False

    def get_final_message(self):
        return self._final


class _StreamClient:
    def __init__(self, deltas, final):
        self._stream = _Stream(deltas, final)
        self.captured: dict = {}
        self.messages = self

    def stream(self, **kw):
        self.captured = kw
        return self._stream


def test_anthropic_extracts_text_and_sanitizes_dash():
    client = _CapClient([_Block("Plano de inovação — com travessão — aqui")])
    p = AnthropicProvider(client=client, model="claude-opus-4-8", max_tokens=200)
    out = p.complete("Você é o Facilitador.", "Sintetize o desafio.")
    assert "Plano de inovação" in out
    assert "—" not in out  # travessão limpo (tom de voz Aira)


def test_anthropic_contract_system_toplevel_no_temperature_no_thinking():
    """system vai top-level; uma mensagem user; temperature NÃO é enviada (opus-4-8
    a rejeita com 400) e thinking é omitido por default (custo/latência)."""
    client = _CapClient([_Block("ok")])
    p = AnthropicProvider(client=client, model="claude-opus-4-8", max_tokens=123)
    p.complete("SYS", "USR", temperature=0.2, max_tokens=123)
    c = client.captured
    assert c["model"] == "claude-opus-4-8"
    assert c["system"] == "SYS"
    assert c["max_tokens"] == 123
    assert c["messages"] == [{"role": "user", "content": "USR"}]
    assert "temperature" not in c
    assert "thinking" not in c


def test_anthropic_handles_multiple_text_blocks():
    client = _CapClient([_Block("parte 1. "), _Block("parte 2.")])
    p = AnthropicProvider(client=client, model="claude-sonnet-4-6", max_tokens=50)
    assert p.complete("s", "u") == "parte 1. parte 2."


def test_build_provider_resolves_anthropic_spec(monkeypatch):
    """spec 'anthropic:claude-sonnet-4-6' resolve um AnthropicProvider com o modelo
    pedido (construção do cliente SDK não faz rede; basta uma key qualquer)."""
    import config
    from llm.provider import build_provider

    monkeypatch.setattr(config, "ANTHROPIC_API_KEY", "sk-ant-test")
    p = build_provider("anthropic:claude-sonnet-4-6")
    assert isinstance(p, AnthropicProvider)
    assert p.model == "claude-sonnet-4-6"


def test_build_provider_anthropic_without_key_raises(monkeypatch):
    import config
    from llm.provider import build_provider

    monkeypatch.setattr(config, "ANTHROPIC_API_KEY", "")
    try:
        build_provider("anthropic:claude-opus-4-8")
        assert False, "esperava RuntimeError sem a key"
    except RuntimeError as exc:
        assert "ANTHROPIC_API_KEY" in str(exc)


# ═══════════════════════════════════════════════════════════════════════════════
# T8 — Tokens de cache do Anthropic no `_Usage` (RN-019)
# ═══════════════════════════════════════════════════════════════════════════════
#
# ⚠ POR QUE ESTE BLOCO EXISTE. O prompt caching do Claude é o mecanismo que mais muda a
# fatura de uma sessão com dossiê grande: a mesma pergunta com cache quente custa uma
# fração da mesma pergunta a frio. O `_Usage` de dois campos não tinha onde carregar essa
# informação, então a economia era invisível no ledger — e um provedor que não reporta
# cache produz exatamente o mesmo evento de um que reporta cache zerado. Nada disso
# aparece como teste vermelho em qualquer outro arquivo.
#
# O segundo grupo é sobre NÃO contaminar o coletor local. A Anthropic cobra leitura e
# escrita de cache a preços DIFERENTES do input comum, então somá-los em `prompt_tokens`
# precificaria errado nas duas direções — e mudaria o significado do evento `kind="usage"`
# que o timing da v2 já grava.


class _UsageAnthropic:
    """`msg.usage` do SDK anthropic. Os campos de cache só existem quando passados: um
    modelo sem cache configurado simplesmente não os reporta."""

    def __init__(self, entrada=100, saida=20, *, cache_read=None, cache_write=None):
        self.input_tokens = entrada
        self.output_tokens = saida
        if cache_read is not None:
            self.cache_read_input_tokens = cache_read
        if cache_write is not None:
            self.cache_creation_input_tokens = cache_write


class _SinkFalso:
    def __init__(self):
        self.eventos: list = []

    def enqueue(self, evento) -> None:
        self.eventos.append(evento)


@pytest.fixture
def sink(monkeypatch) -> _SinkFalso:
    """Coleta LIGADA com um sink em memória.

    ⚠ A ausência desta fixture é o que mantém os 5 testes acima intocados: sem sink, a
    guarda 2 de `_publica_usage` sai antes de qualquer montagem de evento.
    """
    falso = _SinkFalso()
    monkeypatch.setattr(provider_module, "get_usage_sink", lambda: falso)
    monkeypatch.setattr(provider_module.config, "LLM_USAGE_STRICT", False)
    return falso


@contextmanager
def _com_escopo():
    """Abre o escopo remoto que `_publica_usage` exige."""
    with medindo(
        usage_id=UsageIdentity(
            tenant_id="3f1b6c2a-0000-4000-8000-000000000001",
            correlation_id="corr-t8",
            operation=OP_SPAWN,
        )
    ):
        yield


def _provider(client, model="claude-opus-4-8"):
    p = AnthropicProvider(client=client, model=model, max_tokens=200)
    # As factories carimbam o nome (`_named`); construído direto ele fica vazio, e um
    # provider vazio é descartado por `usage_origem_ausente`.
    p.provider_name = "anthropic"
    return p


# ── A tradução: _anthropic_usage ─────────────────────────────────────────────

def test_traducao_carrega_os_dois_campos_de_cache():
    """RN-019 — o mapeamento da terceira coluna do design §5."""
    usage = _anthropic_usage(_Msg([], usage=_UsageAnthropic(cache_read=80, cache_write=15)))
    assert usage.cached_tokens == 80
    assert usage.cache_write_tokens == 15


def test_traducao_sem_campos_de_cache_da_none():
    """Um modelo sem cache configurado não reporta os campos. `None` é "não reportou";
    `0` afirmaria que o cache existe e não foi aproveitado (RN-018)."""
    usage = _anthropic_usage(_Msg([], usage=_UsageAnthropic()))
    assert usage.cached_tokens is None
    assert usage.cache_write_tokens is None


def test_traducao_preserva_input_e_output():
    usage = _anthropic_usage(_Msg([], usage=_UsageAnthropic(entrada=100, saida=20)))
    assert (usage.prompt_tokens, usage.completion_tokens) == (100, 20)


def test_traducao_de_mensagem_sem_usage_e_none():
    assert _anthropic_usage(_Msg([])) is None


def test_usage_comum_tem_os_campos_de_cache_com_default_none():
    """Os defaults é que mantêm a classe usável pelo caminho openai, que não os conhece."""
    usage = _Usage(1, 2)
    assert usage.cached_tokens is None
    assert usage.cache_write_tokens is None


# ── Ponta a ponta: o evento do ledger ────────────────────────────────────────

def test_complete_publica_evento_com_cache(sink):
    client = _CapClient(
        [_Block("ok")],
        usage=_UsageAnthropic(entrada=100, saida=20, cache_read=80, cache_write=15),
        resp_id="msg_01abc",
        resp_model="claude-opus-4-8-20250101",
    )
    with _com_escopo():
        _provider(client, "claude-opus-4-8").complete("sys", "user")

    (evento,) = sink.eventos
    assert evento.provider == "anthropic"
    assert evento.model == "claude-opus-4-8-20250101"
    assert evento.event_key == "anthropic:msg_01abc"
    assert (evento.input_tokens, evento.output_tokens) == (100, 20)
    assert (evento.cached_tokens, evento.cache_write_tokens) == (80, 15)


def test_total_tokens_do_payload_nao_inclui_cache(sink):
    """⚠ `total_tokens` é `input + output`, e os tokens de cache viajam à parte porque a
    Anthropic os cobra a preços diferentes. Somá-los aqui inflaria a base de cálculo do
    api-app justamente nas sessões que o cache deveria BARATEAR."""
    client = _CapClient(
        [_Block("ok")],
        usage=_UsageAnthropic(entrada=100, saida=20, cache_read=80, cache_write=15),
        resp_id="msg_01abc",
    )
    with _com_escopo():
        _provider(client).complete("sys", "user")

    assert sink.eventos[0].to_payload()["total_tokens"] == 120


def test_complete_sem_cache_publica_opcionais_nulos(sink):
    client = _CapClient([_Block("ok")], usage=_UsageAnthropic(), resp_id="msg_02")
    with _com_escopo():
        _provider(client).complete("sys", "user")

    evento = sink.eventos[0]
    assert evento.cached_tokens is None
    assert evento.cache_write_tokens is None


def test_mensagem_sem_usage_nao_publica(sink):
    """`_anthropic_usage` devolve `None`, e `usage is None` é a guarda 1 — é o que mantém
    os fakes sem contagem (os 5 testes acima) funcionando sem alteração."""
    with _com_escopo():
        _provider(_CapClient([_Block("ok")])).complete("sys", "user")

    assert sink.eventos == []


def test_model_ausente_na_resposta_cai_no_configurado(sink):
    client = _CapClient([_Block("ok")], usage=_UsageAnthropic(), resp_id="msg_03")
    with _com_escopo():
        _provider(client, "claude-sonnet-4-6").complete("sys", "user")

    assert sink.eventos[0].model == "claude-sonnet-4-6"


# ── Streaming ────────────────────────────────────────────────────────────────

def test_streaming_publica_com_a_mensagem_final(sink):
    """Os deltas não trazem usage, `id` nem `model` — os três vêm da mensagem final, que
    já era buscada aqui (`get_final_message()`)."""
    client = _StreamClient(
        deltas=["par", "te"],
        final=_Msg(
            [_Block("parte")],
            usage=_UsageAnthropic(entrada=7, saida=3, cache_read=4),
            resp_id="msg_stream",
            model="claude-opus-4-8-20250101",
        ),
    )
    recebidos: list = []
    with _com_escopo():
        texto = _provider(client).complete(
            "sys", "user", on_delta=lambda k, t: recebidos.append((k, t))
        )

    assert texto == "parte"
    assert recebidos == [("content", "par"), ("content", "te")]
    (evento,) = sink.eventos
    assert evento.event_key == "anthropic:msg_stream"
    assert evento.cached_tokens == 4


# ── O coletor local não muda de valor ────────────────────────────────────────

def test_timing_local_nao_soma_os_tokens_de_cache():
    """⚠ O CASO QUE T8 EXISTE PARA PROTEGER. `_acumular_usage` continua somando só
    `prompt_tokens`/`completion_tokens`. Passar a somar cache mudaria o significado do
    evento `kind="usage"` que o timing da v2 grava desde antes desta feature — e faria
    duas execuções idênticas do mesmo dossiê reportarem números diferentes, dependendo
    apenas de o cache estar quente.

    SEM a fixture `sink`, de propósito: o coletor local não pode passar a depender de a
    coleta remota estar ligada.
    """
    client = _CapClient(
        [_Block("ok")],
        usage=_UsageAnthropic(entrada=100, saida=20, cache_read=80, cache_write=15),
    )
    prov = _provider(client)

    with medindo(session="s1", bloco="spawn"):
        prov.complete("sys", "user")
        alvo = provider_module._medicao.alvo

    assert alvo["rodadas"] == 1
    assert (alvo["prompt_tokens"], alvo["completion_tokens"]) == (100, 20)


def test_trace_de_execucao_segue_com_as_duas_chaves_de_sempre():
    """O coletor 3 não ganhou campo. Um `on_usage` que passasse a receber chaves novas
    quebraria o histórico de execução, que é lido por código de fora deste arquivo."""
    client = _CapClient(
        [_Block("ok")],
        usage=_UsageAnthropic(entrada=5, saida=2, cache_read=1, cache_write=1),
    )
    visto: list = []
    _provider(client).complete("sys", "user", on_usage=visto.append)

    assert visto == [{"prompt_tokens": 5, "completion_tokens": 2}]
