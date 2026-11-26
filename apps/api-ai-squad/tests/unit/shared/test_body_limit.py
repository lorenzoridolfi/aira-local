"""``BodySizeLimitMiddleware`` with exempt routes (design §3.1, ANX-21): a route listed by
method and path keeps its body unlimited (its use case imposes its own limit); every other
route, and the same path under another method, keeps the global limit."""

from collections.abc import AsyncIterator

import httpx
import pytest
from fastapi import FastAPI, Request

from app.shared.interfaces.http.body_limit import BodySizeLimitMiddleware
from app.shared.interfaces.http.problems import install_problem_handlers

LIMIT = 64


def _app() -> FastAPI:
    app = FastAPI()
    install_problem_handlers(app)
    app.add_middleware(
        BodySizeLimitMiddleware, max_bytes=LIMIT, exempt=frozenset({("POST", "/upload")})
    )

    async def size(request: Request) -> int:
        total = 0
        async for block in request.stream():
            total += len(block)
        return total

    app.add_api_route("/upload", size, methods=["POST", "PUT"])
    app.add_api_route("/other", size, methods=["POST"])
    return app


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    transport = httpx.ASGITransport(app=_app())
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


async def test_an_exempt_route_takes_a_body_above_the_limit(client: httpx.AsyncClient) -> None:
    response = await client.post("/upload", content=b"x" * (LIMIT * 10))
    assert (response.status_code, response.json()) == (200, LIMIT * 10)


async def test_an_exempt_route_takes_a_chunked_body_above_the_limit(
    client: httpx.AsyncClient,
) -> None:
    async def chunks() -> AsyncIterator[bytes]:
        for _ in range(10):
            yield b"x" * LIMIT

    response = await client.post("/upload", content=chunks())
    assert (response.status_code, response.json()) == (200, LIMIT * 10)


async def test_other_routes_and_other_methods_keep_the_limit(client: httpx.AsyncClient) -> None:
    other = await client.post("/other", content=b"x" * (LIMIT + 1))
    same_path_other_method = await client.put("/upload", content=b"x" * (LIMIT + 1))
    assert (other.status_code, same_path_other_method.status_code) == (413, 413)
    assert other.json()["code"] == "payload_too_large"


async def test_without_exemptions_every_route_is_limited() -> None:
    app = FastAPI()
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=LIMIT)

    @app.post("/upload")
    async def upload(request: Request) -> int:
        return len(await request.body())

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as c:
        assert (await c.post("/upload", content=b"x" * (LIMIT + 1))).status_code == 413
