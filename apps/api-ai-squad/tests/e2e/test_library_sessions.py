"""``GET /squad/v1/session`` end to end (spec ``api-ai-squad-v4-library-sessions``, LIB-03).

The real app over the migrated ``ai_crew``; runs are arranged with plain SQL so tenants,
statuses and timestamps are exact. The ``db`` fixture also seeds the ``committee`` squad for
``tenant-a`` (without runs); the tenants here are ``t-1``/``t-2``.
"""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.admin.sql_seed import Sql

PATH = "/squad/v1/session"
KEYS = {"id", "squad", "squad_slug", "recipe", "challenge", "status", "created", "queue_position"}
T0 = datetime(2026, 10, 8, 12, 0, tzinfo=UTC)


@dataclass
class History:
    api: Api
    runs: dict[str, UUID]

    def headers(self, *, roles: tuple[str, ...], tenant: str = "t-1", customer: str = "") -> Any:
        headers = self.api.headers(roles=roles, tenant_id=tenant)
        if customer:
            headers["x-customer-id"] = customer
        return headers

    async def sessions(self, **headers: Any) -> list[dict[str, Any]]:
        response = await self.api.client.get(PATH, headers=self.headers(**headers))
        assert response.status_code == 200, response.text
        body: list[dict[str, Any]] = response.json()
        assert isinstance(body, list)
        return body


async def _run(
    sql: Sql,
    run_id: str,
    *,
    tenant: str,
    squad: tuple[int, int],
    slug: str,
    status: str,
    minutes: int,
    run_input: dict[str, Any],
) -> UUID:
    rid = UUID(run_id)
    squad_id, version_id = squad
    await sql.insert(
        "orch_run",
        id=rid,
        squad_id=squad_id,
        squad_version_id=version_id,
        workflow_key=slug,
        workflow_version=1,
        tenant_id=tenant,
        status=status,
        input=run_input,
        limits={"max_steps": 50, "segredo": "limite"},
        usage={"llm_calls": 7},
        created_by="user-1",
        created_at=T0 + timedelta(minutes=minutes),
        updated_at=T0 + timedelta(minutes=minutes),
    )
    return rid


@pytest.fixture
async def history(
    start_api: ApiFactory, db: AsyncEngine, migrated_database: str, issuer: TokenIssuer
) -> History:
    sql = Sql(db)
    committee = await sql.squad(
        "opportunity-committee", name="Comitê de Oportunidades", recipe_origin="crisis-committee"
    )
    focus = await sql.squad("focus-group", tenant="t-2", name="Grupo Focal")
    runs = {
        "t1_old": await _run(
            sql,
            "01920000-0000-7000-8000-000000000001",
            tenant="t-1",
            squad=committee,
            slug="opportunity-committee",
            status="COMPLETED",
            minutes=0,
            run_input={"challenge": "Vale entrar no crédito rural?", "tema": "x"},
        ),
        "t1_new": await _run(
            sql,
            "01920000-0000-7000-8000-000000000002",
            tenant="t-1",
            squad=committee,
            slug="opportunity-committee",
            status="WAITING_HUMAN",
            minutes=10,
            run_input={"pergunta": "Expandir para o Nordeste?"},
        ),
        "t2": await _run(
            sql,
            "01920000-0000-7000-8000-000000000003",
            tenant="t-2",
            squad=focus,
            slug="focus-group",
            status="CANCELLED",
            minutes=5,
            run_input={},
        ),
    }
    api = await start_api(api_settings(migrated_database, issuer, redis=None, app_mode="api"))
    return History(api=api, runs=runs)


async def test_lists_the_tenant_runs_newest_first_with_the_exact_legacy_shape(
    history: History,
) -> None:
    body = await history.sessions(roles=("cliente",), tenant="t-1")

    assert body == [
        {
            "id": str(history.runs["t1_new"]),
            "squad": "Comitê de Oportunidades",
            "squad_slug": "opportunity-committee",
            "recipe": "crisis-committee",
            "challenge": "Expandir para o Nordeste?",
            "status": "awaiting",
            "created": "2026-10-08T12:10:00Z",
            "queue_position": 0,
        },
        {
            "id": str(history.runs["t1_old"]),
            "squad": "Comitê de Oportunidades",
            "squad_slug": "opportunity-committee",
            "recipe": "crisis-committee",
            "challenge": "Vale entrar no crédito rural?",
            "status": "done",
            "created": "2026-10-08T12:00:00Z",
            "queue_position": 0,
        },
    ]


async def test_another_tenant_never_sees_them(history: History) -> None:
    body = await history.sessions(roles=("cliente",), tenant="t-2")

    assert [s["id"] for s in body] == [str(history.runs["t2"])]
    assert body[0]["squad"] == "Grupo Focal"
    assert (body[0]["recipe"], body[0]["challenge"], body[0]["status"]) == ("", "", "interrupted")


async def test_no_internal_field_leaves(history: History) -> None:
    for tenant in ("t-1", "t-2"):
        response = await history.api.client.get(
            PATH, headers=history.headers(roles=("cliente",), tenant=tenant)
        )
        assert "segredo" not in response.text
        assert "llm_calls" not in response.text
        for item in response.json():
            assert set(item) == KEYS


async def test_mjv_admin_reads_the_customer_of_the_header(history: History) -> None:
    body = await history.sessions(roles=("mjv-admin",), tenant="tenant-mjv", customer="t-2")
    assert [s["id"] for s in body] == [str(history.runs["t2"])]


async def test_other_roles_ignore_the_customer_header(history: History) -> None:
    body = await history.sessions(roles=("cliente",), tenant="t-1", customer="t-2")
    assert [s["id"] for s in body] == [str(history.runs["t1_new"]), str(history.runs["t1_old"])]


async def test_tenant_without_runs_is_an_empty_list(history: History) -> None:
    assert await history.sessions(roles=("cliente",), tenant="t-9") == []


async def test_without_token_is_401(history: History) -> None:
    assert (await history.api.client.get(PATH)).status_code == 401


async def test_without_runs_read_is_403(history: History) -> None:
    headers = history.api.headers(roles=("cliente",), tenant_id="t-1", scope="runs:write")
    response = await history.api.client.get(PATH, headers=headers)
    assert response.status_code == 403


@pytest.mark.parametrize("path", ["/squad/sessions", "/squad/v1/sessions"])
async def test_old_paths_are_not_served(history: History, path: str) -> None:
    response = await history.api.client.get(path, headers=history.headers(roles=("cliente",)))
    assert response.status_code == 404


async def test_route_is_out_of_the_openapi_document(history: History) -> None:
    assert PATH not in history.api.app.openapi()["paths"]
