"""Rotas de catálogo (`routes/catalog`) contra Postgres real — marcado `pg`.

Sobe o app COM lifespan (`with TestClient`) sobre o `prepared_db` (schema `crew` recriado
e semeado por Alembic). Cobre: 200 + shape, filtro por status, 404, 204 na sugestão
ausente, 401 na capability sem `x-user-sub`, e o 422 do status inválido.
"""

import pytest

import catalog_seed

pytestmark = pytest.mark.pg

_OPEN: list = []


@pytest.fixture(autouse=True)
def _env(prepared_db):
    _OPEN.clear()
    yield
    for c in _OPEN:
        try:
            c.__exit__(None, None, None)
        except Exception:
            pass
    _OPEN.clear()


def _client():
    from fastapi.testclient import TestClient
    import main
    c = TestClient(main.app)
    c.__enter__()
    _OPEN.append(c)
    return c


def test_list_experts_200():
    c = _client()
    r = c.get("/squad/catalog/experts")
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body) == len(catalog_seed.EXPERTS)
    assert body[0]["id"] == catalog_seed.EXPERTS[0]["id"]


def test_get_expert_200_and_404():
    c = _client()
    eid = catalog_seed.EXPERTS[0]["id"]
    assert c.get(f"/squad/catalog/experts/{eid}").status_code == 200
    assert c.get("/squad/catalog/experts/nope-xyz").status_code == 404


def test_list_squads_status_filter_and_invalid():
    c = _client()
    r = c.get("/squad/catalog/squads")  # default live
    assert r.status_code == 200, r.text
    seed_live = [q for q in catalog_seed.SQUADS if q.get("status", "live") == "live"]
    assert len(r.json()) == len(seed_live)
    assert c.get("/squad/catalog/squads?status=all").status_code == 200
    assert len(c.get("/squad/catalog/squads?status=all").json()) == len(catalog_seed.SQUADS)
    # status inválido → 422 (Literal do Query).
    assert c.get("/squad/catalog/squads?status=bogus").status_code == 422


def test_get_squad_404():
    c = _client()
    assert c.get("/squad/catalog/squads/nao-existe").status_code == 404


def test_suggestion_and_triage_script():
    c = _client()
    r = c.get("/squad/catalog/suggestion")
    if catalog_seed.SUGGESTIONS:
        assert r.status_code == 200
        assert r.json()["squadId"] == catalog_seed.SUGGESTIONS[0]["squad_id"]
    else:
        assert r.status_code == 204
    ts = c.get("/squad/catalog/triage-script")
    assert ts.status_code == 200
    assert ts.json()["checkpoint"] == catalog_seed.TRIAGE_SCRIPT["checkpoint"]


def test_capability_requires_identity():
    c = _client()
    assert c.get("/squad/capabilities/squad-editing").status_code == 401
    r = c.get("/squad/capabilities/squad-editing", headers={"x-user-sub": "sub-123"})
    assert r.status_code == 200
    assert r.json() == {"granted": False}  # seed vazio
