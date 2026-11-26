"""Verify real Hydra composition and strict configuration without providers."""

from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from hydra.core.global_hydra import GlobalHydra
from hydra.errors import ConfigCompositionException
from lightrag.kg.postgres_impl import ClientManager, PostgreSQLDB
from omegaconf import OmegaConf
from omegaconf.errors import MissingMandatoryValue, ValidationError

from domain.rag_and_graph import InvalidArgument
from infrastructure.configuration import (
    CONFIGURATION_BASE,
    DEFAULT_CONFIGURATION_NAME,
    CredentialFields,
    CredentialsConfiguration,
    load_configuration,
)
from infrastructure.lightrag_adapter import configured_postgres

OVERRIDES = (
    "credentials.key_path=keys/test.key",
    "model.name=test",
    "embedding.endpoint=http://localhost:1",
    "storage.workspace=test",
    "postgres.url=postgresql://test:test@localhost:5432/test",
)


def test_real_hydra_composition_resolves_paths_and_overrides() -> None:
    """Compose Python schemas twice without retaining global Hydra state."""
    for _ in range(2):
        configuration = load_configuration(
            DEFAULT_CONFIGURATION_NAME,
            overrides=(*OVERRIDES, "storage.workspace=test_corpus"),
        )
        assert configuration.storage.workspace == "test_corpus"
        assert (
            configuration.credentials.key_path == CONFIGURATION_BASE / "keys/test.key"
        )
        assert configuration.embedding.model == "bge-m3"
        assert configuration.embedding.dimension == 1024
        assert type(configuration).__name__ == "CrewConfiguration"
        postgres = configured_postgres(configuration)
        assert postgres["host"] == "localhost"
        assert postgres["port"] == 5432
        assert postgres["database"] == "test"
        assert "test:test" not in repr(configuration)
        assert not GlobalHydra.instance().is_initialized()


def test_mandatory_configuration_fails_without_provider_calls() -> None:
    """Missing deployment, key and database must not produce defaults."""
    with pytest.raises(MissingMandatoryValue):
        load_configuration(DEFAULT_CONFIGURATION_NAME)


def test_configuration_rejects_invalid_types_and_limits() -> None:
    """Domain limits fail before any provider is constructed."""
    with pytest.raises(ValueError):
        load_configuration(
            DEFAULT_CONFIGURATION_NAME, overrides=(*OVERRIDES, "embedding.dimension=0")
        )


def test_environment_resolver_is_rejected_before_resolution() -> None:
    """Even a standard OmegaConf environment resolver is forbidden."""
    with pytest.raises(ValueError, match="Environment interpolation is forbidden"):
        load_configuration(
            DEFAULT_CONFIGURATION_NAME,
            overrides=(*OVERRIDES, "storage.workspace=${oc.env:HOME}"),
        )


def test_unknown_fields_and_invalid_types_are_rejected() -> None:
    """Keep OmegaConf schema validation active for Hydra overrides."""
    for override in ("model.unknown=value", "embedding.dimension=abc"):
        with pytest.raises(ConfigCompositionException):
            load_configuration(overrides=(*OVERRIDES, override))


def test_nodes_compose_without_global_hydra_state() -> None:
    """Runtime configuration composes independently of experiment inputs."""
    configuration = load_configuration(
        overrides=(
            *OVERRIDES,
            "+runtime=default",
            "runtime.output_queue_url=https://queue.test",
            "runtime.aws_region=us-east-1",
        )
    )
    assert configuration.experiment is None
    assert configuration.runtime.maximum_step_limit == 25
    assert not GlobalHydra.instance().is_initialized()


def test_configuration_uses_no_pydantic_or_default_factory() -> None:
    """Configuration remains Python dataclasses and real OmegaConf validation."""
    from infrastructure.configuration import ModelConfiguration

    with pytest.raises(ValidationError):
        OmegaConf.merge(
            OmegaConf.structured(ModelConfiguration), {"timeout_seconds": []}
        )


@pytest.mark.parametrize("storage", ["PGVectorStorage", "NanoVectorDBStorage"])
def test_postgres_configuration_satisfies_native_constructor(storage: str) -> None:
    """Build the real native signature and DB without opening a connection."""
    configuration = load_configuration(
        overrides=(
            *OVERRIDES,
            f"rag.options.vector_storage={storage}",
            "postgres.native.ivfflat_lists=123",
        )
    )
    parameters = configured_postgres(configuration)
    signature = ClientManager._build_vector_signature(parameters, storage)
    database = PostgreSQLDB(parameters)
    assert signature["enable_vector"] is (storage == "PGVectorStorage")
    assert database.enable_vector is signature["enable_vector"]
    assert database.ivfflat_lists == 123
    assert database.pool is None


def test_rag_profiles_and_options_accept_explicit_hydra_overrides() -> None:
    """Keep the default retrieval policy and forward configured native options."""
    configuration = load_configuration(overrides=OVERRIDES)
    assert configuration.rag.profiles["padrao"] == {
        "mode": "hybrid",
        "top_k": 10,
        "enable_rerank": False,
    }
    changed = load_configuration(
        overrides=(
            *OVERRIDES,
            "rag.profiles.padrao.top_k=7",
            "+rag.options.chunk_token_size=256",
        )
    )
    assert changed.rag.profiles["padrao"]["top_k"] == 7
    assert changed.rag.options["chunk_token_size"] == 256


@pytest.mark.parametrize(
    "url",
    [
        "https://user:password@localhost:5432/database",
        "postgresql://localhost:5432/database",
        "postgresql://user@localhost:5432/database",
        "postgresql://user:password@localhost/database",
        "postgresql://user:password@localhost:5432/",
        "postgresql://user:password@localhost:5432/database?unknown=value",
        "postgresql://user:password@localhost:5432/database?sslmode=require&sslmode=disable",
        "postgresql://user:password@localhost:5432/database#fragment",
    ],
)
def test_incomplete_or_ambiguous_postgres_url_fails_before_connection(url: str) -> None:
    """Reject incomplete credentials and ambiguous query options before any I/O."""
    configuration = load_configuration(overrides=OVERRIDES)
    configuration.postgres.url = url
    with pytest.raises(InvalidArgument, match="PostgreSQL URL"):
        configured_postgres(configuration)


def test_postgres_url_decodes_credentials_and_preserves_explicit_ssl() -> None:
    """Encoded delimiters and SSL selection must reach the native pool unchanged."""
    configuration = load_configuration(overrides=OVERRIDES)
    configuration.postgres.url = (
        "postgresql://user%40tenant:p%3Ass@localhost:5432/data%20base?sslmode=require"
    )
    parameters = configured_postgres(configuration)
    assert parameters["user"] == "user@tenant"
    assert parameters["password"] == "p:ss"
    assert parameters["database"] == "data base"
    assert parameters["ssl_mode"] == "require"


@pytest.mark.parametrize("value", [None, "", "   "])
def test_missing_or_blank_encrypted_credentials_fail_explicitly(
    tmp_path: Path,
    value: str | None,
) -> None:
    """Decrypt a real isolated vault and reject absent credentials before use."""
    key = Fernet.generate_key()
    key_path = tmp_path / "test.key"
    key_path.write_bytes(key)
    vault_path = tmp_path / "test.enc"
    plaintext = (
        "AZURE_OPENAI_ENDPOINT=https://example.test\nAZURE_OPENAI_API_VERSION=test\n"
    )
    if value is not None:
        plaintext += f'AZURE_OPENAI_API_KEY="{value}"\n'
    vault_path.write_bytes(Fernet(key).encrypt(plaintext.encode("utf-8")))
    credentials = CredentialsConfiguration(
        key_path=key_path,
        vault_path=vault_path,
        fields=CredentialFields(),
    )
    with pytest.raises(ValueError, match="Missing vault credential: api_key"):
        credentials.read()
