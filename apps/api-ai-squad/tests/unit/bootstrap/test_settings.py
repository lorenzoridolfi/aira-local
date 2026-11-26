from decimal import Decimal

import pytest

from app.bootstrap.settings import (
    AppMode,
    InvalidSettingsError,
    LlmProvider,
    SearchProvider,
    Settings,
)

SECRET_DB = "postgresql+asyncpg://user:super-secret-pw@db:5432/app"
SECRET_KEY = "sk-very-secret-azure-key"


def _minimal_local(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENV", "local")
    monkeypatch.setenv("AUTH_ENABLED", "false")
    monkeypatch.setenv("DATABASE_URL", SECRET_DB)
    monkeypatch.setenv("LLM_PROVIDER", "fake")
    monkeypatch.setenv("SEARCH_PROVIDER", "fake")
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "1024")


def _full_dev(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ENV", "dev")
    monkeypatch.setenv("DATABASE_URL", SECRET_DB)
    monkeypatch.setenv("EMBEDDING_DIMENSIONS", "1024")
    monkeypatch.setenv("JWT_ISSUER", "aira-auth")
    monkeypatch.setenv("JWT_AUDIENCE", "aira")
    monkeypatch.setenv(
        "JWT_PUBLIC_KEY", "-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----"
    )
    monkeypatch.setenv("AZURE_OPENAI_ENDPOINT", "https://example.openai.azure.com")
    monkeypatch.setenv("AZURE_OPENAI_API_VERSION", "2026-01-01")
    monkeypatch.setenv("AZURE_OPENAI_API_KEY", SECRET_KEY)
    monkeypatch.setenv("AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT", "gpt-5.4-orch")
    monkeypatch.setenv("AZURE_OPENAI_PARTICIPANT_DEPLOYMENT", "gpt-5.4")
    monkeypatch.setenv("COHERE_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:123:secret:cohere")
    monkeypatch.setenv("COHERE_EMBED_MODEL", "embed-v4.0")
    monkeypatch.setenv("COHERE_RERANK_MODEL", "rerank-v3.5")
    monkeypatch.setenv("API_APP_URL", "http://api-app:3001")


def test_minimal_local_environment_is_valid(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)

    settings = Settings()

    assert settings.app_mode is AppMode.ALL
    assert settings.api_port == 5804
    assert settings.llm_provider is LlmProvider.FAKE
    assert settings.search_provider is SearchProvider.FAKE
    assert settings.default_max_cost_usd == Decimal("5.00")
    assert settings.lease_ttl_seconds == 120
    assert settings.dossier_max_bytes == 5_242_880
    assert settings.redis_key_prefix == "api-ai-squad-v4:local:"
    assert settings.llm_model is None
    assert settings.llm_max_retries == 3


def test_full_dev_environment_is_valid(monkeypatch: pytest.MonkeyPatch) -> None:
    _full_dev(monkeypatch)
    monkeypatch.setenv("CORS_ORIGINS", "https://a.example, https://b.example")
    monkeypatch.setenv("ROLE_SCOPES", '{"mjv-admin": ["runs:read", "catalog:admin"]}')
    monkeypatch.setenv(
        "MODEL_PRICING", '{"gpt-5.4": {"input_per_million": "1.25", "output_per_million": "10"}}'
    )
    monkeypatch.setenv("LLM_MODEL", "gpt-5.4")

    settings = Settings()

    assert settings.cors_origins == ["https://a.example", "https://b.example"]
    assert settings.role_scopes == {"mjv-admin": ["runs:read", "catalog:admin"]}
    assert settings.model_pricing["gpt-5.4"].output_per_million == Decimal(10)
    assert settings.jwt_algorithms == ["RS256"]
    assert settings.llm_model == "gpt-5.4"


def test_auth_disabled_outside_local_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("ENV", "dev")

    with pytest.raises(
        InvalidSettingsError, match="AUTH_ENABLED=false is only accepted with ENV=local"
    ):
        Settings()


def test_env_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.delenv("ENV")

    with pytest.raises(InvalidSettingsError):
        Settings()


def test_database_url_or_secret_arn_is_required(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.delenv("DATABASE_URL")

    with pytest.raises(InvalidSettingsError, match="DATABASE_URL or DB_SECRET_ARN"):
        Settings()


def test_azure_provider_requires_its_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "azure_openai")

    with pytest.raises(InvalidSettingsError, match="AZURE_OPENAI_ENDPOINT"):
        Settings()


def test_azure_provider_requires_the_usage_ledger_url(monkeypatch: pytest.MonkeyPatch) -> None:
    """LU-09: no default — a ``localhost`` in an ECS task would silently lose every event."""
    _full_dev(monkeypatch)
    monkeypatch.delenv("API_APP_URL")

    with pytest.raises(InvalidSettingsError, match="API_APP_INTERNAL_URL or API_APP_URL"):
        Settings()


def test_litellm_provider_requires_the_usage_ledger_url(monkeypatch: pytest.MonkeyPatch) -> None:
    """LU-11: the ledger does not depend on the provider."""
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "litellm")
    monkeypatch.setenv("LITELLM_BASE_URL", "https://gateway.example/v1")
    monkeypatch.setenv("LITELLM_API_KEY", "lk")

    with pytest.raises(InvalidSettingsError, match="required with LLM_PROVIDER=litellm"):
        Settings()


def test_fake_provider_does_not_need_the_usage_ledger_url(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _minimal_local(monkeypatch)

    assert Settings().api_app_internal_url is None


@pytest.mark.parametrize(
    ("variables", "expected"),
    [
        ({"API_APP_URL": "http://gateway-upstream"}, "http://gateway-upstream"),
        ({"CREW_API_APP_INTERNAL_URL": "http://legacy"}, "http://legacy"),
        (
            {"API_APP_URL": "http://gateway-upstream", "API_APP_INTERNAL_URL": "http://internal"},
            "http://internal",
        ),
    ],
)
def test_usage_ledger_url_takes_the_explicit_override_first(
    monkeypatch: pytest.MonkeyPatch, variables: dict[str, str], expected: str
) -> None:
    _full_dev(monkeypatch)
    monkeypatch.delenv("API_APP_URL")
    for name, value in variables.items():
        monkeypatch.setenv(name, value)

    assert Settings().api_app_internal_url == expected


def test_cohere_provider_requires_models(monkeypatch: pytest.MonkeyPatch) -> None:
    _full_dev(monkeypatch)
    monkeypatch.delenv("COHERE_RERANK_MODEL")

    with pytest.raises(InvalidSettingsError, match="COHERE_RERANK_MODEL"):
        Settings()


def test_auth_enabled_requires_a_key_source(monkeypatch: pytest.MonkeyPatch) -> None:
    _full_dev(monkeypatch)
    monkeypatch.delenv("JWT_PUBLIC_KEY")

    with pytest.raises(InvalidSettingsError, match="JWKS_URL or JWT_PUBLIC_KEY"):
        Settings()


def test_payload_logging_is_refused_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    _full_dev(monkeypatch)
    monkeypatch.setenv("ENV", "prod")
    monkeypatch.setenv("LOG_LLM_PAYLOADS", "true")

    with pytest.raises(InvalidSettingsError, match="LOG_LLM_PAYLOADS"):
        Settings()


def test_unknown_scope_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("ROLE_SCOPES", '{"mjv-admin": ["runs:delete"]}')

    with pytest.raises(InvalidSettingsError, match="unknown scopes"):
        Settings()


def test_secrets_never_appear_in_repr_or_validation_errors(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _full_dev(monkeypatch)

    settings = Settings()
    assert SECRET_DB not in repr(settings)
    assert SECRET_KEY not in repr(settings)
    assert "super-secret-pw" not in str(settings.model_dump())

    # Break validation while the secrets are set: the error must not echo them.
    monkeypatch.setenv("ENV", "prod")
    monkeypatch.setenv("AUTH_ENABLED", "false")
    with pytest.raises(InvalidSettingsError) as exc_info:
        Settings()
    rendered = str(exc_info.value) + repr(exc_info.value.args) + repr(exc_info.value.__cause__)
    assert SECRET_DB not in rendered
    assert SECRET_KEY not in rendered
    assert "super-secret-pw" not in rendered


def test_invalid_numeric_value_does_not_echo_secret_inputs(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _full_dev(monkeypatch)
    monkeypatch.setenv("DB_POOL_SIZE", "not-a-number")

    with pytest.raises(InvalidSettingsError) as exc_info:
        Settings()
    assert SECRET_KEY not in str(exc_info.value)
    assert SECRET_DB not in str(exc_info.value)


def test_empty_value_counts_as_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("ORCHESTRATOR_REASONING_EFFORT", "")
    monkeypatch.setenv("API_PORT", "")

    settings = Settings()

    assert settings.orchestrator_reasoning_effort is None
    assert settings.api_port == 5804


def test_shared_secret_stands_in_for_the_azure_configuration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "azure_openai")
    monkeypatch.setenv(
        "AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:000000000000:secret:local/aira/app"
    )
    monkeypatch.setenv("AWS_ENDPOINT_URL", "http://localhost:4566")
    # ``load_shared_secret_into_env`` copies the shared secret (with ``API_APP_URL``) first.
    monkeypatch.setenv("API_APP_URL", "http://api-app:3001")

    settings = Settings()

    assert settings.aws_secret_arn is not None
    assert settings.aws_endpoint_url == "http://localhost:4566"
    assert settings.azure_openai_endpoint is None


@pytest.mark.parametrize("value", ["azure", "Azure", "azure_openai"])
def test_shared_secret_provider_name_means_azure_openai(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    _full_dev(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", value)

    assert Settings().llm_provider is LlmProvider.AZURE_OPENAI


def test_llm_client_defaults_to_sdk_and_accepts_langchain(monkeypatch: pytest.MonkeyPatch) -> None:
    """LG-40: ``LLM_CLIENT`` picks the Azure client; the SDK stays the default."""
    _full_dev(monkeypatch)
    assert Settings().llm_client.value == "sdk"

    monkeypatch.setenv("LLM_CLIENT", "langchain")
    assert Settings().llm_client.value == "langchain"


def test_langchain_client_requires_the_responses_api(monkeypatch: pytest.MonkeyPatch) -> None:
    _full_dev(monkeypatch)
    monkeypatch.setenv("LLM_CLIENT", "langchain")
    monkeypatch.setenv("AZURE_OPENAI_USE_RESPONSES", "false")

    with pytest.raises(InvalidSettingsError, match="LLM_CLIENT=langchain"):
        Settings()


def test_litellm_provider_requires_its_configuration(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "litellm")

    with pytest.raises(InvalidSettingsError, match="LLM_PROVIDER=litellm requires") as caught:
        Settings()
    for name in (
        "LITELLM_BASE_URL",
        "LITELLM_API_KEY",
        "LITELLM_ORCHESTRATOR_MODEL",
        "LITELLM_PARTICIPANT_MODEL",
    ):
        assert name in str(caught.value)


def test_litellm_provider_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "litellm")
    monkeypatch.setenv("LITELLM_BASE_URL", "https://gateway.example/v1")
    monkeypatch.setenv("LITELLM_API_KEY", SECRET_KEY)
    monkeypatch.setenv("LITELLM_ORCHESTRATOR_MODEL", "aira-gpt-5.4")
    monkeypatch.setenv("LITELLM_PARTICIPANT_MODEL", "aira-gpt-5.4")
    monkeypatch.setenv("API_APP_URL", "http://api-app:3001")

    settings = Settings()

    assert settings.llm_provider is LlmProvider.LITELLM
    assert settings.litellm_use_responses is False
    assert SECRET_KEY not in repr(settings)


def test_shared_secret_stands_in_for_the_litellm_configuration(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "litellm")
    monkeypatch.setenv(
        "AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:000000000000:secret:local/aira/app"
    )
    # ``load_shared_secret_into_env`` copies the shared secret (with ``API_APP_URL``) first.
    monkeypatch.setenv("API_APP_URL", "http://api-app:3001")

    assert Settings().litellm_base_url is None


def test_litellm_refuses_the_langchain_client(monkeypatch: pytest.MonkeyPatch) -> None:
    _minimal_local(monkeypatch)
    monkeypatch.setenv("LLM_PROVIDER", "litellm")
    monkeypatch.setenv("LLM_CLIENT", "langchain")
    monkeypatch.setenv(
        "AWS_SECRET_ARN", "arn:aws:secretsmanager:us-east-1:000000000000:secret:local/aira/app"
    )

    with pytest.raises(InvalidSettingsError, match="LLM_CLIENT=langchain"):
        Settings()


def test_run_engine_default_is_graph_and_accepts_loop(monkeypatch: pytest.MonkeyPatch) -> None:
    """D-7/LG-01: ``RUN_ENGINE_DEFAULT`` picks the engine recorded on new runs."""
    _minimal_local(monkeypatch)
    assert Settings().run_engine_default.value == "graph"

    monkeypatch.setenv("RUN_ENGINE_DEFAULT", "loop")
    assert Settings().run_engine_default.value == "loop"

    monkeypatch.setenv("RUN_ENGINE_DEFAULT", "dag")
    with pytest.raises(InvalidSettingsError, match="run_engine_default"):
        Settings()


def test_phase_convocation_is_on_by_default_and_can_be_turned_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Decision Q3: ``SESSION_CONVENE`` defaults to on; off keeps the legacy phase flow."""
    _minimal_local(monkeypatch)
    settings = Settings()
    assert settings.session_convene is True
    assert settings.session_convene_max_attempts == 3

    monkeypatch.setenv("SESSION_CONVENE", "false")
    monkeypatch.setenv("SESSION_CONVENE_MAX_ATTEMPTS", "1")
    settings = Settings()
    assert settings.session_convene is False
    assert settings.session_convene_max_attempts == 1

    monkeypatch.setenv("SESSION_CONVENE_MAX_ATTEMPTS", "0")
    with pytest.raises(InvalidSettingsError, match="session_convene_max_attempts"):
        Settings()


def test_session_engine_settings_default_to_the_legacy_values(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Design §8: the ``graph`` engine tunables, with the legacy ``v2/config.py`` defaults."""
    _minimal_local(monkeypatch)
    settings = Settings()
    assert settings.session_lens_concurrency == 4
    assert settings.session_spawn_tools is True
    assert settings.session_tool_rounds == 4
    assert settings.spawn_word_cap == 0
    assert settings.session_llm_max_tokens == 3500
    assert (settings.prior_direct_max_chars, settings.prior_summary_max_chars) == (8000, 3500)
    assert (settings.orch_context_max_chars, settings.orch_section_max_chars) == (12_000, 2800)
    assert (settings.dossier_agent_max_chars, settings.method_agent_max_chars) == (100_000, 9000)

    monkeypatch.setenv("SESSION_SPAWN_TOOLS", "off")
    monkeypatch.setenv("SPAWN_WORD_CAP", "250")
    settings = Settings()
    assert settings.session_spawn_tools is False
    assert settings.spawn_word_cap == 250

    monkeypatch.setenv("SESSION_LENS_CONCURRENCY", "0")
    with pytest.raises(InvalidSettingsError, match="session_lens_concurrency"):
        Settings()


def test_gate_question_is_on_by_default_and_can_be_turned_off(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """``SESSION_GATE_QUESTION`` defaults to on; off, a gate pauses without a question."""
    _minimal_local(monkeypatch)
    assert Settings().session_gate_question is True

    monkeypatch.setenv("SESSION_GATE_QUESTION", "false")
    assert Settings().session_gate_question is False


def test_attachment_limits_default_to_50_mib_and_parts_of_8_mib(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Design §3.1: the upload streams, so its limit no longer has to fit the request body."""
    _minimal_local(monkeypatch)
    settings = Settings()
    assert settings.attachment_max_bytes == 50 * 1024 * 1024
    assert settings.attachment_part_bytes == 8 * 1024 * 1024
    assert settings.attachment_max_bytes > settings.max_request_body_bytes

    monkeypatch.setenv("ATTACHMENT_PART_BYTES", str(5 * 1024 * 1024))
    assert Settings().attachment_part_bytes == 5 * 1024 * 1024
    monkeypatch.setenv("ATTACHMENT_PART_BYTES", str(5 * 1024 * 1024 - 1))  # S3 minimum part
    with pytest.raises(InvalidSettingsError, match="attachment_part_bytes"):
        Settings()
