"""T35: acceptance criteria of FONTE §14 not already covered by the other e2e modules.

Each test names the criterion it proves. Criteria covered elsewhere: 202 under 300 ms and
the HTTP happy path (``test_runs``), REQUEST_HUMAN (``test_human_and_events``), dossier
isolation (``test_dossiers``), concurrent workers and lease recovery
(``tests/integration/worker``), migrations (``tests/integration/test_migrations.py``).
"""

import asyncio
from collections.abc import Callable
from typing import Any

import jsonschema
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.infrastructure.llm.fake_gateway import DeterministicFakeLlmGateway
from scripts.seed_catalog import WORKFLOW_KEY as SEEDED_WORKFLOW
from scripts.seed_catalog import seed
from tests.e2e.conftest import TENANT, WORKFLOW_KEY, Api, wait_for_status
from tests.e2e.test_human_and_events import parse_sse
from tests.integration.scripts.conftest import script_settings

RUNS = "/api/v1/runs"
HTTP_METHODS = {"get", "post", "put", "patch", "delete"}

type Decide = Callable[[LlmRequest], dict[str, Any] | None]


def _patch_orchestrator(monkeypatch: pytest.MonkeyPatch, decide: Decide) -> None:
    """Replaces the fake orchestrator's decision whenever ``decide`` returns one."""
    original = DeterministicFakeLlmGateway.complete

    async def complete(self: DeterministicFakeLlmGateway, request: LlmRequest) -> LlmResult:
        result = await original(self, request)
        if request.call_role is LlmCallRole.ORCHESTRATOR:
            output = decide(request)
            if output is not None:
                return LlmResult(
                    deployment=result.deployment,
                    usage=result.usage,
                    latency_ms=result.latency_ms,
                    output=output,
                )
        return result

    monkeypatch.setattr(DeterministicFakeLlmGateway, "complete", complete)


def _delegate(participant: str, method: str) -> dict[str, Any]:
    return {
        "action": "DELEGATE",
        "participant_key": participant,
        "method_key": method,
        "instructions": "Faça a análise.",
        "dossier_ids": [],
        "rationale": "teste",
    }


async def _start(api: Api, workflow_key: str = WORKFLOW_KEY) -> str:
    payload = {"workflow_key": workflow_key, "input": {"tema": "crédito"}}
    response = await api.client.post(RUNS, json=payload, headers=api.headers())
    assert response.status_code == 202, response.text
    run_id: str = response.json()["run_id"]
    return run_id


async def _steps(api: Api, run_id: str) -> list[dict[str, Any]]:
    response = await api.client.get(f"{RUNS}/{run_id}/steps?limit=100", headers=api.headers())
    items: list[dict[str, Any]] = response.json()["items"]
    return items


async def test_seeded_example_squad_runs_to_completed(api: Api, migrated_database: str) -> None:
    """Critério 1: o seed carrega um workflow de 2 etapas e 2 participantes, e um run iniciado
    por ``POST /api/v1/runs`` termina ``COMPLETED`` com o LLM falso."""
    await seed(script_settings(migrated_database, local_auth_tenant_id=TENANT))

    run_id = await _start(api, SEEDED_WORKFLOW)
    run = await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})

    assert run["status"] == "COMPLETED", run.get("error")
    tasks = [s for s in await _steps(api, run_id) if s["kind"] == "TASK"]
    assert {t["participant_key"] for t in tasks} == {"analista-de-mercado", "revisor-de-risco"}
    assert all(t["status"] == "SUCCEEDED" for t in tasks)


async def test_decision_outside_the_step_catalog_never_runs_a_task(
    monkeypatch: pytest.MonkeyPatch, api: Api
) -> None:
    """Critério 7: participante ou método fora do catálogo da etapa nunca gera tarefa."""
    # ``critic/rubric`` exists in the squad, but only in the second step.
    _patch_orchestrator(monkeypatch, lambda _: _delegate("critic", "rubric"))

    run_id = await _start(api)
    run = await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})

    assert run["status"] == "FAILED"
    assert run["error"]["reason"] == "invalid_decision"
    assert [s for s in await _steps(api, run_id) if s["kind"] == "TASK"] == []


async def test_repeated_delegations_fail_the_run_with_loop_detected(
    monkeypatch: pytest.MonkeyPatch, api: Api
) -> None:
    """Critério 8: delegações repetidas além do limite encerram o run com ``loop_detected``."""
    _patch_orchestrator(monkeypatch, lambda _: _delegate("analyst", "swot"))

    run_id = await _start(api)
    run = await wait_for_status(api, run_id, {"COMPLETED", "FAILED"})

    assert run["status"] == "FAILED"
    assert run["error"]["reason"] == "loop_detected"
    tasks = [s for s in await _steps(api, run_id) if s["kind"] == "TASK"]
    # max_repeated_delegations=2: the first delegation plus two repetitions ran.
    assert len(tasks) == 3


async def test_cancel_stops_the_run_before_the_next_step(
    monkeypatch: pytest.MonkeyPatch, api: Api
) -> None:
    """Critério 10: o cancelamento interrompe o run antes do próximo passo."""
    original = DeterministicFakeLlmGateway.complete

    async def slow(self: DeterministicFakeLlmGateway, request: LlmRequest) -> LlmResult:
        await asyncio.sleep(0.4)
        return await original(self, request)

    monkeypatch.setattr(DeterministicFakeLlmGateway, "complete", slow)

    run_id = await _start(api)
    async with asyncio.timeout(15):
        while not await _steps(api, run_id):  # noqa: ASYNC110 - waiting for the first step
            await asyncio.sleep(0.05)

    response = await api.client.post(f"{RUNS}/{run_id}/cancel", headers=api.headers())
    assert response.status_code == 202
    await wait_for_status(api, run_id, {"CANCELLED"})
    at_cancel = await _steps(api, run_id)
    await asyncio.sleep(1.5)  # several LLM calls' worth: a live run would have moved on
    later = await _steps(api, run_id)

    assert [s["sequence"] for s in later] == [s["sequence"] for s in at_cancel]
    assert all(s["status"] != "RUNNING" for s in later)
    assert (await wait_for_status(api, run_id, {"CANCELLED"}))["status"] == "CANCELLED"


async def test_without_redis_a_run_still_completes_and_ready_is_degraded(
    api_without_redis: Api,
) -> None:
    """Critério 11: com o Redis indisponível, o run conclui via polling e ``/health/ready``
    informa ``degraded``."""
    run_id = await _start(api_without_redis)
    run = await wait_for_status(api_without_redis, run_id, {"COMPLETED", "FAILED"})
    ready = await api_without_redis.client.get("/health/ready")

    assert run["status"] == "COMPLETED", run.get("error")
    assert ready.status_code == 200
    assert ready.json()["redis"] == "degraded"


async def test_sse_replays_the_whole_run_in_order_and_resumes_mid_stream(api: Api) -> None:
    """Critério 13: o SSE entrega os eventos em ordem e retoma a partir de ``Last-Event-ID``,
    sem repetir nem pular eventos."""
    run_id = await _start(api)
    await wait_for_status(api, run_id, {"COMPLETED"})
    url = f"{RUNS}/{run_id}/events"

    full = parse_sse((await api.client.get(url, headers=api.headers())).text)
    types = [e["event"] for e in full]
    assert types[0] == "run.started" and types[-1] == "run.completed"

    middle = len(full) // 2
    resumed = parse_sse(
        (
            await api.client.get(
                url, headers={**api.headers(), "Last-Event-ID": str(full[middle]["id"])}
            )
        ).text
    )
    assert [e["id"] for e in resumed] == [e["id"] for e in full[middle + 1 :]]


def _resolve(spec: dict[str, Any], schema: dict[str, Any]) -> dict[str, Any]:
    ref = schema.get("$ref")
    if ref is None:
        return schema
    resolved: dict[str, Any] = spec
    for part in ref.removeprefix("#/").split("/"):
        resolved = resolved[part]
    return resolved


def _has_example(spec: dict[str, Any], media: dict[str, Any]) -> bool:
    if "example" in media or "examples" in media:
        return True
    schema = _resolve(spec, media.get("schema", {}))
    if "example" in schema or "examples" in schema:
        return True
    items = schema.get("items")
    return isinstance(items, dict) and bool(_resolve(spec, items).get("examples"))


async def test_openapi_documents_every_route_with_examples(api_only: Api) -> None:
    """Critério 14: o OpenAPI em ``/docs`` descreve todas as rotas com exemplos."""
    spec = (await api_only.client.get("/openapi.json")).json()
    assert (await api_only.client.get("/docs")).status_code == 200
    missing: list[str] = []
    for path, operations in spec["paths"].items():
        for method, operation in operations.items():
            if method not in HTTP_METHODS:
                continue
            where = f"{method.upper()} {path}"
            assert operation.get("summary") or operation.get("description"), where
            body = operation.get("requestBody", {}).get("content", {})
            for media_type, media in body.items():
                if not _has_example(spec, media):
                    missing.append(f"{where} request {media_type}")
            for status, response in operation["responses"].items():
                if not status.startswith("2"):
                    continue
                for media_type, media in response.get("content", {}).items():
                    if media_type == "text/event-stream":
                        continue
                    if not _has_example(spec, media):
                        missing.append(f"{where} {status} {media_type}")
    assert missing == []


async def test_every_schema_example_is_valid_against_its_schema(api_only: Api) -> None:
    """Critério 14 (contraprova): um exemplo inválido documentaria uma API que não existe.

    O FastAPI serializa o OpenAPI com ``exclude_none``: um ``null`` num exemplo some, e um
    campo obrigatório anulável sem valor tornaria o exemplo inválido.
    """
    spec = (await api_only.client.get("/openapi.json")).json()
    for name, schema in spec["components"]["schemas"].items():
        for example in schema.get("examples", []):
            document = {**schema, "components": spec["components"]}
            jsonschema.validate(example, document, cls=jsonschema.Draft202012Validator), name


async def test_no_task_step_ever_references_a_pair_outside_its_step(
    api: Api, db: AsyncEngine
) -> None:
    """Critério 7 (contraprova no banco): em runs normais, toda tarefa usa um par permitido
    na etapa em que foi delegada."""
    run_id = await _start(api)
    await wait_for_status(api, run_id, {"COMPLETED"})
    allowed = {"analise": ("analyst", "swot"), "revisao": ("critic", "rubric")}
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT workflow_step_key, participant_key, method_key FROM ai_crew.orch_run_step"
                " WHERE run_id = :r AND kind = 'TASK'"
            ),
            {"r": run_id},
        )
        for step_key, participant, method in rows:
            assert allowed[step_key] == (participant, method)
