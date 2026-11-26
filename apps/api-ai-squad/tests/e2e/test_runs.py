"""T30 end to end: run routes over the real app, worker and fake LLM."""

import time
from statistics import mean

from app.shared.interfaces.http.problems import PROBLEM_JSON
from tests.e2e.conftest import TENANT, WORKFLOW_KEY, Api, wait_for_status

RUNS = "/api/v1/runs"


def body(**extra: object) -> dict[str, object]:
    return {"workflow_key": WORKFLOW_KEY, "input": {"pergunta": "vale a pena?"}, **extra}


async def test_run_started_over_http_completes(api: Api) -> None:
    response = await api.client.post(RUNS, json=body(), headers=api.headers())
    assert response.status_code == 202
    started = response.json()
    run_id = started["run_id"]
    assert started["status"] == "QUEUED"
    assert response.headers["location"] == f"{RUNS}/{run_id}"
    assert started["links"]["self"] == f"{RUNS}/{run_id}"

    run = await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})
    assert run["status"] == "COMPLETED", run.get("error")
    assert run["workflow_key"] == WORKFLOW_KEY
    assert run["usage"]["llm_calls"] > 0
    assert run["open_human_request"] is None

    steps = (await api.client.get(f"{RUNS}/{run_id}/steps", headers=api.headers())).json()
    kinds = [step["kind"] for step in steps["items"]]
    assert "ORCHESTRATION" in kinds and "TASK" in kinds
    assert [s["sequence"] for s in steps["items"]] == sorted(s["sequence"] for s in steps["items"])
    task = next(s for s in steps["items"] if s["kind"] == "TASK")
    assert task["result_summary"]

    artifact = await api.client.get(
        f"{RUNS}/{run_id}/artifacts/{task['artifact_id']}", headers=api.headers()
    )
    assert artifact.status_code == 200
    assert set(artifact.json()["content"]) >= {"result", "summary", "citations"}


async def test_post_runs_answers_within_300ms(api: Api) -> None:
    durations = []
    for _ in range(10):
        started = time.perf_counter()
        response = await api.client.post(RUNS, json=body(), headers=api.headers())
        durations.append(time.perf_counter() - started)
        assert response.status_code == 202
    assert mean(durations) < 0.3, durations


async def test_idempotency_key_returns_the_same_run(api_only: Api) -> None:
    headers = {**api_only.headers(), "Idempotency-Key": "pedido-42"}
    first = await api_only.client.post(RUNS, json=body(), headers=headers)
    second = await api_only.client.post(RUNS, json=body(), headers=headers)
    assert first.json()["run_id"] == second.json()["run_id"]
    listed = (await api_only.client.get(RUNS, headers=api_only.headers())).json()
    assert len(listed["items"]) == 1


async def test_list_filters_and_paginates(api_only: Api) -> None:
    ids = []
    for _ in range(3):
        response = await api_only.client.post(RUNS, json=body(), headers=api_only.headers())
        ids.append(response.json()["run_id"])
    await api_only.client.post(f"{RUNS}/{ids[0]}/cancel", headers=api_only.headers())

    seen, cursor = [], None
    while True:
        params = {"limit": 2, **({"cursor": cursor} if cursor else {})}
        page = (await api_only.client.get(RUNS, params=params, headers=api_only.headers())).json()
        seen += [item["id"] for item in page["items"]]
        cursor = page["next_cursor"]
        if cursor is None:
            break
    assert sorted(seen) == sorted(ids)

    cancelled = await api_only.client.get(
        RUNS, params={"status": "CANCELLED"}, headers=api_only.headers()
    )
    assert [item["id"] for item in cancelled.json()["items"]] == [ids[0]]
    other = await api_only.client.get(
        RUNS, params={"workflow_key": "nope"}, headers=api_only.headers()
    )
    assert other.json()["items"] == []


async def test_cancel_then_cancel_again_is_409(api_only: Api) -> None:
    run_id = (await api_only.client.post(RUNS, json=body(), headers=api_only.headers())).json()[
        "run_id"
    ]
    cancelled = await api_only.client.post(f"{RUNS}/{run_id}/cancel", headers=api_only.headers())
    assert cancelled.status_code == 202
    assert cancelled.json() == {"run_id": run_id, "status": "CANCELLED"}
    again = await api_only.client.post(f"{RUNS}/{run_id}/cancel", headers=api_only.headers())
    assert again.status_code == 409
    assert again.headers["content-type"] == PROBLEM_JSON


async def test_runs_of_another_tenant_are_not_found(api_only: Api) -> None:
    run_id = (await api_only.client.post(RUNS, json=body(), headers=api_only.headers())).json()[
        "run_id"
    ]
    stranger = api_only.headers(tenant_id="tenant-b")
    for method, path in [
        ("GET", f"{RUNS}/{run_id}"),
        ("GET", f"{RUNS}/{run_id}/steps"),
        ("POST", f"{RUNS}/{run_id}/cancel"),
    ]:
        response = await api_only.client.request(method, path, headers=stranger)
        assert response.status_code == 404, path
    listed = (await api_only.client.get(RUNS, headers=stranger)).json()
    assert listed["items"] == []
    assert TENANT == "tenant-a"


async def test_start_run_errors(api_only: Api) -> None:
    headers = api_only.headers()
    unknown = await api_only.client.post(
        RUNS, json=body(workflow_key="inexistente"), headers=headers
    )
    assert unknown.status_code == 404
    missing_dossier = await api_only.client.post(
        RUNS, json=body(dossier_ids=[999]), headers=headers
    )
    assert missing_dossier.status_code == 422
    too_big = await api_only.client.post(
        RUNS, json=body(input={"texto": "x" * 70_000}), headers=headers
    )
    assert too_big.status_code == 413
    no_scope = await api_only.client.post(RUNS, json=body(), headers=api_only.headers(roles=()))
    assert no_scope.status_code == 403
    bad_limit = await api_only.client.get(RUNS, params={"limit": 101}, headers=headers)
    assert bad_limit.status_code == 422
    bad_cursor = await api_only.client.get(RUNS, params={"cursor": "%%%"}, headers=headers)
    assert bad_cursor.status_code == 422
    extra_field = await api_only.client.post(RUNS, json=body(surprise=1), headers=headers)
    assert extra_field.status_code == 422


async def test_unknown_artifact_is_404(api_only: Api) -> None:
    run_id = (await api_only.client.post(RUNS, json=body(), headers=api_only.headers())).json()[
        "run_id"
    ]
    response = await api_only.client.get(
        f"{RUNS}/{run_id}/artifacts/0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61",
        headers=api_only.headers(),
    )
    assert response.status_code == 404


async def test_openapi_documents_run_routes(api_only: Api) -> None:
    spec = (await api_only.client.get("/openapi.json")).json()
    post = spec["paths"][RUNS]["post"]
    assert {"202", "401", "403", "404", "413", "422"} <= set(post["responses"])
    assert "application/problem+json" in post["responses"]["404"]["content"]
    assert spec["components"]["schemas"]["StartRunRequest"]["examples"]
