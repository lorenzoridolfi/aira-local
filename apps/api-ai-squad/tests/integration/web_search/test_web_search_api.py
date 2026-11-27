"""Exercise the real authentication, PostgreSQL, SQS and application composition."""

import asyncio
import json
import os
from pathlib import Path
from time import monotonic, sleep
from typing import Any
from uuid import UUID, uuid4

import asyncpg
import httpx
import jwt
import pytest
from app.bootstrap.settings import Settings
from app.main import create_app
from fastapi.testclient import TestClient

ROUTE = "/squad/v1/web-search"


@pytest.fixture(scope="module")
def identities() -> dict[str, Any]:
    """Login using the three independently provisioned test identities."""
    result = {}
    with httpx.Client(base_url=os.environ["WEB_SEARCH_TEST_GATEWAY_URL"]) as client:
        for name, identity in json.loads(os.environ["WEB_SEARCH_TEST_IDENTITIES"]).items():
            response = client.post(
                "/auth/login",
                json={"email": identity["email"], "password": identity["password"]},
            )
            assert response.status_code == 200
            token = response.json()["access_token"]
            claims = jwt.decode(token, options={"verify_signature": False})
            result[name] = {
                "headers": {"Authorization": f"Bearer {token}"},
                "tenant": claims["tenant_id"],
                "user": claims["sub"],
            }
    return result


@pytest.fixture
def fixture_text() -> str:
    """Use the existing input rather than synthesize a recorded response."""
    return Path(os.environ["WEB_SEARCH_TEST_FIXTURE"]).read_text()


@pytest.fixture
def settings() -> Settings:
    """Compose the native local settings explicitly after pytest isolates its environment."""
    return Settings(_env_file=Path(".env"))


async def persisted(request_id: str) -> Any:
    """Read committed job state from an independent database connection."""
    connection = await asyncpg.connect(os.environ["WEB_SEARCH_TEST_DATABASE_URL"])
    try:
        return await connection.fetchrow(
            "SELECT *, input::text AS original FROM web_search.requests WHERE id=$1",
            UUID(request_id),
        )
    finally:
        await connection.close()


def test_route_contract_and_tenant_isolation(
    identities: dict[str, Any], fixture_text: str, settings: Settings
) -> None:
    """Verify validation, real dispatch and the two tenant-scoped queries."""
    customer = identities["customer"]
    other = identities["another_customer"]
    admin = identities["administrator"]
    headers = {**customer["headers"], "Content-Type": "application/json"}
    with TestClient(create_app(settings)) as client:
        assert client.post(ROUTE, content=fixture_text).status_code == 401
        assert (
            client.post(
                ROUTE,
                content=fixture_text,
                headers={"Authorization": "Bearer invalid", "Content-Type": "application/json"},
            ).status_code
            == 401
        )
        valid = json.loads(fixture_text)
        invalid = [
            {**valid, "tenant_id": customer["tenant"]},
            {**valid, "perguntas": {}},
            {**valid, "perguntas": {"B1": 1}},
            {**valid, "contexto": {"unknown": "value"}},
            {**valid, "busca_web": {"unknown": True}},
            {**valid, "busca_web": {"dominios": "accenture.com"}},
            {**valid, "busca_web": {"dominios": [1]}},
            {**valid, "busca_web": {
                "dominios": ["accenture.com"], "buscar_apenas_nos_sites_listados": 1,
            }},
        ]
        for body in invalid:
            assert client.post(ROUTE, json=body, headers=customer["headers"]).status_code == 422
        assert client.post(ROUTE, json=valid, headers=admin["headers"]).status_code == 403
        response = client.post(ROUTE, content=fixture_text, headers=headers)
        assert response.status_code == 202, response.text
        body = response.json()
        request_id = body["request_id"]
        assert body == {"request_id": request_id, "status": "QUEUED"}
        assert response.headers["Location"] == f"{ROUTE}/{request_id}"
        assert UUID(request_id).version == 4
        location = response.headers["Location"]
        result_url = f"{location}/result"
        for url in (location, result_url):
            assert client.get(url, headers=other["headers"]).status_code == 404
            absent = client.get(url.replace(request_id, str(uuid4())), headers=customer["headers"])
            inaccessible = client.get(url, headers=other["headers"])
            assert absent.json() == inaccessible.json()
            assert client.get(url, headers=admin["headers"]).status_code == 403
        selected = {**admin["headers"], "x-customer-id": customer["tenant"]}
        assert client.get(location, headers=selected).status_code == 200
        assert (
            client.get(
                location,
                headers={**other["headers"], "x-customer-id": customer["tenant"]},
            ).status_code
            == 404
        )
        deadline = monotonic() + float(os.environ["WEB_SEARCH_TEST_WAIT_SECONDS"])
        while True:
            status = client.get(location, headers=customer["headers"]).json()
            if status["status"] in {"FAILED", "COMPLETED"}:
                break
            assert monotonic() < deadline
            sleep(float(os.environ["WEB_SEARCH_TEST_POLL_SECONDS"]))
        assert status["status"] == "FAILED"  # replay deliberately has no reference
        assert set(status["error"]) == {"code", "message", "stage", "question_id"}
        conflict = client.get(result_url, headers=customer["headers"])
        assert conflict.status_code == 409
        assert conflict.json() == {"request_id": request_id, "status": "FAILED"}
    # The Lambda was able to read and update the committed job after dispatch.
    row = asyncio.run(persisted(request_id))
    assert row["tenant_id"] == customer["tenant"]
    assert row["user_id"] == customer["user"]
    assert row["idempotency_key"] == request_id
    assert row["original"] == fixture_text
    assert row["status"] == "FAILED"


def test_source_policy_preserves_input_and_rejects_missing_flag_asynchronously(
    identities: dict[str, Any], fixture_text: str, settings: Settings,
) -> None:
    """Accept the structural contract and leave semantic rejection to preparation."""
    original = json.dumps({
        **json.loads(fixture_text),
        "busca_web": {"dominios": ["Gov.BR"]},
    })
    headers = {**identities["customer"]["headers"], "Content-Type": "application/json"}
    with TestClient(create_app(settings)) as client:
        response = client.post(ROUTE, content=original, headers=headers)
        assert response.status_code == 202
        request_id = response.json()["request_id"]
        deadline = monotonic() + float(os.environ["WEB_SEARCH_TEST_WAIT_SECONDS"])
        while True:
            status = client.get(response.headers["Location"], headers=headers).json()
            if status["status"] in {"FAILED", "COMPLETED"}:
                break
            assert monotonic() < deadline
            sleep(float(os.environ["WEB_SEARCH_TEST_POLL_SECONDS"]))
        assert status["status"] == "FAILED"
        assert status["error"]["code"] == "ContractError"
        assert "buscar_apenas_nos_sites_listados" in status["error"]["message"]
    assert asyncio.run(persisted(request_id))["original"] == original


@pytest.mark.asyncio
async def test_dispatch_failure(
    identities: dict[str, Any], fixture_text: str, settings: Settings
) -> None:
    """A real SQS rejection leaves the already inserted job FAILED."""
    queue = settings.web_search_entry_queue_url
    assert queue
    bad_settings = settings.model_copy(
        update={"web_search_entry_queue_url": f"{queue}-missing-{uuid4().hex}"}
    )
    customer = identities["customer"]
    connection = await asyncpg.connect(os.environ["WEB_SEARCH_TEST_DATABASE_URL"])
    try:
        before = await connection.fetchval("SELECT now()")
        with TestClient(create_app(bad_settings)) as client:
            response = client.post(
                ROUTE,
                content=fixture_text,
                headers={**customer["headers"], "Content-Type": "application/json"},
            )
            assert response.status_code == 503
            rows = await connection.fetch(
                """SELECT id, status, error FROM web_search.requests
                   WHERE tenant_id=$1 AND created_at >= $2""",
                customer["tenant"],
                before,
            )
            assert len(rows) == 1
            row = rows[0]
            assert row["status"] == "FAILED"
            assert json.loads(row["error"])["code"] == "DispatchFailed"
            location = f"{ROUTE}/{row['id']}"
            assert client.get(location, headers=customer["headers"]).status_code == 200
            assert client.get(f"{location}/result", headers=customer["headers"]).status_code == 409
    finally:
        await connection.close()
