"""Rotas da sessão de setup: `POST` cunha o id, `DELETE` limpa o abandonado.

Sobem o router real numa app mínima, com o `PesquisaSetupStore` de verdade
sobre um Redis dublê — o que está sob teste é o contrato HTTP + o efeito na
chave, não a aritmética do store (isso é `test_pesquisa_setup_store.py`).

O fio condutor: nenhum caminho aqui pode devolver erro. Redis fora do ar ainda
é `200` no `POST` e `204` no `DELETE`.

RN-001, RN-003, RN-022.
"""

from uuid import UUID

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import pesquisas
from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PREFIXO_ADOTADO,
    PesquisaSetupStore,
    chave,
    chave_lote,
)
from personas_sinteticas_quali.application.capacidade_service import CapacidadeService
from personas_sinteticas_quali.dependencies import (
    get_capacidade_service,
    get_entrevista_service,
    get_pesquisa_setup_store,
)
from tests.fakes import FakeRedisSetup

TENANT = "11111111-1111-1111-1111-111111111111"
OUTRO_TENANT = "99999999-9999-9999-9999-999999999999"
USER = "22222222-2222-2222-2222-222222222222"
PESQUISA = "44444444-4444-4444-4444-444444444444"
TTL = 604800

HEADERS = {"x-user-sub": USER, "x-tenant-id": TENANT}


class _DirectoryVazio:
    """UserDirectory que nunca é consultado (o usuário do teste não é MJV)."""

    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


class RascunhosSpy:
    """`EntrevistaService` reduzido ao rascunho: grava o que as rotas pedem."""

    def __init__(self, *, falha: bool = False, rascunhos: dict | None = None) -> None:
        self.falha = falha
        # {pesquisa_id: tenant_id} dos rascunhos vivos.
        self.rascunhos: dict[str, str] = dict(rascunhos or {})
        self.abertos: list[tuple] = []
        self.descartados: list[tuple] = []
        self.questionarios: dict[str, list] = {}
        self.lista: list[dict] = []
        # {pesquisa_id: lote_id} — o lote que a rota decidiu gravar no rascunho.
        self.lotes: dict[str, str | None] = {}

    async def abrir_rascunho(self, pesquisa_id, tenant_id, user_id, grupo_id, lote_id=None):
        if self.falha:
            raise RuntimeError("banco fora")
        self.abertos.append((pesquisa_id, tenant_id, user_id, grupo_id))
        self.lotes[pesquisa_id] = lote_id
        self.rascunhos[pesquisa_id] = tenant_id

    async def descartar_rascunho(self, pesquisa_id, tenant_id):
        if self.falha:
            raise RuntimeError("banco fora")
        self.descartados.append((pesquisa_id, tenant_id))
        return self.rascunhos.pop(pesquisa_id, None) == tenant_id

    async def salvar_questionario_rascunho(self, pesquisa_id, tenant_id, blocos):
        if self.rascunhos.get(pesquisa_id) != tenant_id:
            return False
        self.questionarios[pesquisa_id] = blocos
        return True

    async def listar_questionarios_de_pesquisas(self, tenant_id):
        return [q for q in self.lista if q.get("_tenant", TENANT) == tenant_id]


class _LotesSpy:
    """Reader da Capacidade reduzido ao que o setup consulta: lote já iniciado?"""

    def __init__(self, iniciados: set[str] | None = None) -> None:
        self.iniciados = iniciados or set()

    async def lote_iniciado(self, tenant_id, lote_id):
        return lote_id in self.iniciados


def _app(
    redis_fake: FakeRedisSetup,
    rascunhos: RascunhosSpy | None = None,
    lotes: _LotesSpy | None = None,
) -> FastAPI:
    app = FastAPI()
    app.include_router(pesquisas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_capacidade_service] = lambda: CapacidadeService(
        lotes or _LotesSpy()
    )
    spy = rascunhos or RascunhosSpy()
    app.dependency_overrides[get_entrevista_service] = lambda: spy
    app.dependency_overrides[get_pesquisa_setup_store] = lambda: PesquisaSetupStore(
        redis_fake, ttl_seconds=TTL
    )
    return app


def _client(app: FastAPI) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


@pytest.fixture
def redis_fake() -> FakeRedisSetup:
    return FakeRedisSetup()


# --- POST --------------------------------------------------------------------

async def test_post_devolve_uuid_e_registra_a_chave(redis_fake):
    async with _client(_app(redis_fake)) as c:
        r = await c.post(
            "/personas/pesquisas/setup", json={"grupo_id": "g1"}, headers=HEADERS
        )

    assert r.status_code == 200
    pesquisa_id = r.json()["pesquisa_id"]
    assert UUID(pesquisa_id)
    assert redis_fake.store[chave(pesquisa_id)] == TENANT
    assert redis_fake.ttls[chave(pesquisa_id)] == TTL


async def test_post_sem_grupo_id_funciona(redis_fake):
    """O `grupo_id` é contexto de log, não requisito (D-02)."""
    async with _client(_app(redis_fake)) as c:
        r = await c.post("/personas/pesquisas/setup", json={}, headers=HEADERS)

    assert r.status_code == 200


async def test_post_cunha_um_id_novo_a_cada_chamada(redis_fake):
    async with _client(_app(redis_fake)) as c:
        primeiro = await c.post("/personas/pesquisas/setup", json={}, headers=HEADERS)
        segundo = await c.post("/personas/pesquisas/setup", json={}, headers=HEADERS)

    assert primeiro.json()["pesquisa_id"] != segundo.json()["pesquisa_id"]


async def test_post_sem_identidade_e_401(redis_fake):
    async with _client(_app(redis_fake)) as c:
        r = await c.post("/personas/pesquisas/setup", json={})

    assert r.status_code == 401


async def test_post_com_redis_fora_ainda_devolve_200_com_o_id():
    """RN-003: o registro serve à auditoria, não à autorização."""
    async with _client(_app(FakeRedisSetup(falha=True))) as c:
        r = await c.post("/personas/pesquisas/setup", json={}, headers=HEADERS)

    assert r.status_code == 200
    assert UUID(r.json()["pesquisa_id"])


# --- DELETE ------------------------------------------------------------------

async def test_delete_apaga_o_setup_abandonado_do_proprio_tenant(redis_fake):
    redis_fake.store[chave(PESQUISA)] = TENANT

    async with _client(_app(redis_fake)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204
    assert chave(PESQUISA) not in redis_fake.store


async def test_delete_de_chave_adotada_e_no_op(redis_fake):
    """A pesquisa em curso continua sob o controle de RN-020."""
    redis_fake.store[chave(PESQUISA)] = f"{PREFIXO_ADOTADO}{TENANT}"

    async with _client(_app(redis_fake)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204
    assert redis_fake.store[chave(PESQUISA)] == f"{PREFIXO_ADOTADO}{TENANT}"


async def test_delete_de_outro_tenant_e_no_op(redis_fake):
    redis_fake.store[chave(PESQUISA)] = OUTRO_TENANT

    async with _client(_app(redis_fake)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204
    assert redis_fake.store[chave(PESQUISA)] == OUTRO_TENANT


async def test_delete_de_id_inexistente_e_204(redis_fake):
    async with _client(_app(redis_fake)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204


async def test_delete_com_redis_fora_ainda_e_204():
    async with _client(_app(FakeRedisSetup(falha=True))) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}", headers=HEADERS)

    assert r.status_code == 204


async def test_delete_sem_identidade_e_401(redis_fake):
    async with _client(_app(redis_fake)) as c:
        r = await c.delete(f"/personas/pesquisas/setup/{PESQUISA}")

    assert r.status_code == 401


# --- lote do clique (teto "Pesquisas quali") ---------------------------------

LOTE = "55555555-5555-5555-5555-555555555555"


@pytest.mark.parametrize(
    ("registrado", "esperado"),
    [(TENANT, LOTE), (OUTRO_TENANT, None), (None, None)],
    ids=["do_tenant", "de_outro_tenant", "nao_cunhado"],
)
async def test_post_so_grava_o_lote_que_o_servidor_cunhou_para_o_tenant(
    redis_fake, registrado, esperado
):
    if registrado:
        redis_fake.store[chave_lote(LOTE)] = registrado
    spy = RascunhosSpy()
    async with _client(_app(redis_fake, spy)) as c:
        r = await c.post(
            "/personas/pesquisas/setup", json={"grupo_id": "g1", "lote_id": LOTE}, headers=HEADERS
        )

    assert r.status_code == 200
    assert spy.lotes[r.json()["pesquisa_id"]] == esperado


async def test_post_com_lote_e_redis_fora_segue_sem_lote():
    spy = RascunhosSpy()
    async with _client(_app(FakeRedisSetup(falha=True), spy)) as c:
        r = await c.post("/personas/pesquisas/setup", json={"lote_id": LOTE}, headers=HEADERS)

    assert r.status_code == 200
    assert spy.lotes[r.json()["pesquisa_id"]] is None


async def test_post_nao_grava_lote_que_ja_tem_pesquisa_iniciada(redis_fake):
    redis_fake.store[chave_lote(LOTE)] = TENANT
    spy = RascunhosSpy()
    async with _client(_app(redis_fake, spy, _LotesSpy({LOTE}))) as c:
        r = await c.post("/personas/pesquisas/setup", json={"lote_id": LOTE}, headers=HEADERS)

    assert r.status_code == 200
    assert spy.lotes[r.json()["pesquisa_id"]] is None
