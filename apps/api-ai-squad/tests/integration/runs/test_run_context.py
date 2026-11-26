"""``v4_0020_run_context`` over Postgres (spec ``api-ai-squad-v4-pausar-sessao``, Parte 2):
``orch_run_context`` (AD-13), ``StepRepository.delete_for_phases`` (AD-19), the chat's
``intent``/``effect`` (AD-14) and ``rewind_from_phase`` on the run (AD-18).

Same behaviour as the in-memory fakes (``tests/fakes/orchestration_store.py``).
"""

from datetime import timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.chat import ChatIntent, ChatMessage, ChatRole
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.run_context import (
    ContextChoice,
    RunContext,
    RunContextStatus,
)
from app.modules.orchestration.domain.step import DELIVERABLE_PHASE_KEY, StepKind
from app.shared.domain.errors import ConflictError, NotFoundError
from tests.integration.runs.conftest import RunsDatabase

from .test_repositories import IDS, NOW, UowFactory, graph_step, insert, load, new_run

LATER = NOW + timedelta(seconds=5)


def proposed(run_id: object, *, at: int = 0, text_: str = "orçamento caiu") -> RunContext:
    return RunContext.propose(
        context_id=IDS.new_id(),
        run_id=run_id,  # type: ignore[arg-type]
        text=text_,
        summary="Orçamento menor",
        suggested_phase_key="concorrentes",
        reason="muda o recorte",
        phase_index_at_proposal=1,
        now=NOW + timedelta(seconds=at),
    )


async def count(
    session_factory: async_sessionmaker[AsyncSession], table: str, run_id: object
) -> int:
    async with session_factory() as session:
        return int(
            (
                await session.execute(
                    text(f"SELECT count(*) FROM ai_crew.{table} WHERE run_id = :r"),  # noqa: S608
                    {"r": run_id},
                )
            ).scalar_one()
        )


# --- orch_run_context ---------------------------------------------------------------------


async def test_a_context_round_trips_and_is_found_only_in_its_run(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run, other = new_run(runs_database), new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, other)
    context = proposed(run.id)

    async with uow_factory() as uow:
        await uow.contexts.add(context)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.contexts.get_for_run(run.id, context.id) == context
        assert await uow.contexts.get_for_run(other.id, context.id) is None
        with pytest.raises(ConflictError):
            await uow.contexts.add(context)


async def test_an_accepted_context_round_trips_its_choice(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    context = proposed(run.id)
    async with uow_factory() as uow:
        await uow.contexts.add(context)
        await uow.commit()

    context.accept_redo(1, by="user-1", now=LATER)
    async with uow_factory() as uow:
        await uow.contexts.save(context)
        await uow.commit()

    async with uow_factory() as uow:
        stored = await uow.contexts.get_for_run(run.id, context.id)
    assert stored == context
    assert stored is not None
    assert (stored.status, stored.choice, stored.since_phase) == (
        RunContextStatus.ACCEPTED,
        ContextChoice.REDO,
        1,
    )


async def test_saving_a_missing_context_is_not_found(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        with pytest.raises(NotFoundError):
            await uow.contexts.save(proposed(run.id))


async def test_list_accepted_reads_only_accepted_up_to_the_phase_in_accept_order(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    late, early, ahead, still_open, expired = (proposed(run.id, at=i) for i in range(5))
    late.accept_ahead(0, by="u", now=NOW + timedelta(minutes=2))
    early.accept_redo(1, by="u", now=NOW + timedelta(minutes=1))
    ahead.accept_ahead(3, by="u", now=NOW + timedelta(minutes=3))
    expired.expire(now=LATER)
    async with uow_factory() as uow:
        for context in (late, early, ahead, still_open, expired):
            await uow.contexts.add(context)
        await uow.commit()

    async with uow_factory() as uow:
        upto_1 = await uow.contexts.list_accepted(run.id, up_to_phase=1)
        upto_0 = await uow.contexts.list_accepted(run.id, up_to_phase=0)
        every = await uow.contexts.list_accepted(run.id, up_to_phase=3)

    assert [c.id for c in upto_1] == [early.id, late.id]
    assert [c.id for c in upto_0] == [late.id]
    assert [c.id for c in every] == [early.id, late.id, ahead.id]


async def test_expire_open_closes_only_the_open_cards_of_the_run(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run, other = new_run(runs_database), new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, other)
    first, second, chosen, elsewhere = (
        proposed(run.id),
        proposed(run.id),
        proposed(run.id),
        proposed(other.id),
    )
    chosen.accept_ahead(2, by="u", now=LATER)
    async with uow_factory() as uow:
        for context in (first, second, chosen, elsewhere):
            await uow.contexts.add(context)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.contexts.expire_open(run.id, now=LATER) == 2
        await uow.commit()

    async with uow_factory() as uow:
        statuses = {
            c.id: (await uow.contexts.get_for_run(c.run_id, c.id)).status  # type: ignore[union-attr]
            for c in (first, second, chosen, elsewhere)
        }
    assert statuses == {
        first.id: RunContextStatus.EXPIRED,
        second.id: RunContextStatus.EXPIRED,
        chosen.id: RunContextStatus.ACCEPTED,
        elsewhere.id: RunContextStatus.PROPOSED,
    }


async def test_contexts_go_with_the_run(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    async with uow_factory() as uow:
        await uow.contexts.add(proposed(run.id))
        await uow.commit()

    async with uow_factory() as uow:
        await uow.runs.delete(run.id)
        await uow.commit()

    assert await count(session_factory, "orch_run_context", run.id) == 0


# --- delete_for_phases --------------------------------------------------------------------


async def test_delete_for_phases_takes_artifacts_and_gate_requests_and_keeps_other_phases(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    kept = graph_step(run.id, 0, StepKind.PHASE, "diagnostico")
    redo_lens = graph_step(run.id, 10, StepKind.LENS, "concorrentes", "lente")
    redo_phase = graph_step(run.id, 11, StepKind.PHASE, "concorrentes")
    deliverable = graph_step(run.id, 99, StepKind.DELIVERABLE, DELIVERABLE_PHASE_KEY)
    kept_artifact, redo_artifact = (
        Artifact.create(
            artifact_id=IDS.new_id(), run_id=run.id, step_id=step.id, content={"t": "x"}, now=NOW
        )
        for step in (kept, redo_phase)
    )
    gate = HumanRequest.open(
        request_id=IDS.new_id(), run_id=run.id, step_id=redo_phase.id, question="ok?", now=NOW
    )
    async with uow_factory() as uow:
        for step in (kept, redo_lens, redo_phase, deliverable):
            await uow.steps.add(step)
        await uow.artifacts.put(kept_artifact)
        await uow.artifacts.put(redo_artifact)
        kept.succeed_with_artifact(
            summary="s", artifact_id=kept_artifact.id, usage=Usage.zero(), now=NOW
        )
        redo_phase.succeed_with_artifact(
            summary="s", artifact_id=redo_artifact.id, usage=Usage.zero(), now=NOW
        )
        await uow.steps.save(kept)
        await uow.steps.save(redo_phase)
        await uow.human_requests.add(gate)
        await uow.commit()

    async with uow_factory() as uow:
        removed = await uow.steps.delete_for_phases(
            run.id, ["concorrentes", "priorizacao", DELIVERABLE_PHASE_KEY]
        )
        assert await uow.steps.delete_for_phases(run.id, []) == 0
        await uow.commit()

    assert removed == 3
    async with uow_factory() as uow:
        assert [s.id for s in await uow.steps.list_for_run(run.id)] == [kept.id]
        assert await uow.artifacts.get(kept_artifact.id) is not None
        assert await uow.artifacts.get(redo_artifact.id) is None
        assert await uow.human_requests.list_for_run(run.id) == []
    assert await count(session_factory, "orch_artifact", run.id) == 1


async def test_delete_for_phases_never_touches_another_run(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run, other = new_run(runs_database), new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, other)
    step = graph_step(other.id, 0, StepKind.PHASE, "concorrentes")
    async with uow_factory() as uow:
        await uow.steps.add(step)
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.steps.delete_for_phases(run.id, ["concorrentes"]) == 0
        await uow.commit()
    async with uow_factory() as uow:
        assert len(await uow.steps.list_for_run(other.id)) == 1


# --- chat intent / effect and the run's pending rewind -------------------------------------


async def test_chat_intent_and_effect_round_trip_and_old_messages_stay_plain(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    card = ChatMessage(
        ChatRole.ASSISTANT,
        "Recebi um contexto novo. Até onde ele vale?",
        intent=ChatIntent.CONTEXTO_NOVO,
        effect={"escolha_contexto": {"id": "c1"}},
    )
    question = ChatMessage(ChatRole.USER, "orçamento caiu")
    async with uow_factory() as uow:
        await uow.chats.append(run.id, (question, card))
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.chats.list_for_run(run.id) == [question, card]
    async with session_factory() as session:
        nulls = (
            await session.execute(
                text(
                    "SELECT count(*) FROM ai_crew.orch_chat "
                    "WHERE run_id = :r AND intent IS NULL AND effect IS NULL"
                ),
                {"r": run.id},
            )
        ).scalar_one()
    assert nulls == 1  # SQL NULL, not JSON null


async def test_the_pending_rewind_round_trips_on_the_run(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    assert (await load(uow_factory, run.id)).rewind_from_phase is None

    async with uow_factory() as uow:
        stored = await uow.runs.get(run.id)
        assert stored is not None
        stored.start(owner="w", lease_expires_at=LATER, now=NOW)
        stored.pause(now=NOW)
        stored.request_rewind(2, now=NOW)
        await uow.runs.save(stored, owner=None)
        await uow.commit()

    assert (await load(uow_factory, run.id)).rewind_from_phase == 2
