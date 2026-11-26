"""E2E das rotas de orquestração/interno (fakes de fila/job-store + persistir PG)."""

import pytest
from httpx import ASGITransport, AsyncClient
from redis.exceptions import RedisError

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.config import Settings
from personas_sinteticas_quali.main import create_app

pytestmark = pytest.mark.pg


class _FakeQueue:
    def __init__(self):
        self.enviados = []

    async def enviar(self, payload):
        self.enviados.append(payload)


class _FakeJobStore:
    def __init__(self, status=None, concluidas=None, raise_on_status=False):
        self._status = status
        self._concluidas = concluidas or []
        self._raise = raise_on_status
        self.persistido = False

    async def buscar_status(self, job_id):
        if self._raise:
            raise RedisError("down")
        return self._status

    async def personas_concluidas(self, job_id):
        return self._concluidas

    async def marcar_persistido(self, job_id):
        self.persistido = True


def _app(sessionmaker_, user_id, queue, job_store, *, token="s3cr3t"):
    application = create_app()

    def uow_factory():
        return SQLAlchemyUnitOfWork(sessionmaker_)

    application.dependency_overrides[auth.get_current_user_id] = lambda: user_id
    application.dependency_overrides[deps.get_orquestracao_service] = (
        lambda: OrquestracaoService(queue, job_store, uow_factory)
    )
    # verify_internal_token usa get_settings() do módulo auth (patchado nos testes)
    application.state._token_settings = Settings(
        _env_file=None, database_url="postgresql://u:p@h/db", internal_orchestration_token=token
    )
    return application


def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def test_solicitar_202(sessionmaker_, user_id):
    q = _FakeQueue()
    app = _app(sessionmaker_, user_id, q, _FakeJobStore())
    async with _client(app) as c:
        r = await c.post("/personas/orquestracao/", json={"quantidade": 3, "instrucoes": "i"})
    assert r.status_code == 202 and r.json()["job_id"]
    assert q.enviados[0]["quantidade"] == 3


async def test_solicitar_400_quantidade(sessionmaker_, user_id):
    app = _app(sessionmaker_, user_id, _FakeQueue(), _FakeJobStore())
    async with _client(app) as c:
        r = await c.post("/personas/orquestracao/", json={"quantidade": 99, "instrucoes": "i"})
    assert r.status_code == 400


async def test_status_200_404_502(sessionmaker_, user_id):
    app_ok = _app(sessionmaker_, user_id, _FakeQueue(), _FakeJobStore(status={"status": "processando", "job_id": "j1"}))
    async with _client(app_ok) as c:
        assert (await c.get("/personas/orquestracao/j1/status")).status_code == 200

    app_404 = _app(sessionmaker_, user_id, _FakeQueue(), _FakeJobStore(status=None))
    async with _client(app_404) as c:
        assert (await c.get("/personas/orquestracao/j1/status")).status_code == 404

    app_502 = _app(sessionmaker_, user_id, _FakeQueue(), _FakeJobStore(raise_on_status=True))
    async with _client(app_502) as c:
        assert (await c.get("/personas/orquestracao/j1/status")).status_code == 502


async def test_interno_persiste_204(sessionmaker_, user_id, monkeypatch):
    js = _FakeJobStore(
        status={"status": "processando", "user_id": user_id, "grupo": None, "grupo_id": None},
        concluidas=[{"perfil_basico": {"nome_completo": "Bob"}, "x": 1}],
    )
    app = _app(sessionmaker_, user_id, _FakeQueue(), js)
    monkeypatch.setattr(auth, "get_settings", lambda: app.state._token_settings)
    async with _client(app) as c:
        r = await c.post("/personas/interno/orquestracao/j1/concluido",
                         headers={"x-internal-token": "s3cr3t"})
    assert r.status_code == 204
    assert js.persistido is True
    async with SQLAlchemyUnitOfWork(sessionmaker_) as u:
        personas = await u.personas.listar(user_id)
        assert len(personas) == 1 and personas[0].nome == "Bob"


async def test_interno_401_sem_token(sessionmaker_, user_id, monkeypatch):
    app = _app(sessionmaker_, user_id, _FakeQueue(), _FakeJobStore())
    monkeypatch.setattr(auth, "get_settings", lambda: app.state._token_settings)
    async with _client(app) as c:
        r = await c.post("/personas/interno/orquestracao/j1/concluido")
    assert r.status_code == 401


async def test_interno_idempotente_persistido(sessionmaker_, user_id, monkeypatch):
    js = _FakeJobStore(status={"status": "persistido"})
    app = _app(sessionmaker_, user_id, _FakeQueue(), js)
    monkeypatch.setattr(auth, "get_settings", lambda: app.state._token_settings)
    async with _client(app) as c:
        r = await c.post("/personas/interno/orquestracao/j1/concluido",
                         headers={"x-internal-token": "s3cr3t"})
    assert r.status_code == 204
