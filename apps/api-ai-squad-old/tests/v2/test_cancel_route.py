"""Contrato de `POST /squad/v2/sessions/{id}/cancel`.

Espelha `test_contrato.py`: app só com o router da v2, sem lifespan nem banco de verdade. A
rota só MARCA o cancelamento (`v2.engine.cancel.request`) — quem de fato para é o runner, nos
seus pontos de checagem (ver `test_v2_audit_e_cancel.py` para o módulo `cancel` isolado).
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from conftest import SUB_DE_TESTE, TENANT_DE_TESTE
from tenant import get_current_user_id, get_resolved_tenant_id
from v2.routes import sessions as v2s


@pytest.fixture
def cliente(monkeypatch):
    monkeypatch.setattr(v2s.cancel, "clear", lambda sid: None)
    monkeypatch.setattr(v2s.cancel, "request", lambda sid: None)
    app = FastAPI()
    app.include_router(v2s.router, prefix="/squad/v2")
    # A rota é escopada por tenant (ver `mint_stream_ticket_v2`) — mesmo override de
    # `test_contrato.py`: este arquivo monta o SEU app, então o override vai aqui.
    app.dependency_overrides[get_resolved_tenant_id] = lambda: TENANT_DE_TESTE
    # As rotas de sessão declaram DUAS dependencies de identidade — tenant e sub —, e
    # as duas exigem o mesmo `x-user-sub`. Substituir só a do tenant faria a rota
    # responder 401 aqui, com o sintoma apontando para a rota em vez da montagem.
    app.dependency_overrides[get_current_user_id] = lambda: SUB_DE_TESTE
    with TestClient(app) as c:
        yield c


def _sessao(status: str):
    async def _get(_sid, _tenant_id):
        return SimpleNamespace(status=status)

    return _get


def test_sessao_inexistente_da_404(cliente, monkeypatch):
    async def _get(_sid, _tenant_id):
        return None

    monkeypatch.setattr(v2s.store, "get_session", _get)
    r = cliente.post("/squad/v2/sessions/nao-existe/cancel")
    assert r.status_code == 404


def test_sessao_de_outro_tenant_da_404(cliente, monkeypatch):
    """`get_session(sid, tenant_id)` já filtra por tenant no store — um `sid` de outro
    tenant não é diferente de um `sid` inexistente aqui. 404 cruzado, não 403: não
    confirma que a sessão existe para quem não é dono (mesma régua do stream ticket)."""

    async def _get(_sid, tenant_id):
        return None if tenant_id == TENANT_DE_TESTE else SimpleNamespace(status="running")

    monkeypatch.setattr(v2s.store, "get_session", _get)
    r = cliente.post("/squad/v2/sessions/s1/cancel")
    assert r.status_code == 404


def test_sessao_nao_esta_rodando_da_409(cliente, monkeypatch):
    monkeypatch.setattr(v2s.store, "get_session", _sessao("done"))
    r = cliente.post("/squad/v2/sessions/s1/cancel")
    assert r.status_code == 409
    assert "não está em execução" in r.json()["detail"]


def test_sessao_rodando_marca_o_cancelamento(cliente, monkeypatch):
    monkeypatch.setattr(v2s.store, "get_session", _sessao("running"))
    pedidos: list[str] = []
    monkeypatch.setattr(v2s.cancel, "request", lambda sid: pedidos.append(sid))

    r = cliente.post("/squad/v2/sessions/s1/cancel")
    assert r.status_code == 200
    assert r.json() == {"session_id": "s1", "status": "cancelling"}
    assert pedidos == ["s1"]


def test_cancelamento_e_idempotente_enquanto_roda(cliente, monkeypatch):
    """Duplo clique / retry de rede não pode quebrar: `cancel.request` já é idempotente
    (ver `test_v2_audit_e_cancel.py::test_request_e_idempotente`), e a rota não adiciona
    guarda própria contra repetição — o segundo POST também dá 200."""
    monkeypatch.setattr(v2s.store, "get_session", _sessao("running"))
    r1 = cliente.post("/squad/v2/sessions/s1/cancel")
    r2 = cliente.post("/squad/v2/sessions/s1/cancel")
    assert r1.status_code == 200
    assert r2.status_code == 200
