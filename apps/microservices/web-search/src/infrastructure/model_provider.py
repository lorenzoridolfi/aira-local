"""Construct chat models at the provider boundary, copied from Crew."""

from collections.abc import Awaitable, Callable, Mapping
from contextlib import AbstractContextManager
from typing import Any, TypedDict

from httpx import AsyncBaseTransport, Request, Response
from langchain_core.language_models import BaseChatModel
from langchain_openai import AzureChatOpenAI, ChatOpenAI
from openai import DefaultAsyncHttpxClient
from pydantic import SecretStr


class _AzureOptions(TypedDict, total=False):
    """Native options used only with explicit credentials."""

    azure_ad_token: None
    azure_ad_token_provider: None
    azure_ad_async_token_provider: None
    organization: str | None


class _OpenAIOptions(TypedDict, total=False):
    """Native options used only with explicit credentials."""

    organization: str | None
    http_socket_options: tuple[()]


class _ScopedAsyncClient(DefaultAsyncHttpxClient):
    """Scope permission to the SDK's actual HTTPX send, not the model call."""

    def __init__(
        self, request_context: Callable[[], AbstractContextManager[None]],
        **kwargs: Any,
    ) -> None:
        """Retain the SDK HTTPX defaults and associate a send context.

        Args:
            request_context: Context entered separately for each SDK request.
            **kwargs: Native HTTPX client options.
        """
        super().__init__(**kwargs)
        self.request_context = request_context

    async def send(self, request: Request, **kwargs: Any) -> Response:
        """Send the native request inside its boundary context.

        Args:
            request: HTTP request prepared by the SDK.
            **kwargs: Native HTTPX send options.

        Returns:
            The original HTTPX response.
        """
        with self.request_context():
            return await super().send(request, **kwargs)


def create_chat_model(
    model: Any,
    credential_reader: Callable[[], Mapping[str, str]],
    *,
    model_name: str | None = None,
    async_response_hook: Callable[[Response], Awaitable[None]] | None = None,
    credentials: Mapping[str, str] | None = None,
    organization: str | None = None,
    async_transport: AsyncBaseTransport | None = None,
    request_context: Callable[[], AbstractContextManager[None]] | None = None,
) -> BaseChatModel:
    """Build a supported native model using resolved or vault-backed credentials.

    Args:
        model: Provider, name, timeout, retries and temperature from Hydra.
        credential_reader: Reads key, endpoint and API version from the vault.
        model_name: Optional model or deployment override.
        async_response_hook: Optional observer of the HTTP response before parsing.
        credentials: Explicit in-memory key, endpoint and, for Azure, API version.
        organization: Organization of a model reconstructed with explicit credentials.
        async_transport: Optional in-memory transport for the native client.
        request_context: Optional permission scope for the native async send.

    Returns:
        Configured Azure OpenAI or OpenAI chat model.

    Raises:
        ValueError: If the provider or model name is invalid.
    """
    provider = model.provider
    if provider not in {"azure_openai", "openai"}:
        raise ValueError(f"Unsupported model provider: {provider}")
    values = credential_reader() if credentials is None else credentials
    api_key = SecretStr(values["api_key"])
    name = model.name if model_name is None else model_name
    if not name.strip():
        raise ValueError("Model name must not be blank.")
    http_async_client: DefaultAsyncHttpxClient | None = None
    if (
        request_context is not None or async_response_hook is not None
        or async_transport is not None
    ):
        client = (
            DefaultAsyncHttpxClient if request_context is None
            else lambda **kwargs: _ScopedAsyncClient(request_context, **kwargs)
        )
        http_async_client = client(
            timeout=model.timeout_seconds,
            event_hooks=(
                {"response": [async_response_hook]} if async_response_hook else None
            ),
            transport=async_transport,
        )
    if provider == "azure_openai":
        azure_options: _AzureOptions = (
            {
                "azure_ad_token": None,
                "azure_ad_token_provider": None,
                "azure_ad_async_token_provider": None,
                "organization": organization,
            }
            if credentials is not None else {}
        )
        return AzureChatOpenAI(
            api_key=api_key,
            azure_endpoint=values["endpoint"],
            api_version=values["api_version"],
            azure_deployment=name,
            tiktoken_model_name=name,
            timeout=model.timeout_seconds,
            temperature=model.temperature,
            max_retries=model.max_retries,
            http_async_client=http_async_client,
            **azure_options,
        )
    openai_options: _OpenAIOptions = (
        {"organization": organization, "http_socket_options": ()}
        if credentials is not None else {}
    )
    return ChatOpenAI(
        api_key=api_key,
        base_url=values["endpoint"],
        model=name,
        timeout=model.timeout_seconds,
        temperature=model.temperature,
        max_retries=model.max_retries,
        http_async_client=http_async_client,
        **openai_options,
    )
