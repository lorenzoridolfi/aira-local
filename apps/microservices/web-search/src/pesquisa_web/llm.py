"""Conversão das configurações dos programas para os contratos do Crew."""

from collections.abc import Awaitable, Callable, Mapping
from contextlib import AbstractContextManager
from contextvars import ContextVar
from functools import partial

from httpx import AsyncBaseTransport, Response
from langchain_core.language_models import BaseChatModel
from omegaconf import DictConfig

from infrastructure.model_provider import create_chat_model
from utils.dotenv_vault import read_vault_fields

from .cli import project_path

ResponseObserver = Callable[[Response], Awaitable[None]]

_stage4_response_sink: ContextVar[Callable[[bytes], None] | None] = ContextVar(
    "stage4_response_sink", default=None,
)


async def _capture_stage4_response(response: Response) -> None:
    """Entrega o corpo HTTP da chamada em observação antes do parser da SDK.

    Args:
        response: Resposta do transporte do modelo, ainda não convertida.
    """
    sink = _stage4_response_sink.get()
    if sink is None:
        return
    media_type = response.headers.get("content-type", "").partition(";")[0].strip()
    if media_type == "application/json" or media_type.endswith("+json"):
        sink(await response.aread())


def create_research_model(
    config: DictConfig,
    *,
    credentials: Mapping[str, str] | None = None,
    organization: str | None = None,
    async_transport: AsyncBaseTransport | None = None,
    request_context: Callable[[], AbstractContextManager[None]] | None = None,
    response_observer: ResponseObserver | None = None,
) -> BaseChatModel:
    """Constrói a LLM pela fábrica copiada do Crew.

    Args:
        config: Configuração de um dos programas executáveis.
        credentials: Credenciais explícitas para dispensar a leitura do cofre.
        organization: Organização para reconstrução do cliente nativo.
        async_transport: Transporte opcional para o cliente nativo.
        request_context: Contexto opcional para cada envio HTTP nativo.
        response_observer: Observador HTTP opcional, antes do parser da SDK.

    Returns:
        Modelo de chat configurado com credenciais em memória.

    Raises:
        ValueError: Se configuração ou credenciais forem inválidas.
    """
    capture_stage4 = "gpt_researcher" in config

    async def observe(response: Response) -> None:
        """Entrega a resposta HTTP aos coletores configurados.

        Args:
            response: Resposta original do transporte.
        """
        if capture_stage4:
            await _capture_stage4_response(response)
        if response_observer is not None and response.is_success:
            await response_observer(response)

    llm = config.credentials.llm
    return create_chat_model(
        config.model,
        partial(
            read_vault_fields,
            project_path(llm.vault_path),
            project_path(llm.key_path),
            llm.fields,
        ),
        credentials=credentials,
        organization=organization,
        async_transport=async_transport,
        request_context=request_context,
        async_response_hook=observe if capture_stage4 or response_observer else None,
    )
