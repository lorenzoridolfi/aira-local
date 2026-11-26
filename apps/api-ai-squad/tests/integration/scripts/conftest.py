"""Fixtures for the operational scripts: a migrated ``ai_crew`` copy and script settings."""

from typing import Any

from app.bootstrap.settings import Settings
from tests.integration.catalog.conftest import engine, migrated_database, seeder  # noqa: F401
from tests.integration.conftest import fresh_database, postgres_server  # noqa: F401


def script_settings(database_url: str, **overrides: Any) -> Settings:
    values: dict[str, Any] = {
        "env": "local",
        "auth_enabled": False,
        "database_url": database_url,
        "llm_provider": "fake",
        "search_provider": "fake",
        "embedding_dimensions": 1024,
        "local_auth_tenant_id": "local-tenant",
        **overrides,
    }
    return Settings.model_validate(values)
