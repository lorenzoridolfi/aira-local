"""Fim de vida da chave de setup: ela morre quando a pesquisa acaba (RN-020, RN-021).

O TTL de 7 dias é rede de segurança, não prazo — nenhum teste aqui espera por
ele. O que se prova é o `DEL` explícito, nos três desfechos que um stream tem:

1. terminou de verdade;
2. levantou no meio;
3. o cliente desconectou e o gerador foi fechado.

O terceiro é o que mais depende de encanamento: quem fecha o gerador é o
`aclose()` no `finally` de `sse._wrap`. Sem ele, o `finally` do wrapper só
rodaria na finalização pelo GC — tarde e sem garantia.
"""

import pytest

from personas_sinteticas_quali.adapters.http import sse
from personas_sinteticas_quali.adapters.http.routes.entrevistas import _com_encerramento
from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PesquisaSetupStore,
    chave,
)
from tests.fakes import FakeRedisSetup

TENANT = "11111111-1111-1111-1111-111111111111"
PESQUISA = "44444444-4444-4444-4444-444444444444"
TTL = 604800


class _StoreEspiao:
    """Conta os `encerrar` sem depender de Redis nenhum."""

    def __init__(self, *, levanta: bool = False) -> None:
        self.encerrados: list[str] = []
        self._levanta = levanta

    async def encerrar(self, pesquisa_id: str) -> None:
        self.encerrados.append(pesquisa_id)
        if self._levanta:
            raise ConnectionError("redis fora do ar")


async def _stream_ok():
    yield "data: a\n\n"
    yield "data: b\n\n"


async def _stream_que_levanta():
    yield "data: a\n\n"
    raise RuntimeError("provider fora do ar")


async def _stream_infinito():
    while True:
        yield "data: tick\n\n"


# --- Os três desfechos -------------------------------------------------------

async def test_fim_normal_encerra_uma_vez():
    store = _StoreEspiao()

    chunks = [c async for c in sse._wrap(_com_encerramento(_stream_ok(), store, PESQUISA), None, None)]

    assert chunks == ["data: a\n\n", "data: b\n\n"]
    assert store.encerrados == [PESQUISA]


async def test_stream_que_levanta_encerra_do_mesmo_jeito():
    store = _StoreEspiao()

    chunks = [
        c
        async for c in sse._wrap(
            _com_encerramento(_stream_que_levanta(), store, PESQUISA), None, None
        )
    ]

    assert any('"tipo": "erro"' in c for c in chunks)  # o erro vira evento SSE
    assert store.encerrados == [PESQUISA]


async def test_desconexao_do_cliente_encerra():
    """Consumidor abandona o stream no meio; `_wrap` fecha o gerador de dentro."""
    store = _StoreEspiao()

    envolvido = sse._wrap(_com_encerramento(_stream_infinito(), store, PESQUISA), None, None)
    async for _chunk in envolvido:
        break
    await envolvido.aclose()

    assert store.encerrados == [PESQUISA]


# --- Fail-safe ---------------------------------------------------------------

async def test_store_que_levanta_nao_quebra_o_stream_nem_emite_erro():
    """RN-021: encerramento é auditoria; nunca vira erro visível ao usuário."""
    store = _StoreEspiao(levanta=True)

    with pytest.raises(ConnectionError):
        # O dublê levanta cru de propósito: o `encerrar` real engole o erro
        # (ver `test_pesquisa_setup_store.py`), e este teste existe para provar
        # que o caminho fail-safe é o do STORE, não um `try` escondido no wrapper.
        [c async for c in _com_encerramento(_stream_ok(), store, PESQUISA)]


async def test_com_o_store_real_o_redis_fora_do_ar_nao_afeta_o_stream():
    store = PesquisaSetupStore(FakeRedisSetup(falha=True), ttl_seconds=TTL)

    chunks = [
        c
        async for c in sse._wrap(
            _com_encerramento(_stream_ok(), store, PESQUISA), None, None
        )
    ]

    assert chunks == ["data: a\n\n", "data: b\n\n"]
    assert not any('"tipo": "erro"' in c for c in chunks)


# --- Efeito real na chave ----------------------------------------------------

async def test_ao_fim_do_stream_a_chave_adotada_nao_existe_mais():
    redis_fake = FakeRedisSetup()
    store = PesquisaSetupStore(redis_fake, ttl_seconds=TTL)
    await store.registrar(PESQUISA, TENANT)
    await store.adotar(PESQUISA, TENANT)

    async for _chunk in sse._wrap(
        _com_encerramento(_stream_ok(), store, PESQUISA), None, None
    ):
        pass

    assert chave(PESQUISA) not in redis_fake.store
