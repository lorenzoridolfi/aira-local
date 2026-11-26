import json

import pytest
from pydantic import SecretStr

from app.bootstrap.secrets import (
    SecretResolutionError,
    fetch_litellm_api_key,
    fetch_llm_api_key,
    litellm_key_secret_arn,
    llm_key_secret_arn,
    region_from_arn,
    resolve_secrets,
)
from app.bootstrap.settings import Settings

DB_ARN = "arn:aws:secretsmanager:sa-east-1:123456789012:secret:dev/db-AbCdEf"
REDIS_ARN = "arn:aws:secretsmanager:sa-east-1:123456789012:secret:dev/redis-AbCdEf"
AZURE_ARN = "arn:aws:secretsmanager:us-east-1:123456789012:secret:dev/azure-AbCdEf"


class FakeFetcher:
    def __init__(self, values: dict[str, str]) -> None:
        self.values = values
        self.calls: list[str] = []

    async def fetch(self, arn: str) -> str:
        self.calls.append(arn)
        return self.values[arn]


def _settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "env": "local",
        "auth_enabled": False,
        "llm_provider": "fake",
        "search_provider": "fake",
        "embedding_dimensions": 1024,
        "api_app_internal_url": "http://api-app:3001",
    }
    base.update(overrides)
    return Settings.model_validate(base)


def test_region_comes_from_the_arn() -> None:
    assert region_from_arn(DB_ARN) == "sa-east-1"


@pytest.mark.parametrize(
    "pointer", ["dev/db", "arn:aws:s3:::bucket", "arn:aws:secretsmanager::1:x"]
)
def test_partial_pointer_is_refused(pointer: str) -> None:
    with pytest.raises(SecretResolutionError):
        region_from_arn(pointer)


async def test_rds_managed_secret_becomes_asyncpg_url() -> None:
    payload = json.dumps(
        {
            "username": "app",
            "password": "p@ss:word",
            "host": "db.local",
            "port": 5432,
            "dbname": "airadb",
        }
    )
    fetcher = FakeFetcher({DB_ARN: payload})

    resolved = await resolve_secrets(_settings(db_secret_arn=DB_ARN), fetcher)

    assert resolved.database_url is not None
    assert (
        resolved.database_url.get_secret_value()
        == "postgresql+asyncpg://app:p%40ss%3Aword@db.local:5432/airadb"
    )


async def test_plain_and_keyed_payloads_are_accepted() -> None:
    fetcher = FakeFetcher(
        {
            DB_ARN: "postgresql+asyncpg://a:b@h/d",
            REDIS_ARN: json.dumps({"REDIS_URL": "rediss://cache:6379"}),
            AZURE_ARN: json.dumps({"api_key": "azure-key"}),
        }
    )

    resolved = await resolve_secrets(
        _settings(
            db_secret_arn=DB_ARN, redis_secret_arn=REDIS_ARN, azure_openai_secret_arn=AZURE_ARN
        ),
        fetcher,
    )

    assert resolved.database_url is not None
    assert resolved.database_url.get_secret_value() == "postgresql+asyncpg://a:b@h/d"
    assert resolved.redis_url is not None
    assert resolved.redis_url.get_secret_value() == "rediss://cache:6379"
    assert resolved.azure_openai_api_key is not None
    assert resolved.azure_openai_api_key.get_secret_value() == "azure-key"


async def test_direct_value_wins_over_pointer() -> None:
    fetcher = FakeFetcher({})

    resolved = await resolve_secrets(
        _settings(database_url=SecretStr("postgresql+asyncpg://x/y"), db_secret_arn=DB_ARN),
        fetcher,
    )

    assert fetcher.calls == []
    assert resolved.database_url is not None
    assert resolved.database_url.get_secret_value() == "postgresql+asyncpg://x/y"


async def test_payload_without_known_key_fails_without_leaking() -> None:
    fetcher = FakeFetcher({REDIS_ARN: json.dumps({"other": "secret-value"})})

    with pytest.raises(SecretResolutionError) as exc_info:
        await resolve_secrets(
            _settings(
                database_url=SecretStr("postgresql+asyncpg://x/y"), redis_secret_arn=REDIS_ARN
            ),
            fetcher,
        )
    assert "secret-value" not in str(exc_info.value)


SHARED_ARN = "arn:aws:secretsmanager:us-east-1:000000000000:secret:local/aira/app-6e03a4"
SHARED_PAYLOAD = json.dumps(
    {
        "AZURE_OPENAI_API_KEY": "shared-azure-key",
        "AZURE_OPENAI_ENDPOINT": "https://aira.openai.azure.com/",
        "AZURE_OPENAI_API_VERSION": "2025-03-01-preview",
        "CREW_AZURE_OPENAI_MODEL": "gpt-5.4",
        "DATABASE_URL": "postgresql://ignored",
    }
)


def _azure_settings(**overrides: object) -> Settings:
    return _settings(
        llm_provider="azure_openai",
        database_url=SecretStr("postgresql+asyncpg://x/y"),
        aws_secret_arn=SHARED_ARN,
        **overrides,
    )


async def test_shared_secret_fills_the_azure_client_like_api_ai_squad() -> None:
    fetcher = FakeFetcher({SHARED_ARN: SHARED_PAYLOAD})
    settings = _azure_settings()

    resolved = await resolve_secrets(settings, fetcher)

    assert resolved.azure_openai_endpoint == "https://aira.openai.azure.com/"
    assert resolved.azure_openai_api_version == "2025-03-01-preview"
    assert resolved.azure_openai_orchestrator_deployment == "gpt-5.4"
    assert resolved.azure_openai_participant_deployment == "gpt-5.4"
    assert resolved.database_url is not None
    assert resolved.database_url.get_secret_value() == "postgresql+asyncpg://x/y"
    assert llm_key_secret_arn(resolved) == SHARED_ARN
    key = await fetch_llm_api_key(resolved, fetcher)
    assert key is not None
    assert key.get_secret_value() == "shared-azure-key"


async def test_environment_wins_over_the_shared_secret() -> None:
    fetcher = FakeFetcher({SHARED_ARN: SHARED_PAYLOAD})
    settings = _azure_settings(
        azure_openai_participant_deployment="gpt-5.4-mini",
        azure_openai_api_key=SecretStr("env-key"),
    )

    resolved = await resolve_secrets(settings, fetcher)

    assert resolved.azure_openai_participant_deployment == "gpt-5.4-mini"
    assert resolved.azure_openai_orchestrator_deployment == "gpt-5.4"
    assert llm_key_secret_arn(resolved) is None
    key = await fetch_llm_api_key(resolved, fetcher)
    assert key is not None
    assert key.get_secret_value() == "env-key"


async def test_dedicated_key_secret_wins_over_the_shared_one() -> None:
    fetcher = FakeFetcher({SHARED_ARN: SHARED_PAYLOAD, AZURE_ARN: "dedicated-key"})
    settings = _azure_settings(azure_openai_secret_arn=AZURE_ARN)

    resolved = await resolve_secrets(settings, fetcher)

    assert llm_key_secret_arn(resolved) == AZURE_ARN
    key = await fetch_llm_api_key(resolved, fetcher)
    assert key is not None
    assert key.get_secret_value() == "dedicated-key"


async def test_shared_secret_without_azure_key_names_it_without_leaking() -> None:
    payload = json.dumps({"AZURE_OPENAI_API_KEY": "leak-me", "AZURE_OPENAI_ENDPOINT": "x"})
    fetcher = FakeFetcher({SHARED_ARN: payload})

    with pytest.raises(SecretResolutionError, match="AZURE_OPENAI_API_VERSION") as exc_info:
        await resolve_secrets(_azure_settings(), fetcher)
    assert "leak-me" not in str(exc_info.value)


async def test_shared_secret_is_ignored_without_the_azure_provider() -> None:
    fetcher = FakeFetcher({})

    await resolve_secrets(
        _settings(database_url=SecretStr("postgresql+asyncpg://x/y"), aws_secret_arn=SHARED_ARN),
        fetcher,
    )

    assert fetcher.calls == []


LITELLM_PAYLOAD = json.dumps(
    {
        "LITELLM_BASE_URL": "https://gateway.example/v1",
        "LITELLM_API_KEY": "shared-litellm-key",
        "LITELLM_CHAT_MODEL": "aira-gpt-5.4",
        "AZURE_OPENAI_API_KEY": "not-this-one",
    }
)


def _litellm_settings(**overrides: object) -> Settings:
    return _settings(
        llm_provider="litellm",
        database_url=SecretStr("postgresql+asyncpg://x/y"),
        aws_secret_arn=SHARED_ARN,
        **overrides,
    )


async def test_shared_secret_fills_the_litellm_gateway() -> None:
    fetcher = FakeFetcher({SHARED_ARN: LITELLM_PAYLOAD})

    resolved = await resolve_secrets(_litellm_settings(), fetcher)

    assert resolved.litellm_base_url == "https://gateway.example/v1"
    assert resolved.litellm_orchestrator_model == "aira-gpt-5.4"
    assert resolved.litellm_participant_model == "aira-gpt-5.4"
    assert resolved.azure_openai_endpoint is None
    assert resolved.litellm_api_version is None
    assert litellm_key_secret_arn(resolved) == SHARED_ARN
    key = await fetch_litellm_api_key(resolved, fetcher)
    assert key is not None
    assert key.get_secret_value() == "shared-litellm-key"


async def test_environment_wins_over_the_shared_litellm_secret() -> None:
    fetcher = FakeFetcher({SHARED_ARN: LITELLM_PAYLOAD})
    settings = _litellm_settings(
        litellm_participant_model="aira-gpt-4o-mini", litellm_api_key=SecretStr("env-key")
    )

    resolved = await resolve_secrets(settings, fetcher)

    assert resolved.litellm_participant_model == "aira-gpt-4o-mini"
    assert resolved.litellm_orchestrator_model == "aira-gpt-5.4"
    assert litellm_key_secret_arn(resolved) is None
    key = await fetch_litellm_api_key(resolved, fetcher)
    assert key is not None
    assert key.get_secret_value() == "env-key"


@pytest.mark.parametrize(
    ("extra", "expected"),
    [
        ({"AZURE_OPENAI_API_VERSION": "2025-03-01-preview"}, "2025-03-01-preview"),
        (
            {"AZURE_OPENAI_API_VERSION": "2025-03-01-preview", "LITELLM_API_VERSION": "2026-01"},
            "2026-01",
        ),
    ],
)
async def test_shared_secret_fills_the_litellm_api_version(
    extra: dict[str, str], expected: str
) -> None:
    payload = json.dumps({**json.loads(LITELLM_PAYLOAD), **extra})
    fetcher = FakeFetcher({SHARED_ARN: payload})

    resolved = await resolve_secrets(_litellm_settings(), fetcher)

    assert resolved.litellm_api_version == expected


async def test_environment_api_version_wins_over_the_shared_secret() -> None:
    payload = json.dumps(
        {**json.loads(LITELLM_PAYLOAD), "AZURE_OPENAI_API_VERSION": "2025-03-01-preview"}
    )
    fetcher = FakeFetcher({SHARED_ARN: payload})

    resolved = await resolve_secrets(_litellm_settings(litellm_api_version="2026-04"), fetcher)

    assert resolved.litellm_api_version == "2026-04"


async def test_shared_secret_without_litellm_url_names_it_without_leaking() -> None:
    payload = json.dumps({"LITELLM_API_KEY": "leak-me", "LITELLM_CHAT_MODEL": "aira-gpt-5.4"})
    fetcher = FakeFetcher({SHARED_ARN: payload})

    with pytest.raises(SecretResolutionError, match="LITELLM_BASE_URL") as exc_info:
        await resolve_secrets(_litellm_settings(), fetcher)
    assert "leak-me" not in str(exc_info.value)
