"""A v2 roda em modo autônomo — CA-8 / RN-4.

Retomar um gate é `POST /squad/sessions/{id}/approve`, que NÃO está entre os três
endpoints versionados e relança o motor da V1. Sem coluna que marque qual motor criou a
sessão, ela não tem como saber que deveria retomar no motor do demo.

Consequência: uma sessão da v2 que pausasse num gate ficaria `awaiting` para sempre. Por
isso o worker passa `gate_pause=None` — e por isso a rota recusa o campo `hitl`.
"""

from __future__ import annotations

import pytest

from conftest import SUB_DE_TESTE, TENANT_DE_TESTE
from v2.routes import sessions as v2s


class _RunnerEspiao:
    """Captura os kwargs de `run()` sem rodar LLM nenhuma."""

    chamada: dict = {}
    construido: dict = {}

    def __init__(self, **kw):
        # O construtor passou a receber `tenant_id` (coleta de consumo de LLM). Aceitar
        # `**kw` mantém este espião indiferente a parâmetros novos — o que ele afirma é a
        # chamada de `run()`. A propagação do tenant tem asserção própria em
        # `test_llm_usage_sessions.py`.
        _RunnerEspiao.construido = kw

    def run(self, **kw):
        _RunnerEspiao.chamada = kw
        raise RuntimeError("parar aqui: o que se mede é a CHAMADA, não a execução")


@pytest.fixture
def worker_espiao(monkeypatch):
    _RunnerEspiao.chamada = {}
    monkeypatch.setattr(v2s, "CrewRunner", _RunnerEspiao)
    monkeypatch.setattr(v2s.db, "db_call", lambda coro: coro.close())
    monkeypatch.setattr(v2s.broker, "publish", lambda *a, **k: None)
    monkeypatch.setattr(v2s.session_live, "set_plan", lambda *a, **k: None)
    monkeypatch.setattr(v2s.session_live, "set_progress", lambda *a, **k: None)
    monkeypatch.setattr(v2s.session_live, "end", lambda *a, **k: None)
    monkeypatch.setattr(v2s._session_gate, "release", lambda: None)
    return _RunnerEspiao


def test_o_worker_nunca_arma_gate(worker_espiao):
    v2s._run_session_v2("s1", "opportunity-committee", "desafio", TENANT_DE_TESTE)
    assert worker_espiao.chamada["gate_pause"] is None


def test_o_worker_roda_nao_interativo(worker_espiao):
    """`interactive=True` faria as fases de gate receberem o roteiro de entrevista, que
    entrevista o vazio quando não há usuário para responder."""
    v2s._run_session_v2("s1", "opportunity-committee", "desafio", TENANT_DE_TESTE)
    assert worker_espiao.chamada["interactive"] is False


def test_o_worker_nao_liga_o_produtor_de_token(worker_espiao):
    """O cliente do web não tem mais o handler de `token` (virava texto picado). Ligar o
    produtor hoje seria tráfego que o browser descarta, atravessando o gateway."""
    v2s._run_session_v2("s1", "opportunity-committee", "desafio", TENANT_DE_TESTE)
    assert worker_espiao.chamada["on_token"] is None


def test_a_rota_grava_hitl_falso(monkeypatch):
    """A coluna existe (é da v1) e tem de ficar `False`: é o que impede o `PATCH /hitl` da
    v1 de reabrir gates numa sessão que nenhum motor consegue retomar."""
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    from tenant import get_current_user_id, get_resolved_tenant_id

    gravadas: list[dict] = []

    async def _create_session(sid, squad, recipe, challenge, tenant_id, **kw):
        gravadas.append(kw)

    monkeypatch.setattr(v2s.store, "create_session", _create_session)
    monkeypatch.setattr(v2s.threading, "Thread",
                        lambda **kw: type("T", (), {"start": lambda s: None})())

    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    # A rota exige identidade; este caso monta o seu próprio app (ver `test_contrato.py`).
    app.dependency_overrides[get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As rotas de sessão declaram DUAS dependencies de identidade — tenant e sub —, e
    # as duas exigem o mesmo `x-user-sub`. Substituir só a do tenant faria a rota
    # responder 401 aqui, com o sintoma apontando para a rota em vez da montagem.
    app.dependency_overrides[get_current_user_id] = lambda: SUB_DE_TESTE
    TestClient(app).post("/squad/v2/sessions",
                         json={"challenge": "d", "squad": "opportunity-committee"})

    assert gravadas[0]["hitl"] is False
