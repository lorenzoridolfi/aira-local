"""``migrations/env.py`` resolves ``DB_SECRET_ARN`` inside the online (async) run.

The online path runs under ``asyncio.run(_run_async())``; reading the secret with a nested
``asyncio.run`` failed with "cannot be called from a running event loop". The engine is
replaced by a stub that stops the run as soon as it receives the URL, so no database is
needed.
"""

from pathlib import Path
from typing import Any

import pytest
import sqlalchemy.ext.asyncio
from alembic import command
from alembic.config import Config

from app.bootstrap.secrets import Boto3SecretFetcher

APP_ROOT = Path(__file__).resolve().parents[3]
ARN = "arn:aws:secretsmanager:us-east-1:000000000000:secret:dev/aira/app-AbCdEf"


class EngineRequestedError(Exception):
    def __init__(self, url: Any) -> None:
        super().__init__(str(url))
        self.url = url


def _stop_at_engine(url: Any, **_: Any) -> None:
    raise EngineRequestedError(url)


async def _fake_fetch(self: Boto3SecretFetcher, arn: str) -> str:
    assert arn == ARN
    return '{"DATABASE_URL": "postgresql://u:p@db.internal:5432/airadb"}'


def test_online_upgrade_reads_the_database_url_from_db_secret_arn(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("DB_SECRET_ARN", ARN)
    monkeypatch.setattr(Boto3SecretFetcher, "fetch", _fake_fetch)
    monkeypatch.setattr(sqlalchemy.ext.asyncio, "create_async_engine", _stop_at_engine)
    config = Config(str(APP_ROOT / "alembic.ini"))
    config.attributes["configure_logger"] = False

    with pytest.raises(EngineRequestedError) as raised:
        command.upgrade(config, "head")

    assert str(raised.value.url).startswith("postgresql+asyncpg://u:")
    assert str(raised.value.url).endswith("@db.internal:5432/airadb")
