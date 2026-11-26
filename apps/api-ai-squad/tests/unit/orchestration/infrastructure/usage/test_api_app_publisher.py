"""``ApiAppUsagePublisher``: fail-open delivery to the api-app's ledger (spec LU-07, LU-10)."""

import asyncio
import json
import logging
from collections.abc import Callable
from datetime import UTC, datetime

import httpx
import pytest

from app.modules.orchestration.application.ports.outbound.usage import UsageEvent
from app.modules.orchestration.infrastructure.usage.api_app_publisher import (
    BACKOFF_SECONDS,
    FAILURES_TO_OPEN,
    OPEN_SECONDS,
    ApiAppUsagePublisher,
)

TENANT = "11111111-1111-1111-1111-111111111111"


def _event(key: str = "azure:resp_1", tenant: str = TENANT) -> UsageEvent:
    return UsageEvent(
        event_key=key,
        provider_response_id=key.removeprefix("azure:"),
        tenant_id=tenant,
        user_id=None,
        correlation_id="run-1",
        operation="squad_spawn",
        provider="azure",
        model="gpt-5.4",
        input_tokens=10,
        output_tokens=5,
        cached_tokens=0,
        cache_write_tokens=None,
        reasoning_tokens=None,
        occurred_at=datetime(2026, 10, 14, tzinfo=UTC),
    )


class _Server:
    """An httpx transport answering from a list of status codes (or exceptions)."""

    def __init__(self, *answers: int | Exception) -> None:
        self.answers = list(answers)
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        answer = self.answers.pop(0) if self.answers else 201
        if isinstance(answer, Exception):
            raise answer
        return httpx.Response(answer, json={"created": answer == 201})

    @property
    def bodies(self) -> list[dict[str, object]]:
        return [json.loads(request.content) for request in self.requests]


class _Clock:
    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        return self.now


def _publisher(
    server: _Server,
    *,
    sleeps: list[float] | None = None,
    clock: Callable[[], float] | None = None,
    maxsize: int = 1000,
) -> ApiAppUsagePublisher:
    recorded = sleeps if sleeps is not None else []

    async def sleep(seconds: float) -> None:
        recorded.append(seconds)

    return ApiAppUsagePublisher(
        "http://api-app:3001/",
        sleep=sleep,
        monotonic=clock or _Clock(),
        transport=httpx.MockTransport(server.handler),
        maxsize=maxsize,
    )


async def _drain(publisher: ApiAppUsagePublisher) -> None:
    await asyncio.wait_for(publisher._queue.join(), 1)


async def test_event_is_posted_to_the_internal_route() -> None:
    server = _Server(201)
    publisher = _publisher(server)

    publisher.publish(_event())
    await _drain(publisher)
    await publisher.aclose()

    assert publisher.url == "http://api-app:3001/internal/llm-usage"
    (request,) = server.requests
    assert request.method == "POST"
    assert str(request.url) == "http://api-app:3001/internal/llm-usage"
    assert server.bodies[0] == _event().to_payload()


async def test_duplicate_200_is_a_success() -> None:
    server = _Server(200, 201)
    publisher = _publisher(server)

    publisher.publish(_event("azure:a"))
    publisher.publish(_event("azure:b"))
    await _drain(publisher)
    await publisher.aclose()

    assert len(server.requests) == 2
    assert publisher._consecutive_failures == 0


async def test_5xx_and_timeouts_are_retried_with_backoff() -> None:
    server = _Server(503, httpx.ConnectTimeout("slow"), 201)
    sleeps: list[float] = []
    publisher = _publisher(server, sleeps=sleeps)

    publisher.publish(_event())
    await _drain(publisher)
    await publisher.aclose()

    assert len(server.requests) == 3
    assert sleeps == list(BACKOFF_SECONDS)
    assert publisher._consecutive_failures == 0


async def test_4xx_is_not_retried(caplog: pytest.LogCaptureFixture) -> None:
    server = _Server(422)
    publisher = _publisher(server)

    with caplog.at_level(logging.ERROR):
        publisher.publish(_event())
        await _drain(publisher)
    await publisher.aclose()

    assert len(server.requests) == 1
    assert publisher._consecutive_failures == 1
    assert any(record.message == "usage_publish_rejected" for record in caplog.records)


async def test_exhausted_retries_count_as_one_failure() -> None:
    server = _Server(500, 500, 500)
    publisher = _publisher(server)

    publisher.publish(_event())
    await _drain(publisher)
    await publisher.aclose()

    assert len(server.requests) == 3
    assert publisher._consecutive_failures == 1


async def test_breaker_opens_after_consecutive_failures_and_closes_after_the_window() -> None:
    clock = _Clock()
    server = _Server(*([422] * FAILURES_TO_OPEN))
    publisher = _publisher(server, clock=clock)

    for index in range(FAILURES_TO_OPEN):
        publisher.publish(_event(f"azure:{index}"))
    await _drain(publisher)
    assert len(server.requests) == FAILURES_TO_OPEN

    publisher.publish(_event("azure:dropped"))
    await _drain(publisher)
    assert len(server.requests) == FAILURES_TO_OPEN  # dropped without network I/O

    clock.now += OPEN_SECONDS + 1
    publisher.publish(_event("azure:after"))
    await _drain(publisher)
    await publisher.aclose()

    assert server.bodies[-1]["event_key"] == "azure:after"
    assert publisher._consecutive_failures == 0


async def test_event_without_tenant_is_dropped_without_post() -> None:
    server = _Server()
    publisher = _publisher(server)

    publisher.publish(_event(tenant=""))
    await _drain(publisher)
    await publisher.aclose()

    assert server.requests == []


async def test_full_queue_drops_the_new_event_without_raising(
    caplog: pytest.LogCaptureFixture,
) -> None:
    server = _Server()
    publisher = _publisher(server, maxsize=1)

    with caplog.at_level(logging.ERROR):
        # No await between the two: the dispatcher has not taken the first one yet.
        publisher.publish(_event("azure:kept"))
        publisher.publish(_event("azure:dropped"))
    await _drain(publisher)
    await publisher.aclose()

    assert [body["event_key"] for body in server.bodies] == ["azure:kept"]
    assert any(record.message == "usage_queue_full" for record in caplog.records)


async def test_close_drains_pending_events_and_is_idempotent() -> None:
    server = _Server()
    publisher = _publisher(server)

    for index in range(5):
        publisher.publish(_event(f"azure:{index}"))
    await publisher.aclose()
    await publisher.aclose()

    assert len(server.requests) == 5
    publisher.publish(_event("azure:late"))  # after close: logged, never raised
    assert len(server.requests) == 5


async def test_close_gives_up_after_its_grace(caplog: pytest.LogCaptureFixture) -> None:
    release = asyncio.Event()

    async def stuck(request: httpx.Request) -> httpx.Response:
        await release.wait()
        return httpx.Response(201)

    publisher = ApiAppUsagePublisher("http://api-app:3001", transport=httpx.MockTransport(stuck))
    publisher.publish(_event())
    await asyncio.sleep(0)

    with caplog.at_level(logging.ERROR):
        await publisher.aclose(grace_seconds=0.01)

    assert any(record.message == "usage_close_timeout" for record in caplog.records)


async def test_close_without_any_event_only_closes_the_client() -> None:
    publisher = _publisher(_Server())
    await publisher.aclose()
    assert publisher._task is None
