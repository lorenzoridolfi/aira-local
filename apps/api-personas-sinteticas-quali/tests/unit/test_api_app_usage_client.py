"""Resiliencia da publicacao de consumo LLM (RN-016 a RN-019).

O transporte e um `httpx.MockTransport`; backoff e relogio sao injetados, entao a
suite nao dorme nem depende de tempo real.
"""

from datetime import datetime, timezone

import httpx
import pytest

from personas_sinteticas_quali.adapters.usage.api_app_usage_client import (
    FALHAS_PARA_ABRIR,
    JANELA_ABERTO_SEGUNDOS,
    TENTATIVAS_MAX,
    ApiAppUsageClient,
)
from personas_sinteticas_quali.ports import LLMCallContext, LLMUsage

CONTEXT = LLMCallContext(
    tenant_id="11111111-1111-1111-1111-111111111111",
    user_id="22222222-2222-2222-2222-222222222222",
    correlation_id="33333333-3333-3333-3333-333333333333",
    operation="persona_narrative",
)
USAGE = LLMUsage(
    event_key="openai:resp-1",
    provider_response_id="resp-1",
    provider="openai",
    model="gpt-5.4",
    input_tokens=10,
    output_tokens=5,
    cached_tokens=None,
    cache_write_tokens=None,
    reasoning_tokens=None,
    total_tokens=15,
    occurred_at=datetime(2026, 8, 25, tzinfo=timezone.utc),
)


class _Relogio:
    """Relogio monotonico controlado pelo teste."""

    def __init__(self) -> None:
        self.agora = 0.0

    def __call__(self) -> float:
        return self.agora

    def avancar(self, segundos: float) -> None:
        self.agora += segundos


def _cliente(handler, *, relogio=None) -> tuple[ApiAppUsageClient, list]:
    """Cliente com transporte dublê, backoff no-op e relógio injetável."""
    esperas: list = []

    async def _sleep(segundos: float) -> None:
        esperas.append(segundos)

    cliente = ApiAppUsageClient(
        "http://api-app:3001",
        sleep=_sleep,
        monotonic=relogio or (lambda: 0.0),
    )
    cliente._client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return cliente, esperas


def _contador(respostas: list) -> tuple[callable, list]:
    """Handler que devolve as respostas na ordem e registra as requisicoes."""
    feitas: list = []

    def _handler(request: httpx.Request) -> httpx.Response:
        feitas.append(request)
        resultado = respostas[min(len(feitas) - 1, len(respostas) - 1)]
        if isinstance(resultado, Exception):
            raise resultado
        return httpx.Response(resultado)

    return _handler, feitas


async def test_5xx_transitorio_entrega_na_terceira_tentativa():
    """Duas falhas de servidor e um 201: o evento chega, com backoff entre elas."""
    handler, feitas = _contador([500, 503, 201])
    cliente, esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)

    assert len(feitas) == TENTATIVAS_MAX
    assert esperas == [0.25, 0.75]


async def test_4xx_desiste_na_primeira_tentativa():
    """422 é payload inválido — reenviar o mesmo corpo daria o mesmo 422."""
    handler, feitas = _contador([422])
    cliente, esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)

    assert len(feitas) == 1
    assert esperas == []


async def test_erro_de_conexao_tambem_faz_retry():
    """Timeout e connect error entram no mesmo caminho transitorio do 5xx."""
    handler, feitas = _contador([httpx.ConnectError("recusado"), 201])
    cliente, _esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)

    assert len(feitas) == 2


async def test_excecao_do_transporte_nunca_propaga():
    """Fail-open: medir custo nao pode derrubar a geracao."""
    handler, _feitas = _contador([httpx.ConnectError("recusado")])
    cliente, _esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)  # nao levanta


async def test_circuito_abre_apos_falhas_consecutivas():
    """Com o api-app fora, a Nesima publicacao para de gastar latencia."""
    handler, feitas = _contador([500])
    cliente, _esperas = _cliente(handler)

    for _ in range(FALHAS_PARA_ABRIR):
        await cliente.publish(CONTEXT, USAGE)
    requisicoes_ate_abrir = len(feitas)

    await cliente.publish(CONTEXT, USAGE)

    assert requisicoes_ate_abrir == FALHAS_PARA_ABRIR * TENTATIVAS_MAX
    assert len(feitas) == requisicoes_ate_abrir, "circuito aberto nao deveria fazer request"


async def test_circuito_volta_a_tentar_depois_da_janela():
    """Half-open: expirada a janela, a proxima publicacao tenta de novo."""
    respostas = [500]
    handler, feitas = _contador(respostas)
    relogio = _Relogio()
    cliente, _esperas = _cliente(handler, relogio=relogio)

    for _ in range(FALHAS_PARA_ABRIR):
        await cliente.publish(CONTEXT, USAGE)
    antes = len(feitas)

    relogio.avancar(JANELA_ABERTO_SEGUNDOS + 1)
    respostas[0] = 201
    await cliente.publish(CONTEXT, USAGE)

    assert len(feitas) == antes + 1


async def test_sucesso_zera_o_contador_de_falhas():
    """Um blip isolado nao pode aproximar o circuito da abertura para sempre."""
    respostas = [500, 500, 500]
    handler, _feitas = _contador(respostas)
    cliente, _esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)  # 1 falha (3 tentativas)
    assert cliente._falhas_consecutivas == 1

    respostas[:] = [201]
    await cliente.publish(CONTEXT, USAGE)

    assert cliente._falhas_consecutivas == 0


async def test_conexao_e_reaproveitada_entre_publicacoes():
    """Um `AsyncClient` por evento pagaria handshake em cada publicacao."""
    handler, _feitas = _contador([201])
    cliente, _esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)
    primeiro = cliente._get_client()
    await cliente.publish(CONTEXT, USAGE)

    assert cliente._get_client() is primeiro


async def test_aclose_e_idempotente():
    """O shutdown pode rodar duas vezes sem levantar."""
    handler, _feitas = _contador([201])
    cliente, _esperas = _cliente(handler)

    await cliente.publish(CONTEXT, USAGE)
    await cliente.aclose()
    await cliente.aclose()

    assert cliente._client is None
