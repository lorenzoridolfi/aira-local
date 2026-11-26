"""The phase gate of a ``graph`` session end to end (spec ``api-ai-squad-v4-hitl-pausa-da-fase``,
acceptance 1-3): the committee's framing phase is marked to pause in the Studio (``hitl``
``manual``); the worker stops after it, the detail shows the gate, the approval resumes the
session from the next phase and the adjustment reaches the later prompts."""

import asyncio
import copy
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.orchestration.application.ports.outbound.llm import LlmRequest
from tests.e2e.conftest import Api
from tests.e2e.test_graph_session import (
    COMMITTEE,
    PATH,
    PHASES,
    api_graph,
    create,
    follow,
    gate_llm,
    run_status,
    seed_committee,
)

__all__ = ["api_graph"]

ADJUSTMENT = "Foque em PMEs do Nordeste."


def gated_committee() -> dict[str, Any]:
    squad = copy.deepcopy(COMMITTEE)
    squad["phases"][0]["hitl"] = "manual"
    return squad


async def phase_steps(db: AsyncEngine, run_id: UUID) -> list[str]:
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT workflow_step_key FROM ai_crew.orch_run_step"
                " WHERE run_id = :r AND kind = 'PHASE' ORDER BY sequence"
            ),
            {"r": run_id},
        )
        return [str(key) for (key,) in rows]


async def detail_when(api: Api, session_id: str, status: str) -> dict[str, Any]:
    async with asyncio.timeout(60):
        while True:
            response = await api.client.get(f"{PATH}/{session_id}", headers=api.headers())
            assert response.status_code == 200, response.text
            body: dict[str, Any] = response.json()
            if body["status"] == status:
                return body
            await asyncio.sleep(0.1)


async def test_a_marked_phase_pauses_the_session_until_the_user_approves(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph, gated_committee())
    seen: list[LlmRequest] = []
    gate_llm(api_graph, lambda request: seen.append(request) is not None)
    session_id = await create(api_graph)
    approve = f"{PATH}/{session_id}/approve"

    paused = await detail_when(api_graph, session_id, "awaiting")

    # "Briefing aprovado" is not a gate kind the canvas knows: a generic review (HITL-07),
    # with the question the orchestrator asked (the fake provider's two options).
    gate = paused["paused_gate"]
    assert (gate["kind"], gate["phase_id"]) == ("review", "enquadrar")
    assert [o["id"] for o in gate["question"]["options"]] == ["seguir", "ajustar"]
    assert [a["phase_id"] for a in paused["artifacts"]] == ["enquadrar"]
    assert await phase_steps(db, UUID(session_id)) == ["enquadrar"]
    assert await run_status(db, UUID(session_id)) == ("WAITING_HUMAN", "graph")
    calls_at_the_gate = len(seen)

    extra = await api_graph.client.post(approve, json={"hitl": True}, headers=api_graph.headers())
    foreign = await api_graph.client.post(
        approve, json={}, headers=api_graph.headers(tenant_id="tenant-b")
    )
    approved = await api_graph.client.post(
        approve, json={"adjustment": ADJUSTMENT}, headers=api_graph.headers()
    )
    again = await api_graph.client.post(approve, json={}, headers=api_graph.headers())

    assert extra.status_code == 422
    assert foreign.status_code == 404
    assert approved.status_code == 200, approved.text
    assert approved.json() == {"session_id": session_id, "status": "running"}
    assert again.status_code == 409

    frames = await follow(api_graph, session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert await phase_steps(db, UUID(session_id)) == PHASES
    later = seen[calls_at_the_gate:]
    assert later and all(
        ADJUSTMENT in "\n".join(m.content for m in request.messages) for request in later[-1:]
    )
    async with db.connect() as conn:
        status, answer = (
            await conn.execute(
                text("SELECT status, answer FROM ai_crew.orch_human_request WHERE run_id = :r"),
                {"r": UUID(session_id)},
            )
        ).one()
    assert (status, answer) == ("ANSWERED", ADJUSTMENT)
