"""E2E das rotas de entrevistas via ASGITransport (PG + fakes)."""

import json

import pytest
from httpx import ASGITransport, AsyncClient

from personas_sinteticas_quali import dependencies as deps
from personas_sinteticas_quali.adapters.http import auth
from personas_sinteticas_quali.adapters.persistence.models import Persona as PersonaORM
from personas_sinteticas_quali.adapters.persistence.unit_of_work import SQLAlchemyUnitOfWork
from personas_sinteticas_quali.application.entrevista_service import EntrevistaService
from personas_sinteticas_quali.application.sintese_schemas import (
    CitacaoBloco,
    SinteseBlocoOut,
    SinteseGeralHighlight,
    SinteseGeralOut,
)
from personas_sinteticas_quali.application.sintese_service import SinteseService
from personas_sinteticas_quali.main import create_app

pytestmark = pytest.mark.pg


class _FakeLLM:
    model = "gpt-4o"

    def is_reasoning(self):
        return False

    async def chat(self, messages, **kw):
        # Processamento de entrevista extrai um array JSON de respostas.
        return '[{"bloco": "B1", "pergunta": "q1", "resposta": "r1"}, {"bloco": "B1", "pergunta": "q2", "resposta": "r2"}]'

    async def structured(self, messages, response_model, **kw):
        if response_model is SinteseBlocoOut:
            return SinteseBlocoOut(sintese="s", destaques=[CitacaoBloco(texto="t", persona_id="p1")])
        return SinteseGeralOut(resposta_objetivo="o", highlights=[SinteseGeralHighlight(texto=f"h{i}") for i in range(3)])


@pytest.fixture
def app(sessionmaker_, user_id):
    application = create_app()

    def uow_factory():
        return SQLAlchemyUnitOfWork(sessionmaker_)

    application.dependency_overrides[auth.get_current_user_id] = lambda: user_id
    application.dependency_overrides[auth.get_resolved_tenant_id] = lambda: "tenant-1"
    application.dependency_overrides[deps.get_entrevista_service] = (
        lambda: EntrevistaService(uow_factory(), uow_factory, max_workers=2)
    )
    application.dependency_overrides[deps.get_sintese_service] = lambda: SinteseService(uow_factory)
    application.dependency_overrides[deps.get_llm] = lambda: _FakeLLM()
    return application


def _client(app):
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _seed_persona(sessionmaker_, user_id):
    async with sessionmaker_() as s:
        s.add(PersonaORM(id="p1", nome="Alice", user_id=user_id, tenant_id="tenant-1",
                         criado_em="2026-01-01", dados="{}"))
        await s.commit()


def _questionario():
    return {"blocos": [{"titulo_bloco": "B1", "perguntas": ["q1", "q2"]}]}


def _sse_events(text):
    return [json.loads(ln[len("data: "):]) for ln in text.splitlines() if ln.startswith("data: ")]


async def test_v2_iniciar_stream_processa_e_persiste(app, sessionmaker_, user_id):
    await _seed_persona(sessionmaker_, user_id)
    async with _client(app) as c:
        r = await c.post("/personas/entrevistas/v2/iniciar",
                         json={"nome": "Pesquisa", "questionario": _questionario(), "persona_ids": []})
        assert r.status_code == 200
        eventos = _sse_events(r.text)
        assert eventos[0]["type"] == "iniciada"
        assert eventos[-1]["type"] == "done" and eventos[-1]["processadas"] == 1
        eid = eventos[0]["entrevista_id"]

        # resultados + progresso
        rp = await c.get(f"/personas/entrevistas/{eid}/progresso")
        assert rp.status_code == 200 and rp.json()["status"] == "concluido"
        rr = await c.get(f"/personas/entrevistas/{eid}/resultados")
        assert rr.status_code == 200 and "amostra" in rr.json()

        # listar por tenant + CRUD
        rl = await c.get("/personas/entrevistas")
        assert any(e["id"] == eid for e in rl.json())
        rput = await c.put(f"/personas/entrevistas/{eid}", json={"nome": "Renomeada"})
        assert rput.status_code == 200 and rput.json()["nome"] == "Renomeada"

        # tags: PUT só com tags grava, a lista e o detalhe devolvem, [] limpa
        rtag = await c.put(f"/personas/entrevistas/{eid}", json={"tags": ["piloto", "b2c"]})
        assert rtag.status_code == 200 and rtag.json()["tags"] == ["piloto", "b2c"]
        assert rtag.json()["nome"] == "Renomeada"
        item = next(e for e in (await c.get("/personas/entrevistas")).json() if e["id"] == eid)
        assert item["tags"] == ["piloto", "b2c"]
        assert (await c.get(f"/personas/entrevistas/{eid}")).json()["tags"] == ["piloto", "b2c"]
        rlimpa = await c.put(f"/personas/entrevistas/{eid}", json={"tags": []})
        assert rlimpa.status_code == 200 and rlimpa.json()["tags"] == []
        # sem nenhum campo segue recusado (PayloadVazio vira 400 no handler)
        rvazio = await c.put(f"/personas/entrevistas/{eid}", json={})
        assert rvazio.status_code == 400

        # PDF
        rpdf = await c.get(f"/personas/entrevistas/{eid}/pdf")
        assert rpdf.status_code == 200
        assert rpdf.headers["content-type"] == "application/pdf"
        assert rpdf.content.startswith(b"%PDF")

        # sintetizar (SSE) → done
        rs = await c.post(f"/personas/entrevistas/{eid}/sintetizar")
        assert rs.status_code == 200
        assert _sse_events(rs.text)[-1]["type"] == "done"

        # excluir (soft)
        rdel = await c.request("DELETE", f"/personas/entrevistas/{eid}")
        assert rdel.status_code == 200


async def test_v2_iniciar_422_roteiro_invalido(app):
    async with _client(app) as c:
        r = await c.post("/personas/entrevistas/v2/iniciar",
                         json={"nome": "X", "questionario": {"blocos": []}, "persona_ids": []})
    assert r.status_code == 422


async def test_progresso_404(app):
    async with _client(app) as c:
        r = await c.get("/personas/entrevistas/nope/progresso")
    assert r.status_code == 404
