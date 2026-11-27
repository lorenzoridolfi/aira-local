"""Protocolo de publicação exercitado com conexão HTTP local real."""

import asyncio
import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
from omegaconf import DictConfig
from web_search_lambda.publisher import Publisher
from web_search_lambda.usage import Usage

from pesquisa_web.cli import load_configuration


@pytest.fixture
def policy() -> DictConfig:
    """Carrega a política real da Lambda."""
    return load_configuration(
        "web_search", directory=Path(__file__).resolve().parents[1] / "config/aws",
    ).service.usage


@asynccontextmanager
async def destination(
    statuses: list[int], delay: float = 0,
) -> AsyncIterator[tuple[str, list[dict], list[float]]]:
    """Abre um destino TCP HTTP e registra cada corpo e instante recebidos."""
    bodies: list[dict] = []
    times: list[float] = []
    tasks: list[asyncio.Task] = []

    async def receive(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        """Recebe um POST real e devolve o status HTTP do cenário."""
        task = asyncio.current_task()
        assert task is not None
        tasks.append(task)
        try:
            headers = (await reader.readuntil(b"\r\n\r\n")).decode("ascii")
            assert headers.startswith("POST /internal/llm-usage HTTP/1.1\r\n")
            length = next(
                int(line.split(":", 1)[1])
                for line in headers.splitlines() if line.lower().startswith("content-length:")
            )
            bodies.append(json.loads(await reader.readexactly(length)))
            times.append(asyncio.get_running_loop().time())
            status = statuses[min(len(bodies) - 1, len(statuses) - 1)]
            await asyncio.sleep(delay)
            writer.write(
                f"HTTP/1.1 {status} Test\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode()
            )
            await writer.drain()
        finally:
            writer.close()
            await writer.wait_closed()

    server = await asyncio.start_server(receive, "127.0.0.1", 0)
    async with server:
        port = server.sockets[0].getsockname()[1]
        try:
            yield f"http://127.0.0.1:{port}/internal/llm-usage", bodies, times
        finally:
            for task in tasks:
                if not task.done():
                    task.cancel()
            await asyncio.gather(*tasks, return_exceptions=True)


async def observed(count: int = 1) -> Usage:
    """Coleta eventos distintos pelo observador produtivo."""
    usage = Usage()
    usage.bind(uuid4(), str(uuid4()), str(uuid4()))
    observer = usage.observer("squad_web_search_plan", uuid4().hex)
    for _ in range(count):
        await observer(httpx.Response(200, json={
            "id": uuid4().hex, "usage": {"prompt_tokens": 9, "completion_tokens": 5},
        }))
    return usage


async def send(publisher: Publisher, usage: Usage, url: str, policy: DictConfig, budget: float):
    """Envia eventos com a identidade observada."""
    await publisher.publish(
        usage.events, url, policy, budget, str(uuid4()),
        [str(usage.events[0]["correlation_id"])],
    )


@pytest.mark.asyncio
async def test_retry_and_idempotent_payload(policy, capsys):
    """Exerce 5xx, backoffs, inserção e reenvio idêntico com HTTP 200."""
    usage = await observed()
    publisher = Publisher()
    async with destination([503, 502, 201, 200]) as (url, bodies, times):
        budget = policy.max_attempts * policy.attempt_timeout_seconds + sum(policy.backoff_seconds)
        await send(publisher, usage, url, policy, budget)
        await send(publisher, usage, url, policy, budget)
    assert bodies == [usage.events[0]] * 4
    assert times[1] - times[0] >= policy.backoff_seconds[0]
    assert times[2] - times[1] >= policy.backoff_seconds[1]
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [(r["status"], r["attempts"]) for r in records[::2]] == [(201, 3), (200, 1)]
    assert all(r["delivered"] == 1 and r["discarded"] == 0 for r in records[1::2])


@pytest.mark.asyncio
@pytest.mark.parametrize("status", [400, 302, 429])
async def test_rejection_no_retry(policy, capsys, status):
    """Não repete rejeições definitivas nem segue redirecionamento."""
    usage = await observed()
    async with destination([status]) as (url, bodies, _):
        await send(Publisher(), usage, url, policy, policy.attempt_timeout_seconds)
    assert bodies == usage.events
    record, summary = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert record["status"] == status and record["attempts"] == 1
    assert record["reason"] == "rejected" and summary["discarded"] == 1


@pytest.mark.asyncio
async def test_circuit_across_publications(policy, capsys):
    """Abre por falhas de eventos e permite publicação após o prazo."""
    policy.open_seconds = policy.backoff_seconds[0]
    publisher = Publisher()
    usage = await observed()
    async with destination([400] * policy.failures_to_open + [201]) as (url, bodies, _):
        for _ in range(policy.failures_to_open + 1):
            await send(publisher, usage, url, policy, policy.attempt_timeout_seconds)
        assert len(bodies) == policy.failures_to_open
        await asyncio.sleep(policy.open_seconds)
        await send(publisher, usage, url, policy, policy.attempt_timeout_seconds)
        assert len(bodies) == policy.failures_to_open + 1
    assert publisher.failures == 0
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert records[-4]["reason"] == "circuit_open"
    assert records[-2]["reason"] == "delivered"


@pytest.mark.asyncio
async def test_timeout_and_budget(policy, capsys):
    """Limita tentativas e não espera backoff sem saldo."""
    usage = await observed(2)
    policy.attempt_timeout_seconds = policy.backoff_seconds[0]
    budget = policy.attempt_timeout_seconds + policy.backoff_seconds[0] / 2
    loop = asyncio.get_running_loop()
    async with destination([201], delay=policy.open_seconds) as (url, bodies, _):
        start = loop.time()
        await send(Publisher(), usage, url, policy, budget)
        assert loop.time() - start < budget + policy.attempt_timeout_seconds
    assert len(bodies) <= len(usage.events)
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert records[0]["status"] in ("TimeoutError", "ReadTimeout")
    assert records[-1]["delivered"] == 0 and records[-1]["discarded"] == 2
