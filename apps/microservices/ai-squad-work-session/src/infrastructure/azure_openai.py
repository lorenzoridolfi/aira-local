"""Load encrypted Azure credentials and construct chat models."""

import os
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path

from langchain_core.callbacks import BaseCallbackHandler
from langchain_openai import AzureChatOpenAI
from pydantic import SecretStr

from utils.dotenv_vault import DotenvVault

AZURE_ENV_PATH_VARIABLE = "CREW_AZURE_ENV_PATH"
AZURE_KEY_PATH_VARIABLE = "CREW_AI_KEY_PATH"

REQUIRED_AZURE_VARIABLES = (
    "AZURE_OPENAI_API_KEY",
    "AZURE_OPENAI_ENDPOINT",
    "AZURE_OPENAI_API_VERSION",
)


class ConfigurationError(RuntimeError):
    """Indicate invalid or missing AI provider configuration."""


@dataclass(frozen=True)
class AzureCredentials:
    """Validated Azure OpenAI credentials and endpoint configuration.

    Attributes:
        api_key: Secret Azure OpenAI API key.
        endpoint: Azure OpenAI endpoint URL.
        api_version: Azure OpenAI API version.
    """

    api_key: SecretStr
    endpoint: str
    api_version: str


def load_azure_credentials(
    *,
    enc_env_path: str | Path | None = None,
    key_path: str | Path | None = None,
    environ: Mapping[str, str] | None = None,
) -> AzureCredentials:
    """Decrypt Azure credentials from explicitly configured vault paths.

    Args:
        enc_env_path: Encrypted dotenv path. Defaults to ``CREW_AZURE_ENV_PATH``.
        key_path: Fernet key path. Defaults to ``CREW_AI_KEY_PATH``.
        environ: Mapping containing explicit vault paths. Defaults to ``os.environ``.

    Returns:
        Validated Azure credentials.

    Raises:
        ConfigurationError: If a vault path or required Azure value is absent.
        FileNotFoundError: If the configured vault or key does not exist.
        cryptography.fernet.InvalidToken: If the vault cannot be decrypted.
    """
    environment = os.environ if environ is None else environ
    configured_env_path = _configured_path(
        enc_env_path, environment, AZURE_ENV_PATH_VARIABLE
    )
    configured_key_path = _configured_path(
        key_path, environment, AZURE_KEY_PATH_VARIABLE
    )
    values = DotenvVault(configured_key_path).decrypt_dotenv(configured_env_path)
    resolved = {name: values.get(name, "").strip() for name in REQUIRED_AZURE_VARIABLES}

    missing = [name for name, value in resolved.items() if not value]
    if missing:
        names = ", ".join(missing)
        raise ConfigurationError(f"Missing required Azure configuration: {names}")

    return AzureCredentials(
        api_key=SecretStr(resolved["AZURE_OPENAI_API_KEY"]),
        endpoint=resolved["AZURE_OPENAI_ENDPOINT"],
        api_version=resolved["AZURE_OPENAI_API_VERSION"],
    )


def get_azure_chat_model(
    *,
    azure_deployment: str,
    enc_env_path: str | Path | None = None,
    key_path: str | Path | None = None,
    environ: Mapping[str, str] | None = None,
    temperature: float = 0,
    callbacks: Sequence[BaseCallbackHandler] | None = None,
) -> AzureChatOpenAI:
    """Create the Azure chat model consumed by Deep Agents.

    Args:
        azure_deployment: Versioned deployment selected for the participant.
        enc_env_path: Encrypted dotenv path.
        key_path: External Fernet key path.
        environ: Environment mapping used to resolve vault paths.
        temperature: Model sampling temperature.
        callbacks: Optional telemetry callbacks invoked by LangChain.

    Returns:
        Configured LangChain Azure chat model.

    Raises:
        ConfigurationError: If the deployment or credentials are invalid.
    """
    deployment = azure_deployment.strip()
    if not deployment:
        raise ConfigurationError("Azure deployment must not be empty")

    credentials = load_azure_credentials(
        enc_env_path=enc_env_path,
        key_path=key_path,
        environ=environ,
    )
    return AzureChatOpenAI(
        api_key=credentials.api_key,
        azure_endpoint=credentials.endpoint,
        api_version=credentials.api_version,
        azure_deployment=deployment,
        temperature=temperature,
        max_retries=0,
        callbacks=list(callbacks) if callbacks is not None else None,
    )


def _configured_path(
    explicit: str | Path | None,
    environment: Mapping[str, str],
    variable: str,
) -> Path:
    """Return one explicit vault path without searching alternate locations.

    Args:
        explicit: Path supplied directly by the caller.
        environment: Mapping containing the configured path.
        variable: Required environment variable name.

    Returns:
        Configured filesystem path.

    Raises:
        ConfigurationError: If neither source contains a non-empty path.
    """
    value = str(explicit).strip() if explicit is not None else ""
    if not value:
        value = environment.get(variable, "").strip()
    if not value:
        raise ConfigurationError(f"Missing required Azure vault path: {variable}")
    return Path(value)
