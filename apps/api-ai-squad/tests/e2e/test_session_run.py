"""``POST /squad/v1/session`` end to end (spec ``api-ai-squad-v4-session-run``, SRUN-01..07).

The legacy contract of ``POST /squad/v2/sessions`` over the real app with ``APP_MODE=api`` (no
worker, so runs stay ``QUEUED`` where the route leaves them) and the seeded squad ``committee``
of ``tenant-a``.
"""

from uuid import UUID

import pytest

from tests.e2e.conftest import WORKFLOW_KEY, Api

PATH = "/squad/v1/session"
RUNS = "/api/v1/runs"
KEY = f"{WORKFLOW_KEY}::vale a pena?"


def body(**extra: object) -> dict[str, object]:
    return {"challenge": "  vale a pena?  ", "squad": WORKFLOW_KEY, **extra}


async def test_creates_a_queued_run_with_the_legacy_body(api_only: Api) -> None:
    response = await api_only.client.post(PATH, json=body(), headers=api_only.headers())

    assert response.status_code == 200, response.text
    created = response.json()
    assert created == {
        "session_id": created["session_id"],
        "status": "running",
        "queue_position": 0,
    }
    run = (
        await api_only.client.get(
            f"{RUNS}/{UUID(created['session_id'])}", headers=api_only.headers()
        )
    ).json()
    assert run["status"] == "QUEUED"
    assert run["workflow_key"] == WORKFLOW_KEY
    other_tenant = api_only.headers(tenant_id="tenant-b")
    leaked = await api_only.client.get(f"{RUNS}/{created['session_id']}", headers=other_tenant)
    assert leaked.status_code == 404

    sessions = (await api_only.client.get("/squad/v1/session", headers=api_only.headers())).json()
    assert [(s["id"], s["challenge"]) for s in sessions] == [
        (created["session_id"], "vale a pena?")
    ]


async def test_client_key_reuses_only_the_alive_session(api_only: Api) -> None:
    headers = api_only.headers()
    first = (await api_only.client.post(PATH, json=body(client_key=KEY), headers=headers)).json()
    again = await api_only.client.post(PATH, json=body(client_key=KEY), headers=headers)

    assert again.status_code == 200
    assert again.json() == {
        "session_id": first["session_id"],
        "status": "running",
        "queue_position": 0,
        "reused": True,
    }

    await api_only.client.post(f"{RUNS}/{first['session_id']}/cancel", headers=headers)
    after = (await api_only.client.post(PATH, json=body(client_key=KEY), headers=headers)).json()
    assert after["session_id"] != first["session_id"]
    assert "reused" not in after


async def test_client_key_does_not_collide_across_tenants(api_only: Api) -> None:
    mine = (
        await api_only.client.post(PATH, json=body(client_key=KEY), headers=api_only.headers())
    ).json()
    theirs = await api_only.client.post(
        PATH, json=body(client_key=KEY), headers=api_only.headers(tenant_id="tenant-b")
    )
    # tenant-b is out of the squad's audience (AUD-10): 403, never tenant-a's session.
    assert theirs.status_code == 403
    assert theirs.json()["code"] == "squad_indisponivel_para_o_cliente"
    assert mine["session_id"] not in theirs.text


async def test_mjv_admin_runs_by_the_audience_of_the_picked_customer(api_only: Api) -> None:
    # D-10: with x-customer-id the admin is that customer — in the audience (tenant-a) it runs,
    # out of it (tenant-b) it is refused; without a customer the gate lets every squad through
    # (the fixture's agents belong to tenant-a, so the run then stops at the empty cast: 422).
    mjv = api_only.headers(tenant_id="mjv", roles=("mjv-admin",))
    in_audience = await api_only.client.post(
        PATH, json=body(), headers={**mjv, "x-customer-id": "tenant-a"}
    )
    assert in_audience.status_code == 200, in_audience.text
    out = await api_only.client.post(
        PATH, json=body(), headers={**mjv, "x-customer-id": "tenant-b"}
    )
    assert out.status_code == 403
    alone = await api_only.client.post(PATH, json=body(), headers=mjv)
    assert alone.status_code == 422
    assert alone.json()["code"] == "validation_error"


async def test_auth(api_only: Api) -> None:
    assert (await api_only.client.post(PATH, json=body())).status_code == 401
    reader = api_only.headers(scope="runs:read")
    assert (await api_only.client.post(PATH, json=body(), headers=reader)).status_code == 403


@pytest.mark.parametrize(
    "payload",
    [
        {"challenge": "   ", "squad": WORKFLOW_KEY},
        {"challenge": "x", "squad": WORKFLOW_KEY, "models": {"a": "b"}},
        {"challenge": "x", "squad": WORKFLOW_KEY, "hitl": True},
        {"challenge": "x"},
        {"squad": WORKFLOW_KEY},
    ],
)
async def test_invalid_body_is_422(api_only: Api, payload: dict[str, object]) -> None:
    response = await api_only.client.post(PATH, json=payload, headers=api_only.headers())
    assert response.status_code == 422, response.text


async def test_unknown_squad_is_404(api_only: Api) -> None:
    response = await api_only.client.post(
        PATH, json=body(squad="nao-existe"), headers=api_only.headers()
    )
    assert response.status_code == 404


@pytest.mark.parametrize(
    "path", ["/squad/v2/sessions", "/squad/v1/session/run", "/squad/v1/sessions"]
)
async def test_old_paths_are_not_served(api_only: Api, path: str) -> None:
    response = await api_only.client.post(path, json=body(), headers=api_only.headers())
    # ``/squad/v1/session/run`` matches ``/squad/v1/session/{id}``, served for GET, PATCH and
    # DELETE (W7), so the router answers 405 to a POST there; either way the old run path is
    # not served.
    expected = {404, 405} if path == "/squad/v1/session/run" else {404}
    assert response.status_code in expected


async def test_route_is_out_of_the_openapi_document(api_only: Api) -> None:
    assert PATH not in api_only.app.openapi()["paths"]
