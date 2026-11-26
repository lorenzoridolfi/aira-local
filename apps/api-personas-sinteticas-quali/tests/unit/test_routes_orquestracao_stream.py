"""Rotas de orquestração: POST com ticket e SSE do job (ROLL-07/08/10).

Sem `pytest.mark.pg`: nenhuma destas rotas toca Postgres (a persistência é do
callback interno, coberto em tests/integration). Manter fora do marcador `pg` é
o que garante que estes casos rodem no gate default.
"""

import json

import pytest
from httpx import ASGITransport, AsyncClient
from redis.exceptions import RedisError

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.application.job_ticket_service import JobTicketService
from personas_sinteticas_quali.application.orquestracao_service import OrquestracaoService
from personas_sinteticas_quali.application.orquestracao_stream_service import (
    OrquestracaoStreamService,
)
from personas_sinteticas_quali.domain.errors import FalhaAoPublicar, FilaNaoConfigurada
from personas_sinteticas_quali.main import create_app

SECRET = "segredo-de-teste-com-32-bytes-ou-mais"
USER = "user-1"


@pytest.fixture(autouse=True)
def _settings_hermeticas(monkeypatch):
    """Hermético: o `.env` do checkout aponta AWS_SECRET_ARN para o LocalStack, e
    o `get_settings()` que a rota usa para o heartbeat iria à rede (mesmo padrão
    de `tests/unit/test_database.py`)."""
    from personas_sinteticas_quali.adapters.http.routes import orquestracao as rota
    from personas_sinteticas_quali.config import Settings

    monkeypatch.setattr(
        rota,
        "get_settings",
        lambda: Settings(
            _env_file=None,
            database_url="postgresql://u:p@h/db",
            api_app_internal_url="http://api-app.test:3001",
        ),
    )


class _FakeQueue:
    def __init__(self, erro=None):
        self.enviados = []
        self._erro = erro

    async def enviar(self, payload):
        if self._erro is not None:
            raise self._erro
        self.enviados.append(payload)


class _FakeJobStore:
    def __init__(self, snapshots=None, raise_on_status=False):
        self._snapshots = snapshots if snapshots is not None else [None]
        self._raise = raise_on_status
        self.chamadas = 0

    async def buscar_status(self, job_id):
        if self._raise:
            raise RedisError("down")
        self.chamadas += 1
        return self._snapshots[min(self.chamadas - 1, len(self._snapshots) - 1)]

    async def personas_concluidas(self, job_id):
        return []

    async def marcar_persistido(self, job_id):
        pass


def _app(queue=None, job_store=None, ttl=1800):
    application = create_app()
    queue = queue or _FakeQueue()
    job_store = job_store or _FakeJobStore()

    def _uow_factory():  # nunca usado por estas rotas
        raise AssertionError("estas rotas não deveriam abrir UnitOfWork")

    application.dependency_overrides[auth.get_current_user_id] = lambda: USER
    application.dependency_overrides[deps.get_orquestracao_service] = (
        lambda: OrquestracaoService(queue, job_store, _uow_factory)
    )
    application.dependency_overrides[deps.get_job_ticket_service] = (
        lambda: JobTicketService(ticket_secret=SECRET, ticket_ttl=ttl)
    )
    application.dependency_overrides[deps.get_orquestracao_stream_service] = (
        lambda: OrquestracaoStreamService(job_store, poll_seconds=0)
    )
    return application


def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def _meta(status, total, pendentes, personas):
    return {
        "status": status,
        "total_personas": str(total),
        "pendentes": str(pendentes),
        "job_id": "j1",
        "personas": personas,
    }


def _eventos(texto):
    return [
        json.loads(bloco[len("data: ") :])
        for bloco in texto.split("\n\n")
        if bloco.startswith("data: ")
    ]


# --- POST --------------------------------------------------------------------

async def test_post_devolve_job_id_e_ticket():
    q = _FakeQueue()
    async with _client(_app(queue=q)) as c:
        r = await c.post("/personas/orquestracao/", json={"quantidade": 3, "instrucoes": "i"})

    assert r.status_code == 202
    corpo = r.json()
    assert corpo["job_id"] and corpo["ticket"] and corpo["expires_in"] == 1800
    assert q.enviados[0]["job_id"] == corpo["job_id"]
    assert q.enviados[0]["instrucoes"] == "i"


async def test_post_sem_fila_configurada_responde_503_sem_job_id():
    q = _FakeQueue(erro=FilaNaoConfigurada("fila de orquestração não configurada"))
    async with _client(_app(queue=q)) as c:
        r = await c.post("/personas/orquestracao/", json={"quantidade": 3, "instrucoes": "i"})

    assert r.status_code == 503
    assert "job_id" not in r.json()


async def test_post_com_falha_de_publicacao_responde_502_sem_job_id():
    q = _FakeQueue(erro=FalhaAoPublicar("SQS fora do ar"))
    async with _client(_app(queue=q)) as c:
        r = await c.post("/personas/orquestracao/", json={"quantidade": 3, "instrucoes": "i"})

    assert r.status_code == 502
    assert "job_id" not in r.json()


# --- GET /{job_id}/stream ----------------------------------------------------

async def _ticket(job_id, ttl=1800):
    return JobTicketService(ticket_secret=SECRET, ticket_ttl=ttl).emitir(USER, job_id)["ticket"]


async def test_stream_sem_ticket_responde_422():
    """`ticket` é query param obrigatório — sem ele o FastAPI barra antes da rota."""
    async with _client(_app()) as c:
        r = await c.get("/personas/orquestracao/j1/stream")
    assert r.status_code == 422


async def test_stream_com_ticket_invalido_responde_401():
    async with _client(_app()) as c:
        r = await c.get("/personas/orquestracao/j1/stream?ticket=nao-e-um-jwt")
    assert r.status_code == 401


async def test_stream_com_ticket_de_outro_job_responde_403():
    """403 e não 401: a credencial é boa, falta autorização para ESTE job."""
    ticket = await _ticket("outro-job")
    async with _client(_app()) as c:
        r = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")
    assert r.status_code == 403


async def test_stream_de_job_inexistente_responde_404():
    ticket = await _ticket("j1")
    async with _client(_app(job_store=_FakeJobStore([None]))) as c:
        r = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")
    assert r.status_code == 404


async def test_stream_com_redis_indisponivel_responde_502():
    ticket = await _ticket("j1")
    async with _client(_app(job_store=_FakeJobStore(raise_on_status=True))) as c:
        r = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")
    assert r.status_code == 502


async def test_stream_emite_progresso_e_terminal_concluido():
    personas_meio = [
        {"status": "em_andamento", "sub_etapa": "narrativa", "nome": "Ana"},
        {"status": "pendente", "sub_etapa": "", "nome": ""},
    ]
    personas_fim = [
        {"status": "concluido", "sub_etapa": "prompt", "nome": "Ana"},
        {"status": "concluido", "sub_etapa": "prompt", "nome": "Bia"},
    ]
    store = _FakeJobStore(
        [
            _meta("planejado", 2, 2, personas_meio),  # consumido pelo 404-check da rota
            _meta("planejado", 2, 2, personas_meio),
            _meta("concluido", 2, 0, personas_fim),
        ]
    )
    ticket = await _ticket("j1")
    async with _client(_app(job_store=store)) as c:
        r = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")

    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/event-stream")
    eventos = _eventos(r.text)
    assert eventos[0]["tipo"] == "progresso"
    assert eventos[-1]["tipo"] == "concluido"
    assert eventos[-1]["quantidade"] == 2


async def test_mesmo_ticket_abre_o_stream_duas_vezes():
    """Reconexão depois de uma queda: o ticket NÃO é de uso único (ROLL-09)."""
    ticket = await _ticket("j1")
    concluido = _meta("concluido", 1, 0, [{"status": "concluido", "sub_etapa": "prompt", "nome": "Ana"}])
    app = _app(job_store=_FakeJobStore([concluido]))
    async with _client(app) as c:
        primeira = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")
        segunda = await c.get(f"/personas/orquestracao/j1/stream?ticket={ticket}")

    assert primeira.status_code == 200
    assert segunda.status_code == 200
