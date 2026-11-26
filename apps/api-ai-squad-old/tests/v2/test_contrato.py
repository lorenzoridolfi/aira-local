"""Contrato de `POST /squad/v2/sessions` — CA-7.

O contrato é o MESMO da v1, e é isso que faz o front trocar de versão mudando um prefixo.
As guardas são verificadas na ordem em que a rota as aplica, porque a ordem importa: um
`client_key` reaproveitado NÃO pode consumir vaga do teto, e um time inexistente tem de
dar 404 antes de qualquer coisa ser gravada.

⚠ Também se afirma aqui o que o contrato NÃO tem: `models` (a escolha da LLM é do
operador) e `hitl` (a v2 roda autônoma — o `approve` é rota da v1 e relançaria o motor da
v1 na retomada). `extra="forbid"` transforma os dois em 422 explícito, em vez de descarte
silencioso.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from conftest import SUB_DE_TESTE, TENANT_DE_TESTE
from tenant import get_current_user_id, get_resolved_tenant_id
from v2.routes import sessions as v2s


@pytest.fixture
def cliente(monkeypatch):
    """App só com o router da v2 — sem lifespan, sem banco, sem thread de verdade."""
    criadas: list[dict] = []

    async def _create_session(sid, squad, recipe, challenge, tenant_id, **kw):
        criadas.append({"sid": sid, "squad": squad, "recipe": recipe,
                        "challenge": challenge, "tenant_id": tenant_id, **kw})

    async def _find_alive(_key, _tenant):
        return None

    monkeypatch.setattr(v2s.store, "create_session", _create_session)
    monkeypatch.setattr(v2s.store, "find_alive_by_client_key", _find_alive)
    # A thread não sobe: o que se mede aqui é a ADMISSÃO, não a execução.
    monkeypatch.setattr(v2s.threading, "Thread", lambda **kw: type("T", (), {"start": lambda s: None})())

    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    # A rota passou a exigir identidade. Este arquivo monta o SEU app (não o `main.app`),
    # então o override vai aqui — a fixture `identidade_de_teste` do conftest serve os
    # arquivos que usam o app de verdade. O que se mede continua sendo a ADMISSÃO: sem
    # identidade, todo caso abaixo viraria 401 e nenhum deles chegaria ao contrato.
    app.dependency_overrides[get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As rotas de sessão declaram DUAS dependencies de identidade — tenant e sub —, e
    # as duas exigem o mesmo `x-user-sub`. Substituir só a do tenant faria a rota
    # responder 401 aqui, com o sintoma apontando para a rota em vez da montagem.
    app.dependency_overrides[get_current_user_id] = lambda: SUB_DE_TESTE
    with TestClient(app) as c:
        c.criadas = criadas
        yield c


def test_challenge_vazio_da_422(cliente):
    r = cliente.post("/squad/v2/sessions", json={"challenge": "   ", "squad": "opportunity-committee"})
    assert r.status_code == 422


def test_time_inexistente_da_404(cliente):
    r = cliente.post("/squad/v2/sessions", json={"challenge": "d", "squad": "time-que-nao-existe"})
    assert r.status_code == 404
    assert "não encontrado" in r.json()["detail"]


def test_criacao_devolve_id_e_running(cliente):
    r = cliente.post("/squad/v2/sessions", json={"challenge": "d", "squad": "opportunity-committee"})
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "running" and len(body["session_id"]) == 12
    # E gravou pelo store da V1, com o slug e o modo autônomo.
    gravada = cliente.criadas[0]
    assert gravada["squad_slug"] == "opportunity-committee"
    assert gravada["hitl"] is False


def test_models_no_corpo_da_422(cliente):
    """A escolha da LLM é do OPERADOR. Aceitar o campo daria controle ao cliente — e era
    oráculo da config mesmo sem ler resposta nenhuma (bastava comparar 200 × 422)."""
    r = cliente.post("/squad/v2/sessions", json={
        "challenge": "d", "squad": "opportunity-committee", "models": {"geral": "openai:gpt-4"},
    })
    assert r.status_code == 422


def test_hitl_no_corpo_da_422(cliente):
    """A v2 roda autônoma. Aceitar `hitl` deixaria a sessão pausar num gate que ninguém
    consegue retomar: o `approve` é rota da v1 e relançaria o motor da v1."""
    r = cliente.post("/squad/v2/sessions", json={
        "challenge": "d", "squad": "opportunity-committee", "hitl": True,
    })
    assert r.status_code == 422


def test_client_key_com_sessao_viva_reaproveita_sem_consumir_vaga(cliente, monkeypatch):
    async def _find_alive(_key, _tenant):
        return {"id": "jaexiste123", "status": "running"}

    monkeypatch.setattr(v2s.store, "find_alive_by_client_key", _find_alive)
    adquiriu = []
    monkeypatch.setattr(v2s._session_gate, "try_acquire", lambda: adquiriu.append(1) or True)

    r = cliente.post("/squad/v2/sessions", json={
        "challenge": "d", "squad": "opportunity-committee", "client_key": "k1",
    })
    assert r.json() == {"session_id": "jaexiste123", "status": "running", "reused": True}
    assert adquiriu == [], "reaproveitar sessão não pode consumir vaga do teto"
    assert cliente.criadas == []


def test_teto_cheio_da_429(cliente, monkeypatch):
    monkeypatch.setattr(v2s._session_gate, "try_acquire", lambda: False)
    r = cliente.post("/squad/v2/sessions", json={"challenge": "d", "squad": "opportunity-committee"})
    assert r.status_code == 429
    assert "simultâneas" in r.json()["detail"]


def test_falha_ao_gravar_devolve_a_vaga(cliente, monkeypatch):
    """Sem isto, cada erro de banco vazaria uma vaga do teto até o serviço recusar tudo
    com 429 sem ter sessão nenhuma rodando."""
    liberadas = []

    async def _explode(*a, **kw):
        raise RuntimeError("banco fora")

    monkeypatch.setattr(v2s.store, "create_session", _explode)
    monkeypatch.setattr(v2s._session_gate, "release", lambda: liberadas.append(1))

    with pytest.raises(RuntimeError):
        cliente.post("/squad/v2/sessions", json={"challenge": "d", "squad": "opportunity-committee"})
    assert liberadas == [1]
