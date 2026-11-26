"""C10: the card of new context to the end of the session (spec ``api-ai-squad-v4-pausar-sessao``,
Parte 2: CTX-01..CTX-16, AD-17..AD-23).

The worker runs the committee squad on the ``graph`` engine with the local fake LLM, held on the
analyst's turn of ``debate`` (phase 3); the chat classifies with the same fake (a message that
does not end with ``?`` is new context). The phase service's and the deliverable's gateways are
wrapped by :class:`RecordingLlm`, which keeps the call-log detail (``fase <key> · …`` or
``entregável · …``) and the text of every request, so the tests read which phase prompted with
the context block and which phase was not called again.

- ``adiante`` from phase 3: phases 4+ and the deliverable carry the block, 1-3 do not (CTX-08);
- ``refazer`` from phase 2: the run goes ``REWINDING``, the stream says ``rewind``, phases 2+
  run again with the block, phase 1 is not called again and the tenant's next session waits
  in the queue the whole time (CTX-09, CTX-12, AD-17..AD-19);
- on a pause: ``refazer`` is recorded and the run stays ``PAUSED``; the resume runs from K
  (CTX-11, AD-20). A card opened on the pause and clicked after a resume that sent the run back
  to the queue is accepted too: the next claim applies the rewind;
- a choice after the cancel is a 409 and the card reads ``expirado`` (CTX-14, AD-23).
"""

import asyncio
import re
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.run_context import CONTEXT_BLOCK_HEADING
from app.shared.application.llm_call_context import current_call_context
from tests.e2e.conftest import Api
from tests.e2e.test_graph_session import (
    COMMITTEE_WITH_READOUT,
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
    seed_readout_template,
    unpause,
)
from tests.e2e.test_session_context_choice import choice_url, send

__all__ = ["api_graph"]

DELIVERABLE = "entregável"
_PHASE = re.compile(r"^fase (\S+)")


# ── recording the prompts ────────────────────────────────────────────────────


@dataclass(frozen=True, slots=True)
class Call:
    phase: str  # the phase key, ``entregável`` or ``""`` (no call-log detail)
    detail: str
    prompt: str

    @property
    def has_block(self) -> bool:
        return CONTEXT_BLOCK_HEADING in self.prompt


@dataclass
class Calls:
    items: list[Call] = field(default_factory=list)

    def mark(self) -> int:
        return len(self.items)

    def since(self, mark: int) -> list[Call]:
        return self.items[mark:]


class RecordingLlm:
    """Keeps every request (its call-log detail and text) as it enters the gateway."""

    def __init__(self, inner: LlmGateway, calls: Calls) -> None:
        self._inner = inner
        self._calls = calls

    async def complete(self, request: LlmRequest) -> LlmResult:
        context = current_call_context()
        detail = (context.detail if context else None) or ""
        match = _PHASE.match(detail)
        phase = match.group(1) if match else (DELIVERABLE if detail.startswith(DELIVERABLE) else "")
        prompt = "\n\n".join(message.content or "" for message in request.messages)
        self._calls.items.append(Call(phase=phase, detail=detail, prompt=prompt))
        return await self._inner.complete(request)


def record_llm(api: Api) -> Calls:
    """Wrap the phase service's gateway (after :func:`gate_llm`, so the held call is recorded
    when it starts) and the deliverable's."""
    service: Any = api.app.state.container.graph_engine._api
    calls = Calls()
    service._llm = RecordingLlm(service._llm, calls)
    service._deliverable._llm = RecordingLlm(service._deliverable._llm, calls)
    return calls


def by_phase(calls: list[Call]) -> dict[str, list[Call]]:
    grouped: dict[str, list[Call]] = {}
    for call in calls:
        grouped.setdefault(call.phase, []).append(call)
    return grouped


# ── database and route helpers ───────────────────────────────────────────────


async def step_ids(db: AsyncEngine, run_id: UUID, phase_key: str) -> set[UUID]:
    async with db.connect() as conn:
        rows = await conn.execute(
            text(
                "SELECT id FROM ai_crew.orch_run_step WHERE run_id = :r AND workflow_step_key = :k"
            ),
            {"r": run_id, "k": phase_key},
        )
        return {row[0] for row in rows}


async def rewind_of(db: AsyncEngine, run_id: UUID) -> tuple[str, int | None]:
    async with db.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT status, rewind_from_phase FROM ai_crew.orch_run WHERE id = :r"),
                {"r": run_id},
            )
        ).one()
    return str(row[0]), row[1]


async def choose(api: Api, session_id: str, context_id: str, body: dict[str, Any]) -> Any:
    return await api.client.post(
        choice_url(session_id, context_id), json=body, headers=api.headers()
    )


async def cards(api: Api, session_id: str) -> dict[str, dict[str, Any]]:
    response = await api.client.get(f"{PATH}/{session_id}/chat", headers=api.headers())
    assert response.status_code == 200, response.text
    return {
        item["efeito"]["escolha_contexto"]["id"]: item["efeito"]["escolha_contexto"]
        for item in response.json()
        if item["efeito"] and "escolha_contexto" in item["efeito"]
    }


async def watch_queue(db: AsyncEngine, first: UUID, behind: UUID) -> list[str]:
    """Statuses of ``behind`` seen while ``first`` is not terminal, sampled until it is."""
    seen: list[str] = []
    async with asyncio.timeout(120):
        while True:
            status = (await run_status(db, first))[0]
            if status in {"COMPLETED", "FAILED", "CANCELLED"}:
                return seen
            seen.append((await run_status(db, behind))[0])
            await asyncio.sleep(0.05)


def assert_redone_from_divergir(calls: list[Call], context: str) -> None:
    """Phase 1 not called again; phases 2+ called again, each prompt with the block."""
    grouped = by_phase(calls)
    assert "" not in grouped, [c.prompt[:80] for c in grouped[""]]  # every call is attributed
    assert "enquadrar" not in grouped, [c.detail for c in grouped["enquadrar"]]
    for phase_key in PHASES[1:]:
        assert grouped.get(phase_key), (phase_key, sorted(grouped))
        assert all(c.has_block and context in c.prompt for c in grouped[phase_key]), phase_key


# ── (a) "adiante": phases 4+ and the deliverable read it ─────────────────────


async def test_ahead_adds_the_block_to_the_phases_after_the_current_and_the_deliverable(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_readout_template(db)
    await seed_committee(api_graph, COMMITTEE_WITH_READOUT)
    gated = gate_llm(api_graph, analyst_turn)
    calls = record_llm(api_graph)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    before = {k: await step_ids(db, run_id, k) for k in PHASES[:2]}
    assert all(before.values())
    context = "O orçamento caiu para 2 milhões."

    card = (await send(api_graph, session_id, context))["efeito"]["escolha_contexto"]
    mark = calls.mark()
    ahead = await choose(api_graph, session_id, card["id"], {"opcao": "adiante"})

    assert ahead.status_code == 200, ahead.text
    assert (ahead.json()["desde_fase"], ahead.json()["fase"]) == (4, "todos")
    assert (await run_status(db, run_id))[0] == "RUNNING"  # nothing is redone
    gated.release.set()
    frames = await follow(api_graph, session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert "rewind" not in [name for name, _ in frames]
    assert (await run_status(db, run_id))[0] == "COMPLETED"
    grouped = by_phase(calls.items)
    assert set(PHASES) | {DELIVERABLE} <= set(grouped), sorted(grouped)
    # Phases 1-3 never see it, not even the debate's calls made after the click.
    for phase_key in PHASES[:3]:
        assert not any(c.has_block for c in grouped[phase_key]), phase_key
    assert any(c.phase == "debate" for c in calls.since(mark))
    for phase_key in PHASES[3:]:
        assert all(c.has_block and f"1. {context}" in c.prompt for c in grouped[phase_key])
    structuring = [c for c in grouped[DELIVERABLE] if "estruturação" in c.detail]
    assert structuring and all(c.has_block for c in structuring)
    assert not any(c.has_block for c in grouped[DELIVERABLE] if c not in structuring)
    assert {k: await step_ids(db, run_id, k) for k in PHASES[:2]} == before  # untouched
    assert (await cards(api_graph, session_id))[card["id"]]["estado"] == "escolhido"


# ── (b) "refazer" from phase 2 while the tenant's next session waits ─────────


async def test_redo_rewinds_from_the_phase_while_the_tenant_queue_waits(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    calls = record_llm(api_graph)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    behind = await create(api_graph)
    framing = await step_ids(db, run_id, "enquadrar")
    diverging = await step_ids(db, run_id, "divergir")
    assert framing and diverging
    live = asyncio.create_task(follow(api_graph, session_id))
    watcher = asyncio.create_task(watch_queue(db, run_id, UUID(behind)))
    await asyncio.sleep(0.2)
    context = "O prazo agora é março."

    card = (await send(api_graph, session_id, context))["efeito"]["escolha_contexto"]
    mark = calls.mark()
    redo = await choose(api_graph, session_id, card["id"], {"opcao": "refazer", "desde_fase": 2})

    assert redo.status_code == 200, redo.text
    assert (redo.json()["status"], redo.json()["desde_fase"]) == ("running", 2)
    assert await rewind_of(db, run_id) == ("REWINDING", 1)
    await asyncio.sleep(0.5)  # the stream reads the pending rewind before the worker applies it
    gated.release.set()  # the held turn answers; the worker discards it and lets go

    async with asyncio.timeout(120):
        frames = await live
    seen = await watcher

    rewinds = [data for name, data in frames if name == "rewind"]
    assert rewinds == [{"desde_fase": 2, "fase": "divergir"}]
    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    phases = [d["phase_id"] for n, d in frames if n == "phase"]
    assert phases[-len(PHASES) + 1 :] == PHASES[1:]  # 2+ closed again after the rewind
    assert await rewind_of(db, run_id) == ("COMPLETED", None)
    assert_redone_from_divergir(calls.since(mark), context)
    assert await step_ids(db, run_id, "enquadrar") == framing  # phase 1 kept as it was
    redone = await step_ids(db, run_id, "divergir")
    assert redone and not redone & diverging  # phase 2 removed and run again
    assert seen and set(seen) == {"QUEUED"}, seen  # the slot never went to the next session
    assert (await follow(api_graph, behind))[-1][1]["status"] == "done"


# ── (c) on a pause ───────────────────────────────────────────────────────────


async def test_redo_on_a_pause_is_recorded_and_the_resume_runs_from_the_phase(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    calls = record_llm(api_graph)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api_graph, session_id, gated)
    framing = await step_ids(db, run_id, "enquadrar")
    assert framing
    context = "A diretoria quer só o varejo."

    proposed = await send(api_graph, session_id, context)
    card = proposed["efeito"]["escolha_contexto"]
    assert (proposed["momento"], card["fase_atual"]["n"]) == ("pausada", 3)
    mark = calls.mark()
    redo = await choose(api_graph, session_id, card["id"], {"opcao": "refazer", "desde_fase": 2})

    assert redo.status_code == 200, redo.text
    assert (redo.json()["status"], redo.json()["desde_fase"]) == ("paused", 2)
    await asyncio.sleep(0.5)
    assert await rewind_of(db, run_id) == ("PAUSED", 1)  # recorded, nothing runs (CTX-11)
    assert calls.since(mark) == []

    await unpause(api_graph, session_id)
    frames = await follow(api_graph, session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert await rewind_of(db, run_id) == ("COMPLETED", None)
    assert_redone_from_divergir(calls.since(mark), context)
    assert await step_ids(db, run_id, "enquadrar") == framing


async def test_a_card_opened_on_a_pause_and_clicked_after_the_resume_queued_it_redoes(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    calls = record_llm(api_graph)
    session_id = await create(api_graph)
    run_id = UUID(session_id)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api_graph, session_id, gated)
    context = "Entrou um sócio novo."
    card = (await send(api_graph, session_id, context))["efeito"]["escolha_contexto"]
    worker: Any = api_graph.app.state.container.worker
    await worker.stop()  # nobody claims: the resumed run waits in the queue
    try:
        await unpause(api_graph, session_id)
        assert await rewind_of(db, run_id) == ("QUEUED", None)
        mark = calls.mark()

        redo = await choose(
            api_graph, session_id, card["id"], {"opcao": "refazer", "desde_fase": 2}
        )

        assert redo.status_code == 200, redo.text
        assert redo.json()["desde_fase"] == 2
        assert await rewind_of(db, run_id) == ("QUEUED", 1)  # the next claim applies it
    finally:
        worker.start()
    frames = await follow(api_graph, session_id)

    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done"
    assert await rewind_of(db, run_id) == ("COMPLETED", None)
    assert_redone_from_divergir(calls.since(mark), context)


# ── (d) after the cancel ─────────────────────────────────────────────────────


async def test_a_choice_after_the_cancel_is_a_conflict_and_the_card_expired(
    api_graph: Api, db: AsyncEngine
) -> None:
    await seed_committee(api_graph)
    gated = gate_llm(api_graph, analyst_turn)
    session_id = await create(api_graph)
    async with asyncio.timeout(60):
        await gated.held.wait()
    await pause_until_stopped(api_graph, session_id, gated)
    card = (await send(api_graph, session_id, "O conselho mudou."))["efeito"]["escolha_contexto"]
    assert (await cards(api_graph, session_id))[card["id"]]["estado"] == "pendente"

    cancelled = await api_graph.client.post(
        f"{PATH}/{session_id}/cancel", headers=api_graph.headers()
    )
    assert cancelled.status_code == 200, cancelled.text
    ahead = await choose(api_graph, session_id, card["id"], {"opcao": "adiante"})
    redo = await choose(api_graph, session_id, card["id"], {"opcao": "refazer", "desde_fase": 2})

    assert (ahead.status_code, redo.status_code) == (409, 409)
    after = (await cards(api_graph, session_id))[card["id"]]
    assert (after["estado"], after["escolha"]) == ("expirado", None)
    assert await rewind_of(db, UUID(session_id)) == ("CANCELLED", None)
    assert (await follow(api_graph, session_id))[-1] == ("ended", {"status": "interrupted"})
