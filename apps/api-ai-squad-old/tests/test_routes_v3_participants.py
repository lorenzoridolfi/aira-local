"""A BORDA de `GET /squad/v3/participants`, sem Postgres.

O banco é substituído por um dublê de `participantes.listar`, que registra o escopo e o
`kind` que recebeu. Assim se prova, no gate DEFAULT, que a rota está montada, que o escopo
que chega à leitura é o que `get_escopo_de_leitura` resolveu, que a resposta passa pelo
schema e que os portões (401, 422) vêm antes do banco.

O recorte de verdade (view, tenants, precedência) é de `test_pg_routes_v3_participants.py`.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

import v3.routes.participants as rota

URL = "/squad/v3/participants"
SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
ADMIN = {"x-user-sub": SUB, "x-app-roles": "mjv-admin"}
CLIENTE = "11111111-1111-4111-8111-111111111111"

AGENTE = {
    "kind": "agent", "ref": "agent:1", "slug": "analista", "name": "Analista",
    "description": None, "avatar_url": None, "group": None, "tags": [],
    "archetype": "expert", "tenant_id": None,
}
PERSONA = {
    "kind": "persona", "ref": "persona:p1", "id": "p1", "name": "Maria", "description": None,
    "avatar_url": None, "group": {"id": "g1", "label": "Varejo", "description": None},
    "tags": ["35 anos"], "tenant_id": CLIENTE,
    "demographics": {"idade": 35, "genero": "F", "profissao": None, "cidade": None},
}


class _Leitura:
    """Dublê de `db.read`: executa o callback com uma sessão falsa e um `listar` falso."""

    def __init__(self, itens=(), erro=None):
        self.itens = list(itens)
        self.erro = erro
        self.chamadas: list[tuple] = []

    async def read(self, fn):
        if self.erro is not None:
            raise self.erro
        return fn(_SessaoFalsa())

    def listar(self, conn, escopo, kind=None):
        self.chamadas.append((escopo, kind))
        return self.itens


class _SessaoFalsa:
    def run_sync(self, fn):
        return fn(None)


@pytest.fixture
def leitura(monkeypatch):
    dublê = _Leitura([AGENTE, PERSONA])
    monkeypatch.setattr(rota.db, "read", dublê.read)
    monkeypatch.setattr(rota.participantes, "listar", dublê.listar)
    return dublê


@pytest.fixture
def client():
    import main

    return TestClient(main.app)


def test_a_rota_esta_montada_e_responde_no_schema(client, leitura):
    r = client.get(URL, headers=ADMIN)
    assert r.status_code == 200
    assert r.json() == {"items": [AGENTE, PERSONA]}


def test_mjv_admin_sem_cliente_chega_a_leitura_como_tudo(client, leitura):
    client.get(URL, headers=ADMIN)
    escopo, kind = leitura.chamadas[-1]
    assert escopo.todos and kind is None


def test_mjv_admin_com_cliente_chega_a_leitura_com_o_tenant(client, leitura):
    client.get(URL, headers={**ADMIN, "x-customer-id": CLIENTE})
    escopo, _ = leitura.chamadas[-1]
    assert not escopo.todos and escopo.tenant_id == CLIENTE


def test_kind_chega_a_leitura(client, leitura):
    client.get(URL, params={"kind": "persona"}, headers=ADMIN)
    assert leitura.chamadas[-1][1] == "persona"


def test_kind_invalido_e_422_sem_tocar_o_banco(client, leitura):
    assert client.get(URL, params={"kind": "expert"}, headers=ADMIN).status_code == 422
    assert leitura.chamadas == []


def test_sem_x_user_sub_e_401_sem_tocar_o_banco(client, leitura):
    assert client.get(URL, headers={"x-app-roles": "mjv-admin"}).status_code == 401
    assert leitura.chamadas == []


def test_banco_fora_e_503(client, monkeypatch):
    dublê = _Leitura(erro=OperationalError("SELECT 1", {}, Exception("banco fora")))
    monkeypatch.setattr(rota.db, "read", dublê.read)
    assert client.get(URL, headers=ADMIN).status_code == 503


def test_item_que_nao_casa_com_o_schema_nao_sai(client, monkeypatch):
    """Se a leitura trouxer um campo a mais, o `response_model` o descarta."""
    sujo = {**AGENTE, "model": "gpt-secreto"}
    dublê = _Leitura([sujo])
    monkeypatch.setattr(rota.db, "read", dublê.read)
    monkeypatch.setattr(rota.participantes, "listar", dublê.listar)
    item = client.get(URL, headers=ADMIN).json()["items"][0]
    assert "model" not in item
