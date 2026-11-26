"""Pause / resume / final cancel of a session (spec ``api-ai-squad-v4-pausar-sessao``).

Through the HTTP routes, with the worker in the app and the ``graph`` engine:

- pausing stops the worker at its next safe point, the stream says ``pausing`` → ``paused`` →
  ``running`` and stays open, the chat answers meanwhile and the tenant's next session waits
  (PAU-03, PAU-05, PAU-06, PAU-11, PAU-17, PAU-19, PAU-20);
- cancelling the paused session frees the tenant's slot and is final: its rerun is a 409
  (PAU-14, CAN-02);
- the conflicts and the tenant check of both routes (PAU-07, PAU-08, PAU-13).
"""

import asyncio
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api
from tests.e2e.test_graph_session import (
    PATH,
    PHASES,
    analyst_turn,
    api_graph,
    create,
    follow,
    gate_llm,
    pause_until_stopped,
    run_status,
    seed_committee,
    unpause,
)

__all__ = ["api_graph"]

OTHER_TENANT = {"tenant_id": "tenant-b"}
FAKE_CHAT = "Resposta simulada (LLM_PROVIDER=fake). A sessão não cobre esta pergunta em detalhe."


async def detail_of(api: Api, session_id: str) -> dict[str, Any]:
    response = await api.client.get(f"{PATH}/{session_id}", headers=api.headers())
    assert response.status_code == 200, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_pause_chat_and_resume_while_the_tenant_queue_waits(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    # Subscribed before the pause: ``httpx.ASGITransport`` buffers the body, so the frames of
    # this stream arrive together once the session ended.
    live = asyncio.create_task(follow(api_graph, session_id))
    await asyncio.sleep(0.2)

    await pause_until_stopped(api_graph, session_id, gated)

    again = await api_graph.client.post(f"{PATH}/{session_id}/pause", headers=api_graph.headers())
    assert again.json() == {"session_id": session_id, "status": "paused"}  # idempotent
    behind = await create(api_graph)
    await asyncio.sleep(0.5)  # a worker would have taken it by now if the slot were free
    assert (await detail_of(api_graph, behind))["status"] == "queued"
    assert (await detail_of(api_graph, behind))["queue_position"] == 1
    assert (await run_status(db, UUID(behind)))[0] == "QUEUED"
    asked = await api_graph.client.post(
        f"{PATH}/{session_id}/chat",
        json={"question": "O que já saiu?"},
        headers=api_graph.headers(),
    )
    assert asked.status_code == 200, asked.text
    assert asked.json() == {
        "answer": FAKE_CHAT,
        "destino": "pergunta",  # the local fake: a message ending in "?" is a question
        "momento": "pausada",
        "efeito": None,
    }
    assert (await run_status(db, run_id))[0] == "PAUSED"  # the chat never moves the engine

    assert (await unpause(api_graph, session_id))["status"] == "running"

    async with asyncio.timeout(90):
        frames = await live
    pauses = [data["status"] for name, data in frames if name == "pause"]
    # The stream re-reads on an event or every few seconds: it may see the pause only as
    # ``pausing`` (the worker's release publishes nothing), but always ends it with ``running``.
    assert pauses[-1] == "running"
    assert pauses[:-1] and set(pauses[:-1]) <= {"pausing", "paused"}
    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert [d["phase_id"] for n, d in frames if n == "phase"] == PHASES
    assert (await run_status(db, run_id))[0] == "COMPLETED"
    # The tenant's slot is free again: the session behind runs to the end too.
    assert (await follow(api_graph, behind))[-1][1]["status"] == "done"


async def test_cancelling_a_paused_session_frees_the_queue_and_is_final(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api_graph, session_id, gated)
    behind = await create(api_graph)

    cancelled = await api_graph.client.post(
        f"{PATH}/{session_id}/cancel", headers=api_graph.headers()
    )

    assert cancelled.status_code == 200, cancelled.text
    assert (await follow(api_graph, session_id))[-1] == ("ended", {"status": "interrupted"})
    assert (await follow(api_graph, behind))[-1][1]["status"] == "done"
    rerun = await api_graph.client.post(f"{PATH}/{session_id}/rerun", headers=api_graph.headers())
    assert rerun.status_code == 409, rerun.text
    assert "cancelada" in rerun.text
    unpaused = await api_graph.client.delete(
        f"{PATH}/{session_id}/pause", headers=api_graph.headers()
    )
    assert unpaused.status_code == 409
    assert (await run_status(db, UUID(session_id)))[0] == "CANCELLED"


async def test_pause_and_resume_conflicts_and_tenant_check(api_graph: Api) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    pause = f"{PATH}/{session_id}/pause"
    async with asyncio.timeout(60):
        await gated.held.wait()

    not_paused = await api_graph.client.delete(pause, headers=api_graph.headers())
    foreign = await api_graph.client.post(pause, headers=api_graph.headers(**OTHER_TENANT))
    malformed = await api_graph.client.post(f"{PATH}/abc/pause", headers=api_graph.headers())

    assert not_paused.status_code == 409 and "não está pausada" in not_paused.text
    assert foreign.status_code == 404
    assert malformed.status_code == 404
    gated.release.set()
    frames = await follow(api_graph, session_id)
    assert frames[-1][1]["status"] == "done"
    done = await api_graph.client.post(pause, headers=api_graph.headers())
    assert done.status_code == 409 and "não está em execução" in done.text
