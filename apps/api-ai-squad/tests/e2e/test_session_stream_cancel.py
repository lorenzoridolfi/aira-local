"""``/squad/v1/session/{id}/{cancel,stream/ticket,stream}`` end to end (spec
``api-ai-squad-v4-session-stream-cancel``, SSC-01..10).

The real app over Postgres and Redis with the seeded squad ``committee`` of ``tenant-a``:
``api`` runs the worker with the fake LLM (the run completes), ``api_only`` has no worker (runs
stay where the API leaves them).
"""

import json
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.run import RunEngineKind, Usage
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.modules.orchestration.infrastructure.persistence.unit_of_work import (
    orchestration_uow_factory,
)
from app.shared.infrastructure.db.engine import create_session_factory
from tests.e2e.conftest import WORKFLOW_KEY, Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.redis.conftest import redis_url

PATH = "/squad/v1/session"


async def create(api: Api) -> str:
    response = await api.client.post(
        PATH, json={"challenge": "vale a pena?", "squad": WORKFLOW_KEY}, headers=api.headers()
    )
    assert response.status_code == 200, response.text
    session_id: str = response.json()["session_id"]
    return session_id


async def ticket(api: Api, session_id: str) -> str:
    response = await api.client.post(f"{PATH}/{session_id}/stream/ticket", headers=api.headers())
    assert response.status_code == 200, response.text
    body = response.json()
    assert set(body) == {"ticket", "expires_in"} and body["expires_in"] == 60
    value: str = body["ticket"]
    return value


async def read_stream(api: Api, session_id: str, value: str) -> list[tuple[str, Any]]:
    frames: list[tuple[str, Any]] = []
    event = ""
    async with api.client.stream(
        "GET", f"{PATH}/{session_id}/stream", params={"ticket": value}, timeout=60
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        async for line in response.aiter_lines():
            if line.startswith("event:"):
                event = line.removeprefix("event:").strip()
            elif line.startswith("data:"):
                frames.append((event, json.loads(line.removeprefix("data:").strip())))
    return frames


# ── cancel ───────────────────────────────────────────────────────────────────


async def test_cancel_answers_the_legacy_body_and_then_409(api_only: Api) -> None:
    session_id = await create(api_only)

    response = await api_only.client.post(f"{PATH}/{session_id}/cancel", headers=api_only.headers())
    assert response.status_code == 200, response.text
    assert response.json() == {"session_id": session_id, "status": "cancelling"}

    sessions = await api_only.client.get("/squad/v1/session", headers=api_only.headers())
    assert sessions.json()[0]["status"] == "interrupted"

    again = await api_only.client.post(f"{PATH}/{session_id}/cancel", headers=api_only.headers())
    assert again.status_code == 409


async def test_cancel_outside_the_tenant_or_malformed_is_404(api_only: Api) -> None:
    session_id = await create(api_only)
    other = api_only.headers(tenant_id="tenant-b")
    for sid, headers in ((session_id, other), ("abc123def456", api_only.headers())):
        response = await api_only.client.post(f"{PATH}/{sid}/cancel", headers=headers)
        assert response.status_code == 404, response.text


async def test_cancel_and_ticket_auth(api_only: Api) -> None:
    session_id = await create(api_only)
    cancel, mint = f"{PATH}/{session_id}/cancel", f"{PATH}/{session_id}/stream/ticket"
    assert (await api_only.client.post(cancel)).status_code == 401
    assert (await api_only.client.post(mint)).status_code == 401
    reader = api_only.headers(scope="runs:read")
    assert (await api_only.client.post(cancel, headers=reader)).status_code == 403
    writer = api_only.headers(scope="runs:write")
    assert (await api_only.client.post(mint, headers=writer)).status_code == 403


# ── ticket + stream ──────────────────────────────────────────────────────────


async def test_ticket_outside_the_tenant_is_404(api_only: Api) -> None:
    session_id = await create(api_only)
    response = await api_only.client.post(
        f"{PATH}/{session_id}/stream/ticket", headers=api_only.headers(tenant_id="tenant-b")
    )
    assert response.status_code == 404


async def test_ticket_without_redis_is_503(api_without_redis: Api) -> None:
    session_id = await create(api_without_redis)
    response = await api_without_redis.client.post(
        f"{PATH}/{session_id}/stream/ticket", headers=api_without_redis.headers()
    )
    assert response.status_code == 503


@pytest.mark.parametrize("value", [None, "", "forjado"])
async def test_stream_without_a_valid_ticket_is_401(api_only: Api, value: str | None) -> None:
    session_id = await create(api_only)
    params = {} if value is None else {"ticket": value}
    response = await api_only.client.get(f"{PATH}/{session_id}/stream", params=params)
    assert response.status_code == 401


async def test_ticket_opens_one_stream_of_its_own_session(api_only: Api) -> None:
    session_id, other_id = await create(api_only), await create(api_only)
    value = await ticket(api_only, session_id)

    wrong = await api_only.client.get(f"{PATH}/{other_id}/stream", params={"ticket": value})
    assert wrong.status_code == 401  # bound to its session — and now consumed
    reused = await api_only.client.get(f"{PATH}/{session_id}/stream", params={"ticket": value})
    assert reused.status_code == 401


async def test_stream_of_a_cancelled_session_catches_up_and_ends_interrupted(
    api_only: Api,
) -> None:
    session_id = await create(api_only)
    await api_only.client.post(f"{PATH}/{session_id}/cancel", headers=api_only.headers())

    frames = await read_stream(api_only, session_id, await ticket(api_only, session_id))

    assert frames[0][0] == "plan"
    assert frames[0][1]["session_id"] == session_id
    assert frames[-1] == ("ended", {"status": "interrupted"})


async def test_stream_follows_the_run_to_the_end(api: Api) -> None:
    session_id = await create(api)

    frames = await read_stream(api, session_id, await ticket(api, session_id))

    names = [name for name, _ in frames]
    assert names[0] == "plan" and names[-1] == "ended"
    plan = frames[0][1]
    phase_ids = [p["phase_id"] for p in plan["phases"]]
    phases = [data for name, data in frames if name == "phase"]
    assert [p["phase_id"] for p in phases] == phase_ids  # one card per step, in order, once
    assert all(set(p) == {"phase_id", "name", "primitive", "text", "contributors"} for p in phases)
    assert any(p["text"] for p in phases)
    ended = frames[-1][1]
    assert ended["status"] == "done"
    assert ended["readout_format"] == "artefatos"
    assert ended["readout"].startswith(f"## {plan['phases'][0]['name']}")
    body = json.dumps(frames)
    for secret in ("tenant-a", "model", "tokens", "cost", "vale a pena?"):
        assert secret not in body


async def test_routes_are_out_of_the_openapi_document(api_only: Api) -> None:
    paths = api_only.app.openapi()["paths"]
    assert not [p for p in paths if p.startswith(PATH)]


@pytest.mark.parametrize("old", ["/squad/v1/session/run", "/squad/v1/sessions"])
@pytest.mark.parametrize("action", ["cancel", "stream/ticket"])
async def test_previous_paths_are_not_served(api_only: Api, old: str, action: str) -> None:
    session_id = await create(api_only)
    response = await api_only.client.post(
        f"{old}/{session_id}/{action}", headers=api_only.headers()
    )
    assert response.status_code == 404


# ── detail ───────────────────────────────────────────────────────────────────


async def test_detail_of_a_queued_session(api_only: Api) -> None:
    session_id = await create(api_only)

    response = await api_only.client.get(f"{PATH}/{session_id}", headers=api_only.headers())

    assert response.status_code == 200, response.text
    assert response.json() == {
        "session_id": session_id,
        "squad": response.json()["squad"],
        "squad_slug": WORKFLOW_KEY,
        "recipe": "",
        "challenge": "vale a pena?",
        # SDC-01: no attachment, no context.
        "challenge_context": None,
        "status": "running",
        "queue_position": 0,
        "error": None,
        "paused_gate": None,
        # PAU-15: only a ``paused`` session whose worker has not stopped yet is pausing.
        "pausing": False,
        "artifacts": [],
        "readout": "",
        "deliverable": None,
    }
    assert response.json()["squad"]


async def test_detail_of_a_completed_session_matches_the_stream(api: Api) -> None:
    session_id = await create(api)
    frames = await read_stream(api, session_id, await ticket(api, session_id))

    detail = (await api.client.get(f"{PATH}/{session_id}", headers=api.headers())).json()

    assert detail["status"] == "done"
    assert detail["artifacts"] == [data for name, data in frames if name == "phase"]
    assert detail["readout"] == frames[-1][1]["readout"]
    assert detail["readout_format"] == "artefatos"


async def test_detail_outside_the_tenant_malformed_or_without_auth(api_only: Api) -> None:
    session_id = await create(api_only)
    detail = f"{PATH}/{session_id}"
    other = api_only.headers(tenant_id="tenant-b")
    assert (await api_only.client.get(detail, headers=other)).status_code == 404
    malformed = await api_only.client.get(f"{PATH}/abc123def456", headers=api_only.headers())
    assert malformed.status_code == 404
    assert (await api_only.client.get(detail)).status_code == 401
    writer = api_only.headers(scope="runs:write")
    assert (await api_only.client.get(detail, headers=writer)).status_code == 403


async def test_triage_is_not_read_as_a_session_id(api_only: Api) -> None:
    response = await api_only.client.get(f"{PATH}/triage", headers=api_only.headers())
    assert response.status_code == 200
    assert set(response.json()) == {"analysis", "match", "finalize", "checkpoint"}


# ── graph runs (LG-50..52) ───────────────────────────────────────────────────


@pytest.fixture
async def api_graph(
    start_api: ApiFactory,
    db: AsyncEngine,
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
) -> Api:
    """No worker and new runs recorded on the ``graph`` engine: the test writes what the
    graph engine would (it does not exist yet), straight through the repositories."""
    return await start_api(
        api_settings(
            migrated_database,
            issuer,
            redis=redis_url(redis_container),
            app_mode="api",
            run_engine_default="graph",
        )
    )


ANALYSIS = PhaseArtifactContent(
    text="### analyst\nSWOT sólida.",
    primitive="lens",
    contributors=("analyst", "critic"),
    contributors_ok=1,
    contributors_total=2,
)
SYNTHESIS = PhaseArtifactContent(text="# Recomendação\n\nSeguir.", primitive="synthesis")


async def close_graph_phases(db: AsyncEngine, session_id: str) -> None:
    """The PHASE step + artifact of each committee phase, then the run completed."""
    uow_factory = orchestration_uow_factory(create_session_factory(db))
    now = datetime.now(UTC)
    phases = (
        ("analise", ANALYSIS.to_json() | {"model": "gpt-x"}),
        ("revisao", SYNTHESIS.to_json()),
    )
    async with uow_factory() as uow:
        run = await uow.runs.get(UUID(session_id))
        assert run is not None and run.engine is RunEngineKind.GRAPH
        run.start(owner="e2e", lease_expires_at=now + timedelta(minutes=1), now=now)
        for sequence, (phase_key, content) in enumerate(phases):
            step = RunStep.begin_phase_scoped(
                step_id=uuid4(),
                run_id=run.id,
                sequence=sequence,
                kind=StepKind.PHASE,
                phase_key=phase_key,
                now=now,
            )
            artifact = Artifact.create(
                artifact_id=uuid4(), run_id=run.id, step_id=step.id, content=content, now=now
            )
            await uow.steps.add(step)
            await uow.artifacts.put(artifact)
            step.succeed_with_artifact(
                summary=phase_key, artifact_id=artifact.id, usage=Usage.zero(), now=now
            )
            await uow.steps.save(step)
            run.advance_step(total_steps=len(phases), now=now)
        await uow.runs.save(run, owner=None)
        await uow.commit()


async def test_graph_session_streams_phase_artifacts_and_the_synthesis_readout(
    api_graph: Api, db: AsyncEngine
) -> None:
    session_id = await create(api_graph)
    await close_graph_phases(db, session_id)

    frames = await read_stream(api_graph, session_id, await ticket(api_graph, session_id))

    phases = [data for name, data in frames if name == "phase"]
    assert phases == [
        {"phase_id": "analise", "name": "Analisar", **ANALYSIS.to_json()},
        {"phase_id": "revisao", "name": "Revisar", **SYNTHESIS.to_json()},
    ]
    assert frames[-1] == (
        "ended",
        {"status": "done", "readout": SYNTHESIS.text, "readout_format": "markdown"},
    )
    body = json.dumps(frames)
    for secret in ("tenant-a", "model", "gpt-x", "tokens", "cost", "vale a pena?"):
        assert secret not in body

    detail = await api_graph.client.get(f"{PATH}/{session_id}", headers=api_graph.headers())
    assert detail.status_code == 200, detail.text
    assert detail.json()["artifacts"] == phases
    assert detail.json()["readout"] == SYNTHESIS.text
    assert detail.json()["readout_format"] == "markdown"
