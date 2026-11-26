"""Clientes de busca dos agentes customizados com estado por execução."""

from __future__ import annotations

import asyncio
import random
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass
from time import monotonic

from omegaconf import DictConfig

from utils.dotenv_vault import DotenvVault

from .cli import project_path
from .contracts import PlannedQuery
from .search_provider import (
    ProviderHTTPError,
    ProviderTransportError,
    SearchProvider,
    SearchProviderFactory,
    SearchProviderSettings,
    SearchRequest,
    SearchResponse,
    TraceSink,
    create_search_provider,
)


@dataclass(frozen=True)
class SearchUsage:
    """Contadores observáveis de um cliente de busca."""

    logical_searches: int
    transport_attempts: int
    retries: int


def _search_request(
    planned_query: PlannedQuery, *, max_results: int
) -> SearchRequest:
    """Converte a consulta do grafo para o contrato neutro."""
    return SearchRequest(
        query=planned_query.query,
        max_results=max_results,
        include_domains=tuple(planned_query.include_domains),
        exclude_domains=tuple(planned_query.exclude_domains),
        start_date=planned_query.start_date,
        end_date=planned_query.end_date,
        group_include_domains=True,
        skip_invalid_results=False,
        prefer_description=True,
        http_error_as_transport=False,
    )


def _graph_response(response: SearchResponse) -> Mapping[str, object]:
    """Converte resultados neutros para o schema consumido pelo grafo."""
    return {
        "results": [
            {
                "url": hit.url,
                "title": hit.title,
                "content": hit.content,
                "raw_content": hit.raw_content,
                "published_date": hit.published_date,
            }
            for hit in response.hits
        ]
    }


class GraphSearchClient:
    """Executa um provedor síncrono fora do event loop com retries limitados."""

    def __init__(
        self,
        provider: SearchProvider,
        configuration: DictConfig,
        *,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        jitter: Callable[[float, float], float] = random.uniform,
        clock: Callable[[], float] = monotonic,
    ) -> None:
        """Inicializa provedor, configuração e dependências da execução."""
        self._provider = provider
        self._configuration = configuration
        self._sleep = sleep
        self._jitter = jitter
        self._clock = clock
        self._started_at = clock()
        self._logical_searches = 0
        self._transport_attempts = 0
        self._retries = 0

    def usage(self) -> SearchUsage:
        """Retorna os contadores acumulados desta instância."""
        return SearchUsage(
            logical_searches=self._logical_searches,
            transport_attempts=self._transport_attempts,
            retries=self._retries,
        )

    @staticmethod
    def _is_transient(error: BaseException) -> bool:
        """Limita retries a transporte, timeout, 429 e 5xx."""
        if isinstance(
            error,
            (OSError, ProviderTransportError),
        ):
            return True
        return isinstance(error, ProviderHTTPError) and (
            error.status == 429 or 500 <= error.status < 600
        )

    async def search(self, planned_query: PlannedQuery) -> Mapping[str, object]:
        """Executa busca geral sem trocar o provedor configurado.

        Args:
            planned_query: Consulta produzida pelo grafo.

        Returns:
            Resultados no formato consumido pelo grafo.

        Raises:
            TimeoutError: O prazo foi excedido ou não há reserva para retry.
            OSError: A última tentativa terminou com falha de transporte.
            ProviderTransportError: A tentativa terminou com falha do provedor.
            ProviderHTTPError: A tentativa terminou com status HTTP rejeitado.
        """
        operations = self._configuration.operations
        request = _search_request(
            planned_query,
            max_results=self._configuration.search.max_results,
        )
        self._logical_searches += 1
        for attempt in range(1, operations.max_transport_attempts + 1):
            self._transport_attempts += 1
            worker = asyncio.create_task(
                asyncio.to_thread(self._provider.search, request)
            )
            try:
                done, _ = await asyncio.wait(
                    (worker,),
                    timeout=operations.request_timeout_seconds,
                )
            except asyncio.CancelledError:
                worker.cancel()
                raise
            if worker not in done:
                worker.cancel()
                raise TimeoutError(
                    f"Prazo da tentativa {self._provider.name} excedido."
                )
            try:
                return _graph_response(worker.result())
            except (
                OSError,
                ProviderTransportError,
                ProviderHTTPError,
            ) as error:
                if (
                    attempt == operations.max_transport_attempts
                    or not self._is_transient(error)
                ):
                    raise
                ceiling = min(
                    operations.retry_backoff_max_seconds,
                    operations.retry_backoff_base_seconds * 2 ** (attempt - 1),
                )
                retry_after = getattr(error, "retry_after_seconds", None)
                delay = (
                    float(retry_after)
                    if isinstance(retry_after, (int, float))
                    else self._jitter(0.0, ceiling)
                )
                remaining = operations.max_elapsed_seconds - (
                    self._clock() - self._started_at
                )
                if remaining - delay <= operations.finalization_reserve_seconds:
                    raise TimeoutError(
                        f"Retry {self._provider.name} invadiria a reserva "
                        "de finalização."
                    ) from error
                self._retries += 1
                await self._sleep(delay)
        raise RuntimeError(
            f"Tentativas {self._provider.name} esgotadas sem retorno."
        )


def create_search_client(
    configuration: DictConfig,
    *,
    provider_factory: SearchProviderFactory = create_search_provider,
    trace: TraceSink | None = None,
) -> GraphSearchClient:
    """Cria somente o cliente selecionado e exige apenas sua credencial.

    Args:
        configuration: Configuração exclusiva dos agentes customizados.
        provider_factory: Fábrica do provedor explicitamente selecionado.
        trace: Destino sanitizado dos eventos do provedor.

    Returns:
        Cliente assíncrono isolado para a execução atual.
    """
    provider = configuration.search.provider
    credential_config = configuration.credentials.search
    credential_fields = dict(credential_config.fields)
    try:
        field_name = credential_fields[f"{provider}_api_key"]
    except KeyError as error:
        raise ValueError(f"Provedor de busca não suportado: {provider}") from error
    values = DotenvVault(project_path(credential_config.key_path)).decrypt_dotenv(
        project_path(credential_config.vault_path)
    )
    api_key = values.get(field_name)
    if api_key is None or not api_key.strip():
        raise ValueError(f"Credencial {provider} ausente no vault: {field_name}")
    search = configuration.search
    implementation = provider_factory(
        provider,
        settings=SearchProviderSettings(
            api_key=api_key,
            country=search.country,
            language=search.language,
            timeout_seconds=configuration.operations.request_timeout_seconds,
            error_body_trace_chars=configuration.operations.error_body_trace_chars,
        ),
        provider_options=search,
        trace=trace,
    )
    return GraphSearchClient(implementation, configuration)
