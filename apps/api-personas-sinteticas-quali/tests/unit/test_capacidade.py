"""Capacidade do tenant: grupos por tenant, personas por grupo e pesquisas quali.

Cobre o parse dos JSONs de `public.tenants`, o `CapacidadeService` (quando
aplica e quando ignora), o corpo do 422 e as rotas que verificam antes de gravar.
Nenhum banco é tocado: o reader é um dublê (a leitura real de `public.tenants`
e as contagens ficam em `tests/integration/test_capacidade_pg.py`).
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.error_handlers import register_error_handlers
from personas_sinteticas_quali.adapters.http.routes import entrevistas as rotas_entrevistas
from personas_sinteticas_quali.adapters.http.routes import grupos as rotas_grupos
from personas_sinteticas_quali.adapters.http.routes import orquestracao as rotas_orquestracao
from personas_sinteticas_quali.adapters.http.routes import personas as rotas_personas
from personas_sinteticas_quali.adapters.http.routes import pesquisas as rotas_pesquisas
from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PesquisaSetupStore,
    chave,
    chave_lote,
)
from personas_sinteticas_quali.application.capacidade_service import CapacidadeService
from personas_sinteticas_quali.domain.capacidade import (
    SEM_LIMITES,
    CapacidadeTenant,
    capacidade_de,
)
from personas_sinteticas_quali.domain.errors import LimiteCapacidadeAtingido
from personas_sinteticas_quali.ports import CapacidadeTenantReader
from tests.fakes import FakeRedisSetup

TENANT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
USER = "22222222-2222-2222-2222-222222222222"
GRUPO = "33333333-3333-3333-3333-333333333333"
HEADERS = {"x-user-sub": USER, "x-tenant-id": TENANT}
HEADERS_MJV = {**HEADERS, "x-app-roles": "mjv-admin", "x-customer-id": TENANT}


class _Reader:
    """Dublê do `CapacidadeTenantReader`: capacidade fixa e contagens fixas."""

    def __init__(
        self,
        cap: CapacidadeTenant = SEM_LIMITES,
        grupos: int = 0,
        personas: int = 0,
        pesquisas: int = 0,
        lote_contado: bool = False,
    ):
        self.cap = cap
        self.grupos = grupos
        self.personas = personas
        self.pesquisas = pesquisas
        self.lote_contado = lote_contado
        self.contou = False

    async def obter(self, tenant_id):
        return self.cap

    async def contar_grupos(self, tenant_id):
        self.contou = True
        return self.grupos

    async def contar_personas_do_grupo(self, grupo_id):
        self.contou = True
        return self.personas

    async def contar_pesquisas(self, tenant_id):
        self.contou = True
        return self.pesquisas

    async def lote_ja_contado(self, tenant_id, entrevista_id):
        return self.lote_contado

    async def lote_iniciado(self, tenant_id, lote_id):
        return self.lote_contado


# --- domínio: parse dos JSONs ---------------------------------------------------

def test_reader_dubl_cumpre_o_port():
    assert isinstance(_Reader(), CapacidadeTenantReader)


@pytest.mark.parametrize("tools", [None, {}, {"workspaces": False}, {"personas_sinteticas": True}])
def test_personas_ligada_quando_ausente_ou_true(tools):
    assert capacidade_de(tools, None).personas_ligada is True


def test_personas_desligada_so_com_false_explicito():
    assert capacidade_de({"personas_sinteticas": False}, None).personas_ligada is False


def test_tetos_validos_sao_lidos():
    cap = capacidade_de(None, {"personas_grupos_max": 5, "personas_por_grupo_max": 20})
    assert (cap.grupos_max, cap.personas_por_grupo_max) == (5, 20)


@pytest.mark.parametrize("valor", [None, 0, -1, 2.5, "10", True, [], {}])
def test_teto_invalido_vale_ilimitado(valor):
    cap = capacidade_de(None, {"personas_grupos_max": valor, "personas_por_grupo_max": valor})
    assert cap.grupos_max is None
    assert cap.personas_por_grupo_max is None


@pytest.mark.parametrize("limites", [None, "lixo", [], {}])
def test_coluna_nula_ou_torta_vale_sem_limites(limites):
    assert capacidade_de(None, limites) == SEM_LIMITES


# --- CapacidadeService --------------------------------------------------------------

async def test_grupo_abaixo_do_teto_passa():
    r = _Reader(CapacidadeTenant(grupos_max=3), grupos=2)
    await CapacidadeService(r).verificar_novo_grupo(TENANT, is_mjv=False)


async def test_grupo_no_teto_recusa():
    r = _Reader(CapacidadeTenant(grupos_max=3), grupos=3)
    with pytest.raises(LimiteCapacidadeAtingido) as exc:
        await CapacidadeService(r).verificar_novo_grupo(TENANT, is_mjv=False)
    assert (exc.value.recurso, exc.value.limite, exc.value.em_uso) == ("personas_grupos", 3, 3)
    assert str(exc.value) == "Este cliente atingiu o limite de 3 grupos de persona."


async def test_personas_que_cabem_exatamente_passam():
    r = _Reader(CapacidadeTenant(personas_por_grupo_max=10), personas=8)
    await CapacidadeService(r).verificar_personas_no_grupo(TENANT, GRUPO, 2, is_mjv=False)


async def test_personas_acima_do_que_resta_recusa_o_pedido_inteiro():
    r = _Reader(CapacidadeTenant(personas_por_grupo_max=10), personas=8)
    with pytest.raises(LimiteCapacidadeAtingido) as exc:
        await CapacidadeService(r).verificar_personas_no_grupo(TENANT, GRUPO, 5, is_mjv=False)
    assert (exc.value.recurso, exc.value.limite, exc.value.em_uso) == ("personas_por_grupo", 10, 8)
    assert str(exc.value) == "Este grupo comporta no máximo 10 personas (restam 2)."


async def test_grupo_ja_acima_do_teto_mostra_restam_zero():
    r = _Reader(CapacidadeTenant(personas_por_grupo_max=3), personas=5)
    with pytest.raises(LimiteCapacidadeAtingido, match=r"restam 0"):
        await CapacidadeService(r).verificar_personas_no_grupo(TENANT, GRUPO, 1, is_mjv=False)


async def test_sem_teto_nem_conta():
    r = _Reader(SEM_LIMITES, grupos=999, personas=999)
    svc = CapacidadeService(r)
    await svc.verificar_novo_grupo(TENANT, is_mjv=False)
    await svc.verificar_personas_no_grupo(TENANT, GRUPO, 20, is_mjv=False)
    assert r.contou is False


async def test_personas_desligada_ignora_os_tetos():
    cap = CapacidadeTenant(personas_ligada=False, grupos_max=1, personas_por_grupo_max=1)
    r = _Reader(cap, grupos=5, personas=5)
    svc = CapacidadeService(r)
    await svc.verificar_novo_grupo(TENANT, is_mjv=False)
    await svc.verificar_personas_no_grupo(TENANT, GRUPO, 5, is_mjv=False)
    assert r.contou is False


async def test_mjv_ignora_os_tetos():
    r = _Reader(CapacidadeTenant(grupos_max=1, personas_por_grupo_max=1), grupos=5, personas=5)
    svc = CapacidadeService(r)
    await svc.verificar_novo_grupo(TENANT, is_mjv=True)
    await svc.verificar_personas_no_grupo(TENANT, GRUPO, 5, is_mjv=True)
    assert r.contou is False


@pytest.mark.parametrize("grupo_id", [None, ""])
async def test_sem_grupo_real_nao_ha_teto_por_grupo(grupo_id):
    r = _Reader(CapacidadeTenant(personas_por_grupo_max=1), personas=5)
    await CapacidadeService(r).verificar_personas_no_grupo(TENANT, grupo_id, 5, is_mjv=False)
    assert r.contou is False


# --- rotas ----------------------------------------------------------------------

class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return True

    async def customer_default_mjv(self, *_a):
        return None


class _GrupoServiceFake:
    def __init__(self):
        self.criou = False

    async def criar(self, **kw):
        self.criou = True
        return {"id": GRUPO, "label": kw["label"]}


class _TicketFake:
    def __init__(self):
        self.emitiu = False

    async def emitir(self, user_id, tenant_id, payload, *, user_name=None):
        self.emitiu = True
        return {"ticket": "t", "expires_in": 60}


class _OrquestracaoFake:
    def __init__(self):
        self.solicitou = False

    async def solicitar(self, **kw):
        self.solicitou = True
        return "job-1"


class _JobTicketsFake:
    def emitir(self, user_id, job_id):
        return {"ticket": "t", "expires_in": 60}


def _app(reader: _Reader):
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(rotas_grupos.router, prefix="/personas")
    app.include_router(rotas_orquestracao.router, prefix="/personas/orquestracao")
    app.include_router(rotas_personas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[deps.get_capacidade_service] = lambda: CapacidadeService(reader)
    fakes = {
        "grupos": _GrupoServiceFake(),
        "ticket": _TicketFake(),
        "orq": _OrquestracaoFake(),
    }
    app.dependency_overrides[deps.get_grupo_service] = lambda: fakes["grupos"]
    app.dependency_overrides[deps.get_gerar_direto_stream_service] = lambda: fakes["ticket"]
    app.dependency_overrides[deps.get_orquestracao_service] = lambda: fakes["orq"]
    app.dependency_overrides[deps.get_job_ticket_service] = _JobTicketsFake
    return app, fakes


def _client(app) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


GERACAO = {"quantidade": 5, "instrucoes": "x", "grupo_id": GRUPO}
LIMITE_GRUPOS = _Reader(CapacidadeTenant(grupos_max=2), grupos=2)
LIMITE_PERSONAS = _Reader(CapacidadeTenant(personas_por_grupo_max=3), personas=0)


async def test_post_grupos_acima_do_teto_responde_422_sem_gravar():
    app, fakes = _app(LIMITE_GRUPOS)
    async with _client(app) as c:
        r = await c.post("/personas/grupos", json={"label": "G", "tipo": "b2c"}, headers=HEADERS)
    assert r.status_code == 422
    assert r.json() == {
        "detail": {
            "code": "limite_capacidade",
            "message": "Este cliente atingiu o limite de 2 grupos de persona.",
            "recurso": "personas_grupos",
            "limite": 2,
            "em_uso": 2,
        }
    }
    assert fakes["grupos"].criou is False


async def test_post_grupos_abaixo_do_teto_cria():
    app, fakes = _app(_Reader(CapacidadeTenant(grupos_max=2), grupos=1))
    async with _client(app) as c:
        r = await c.post("/personas/grupos", json={"label": "G", "tipo": "b2c"}, headers=HEADERS)
    assert r.status_code == 201
    assert fakes["grupos"].criou is True


async def test_post_grupos_mjv_passa_do_teto():
    app, fakes = _app(LIMITE_GRUPOS)
    async with _client(app) as c:
        r = await c.post("/personas/grupos", json={"label": "G", "tipo": "b2c"}, headers=HEADERS_MJV)
    assert r.status_code == 201
    assert fakes["grupos"].criou is True


async def test_ticket_gerar_direto_acima_do_teto_responde_422_sem_emitir():
    app, fakes = _app(LIMITE_PERSONAS)
    async with _client(app) as c:
        r = await c.post("/personas/gerar-direto/ticket", json=GERACAO, headers=HEADERS)
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "limite_capacidade"
    assert r.json()["detail"]["recurso"] == "personas_por_grupo"
    assert fakes["ticket"].emitiu is False


async def test_ticket_gerar_direto_mjv_passa_do_teto():
    app, fakes = _app(LIMITE_PERSONAS)
    async with _client(app) as c:
        r = await c.post("/personas/gerar-direto/ticket", json=GERACAO, headers=HEADERS_MJV)
    assert r.status_code == 200
    assert fakes["ticket"].emitiu is True


async def test_orquestracao_acima_do_teto_responde_422_sem_disparar():
    app, fakes = _app(LIMITE_PERSONAS)
    async with _client(app) as c:
        r = await c.post("/personas/orquestracao", json=GERACAO, headers=HEADERS)
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "limite_capacidade"
    assert fakes["orq"].solicitou is False


async def test_orquestracao_dentro_do_teto_dispara():
    app, fakes = _app(LIMITE_PERSONAS)
    async with _client(app) as c:
        r = await c.post(
            "/personas/orquestracao", json={**GERACAO, "quantidade": 3}, headers=HEADERS
        )
    assert r.status_code == 202
    assert fakes["orq"].solicitou is True


@pytest.mark.parametrize("rota", ["/personas/gerar-direto", "/personas/gerar"])
async def test_geracao_sse_acima_do_teto_responde_422_antes_do_stream(rota):
    app, _ = _app(LIMITE_PERSONAS)
    async with _client(app) as c:
        r = await c.post(rota, json=GERACAO, headers=HEADERS)
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "limite_capacidade"


# --- pesquisas quali: domínio ---------------------------------------------------

def test_teto_de_pesquisas_e_lido():
    assert capacidade_de(None, {"pesquisas_quali_max": 4}).pesquisas_max == 4


@pytest.mark.parametrize(
    ("tools", "ligada"),
    [
        (None, True),
        ({}, True),
        ({"pesquisa_quali": True}, True),
        ({"pesquisa_quali": False}, False),
        # A quali mora dentro de Personas: Personas desligada desliga a quali.
        ({"personas_sinteticas": False}, False),
        ({"personas_sinteticas": False, "pesquisa_quali": True}, False),
    ],
)
def test_quali_ligada(tools, ligada):
    assert capacidade_de(tools, None).quali_ligada is ligada


# --- pesquisas quali: CapacidadeService -----------------------------------------

TETO_PESQUISAS = CapacidadeTenant(pesquisas_max=2)


async def test_pesquisa_abaixo_do_teto_passa():
    await CapacidadeService(_Reader(TETO_PESQUISAS, pesquisas=1)).verificar_nova_pesquisa(
        TENANT, is_mjv=False
    )


async def test_pesquisa_no_teto_recusa():
    with pytest.raises(LimiteCapacidadeAtingido) as exc:
        await CapacidadeService(_Reader(TETO_PESQUISAS, pesquisas=2)).verificar_nova_pesquisa(
            TENANT, is_mjv=False
        )
    assert (exc.value.recurso, exc.value.limite, exc.value.em_uso) == ("pesquisas_quali", 2, 2)
    assert str(exc.value) == "Este cliente atingiu o limite de 2 pesquisas quali."


async def test_inicio_no_teto_recusa():
    with pytest.raises(LimiteCapacidadeAtingido):
        await CapacidadeService(_Reader(TETO_PESQUISAS, pesquisas=2)).verificar_inicio_pesquisa(
            TENANT, "p1", is_mjv=False
        )


async def test_inicio_de_lote_ja_contado_nao_consome_outra_vaga():
    """Grupo B de um clique cujo grupo A já começou: o clique já ocupa a vaga."""
    r = _Reader(TETO_PESQUISAS, pesquisas=2, lote_contado=True)
    await CapacidadeService(r).verificar_inicio_pesquisa(TENANT, "p1", is_mjv=False)
    assert r.contou is False


@pytest.mark.parametrize(
    "cap",
    [
        SEM_LIMITES,
        CapacidadeTenant(quali_ligada=False, pesquisas_max=1),
    ],
    ids=["sem_teto", "quali_desligada"],
)
async def test_pesquisa_sem_teto_ou_quali_desligada_nem_conta(cap):
    r = _Reader(cap, pesquisas=999)
    svc = CapacidadeService(r)
    await svc.verificar_nova_pesquisa(TENANT, is_mjv=False)
    await svc.verificar_inicio_pesquisa(TENANT, "p1", is_mjv=False)
    assert r.contou is False


async def test_mjv_ignora_o_teto_de_pesquisas():
    r = _Reader(CapacidadeTenant(pesquisas_max=1), pesquisas=5)
    svc = CapacidadeService(r)
    await svc.verificar_nova_pesquisa(TENANT, is_mjv=True)
    await svc.verificar_inicio_pesquisa(TENANT, "p1", is_mjv=True)
    assert r.contou is False


# --- pesquisas quali: rotas -----------------------------------------------------

LOTE = "55555555-5555-5555-5555-555555555555"
PESQUISA = "66666666-6666-6666-6666-666666666666"
LIMITE_PESQUISAS = _Reader(CapacidadeTenant(pesquisas_max=1), pesquisas=1)
QUESTIONARIO = {"blocos": [{"titulo_bloco": "B", "perguntas": ["P?"]}]}


class _EntrevistasIntocadas:
    """Qualquer uso denuncia que a rota passou da verificação."""

    def __getattr__(self, nome):
        raise AssertionError(f"a rota chegou ao serviço ({nome}) apesar do teto")


def _app_pesquisas(reader: _Reader, redis_fake: FakeRedisSetup):
    app = FastAPI()
    register_error_handlers(app)
    app.include_router(rotas_pesquisas.router, prefix="/personas")
    app.include_router(rotas_entrevistas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[deps.get_capacidade_service] = lambda: CapacidadeService(reader)
    app.dependency_overrides[deps.get_pesquisa_setup_store] = lambda: PesquisaSetupStore(
        redis_fake, ttl_seconds=60
    )
    app.dependency_overrides[deps.get_entrevista_service] = _EntrevistasIntocadas
    app.dependency_overrides[deps.get_sintese_service] = _EntrevistasIntocadas
    app.dependency_overrides[deps.get_llm] = lambda: None
    return app


async def test_lote_acima_do_teto_responde_422_sem_cunhar():
    redis_fake = FakeRedisSetup()
    async with _client(_app_pesquisas(LIMITE_PESQUISAS, redis_fake)) as c:
        r = await c.post("/personas/pesquisas/lote", json={}, headers=HEADERS)
    assert r.status_code == 422
    assert r.json()["detail"] == {
        "code": "limite_capacidade",
        "message": "Este cliente atingiu o limite de 1 pesquisas quali.",
        "recurso": "pesquisas_quali",
        "limite": 1,
        "em_uso": 1,
    }
    assert redis_fake.store == {}


async def test_lote_dentro_do_teto_cunha_e_registra_para_o_tenant():
    redis_fake = FakeRedisSetup()
    async with _client(_app_pesquisas(_Reader(), redis_fake)) as c:
        r = await c.post("/personas/pesquisas/lote", json={}, headers=HEADERS)
    assert r.status_code == 200
    assert redis_fake.store[chave_lote(r.json()["lote_id"])] == TENANT


async def test_lote_valido_do_tenant_e_reaproveitado():
    redis_fake = FakeRedisSetup()
    redis_fake.store[chave_lote(LOTE)] = TENANT
    async with _client(_app_pesquisas(_Reader(), redis_fake)) as c:
        r = await c.post("/personas/pesquisas/lote", json={"lote_id": LOTE}, headers=HEADERS)
    assert r.json() == {"lote_id": LOTE}


async def test_lote_com_pesquisa_iniciada_nao_e_reaproveitado():
    """Senão pesquisas novas entrariam no lote de uma já feita, sem consumir vaga."""
    redis_fake = FakeRedisSetup()
    redis_fake.store[chave_lote(LOTE)] = TENANT
    async with _client(_app_pesquisas(_Reader(lote_contado=True), redis_fake)) as c:
        r = await c.post("/personas/pesquisas/lote", json={"lote_id": LOTE}, headers=HEADERS)
    assert r.json()["lote_id"] != LOTE


async def test_lote_de_outro_tenant_nao_e_reaproveitado():
    redis_fake = FakeRedisSetup()
    redis_fake.store[chave_lote(LOTE)] = "outro-tenant"
    async with _client(_app_pesquisas(_Reader(), redis_fake)) as c:
        r = await c.post("/personas/pesquisas/lote", json={"lote_id": LOTE}, headers=HEADERS)
    assert r.json()["lote_id"] != LOTE


async def test_lote_mjv_passa_do_teto():
    async with _client(_app_pesquisas(LIMITE_PESQUISAS, FakeRedisSetup())) as c:
        r = await c.post("/personas/pesquisas/lote", json={}, headers=HEADERS_MJV)
    assert r.status_code == 200


@pytest.mark.parametrize("rota", ["/personas/entrevistas/v2/iniciar", "/personas/entrevistas/v2/gerar"])
async def test_inicio_v2_acima_do_teto_responde_422_antes_de_adotar(rota):
    redis_fake = FakeRedisSetup()
    redis_fake.store[chave(PESQUISA)] = TENANT
    async with _client(_app_pesquisas(LIMITE_PESQUISAS, redis_fake)) as c:
        r = await c.post(
            rota, json={"questionario": QUESTIONARIO, "pesquisa_id": PESQUISA}, headers=HEADERS
        )
    assert r.status_code == 422
    assert r.json()["detail"]["recurso"] == "pesquisas_quali"
    # A chave de setup segue livre: a recusa veio antes do CAS de adoção.
    assert redis_fake.store[chave(PESQUISA)] == TENANT


async def test_inicio_legado_acima_do_teto_responde_422():
    async with _client(_app_pesquisas(LIMITE_PESQUISAS, FakeRedisSetup())) as c:
        r = await c.post(
            "/personas/entrevistas/iniciar",
            files={"arquivo": ("roteiro.txt", b"P?", "text/plain")},
            headers=HEADERS,
        )
    assert r.status_code == 422
    assert r.json()["detail"]["recurso"] == "pesquisas_quali"
