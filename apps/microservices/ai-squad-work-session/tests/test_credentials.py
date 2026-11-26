"""Tests for strict encrypted-vault Azure model configuration."""

from pathlib import Path

import pytest
from cryptography.fernet import Fernet, InvalidToken
from langchain_openai import AzureChatOpenAI

from infrastructure.azure_openai import (
    ConfigurationError,
    get_azure_chat_model,
    load_azure_credentials,
)
from utils.dotenv_vault import DotenvVault

COMPLETE_DOTENV = (
    "AZURE_OPENAI_API_KEY=secret\n"
    "AZURE_OPENAI_ENDPOINT=https://example.openai.azure.com\n"
    "AZURE_OPENAI_API_VERSION=2025-01-01-preview\n"
)


def _vault(tmp_path: Path, content: str = COMPLETE_DOTENV) -> dict[str, str]:
    """Create an encrypted test vault and return its explicit path settings."""
    key = tmp_path / "openai.key"
    source = tmp_path / ".env.azure"
    encrypted = tmp_path / ".env.enc.azure"
    key.write_bytes(Fernet.generate_key())
    source.write_text(content, encoding="utf-8")
    DotenvVault(key).encrypt_dotenv(source, encrypted)
    return {
        "CREW_AZURE_ENV_PATH": str(encrypted),
        "CREW_AI_KEY_PATH": str(key),
    }


def test_complete_vault_loads_credentials(tmp_path: Path) -> None:
    """Resolve every required Azure value from the configured vault."""
    credentials = load_azure_credentials(environ=_vault(tmp_path))
    assert credentials.api_key.get_secret_value() == "secret"
    assert credentials.endpoint == "https://example.openai.azure.com"
    assert credentials.api_version == "2025-01-01-preview"


@pytest.mark.parametrize(
    "missing",
    (
        "AZURE_OPENAI_API_KEY",
        "AZURE_OPENAI_ENDPOINT",
        "AZURE_OPENAI_API_VERSION",
    ),
)
def test_missing_or_blank_required_azure_value_fails(
    missing: str, tmp_path: Path
) -> None:
    """Reject each absent required Azure value in the decrypted vault."""
    lines = [
        line for line in COMPLETE_DOTENV.splitlines() if not line.startswith(missing)
    ]
    with pytest.raises(ConfigurationError, match=missing):
        load_azure_credentials(environ=_vault(tmp_path, "\n".join(lines)))


@pytest.mark.parametrize("missing", ("CREW_AZURE_ENV_PATH", "CREW_AI_KEY_PATH"))
def test_missing_vault_path_fails(missing: str, tmp_path: Path) -> None:
    """Reject an absent explicit vault path without searching other locations."""
    environment = _vault(tmp_path)
    del environment[missing]
    with pytest.raises(ConfigurationError, match=missing):
        load_azure_credentials(environ=environment)


def test_invalid_key_fails_decryption(tmp_path: Path) -> None:
    """Reject a vault encrypted with a different Fernet key."""
    environment = _vault(tmp_path)
    Path(environment["CREW_AI_KEY_PATH"]).write_bytes(Fernet.generate_key())
    with pytest.raises(InvalidToken):
        load_azure_credentials(environ=environment)


def test_blank_deployment_fails_before_client_construction(tmp_path: Path) -> None:
    """Reject an empty deployment independently of network access."""
    with pytest.raises(ConfigurationError, match="deployment"):
        get_azure_chat_model(
            azure_deployment=" ",
            environ=_vault(tmp_path),
        )


def test_build_azure_chat_model_without_network_call(tmp_path: Path) -> None:
    """Construct the client without sending any Azure request."""
    model = get_azure_chat_model(
        azure_deployment="crew-deployment",
        environ=_vault(tmp_path),
    )
    assert isinstance(model, AzureChatOpenAI)
    assert model.max_retries == 0
