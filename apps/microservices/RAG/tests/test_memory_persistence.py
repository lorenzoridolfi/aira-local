"""Exercise public memory policies against real PostgreSQL and queued models."""

import asyncio
import time
from collections.abc import AsyncIterator, Mapping, Sequence
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Event
from uuid import uuid4

import psycopg
import pytest
from fakes import QueuedStep, ResponseQueue, ScriptedChatModel
from langchain_core.embeddings import Embeddings
from langchain_core.messages import AIMessage
from langchain_ollama import OllamaEmbeddings
from psycopg import sql
from pydantic import BaseModel
from service_support import database_url, service_configuration

from domain.agent_memory import (
    BackendFailure,
    ConversationExtractionRequest,
    InvalidArgument,
    MemoryConflict,
    MemoryInput,
    MemoryMessage,
    MemoryNotFound,
    MemoryOrigin,
    MemoryProcessingRequest,
    MemoryProposal,
    MemoryProposalBatch,
    MemoryRecallRequest,
    MemoryScope,
    MemorySearchRequest,
    MemoryTimePolicy,
    PromptOptimizationRequest,
    PromptTarget,
    PromptTrajectory,
    RuntimeUnavailable,
)
from domain.models import JSONObject
from infrastructure.configuration import (
    MemoryConfiguration,
    MemoryExecutionConfiguration,
    MemoryExperientialConfiguration,
    MemoryOptimizationConfiguration,
    MemoryProcessingConfiguration,
    MemorySchemasConfiguration,
    MemorySearchConfiguration,
    MemoryStoreConfiguration,
)
from infrastructure.langmem_adapter import LangMemAdapter

pytestmark = pytest.mark.integration
PROJECT_ROOT = Path(__file__).resolve().parents[1]
NOW = datetime(2026, 10, 12, 12, tzinfo=UTC)


def memory_input(
    content: str,
    *,
    context: str = "observed test facts",
    session: str = "session",
    temporal: MemoryTimePolicy | None = None,
) -> MemoryInput:
    """Build explicitly scoped test content without any implicit write."""
    return MemoryInput(
        content=content,
        context=context,
        origin=MemoryOrigin(source_session_id=session),
        temporal=MemoryTimePolicy() if temporal is None else temporal,
    )


@asynccontextmanager
async def opened_memory(
    *,
    steps: Sequence[QueuedStep] = (),
    scope: MemoryScope | None = None,
    configuration: MemoryConfiguration | None = None,
    optimization: MemoryOptimizationConfiguration | None = None,
    executor: ThreadPoolExecutor | None = None,
    schemas: Mapping[str, type[BaseModel]] | None = None,
    schema_configuration: MemorySchemasConfiguration | None = None,
    execution: MemoryExecutionConfiguration | None = None,
    close_timeout_seconds: float = 30.0,
    embedding: Embeddings | None = None,
) -> AsyncIterator[tuple[LangMemAdapter, ResponseQueue]]:
    """Own one real Store per isolated scope; never delete records as cleanup."""
    providers = service_configuration()
    connection = database_url()
    if providers.embedding is None:
        raise ValueError("Memory tests require the Hydra embedding group.")
    configuration = configuration or MemoryConfiguration(
        schemas=schema_configuration,
        execution=execution,
        close_timeout_seconds=close_timeout_seconds,
        profile="experiential",
        store=MemoryStoreConfiguration(
            connection="test",
            embedding="test",
            dimension=1024,
            fields=["content"],
        ),
        search=MemorySearchConfiguration(page_size=2),
        experiential=MemoryExperientialConfiguration(
            comparison_model="comparison",
            administrative_operations=["expire_memories", "delete_memory"],
        ),
        processing=MemoryProcessingConfiguration(
            model="comparison",
            search_model="comparison",
            extraction_model="comparison",
            instructions="Extract observed experiences.",
            search_prompt="Find relevant experiences.",
            extraction_instructions="Extract only supplied evidence.",
            maximum_steps=2,
            actions=["create", "update", "delete"],
        ),
        optimization=optimization,
    )
    queue = ResponseQueue("comparison", steps)
    model = ScriptedChatModel(messages=queue)
    scope = scope or MemoryScope(
        tenant_id="tests",
        user_id="user",
        squad_id="squad",
        participant_id="participant",
        context_id=str(uuid4()),
    )
    adapter = LangMemAdapter(
        configuration,
        models={"comparison": model},
        scope=scope,
        connections={"test": connection},
        embeddings={
            "test": embedding
            or OllamaEmbeddings(
                model=providers.embedding.model,
                base_url=providers.embedding.endpoint,
                dimensions=providers.embedding.dimension,
                client_kwargs={"timeout": providers.embedding.timeout_seconds},
            )
        },
        clock=lambda: NOW,
        executor=executor,
        schemas=schemas,
    )
    await adapter.open()
    try:
        yield adapter, queue
    finally:
        await adapter.close()


def test_exact_reuse_preserves_identity_timestamp_and_expiration() -> None:
    """Read after reuse and re-open, proving durable data rather than return text."""

    async def exercise():
        async with opened_memory() as (memory, queue):
            request = memory_input(
                "same fact", temporal=MemoryTimePolicy(ttl_seconds=60.0)
            )
            first = await memory.create_memory(request)
            memory.clock = lambda: NOW + timedelta(seconds=20)
            reused = await memory.create_memory(request)
            assert reused.effect == "reused"
            assert reused.records == first.records
            assert not queue.consumed
            identity, scope = first.memory_ids[0], memory.scope
        async with opened_memory(scope=scope) as (reopened, _):
            assert await reopened.get_memory(identity) == first.records[0]

    asyncio.run(exercise())


def test_memory_persists_and_deduplicates_across_sessions() -> None:
    """Reopen the Store and retain every session that observed one memory."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id="cross-session-user",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (first_session, _):
            created = await first_session.create_memory(
                memory_input(
                    "persistent fact",
                    session="session-a",
                    temporal=MemoryTimePolicy(ttl_seconds=300.0),
                )
            )
        async with opened_memory(scope=scope) as (second_session, queue):
            reused = await second_session.create_memory(
                memory_input(
                    "persistent fact",
                    session="session-b",
                    temporal=MemoryTimePolicy(ttl_seconds=300.0),
                )
            )
            repeated = await second_session.create_memory(
                memory_input(
                    "persistent fact",
                    session="session-b",
                    temporal=MemoryTimePolicy(ttl_seconds=300.0),
                )
            )
            assert reused.effect == "reused"
            assert repeated.effect == "reused"
            assert reused.memory_ids == created.memory_ids
            assert {
                origin.source_session_id
                for origin in reused.records[0].observed_origins
            } == {"session-a", "session-b"}
            assert reused.records[0].origin.source_session_id == "session-a"
            assert reused.records[0].created_at == created.records[0].created_at
            assert reused.records[0].expires_at == created.records[0].expires_at
            assert (
                repeated.records[0].observed_origins
                == reused.records[0].observed_origins
            )
            recalled = await second_session.search_memories(
                MemorySearchRequest(
                    query="persistent fact",
                    filters={"content.source_session_id": "session-b"},
                )
            )
            assert [record.memory_id for record in recalled.records] == [
                created.memory_ids[0]
            ]
            assert not queue.consumed
        async with opened_memory(scope=scope) as (third_session, _):
            third = await third_session.create_memory(
                memory_input(
                    "persistent fact",
                    session="session-c",
                    temporal=MemoryTimePolicy(ttl_seconds=300.0),
                )
            )
            assert third.effect == "reused"
            assert third.memory_ids == created.memory_ids
            assert {
                origin.source_session_id
                for origin in third.records[0].observed_origins
            } == {"session-a", "session-b", "session-c"}
            assert third.records[0].created_at == created.records[0].created_at
            assert third.records[0].expires_at == created.records[0].expires_at
        async with opened_memory(scope=scope) as (reopened, _):
            durable = await reopened.get_memory(created.memory_ids[0])
            assert durable == third.records[0]
            assert len((await reopened.list_memories(limit=10)).records) == 1

    asyncio.run(exercise())


def test_semantic_deduplication_crosses_sessions() -> None:
    """Use the queued comparison model across two independent runtimes."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id="semantic-cross-session-user",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (first_session, _):
            created = await first_session.create_memory(
                memory_input("monthly capacity is fixed", session="session-a")
            )
        step = QueuedStep(
            "equivalent cross-session experience",
            lambda _: AIMessage(content='{"equivalent": true}'),
        )
        async with opened_memory(scope=scope, steps=(step,)) as (
            second_session,
            queue,
        ):
            reused = await second_session.create_memory(
                memory_input("capacity cannot change this month", session="session-b")
            )
            assert reused.effect == "reused"
            assert reused.memory_ids == created.memory_ids
            assert not queue.remaining

    asyncio.run(exercise())


def test_memory_isolated_between_tenants() -> None:
    """Identical identities below tenant never cross the namespace boundary."""

    async def exercise() -> None:
        context_id = str(uuid4())
        first_scope = MemoryScope(
            tenant_id="tenant-a",
            user_id="same-user",
            squad_id="squad",
            participant_id="participant",
            context_id=context_id,
        )
        second_scope = first_scope.model_copy(update={"tenant_id": "tenant-b"})
        other_context = first_scope.model_copy(update={"context_id": str(uuid4())})
        async with opened_memory(scope=first_scope) as (first_tenant, _):
            created = await first_tenant.create_memory(
                memory_input("tenant-private fact", session="session-a")
            )
        async with opened_memory(scope=second_scope) as (second_tenant, _):
            recalled = await second_tenant.search_memories(
                MemorySearchRequest(query="tenant-private fact")
            )
            assert not recalled.records
            assert await second_tenant.get_memory(created.memory_ids[0]) is None
            with pytest.raises(MemoryNotFound):
                await second_tenant.replace_memory(
                    created.memory_ids[0], memory_input("foreign replacement")
                )
            isolated = await second_tenant.create_memory(
                memory_input("tenant-private fact", session="session-b")
            )
            assert isolated.memory_ids != created.memory_ids
        async with opened_memory(scope=other_context) as (isolated_context, _):
            recalled = await isolated_context.search_memories(
                MemorySearchRequest(query="tenant-private fact")
            )
            assert not recalled.records
        async with opened_memory(scope=first_scope) as (reopened, _):
            recalled = await reopened.search_memories(
                MemorySearchRequest(query="tenant-private fact")
            )
            assert [record.memory_id for record in recalled.records] == [
                created.memory_ids[0]
            ]

    asyncio.run(exercise())


@pytest.mark.parametrize(
    "dimension",
    ["user_id", "squad_id", "participant_id", "context_id"],
)
def test_memory_isolates_each_non_tenant_namespace_dimension(dimension: str) -> None:
    """Reject search, direct reads and replacement when one scope dimension differs."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"user-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        isolated = scope.model_copy(update={dimension: f"other-{uuid4()}"})
        async with opened_memory(scope=scope) as (owner, _):
            created = await owner.create_memory(
                memory_input("dimension-private fact", session="session-a")
            )
        async with opened_memory(scope=isolated) as (foreign, _):
            assert not (
                await foreign.search_memories(
                    MemorySearchRequest(query="dimension-private fact")
                )
            ).records
            assert await foreign.get_memory(created.memory_ids[0]) is None
            with pytest.raises(MemoryNotFound):
                await foreign.replace_memory(
                    created.memory_ids[0], memory_input("foreign replacement")
                )
        async with opened_memory(scope=scope) as (same_namespace, _):
            assert (
                await same_namespace.create_memory(
                    memory_input("dimension-private fact", session="session-b")
                )
            ).effect == "reused"
            assert await same_namespace.get_memory(created.memory_ids[0]) == (
                await same_namespace.list_memories(limit=10)
            ).records[0]

    asyncio.run(exercise())


def test_concurrent_equivalent_creates_share_one_memory() -> None:
    """Serialize competing writers by namespace across independent connections."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id="concurrent-user",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (first, first_queue):
            async with opened_memory(scope=scope) as (second, second_queue):
                results = await asyncio.gather(
                    first.create_memory(
                        memory_input("concurrent fact", session="session-a")
                    ),
                    second.create_memory(
                        memory_input("concurrent fact", session="session-b")
                    ),
                )
                assert {result.effect for result in results} == {"created", "reused"}
                assert len({result.memory_ids[0] for result in results}) == 1
                records = (await first.list_memories(limit=10)).records
                assert len(records) == 1
                assert {
                    origin.source_session_id
                    for origin in records[0].observed_origins
                } == {"session-a", "session-b"}
                assert not first_queue.consumed
                assert not second_queue.consumed

    asyncio.run(exercise())


async def ungranted_advisory_locks(connection: str) -> int:
    """Count waiting advisory locks through an independent PostgreSQL connection."""
    database = await psycopg.AsyncConnection.connect(connection)
    try:
        row = await (
            await database.execute(
                "SELECT count(*) FROM pg_locks "
                "WHERE locktype = 'advisory' AND NOT granted"
            )
        ).fetchone()
        assert row is not None
        return int(row[0])
    finally:
        await database.close()


async def wait_for_advisory_waiters(connection: str, expected: int) -> None:
    """Observe lock contention without using elapsed time as proof of overlap."""
    deadline = time.monotonic() + 10.0
    while time.monotonic() < deadline:
        if await ungranted_advisory_locks(connection) >= expected:
            return
        await asyncio.sleep(0)
    raise AssertionError(f"Expected at least {expected} waiting advisory locks.")


def test_concurrent_creates_wait_on_the_real_namespace_lock() -> None:
    """Observe two independent writers blocked by the namespace advisory lock."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"lock-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (first, _):
            async with opened_memory(scope=scope) as (second, _):
                connection = first.connections["test"]
                baseline = await ungranted_advisory_locks(connection)
                blocker = await psycopg.AsyncConnection.connect(connection)
                transaction = blocker.transaction()
                await transaction.__aenter__()
                await blocker.execute(
                    "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                    (".".join(first._namespace()),),
                )
                tasks = [
                    asyncio.create_task(
                        memory.create_memory(
                            memory_input(
                                "locked fact",
                                session=session,
                                temporal=MemoryTimePolicy(ttl_seconds=300.0),
                            )
                        )
                    )
                    for memory, session in ((first, "session-a"), (second, "session-b"))
                ]
                try:
                    await wait_for_advisory_waiters(connection, baseline + 2)
                    assert not any(task.done() for task in tasks)
                except BaseException:
                    await transaction.__aexit__(None, None, None)
                    await blocker.close()
                    await asyncio.gather(*tasks, return_exceptions=True)
                    raise
                await transaction.__aexit__(None, None, None)
                await blocker.close()
                results = await asyncio.gather(*tasks)
                assert {result.effect for result in results} == {"created", "reused"}
                assert len({result.memory_ids[0] for result in results}) == 1
        async with opened_memory(scope=scope) as (reopened, _):
            records = (await reopened.list_memories(limit=10)).records
            assert len(records) == 1
            assert records[0].expires_at == records[0].created_at + timedelta(
                seconds=300
            )
            assert {
                origin.source_session_id
                for origin in records[0].observed_origins
            } == {"session-a", "session-b"}

    asyncio.run(exercise())


def test_concurrent_semantic_deduplication_serializes_comparator_decisions() -> None:
    """Hold the first real comparison while the second writer waits on PostgreSQL."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"semantic-lock-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        entered, release = Event(), Event()

        def held_equivalence(_: object) -> AIMessage:
            """Coordinate an actual queued comparator call inside the lock."""
            entered.set()
            if not release.wait(10.0):
                raise AssertionError("Semantic comparator was not released.")
            return AIMessage(content='{"equivalent": true}')

        first_step = QueuedStep("held-equivalence", held_equivalence)
        second_step = QueuedStep(
            "serialized-equivalence",
            lambda _: AIMessage(content='{"equivalent": true}'),
        )
        async with opened_memory(scope=scope, steps=(first_step,)) as (
            first,
            first_queue,
        ):
            seed = await first.create_memory(
                memory_input(
                    "Atlas processes at most 47 billing batches per day",
                    session="seed",
                    context="Atlas daily billing capacity",
                )
            )
            async with opened_memory(scope=scope, steps=(second_step,)) as (
                second,
                second_queue,
            ):
                baseline = await ungranted_advisory_locks(
                    first.connections["test"]
                )
                first_writer = asyncio.create_task(
                    first.create_memory(
                        memory_input(
                            "Daily Atlas billing capacity is limited to 47 batches",
                            session="writer-a",
                            context="Atlas daily billing capacity",
                        )
                    )
                )
                if not await asyncio.to_thread(entered.wait, 10.0):
                    release.set()
                    await asyncio.gather(first_writer, return_exceptions=True)
                    raise AssertionError("Semantic comparator did not start.")
                second_writer = asyncio.create_task(
                    second.create_memory(
                        memory_input(
                            "Atlas accepts no more than 47 billing batches each day",
                            session="writer-b",
                            context="Atlas daily billing capacity",
                        )
                    )
                )
                try:
                    await wait_for_advisory_waiters(
                        first.connections["test"], baseline + 1
                    )
                    assert not second_writer.done()
                except BaseException:
                    release.set()
                    await asyncio.gather(
                        first_writer, second_writer, return_exceptions=True
                    )
                    raise
                release.set()
                results = await asyncio.gather(first_writer, second_writer)
                assert all(result.effect == "reused" for result in results)
                assert all(result.memory_ids == seed.memory_ids for result in results)
                assert not first_queue.remaining
                assert not second_queue.remaining
        async with opened_memory(scope=scope) as (reopened, _):
            records = (await reopened.list_memories(limit=10)).records
            assert len(records) == 1
            assert {
                origin.source_session_id
                for origin in records[0].observed_origins
            } == {"seed", "writer-a", "writer-b"}

    asyncio.run(exercise())


@pytest.mark.parametrize("dimension", ["tenant_id", "context_id"])
def test_namespace_locks_do_not_block_different_scopes(dimension: str) -> None:
    """Let another namespace commit while one namespace lock remains held."""

    async def exercise() -> None:
        first_scope = MemoryScope(
            tenant_id=f"tenant-{uuid4()}",
            user_id="lock-user",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        second_scope = first_scope.model_copy(update={dimension: f"other-{uuid4()}"})
        async with opened_memory(scope=first_scope) as (first, _):
            async with opened_memory(scope=second_scope) as (second, _):
                connection = first.connections["test"]
                baseline = await ungranted_advisory_locks(connection)
                blocker = await psycopg.AsyncConnection.connect(connection)
                transaction = blocker.transaction()
                await transaction.__aenter__()
                await blocker.execute(
                    "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                    (".".join(first._namespace()),),
                )
                waiting = asyncio.create_task(
                    first.create_memory(memory_input("first namespace"))
                )
                independent = asyncio.create_task(
                    second.create_memory(memory_input("second namespace"))
                )
                try:
                    await wait_for_advisory_waiters(connection, baseline + 1)
                    completed = await asyncio.wait_for(independent, timeout=10.0)
                    assert completed.effect == "created"
                    assert not waiting.done()
                except BaseException:
                    await transaction.__aexit__(None, None, None)
                    await blocker.close()
                    await asyncio.gather(
                        waiting, independent, return_exceptions=True
                    )
                    raise
                await transaction.__aexit__(None, None, None)
                await blocker.close()
                assert (await waiting).effect == "created"
        async with opened_memory(scope=first_scope) as (first_reopened, _):
            assert len((await first_reopened.list_memories(limit=10)).records) == 1
        async with opened_memory(scope=second_scope) as (second_reopened, _):
            assert len((await second_reopened.list_memories(limit=10)).records) == 1

    asyncio.run(exercise())


def tool_response(name: str, arguments: JSONObject) -> AIMessage:
    """Return one native structured call through the existing queued chat model."""
    return AIMessage(
        content="",
        tool_calls=[
            {
                "id": str(uuid4()),
                "name": name,
                "args": arguments,
                "type": "tool_call",
            }
        ],
    )


def test_native_proposals_are_read_only_until_explicit_application() -> None:
    """Run the actual manager and inspect Store before and after explicit apply."""

    async def exercise():
        steps = (
            QueuedStep(
                "propose",
                lambda _: tool_response(
                    "ExperiencePayload",
                    {"content": "observed demand 120", "context": "monthly"},
                ),
            ),
            QueuedStep("done", lambda _: tool_response("Done", {})),
        )
        async with opened_memory(steps=steps) as (memory, queue):
            request = MemoryProcessingRequest(
                messages=(
                    MemoryMessage(
                        message_id="user", role="user", content="Demand is 120."
                    ),
                ),
                origin=MemoryOrigin(source_session_id="extraction"),
                context="monthly",
            )
            proposals = await memory.propose_memory_changes(request)
            assert len(proposals.proposals) == 1
            assert proposals.proposals[0].memory.content == "observed demand 120"
            assert not (await memory.list_memories()).records
            applied = await memory.apply_memory_changes(proposals)
            assert applied.complete
            assert (
                await memory.get_memory(applied.items[0].result.memory_ids[0])
            ).content == "observed demand 120"
            assert not queue.remaining

    asyncio.run(exercise())


def test_native_conversation_extraction_returns_structure_without_write() -> None:
    """Exercise the pinned thread extractor with its real structured-output schema."""

    async def exercise():
        step = QueuedStep(
            "extract",
            lambda _: tool_response(
                "ExperiencePayload",
                {"content": "capacity missing", "context": "monthly"},
            ),
        )
        async with opened_memory(steps=(step,)) as (memory, queue):
            result = await memory.extract_conversation(
                ConversationExtractionRequest(
                    messages=(
                        MemoryMessage(
                            message_id="user",
                            role="user",
                            content="Capacity is missing.",
                        ),
                    ),
                    schema_id="experience",
                )
            )
            assert result.content == {
                "content": "capacity missing",
                "context": "monthly",
            }
            assert not (await memory.list_memories()).records
            assert not queue.remaining

    asyncio.run(exercise())


def test_native_recall_uses_filtered_store_and_preserves_scope() -> None:
    """Give the native searcher a real Store view that excludes expired records."""

    async def exercise():
        step = QueuedStep(
            "recall",
            lambda _: tool_response(
                "search_memory",
                {
                    "query": "monthly capacity",
                    "limit": 10,
                },
            ),
        )
        async with opened_memory(steps=(step,)) as (memory, queue):
            await memory.create_memory(
                memory_input(
                    "expired capacity",
                    session="expired",
                    temporal=MemoryTimePolicy(expires_at=NOW),
                )
            )
            current = await memory.create_memory(
                memory_input("current capacity", session="current")
            )
            recalled = await memory.recall_from_messages(
                MemoryRecallRequest(
                    messages=(
                        MemoryMessage(
                            message_id="user", role="user", content="Recall capacity."
                        ),
                    ),
                )
            )
            assert (
                tuple(record.memory_id for record in recalled.records)
                == current.memory_ids
            )
            assert recalled.evaluated_at == NOW
            assert not queue.remaining

    asyncio.run(exercise())


def test_native_prompt_optimization_preserves_target_and_proposes_only() -> None:
    """Run one real native optimization step with a queued structured response."""

    async def exercise():
        step = QueuedStep(
            "optimize",
            lambda _: tool_response(
                "OptimizedPromptOutput",
                {
                    "analysis": "Make the unit explicit.",
                    "improved_prompt": "Compare demand and capacity in units.",
                },
            ),
        )
        optimization = MemoryOptimizationConfiguration(
            model="comparison",
            strategy="metaprompt",
            options={"min_reflection_steps": 1, "max_reflection_steps": 1},
        )
        async with opened_memory(steps=(step,), optimization=optimization) as (
            memory,
            queue,
        ):
            target = PromptTarget(
                prompt_id="analysis",
                text="Compare demand.",
                update_instructions="Clarify units.",
            )
            result = await memory.optimize_prompt(
                PromptOptimizationRequest(
                    prompts=(target,),
                    trajectories=(
                        PromptTrajectory(
                            messages=(
                                MemoryMessage(
                                    message_id="user",
                                    role="user",
                                    content="Which units?",
                                ),
                            ),
                            feedback="The answer omitted units.",
                        ),
                    ),
                )
            )
            assert result.proposals[0].prompt_id == target.prompt_id
            assert result.proposals[0].original_text == target.text
            assert (
                result.proposals[0].proposed_text
                == "Compare demand and capacity in units."
            )
            assert target.text == "Compare demand."
            assert not (await memory.list_memories()).records
            assert not queue.remaining

    asyncio.run(exercise())


def test_temporal_search_filters_before_limit_and_never_leaks_other_scope() -> None:
    """Retrieve a live record beyond full ineligible pages using real vector search."""

    async def exercise():
        async with opened_memory() as (memory, _):
            for index in range(40):
                await memory.create_memory(
                    memory_input(
                        f"expired {index}",
                        session=str(index),
                        temporal=MemoryTimePolicy(expires_at=NOW),
                    )
                )
            future = await memory.create_memory(
                memory_input(
                    "future fact",
                    session="future",
                    temporal=MemoryTimePolicy(valid_from=NOW + timedelta(seconds=1)),
                )
            )
            live = await memory.create_memory(memory_input("live fact", session="live"))
            async with opened_memory() as (other, _):
                await other.create_memory(memory_input("foreign fact"))
            result = await memory.search_memories(MemorySearchRequest(query="fact"))
            assert (
                tuple(record.memory_id for record in result.records) == live.memory_ids
            )
            assert result.evaluated_at == NOW
            assert future.memory_ids[0] not in {
                record.memory_id for record in result.records
            }
            assert len(result.scores) == 1
            assert not result.budget_exhausted
            assert result.candidates_examined > 40

    asyncio.run(exercise())


def test_concurrent_replacements_have_one_winner_and_preserve_predecessor() -> None:
    """Race two real SQL transactions and inspect the durable replacement chain."""

    async def exercise():
        async with opened_memory() as (memory, _):
            original = await memory.create_memory(memory_input("original"))
            results = await asyncio.gather(
                memory.replace_memory(
                    original.memory_ids[0], memory_input("successor one")
                ),
                memory.replace_memory(
                    original.memory_ids[0], memory_input("successor two")
                ),
                return_exceptions=True,
            )
            winners = [
                result for result in results if not isinstance(result, BaseException)
            ]
            assert len(winners) == 1
            assert sum(isinstance(result, MemoryConflict) for result in results) == 1
            history = await memory.get_memory_history(original.memory_ids[0])
            assert history.complete
            assert len(history.records) == 2
            assert history.records[0].content == "original"
            assert history.records[0].superseded_by == history.records[1].memory_id
            page = await memory.list_memories(limit=20)
            assert len(page.records) == 2

    asyncio.run(exercise())


def test_replacement_is_current_only_in_search_and_retained_in_history() -> None:
    """Exclude a corrected predecessor from search while retaining audit history."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"replacement-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (memory, _):
            predecessor = await memory.create_memory(
                memory_input("Atlas incident response takes 48 hours")
            )
            replacement = await memory.replace_memory(
                predecessor.memory_ids[0],
                memory_input("Atlas incident response takes 72 hours"),
            )
            successor_id = replacement.memory_ids[1]
        async with opened_memory(scope=scope) as (reopened, _):
            current = await reopened.search_memories(
                MemorySearchRequest(query="Atlas incident response hours", limit=10)
            )
            assert [record.memory_id for record in current.records] == [successor_id]
            history = await reopened.get_memory_history(predecessor.memory_ids[0])
            assert [record.content for record in history.records] == [
                "Atlas incident response takes 48 hours",
                "Atlas incident response takes 72 hours",
            ]
            assert history.records[0].superseded_by == successor_id
            assert (
                await reopened.get_memory(predecessor.memory_ids[0])
                == history.records[0]
            )

    asyncio.run(exercise())


def test_negative_semantic_decision_preserves_contradictory_observations() -> None:
    """Keep contradictory facts distinct when the comparator rejects equivalence."""

    async def exercise() -> None:
        step = QueuedStep(
            "contradictory facts",
            lambda _: AIMessage(content='{"equivalent": false}'),
        )
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"contradiction-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope, steps=(step,)) as (memory, queue):
            first = await memory.create_memory(
                memory_input("Atlas incident response takes 48 hours", session="a")
            )
            second = await memory.create_memory(
                memory_input("Atlas incident response takes 72 hours", session="b")
            )
            assert second.effect == "created"
            assert first.memory_ids != second.memory_ids
            assert not queue.remaining
        async with opened_memory(scope=scope) as (reopened, _):
            records = (await reopened.list_memories(limit=10)).records
            assert {record.content for record in records} == {
                "Atlas incident response takes 48 hours",
                "Atlas incident response takes 72 hours",
            }

    asyncio.run(exercise())


def test_legacy_envelope_without_observed_origins_rebuilds_provenance() -> None:
    """Read a legacy envelope and durably append a later observation."""

    async def exercise() -> None:
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"legacy-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        async with opened_memory(scope=scope) as (memory, _):
            created = await memory.create_memory(
                memory_input("legacy Atlas capacity", session="session-a")
            )
            prefix = ".".join(memory._namespace())
            with psycopg.connect(
                memory.connections["test"], autocommit=True
            ) as database:
                database.execute(
                    "UPDATE store SET value = value - 'observed_origins' "
                    "WHERE prefix = %s AND key = %s",
                    (prefix, created.memory_ids[0]),
                )
        async with opened_memory(scope=scope) as (reopened, _):
            legacy = await reopened.get_memory(created.memory_ids[0])
            assert legacy is not None
            assert legacy.observed_origins == (legacy.origin,)
            reused = await reopened.create_memory(
                memory_input("legacy Atlas capacity", session="session-b")
            )
            assert reused.effect == "reused"
        async with opened_memory(scope=scope) as (durable, _):
            record = await durable.get_memory(created.memory_ids[0])
            assert record is not None
            assert [item.source_session_id for item in record.observed_origins] == [
                "session-a",
                "session-b",
            ]

    asyncio.run(exercise())


def test_temporal_boundaries_are_filtered_before_result_limit() -> None:
    """Treat valid_from as inclusive and valid_until/expires_at as exclusive."""

    async def exercise() -> None:
        async with opened_memory() as (memory, _):
            records = {
                "valid-from-now": MemoryTimePolicy(valid_from=NOW),
                "valid-from-after": MemoryTimePolicy(
                    valid_from=NOW + timedelta(microseconds=1)
                ),
                "valid-until-now": MemoryTimePolicy(valid_until=NOW),
                "valid-until-after": MemoryTimePolicy(
                    valid_until=NOW + timedelta(microseconds=1)
                ),
                "expires-now": MemoryTimePolicy(expires_at=NOW),
                "expires-after": MemoryTimePolicy(
                    expires_at=NOW + timedelta(microseconds=1)
                ),
            }
            written = {}
            for name, temporal in records.items():
                result = await memory.create_memory(
                    memory_input(f"boundary {name}", temporal=temporal)
                )
                written[name] = result.memory_ids[0]
            at_boundary = await memory.search_memories(
                MemorySearchRequest(query="boundary", limit=10)
            )
            assert {record.memory_id for record in at_boundary.records} == {
                written["valid-from-now"],
                written["valid-until-after"],
                written["expires-after"],
            }
            assert at_boundary.candidates_examined == len(records)
            memory.clock = lambda: NOW + timedelta(microseconds=1)
            after_boundary = await memory.search_memories(
                MemorySearchRequest(query="boundary", limit=10)
            )
            assert {record.memory_id for record in after_boundary.records} == {
                written["valid-from-now"],
                written["valid-from-after"],
            }

    asyncio.run(exercise())


def test_postgres_failure_rolls_back_successor_and_predecessor_together() -> None:
    """Fail while marking the predecessor and inspect real SQL and vector rollback."""

    async def exercise():
        async with opened_memory() as (memory, _):
            original = await memory.create_memory(memory_input("original"))
            rejection = sql.Identifier(f"reject_memory_{uuid4().hex}")
            prefix = ".".join(memory._namespace())
            with psycopg.connect(
                memory.connections["test"], autocommit=True
            ) as database:
                vectors_before = {
                    row[0]
                    for row in database.execute(
                        "SELECT key FROM store_vectors WHERE prefix = %s",
                        (prefix,),
                    ).fetchall()
                }
                database.execute(
                    sql.SQL("""
                    CREATE FUNCTION {}() RETURNS trigger LANGUAGE plpgsql AS
                    $$ BEGIN RAISE EXCEPTION 'injected predecessor update failure'
                    USING ERRCODE = '23514'; END $$
                """).format(rejection)
                )
                database.execute(
                    sql.SQL("""
                    CREATE TRIGGER {} BEFORE UPDATE ON store
                    FOR EACH ROW WHEN (OLD.key = {}) EXECUTE FUNCTION {}()
                """).format(rejection, sql.Literal(original.memory_ids[0]), rejection)
                )
            with pytest.raises(BackendFailure) as failure:
                await memory.replace_memory(
                    original.memory_ids[0], memory_input("failed successor")
                )
            assert isinstance(failure.value.__cause__, psycopg.errors.CheckViolation)
            assert (
                await memory.get_memory(original.memory_ids[0]) == original.records[0]
            )
            assert len((await memory.list_memories(limit=20)).records) == 1
            with psycopg.connect(
                memory.connections["test"], autocommit=True
            ) as database:
                vectors_after = {
                    row[0]
                    for row in database.execute(
                        "SELECT key FROM store_vectors WHERE prefix = %s",
                        (prefix,),
                    ).fetchall()
                }
            assert vectors_before == {original.memory_ids[0]}
            assert vectors_after == vectors_before

    asyncio.run(exercise())


@pytest.mark.parametrize("with_predecessor", [False, True])
def test_vector_sql_failure_rolls_back_record_and_predecessor(
    with_predecessor: bool,
) -> None:
    """Reject only this namespace's vector write and inspect both durable tables."""
    async def exercise() -> None:
        async with opened_memory() as (memory, _):
            original = (
                await memory.create_memory(memory_input("original"))
                if with_predecessor else None
            )
            prefix = ".".join(memory._namespace())
            rejection = sql.Identifier(f"reject_vector_{uuid4().hex}")
            connection = memory.connections["test"]
            with psycopg.connect(connection, autocommit=True) as database:
                database.execute(sql.SQL("""
                    CREATE FUNCTION {}() RETURNS trigger LANGUAGE plpgsql AS
                    $$ BEGIN RAISE EXCEPTION 'injected vector failure'
                    USING ERRCODE = '23514'; END $$
                """).format(rejection))
                database.execute(sql.SQL("""
                    CREATE TRIGGER {} BEFORE INSERT OR UPDATE ON store_vectors
                    FOR EACH ROW WHEN (NEW.prefix = {}) EXECUTE FUNCTION {}()
                """).format(rejection, sql.Literal(prefix), rejection))
            try:
                with pytest.raises(BackendFailure) as failure:
                    if original is None:
                        await memory.create_memory(memory_input("failed create"))
                    else:
                        await memory.replace_memory(
                            original.memory_ids[0], memory_input("failed successor")
                        )
                assert isinstance(
                    failure.value.__cause__, psycopg.errors.CheckViolation
                )
            finally:
                with psycopg.connect(connection, autocommit=True) as database:
                    database.execute(
                        sql.SQL("DROP TRIGGER {} ON store_vectors").format(rejection)
                    )
                    database.execute(sql.SQL("DROP FUNCTION {}()").format(rejection))
            async with opened_memory(scope=memory.scope) as (reopened, _):
                records = (await reopened.list_memories(limit=10)).records
                expected = [] if original is None else [original.memory_ids[0]]
                assert [record.memory_id for record in records] == expected
                if original is not None:
                    assert records[0] == original.records[0]
                with psycopg.connect(connection) as database:
                    for table in ("store", "store_vectors"):
                        rows = database.execute(
                            sql.SQL("SELECT key FROM {} WHERE prefix = %s").format(
                                sql.Identifier(table)
                            ),
                            (prefix,),
                        ).fetchall()
                        assert [row[0] for row in rows] == expected
    asyncio.run(exercise())


@pytest.mark.parametrize("with_predecessor", [False, True])
def test_embedding_failure_rolls_back_record_and_vector_write(
    with_predecessor: bool,
) -> None:
    """Use the official embedding client and retain no partial SQL/vector effects."""

    async def exercise() -> None:
        providers = service_configuration()
        assert providers.embedding is not None
        scope = MemoryScope(
            tenant_id="tests",
            user_id=f"embedding-rollback-{uuid4()}",
            squad_id="squad",
            participant_id="participant",
            context_id=str(uuid4()),
        )
        predecessor_id = None
        async with opened_memory(scope=scope) as (healthy, _):
            if with_predecessor:
                predecessor = await healthy.create_memory(memory_input("predecessor"))
                predecessor_id = predecessor.memory_ids[0]
        unavailable = OllamaEmbeddings(
            model=providers.embedding.model,
            base_url="http://127.0.0.1:1",
            dimensions=providers.embedding.dimension,
            client_kwargs={"timeout": 0.1},
        )
        async with opened_memory(scope=scope, embedding=unavailable) as (failing, _):
            with pytest.raises(BackendFailure) as failure:
                if predecessor_id is None:
                    await failing.create_memory(memory_input("failed create"))
                else:
                    await failing.replace_memory(
                        predecessor_id, memory_input("failed successor")
                    )
            assert failure.value.__cause__ is not None
        async with opened_memory(scope=scope) as (reopened, _):
            records = (await reopened.list_memories(limit=10)).records
            if predecessor_id is None:
                assert records == ()
            else:
                assert len(records) == 1
                assert records[0].memory_id == predecessor_id
                assert records[0].superseded_by is None
                prefix = ".".join(reopened._namespace())
                with psycopg.connect(
                    reopened.connections["test"], autocommit=True
                ) as database:
                    vectors = database.execute(
                        "SELECT key FROM store_vectors WHERE prefix = %s",
                        (prefix,),
                    ).fetchall()
                assert vectors == [(predecessor_id,)]

    asyncio.run(exercise())


def test_expiration_shortens_only_explicit_ids_and_missing_ids_remain_explicit() -> (
    None
):
    """Administrative expiration cannot renew TTL or expand to unselected records."""

    async def exercise():
        step = QueuedStep(
            "different memories",
            lambda _: AIMessage(content='{"equivalent": false}'),
        )
        async with opened_memory(steps=(step,)) as (memory, queue):
            first = await memory.create_memory(memory_input("first", session="one"))
            second = await memory.create_memory(memory_input("second", session="two"))
            assert not queue.remaining
            deadline = NOW + timedelta(seconds=10)
            results = await memory.expire_memories(
                (first.memory_ids[0], "absent-id"),
                expires_at=deadline,
            )
            assert [result.effect for result in results] == ["expired", "absent"]
            await memory.expire_memories(
                first.memory_ids, expires_at=deadline + timedelta(seconds=30)
            )
            assert (await memory.get_memory(first.memory_ids[0])).expires_at == deadline
            assert (await memory.get_memory(second.memory_ids[0])).expires_at is None
            with pytest.raises(InvalidArgument):
                await memory.expire_memories((), expires_at=deadline)

    asyncio.run(exercise())


def test_partial_batch_reports_committed_prefix_and_unattempted_suffix() -> None:
    """A missing update target must retain the first write and suppress later writes."""

    async def exercise():
        async with opened_memory() as (memory, _):
            batch = MemoryProposalBatch(
                scope=memory.scope,
                proposals=(
                    MemoryProposal(action="create", memory=memory_input("committed")),
                    MemoryProposal(
                        action="update",
                        memory_id="absent",
                        memory=memory_input("missing"),
                    ),
                    MemoryProposal(
                        action="create", memory=memory_input("must not run")
                    ),
                ),
            )
            with pytest.raises(BackendFailure) as failure:
                await memory.apply_memory_changes(batch)
            partial = failure.value.partial_result
            assert not partial.complete
            assert [item.status for item in partial.items] == [
                "completed",
                "absent",
                "not_attempted",
            ]
            assert [
                record.content
                for record in (await memory.list_memories(limit=20)).records
            ] == ["committed"]
        with pytest.raises(RuntimeUnavailable):
            await memory.apply_memory_changes(
                MemoryProposalBatch(scope=memory.scope, proposals=())
            )

    asyncio.run(exercise())


def test_semantic_comparison_error_is_not_a_successful_duplicate_or_empty_write() -> (
    None
):
    """A malformed model decision propagates and leaves the stored predecessor alone."""

    async def exercise():
        step = QueuedStep(
            "bad decision", lambda _: AIMessage(content='{"equivalent": "yes"}')
        )
        async with opened_memory(steps=(step,)) as (memory, queue):
            original = await memory.create_memory(memory_input("original"))
            with pytest.raises(InvalidArgument):
                await memory.create_memory(memory_input("paraphrase"))
            assert not queue.remaining
            assert (await memory.list_memories(limit=20)).records == original.records

    asyncio.run(exercise())
