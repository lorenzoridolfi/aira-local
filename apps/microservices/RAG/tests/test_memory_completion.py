"""Verify schema registries, every optimizer strategy and executor failure paths."""

import asyncio
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from contextlib import AsyncExitStack
from dataclasses import replace
from threading import Event
from uuid import uuid4

import pytest
import psycopg
from fakes import QueuedStep, ScriptedChatModel
from langchain_core.messages import AIMessage
from langgraph.store.base import PutOp
from langgraph.store.postgres import AsyncPostgresStore
from pydantic import BaseModel, ConfigDict, ValidationError
from test_memory_persistence import (
    NOW, memory_input, opened_memory, tool_response,
    ungranted_advisory_locks, wait_for_advisory_waiters,
)
from service_support import database_url
from test_memory_processing import processing_request, processing_steps

from domain.agent_memory import (
    ConversationExtractionRequest,
    InvalidArgument,
    MemoryInput,
    MemoryMessage,
    MemoryOrigin,
    MemoryWriteResult,
    PromptOptimizationRequest,
    PromptTarget,
    PromptTrajectory,
    RuntimeUnavailable,
)
from infrastructure.configuration import (
    CrewConfiguration,
    MemoryExecutionConfiguration,
    MemoryOptimizationConfiguration,
    MemorySchemasConfiguration,
    load_configuration,
)
from services.agent_memory import AgentMemoryRuntime
from infrastructure.langmem_adapter import LangMemAdapter

pytestmark = pytest.mark.integration


class Preference(BaseModel):
    """Application-registered schema; no class name or imports come from the model."""

    model_config = ConfigDict(extra="forbid", strict=True)
    language: str


class ObservedMemoryRuntime(AgentMemoryRuntime):
    """Observe real resource identities before normal or failed initialization unwinds."""

    async def _open(self) -> None:
        """Keep the production initialization intact and retain only backend PIDs."""
        self.acquired_pids: list[int] = []
        try:
            await super()._open()
        finally:
            if self.checkpointer is not None:
                self.acquired_pids.append(self.checkpointer.conn.info.backend_pid)
            self.acquired_pids.extend(
                service._persistent_store().conn.info.backend_pid
                for service in self.services.values()
            )


def test_memory_runtime_cleanup_retains_each_failed_owner_for_retry() -> None:
    """Retry service and checkpoint cleanup only while their ownership remains live."""

    class RetryingService:
        """Fail the first close and confirm a real second invocation."""

        def __init__(self) -> None:
            self.close_calls = 0

        async def close(self) -> None:
            """Release on the second explicit close attempt."""
            self.close_calls += 1
            if self.close_calls == 1:
                raise RuntimeError("service close failed once")

    class RetryingConnection:
        """Expose the connection state required by the runtime owner."""

        def __init__(self) -> None:
            self.close_calls = 0
            self.closed = False

        async def close(self) -> None:
            """Release on the second explicit close attempt."""
            self.close_calls += 1
            if self.close_calls == 1:
                raise RuntimeError("checkpoint close failed once")
            self.closed = True

    async def exercise() -> None:
        configuration = load_configuration("crew_application")
        runtime = AgentMemoryRuntime(
            configuration,
            models={},
            squad_id="technical-incident-triage",
            session_id=str(uuid4()),
            tenant_id="tests",
            user_id="cleanup-retry",
            context_id=str(uuid4()),
        )
        service = RetryingService()
        connection = RetryingConnection()
        runtime._owned_services = [service]  # type: ignore[list-item]
        runtime._checkpoint_connection = connection  # type: ignore[assignment]
        runtime.checkpointer = object()  # type: ignore[assignment]
        with pytest.raises(RuntimeError, match="service close failed once") as failure:
            await runtime._close()
        assert service in runtime._owned_services
        assert runtime._checkpoint_connection is connection
        assert any(
            "checkpoint close failed once" in note
            for note in getattr(failure.value, "__notes__", ())
        )
        await runtime._close()
        assert service.close_calls == 2 and connection.close_calls == 2
        assert runtime._owned_services == []
        assert runtime._checkpoint_connection is None
        assert runtime.checkpointer is None

    asyncio.run(exercise())


def assert_backends_released(pids: list[int], timeout: float) -> None:
    """Observe only the test-owned backend PIDs through an independent connection."""
    assert pids and all(pid > 0 for pid in pids)
    deadline = time.monotonic() + timeout
    with psycopg.connect(database_url(), autocommit=True) as connection:
        while time.monotonic() < deadline:
            rows = connection.execute(
                "SELECT pid FROM pg_stat_activity WHERE pid = ANY(%s)", (pids,)
            ).fetchall()
            if not rows:
                return
    raise AssertionError(f"Test-owned PostgreSQL backends remained active: {pids}")


def target_request(*identifiers: str) -> PromptOptimizationRequest:
    """Supply immutable targets with a template variable the optimizer must retain."""
    return PromptOptimizationRequest(
        prompts=tuple(
            PromptTarget(
                prompt_id=name,
                text="Answer {question}.",
                update_instructions="Explain the units.",
            )
            for name in identifiers
        ),
        trajectories=(
            PromptTrajectory(
                messages=(
                    MemoryMessage(
                        message_id="user",
                        role="user",
                        content="Which units?",
                    ),
                ),
                feedback="Units were omitted.",
            ),
        ),
    )


@pytest.mark.parametrize("strategy", ["metaprompt", "gradient", "prompt_memory"])
def test_every_native_optimizer_preserves_template_and_target(strategy: str) -> None:
    """Exercise real native algorithms with request-specific queued responses."""

    async def exercise() -> None:
        output = QueuedStep(
            "updated",
            lambda _: tool_response(
                "OptimizedPromptOutput",
                {
                    "analysis": "Clarify units.",
                    "improved_prompt": "Answer {question} with units.",
                },
            ),
        )
        if strategy == "gradient":
            steps = (
                QueuedStep(
                    "recommend",
                    lambda _: tool_response(
                        "recommend",
                        {
                            "warrants_adjustment": True,
                            "hypotheses": "Units are unclear.",
                            "full_recommendations": "Explain units.",
                        },
                    ),
                ),
                output,
            )
        elif strategy == "prompt_memory":
            steps = (
                QueuedStep(
                    "updated",
                    lambda _: tool_response(
                        "GeneralResponse",
                        {
                            "logic": "Clarify units.",
                            "update_prompt": True,
                            "new_prompt": "Answer {question} with units.",
                        },
                    ),
                ),
            )
        else:
            steps = (output,)
        options = (
            {}
            if strategy == "prompt_memory"
            else {
                "min_reflection_steps": 1,
                "max_reflection_steps": 1,
            }
        )
        optimization = MemoryOptimizationConfiguration(
            model="comparison",
            strategy=strategy,
            options=options,
        )
        async with opened_memory(steps=steps, optimization=optimization) as (
            memory,
            queue,
        ):
            request = target_request("analysis")
            result = await memory.optimize_prompt(request)
            assert result.proposals[0].prompt_id == "analysis"
            assert result.proposals[0].proposed_text == "Answer {question} with units."
            assert request.prompts[0].text == "Answer {question}."
            assert not (await memory.list_memories()).records
            assert not queue.remaining

    asyncio.run(exercise())


def test_multiple_prompt_optimization_updates_only_selected_target() -> None:
    """The native classifier selects one prompt and preserves both target identities."""

    async def exercise() -> None:
        steps = (
            QueuedStep(
                "select",
                lambda _: tool_response(
                    "Classify",
                    {
                        "reasoning": "Only analysis omits units.",
                        "which": ["analysis"],
                    },
                ),
            ),
            QueuedStep(
                "update",
                lambda _: tool_response(
                    "OptimizedPromptOutput",
                    {
                        "analysis": "Explain units.",
                        "improved_prompt": "Answer {question} with units.",
                    },
                ),
            ),
        )
        optimization = MemoryOptimizationConfiguration(
            model="comparison",
            strategy="metaprompt",
            options={"min_reflection_steps": 1, "max_reflection_steps": 1},
        )
        async with opened_memory(steps=steps, optimization=optimization) as (
            memory,
            queue,
        ):
            result = await memory.optimize_prompts(target_request("analysis", "review"))
            assert [item.prompt_id for item in result.proposals] == [
                "analysis",
                "review",
            ]
            assert result.proposals[0].proposed_text == "Answer {question} with units."
            assert (
                result.proposals[1].proposed_text == result.proposals[1].original_text
            )
            assert not queue.remaining

    asyncio.run(exercise())


def test_registered_schema_round_trip_extraction_and_capabilities() -> None:
    """Persist real structured content, then extract without adding another record."""

    async def exercise() -> None:
        step = QueuedStep(
            "extract", lambda _: tool_response("Preference", {"language": "pt"})
        )
        async with opened_memory(
            steps=(step,),
            schemas={"preference": Preference},
            schema_configuration=MemorySchemasConfiguration(identifiers=["preference"]),
        ) as (memory, queue):
            capabilities = memory.get_capabilities()
            assert capabilities.schemas == ("preference",)
            assert capabilities.content_types == ("json",)
            assert "transactional_replacement" in capabilities.guarantees
            assert "content.context" in capabilities.search_filters
            request = MemoryInput(
                content={"language": "pt"},
                context="preference",
                origin=MemoryOrigin(source_session_id="schema"),
                schema_id="preference",
            )
            written = await memory.create_memory(request)
            assert (
                await memory.get_memory(written.memory_ids[0])
            ).content == request.content
            extracted = await memory.extract_conversation(
                ConversationExtractionRequest(
                    schema_id="preference",
                    messages=(
                        MemoryMessage(
                            message_id="user", role="user", content="Use Portuguese."
                        ),
                    ),
                )
            )
            assert extracted.content == request.content
            with pytest.raises(InvalidArgument) as invalid:
                await memory.create_memory(
                    request.model_copy(update={"content": {"language": 1}})
                )
            assert isinstance(invalid.value.__cause__, ValidationError)
            with pytest.raises(InvalidArgument):
                await memory.create_memory(memory_input("text schema is disabled"))
            assert len((await memory.list_memories()).records) == 1
            assert not queue.remaining

    asyncio.run(exercise())


def test_executor_failure_is_observable_and_borrowed_pool_survives() -> None:
    """A failed extraction never becomes a completed handle or database write."""

    async def exercise(executor: ThreadPoolExecutor) -> None:
        def fail(_: dict[str, object]) -> AIMessage:
            """Fail through the existing response queue, preserving the native cause."""
            raise ValueError("controlled extraction failure")

        async with opened_memory(
            steps=(QueuedStep("fail", fail),), executor=executor
        ) as (memory, _):
            handle = await memory.submit_processing(processing_request())
            await memory.close()
            status = await memory.get_processing_status(handle)
            assert status.state == "failed"
            assert status.error_category == "BackendFailure"
        assert await asyncio.wrap_future(executor.submit(lambda: True))

    with ThreadPoolExecutor(max_workers=1) as executor:
        asyncio.run(exercise(executor))


def test_shutdown_timeout_retains_work_and_allows_explicit_final_close() -> None:
    """Timeout cannot claim rollback; accepted processing commits after release."""
    entered, release = Event(), Event()

    async def exercise(executor: ThreadPoolExecutor) -> None:
        def extract(_: dict[str, object]) -> AIMessage:
            """Keep a model call active until the test deliberately releases it."""
            entered.set()
            release.wait()
            return tool_response(
                "ExperiencePayload",
                {"content": "observed demand 120", "context": "monthly"},
            )

        steps = (QueuedStep("held", extract), processing_steps()[1])
        async with opened_memory(
            steps=steps, executor=executor, close_timeout_seconds=0.01
        ) as (memory, _):
            handle = await memory.submit_processing(processing_request())
            await asyncio.to_thread(entered.wait)
            try:
                with pytest.raises(RuntimeUnavailable):
                    await memory.close()
                assert (await memory.cancel_processing(handle)).state == "running"
            finally:
                release.set()
            memory.configuration.close_timeout_seconds = 30.0
            await memory.close()
            assert (await memory.get_processing_status(handle)).state == "completed"

    with ThreadPoolExecutor(max_workers=1) as executor:
        try:
            asyncio.run(exercise(executor))
        finally:
            release.set()


def test_runtime_resolves_schema_and_executor_names_before_acquiring_resources() -> (
    None
):
    """Missing trusted references fail before PostgreSQL or provider allocation."""

    async def configuration() -> None:
        async with opened_memory() as (memory, _):
            cfg = memory.configuration
            cfg.execution = MemoryExecutionConfiguration(
                mode="local_executor", executor="missing"
            )
            runtime = AgentMemoryRuntime(
                CrewConfiguration(memory=cfg),
                models={},
                squad_id="squad",
                session_id="session",
                tenant_id="tests",
                user_id="memory-completion",
                context_id="session",
            )
            with pytest.raises(InvalidArgument, match="executor"), runtime.opened():
                raise AssertionError("Unregistered executor must not open.")
            cfg.execution = None
            cfg.schemas = MemorySchemasConfiguration(identifiers=["missing"])
            runtime = AgentMemoryRuntime(
                CrewConfiguration(memory=cfg),
                models={},
                squad_id="squad",
                session_id="session",
                tenant_id="tests",
                user_id="memory-completion",
                context_id="session",
            )
            with pytest.raises(InvalidArgument, match="schemas"), runtime.opened():
                raise AssertionError("Unregistered schema must not open.")

    asyncio.run(configuration())


def test_deduplication_reaches_record_older_than_one_hundred_candidates() -> None:
    """Seed real BGE vectors in bulk and reuse an older durable identity."""

    async def exercise() -> None:
        async with opened_memory() as (memory, queue):
            original = await memory.create_memory(
                memory_input("original equivalent fact")
            )
            scope = memory.scope
            namespace = (
                "crew",
                scope.tenant_id,
                scope.user_id,
                scope.squad_id,
                scope.participant_id,
                scope.context_id,
                "experiential",
            )
            operations = []
            for index in range(101):
                operations.append(
                    PutOp(
                        namespace,
                        str(uuid4()),
                        {
                            "content": {
                                "content": f"unrelated fact {index}",
                                "context": "different context",
                                "source_session_id": f"other-{index}",
                                "created_at": NOW.isoformat(),
                                "expires_at": None,
                                "valid_from": None,
                                "valid_until": None,
                                "superseded_by": None,
                            }
                        },
                    )
                )
            async with AsyncPostgresStore.from_conn_string(
                memory.connections["test"],
                index={
                    "dims": 1024,
                    "embed": memory.embeddings["test"],
                    "fields": ["content"],
                },
            ) as store:
                await store.abatch(operations)
            reused = await memory.create_memory(
                memory_input("original equivalent fact")
            )
            assert reused.effect == "reused"
            assert reused.memory_ids == original.memory_ids
            assert not queue.consumed
            assert len((await memory.list_memories(limit=200)).records) == 102

    asyncio.run(exercise())


@pytest.mark.parametrize("candidate_count", [10, 100, 1000])
def test_deduplication_cost_is_measured_across_namespace_sizes(
    candidate_count: int,
    record_property: Callable[[str, object], None],
) -> None:
    """Measure complete real-BGE candidate scans without imposing a latency limit."""

    async def exercise() -> None:
        async with opened_memory() as (memory, queue):
            target = await memory.create_memory(memory_input("late equivalent target"))
            namespace = memory._namespace()
            operations = [
                PutOp(
                    namespace,
                    str(uuid4()),
                    {
                        "content": {
                            "content": f"unrelated measurement {index}",
                            "context": f"unrelated context {index}",
                            "source_session_id": f"seed-{index}",
                            "created_at": NOW.isoformat(),
                            "expires_at": None,
                            "valid_from": None,
                            "valid_until": None,
                            "superseded_by": None,
                        }
                    },
                )
                for index in range(candidate_count)
            ]
            preparation_started = time.perf_counter()
            async with AsyncPostgresStore.from_conn_string(
                memory.connections["test"],
                index={
                    "dims": 1024,
                    "embed": memory.embeddings["test"],
                    "fields": ["content"],
                },
            ) as store:
                await store.abatch(operations)
            preparation_seconds = time.perf_counter() - preparation_started
            measurement_started = time.perf_counter()
            reused = await memory.create_memory(memory_input("late equivalent target"))
            deduplication_seconds = time.perf_counter() - measurement_started
            assert reused.effect == "reused"
            assert reused.memory_ids == target.memory_ids
            count = len(
                (await memory.list_memories(limit=candidate_count + 2)).records
            )
            assert count == candidate_count + 1
            assert not queue.consumed
            record_property("candidate_count", candidate_count)
            record_property("total_namespace_records", count)
            record_property("semantic_comparison_calls", len(queue.consumed))
            record_property("preparation_seconds", preparation_seconds)
            record_property("deduplication_seconds", deduplication_seconds)

    asyncio.run(exercise())


@pytest.mark.parametrize("writer_count", [2, 4, 8])
def test_advisory_lock_contention_metrics_preserve_results(
    writer_count: int,
    record_property: Callable[[str, object], None],
) -> None:
    """Measure same-namespace serialization against isolated namespace writers."""

    async def same_namespace() -> float:
        scope = None
        async with AsyncExitStack() as resources:
            memories = []
            queues = []
            for index in range(writer_count):
                if scope is None:
                    opened = opened_memory()
                else:
                    opened = opened_memory(scope=scope)
                memory, queue = await resources.enter_async_context(opened)
                scope = memory.scope
                memories.append(memory)
                queues.append(queue)
            connection = memories[0].connections["test"]
            baseline = await ungranted_advisory_locks(connection)
            operation_seconds = []

            async def write(index: int, memory: LangMemAdapter) -> MemoryWriteResult:
                """Measure each actual mutation, including its lock wait."""
                started = time.perf_counter()
                try:
                    return await memory.create_memory(memory_input(
                        "contended measurement", session=f"same-{index}"
                    ))
                finally:
                    operation_seconds.append(time.perf_counter() - started)

            blocker = await psycopg.AsyncConnection.connect(connection)
            try:
                async with blocker.transaction():
                    await blocker.execute(
                        "SELECT pg_advisory_xact_lock(hashtextextended(%s, 0))",
                        (".".join(memories[0]._namespace()),),
                    )
                    started = time.perf_counter()
                    tasks = [
                        asyncio.create_task(write(index, memory))
                        for index, memory in enumerate(memories)
                    ]
                    try:
                        await wait_for_advisory_waiters(
                            connection, baseline + writer_count
                        )
                        observed_waiters = await ungranted_advisory_locks(connection)
                        assert not any(task.done() for task in tasks)
                    except BaseException:
                        for task in tasks:
                            task.cancel()
                        await asyncio.gather(*tasks, return_exceptions=True)
                        raise
                results = await asyncio.gather(*tasks)
            finally:
                await blocker.close()
            elapsed = time.perf_counter() - started
            record_property("observed_advisory_waiters", observed_waiters - baseline)
            record_property("same_namespace_operation_seconds", operation_seconds)
            record_property(
                "same_namespace_semantic_calls",
                sum(len(queue.consumed) for queue in queues),
            )
            record_property("same_namespace_writers_completed", len(results))
            assert sum(result.effect == "created" for result in results) == 1
            assert sum(result.effect == "reused" for result in results) == (
                writer_count - 1
            )
            assert len({result.memory_ids[0] for result in results}) == 1
            records = (await memories[0].list_memories(limit=10)).records
            assert len(records) == 1
            assert len(records[0].observed_origins) == writer_count
            return elapsed

    async def separate_namespaces() -> float:
        async with AsyncExitStack() as resources:
            opened = [
                await resources.enter_async_context(opened_memory())
                for _ in range(writer_count)
            ]
            memories = [memory for memory, _ in opened]
            started = time.perf_counter()
            results = await asyncio.gather(
                *(
                    memory.create_memory(
                        memory_input(
                            "isolated measurement", session=f"separate-{index}"
                        )
                    )
                    for index, memory in enumerate(memories)
                )
            )
            elapsed = time.perf_counter() - started
            record_property(
                "separate_namespace_semantic_calls",
                sum(len(queue.consumed) for _, queue in opened),
            )
            record_property("separate_namespace_writers_completed", len(results))
            assert all(result.effect == "created" for result in results)
            assert len({result.memory_ids[0] for result in results}) == writer_count
            return elapsed

    same_seconds = asyncio.run(same_namespace())
    separate_seconds = asyncio.run(separate_namespaces())
    record_property("writer_count", writer_count)
    record_property("same_namespace_seconds", same_seconds)
    record_property("separate_namespace_seconds", separate_seconds)


def test_runtime_open_and_reopen_costs_are_observed(
    record_property: Callable[[str, object], None],
) -> None:
    """Record current binding/setup lifecycle costs without asserting a target."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    bindings = tuple(configuration.memory.agent_bindings or ())
    models = {
        binding.participant_id: ScriptedChatModel(messages=iter(()))
        for binding in bindings
    }

    def measured_open(session_id: str) -> float:
        runtime = ObservedMemoryRuntime(
            configuration,
            models=models,
            squad_id="technical-incident-triage",
            session_id=session_id,
            tenant_id="tests",
            user_id=f"opening-cost-{uuid4()}",
            context_id=str(uuid4()),
        )
        started = time.perf_counter()
        with runtime.opened():
            elapsed = time.perf_counter() - started
            assert set(runtime.services) == {
                binding.participant_id for binding in bindings
            }
            assert runtime.checkpointer is not None
            assert len(runtime.acquired_pids) == len(bindings) + 1
            with psycopg.connect(database_url()) as observer:
                backends = observer.execute(
                    "SELECT pid FROM pg_stat_activity WHERE pid = ANY(%s)",
                    (runtime.acquired_pids,),
                ).fetchall()
                assert len(backends) == len(bindings) + 1
            closing_started = time.perf_counter()
        record_property(
            f"{session_id}:close_seconds", time.perf_counter() - closing_started
        )
        record_property(f"{session_id}:backend_pids", runtime.acquired_pids)
        assert_backends_released(
            runtime.acquired_pids, configuration.memory.close_timeout_seconds
        )
        assert runtime.loop._thread is None and runtime.loop._loop is None
        assert all(service._opened is False for service in runtime.services.values())
        return elapsed

    first = measured_open("first-open")
    reopened = measured_open("second-open")
    record_property("binding_count", len(bindings))
    record_property("first_open_seconds", first)
    record_property("reopen_seconds", reopened)


def test_partial_memory_runtime_initialization_closes_acquired_services(
    record_property: Callable[[str, object], None],
) -> None:
    """Release the checkpointer and first Store when a later binding is invalid."""
    configuration = load_configuration("crew_application")
    assert configuration.memory is not None
    bindings = tuple(configuration.memory.agent_bindings or ())
    assert len(bindings) >= 2
    invalid = replace(bindings[1], participant_id="missing-participant")
    configuration = replace(
        configuration,
        memory=replace(
            configuration.memory,
            agent_bindings=[bindings[0], invalid],
        ),
    )
    models = {
        binding.participant_id: ScriptedChatModel(messages=iter(()))
        for binding in bindings
    }
    runtime = ObservedMemoryRuntime(
        configuration,
        models=models,
        squad_id="technical-incident-triage",
        session_id=str(uuid4()),
        tenant_id="tests",
        user_id=f"partial-open-{uuid4()}",
        context_id=str(uuid4()),
    )
    with pytest.raises(InvalidArgument, match="Unknown participant or profile"):
        with runtime.opened():
            raise AssertionError("Invalid later binding must not open the runtime.")
    assert set(runtime.services) == {bindings[0].participant_id}
    acquired = runtime.services[bindings[0].participant_id]
    assert acquired._opened is False
    assert len(runtime.acquired_pids) == 2
    assert_backends_released(
        runtime.acquired_pids, configuration.memory.close_timeout_seconds
    )
    assert runtime.loop._thread is None and runtime.loop._loop is None
    record_property("released_backend_pids", runtime.acquired_pids)
    record_property("runtime_loop_closed", runtime.loop._loop is None)
    record_property("runtime_thread_closed", runtime.loop._thread is None)
    with pytest.raises(RuntimeUnavailable):
        asyncio.run(acquired.list_memories(limit=1))
