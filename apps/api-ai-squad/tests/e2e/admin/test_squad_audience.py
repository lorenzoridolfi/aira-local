"""``/squad/catalog/audience`` and ``…/squads/{slug}/{audience,personalizar}`` end to end
(AUD-05..07, AUD-08/10 through the catalog and the run start).

The ``db`` fixture seeds ``committee`` (published) associated with ``tenant-a``.
"""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api

AUDIENCE = "/squad/catalog/audience"
SQUAD = "/squad/catalog/squads/committee"
CATALOG = "/squad/v1/catalog/squads"


def admin(api: Api, **extra: str) -> dict[str, str]:
    return {**api.headers(tenant_id="mjv", roles=("mjv-admin",)), **extra}


async def put(api: Api, path: str, body: dict[str, Any], headers: dict[str, str]) -> Any:
    return await api.client.put(path, json=body, headers=headers)


async def test_map_shows_the_seeded_association(api: Api, db: AsyncEngine) -> None:
    for roles in (("mjv-admin",), ("mjv-member",)):
        response = await api.client.get(AUDIENCE, headers=api.headers(roles=roles))
        assert response.status_code == 200, response.text
        assert response.json() == {
            "committee": {"tenantIds": ["tenant-a"], "allClients": False, "personalizar": False}
        }


async def test_map_is_403_for_a_customer_and_401_anonymous(api: Api, db: AsyncEngine) -> None:
    customer = await api.client.get(AUDIENCE, headers=api.headers(roles=("cliente",)))
    assert customer.status_code == 403
    assert (await api.client.get(AUDIENCE)).status_code == 401


async def test_put_audience_replaces_it_and_the_catalog_follows(api: Api, db: AsyncEngine) -> None:
    tenant_b = api.headers(tenant_id="tenant-b")
    assert (await api.client.get(CATALOG, headers=tenant_b)).json() == []

    response = await put(
        api,
        f"{SQUAD}/audience",
        {"tenantIds": ["tenant-b", " tenant-b", "tenant-c"], "allClients": False},
        admin(api),
    )

    assert response.status_code == 200, response.text
    assert response.json() == {
        "tenantIds": ["tenant-b", "tenant-c"],
        "allClients": False,
        "personalizar": False,
    }
    assert [s["id"] for s in (await api.client.get(CATALOG, headers=tenant_b)).json()] == [
        "committee"
    ]
    # tenant-a lost the squad: its catalog and a new run refuse it (AUD-08/AUD-10)
    tenant_a = api.headers()
    assert (await api.client.get(CATALOG, headers=tenant_a)).json() == []
    run = await api.client.post(
        "/api/v1/runs",
        json={"workflow_key": "committee", "dossier_ids": [], "input": {"x": "y"}},
        headers=tenant_a,
    )
    assert run.status_code == 403
    assert run.json()["code"] == "squad_indisponivel_para_o_cliente"

    general = await put(api, f"{SQUAD}/audience", {"tenantIds": [], "allClients": True}, admin(api))
    assert general.json() == {"tenantIds": [], "allClients": True, "personalizar": False}
    assert [s["id"] for s in (await api.client.get(CATALOG, headers=tenant_a)).json()] == [
        "committee"
    ]


async def test_put_personalizar_keeps_the_audience(api: Api, db: AsyncEngine) -> None:
    response = await put(api, f"{SQUAD}/personalizar", {"ligado": True}, admin(api))

    assert response.status_code == 200, response.text
    assert response.json() == {
        "tenantIds": ["tenant-a"],
        "allClients": False,
        "personalizar": True,
    }
    found = (await api.client.get(AUDIENCE, headers=admin(api))).json()
    assert found["committee"]["personalizar"] is True


async def test_put_errors(api: Api, db: AsyncEngine) -> None:
    missing = await put(
        api,
        "/squad/catalog/squads/nao-existe/audience",
        {"tenantIds": [], "allClients": False},
        admin(api),
    )
    assert missing.status_code == 404
    for body in ({"tenantIds": ["a"]}, {"tenantIds": "a", "allClients": False}, {}):
        invalid = await put(api, f"{SQUAD}/audience", body, admin(api))
        assert invalid.status_code == 422, body
    blank = await put(
        api, f"{SQUAD}/audience", {"tenantIds": [" "], "allClients": False}, admin(api)
    )
    assert blank.status_code == 422
    assert (await put(api, f"{SQUAD}/personalizar", {"ligado": "x"}, admin(api))).status_code == 422
    member = api.headers(roles=("mjv-member",))
    for path, body in (
        (f"{SQUAD}/audience", {"tenantIds": [], "allClients": True}),
        (f"{SQUAD}/personalizar", {"ligado": True}),
    ):
        assert (await put(api, path, body, member)).status_code == 403
        assert (await api.client.put(path, json=body)).status_code == 401
