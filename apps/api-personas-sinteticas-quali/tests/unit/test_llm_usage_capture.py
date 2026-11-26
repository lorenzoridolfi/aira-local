"""Testes da captura de usage no limite do SDK OpenAI/Azure."""

from dataclasses import dataclass

from personas_sinteticas_quali.adapters.llm.openai_client import OpenAILLMClient
from personas_sinteticas_quali.application.llm_usage_context import (
    generation_usage_scope,
    llm_operation_scope,
)
from personas_sinteticas_quali.ports import LLMCallContext, LLMUsage


@dataclass
class _TokenDetails:
    """Detalhes de tokens cacheados retornados pelo fake."""

    cached_tokens: int
    cache_write_tokens: int


@dataclass
class _OutputTokenDetails:
    """Detalhes de tokens de saida retornados pelo fake."""

    reasoning_tokens: int


@dataclass
class _Usage:
    """Usage no formato de Chat Completions."""

    prompt_tokens: int
    completion_tokens: int
    total_tokens: int
    prompt_tokens_details: _TokenDetails
    completion_tokens_details: _OutputTokenDetails


class _Response:
    """Resposta minima compatível com Chat Completions."""

    id = "resp-1"
    model = "gpt-4o-2026"
    usage = _Usage(11, 7, 18, _TokenDetails(3, 5), _OutputTokenDetails(2))
    choices = [type("Choice", (), {"message": type("Message", (), {"content": " ok "})()})()]


class _Client:
    """Cliente SDK fake injetado pela fronteira normal do adapter."""

    def __init__(self) -> None:
        """Monta a arvore chat.completions esperada pelo adapter."""
        response = _Response()

        class _Completions:
            """Endpoint fake de completions."""

            async def create(self, **_kwargs):
                """Retorna uma resposta provider canonical."""
                return response

        self.chat = type("Chat", (), {"completions": _Completions()})()


@dataclass
class _ResponsesUsage:
    """Usage no formato da Responses API."""

    input_tokens: int
    output_tokens: int
    total_tokens: int
    input_tokens_details: _TokenDetails
    output_tokens_details: _OutputTokenDetails


class _ResponsesResponse:
    """Resposta minima compativel com a Responses API."""

    id = "response-2"
    model = "gpt-5.4-2026"
    usage = _ResponsesUsage(13, 9, 22, _TokenDetails(4, 6), _OutputTokenDetails(7))
    output_parsed = {"ok": True}
    # A Responses API real devolve o texto bruto junto do objeto parseado.
    # Com `None`, `_sanear_modelo` cai no `model_dump()` e o duble (um dict)
    # nao tem esse metodo — o teste morria no caminho errado.
    output_text = '{"ok": true}'


class _ResponsesClient:
    """Cliente fake com a fronteira Responses API."""

    def __init__(self) -> None:
        """Monta o endpoint responses.parse usado pelo adapter."""

        class _Responses:
            """Endpoint fake da Responses API."""

            async def parse(self, **_kwargs):
                """Retorna uma resposta provider canonica."""
                return _ResponsesResponse()

        self.responses = _Responses()


class _Sink:
    """Sink em memoria usado por injecao de dependencia."""

    def __init__(self, *, fail: bool = False) -> None:
        """Inicializa o sink.

        Args:
            fail: Faz a publicacao falhar para validar fail-open.
        """
        self.fail = fail
        self.events: list[tuple[LLMCallContext, LLMUsage]] = []

    async def publish(self, context: LLMCallContext, usage: LLMUsage) -> None:
        """Armazena o evento ou simula falha do receptor."""
        if self.fail:
            raise RuntimeError("api-app indisponivel")
        self.events.append((context, usage))


async def test_chat_publica_usage_provider_com_contexto():
    """Tokens, modelo, resposta e correlacao chegam intactos ao sink."""
    sink = _Sink()
    client = OpenAILLMClient(_Client(), "gpt-4o", provider="azure", usage_sink=sink)

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope("persona_narrative"):
            result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"
    context, usage = sink.events[0]
    assert context == LLMCallContext("tenant-1", "user-1", "run-1", "persona_narrative")
    assert usage.event_key == "azure:resp-1"
    assert usage.provider_response_id == "resp-1"
    assert usage.model == "gpt-4o-2026"
    assert (
        usage.input_tokens,
        usage.output_tokens,
        usage.cached_tokens,
        usage.cache_write_tokens,
        usage.reasoning_tokens,
        usage.total_tokens,
    ) == (
        11,
        7,
        3,
        5,
        2,
        18,
    )


async def test_responses_publica_cache_escrito_e_raciocinio():
    """Responses API preserva os dois campos de cache e reasoning."""
    sink = _Sink()
    client = OpenAILLMClient(
        _ResponsesClient(), "gpt-5.4", provider="azure", usage_sink=sink
    )

    with generation_usage_scope("tenant-1", "user-1", "run-2"):
        with llm_operation_scope("persona_summary"):
            result = await client.structured(
                [{"role": "user", "content": "x"}], dict
            )

    assert result == {"ok": True}
    _, usage = sink.events[0]
    assert (
        usage.input_tokens,
        usage.output_tokens,
        usage.cached_tokens,
        usage.cache_write_tokens,
        usage.reasoning_tokens,
        usage.total_tokens,
    ) == (13, 9, 4, 6, 7, 22)


async def test_falha_do_sink_nao_repete_nem_interrompe_chamada_llm():
    """Falha de metering permanece fora da politica de retry do provider."""
    client = OpenAILLMClient(_Client(), "gpt-4o", usage_sink=_Sink(fail=True))

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope("persona_summary"):
            result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"


async def test_modo_estrito_levanta_quando_falta_contexto():
    """Com `strict_usage`, chamada fora de escopo falha alto em vez de virar log."""
    import pytest

    sink = _Sink()
    client = OpenAILLMClient(_Client(), "gpt-4o", usage_sink=sink, strict_usage=True)

    with pytest.raises(RuntimeError, match="usage_context_missing model=gpt-4o"):
        await client.chat([{"role": "user", "content": "x"}])

    assert sink.events == []


async def test_modo_estrito_desligado_mantem_fail_open(caplog):
    """Default preservado: sem contexto, loga e segue — producao nao quebra."""
    sink = _Sink()
    client = OpenAILLMClient(_Client(), "gpt-4o", usage_sink=sink)

    result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"
    assert sink.events == []


async def test_modo_estrito_ignorado_sem_sink():
    """Sem sink nao ha o que medir — o estrito nao pode quebrar esse caminho."""
    client = OpenAILLMClient(_Client(), "gpt-4o", strict_usage=True)

    assert await client.chat([{"role": "user", "content": "x"}]) == "ok"


# --- descarte anterior ao sink (contagem pelo EVENTO) -------------------------
# O `_Sink` acima NAO tem `registrar_descarte`, entao com ele o descarte vira log e
# some. Estes testes usam o sink REAL para provar a fiacao: um consumo perdido antes
# de virar requisicao custou token igual e tem que aparecer no mesmo contador.

class _RespostaSemUsage:
    """Resposta que o provedor devolveu sem bloco `usage`."""

    id = "resp-sem-usage"
    model = "gpt-4o-2026"
    usage = None
    choices = [type("Choice", (), {"message": type("Message", (), {"content": " ok "})()})()]


class _ClientSemUsage:
    def __init__(self) -> None:
        resposta = _RespostaSemUsage()

        class _Completions:
            async def create(self, **_kwargs):
                return resposta

        self.chat = type("Chat", (), {"completions": _Completions()})()


def _sink_real():
    from personas_sinteticas_quali.adapters.usage.api_app_usage_client import (
        ApiAppUsageClient,
    )

    return ApiAppUsageClient("http://api-app.test:3001")


async def test_sem_contexto_de_medicao_conta_descarte_e_nao_interrompe():
    """Chamada fora de escopo: o token foi gasto, o evento nao existe — conta."""
    from personas_sinteticas_quali.ports.llm import MOTIVO_CONTEXTO_AUSENTE

    sink = _sink_real()
    client = OpenAILLMClient(_Client(), "gpt-4o", provider="azure", usage_sink=sink)

    result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"
    assert sink.estatisticas()["perdidos"] == {MOTIVO_CONTEXTO_AUSENTE: 1}


async def test_resposta_sem_usage_conta_descarte():
    """Provedor cobrou e nao informou tokens: perda contabilizada, nao engolida."""
    from personas_sinteticas_quali.ports.llm import MOTIVO_USAGE_AUSENTE

    sink = _sink_real()
    client = OpenAILLMClient(_ClientSemUsage(), "gpt-4o", provider="azure", usage_sink=sink)

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope("persona_narrative"):
            result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"
    assert sink.estatisticas()["perdidos"] == {MOTIVO_USAGE_AUSENTE: 1}


async def test_sink_que_levanta_conta_excecao_sem_derrubar_a_geracao():
    """`publish` nao levanta por contrato; se levantar, o evento morreu ali."""
    from personas_sinteticas_quali.ports.llm import MOTIVO_EXCECAO

    sink = _sink_real()

    async def _explode(_context, _usage):
        raise RuntimeError("sink quebrado")

    sink.publish = _explode  # type: ignore[method-assign]
    client = OpenAILLMClient(_Client(), "gpt-4o", provider="azure", usage_sink=sink)

    with generation_usage_scope("tenant-1", "user-1", "run-1"):
        with llm_operation_scope("persona_summary"):
            result = await client.chat([{"role": "user", "content": "x"}])

    assert result == "ok"
    assert sink.estatisticas()["perdidos"] == {MOTIVO_EXCECAO: 1}
