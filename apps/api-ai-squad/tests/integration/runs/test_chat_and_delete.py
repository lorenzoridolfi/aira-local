"""RT-01 / RT-04 over Postgres: the ``orch_chat`` repository and the run delete cascade.

Same behaviour as the in-memory fakes (``tests/fakes/orchestration_store.py``).
"""

import asyncio

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.chat import ChatMessage, ChatRole
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.run import Usage
from app.modules.orchestration.domain.step import StepKind
from app.shared.domain.errors import ConflictError, NotFoundError
from tests.integration.runs.conftest import RunsDatabase

from .test_repositories import IDS, NOW, UowFactory, graph_step, insert, new_run

QUESTION = ChatMessage(ChatRole.USER, "qual venceu?")
ANSWER = ChatMessage(ChatRole.ASSISTANT, "o limite.")


async def test_chat_messages_are_appended_in_ordinal_order(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    other = new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, other)

    async with uow_factory() as uow:
        assert await uow.chats.list_for_run(run.id) == []
        await uow.chats.append(run.id, (QUESTION, ANSWER))
        await uow.chats.append(other.id, (ChatMessage(ChatRole.USER, "outra"),))
        await uow.commit()
    async with uow_factory() as uow:
        await uow.chats.append(run.id, (ChatMessage(ChatRole.USER, "e agora?"),))
        await uow.chats.append(run.id, ())
        await uow.commit()

    async with uow_factory() as uow:
        assert await uow.chats.list_for_run(run.id) == [
            QUESTION,
            ANSWER,
            ChatMessage(ChatRole.USER, "e agora?"),
        ]
        assert await uow.chats.list_for_run(other.id) == [ChatMessage(ChatRole.USER, "outra")]


async def test_two_appends_from_the_same_last_ordinal_conflict(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)

    async with uow_factory() as first, uow_factory() as second:
        await first.chats.append(run.id, (QUESTION,))  # ordinal 0, not committed yet
        # ``second`` also reads no ordinal and inserts 0: it waits on ``first``'s index entry.
        racing = asyncio.create_task(second.chats.append(run.id, (ANSWER,)))
        await asyncio.sleep(0.2)
        assert not racing.done()
        await first.commit()
        with pytest.raises(ConflictError):
            await racing

    async with uow_factory() as uow:  # the loser retries in a fresh unit of work
        await uow.chats.append(run.id, (ANSWER,))
        await uow.commit()
    async with uow_factory() as uow:
        assert await uow.chats.list_for_run(run.id) == [QUESTION, ANSWER]


async def test_delete_takes_steps_artifacts_human_requests_and_chat(
    uow_factory: UowFactory,
    runs_database: RunsDatabase,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    kept = new_run(runs_database)
    await insert(uow_factory, run)
    await insert(uow_factory, kept)
    step = graph_step(run.id, 0, StepKind.PHASE, "enquadrar")
    artifact = Artifact.create(
        artifact_id=IDS.new_id(), run_id=run.id, step_id=step.id, content={"text": "x"}, now=NOW
    )
    request = HumanRequest.open(
        request_id=IDS.new_id(), run_id=run.id, step_id=step.id, question="ok?", now=NOW
    )
    async with uow_factory() as uow:
        await uow.steps.add(step)
        await uow.artifacts.put(artifact)
        step.succeed_with_artifact(
            summary="s", artifact_id=artifact.id, usage=Usage.zero(), now=NOW
        )
        await uow.steps.save(step)
        await uow.human_requests.add(request)
        await uow.chats.append(run.id, (QUESTION, ANSWER))
        await uow.chats.append(kept.id, (QUESTION,))
        await uow.commit()

    async with uow_factory() as uow:
        await uow.runs.delete(run.id)
        await uow.commit()

    async with session_factory() as session:
        for table in ("orch_run_step", "orch_artifact", "orch_human_request", "orch_chat"):
            count = (
                await session.execute(
                    text(f"SELECT count(*) FROM ai_crew.{table} WHERE run_id = :r"),  # noqa: S608
                    {"r": run.id},
                )
            ).scalar_one()
            assert count == 0, table
    async with uow_factory() as uow:
        assert await uow.runs.get(run.id) is None
        assert await uow.runs.get(kept.id) is not None
        assert await uow.chats.list_for_run(kept.id) == [QUESTION]


async def test_deleting_a_missing_run_is_not_found(
    uow_factory: UowFactory, runs_database: RunsDatabase
) -> None:
    async with uow_factory() as uow:
        with pytest.raises(NotFoundError):
            await uow.runs.delete(IDS.new_id())
