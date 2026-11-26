"""T27: the background worker over real Postgres and Redis (WRK-02, WRK-04, WRK-05, OBS-04).

Every container here comes from ``build_container`` (the production composition root) with
the deterministic fake LLM: it delegates once per phase and then advances, so a run of the
two-phase squad always ends ``COMPLETED`` after the same six steps.
"""

import asyncio
from collections.abc import Awaitable, Callable
from datetime import timedelta
from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.bootstrap.container import Container, RedisHealth
from app.modules.orchestration.application.engine.run_engine import ExecutionResult
from app.modules.orchestration.application.ports.outbound.lease import RunLeaseManager
from app.modules.orchestration.application.ports.outbound.llm import (
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.shared.domain.ids import EntityId
from tests.integration.redis.conftest import redis_url
from tests.integration.worker.conftest import (
    ContainerFactory,
    eventually,
    run_statuses,
    start_runs,
    steps_of,
)

STEPS_PER_RUN = 6
DEAD_REDIS = "redis://127.0.0.1:1/0"


class BlockingLlm:
    """Answers like the wrapped gateway, then blocks forever from call ``block_at`` on."""

    def __init__(self, inner: LlmGateway, *, block_at: int) -> None:
        self._inner = inner
        self._block_at = block_at
        self.calls = 0
        self.blocked = asyncio.Event()

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.calls += 1
        if self.calls >= self._block_at:
            self.blocked.set()
            await asyncio.Event().wait()
        return await self._inner.complete(request)


class CrashedLease:
    """The lease of a process that died: nothing is ever released or renewed again."""

    def __init__(self, inner: RunLeaseManager) -> None:
        self._inner = inner

    async def claim(self, *, owner: str, limit: int, ttl: timedelta) -> list[EntityId]:
        return await self._inner.claim(owner=owner, limit=limit, ttl=ttl)

    async def acquire(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        return await self._inner.acquire(run_id, owner=owner, ttl=ttl)

    async def renew(self, run_id: EntityId, *, owner: str, ttl: timedelta) -> bool:
        return await self._inner.renew(run_id, owner=owner, ttl=ttl)

    async def release(self, run_id: EntityId, *, owner: str) -> None:
        return None

    async def recover_expired(self) -> list[EntityId]:
        return await self._inner.recover_expired()


def block_llm(container: Container, *, block_at: int) -> BlockingLlm:
    engine: Any = container.run_engine
    blocking = BlockingLlm(engine._orchestrator._llm, block_at=block_at)
    engine._orchestrator._llm = blocking
    engine._participant._llm = blocking
    return blocking


def record_executions(container: Container) -> list[UUID]:
    """Wrap ``RunEngine.execute`` (the scheduler calls it through the instance)."""
    executed: list[UUID] = []
    original: Callable[..., Awaitable[ExecutionResult]] = container.run_engine.execute

    async def recording(run_id: EntityId, *, owner: str) -> ExecutionResult:
        executed.append(run_id)
        return await original(run_id, owner=owner)

    container.run_engine.execute = recording  # type: ignore[method-assign]
    return executed


async def all_completed(db: AsyncEngine, total: int) -> bool:
    return (await run_statuses(db)).get("COMPLETED", 0) == total


async def test_two_workers_never_execute_the_same_run(
    db: AsyncEngine, make_container: ContainerFactory, redis_container: RedisContainer
) -> None:
    redis = redis_url(redis_container)
    first = await make_container("worker-a", redis=redis)
    second = await make_container("worker-b", redis=redis)
    by_first, by_second = record_executions(first), record_executions(second)
    await first.start()
    await second.start()

    run_ids = await start_runs(first, 50)
    await eventually(lambda: all_completed(db, 50), within=120)

    assert set(by_first).isdisjoint(by_second)
    assert set(by_first) | set(by_second) == set(run_ids)
    assert by_first and by_second  # both workers took part
    for run_id in run_ids:
        steps = await steps_of(db, run_id)
        assert [s[0] for s in steps] == list(range(STEPS_PER_RUN))
        assert {(status, attempts) for _, _, status, attempts, _, _ in steps} == {("SUCCEEDED", 1)}


async def test_a_crashed_worker_is_resumed_without_rerunning_succeeded_steps(
    db: AsyncEngine, make_container: ContainerFactory
) -> None:
    crashed = await make_container("worker-crashed", app_mode="api")
    engine: Any = crashed.run_engine
    engine._lease = CrashedLease(engine._lease)
    llm = block_llm(crashed, block_at=4)  # steps 0-2 succeed, step 3 hangs in the LLM
    (run_id,) = await start_runs(crashed, 1)

    assert await engine._lease.claim(owner="worker-crashed", limit=1, ttl=timedelta(seconds=3))
    execution = asyncio.create_task(crashed.run_engine.execute(run_id, owner="worker-crashed"))
    await asyncio.wait_for(llm.blocked.wait(), 30)
    execution.cancel()  # the process dies: no release, no more renewals
    await asyncio.gather(execution, return_exceptions=True)
    before = await steps_of(db, run_id)
    assert [(s[0], s[2]) for s in before] == [
        (0, "SUCCEEDED"),
        (1, "SUCCEEDED"),
        (2, "SUCCEEDED"),
        (3, "RUNNING"),
    ]

    survivor = await make_container("worker-survivor")
    await survivor.start()
    await eventually(lambda: all_completed(db, 1), within=60)

    after = await steps_of(db, run_id)
    assert after[:3] == before[:3]  # same rows: never executed again
    assert after[3][2:4] == ("SUCCEEDED", 2)
    assert len(after) == STEPS_PER_RUN


async def test_without_redis_runs_still_complete_by_polling(
    db: AsyncEngine, make_container: ContainerFactory
) -> None:
    worker = await make_container("worker-no-redis", redis=DEAD_REDIS)
    await worker.start()

    await start_runs(worker, 3)
    await eventually(lambda: all_completed(db, 3), within=60)

    assert await worker.check_redis() is RedisHealth.DEGRADED


async def test_graceful_shutdown_requeues_the_run_and_another_worker_finishes_it(
    db: AsyncEngine, make_container: ContainerFactory, redis_container: RedisContainer
) -> None:
    redis = redis_url(redis_container)
    leaving = await make_container("worker-leaving", redis=redis)
    llm = block_llm(leaving, block_at=1)
    await leaving.start()
    (run_id,) = await start_runs(leaving, 1)
    await asyncio.wait_for(llm.blocked.wait(), 30)

    assert leaving.worker is not None
    await asyncio.wait_for(leaving.worker.stop(), 10)

    assert await run_statuses(db) == {"QUEUED": 1}
    (step,) = await steps_of(db, run_id)
    assert step[:3] == (0, "ORCHESTRATION", "RUNNING")

    successor = await make_container("worker-successor", redis=redis)
    await successor.start()
    await eventually(lambda: all_completed(db, 1), within=60)

    steps = await steps_of(db, run_id)
    assert steps[0][2:4] == ("SUCCEEDED", 2)
    assert len(steps) == STEPS_PER_RUN
