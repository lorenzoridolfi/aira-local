"""T33 end to end: dossier RAG routes, background ingestion, search isolation, run with dossier.

The dossier itself is created by the admin module (``POST /api/v1/admin/dossiers``, A-3), in
the library of the token's tenant (``x-customer-id``), so the tenant may add documents to it.
"""

import asyncio
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.modules.dossiers.domain.dossier import slugify
from tests.e2e.conftest import TENANT, WORKFLOW_KEY, Api, ApiFactory, api_settings, wait_for_status
from tests.fakes.tokens import TokenIssuer
from tests.integration.redis.conftest import redis_url

DOSSIERS = "/api/v1/dossiers"
ADMIN_DOSSIERS = "/api/v1/admin/dossiers"
MAX_BYTES = 4_000
MARKDOWN = "# Crédito rural\n\nTaxa de juros do custeio agrícola.\n\n## Prazos\n\nAté 12 meses."


@pytest.fixture
async def api(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> Api:
    return await start_api(
        api_settings(
            migrated_database,
            issuer,
            redis=redis_url(redis_container),
            dossier_max_bytes=MAX_BYTES,
        )
    )


async def create(api: Api, name: str = "Crédito rural") -> dict[str, Any]:
    """Create the dossier through the admin, owned by ``TENANT``, and return its RAG view."""
    admin = api.headers(roles=("mjv-admin",)) | {"x-customer-id": TENANT}
    created = await api.client.post(
        ADMIN_DOSSIERS, json={"slug": slugify(name), "name": name}, headers=admin
    )
    assert created.status_code == 201, created.text
    sheet = await api.client.get(f"{ADMIN_DOSSIERS}/{slugify(name)}", headers=admin)
    assert sheet.status_code == 200, sheet.text
    view = await api.client.get(f"{DOSSIERS}/{sheet.json()['id']}", headers=api.headers())
    assert view.status_code == 200, view.text
    body: dict[str, Any] = view.json()
    return body


async def add(api: Api, dossier_id: int, content: str = MARKDOWN, **extra: Any) -> Any:
    payload = {"title": "Manual", "content_type": "text/markdown", "content": content, **extra}
    return await api.client.post(
        f"{DOSSIERS}/{dossier_id}/documents", json=payload, headers=api.headers()
    )


async def wait_ready(api: Api, dossier_id: int) -> dict[str, Any]:
    async with asyncio.timeout(30):
        while True:
            body: dict[str, Any] = (
                await api.client.get(f"{DOSSIERS}/{dossier_id}", headers=api.headers())
            ).json()
            statuses = {doc["status"] for doc in body["documents"]}
            if body["ingestion_status"] != "INGESTING" and "PENDING" not in statuses:
                return body
            await asyncio.sleep(0.1)


async def test_document_is_ingested_and_searchable(api: Api) -> None:
    dossier = await create(api)
    assert dossier["ingestion_status"] == "READY"
    assert dossier["shared"] is False

    sent = await add(api, dossier["id"])
    assert sent.status_code == 202
    assert sent.json()["created"] is True

    ready = await wait_ready(api, dossier["id"])
    assert ready["ingestion_status"] == "READY"
    assert [doc["status"] for doc in ready["documents"]] == ["READY"]
    assert ready["total_bytes"] == len(MARKDOWN.encode())

    hits = await api.client.post(
        f"{DOSSIERS}/{dossier['id']}/search",
        json={"query": "taxa de juros", "top_k": 3},
        headers=api.headers(),
    )
    assert hits.status_code == 200
    assert hits.json()
    assert {hit["dossier_id"] for hit in hits.json()} == {dossier["id"]}
    assert hits.json()[0]["section_path"]

    duplicate = await add(api, dossier["id"])
    assert duplicate.status_code == 202
    assert duplicate.json()["created"] is False


async def test_search_never_crosses_dossiers(api: Api) -> None:
    a = await create(api, "A")
    b = await create(api, "B")
    await add(api, a["id"])
    await add(api, b["id"])
    await wait_ready(api, a["id"])
    await wait_ready(api, b["id"])
    hits = await api.client.post(
        f"{DOSSIERS}/{a['id']}/search", json={"query": "crédito rural"}, headers=api.headers()
    )
    assert hits.json()
    assert {hit["dossier_id"] for hit in hits.json()} == {a["id"]}


async def test_run_with_a_ready_dossier_completes(api: Api) -> None:
    dossier = await create(api)
    await add(api, dossier["id"])
    await wait_ready(api, dossier["id"])
    run = await api.client.post(
        "/api/v1/runs",
        json={"workflow_key": WORKFLOW_KEY, "dossier_ids": [dossier["id"]]},
        headers=api.headers(),
    )
    assert run.status_code == 202, run.text
    done = await wait_for_status(api, run.json()["run_id"], {"COMPLETED", "FAILED"})
    assert done["status"] == "COMPLETED", done.get("error")
    assert done["dossier_ids"] == [dossier["id"]]


async def test_dossier_errors(api: Api) -> None:
    dossier = await create(api)
    too_big = await add(api, dossier["id"], content="x" * (MAX_BYTES + 1))
    assert too_big.status_code == 413
    pdf = await add(api, dossier["id"], content_type="application/pdf")
    assert pdf.status_code == 422
    empty_query = await api.client.post(
        f"{DOSSIERS}/{dossier['id']}/search", json={"query": ""}, headers=api.headers()
    )
    assert empty_query.status_code == 422
    no_scope = await api.client.post(
        f"{DOSSIERS}/{dossier['id']}/documents",
        json={"title": "t", "content_type": "text/markdown", "content": "x"},
        headers=api.headers(roles=()),
    )
    assert no_scope.status_code == 403
    gone = await api.client.post(DOSSIERS, json={"name": "x"}, headers=api.headers())
    assert gone.status_code == 404  # creation moved to /api/v1/admin/dossiers (A-3)


async def test_dossiers_of_another_tenant_are_not_found(api: Api) -> None:
    dossier = await create(api)
    stranger = api.headers(tenant_id="tenant-b")
    assert (
        await api.client.get(f"{DOSSIERS}/{dossier['id']}", headers=stranger)
    ).status_code == 404
    search = await api.client.post(
        f"{DOSSIERS}/{dossier['id']}/search", json={"query": "x"}, headers=stranger
    )
    assert search.status_code == 404
    upload = await api.client.post(
        f"{DOSSIERS}/{dossier['id']}/documents",
        json={"title": "t", "content": "conteúdo"},
        headers=stranger,
    )
    assert upload.status_code == 404
