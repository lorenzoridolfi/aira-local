"""Provider API keys that follow a rotation in AWS Secrets Manager without a redeploy.

The Azure OpenAI and Cohere keys are read at startup and, when they come from a
``*_SECRET_ARN`` pointer, re-read every ``SECRET_REFRESH_SECONDS`` in the background. The SDK
clients ask for the key on every request (Azure: async callable; Cohere: sync callable), so a
rotated key is picked up by the next call. A failed refresh keeps the last good key and is
logged without the value.
"""

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable

from pydantic import SecretStr

logger = logging.getLogger(__name__)

type KeyFetcher = Callable[[], Awaitable[SecretStr | None]]


class SecretUnavailableError(RuntimeError):
    """The key was never loaded (missing configuration). Never carries a value."""


class RotatingSecret:
    def __init__(
        self,
        name: str,
        fetch: KeyFetcher,
        *,
        refresh_seconds: float,
        rotates: bool,
    ) -> None:
        self._name = name
        self._fetch = fetch
        self._refresh_seconds = refresh_seconds
        self._rotates = rotates
        self._value: SecretStr | None = None
        self._task: asyncio.Task[None] | None = None

    @property
    def rotates(self) -> bool:
        return self._rotates

    async def load(self) -> None:
        """First read. Fails loudly: a service without its key must not start."""
        self._value = await self._fetch()
        if self._value is None:
            raise SecretUnavailableError(f"{self._name} key is not configured")

    def current(self) -> str:
        """The cached key, for SDKs that take a synchronous provider (Cohere)."""
        if self._value is None:
            raise SecretUnavailableError(f"{self._name} key was not loaded")
        return self._value.get_secret_value()

    async def aget(self) -> str:
        """The cached key, for SDKs that take an async provider (Azure OpenAI)."""
        return self.current()

    def start_refresh(self) -> None:
        if self._rotates and self._task is None:
            self._task = asyncio.create_task(self._refresh_loop(), name=f"secret:{self._name}")

    async def aclose(self) -> None:
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    async def _refresh_loop(self) -> None:
        while True:
            await asyncio.sleep(self._refresh_seconds)
            try:
                value = await self._fetch()
            except Exception as error:
                logger.warning(
                    "secret_refresh_failed",
                    extra={"secret": self._name, "error_type": type(error).__name__},
                )
                continue
            if value is not None:
                self._value = value
