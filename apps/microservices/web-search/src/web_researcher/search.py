"""Busca sequencial com orçamento de tentativas e preenchimento por consulta."""

import asyncio
from dataclasses import dataclass
from datetime import date
from urllib.parse import urlsplit
from uuid import uuid4

from tldextract import TLDExtract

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
    query_domains_mode: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    domain_extractor: TLDExtract,
) -> SearchOutcome:
    """Preenche um grupo sem usar a propriedade global para contar resultados.

    Args:
        group: Consulta literal e identidade de seu grupo.
        provider: Provedor síncrono Tavily.
        budget: Orçamento global da instância.
        max_results: Quantidade desejada de URLs distintas neste grupo.
        query_domains: Domínios incluídos no SearchRequest.
        trace: Destino de eventos locais sanitizados.
        query_domains_mode: Política de inclusão de hosts.
        start_date: Limite inicial da pergunta.
        end_date: Limite final da pergunta.
        domain_extractor: Extrator PSL composto para esta instância.

    Returns:
        Candidatos admitidos e eventual falha; D1 decide se a falha é fatal.
    """
    candidates: dict[str, Candidate] = {}
    descendant_domains = set()
    if query_domains and query_domains_mode in (None, "restrict"):
        for domain in query_domains:
            extracted = domain_extractor(domain)
            if not extracted.subdomain and extracted.suffix and (
                extracted.domain or extracted.suffix == domain
            ):
                descendant_domains.add(domain)
    while budget.calls < budget.limit:
        remaining = max_results - len(candidates) if max_results else 0
        request = SearchRequest(
            query=group.query,
            max_results=remaining,
            include_domains=query_domains,
            include_domains_mode=query_domains_mode,
            start_date=start_date,
            end_date=end_date,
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
                boundary="engine",
                group_ordinal=group.ordinal,
                attempt=budget.calls,
                requested_max_results=remaining,
                search_calls=budget.calls,
                query_domains=list(request.include_domains),
                include_domains_mode=request.include_domains_mode,
                start_date=start_date.isoformat() if start_date else None,
                end_date=end_date.isoformat() if end_date else None,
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
            if request.include_domains_mode == "restrict":
                hostname = urlsplit(url).hostname
                try:
                    host = (hostname or "").rstrip(".").encode("idna").decode("ascii").lower()
                except UnicodeError:
                    rejections.append({"index": index, "reason": "HOST"})
                    continue
                if host not in query_domains and not any(
                    host.endswith(f".{domain}") for domain in descendant_domains
                ):
                    rejections.append({"index": index, "reason": "OUTSIDE_DOMAINS"})
                    if trace is not None:
                        trace.emit(
                            "tavily_result_outside_domains",
                            request_id=request_id,
                            group_ordinal=group.ordinal,
                            host=host,
                        )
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
