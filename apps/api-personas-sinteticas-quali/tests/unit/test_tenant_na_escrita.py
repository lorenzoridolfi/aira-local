"""O tenant do request chega até a escrita de persona e de preview.

Cada rota que cria persona já resolvia o tenant efetivo — e o usava só no escopo
de consumo. Estes testes fixam o contrato que faltava: o mesmo tenant desce por
rota → serviço → worker → `Persona`. Os fakes capturam o que chegou; nenhum
banco é tocado (a gravação de verdade é `tests/integration/test_tenant_na_escrita_pg.py`).

`TENANT` é diferente de `DEV_TENANT_ID` de propósito: com o tenant constante como
valor esperado, a versão defeituosa do código passaria verde.
"""

import json
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.http.routes import personas as rotas_personas
from personas_sinteticas_quali.adapters.persistence.mappers import persona_to_orm
from personas_sinteticas_quali.adapters.persistence.models import DEV_TENANT_ID
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.persona_generation import (
    PersonaGenerationService,
)
from personas_sinteticas_quali.application.persona_service import PersonaService
from personas_sinteticas_quali.application.preview_service import PreviewService
from personas_sinteticas_quali.domain import Persona
from personas_sinteticas_quali import dependencies as deps

TENANT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
USER = "22222222-2222-2222-2222-222222222222"
HEADERS = {"x-user-sub": USER, "x-tenant-id": TENANT}


class _DirectoryVazio:
    """UserDirectory que nunca é consultado (o usuário do teste não é MJV)."""

    async def mjv_atribuido(self, *_a):
        return False

    async def customer_default_mjv(self, *_a):
        return None


# --- Fakes de captura ---------------------------------------------------------

class _PersonaServiceFake:
    def __init__(self):
        self.salvou_com = None

    async def salvar(self, nome, dados, user_id=None, tenant_id=None):
        self.salvou_com = {"user_id": user_id, "tenant_id": tenant_id}
        return {"id": "p1", "nome": nome, "criado_em": "2026-09-01T00:00:00"}


class _PreviewServiceFake:
    def __init__(self):
        self.gerou_com = None

    async def gerar_preview(self, quantidade, instrucoes, **kw):
        self.gerou_com = kw
        return [{"nome_completo": "Ana"}]


class _GenServiceFake:
    """Captura os kwargs de cada entrada SSE e devolve um stream vazio."""

    def __init__(self):
        self.chamadas = {}

    def _vazio(self):
        async def _gen():
            if False:  # pragma: no cover - generator sem eventos
                yield ""
        return _gen()

    def gerar_personas_sse(self, quantidade, instrucoes, **kw):
        self.chamadas["gerar"] = kw
        return self._vazio()

    def gerar_direto_sse(self, quantidade, instrucoes, **kw):
        self.chamadas["gerar_direto"] = kw
        return self._vazio()

    def confirmar_preview_sse(self, user_id=None, **kw):
        self.chamadas["confirmar_preview"] = kw
        return self._vazio()


def _app(*, persona_svc=None, preview_svc=None, gen_svc=None) -> FastAPI:
    app = FastAPI()
    app.include_router(rotas_personas.router, prefix="/personas")
    app.dependency_overrides[auth.get_user_directory] = _DirectoryVazio
    app.dependency_overrides[deps.get_llm] = lambda: SimpleNamespace(model="fake")
    if persona_svc is not None:
        app.dependency_overrides[deps.get_persona_service] = lambda: persona_svc
    if preview_svc is not None:
        app.dependency_overrides[deps.get_preview_service] = lambda: preview_svc
    if gen_svc is not None:
        app.dependency_overrides[deps.get_persona_generation_service] = lambda: gen_svc
    return app


def _client(app) -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


# --- C1: POST /personas -------------------------------------------------------

async def test_post_personas_repassa_o_tenant_do_request():
    svc = _PersonaServiceFake()
    async with _client(_app(persona_svc=svc)) as c:
        r = await c.post(
            "/personas", json={"nome": "Ana", "dados": {}}, headers=HEADERS
        )

    assert r.status_code == 200
    assert svc.salvou_com == {"user_id": USER, "tenant_id": TENANT}


async def test_post_personas_sem_identidade_nao_grava():
    """Sem headers a auth responde 401 — a escrita nem é alcançada."""
    svc = _PersonaServiceFake()
    async with _client(_app(persona_svc=svc)) as c:
        r = await c.post("/personas", json={"nome": "Ana", "dados": {}})

    assert r.status_code == 401
    assert svc.salvou_com is None


# --- C6: POST /personas/gerar-preview ----------------------------------------

async def test_gerar_preview_repassa_o_tenant_do_request():
    svc = _PreviewServiceFake()
    async with _client(_app(preview_svc=svc)) as c:
        r = await c.post(
            "/personas/gerar-preview",
            json={"quantidade": 1, "instrucoes": "i"},
            headers=HEADERS,
        )

    assert r.status_code == 200
    assert svc.gerou_com["tenant_id"] == TENANT
    assert svc.gerou_com["user_id"] == USER


# --- C2/C3/C5: as três entradas SSE ------------------------------------------

@pytest.fixture
def _settings_hermeticas(monkeypatch):
    """As rotas SSE leem o heartbeat do `get_settings()`; sem isto ele montaria o
    Settings do ambiente (mesmo padrão de `test_routes_orquestracao_stream.py`)."""
    from personas_sinteticas_quali.config import Settings

    monkeypatch.setattr(
        rotas_personas,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            database_url="postgresql://u:p@h/db",
            api_app_internal_url="http://api-app.test:3001",
        ),
    )


@pytest.mark.parametrize(
    "rota, corpo, chave",
    [
        ("/personas/gerar", {"quantidade": 1, "instrucoes": "i"}, "gerar"),
        ("/personas/gerar-direto", {"quantidade": 1, "instrucoes": "i"}, "gerar_direto"),
        ("/personas/confirmar-preview", None, "confirmar_preview"),
    ],
)
async def test_rotas_sse_repassam_o_tenant_do_request(rota, corpo, chave, _settings_hermeticas):
    gen = _GenServiceFake()
    async with _client(_app(gen_svc=gen)) as c:
        r = await c.post(rota, json=corpo, headers=HEADERS)

    assert r.status_code == 200
    assert gen.chamadas[chave]["tenant_id"] == TENANT
    assert gen.chamadas[chave]["tenant_id"] != DEV_TENANT_ID


# --- Serviços: o tenant chega ao objeto de domínio ----------------------------

class _RepoCaptura:
    def __init__(self):
        self.criadas = []
        self.inseridas = []
        self.salvou_preview_com = None

    async def criar(self, persona):
        self.criadas.append(persona)
        return persona

    async def inserir(self, persona):
        self.inseridas.append(persona)

    async def salvar(self, perfis, **kw):
        self.salvou_preview_com = kw


class _UowFake:
    def __init__(self, repo):
        self.personas = repo
        self.previews = repo

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    async def commit(self):
        return None


async def test_persona_service_salvar_carrega_o_tenant_para_o_dominio():
    repo = _RepoCaptura()
    svc = PersonaService(_UowFake(repo))

    await svc.salvar("Ana", {}, USER, TENANT)

    assert repo.criadas[0].tenant_id == TENANT
    assert repo.criadas[0].user_id == USER


async def test_preview_service_repassa_o_tenant_ao_repositorio(monkeypatch):
    repo = _RepoCaptura()
    svc = PreviewService(_UowFake(repo))

    async def _perfis(self, quantidade, **kw):
        return [{"nome_completo": "Ana"}]

    monkeypatch.setattr(
        "personas_sinteticas_quali.application.geracao.GeradorPersonas."
        "_gerar_perfis_basicos",
        _perfis,
    )

    await svc.gerar_preview(
        1, "i", llm=SimpleNamespace(model="fake"), user_id=USER, tenant_id=TENANT
    )

    assert repo.salvou_preview_com["tenant_id"] == TENANT


# --- C7: o callback da lambda delega a resolução ao repositório ---------------

class _JobStoreFake:
    def __init__(self):
        self.persistido = False

    async def buscar_status(self, job_id):
        return {
            "status": "concluido",
            "grupo": "G",
            "grupo_id": None,
            "user_id": USER,
            "personas": [],
        }

    async def personas_concluidas(self, job_id):
        return [{"perfil_basico": {"nome_completo": "Ana"}}]

    async def marcar_persistido(self, job_id):
        self.persistido = True


async def test_orquestracao_persistir_deixa_o_tenant_para_o_repositorio():
    """Sem request, o tenant fica `None` e o repositório resolve pelo dono.

    O contrato que importa é que NADA preenche o tenant constante no caminho —
    o `None` aqui é o gatilho da resolução por `public.users`, e uma persona com
    `tenant_id` preenchido com `DEV_TENANT_ID` neste ponto seria o defeito de volta.
    """
    repo = _RepoCaptura()
    svc = OrquestracaoService(object(), _JobStoreFake(), lambda: _UowFake(repo))

    total = await svc.persistir("job-1")

    assert total == 1
    assert repo.inseridas[0].tenant_id is None
    assert repo.inseridas[0].user_id == USER


# --- O mapper não inventa mais tenant ----------------------------------------

def test_mapper_de_persona_nao_injeta_o_tenant_constante():
    """`persona_to_orm` é tradução pura: sem tenant entra, sem tenant sai.

    Era aqui que o `or DEV_TENANT_ID` transformava omissão em gravação no balde
    errado, longe de qualquer teste de rota.
    """
    row = persona_to_orm(Persona(id="p1", nome="Ana", user_id=USER, tenant_id=None))

    assert row.tenant_id is None

    row_com_tenant = persona_to_orm(
        Persona(id="p2", nome="Ana", user_id=USER, tenant_id=TENANT)
    )
    assert row_com_tenant.tenant_id == TENANT


# --- O elo que faltava: rota → serviço → worker → objeto Persona --------------

class _ServicoQueCapturaOWorker(PersonaGenerationService):
    """Troca o worker por um dublê que só registra os kwargs recebidos."""

    def __init__(self):
        super().__init__(lambda: _UowFake(_RepoCaptura()), concurrency=2)
        self.recebido = []

    async def _worker_persona(self, i, perfil, total, instrucoes, llm, grupo_final,
                              user_id, queue, **kw):
        self.recebido.append(kw)
        await queue.put({"_interno": True, "tipo": "resultado", "id": f"p{i}", "nome": "Ana"})
        # Sentinela: `_drenar_sequencial` bloqueia na fila até receber `None`.
        await queue.put(None)


@pytest.mark.parametrize("metodo", ["gerar_personas_sse", "gerar_direto_sse"])
async def test_tenant_desce_do_servico_ate_o_worker(monkeypatch, metodo):
    """Sem isto, remover o `tenant_id` da assinatura do worker passa despercebido.

    O teste de rota não cobre este elo: lá o serviço é um fake que aceita
    qualquer kwarg.
    """
    svc = _ServicoQueCapturaOWorker()

    async def _perfis(self, quantidade, **kw):
        return [{"nome_completo": "Ana"}]

    monkeypatch.setattr(
        "personas_sinteticas_quali.application.geracao.GeradorPersonas."
        "_gerar_perfis_basicos",
        _perfis,
    )

    agen = getattr(svc, metodo)(
        1, "instrucoes", llm=SimpleNamespace(model="fake"), user_id=USER, tenant_id=TENANT
    )
    async for _ in agen:
        pass

    assert svc.recebido, "o worker não chegou a ser chamado"
    assert svc.recebido[0]["tenant_id"] == TENANT


class _CamadaFake:
    """Dublê da camada de geração — nenhuma chamada de LLM sai daqui."""

    model = "fake"

    def perfil_voz(self, **kw):
        return {"tom": "neutro"}

    async def criar_narrativa(self, perfil):
        return {"descricao": "d", "arco_na_categoria": []}

    async def gerar_personalidade_e_axiomas(self, perfil, big_five):
        return {"personalidade": {}, "axiomas": {}}

    async def gerar_conhecimento_e_ignorancia(self, perfil):
        return {"conhecimento": {}, "mapa_ignorancia": {}}

    async def gerar_ancoras_e_hierarquia_midia(self, perfil):
        return {"ancoras": {}, "hierarquia_midia": {}}

    async def gerar_resumo_persona(self, perfil, identity_core, enriquecimento):
        return {"resumo": "r"}

    def gerar_prompt_simulacao(self, perfil, enriquecimento, **kw):
        return "prompt"


async def test_worker_grava_o_tenant_no_objeto_persistido(monkeypatch):
    """O worker real (camada fakeada) monta a `Persona` COM o tenant recebido.

    É o último elo: o repositório só pode gravar o tenant certo se ele chegar
    dentro do objeto de domínio.
    """
    import asyncio

    monkeypatch.setattr(
        "personas_sinteticas_quali.application.persona_generation.make_camada",
        lambda llm: _CamadaFake(),
    )

    repo = _RepoCaptura()
    svc = PersonaGenerationService(lambda: _UowFake(repo), concurrency=1)

    await svc._worker_persona(
        0,
        {"nome_completo": "Ana", "idade": 30},
        1,
        "instrucoes",
        SimpleNamespace(model="fake"),
        "Grupo X",
        USER,
        asyncio.Queue(),
        tenant_id=TENANT,
    )

    assert repo.inseridas, "a persona não chegou ao repositório"
    persona = repo.inseridas[0]
    assert persona.tenant_id == TENANT
    assert persona.tenant_id != DEV_TENANT_ID
