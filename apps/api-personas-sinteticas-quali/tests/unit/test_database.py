"""Unit de `adapters.persistence.database` — args da engine async (mockada)."""

from unittest.mock import patch

from personas_sinteticas_quali.adapters.persistence import database
from personas_sinteticas_quali.config import get_settings

_URL = "postgresql+asyncpg://u:p@h:5432/db"


def test_build_engine_pool_and_connect_args():
    with patch.object(database, "create_async_engine") as m:
        database.build_engine(_URL)

    m.assert_called_once()
    args, kwargs = m.call_args
    assert args[0] == _URL                       # URL como 1º posicional
    assert kwargs["pool_pre_ping"] is True
    assert kwargs["pool_size"] == 5
    assert kwargs["max_overflow"] == 10
    assert kwargs["pool_recycle"] == 1800

    ca = kwargs["connect_args"]
    assert ca["timeout"] == 10                   # ex connect_timeout
    assert ca["server_settings"]["statement_timeout"] == "30000"
    # asyncpg NÃO aceita os kwargs libpq do psycopg2:
    assert "keepalives" not in ca
    assert "connect_timeout" not in ca
    assert "options" not in ca
    assert "check_same_thread" not in ca         # era coisa de sqlite sync


def test_build_engine_uses_settings_async_url(monkeypatch):
    # Hermético: patcha o get_settings do módulo (o .env resolveria o secret).
    from personas_sinteticas_quali.config import Settings

    test_settings = Settings(
        _env_file=None,
        database_url="postgresql://u:p@h:5432/db",
        api_app_internal_url="http://api-app.test:3001",
    )
    monkeypatch.setattr(database, "get_settings", lambda: test_settings)
    with patch.object(database, "create_async_engine") as m:
        database.build_engine()  # url=None → settings.async_database_url
    assert m.call_args.args[0] == _URL


def test_get_engine_is_singleton():
    get_settings.cache_clear()
    database.get_engine.cache_clear()
    try:
        with patch.object(database, "build_engine") as m:
            m.return_value = object()
            first = database.get_engine()
            second = database.get_engine()
        assert first is second
        m.assert_called_once()               # construída UMA vez [P1]
    finally:
        database.get_engine.cache_clear()
        get_settings.cache_clear()
