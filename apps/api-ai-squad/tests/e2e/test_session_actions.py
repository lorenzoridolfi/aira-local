"""W7 end to end: the canvas session actions with the legacy bodies (RT-01..RT-05).

The committee squad is written through the admin API (``test_graph_session.seed_committee``)
and runs on the ``graph`` engine with the fake LLM, in the app's worker (``APP_MODE=all``).
Every route goes through the JWT of the real app; a session of another tenant is a 404.
"""

import asyncio
from uuid import UUID, uuid4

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
    turn_steps,
    unpause,
)

__all__ = ["api_graph"]

KNOWLEDGE = "/squad/v1/knowledge"
FAKE_CHAT = "Resposta simulada (LLM_PROVIDER=fake). A sessão não cobre esta pergunta em detalhe."
OTHER_TENANT = {"tenant_id": "tenant-b"}


async def finished_session(api: Api) -> str:
    await seed_committee(api)
    session_id = await create(api)
    frames = await follow(api, session_id)
    assert frames[-1][1]["status"] == "done", frames[-1]
    return session_id


async def test_chat_answers_stores_and_lists_the_conversation(api_graph: Api) -> None:
    session_id = await finished_session(api_graph)
    chat = f"{PATH}/{session_id}/chat"
    headers = api_graph.headers()

    assert (await api_graph.client.get(chat, headers=headers)).json() == []
    answered = await api_graph.client.post(
        chat, json={"question": " Qual o primeiro passo? "}, headers=headers
    )

    assert answered.status_code == 200, answered.text
    assert answered.json() == {
        "answer": FAKE_CHAT,
        "destino": "pergunta",
        "momento": None,  # a delivered session: nothing can enter the run (AD-15)
        "efeito": None,
    }
    history = await api_graph.client.get(chat, headers=headers)
    assert history.status_code == 200
    assert history.json() == [
        {"role": "user", "text": "Qual o primeiro passo?", "destino": None, "efeito": None},
        {"role": "assistant", "text": FAKE_CHAT, "destino": "pergunta", "efeito": None},
    ]


async def test_chat_refuses_blank_questions_and_hides_other_sessions(api_graph: Api) -> None:
    session_id = await finished_session(api_graph)
    chat = f"{PATH}/{session_id}/chat"

    blank = await api_graph.client.post(chat, json={"question": "  "}, headers=api_graph.headers())
    missing = await api_graph.client.post(chat, json={}, headers=api_graph.headers())
    foreign = await api_graph.client.post(
        chat, json={"question": "oi"}, headers=api_graph.headers(**OTHER_TENANT)
    )
    foreign_history = await api_graph.client.get(chat, headers=api_graph.headers(**OTHER_TENANT))
    unknown = await api_graph.client.post(
        f"{PATH}/{uuid4()}/chat", json={"question": "oi"}, headers=api_graph.headers()
    )
    malformed = await api_graph.client.get(f"{PATH}/abc123/chat", headers=api_graph.headers())
    anonymous = await api_graph.client.get(chat)

    assert (blank.status_code, missing.status_code) == (422, 422)
    assert {foreign.status_code, foreign_history.status_code, unknown.status_code} == {404}
    assert malformed.status_code == 404
    assert anonymous.status_code == 401
    history = await api_graph.client.get(chat, headers=api_graph.headers())
    assert history.json() == []


async def test_knowledge_returns_the_slice_the_admin_published(api_graph: Api) -> None:
    await seed_committee(api_graph)

    found = await api_graph.client.get(
        f"{KNOWLEDGE}/setor-financeiro/tendencias.md", headers=api_graph.headers()
    )
    missing = await api_graph.client.get(
        f"{KNOWLEDGE}/setor-financeiro/nao-existe.md", headers=api_graph.headers()
    )
    anonymous = await api_graph.client.get(f"{KNOWLEDGE}/setor-financeiro/tendencias.md")

    assert found.status_code == 200, found.text
    assert found.json() == {
        "ref": "setor-financeiro/tendencias.md",
        "dossie": "setor-financeiro",
        "arquivo": "tendencias.md",
        "titulo": "Tendências",
        "markdown": "# Tendências\nOpen finance.",
    }
    assert missing.status_code == 404
    assert anonymous.status_code == 401


async def test_rename_rewrites_the_challenge_the_session_shows(api_graph: Api) -> None:
    session_id = await finished_session(api_graph)
    detail = f"{PATH}/{session_id}"

    renamed = await api_graph.client.patch(
        detail, json={"challenge": "  Open finance em 2027  "}, headers=api_graph.headers()
    )
    blank = await api_graph.client.patch(
        detail, json={"challenge": " "}, headers=api_graph.headers()
    )
    foreign = await api_graph.client.patch(
        detail, json={"challenge": "x"}, headers=api_graph.headers(**OTHER_TENANT)
    )

    assert renamed.status_code == 200, renamed.text
    assert renamed.json() == {"session_id": session_id, "challenge": "Open finance em 2027"}
    assert (blank.status_code, foreign.status_code) == (422, 404)
    body = (await api_graph.client.get(detail, headers=api_graph.headers())).json()
    assert body["challenge"] == "Open finance em 2027"
    assert body["status"] == "done"


async def test_delete_removes_the_session_and_its_chat(api_graph: Api, db: AsyncEngine) -> None:
    session_id = await finished_session(api_graph)
    detail = f"{PATH}/{session_id}"
    await api_graph.client.post(
        f"{detail}/chat", json={"question": "oi"}, headers=api_graph.headers()
    )

    foreign = await api_graph.client.delete(detail, headers=api_graph.headers(**OTHER_TENANT))
    assert foreign.status_code == 404
    deleted = await api_graph.client.delete(detail, headers=api_graph.headers())

    assert deleted.status_code == 200, deleted.text
    assert deleted.json() == {"deleted": session_id}
    assert (await api_graph.client.get(detail, headers=api_graph.headers())).status_code == 404
    assert (await api_graph.client.delete(detail, headers=api_graph.headers())).status_code == 404
    assert await turn_steps(db, UUID(session_id)) == []


async def test_a_paused_session_resumes_to_the_end_and_a_cancelled_one_is_final(
    api_graph: Api, db: AsyncEngine
) -> None:
    """PAU-03/04/11/12: the pause discards the call in flight, keeps the closed phases and the
    resumed session ends without calling them again (the cancel-then-rerun path this test
    used before is gone: a cancelled session is final, CAN-02)."""
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    rerun = f"{PATH}/{session_id}/rerun"
    async with asyncio.timeout(60):
        await gated.held.wait()

    await pause_until_stopped(api_graph, session_id, gated)

    assert (await run_status(db, run_id))[0] == "PAUSED"
    assert (await turn_steps(db, run_id))[-1][1] == "RUNNING"  # cut, left to redo
    foreign = await api_graph.client.delete(
        f"{PATH}/{session_id}/pause", headers=api_graph.headers(**OTHER_TENANT)
    )
    assert foreign.status_code == 404
    assert await unpause(api_graph, session_id) == {
        "session_id": session_id,
        "status": "running",
        "queue_position": 0,
    }
    frames = await follow(api_graph, session_id)
    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert [d["phase_id"] for n, d in frames if n == "phase"] == PHASES
    assert (await run_status(db, run_id))[0] == "COMPLETED"
    turns = await turn_steps(db, run_id)
    assert turns[0] == ("estrategista", "SUCCEEDED", "artifact")  # not called again
    assert {status for _, status, _ in turns} == {"SUCCEEDED"}

    again = await api_graph.client.post(rerun, headers=api_graph.headers())
    assert again.status_code == 409  # a done session is never rerun
