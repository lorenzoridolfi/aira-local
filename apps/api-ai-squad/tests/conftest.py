"""Shared pytest configuration.

The developer machine (and CI) may export variables such as ``DATABASE_URL`` or
``AZURE_OPENAI_*`` for other services. Every test starts from an environment without any
variable the ``Settings`` class reads, so a test only sees what it sets itself.
"""

from collections.abc import Iterator

import pytest

from app.bootstrap.settings import Settings


@pytest.fixture(autouse=True)
def _isolated_settings_env(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    for name in Settings.model_fields:
        monkeypatch.delenv(name.upper(), raising=False)
        monkeypatch.delenv(name, raising=False)
    yield
