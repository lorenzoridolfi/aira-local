"""Resolution of ``*_SECRET_ARN`` pointers into concrete settings values.

Accepted secret payloads:

* a plain string: used as-is (the URL or the API key);
* a JSON object: the value is taken from the first known key (``DATABASE_URL``/``url``,
  ``REDIS_URL``/``url``, ``AZURE_OPENAI_API_KEY``/``api_key``, ``COHERE_API_KEY``/``api_key``);
  for the database, an RDS-managed secret (``username``, ``password``, ``host``, ``port``,
  ``dbname``) is also understood.

The platform's shared JSON secret (``AWS_SECRET_ARN``) is read the way ``api-ai-squad``
reads it: it fills the Azure OpenAI client configuration (``AZURE_OPENAI_ENDPOINT``,
``AZURE_OPENAI_API_VERSION``, ``AZURE_OPENAI_API_KEY`` and the deployment
``CREW_AZURE_OPENAI_MODEL``) that the environment did not set. With ``LLM_PROVIDER=litellm``
it fills the gateway configuration instead (``LITELLM_BASE_URL``, ``LITELLM_API_KEY`` and the
alias ``LITELLM_CHAT_MODEL``, the same ones api-app and quali read).

The AWS region is taken from the ARN itself (4th field), so no extra variable is needed to
find the secret. ``AWS_ENDPOINT_URL`` points boto3 at LocalStack in local runs.
"""

import asyncio
import json
from collections.abc import Mapping
from typing import TYPE_CHECKING, Any, Protocol
from urllib.parse import quote

from pydantic import SecretStr

from app.bootstrap.settings import LlmProvider, Settings

if TYPE_CHECKING:
    from mypy_boto3_secretsmanager import SecretsManagerClient


class SecretResolutionError(RuntimeError):
    """Raised when a secret pointer cannot be turned into a value. Never carries the value."""


class SecretFetcher(Protocol):
    async def fetch(self, arn: str) -> str: ...


def region_from_arn(arn: str) -> str:
    parts = arn.split(":")
    if len(parts) < 7 or parts[0] != "arn" or parts[2] != "secretsmanager" or not parts[3]:
        raise SecretResolutionError("secret pointer must be a full Secrets Manager ARN")
    return parts[3]


class Boto3SecretFetcher:
    """Reads secrets with boto3, off the event loop."""

    def __init__(self, endpoint_url: str | None = None) -> None:
        self._endpoint_url = endpoint_url
        self._clients: dict[str, SecretsManagerClient] = {}

    def _client(self, region: str) -> "SecretsManagerClient":
        client = self._clients.get(region)
        if client is None:
            import boto3  # noqa: PLC0415 - only needed when a pointer is configured

            client = boto3.client(
                "secretsmanager", region_name=region, endpoint_url=self._endpoint_url
            )
            self._clients[region] = client
        return client

    async def fetch(self, arn: str) -> str:
        client = self._client(region_from_arn(arn))
        response = await asyncio.to_thread(client.get_secret_value, SecretId=arn)
        value = response.get("SecretString")
        if value is None:
            raise SecretResolutionError("secret has no SecretString")
        return value


def _json_object(raw: str) -> Mapping[str, Any]:
    try:
        data: Any = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise SecretResolutionError("secret payload is not valid JSON") from exc
    if not isinstance(data, Mapping):
        raise SecretResolutionError("secret payload must be a JSON object")
    return data


def _from_payload(raw: str, keys: tuple[str, ...]) -> str:
    stripped = raw.strip()
    if not stripped.startswith("{"):
        return stripped
    data = _json_object(stripped)
    for key in keys:
        value = data.get(key)
        if isinstance(value, str) and value:
            return value
    raise SecretResolutionError(f"secret payload has none of the keys {list(keys)}")


#: Shared-secret key → settings field, as ``api-ai-squad`` builds its ``AzureOpenAI`` client.
#: The single deployment (``CREW_AZURE_OPENAI_MODEL``) serves the orchestrator and participants.
_SHARED_AZURE_KEYS: tuple[tuple[str, str], ...] = (
    ("azure_openai_endpoint", "AZURE_OPENAI_ENDPOINT"),
    ("azure_openai_api_version", "AZURE_OPENAI_API_VERSION"),
    ("azure_openai_orchestrator_deployment", "CREW_AZURE_OPENAI_MODEL"),
    ("azure_openai_participant_deployment", "CREW_AZURE_OPENAI_MODEL"),
)
_SHARED_AZURE_API_KEY = "AZURE_OPENAI_API_KEY"

#: Shared-secret key → settings field for the LiteLLM gateway. The single alias
#: (``LITELLM_CHAT_MODEL``, api-app's chat model) serves the orchestrator and participants.
_SHARED_LITELLM_KEYS: tuple[tuple[str, str], ...] = (
    ("litellm_base_url", "LITELLM_BASE_URL"),
    ("litellm_orchestrator_model", "LITELLM_CHAT_MODEL"),
    ("litellm_participant_model", "LITELLM_CHAT_MODEL"),
)
_SHARED_LITELLM_API_KEY = "LITELLM_API_KEY"
#: Optional: the Azure api-version the gateway forwards (its own, older one makes Azure reject
#: a call with tools — the proxy turns it into a Responses call). First key present wins.
_SHARED_LITELLM_API_VERSION_KEYS = ("LITELLM_API_VERSION", "AZURE_OPENAI_API_VERSION")


def _shared_value(data: Mapping[str, Any], key: str) -> str:
    value = data.get(key)
    if not isinstance(value, str) or not value.strip():
        raise SecretResolutionError(f"shared secret (AWS_SECRET_ARN) has no {key}")
    return value.strip()


def _azure_from_shared_secret(settings: Settings, raw: str) -> dict[str, str]:
    """The Azure OpenAI fields the environment left unset, taken from the shared secret.

    The key is not copied here: ``fetch_llm_api_key`` reads it (and re-reads it on rotation).
    """
    data = _json_object(raw)
    return {
        field: _shared_value(data, key)
        for field, key in _SHARED_AZURE_KEYS
        if not getattr(settings, field)
    }


def _litellm_from_shared_secret(settings: Settings, raw: str) -> dict[str, str]:
    """The LiteLLM fields the environment left unset, taken from the shared secret.

    The key is not copied here: ``fetch_litellm_api_key`` reads it (and re-reads it on rotation).
    """
    data = _json_object(raw)
    values = {
        field: _shared_value(data, key)
        for field, key in _SHARED_LITELLM_KEYS
        if not getattr(settings, field)
    }
    if not settings.litellm_api_version:
        version = next(
            (
                value.strip()
                for key in _SHARED_LITELLM_API_VERSION_KEYS
                if isinstance(value := data.get(key), str) and value.strip()
            ),
            None,
        )
        if version:
            values["litellm_api_version"] = version
    return values


def _database_url_from_payload(raw: str) -> str:
    stripped = raw.strip()
    if stripped.startswith("{"):
        try:
            data: Any = json.loads(stripped)
        except json.JSONDecodeError as exc:
            raise SecretResolutionError("secret payload is not valid JSON") from exc
        if isinstance(data, Mapping) and {"username", "password", "host"} <= data.keys():
            user = quote(str(data["username"]), safe="")
            password = quote(str(data["password"]), safe="")
            port = data.get("port", 5432)
            dbname = data.get("dbname", "postgres")
            return f"postgresql+asyncpg://{user}:{password}@{data['host']}:{port}/{dbname}"
    return _from_payload(raw, ("DATABASE_URL", "url"))


def llm_key_secret_arn(settings: Settings) -> str | None:
    """Where the Azure OpenAI key is (re-)read from: its own secret, else the shared one.

    ``None`` when the key is set directly (``AZURE_OPENAI_API_KEY`` wins over the shared secret).
    """
    if settings.azure_openai_secret_arn:
        return settings.azure_openai_secret_arn
    if settings.azure_openai_api_key is None and settings.aws_secret_arn:
        return settings.aws_secret_arn
    return None


async def fetch_llm_api_key(settings: Settings, fetcher: SecretFetcher) -> SecretStr | None:
    """Current Azure OpenAI key; re-read periodically to allow rotation without redeploy."""
    if settings.azure_openai_secret_arn:
        raw = await fetcher.fetch(settings.azure_openai_secret_arn)
        return SecretStr(_from_payload(raw, ("AZURE_OPENAI_API_KEY", "api_key")))
    if settings.azure_openai_api_key is None and settings.aws_secret_arn:
        raw = await fetcher.fetch(settings.aws_secret_arn)
        return SecretStr(_shared_value(_json_object(raw), _SHARED_AZURE_API_KEY))
    return settings.azure_openai_api_key


def litellm_key_secret_arn(settings: Settings) -> str | None:
    """Where the LiteLLM key is (re-)read from: the shared secret, unless set directly."""
    if settings.litellm_api_key is None and settings.aws_secret_arn:
        return settings.aws_secret_arn
    return None


async def fetch_litellm_api_key(settings: Settings, fetcher: SecretFetcher) -> SecretStr | None:
    """Current LiteLLM key; re-read periodically to allow rotation without redeploy."""
    if settings.litellm_api_key is None and settings.aws_secret_arn:
        raw = await fetcher.fetch(settings.aws_secret_arn)
        return SecretStr(_shared_value(_json_object(raw), _SHARED_LITELLM_API_KEY))
    return settings.litellm_api_key


async def fetch_cohere_api_key(settings: Settings, fetcher: SecretFetcher) -> SecretStr | None:
    """Current Cohere key; re-read periodically to allow rotation without redeploy."""
    if settings.cohere_secret_arn:
        raw = await fetcher.fetch(settings.cohere_secret_arn)
        return SecretStr(_from_payload(raw, ("COHERE_API_KEY", "api_key")))
    return settings.cohere_api_key


async def resolve_secrets(settings: Settings, fetcher: SecretFetcher) -> Settings:
    """Return a copy of ``settings`` with every ``*_SECRET_ARN`` pointer resolved.

    A direct value always wins over its pointer: it is what the operator set explicitly.
    """
    update: dict[str, SecretStr | str] = {}
    if settings.database_url is None and settings.db_secret_arn:
        raw = await fetcher.fetch(settings.db_secret_arn)
        update["database_url"] = SecretStr(_database_url_from_payload(raw))
    if settings.redis_url is None and settings.redis_secret_arn:
        raw = await fetcher.fetch(settings.redis_secret_arn)
        update["redis_url"] = SecretStr(_from_payload(raw, ("REDIS_URL", "url")))
    if settings.azure_openai_api_key is None and settings.azure_openai_secret_arn:
        key = await fetch_llm_api_key(settings, fetcher)
        if key is not None:
            update["azure_openai_api_key"] = key
    if settings.cohere_api_key is None and settings.cohere_secret_arn:
        key = await fetch_cohere_api_key(settings, fetcher)
        if key is not None:
            update["cohere_api_key"] = key
    if settings.llm_provider is LlmProvider.AZURE_OPENAI and settings.aws_secret_arn:
        raw = await fetcher.fetch(settings.aws_secret_arn)
        update.update(_azure_from_shared_secret(settings, raw))
    if settings.llm_provider is LlmProvider.LITELLM and settings.aws_secret_arn:
        raw = await fetcher.fetch(settings.aws_secret_arn)
        update.update(_litellm_from_shared_secret(settings, raw))
    return settings.model_copy(update=update) if update else settings
