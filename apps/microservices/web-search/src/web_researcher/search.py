"""Busca sequencial com orçamento de tentativas e preenchimento por consulta."""

import asyncio
from dataclasses import dataclass
from uuid import uuid4

from pesquisa_web.search_provider import (
    ProviderHTTPError,
    ProviderTransportError,
    SearchProvider,
    SearchRequest,
    TraceSink,
)

from .sources import Candidate, QueryGroup, URLAdmissionError, admit_url


@dataclass
class SearchBudget:
    """Contador de tentativas reais compartilhado pelos grupos de uma instância."""

    limit: int
    calls: int = 0


@dataclass(frozen=True)
class SearchOutcome:
    """Candidatos do grupo, inclusive os obtidos antes de uma falha posterior."""

    candidates: tuple[Candidate, ...]
    error: Exception | None = None


async def search_group(
    group: QueryGroup,
    *,
    provider: SearchProvider,
    budget: SearchBudget,
    max_results: int,
    query_domains: tuple[str, ...],
    trace: TraceSink | None,
) -> SearchOutcome:
    """Preenche um grupo sem usar a propriedade global para contar resultados.

    Args:
        group: Consulta literal e identidade de seu grupo.
        provider: Provedor síncrono Tavily.
        budget: Orçamento global da instância.
        max_results: Quantidade desejada de URLs distintas neste grupo.
        query_domains: Domínios incluídos no SearchRequest.
        trace: Destino de eventos locais sanitizados.

    Returns:
        Candidatos admitidos e eventual falha; D1 decide se a falha é fatal.
    """
    candidates: dict[str, Candidate] = {}
    while budget.calls < budget.limit:
        remaining = max_results - len(candidates) if max_results else 0
        request = SearchRequest(
            query=group.query,
            max_results=remaining,
            include_domains=query_domains,
            group_include_domains=False,
            skip_invalid_results=True,
            prefer_description=False,
        )
        request_id = uuid4().hex
        budget.calls += 1
        if trace is not None:
            trace.emit(
                "tavily_request",
                request_id=request_id,
                group_ordinal=group.ordinal,
                attempt=budget.calls,
                requested_max_results=remaining,
                search_calls=budget.calls,
            )
        try:
            response = await asyncio.to_thread(provider.search, request)
        except asyncio.CancelledError:
            if trace is not None:
                trace.emit(
                    "tavily_response",
                    request_id=request_id,
                    outcome="failed",
                    reason="CANCELLED",
                    search_calls=budget.calls,
                )
            raise
        except (
            ProviderHTTPError,
            ProviderTransportError,
            ValueError,
            RuntimeError,
        ) as exc:
            reason = "INVALID_RESPONSE"
            status = None
            if isinstance(exc, ProviderHTTPError):
                reason = "HTTP_ERROR"
                status = exc.status
            elif isinstance(exc, ProviderTransportError):
                reason = "TRANSPORT_ERROR"
            elif isinstance(exc, ValueError):
                reason = "REQUEST_REJECTED"
            if trace is not None:
                trace.emit(
                    "tavily_response",
                    request_id=request_id,
                    outcome="failed",
                    reason=reason,
                    status=status,
                    search_calls=budget.calls,
                )
            return SearchOutcome(tuple(candidates.values()), exc)
        previous_count = len(candidates)
        admitted_urls: list[str] = []
        rejections: list[dict[str, int | str]] = []
        for index, hit in enumerate(response.hits):
            try:
                url, key = admit_url(hit.url, provided=False)
            except URLAdmissionError as exc:
                rejections.append({"index": index, "reason": exc.reason})
                continue
            admitted_urls.append(url)
            if key not in candidates:
                candidates[key] = Candidate(
                    key=key,
                    url=url,
                    group_ordinal=group.ordinal,
                    discovery_index=len(candidates),
                    title=hit.title or None,
                    published_at=hit.published_date,
                    preview=hit.content,
                )
        if trace is not None:
            trace.emit(
                "tavily_response",
                request_id=request_id,
                outcome="success",
                status=response.status,
                received=len(response.hits),
                rejected=len(rejections),
                rejections=rejections,
                admitted=len(admitted_urls),
                new_in_group=len(candidates) - previous_count,
                urls=admitted_urls,
                search_calls=budget.calls,
            )
        if (
            max_results == 0
            or len(candidates) >= max_results
            or len(candidates) == previous_count
        ):
            return SearchOutcome(tuple(candidates.values()))
    if trace is not None:
        trace.emit(
            "search_skipped",
            group_ordinal=group.ordinal,
            reason="BUDGET_EXHAUSTED",
            search_calls=budget.calls,
        )
    return SearchOutcome(tuple(candidates.values()))
