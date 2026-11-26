"""ASGI middleware rejecting request bodies above a size limit with 413 (problem+json).

``Content-Length`` is checked up front; chunked bodies are counted while they stream, so a
client cannot bypass the limit by omitting the header. A route in ``exempt`` (method and exact
path) passes untouched: it streams its body and imposes its own limit (the attachment upload).
"""

import json
from collections.abc import Iterable

from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.shared.interfaces.http.problems import PROBLEM_JSON, PROBLEM_TYPE_PREFIX


class BodySizeLimitMiddleware:
    def __init__(
        self, app: ASGIApp, *, max_bytes: int, exempt: Iterable[tuple[str, str]] = ()
    ) -> None:
        self._app = app
        self._max = max_bytes
        self._exempt = frozenset(exempt)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or (scope["method"], scope["path"]) in self._exempt:
            await self._app(scope, receive, send)
            return
        declared = dict(scope.get("headers", [])).get(b"content-length")
        if declared is not None and declared.isdigit() and int(declared) > self._max:
            await self._reject(send)
            return

        received = 0
        response_started = False
        rejected = False

        async def limited_receive() -> Message:
            nonlocal received, rejected
            if rejected:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                received += len(message.get("body", b""))
                if received > self._max:
                    # Answer now and make the app see a disconnect: frameworks turn an
                    # exception raised while reading the body into their own 400.
                    rejected = True
                    if not response_started:
                        await self._reject(send)
                    return {"type": "http.disconnect"}
            return message

        async def tracking_send(message: Message) -> None:
            nonlocal response_started
            if rejected:
                return  # the 413 was already sent; drop whatever the app answers
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        await self._app(scope, limited_receive, tracking_send)

    async def _reject(self, send: Send) -> None:
        body = json.dumps(
            {
                "type": f"{PROBLEM_TYPE_PREFIX}payload_too_large",
                "title": "Request Entity Too Large",
                "status": 413,
                "detail": f"request body exceeds {self._max} bytes",
                "code": "payload_too_large",
            }
        ).encode()
        await send(
            {
                "type": "http.response.start",
                "status": 413,
                "headers": [
                    (b"content-type", PROBLEM_JSON.encode()),
                    (b"content-length", str(len(body)).encode()),
                ],
            }
        )
        await send({"type": "http.response.body", "body": body})
