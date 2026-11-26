"""Provider keys follow a rotation in Secrets Manager without a redeploy (FONTE §13)."""

import asyncio

import pytest
from pydantic import SecretStr

from app.bootstrap.rotating_secret import RotatingSecret, SecretUnavailableError


class Source:
    def __init__(self, *values: SecretStr | Exception | None) -> None:
        self.values = list(values)
        self.calls = 0

    async def __call__(self) -> SecretStr | None:
        self.calls += 1
        value = self.values[0] if len(self.values) == 1 else self.values.pop(0)
        if isinstance(value, Exception):
            raise value
        return value


async def test_load_fails_loudly_without_a_key() -> None:
    secret = RotatingSecret("x", Source(None), refresh_seconds=60, rotates=False)
    with pytest.raises(SecretUnavailableError):
        await secret.load()
    with pytest.raises(SecretUnavailableError):
        secret.current()


async def test_static_key_never_starts_a_refresh_task() -> None:
    source = Source(SecretStr("k"))
    secret = RotatingSecret("x", source, refresh_seconds=0.01, rotates=False)
    await secret.load()
    secret.start_refresh()
    await asyncio.sleep(0.05)
    assert source.calls == 1
    assert await secret.aget() == "k"
    await secret.aclose()


async def test_rotating_key_is_refreshed_and_a_failure_keeps_the_last_good_one(
    caplog: pytest.LogCaptureFixture,
) -> None:
    source = Source(SecretStr("k1"), RuntimeError("aws down"), SecretStr("k2"))
    secret = RotatingSecret("azure", source, refresh_seconds=0.01, rotates=True)
    await secret.load()
    secret.start_refresh()

    async with asyncio.timeout(2):
        while secret.current() != "k2":  # noqa: ASYNC110 - polling the cached value
            await asyncio.sleep(0.005)
    await secret.aclose()

    assert "secret_refresh_failed" in caplog.text
    assert "aws down" not in caplog.text
