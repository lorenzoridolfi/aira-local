"""Verify provider switching with real vaults and uninvoked client constructors."""

from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from langchain_openai import AzureChatOpenAI, ChatOpenAI

import infrastructure.lightrag_adapter as adapter_module
from domain.rag_and_graph import UnsupportedCapability
from infrastructure.configuration import (
    DEFAULT_CONFIGURATION_NAME,
    load_configuration,
)
from infrastructure.lightrag_adapter import azure_model, configured_model
from infrastructure.model_provider import create_chat_model


@pytest.mark.parametrize("provider", ["azure_openai", "openai"])
def test_provider_switch_changes_only_configuration(
    tmp_path: Path, provider: str
) -> None:
    """Use the same factory and neutral fields for both supported providers."""
    key = Fernet.generate_key()
    key_path = tmp_path / "credentials.key"
    vault_path = tmp_path / "credentials.enc"
    key_path.write_bytes(key)
    vault_path.write_bytes(
        Fernet(key).encrypt(
            b"TOKEN=test-key\nURL=https://example.openai.azure.com/\nVERSION=2024-02-01\n"
        )
    )
    configuration = load_configuration(
        DEFAULT_CONFIGURATION_NAME,
        overrides=(
            "embedding.endpoint=http://localhost:1",
            "storage.workspace=test",
            f"credentials.key_path={key_path}",
            f"credentials.vault_path={vault_path}",
            "model.name=test-model",
            "postgres.url=postgresql://unused",
            f"model.provider={provider}",
            "credentials.fields.api_key=TOKEN",
            "credentials.fields.endpoint=URL",
            "credentials.fields.api_version=VERSION",
        ),
    )
    model = create_chat_model(configuration)
    assert isinstance(
        model, AzureChatOpenAI if provider == "azure_openai" else ChatOpenAI
    )
    assert model.max_retries == 0
    callback = configured_model(configuration)
    assert callable(callback)
    assert "test-key" not in repr(configuration)


def test_unsupported_provider_fails_before_vault_access() -> None:
    """An unsupported selection never falls back or opens the missing vault."""
    configuration = load_configuration(
        DEFAULT_CONFIGURATION_NAME,
        overrides=(
            "embedding.endpoint=http://localhost:1",
            "storage.workspace=test",
            "credentials.key_path=missing.key",
            "model.name=test",
            "postgres.url=postgresql://unused",
            "model.provider=unimplemented",
        ),
    )
    for factory in (create_chat_model, configured_model):
        with pytest.raises(UnsupportedCapability):
            factory(configuration)


def test_azure_callback_binds_credentials_to_the_real_provider() -> None:
    """Inspect composition of the actual callback without replacing or invoking it."""
    callback = azure_model(
        deployment="deployment",
        endpoint="https://example.test/",
        api_key="test",
        api_version="test-version",
        timeout=12.0,
    )
    assert callback.func is adapter_module.openai_complete_if_cache
    assert callback.args == ("deployment",)
    assert callback.keywords == {
        "base_url": "https://example.test/",
        "api_key": "test",
        "use_azure": True,
        "azure_deployment": "deployment",
        "api_version": "test-version",
        "timeout": 12.0,
    }
