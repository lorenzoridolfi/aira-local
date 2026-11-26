"""Retriever Serper para GPT Researcher com provedor injetado."""

from __future__ import annotations

from threading import RLock

from .search_provider import (
    ProviderHTTPError,
    ProviderTransportError,
    SearchProvider,
    SearchRequest,
    TraceSink,
)


class VaultSerperSearch:
    """Plugin GPT Researcher que nunca consulta variáveis de ambiente."""

    requires_scraping = True
    _provider: SearchProvider | None = None
    _trace: TraceSink | None = None
    _call_count = 0
    _max_calls: int | None = None
    _lock = RLock()

    def __init__(self, query: str, query_domains: list[str] | None = None) -> None:
        """Inicializa uma busca solicitada pelo GPT Researcher.

        Args:
            query: Consulta textual.
            query_domains: Domínios opcionais a restringir.
        """
        self.query = query
        self.query_domains = [] if query_domains is None else list(query_domains)

    @classmethod
    def configure(
        cls,
        *,
        provider: SearchProvider,
        trace: TraceSink | None = None,
        max_calls: int | None = None,
    ) -> None:
        """Configura o provedor somente em memória.

        Args:
            provider: Provedor Serper da execução atual.
            trace: Destino opcional dos eventos estruturados.
            max_calls: Máximo de chamadas reais permitido na execução.

        Raises:
            ValueError: Se max_calls não for positivo.
        """
        if max_calls is not None and max_calls <= 0:
            raise ValueError("max_calls deve ser positivo.")
        with cls._lock:
            cls._provider = provider
            cls._trace = trace
            cls._call_count = 0
            cls._max_calls = max_calls

    @classmethod
    def usage(cls) -> int:
        """Retorna a quantidade de chamadas tentadas na execução atual.

        Returns:
            Quantidade de chamadas tentadas.
        """
        with cls._lock:
            return cls._call_count

    @classmethod
    def clear(cls) -> None:
        """Remove a referência à chave ao terminar a execução."""
        with cls._lock:
            cls._provider = None
            cls._trace = None
            cls._call_count = 0
            cls._max_calls = None

    def search(self, max_results: int = 7) -> list[dict[str, str]]:
        """Executa Serper Search no formato esperado pelo GPT Researcher.

        Args:
            max_results: Quantidade máxima; zero preserva todos os retornados.

        Returns:
            Resultados orgânicos normalizados.

        Raises:
            RuntimeError: Se não configurado ou houver falha remota.
            ValueError: Se a consulta ou a resposta forem inválidas.
        """
        with self._lock:
            provider = self._provider
            trace = self._trace
            max_calls = self._max_calls
            if provider is None:
                raise RuntimeError(
                    "VaultSerperSearch não foi configurado para esta execução."
                )
            if max_calls is not None and type(self)._call_count >= max_calls:
                raise RuntimeError(
                    f"GPT Researcher atingiu o limite de {max_calls} buscas."
                )
            type(self)._call_count += 1
            search_calls = type(self)._call_count
        try:
            response = provider.search(
                SearchRequest(
                    query=self.query,
                    max_results=max_results,
                    include_domains=tuple(self.query_domains),
                    group_include_domains=False,
                    skip_invalid_results=True,
                    prefer_description=False,
                )
            )
        except ProviderTransportError as error:
            raise RuntimeError("Falha de transporte ao consultar o Serper.") from error
        except ProviderHTTPError as error:
            raise RuntimeError(f"Serper respondeu com HTTP {error.status}.") from error
        results = [
            {
                "title": hit.title,
                "href": hit.url,
                "body": hit.content,
            }
            for hit in response.hits
        ]
        if trace is not None:
            trace.emit(
                "serper_retriever_results",
                query=self.query,
                returned_count=len(results),
                results=results,
                search_calls=search_calls,
            )
        return results
