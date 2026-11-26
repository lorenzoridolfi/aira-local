"""Adoção do `pesquisa_id` como `entrevista_id` nas rotas v2 (RN-007 a RN-010).

O id trafega pelo cliente, mas continua sob controle do servidor: só é adotado
quando é UUID, a PK está livre e o CAS do Redis o entrega a este tenant. Cada
motivo de rejeição cai num `uuid4()` local — o custo do roteiro fica separado, e
mais nada. **Nenhum** caminho aqui pode virar 4xx/5xx.

A garantia menos óbvia, e a que mais custa se quebrar: depois de adotado, a
chave continua **viva**, marcada como `adotado:{tenant}`. É ela que o `finally`
do fim da pesquisa apaga (RN-020); uma adoção que apagasse a chave faria aquele
`DEL` virar um no-op silencioso.
"""

from uuid import UUID, uuid4

import pytest

from personas_sinteticas_quali.adapters.http.routes.entrevistas import (
    _entrevista_id_adotado,
)
from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PREFIXO_ADOTADO,
    PesquisaSetupStore,
    chave,
)
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from tests.fakes import FakeRedisSetup
from tests.unit.test_cobertura_usage_quali import _FakeUoW

TENANT = "11111111-1111-1111-1111-111111111111"
OUTRO_TENANT = "99999999-9999-9999-9999-999999999999"
TTL = 604800


@pytest.fixture
def redis_fake() -> FakeRedisSetup:
    return FakeRedisSetup()


@pytest.fixture
def store(redis_fake: FakeRedisSetup) -> PesquisaSetupStore:
    return PesquisaSetupStore(redis_fake, ttl_seconds=TTL)


@pytest.fixture
def uow() -> _FakeUoW:
    return _FakeUoW([])


@pytest.fixture
def svc(uow: _FakeUoW) -> EntrevistaService:
    return EntrevistaService(uow, lambda: uow, max_workers=2)


# --- Adoção bem-sucedida -----------------------------------------------------

async def test_id_registrado_e_adotado_e_a_chave_fica_viva_e_marcada(
    svc, store, redis_fake
):
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, TENANT)

    adotado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert adotado == pesquisa_id
    assert redis_fake.store[chave(pesquisa_id)] == f"{PREFIXO_ADOTADO}{TENANT}"


# --- Cada motivo de rejeição -------------------------------------------------

async def test_id_ausente_cunha_um_uuid_local(svc, store):
    """Front antigo: sem `pesquisa_id` no body, tudo funciona como antes."""
    gerado = await _entrevista_id_adotado(None, TENANT, svc, store)

    assert UUID(gerado)


@pytest.mark.parametrize("entrada", ["nao-e-uuid", "12345", "  "])
async def test_id_malformado_cunha_um_uuid_local(entrada, svc, store):
    gerado = await _entrevista_id_adotado(entrada, TENANT, svc, store)

    assert UUID(gerado)
    assert gerado != entrada


async def test_id_nao_registrado_cai_no_fallback(svc, store):
    pesquisa_id = str(uuid4())

    gerado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert gerado != pesquisa_id
    assert UUID(gerado)


async def test_id_de_outro_tenant_cai_no_fallback_e_nao_toca_a_chave(
    svc, store, redis_fake
):
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, OUTRO_TENANT)

    gerado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert gerado != pesquisa_id
    assert redis_fake.store[chave(pesquisa_id)] == OUTRO_TENANT


async def test_id_que_ja_e_entrevista_cai_no_fallback_sem_gastar_a_chave(
    svc, uow, store, redis_fake
):
    """Nunca `500` por violação de PK — e a chave não fica marcada à toa.

    A checagem de PK roda ANTES do CAS de propósito: marcar como adotado um id
    que não vai virar entrevista deixaria uma chave que ninguém encerra.
    """
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, TENANT)
    uow.entrevistas.existentes.add(pesquisa_id)

    gerado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert gerado != pesquisa_id
    assert redis_fake.store[chave(pesquisa_id)] == TENANT  # intacta


async def test_rascunho_do_proprio_tenant_e_adotado(svc, uow, store, redis_fake):
    """O setup abre o rascunho com o id; o início o promove em vez de inserir."""
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, TENANT)
    uow.entrevistas.rascunhos[pesquisa_id] = TENANT

    adotado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert adotado == pesquisa_id
    assert redis_fake.store[chave(pesquisa_id)] == f"{PREFIXO_ADOTADO}{TENANT}"


async def test_rascunho_de_outro_tenant_ocupa_o_id(svc, uow, store, redis_fake):
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, TENANT)
    uow.entrevistas.rascunhos[pesquisa_id] = OUTRO_TENANT

    gerado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert gerado != pesquisa_id
    assert redis_fake.store[chave(pesquisa_id)] == TENANT  # intacta


async def test_segunda_adocao_do_mesmo_id_cai_no_fallback(svc, store):
    """Uso único: dois inícios concorrentes não reivindicam a mesma PK."""
    pesquisa_id = str(uuid4())
    await store.registrar(pesquisa_id, TENANT)

    primeiro = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)
    segundo = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store)

    assert primeiro == pesquisa_id
    assert segundo != pesquisa_id
    assert UUID(segundo)


async def test_redis_fora_do_ar_cai_no_fallback_sem_levantar(svc):
    """Pesquisa roda; só o custo do roteiro fica separado (RN-009)."""
    store_quebrado = PesquisaSetupStore(FakeRedisSetup(falha=True), ttl_seconds=TTL)
    pesquisa_id = str(uuid4())

    gerado = await _entrevista_id_adotado(pesquisa_id, TENANT, svc, store_quebrado)

    assert gerado != pesquisa_id
    assert UUID(gerado)
