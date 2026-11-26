"""A BORDA das 24 rotas da v3: os portões, sem Postgres.

Ordem que a spec exige (R4, R19): 401 sem `x-user-sub` → 403 sem `mjv-admin` → 422 do
corpo. Nenhum caso aqui chega ao banco: o acesso a ele passa por `_crud._ler`/`_escrever`,
e os testes que precisam passar do portão os substituem por dublês que registram a
chamada. Os que NÃO os substituem provam, por construção, que a recusa veio antes.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import v3.routes._crud as crud
from ai_crew import leitura

SUB = "9c3f0b2e-0000-4000-8000-0000000000a1"
ADMIN = {"x-user-sub": SUB, "x-app-roles": "mjv-admin"}
MEMBRO = {"x-user-sub": SUB, "x-app-roles": "mjv-member,client-user"}

ENTIDADES = ("squads", "agents", "methods", "dossiers")

CORPOS = {
    "squads": {"slug": "novo", "name": "Novo"},
    "agents": {"slug": "novo", "name": "Novo", "archetype": "expert"},
    "methods": {"slug": "novo", "name": "Novo", "kind": "technique"},
    "dossiers": {"slug": "novo", "name": "Novo"},
}

LEITURAS = [(e, "get", f"/squad/v3/{e}") for e in ENTIDADES] + [
    (e, "get", f"/squad/v3/{e}/novo") for e in ENTIDADES
]
ESCRITAS = (
    [(e, "post", f"/squad/v3/{e}") for e in ENTIDADES]
    + [(e, "put", f"/squad/v3/{e}/novo") for e in ENTIDADES]
    + [(e, "delete", f"/squad/v3/{e}/novo") for e in ENTIDADES]
    + [(e, "post", f"/squad/v3/{e}/novo/restore") for e in ENTIDADES]
)


def _ids(rotas):
    return [f"{m.upper()} {p}" for _e, m, p in rotas]


@pytest.fixture
def client():
    import main

    return TestClient(main.app)


@pytest.fixture
def sem_banco(monkeypatch):
    """Substitui o acesso ao banco e devolve a lista das chamadas que chegaram até ele."""
    chamadas: list[str] = []

    async def _ler(fn):
        chamadas.append("ler")
        return fn(None)

    async def _escrever(_fn):
        chamadas.append("escrever")
        return None

    # Lista vazia e ficha inexistente: o suficiente para provar que o portão deixou passar.
    monkeypatch.setattr(leitura, "listar", lambda _s, _e: [])
    monkeypatch.setattr(leitura, "ficha", lambda _s, _e, _slug: None)
    monkeypatch.setattr(crud, "_ler", _ler)
    monkeypatch.setattr(crud, "_escrever", _escrever)
    return chamadas


def _chamar(client, metodo, caminho, entidade, headers):
    kwargs = {"headers": headers}
    if metodo in ("post", "put") and not caminho.endswith("/restore"):
        kwargs["json"] = CORPOS[entidade]
    return getattr(client, metodo)(caminho, **kwargs)


@pytest.mark.parametrize(("entidade", "metodo", "caminho"), LEITURAS + ESCRITAS,
                         ids=_ids(LEITURAS + ESCRITAS))
def test_sem_sub_401(client, sem_banco, entidade, metodo, caminho):
    r = _chamar(client, metodo, caminho, entidade, {"x-app-roles": "mjv-admin"})
    assert r.status_code == 401, r.text
    assert sem_banco == []


@pytest.mark.parametrize(("entidade", "metodo", "caminho"), ESCRITAS, ids=_ids(ESCRITAS))
def test_nao_admin_escrita_403(client, sem_banco, entidade, metodo, caminho):
    r = _chamar(client, metodo, caminho, entidade, MEMBRO)
    assert r.status_code == 403, r.text
    assert sem_banco == []


@pytest.mark.parametrize(("entidade", "metodo", "caminho"), LEITURAS, ids=_ids(LEITURAS))
def test_nao_admin_leitura_passa(client, sem_banco, entidade, metodo, caminho):
    r = _chamar(client, metodo, caminho, entidade, MEMBRO)
    # A lista dublada é vazia (200) e a ficha dublada não existe (404): os dois passaram
    # do portão, que é o que se mede.
    assert r.status_code in (200, 404), r.text
    assert sem_banco == ["ler"]


@pytest.mark.usefixtures("sem_banco")
@pytest.mark.parametrize("entidade", ENTIDADES)
def test_corpo_invalido_sem_sub_ainda_e_401(client, entidade):
    r = client.post(f"/squad/v3/{entidade}", json={"lixo": True})
    assert r.status_code == 401, r.text


@pytest.mark.usefixtures("sem_banco")
@pytest.mark.parametrize("entidade", ENTIDADES)
def test_corpo_invalido_sem_admin_ainda_e_403(client, entidade):
    r = client.post(f"/squad/v3/{entidade}", json={"lixo": True}, headers=MEMBRO)
    assert r.status_code == 403, r.text


@pytest.mark.parametrize("entidade", ENTIDADES)
def test_chave_desconhecida_422(client, sem_banco, entidade):
    corpo = {**CORPOS[entidade], "tenant_id": "cliente-x"}
    r = client.post(f"/squad/v3/{entidade}", json=corpo, headers=ADMIN)
    assert r.status_code == 422, r.text
    assert sem_banco == []


@pytest.mark.usefixtures("sem_banco")
@pytest.mark.parametrize("entidade", ("agents", "squads"))
def test_campo_de_llm_no_corpo_e_422(client, entidade):
    """P-2: o cliente não escolhe o modelo. Nem o nome do campo é aceito."""
    campo = "model" if entidade == "agents" else "quality_gate_judge_model"
    corpo = {**CORPOS[entidade], campo: "qualquer"}
    r = client.post(f"/squad/v3/{entidade}", json=corpo, headers=ADMIN)
    assert r.status_code == 422, r.text


@pytest.mark.parametrize("entidade", ENTIDADES)
def test_slug_do_corpo_diferente_do_caminho_422(client, sem_banco, entidade):
    r = client.put(f"/squad/v3/{entidade}/outro", json=CORPOS[entidade], headers=ADMIN)
    assert r.status_code == 422, r.text
    assert sem_banco == []


@pytest.mark.usefixtures("sem_banco")
@pytest.mark.parametrize("slug", ("Com Espaco", "a/b", "-comeca-com-hifen", ""))
def test_slug_invalido_422(client, slug):
    r = client.post("/squad/v3/methods", json={**CORPOS["methods"], "slug": slug}, headers=ADMIN)
    assert r.status_code == 422, r.text


@pytest.mark.usefixtures("sem_banco")
def test_membro_em_papel_inexistente_422(client):
    """INV-05 validado no contrato: vira 422 legível, não IntegrityError no INSERT."""
    corpo = {
        **CORPOS["squads"],
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "members": [{"agent_slug": "a", "role_id": "juiz", "ordinal": 0}],
    }
    r = client.post("/squad/v3/squads", json=corpo, headers=ADMIN)
    assert r.status_code == 422, r.text
    assert "juiz" in r.text


@pytest.mark.usefixtures("sem_banco")
def test_agente_duplicado_no_elenco_422(client):
    corpo = {
        **CORPOS["squads"],
        "roles": [{"role_id": "analista", "ordinal": 0}],
        "members": [
            {"agent_slug": "a", "role_id": "analista", "ordinal": 0},
            {"agent_slug": "a", "role_id": "analista", "ordinal": 1},
        ],
    }
    r = client.post("/squad/v3/squads", json=corpo, headers=ADMIN)
    assert r.status_code == 422, r.text


@pytest.mark.usefixtures("sem_banco")
def test_arquetipo_fora_dos_cinco_422(client):
    r = client.post(
        "/squad/v3/agents", json={**CORPOS["agents"], "archetype": "persona"}, headers=ADMIN
    )
    assert r.status_code == 422, r.text
