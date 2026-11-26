"""T31 end to end: REQUEST_HUMAN pause/answer/resume and the SSE event stream."""

import json
from typing import Any

import pytest

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from tests.e2e.conftest import WORKFLOW_KEY, Api, wait_for_status

RUNS = "/api/v1/runs"
QUESTION = "Qual é o apetite de risco do comitê?"


@pytest.fixture
def asks_human_once(monkeypatch: pytest.MonkeyPatch) -> None:
    """The first orchestrator turn asks a human; every other call is the regular fake."""
    original = DeterministicFakeLlmGateway.complete
    asked: list[bool] = []

    async def complete(self: DeterministicFakeLlmGateway, request: LlmRequest) -> LlmResult:
        result = await original(self, request)
        if request.call_role is LlmCallRole.ORCHESTRATOR and not asked:
            asked.append(True)
            output: dict[str, Any] = {
                "action": "REQUEST_HUMAN",
                "participant_key": None,
                "method_key": None,
                "instructions": QUESTION,
                "dossier_ids": [],
                "rationale": "preciso do apetite de risco",
            }
            return LlmResult(
                deployment=result.deployment,
                usage=result.usage,
                latency_ms=result.latency_ms,
                output=output,
            )
        return result

    monkeypatch.setattr(DeterministicFakeLlmGateway, "complete", complete)


async def start(api: Api) -> str:
    response = await api.client.post(
        RUNS, json={"workflow_key": WORKFLOW_KEY, "input": {}}, headers=api.headers()
    )
    assert response.status_code == 202
    run_id: str = response.json()["run_id"]
    return run_id


def parse_sse(text: str) -> list[dict[str, Any]]:
    events = []
    for block in text.replace("\r\n", "\n").split("\n\n"):
        fields: dict[str, str] = {}
        for line in block.split("\n"):
            if not line or line.startswith(":"):
                continue
            name, _, value = line.partition(":")
            fields[name] = value.lstrip(" ")
        if "data" in fields:
            events.append({"id": fields.get("id"), "event": fields.get("event"), **fields})
    return events


async def test_request_human_pauses_and_the_answer_resumes_until_completed(
    asks_human_once: None, api: Api
) -> None:
    run_id = await start(api)
    waiting = await wait_for_status(api, run_id, {"WAITING_HUMAN", "COMPLETED", "FAILED"})
    assert waiting["status"] == "WAITING_HUMAN"
    pending = waiting["open_human_request"]
    assert pending["question"] == QUESTION
    assert pending["status"] == "OPEN"

    listed = await api.client.get(f"{RUNS}/{run_id}/human-requests", headers=api.headers())
    assert [r["id"] for r in listed.json()] == [pending["id"]]

    answer_url = f"{RUNS}/{run_id}/human-requests/{pending['id']}/answer"
    answered = await api.client.post(
        answer_url, json={"answer": "Apetite moderado"}, headers=api.headers()
    )
    assert answered.status_code == 202
    assert answered.json()["answer"] == "Apetite moderado"
    assert answered.json()["answered_by"] == "user-1"

    done = await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})
    assert done["status"] == "COMPLETED", done.get("error")

    again = await api.client.post(answer_url, json={"answer": "de novo"}, headers=api.headers())
    assert again.status_code == 409
    unknown = await api.client.post(
        f"{RUNS}/{run_id}/human-requests/0199a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62/answer",
        json={"answer": "x"},
        headers=api.headers(),
    )
    assert unknown.status_code == 404
    blank = await api.client.post(answer_url, json={"answer": ""}, headers=api.headers())
    assert blank.status_code == 422


async def test_sse_delivers_events_in_order_and_resumes_from_last_event_id(api: Api) -> None:
    run_id = await start(api)
    await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})

    response = await api.client.get(f"{RUNS}/{run_id}/events", headers=api.headers())
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    events = parse_sse(response.text)
    types = [e["event"] for e in events]
    assert types[0] == "run.started"
    assert types[-1] == "run.completed"
    assert {"decision.made", "step.started", "step.completed"} <= set(types)
    payloads = [json.loads(e["data"]) for e in events]
    assert all(
        p["run_id"] == run_id and p["id"] == e["id"] for p, e in zip(payloads, events, strict=True)
    )
    ids = [e["id"] for e in events]
    assert ids == sorted(ids, key=lambda i: tuple(int(part) for part in i.split("-")))

    resumed = await api.client.get(
        f"{RUNS}/{run_id}/events", headers={**api.headers(), "Last-Event-ID": ids[1]}
    )
    assert [e["id"] for e in parse_sse(resumed.text)] == ids[2:]


async def test_sse_of_another_tenant_is_404(api: Api) -> None:
    run_id = await start(api)
    response = await api.client.get(
        f"{RUNS}/{run_id}/events", headers=api.headers(tenant_id="tenant-b")
    )
    assert response.status_code == 404


async def test_sse_without_redis_is_503(api_without_redis: Api) -> None:
    run_id = await start(api_without_redis)
    response = await api_without_redis.client.get(
        f"{RUNS}/{run_id}/events", headers=api_without_redis.headers()
    )
    assert response.status_code == 503
    assert response.json()["code"] == "service_unavailable"
    polled = await api_without_redis.client.get(
        f"{RUNS}/{run_id}", headers=api_without_redis.headers()
    )
    assert polled.status_code == 200


async def test_sse_on_an_active_run_follows_it_until_it_ends(api: Api) -> None:
    run_id = await start(api)
    response = await api.client.get(f"{RUNS}/{run_id}/events", headers=api.headers())
    types = [e["event"] for e in parse_sse(response.text)]
    assert types[0] == "run.started"
    assert types[-1] == "run.completed"
