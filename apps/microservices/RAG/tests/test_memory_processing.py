"""Exercise explicit processing, executor ownership and synchronous integration."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from threading import Event

import pytest
from fakes import QueuedStep
from test_memory_persistence import opened_memory, tool_response

from domain.agent_memory import (
    InvalidArgument,
    MemoryMessage,
    MemoryOrigin,
    MemoryProcessingRequest,
    ProcessingHandle,
    RuntimeUnavailable,
)
from services.agent_memory import MemoryRuntimeLoop


def processing_request() -> MemoryProcessingRequest:
    """Supply only already-loaded conversation and application provenance."""
    return MemoryProcessingRequest(
        messages=(
            MemoryMessage(message_id="user", role="user", content="Demand is 120."),
        ),
        origin=MemoryOrigin(source_session_id="processing"),
        context="monthly",
    )


def processing_steps() -> tuple[QueuedStep, ...]:
    """Assert one extraction pass followed by the native completion call."""
    return (
        QueuedStep(
            "extract",
            lambda _: tool_response(
                "ExperiencePayload",
                {
                    "content": "observed demand 120",
                    "context": "monthly",
                },
            ),
        ),
        QueuedStep("done", lambda _: tool_response("Done", {})),
    )


def test_process_reports_the_proposals_and_committed_records() -> None:
    """Read durable data produced by explicit automatic processing."""

    async def exercise() -> None:
        async with opened_memory(steps=processing_steps()) as (memory, queue):
            result = await memory.process_memories(processing_request())
            assert result.applied.complete
            identity = result.applied.items[0].result.memory_ids[0]
            record = await memory.get_memory(identity)
            assert record.content == result.proposals.proposals[0].memory.content
            assert record.origin.source_session_id == "processing"
            assert not queue.remaining

    asyncio.run(exercise())


def test_borrowed_executor_drains_before_close_and_remains_usable_by_owner() -> None:
    """Acceptance is local; closing waits for the actual database commit."""

    async def exercise(executor: ThreadPoolExecutor) -> None:
        async with opened_memory(steps=processing_steps(), executor=executor) as (
            memory,
            queue,
        ):
            handle = await memory.submit_processing(processing_request())
            assert not handle.durable
            assert handle.scope == "process"
            await memory.close()
            status = await memory.get_processing_status(handle)
            assert status.state == "completed"
            assert status.result.applied.complete
            assert not queue.remaining
            identity = status.result.applied.items[0].result.memory_ids[0]
            scope = memory.scope
            with pytest.raises(RuntimeUnavailable):
                await memory.get_memory(identity)
        async with opened_memory(scope=scope) as (reopened, _):
            assert (
                await reopened.get_memory(identity)
            ).content == "observed demand 120"
        assert (
            await asyncio.wrap_future(
                executor.submit(lambda: "owner still controls executor")
            )
            == "owner still controls executor"
        )

    with ThreadPoolExecutor(max_workers=1) as executor:
        asyncio.run(exercise(executor))


def test_queued_processing_cancellation_never_runs_model_or_writes_memory() -> None:
    """Cancel accepted work while it is still queued behind an explicit owner task."""

    async def exercise(executor: ThreadPoolExecutor, release: Event) -> None:
        async with opened_memory(executor=executor) as (memory, queue):
            handle = await memory.submit_processing(processing_request())
            assert (await memory.get_processing_status(handle)).state == "pending"
            status = await memory.cancel_processing(handle)
            assert status.state == "cancelled"
            assert not queue.consumed
            assert not (await memory.list_memories()).records
            with pytest.raises(InvalidArgument):
                await memory.get_processing_status(
                    ProcessingHandle(
                        handle_id="foreign",
                        scope="process",
                        durable=False,
                    )
                )
        release.set()

    release = Event()
    with ThreadPoolExecutor(max_workers=1) as executor:
        blocker = executor.submit(release.wait)
        try:
            asyncio.run(exercise(executor, release))
        finally:
            release.set()
            blocker.result()


def test_synchronous_bridge_reuses_one_loop_and_propagates_original_error() -> None:
    """Synchronous consumers see the actual operation result and original failure."""
    runtime = MemoryRuntimeLoop(close_timeout_seconds=30.0)
    loops: list[asyncio.AbstractEventLoop] = []

    async def observe() -> str:
        """Record the loop used by two separate synchronous calls."""
        loops.append(asyncio.get_running_loop())
        return "completed"

    async def fail() -> None:
        """Keep the exact operation exception visible to its synchronous caller."""
        raise ValueError("original operation failure")

    runtime.open()
    try:
        assert runtime.run(observe()) == "completed"
        assert runtime.run(observe()) == "completed"
        assert loops[0] is loops[1]
        with pytest.raises(ValueError, match="original operation failure"):
            runtime.run(fail())
    finally:
        runtime.close()
    runtime.close()
