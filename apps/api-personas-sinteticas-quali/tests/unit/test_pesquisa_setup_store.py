"""Store da sessão de setup: registro, adoção por CAS, encerramento e descarte.

Roda sem Redis: o `FakeRedisSetup` reproduz a semântica dos dois scripts Lua.
O que estes testes protegem, além do caminho feliz:

- a adoção **marca** e não apaga (o `DEL` do fim da pesquisa depende disso);
- ela é de uso único, e o perdedor é determinístico;
- o descarte não toca chave já adotada;
- Redis fora do ar nunca propaga exceção — o custo do setup fica separado, e
  só isso.

RN-002, RN-010, RN-020, RN-022.
"""

import pytest

from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PREFIXO_ADOTADO,
    PesquisaSetupStore,
    chave,
)
from tests.fakes import FakeRedisSetup

TENANT = "11111111-1111-1111-1111-111111111111"
OUTRO_TENANT = "99999999-9999-9999-9999-999999999999"
PESQUISA = "44444444-4444-4444-4444-444444444444"
TTL = 604800


@pytest.fixture
def redis_fake() -> FakeRedisSetup:
    return FakeRedisSetup()


@pytest.fixture
def store(redis_fake: FakeRedisSetup) -> PesquisaSetupStore:
    return PesquisaSetupStore(redis_fake, ttl_seconds=TTL)


def _store_quebrado() -> PesquisaSetupStore:
    return PesquisaSetupStore(FakeRedisSetup(falha=True), ttl_seconds=TTL)


# --- registrar ---------------------------------------------------------------

async def test_registrar_grava_o_tenant_com_ttl(store, redis_fake):
    assert await store.registrar(PESQUISA, TENANT) is True

    assert redis_fake.store[chave(PESQUISA)] == TENANT
    assert redis_fake.ttls[chave(PESQUISA)] == TTL


async def test_registrar_com_redis_fora_devolve_false_sem_levantar():
    assert await _store_quebrado().registrar(PESQUISA, TENANT) is False


# --- adotar (CAS) ------------------------------------------------------------

async def test_adotar_marca_a_chave_e_a_mantem_viva(store, redis_fake):
    """A chave sobrevive à adoção — quem a apaga é o fim da pesquisa (RN-020)."""
    await store.registrar(PESQUISA, TENANT)

    assert await store.adotar(PESQUISA, TENANT) is True

    assert redis_fake.store[chave(PESQUISA)] == f"{PREFIXO_ADOTADO}{TENANT}"
    assert redis_fake.ttls[chave(PESQUISA)] == TTL


async def test_segunda_adocao_do_mesmo_id_falha(store):
    """Uso único: dois inícios concorrentes têm um perdedor determinístico."""
    await store.registrar(PESQUISA, TENANT)

    assert await store.adotar(PESQUISA, TENANT) is True
    assert await store.adotar(PESQUISA, TENANT) is False


async def test_adotar_id_nao_registrado_falha(store):
    assert await store.adotar(PESQUISA, TENANT) is False


async def test_adotar_com_tenant_divergente_nao_toca_a_chave(store, redis_fake):
    await store.registrar(PESQUISA, TENANT)

    assert await store.adotar(PESQUISA, OUTRO_TENANT) is False

    assert redis_fake.store[chave(PESQUISA)] == TENANT


async def test_adotar_com_redis_fora_devolve_false_sem_levantar():
    assert await _store_quebrado().adotar(PESQUISA, TENANT) is False


# --- encerrar ----------------------------------------------------------------

async def test_encerrar_apaga_a_chave_adotada(store, redis_fake):
    await store.registrar(PESQUISA, TENANT)
    await store.adotar(PESQUISA, TENANT)

    await store.encerrar(PESQUISA)

    assert chave(PESQUISA) not in redis_fake.store


async def test_encerrar_id_inexistente_e_no_op(store):
    await store.encerrar(PESQUISA)  # não levanta


async def test_encerrar_com_redis_fora_nao_levanta():
    await _store_quebrado().encerrar(PESQUISA)


# --- descartar ---------------------------------------------------------------

async def test_descartar_apaga_o_setup_abandonado(store, redis_fake):
    await store.registrar(PESQUISA, TENANT)

    assert await store.descartar(PESQUISA, TENANT) is True

    assert chave(PESQUISA) not in redis_fake.store


async def test_descartar_nao_apaga_chave_ja_adotada(store, redis_fake):
    """Uma pesquisa em curso não pode sair do controle do encerramento."""
    await store.registrar(PESQUISA, TENANT)
    await store.adotar(PESQUISA, TENANT)

    assert await store.descartar(PESQUISA, TENANT) is False

    assert redis_fake.store[chave(PESQUISA)] == f"{PREFIXO_ADOTADO}{TENANT}"


async def test_descartar_de_outro_tenant_nao_apaga(store, redis_fake):
    await store.registrar(PESQUISA, TENANT)

    assert await store.descartar(PESQUISA, OUTRO_TENANT) is False

    assert redis_fake.store[chave(PESQUISA)] == TENANT


async def test_descartar_id_inexistente_e_no_op(store):
    assert await store.descartar(PESQUISA, TENANT) is False


async def test_descartar_com_redis_fora_devolve_false_sem_levantar():
    assert await _store_quebrado().descartar(PESQUISA, TENANT) is False
