"""`/entrevistas/v2/gerar` de ponta a ponta na borda HTTP, com o id da pesquisa.

Sobe o router real e roda o stream inteiro. Fecha o laço que os testes de
unidade abrem em pedaços: o id registrado vira mesmo a PK **e** o
`correlation_id`, e no fim do stream a chave já não existe.

Sem banco e sem Redis — UoW em memória e o Redis dublê dos outros testes.
"""

import asyncio
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import entrevistas
from personas_sinteticas_quali.adapters.messaging.pesquisa_setup_store import (
    PesquisaSetupStore,
    chave,
)
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_INTERVIEW_PERSONA,
    OP_QUALI_SYNTHESIS_BLOCK,
    OP_QUALI_SYNTHESIS_OVERALL,
    OP_QUALI_SYNTHESIS_QUESTION,
)
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.dependencies import (
    get_entrevista_service,
    get_llm,
    get_pesquisa_setup_store,
    get_sintese_service,
)
from tests.fakes import FakeRedisSetup, SpyUsageLLMClient
from tests.unit.test_cobertura_usage_quali import (
    BLOCOS_E_RESPOSTAS,
    RESPOSTA_LLM,
    _FakeUoW,
    _estrutura_de,
    _persona,
)

TENANT = "11111111-1111-1111-1111-111111111111"
USER = "22222222-2222-2222-2222-222222222222"
PESQUISA = "44444444-4444-4444-4444-444444444444"
TTL = 604800

HEADERS = {"x-user-sub": USER, "x-tenant-id": TENANT}

BODY = {
    "nome": "Pesquisa X",
    "objetivo": "Entender hábitos",
    "questionario": {"blocos": [{"titulo_bloco": "Aquecimento", "perguntas": ["P1"]}]},
    "persona_ids": [],
}


class _DirectoryVazio:
    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


def _app(redis_fake: FakeRedisSetup, spy: SpyUsageLLMClient) -> tuple[FastAPI, _FakeUoW]:
    uow = _FakeUoW([_persona(0)], BLOCOS_E_RESPOSTAS)
    app = FastAPI()
    app.include_router(entrevistas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[get_llm] = lambda: spy
    app.dependency_overrides[get_entrevista_service] = lambda: EntrevistaService(
        uow, lambda: uow, max_workers=2
    )
    app.dependency_overrides[get_sintese_service] = lambda: SinteseService(lambda: uow)
    app.dependency_overrides[get_pesquisa_setup_store] = lambda: PesquisaSetupStore(
        redis_fake, ttl_seconds=TTL
    )
    return app, uow


@pytest.fixture(autouse=True)
def _settings_hermeticas(monkeypatch):
    """A rota lê o heartbeat do `get_settings()`; sem isto ele montaria o Settings
    do ambiente (mesmo padrão de `test_routes_orquestracao_stream.py`)."""
    from personas_sinteticas_quali.config import Settings

    monkeypatch.setattr(
        entrevistas,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            database_url="postgresql://u:p@h/db",
            api_app_internal_url="http://api-app.test:3001",
        ),
    )


@pytest.fixture
def redis_fake() -> FakeRedisSetup:
    return FakeRedisSetup()


@pytest.fixture
def spy() -> SpyUsageLLMClient:
    return SpyUsageLLMClient(
        on_chat=lambda _m: RESPOSTA_LLM,
        on_structured=lambda _m, modelo: _estrutura_de(modelo),
    )


async def _gerar(app: FastAPI, body: dict):
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        return await c.post("/personas/entrevistas/v2/gerar", json=body, headers=HEADERS)


async def test_id_registrado_vira_a_pk_e_o_correlation_id_e_a_chave_some(
    redis_fake, spy
):
    """O caminho que a feature existe para criar, do começo ao fim."""
    app, uow = _app(redis_fake, spy)
    store = PesquisaSetupStore(redis_fake, ttl_seconds=TTL)
    await store.registrar(PESQUISA, TENANT)

    r = await _gerar(app, {**BODY, "pesquisa_id": PESQUISA})

    assert r.status_code == 200
    assert uow.entrevistas.criadas[0].id == PESQUISA
    assert set(spy.correlation_ids) == {PESQUISA}
    assert set(spy.operations) == {
        OP_QUALI_INTERVIEW_PERSONA,
        OP_QUALI_SYNTHESIS_BLOCK,
        OP_QUALI_SYNTHESIS_QUESTION,
        OP_QUALI_SYNTHESIS_OVERALL,
    }
    # RN-020: a chave morre no fim da pesquisa, sem esperar TTL nenhum.
    assert chave(PESQUISA) not in redis_fake.store


async def test_id_nao_registrado_nao_impede_a_pesquisa(redis_fake, spy):
    """RN-009: rejeição é degradação de auditoria, não erro para o usuário."""
    app, uow = _app(redis_fake, spy)

    r = await _gerar(app, {**BODY, "pesquisa_id": PESQUISA})

    assert r.status_code == 200
    assert uow.entrevistas.criadas[0].id != PESQUISA
    assert len(set(spy.correlation_ids)) == 1  # um id só, ainda que não o do body


async def test_front_antigo_sem_pesquisa_id_continua_funcionando(redis_fake, spy):
    app, uow = _app(redis_fake, spy)

    r = await _gerar(app, BODY)

    assert r.status_code == 200
    assert uow.entrevistas.criadas[0].id


async def test_redis_fora_do_ar_nao_derruba_a_pesquisa(spy):
    app, uow = _app(FakeRedisSetup(falha=True), spy)

    r = await _gerar(app, {**BODY, "pesquisa_id": PESQUISA})

    assert r.status_code == 200
    assert uow.entrevistas.criadas[0].id != PESQUISA


class _LLMLento(SpyUsageLLMClient):
    """A entrevista da persona demora mais que o heartbeat — o caso real que o
    ALB cortava aos 60s com o stream mudo."""

    async def chat(self, messages, **kw) -> str:
        await asyncio.sleep(0.3)
        return await super().chat(messages, **kw)


async def test_stream_emite_ping_enquanto_o_llm_nao_responde(redis_fake, monkeypatch):
    """Sem `: ping` no idle, o ALB (idle timeout 60s) derrubava o `/v2/gerar` no
    meio da entrevista da persona e a síntese nunca rodava."""
    monkeypatch.setattr(
        entrevistas, "get_settings", lambda: SimpleNamespace(sse_heartbeat_interval_seconds=0.05)
    )
    lento = _LLMLento(
        on_chat=lambda _m: RESPOSTA_LLM,
        on_structured=lambda _m, modelo: _estrutura_de(modelo),
    )
    app, _uow = _app(redis_fake, lento)

    r = await _gerar(app, BODY)

    assert r.status_code == 200
    assert ": ping" in r.text
    # O ping não interrompe o fluxo: a pesquisa segue até a síntese geral.
    assert OP_QUALI_SYNTHESIS_OVERALL in lento.operations


async def test_loga_de_onde_veio_o_tenant(redis_fake, spy, caplog):
    """Sem `x-customer-id` o MJV cai no tenant de origem — o log tem de mostrar
    isso, porque é a diferença entre o ambiente local e o deployado."""
    app, _uow = _app(redis_fake, spy)

    with caplog.at_level("INFO", logger=entrevistas.logger.name):
        await _gerar(app, BODY)

    msg = next(r.getMessage() for r in caplog.records if "entrevista_escopo" in r.getMessage())
    assert "rota=v2/gerar" in msg
    assert f"user_id={USER}" in msg
    assert "x_customer_id=AUSENTE" in msg
    assert f"tenant_resolvido={TENANT}" in msg


async def test_gerar_aceita_foco_introducao_e_guia_e_a_persona_ve_o_material(
    redis_fake, spy
):
    """PC-03: o contrato novo do `/v2/gerar` — foco, introdução e guia opcionais."""
    app, uow = _app(redis_fake, spy)

    r = await _gerar(app, {
        **BODY,
        "foco": "percepcao_marca",
        "introducao": "A marca Mercadinho quer ser o banco do bairro.",
        "guia": {"perguntas_pesquisa": ["Como o bairro enxerga a marca?"]},
    })

    assert r.status_code == 200
    criada = uow.entrevistas.criadas[0]
    assert criada.foco == "percepcao_marca"
    assert criada.introducao == "A marca Mercadinho quer ser o banco do bairro."
    assert criada.guia == {"perguntas_pesquisa": ["Como o bairro enxerga a marca?"]}
    entrevista = spy.chat_calls[0][-1]["content"]
    assert "Foco da pesquisa: Percepção de Marca (Brand Perception)" in entrevista
    assert "MATERIAL APRESENTADO" in entrevista
    assert "Como o bairro enxerga a marca?" in entrevista


async def test_gerar_com_foco_desconhecido_nao_e_422(redis_fake, spy):
    app, _uow = _app(redis_fake, spy)

    r = await _gerar(app, {**BODY, "foco": "algo que não é chave"})

    assert r.status_code == 200
    assert "Foco da pesquisa: algo que não é chave" in spy.chat_calls[0][-1]["content"]
