"""Integra o Web_Researcher local ao contrato de evidências da aplicação."""

from __future__ import annotations

import asyncio
import json
import logging
import os
import ssl
from collections.abc import Awaitable, Callable, Sequence
from datetime import date
from functools import partial
from ipaddress import ip_address
from time import perf_counter
from typing import Any, Protocol
from urllib.parse import urlsplit, urlunsplit

import httpx
import truststore
import validators
from curl_cffi.requests import AsyncSession, Response
from curl_cffi.requests.exceptions import RequestException
from langchain_core.callbacks import BaseCallbackHandler
from omegaconf import DictConfig

from web_researcher import Web_Researcher
from web_researcher.resources import _ApplicationInputs
from web_researcher.sources import admit_url

from .fixtures.research_query import (
    INTEGRATED_RESEARCH_ROLE,
    build_gpt_researcher_query,
)
from .fixtures.schemas import (
    EvidenceItem,
    Issue,
    ResearchConfig,
    ResearchRun,
    Stage2Output,
)
from .llm import ResponseObserver
from .reporting import JsonlTrace
from .search_provider import HttpTransport

SourceURLResolver = Callable[[str, int | None], Awaitable[object]]
SourceURLBrowserGet = Callable[[str], Awaitable[Response]]
SourceURLTransport = Callable[[ssl.SSLContext], httpx.AsyncBaseTransport]
LOGGER = logging.getLogger(__name__)


async def _browser_get_source_url(
    url: str, *, configuration: DictConfig
) -> Response:
    """Execute somente a chamada HTTP externa do fallback de reparação.

    Args:
        url: Candidata já normalizada e validada pelo reparador.
        configuration: Parâmetros de browser do perfil em uso.

    Returns:
        Resposta original do cliente HTTP, incluindo a URL final.

    Raises:
        RequestException: Se a chamada HTTP existente falhar.
    """
    async with AsyncSession(impersonate=configuration.browser_impersonate) as session:
        return await session.get(
            url, timeout=configuration.browser_timeout_seconds, allow_redirects=True
        )


class SourceURLRepairError(ValueError):
    """Representa uma lista parcialmente reparada que ainda deve ser rejeitada.

    Attributes:
        source_urls: URLs reparadas com sucesso antes da rejeição da lista.
    """

    def __init__(self, message: str, *, source_urls: Sequence[str]) -> None:
        """Inicializa o erro com os resultados parciais canônicos.

        Args:
            message: Diagnóstico agregado das posições inválidas.
            source_urls: URLs reparadas com sucesso.
        """
        super().__init__(message)
        self.source_urls = list(source_urls)


def _normalize_source_url(value: object) -> str:
    """Padroniza uma URL de origem aceita pelo GPT Researcher.

    Args:
        value: Valor bruto declarado na lista de sites.

    Returns:
        URL absoluta com query preservada, sem fragmento ou barra final no caminho.

    Raises:
        ValueError: Se o valor não for texto ou não definir uma URL HTTP(S)
            com host válido.
    """
    if not isinstance(value, str):
        raise ValueError("Cada item de busca_web.sites deve ser uma string.")
    source_url = value.strip()
    if not source_url:
        raise ValueError("busca_web.sites não aceita URL vazia.")

    scheme_separator = source_url.find("://")
    has_explicit_scheme = scheme_separator > 0 and not any(
        marker in source_url[:scheme_separator] for marker in "/?#"
    )
    candidate = source_url if has_explicit_scheme else f"https://{source_url}"
    parsed = urlsplit(candidate)
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"}:
        raise ValueError(
            "busca_web.sites aceita somente URLs HTTP ou HTTPS."
        )

    hostname = parsed.hostname
    if hostname is None:
        raise ValueError("URL de busca_web.sites não possui host válido.")
    normalized_hostname = hostname.lower().rstrip(".")
    if not normalized_hostname or any(
        character.isspace() for character in normalized_hostname
    ):
        raise ValueError("URL de busca_web.sites não possui host válido.")
    try:
        port = parsed.port
    except ValueError as error:
        raise ValueError(
            "URL de busca_web.sites não possui porta válida."
        ) from error

    host = (
        f"[{normalized_hostname}]"
        if ":" in normalized_hostname
        else normalized_hostname
    )
    userinfo = ""
    if parsed.username is not None:
        userinfo = parsed.username
        if parsed.password is not None:
            userinfo = f"{userinfo}:{parsed.password}"
        userinfo = f"{userinfo}@"
    port_suffix = f":{port}" if port is not None else ""
    netloc = f"{userinfo}{host}{port_suffix}"
    return urlunsplit(
        (scheme, netloc, parsed.path.rstrip("/"), parsed.query, "")
    )


def normalize_source_urls(values: Sequence[object]) -> list[str]:
    """Padroniza e deduplica URLs preservando a ordem declarada.

    Args:
        values: Valores brutos da lista de sites.

    Returns:
        URLs canônicas na ordem da primeira ocorrência.

    Raises:
        ValueError: Se algum valor não representar uma URL HTTP(S) válida.
    """
    failures: list[str] = []
    normalized_urls: list[str] = []
    seen: set[str] = set()
    for index, value in enumerate(values):
        try:
            normalized_url = _normalize_source_url(value)
        except ValueError as error:
            failures.append(f"índice {index}: {error}")
            continue
        if normalized_url in seen:
            continue
        seen.add(normalized_url)
        normalized_urls.append(normalized_url)
    if failures:
        raise ValueError(
            "busca_web.sites contém URLs inválidas: " + "; ".join(failures)
        )
    return normalized_urls


def _source_url_warning(
    index: int, value: object, reason: str, issues: list[Issue] | None,
) -> None:
    """Registra uma URL rejeitada sem expor credenciais ou parâmetros.

    Args:
        index: Posição original do item.
        value: Valor rejeitado.
        reason: Diagnóstico sem o valor bruto.
        issues: Coletor da pesquisa, quando disponível.
    """
    try:
        admit_url(value, provided=True)
        parsed = urlsplit(_normalize_source_url(value))
        url = urlunsplit((parsed.scheme, parsed.netloc, parsed.path, "", ""))
    except ValueError:
        url = None
    issue = Issue(
        severity="warning", code="SOURCE_URL_DROPPED",
        path=f"busca_web.sites[{index}]", message=f"índice {index}: {reason}",
        url=url,
    )
    if issues is None:
        LOGGER.warning("%s: %s", issue.code, issue.message)
    else:
        issues.append(issue)


def filter_source_urls(
    values: Sequence[object], issues: list[Issue] | None = None,
) -> list[str]:
    """Normaliza e deduplica URLs admitidas, registrando os itens inválidos.

    Args:
        values: Lista de URLs fornecidas ou adaptadas.
        issues: Coletor de avisos, quando disponível.

    Returns:
        URLs canônicas aceitas na ordem da primeira ocorrência.
    """
    accepted: list[str] = []
    seen: set[str] = set()
    for index, value in enumerate(values):
        try:
            admit_url(value, provided=True)
            normalized = _normalize_source_url(value)
        except ValueError as error:
            _source_url_warning(index, value, str(error), issues)
        else:
            if normalized not in seen:
                seen.add(normalized)
                accepted.append(normalized)
    return accepted


def declared_source_urls(case: object) -> list[object] | None:
    """Obtém a lista explícita de sites, quando declarada.

    Args:
        case: Entrada JSON da pesquisa.

    Returns:
        Lista declarada ou None quando não existe uma lista explícita.
    """
    if isinstance(case, dict):
        web_search = case.get("busca_web")
        if isinstance(web_search, dict):
            sites = web_search.get("sites")
            if isinstance(sites, list):
                return sites
    return None


def declared_source_domains(case: object) -> list[object] | None:
    """Obtém a lista explícita de domínios.

    Args:
        case: Entrada JSON da pesquisa.

    Returns:
        Lista declarada ou None quando ausente.
    """
    if isinstance(case, dict):
        web_search = case.get("busca_web")
        if isinstance(web_search, dict):
            domains = web_search.get("dominios")
            if isinstance(domains, list):
                return domains
    return None


def _normalize_source_domain(value: object) -> str:
    """Valida um nome DNS sem consultar a rede.

    Args:
        value: Item bruto da lista de domínios.

    Returns:
        Host ASCII canônico.

    Raises:
        ValueError: Se não representar um nome DNS de host.
    """
    if not isinstance(value, str):
        raise ValueError("o domínio deve ser uma string")
    if not value or any(character.isspace() for character in value):
        raise ValueError("domínio vazio ou com espaços")
    try:
        host = value.encode("idna").decode("ascii").lower()
    except UnicodeError:
        raise ValueError("representação IDNA inválida") from None
    try:
        ip_address(host)
    except ValueError:
        pass
    else:
        raise ValueError("endereços IP não são domínios")
    if "." not in host or validators.domain(host) is not True:
        raise ValueError("nome DNS de host inválido")
    return host


def normalize_source_domains(
    values: Sequence[object],
    configuration: DictConfig,
    issues: list[Issue] | None = None,
) -> list[str]:
    """Normaliza domínios, aproveitando os itens válidos na ordem declarada.

    Args:
        values: Itens declarados na política.
        configuration: Nó de configuração de domínios.
        issues: Coletor de avisos, quando disponível.

    Returns:
        Domínios canônicos distintos.

    Raises:
        ValueError: Se o limite de domínios distintos for excedido.
    """
    accepted: list[str] = []
    seen: set[str] = set()
    failures: list[str] = []
    for index, value in enumerate(values):
        try:
            host = _normalize_source_domain(value)
        except ValueError as error:
            failures.append(f"índice {index}: {error}")
            continue
        if host not in seen:
            seen.add(host)
            accepted.append(host)
    if failures:
        issue = Issue(
            severity="warning", code="SOURCE_DOMAINS_DROPPED",
            path="busca_web.dominios", message="; ".join(failures),
        )
        if issues is None:
            LOGGER.warning("%s: %s", issue.code, issue.message)
        else:
            issues.append(issue)
    if len(accepted) > configuration.max_items:
        raise ValueError(
            f"busca_web.dominios excede o limite de {configuration.max_items} domínios."
        )
    return accepted


def _classify_source_url_status(status: int) -> str:
    """Classifica a resposta HTTP observada durante a validação.

    Args:
        status: Código HTTP final.

    Returns:
        Situação legível da URL.
    """
    if status < 400:
        return "ativo"
    if status in {401, 403, 429}:
        return "ativo (bloqueia robôs)"
    if status in {404, 410}:
        return "página não existe"
    if status >= 500:
        return "erro no servidor"
    return f"erro {status}"


async def repair_source_urls(
    values: Sequence[object],
    *,
    configuration: DictConfig,
    resolver: SourceURLResolver | None = None,
    transport: SourceURLTransport | None = None,
    browser_get: SourceURLBrowserGet | None = None,
    issues: list[Issue] | None = None,
) -> list[str]:
    """Completa e verifica esquemas de todas as URLs declaradas.

    Args:
        values: Valores brutos da lista de sites.
        configuration: Política de reparo do perfil em uso.
        resolver: Fronteira DNS opcional; por padrão usa o event loop real.
        transport: Fronteira HTTP opcional que recebe o contexto TLS produtivo.
        browser_get: Chamada externa do fallback HTTP existente.
        issues: Coletor de avisos sobre itens rejeitados.

    Returns:
        URLs alcançáveis, canônicas e deduplicadas em ordem estável.

    Raises:
        ValueError: Se a configuração impedir a preparação.
    """
    semaphore = asyncio.Semaphore(configuration.concurrency)
    browser = browser_get or partial(
        _browser_get_source_url, configuration=configuration
    )

    async def repair_one(
        index: int,
        value: object,
        client: httpx.AsyncClient,
    ) -> tuple[str | None, str | None]:
        if not isinstance(value, str):
            return (
                None,
                f"índice {index}: Cada item de busca_web.sites deve ser uma string.",
            )
        source_url = value.strip()
        if not source_url:
            return (
                None,
                f"índice {index}: busca_web.sites não aceita URL vazia.",
            )

        scheme_separator = source_url.find("://")
        has_explicit_scheme = scheme_separator > 0 and not any(
            marker in source_url[:scheme_separator] for marker in "/?#"
        )
        if has_explicit_scheme:
            candidates = [source_url]
        else:
            if source_url.startswith("//"):
                source_url = source_url[2:]
            candidates = [f"https://{source_url}", f"http://{source_url}"]

        failures: list[str] = []
        for candidate in candidates:
            try:
                admit_url(candidate, provided=True)
                normalized_candidate = _normalize_source_url(candidate)
            except ValueError as error:
                failures.append(str(error))
                continue
            if not validators.url(normalized_candidate):
                failures.append("URL inválida")
                continue

            host = httpx.URL(normalized_candidate).host
            try:
                if resolver is None:
                    await asyncio.get_running_loop().getaddrinfo(host, None)
                else:
                    await resolver(host, None)
            except OSError:
                failures.append("domínio não resolve (DNS)")
                continue

            try:
                async with semaphore:
                    response = await client.head(normalized_candidate)
                    if response.status_code in {403, 405, 501}:
                        async with client.stream(
                            "GET", normalized_candidate
                        ) as streamed_response:
                            status = streamed_response.status_code
                            final_url = str(streamed_response.url)
                    else:
                        status = response.status_code
                        final_url = str(response.url)
            except httpx.HTTPError as error:
                try:
                    async with semaphore:
                        browser_response = await browser(normalized_candidate)
                    status = browser_response.status_code
                    final_url = str(browser_response.url)
                except RequestException:
                    if isinstance(error, httpx.TimeoutException):
                        failure = "tempo esgotado"
                    elif isinstance(error, httpx.ConnectError):
                        failure = "falha de conexão"
                    else:
                        failure = f"erro: {type(error).__name__}"
                    failures.append(failure)
                    continue
            situation = _classify_source_url_status(status)
            if status < 400 or status in {401, 403, 429}:
                try:
                    admit_url(final_url, provided=True)
                    normalized_final = _normalize_source_url(final_url)
                except ValueError as error:
                    failures.append(str(error))
                    continue
                return normalized_final, None
            failures.append(
                f"{situation} (HTTP {status})"
            )
        return None, " | ".join(failures)

    system_ssl_context = truststore.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    if ssl_cert_file := os.environ.get("SSL_CERT_FILE"):
        system_ssl_context.load_verify_locations(cafile=ssl_cert_file)
    async with httpx.AsyncClient(
        follow_redirects=True,
        headers={
            "User-Agent": configuration.user_agent,
            "Accept-Language": configuration.accept_language,
        },
        http2=True,
        timeout=httpx.Timeout(configuration.timeout_seconds),
        verify=system_ssl_context,
        transport=transport(system_ssl_context) if transport is not None else None,
    ) as client:
        results = await asyncio.gather(
            *(
                repair_one(index, value, client)
                for index, value in enumerate(values)
            )
        )

    repaired_urls = []
    for index, (candidate, failure) in enumerate(results):
        if candidate is not None:
            repaired_urls.append(candidate)
        elif failure is not None:
            _source_url_warning(index, values[index], failure, issues)
    return list(dict.fromkeys(repaired_urls))


class _ResearcherRuntime(Protocol):
    """Operações locais consumidas pela integração, sem estado de configuração."""

    async def conduct_research(self) -> dict[str, list[dict[str, Any]]]:
        """Executa a coleta web da consulta."""

    def get_research_context(self) -> list[dict[str, Any]]:
        """Retorna o contexto web coletado."""

    def get_research_sources(self) -> list[dict[str, Any]]:
        """Retorna as fontes web observadas."""


    def usage(self) -> int:
        """Retorna as tentativas de Search da instância."""


async def prepare_fixture_source_urls(
    case: object,
    *,
    source_url_mode: str,
    configuration: DictConfig,
    resolver: SourceURLResolver | None = None,
    transport: SourceURLTransport | None = None,
    browser_get: SourceURLBrowserGet | None = None,
    issues: list[Issue] | None = None,
) -> object:
    """Valida ou repara URLs antes de criar recursos da execução.

    Args:
        case: Raiz JSON decodificada sem projeção semântica.
        source_url_mode: Comportamento selecionado pela configuração.
        configuration: Parâmetros do reparo quando habilitado.
        resolver: Fronteira DNS opcional do reparador real.
        transport: Transporte HTTP opcional do reparador real.
        browser_get: Chamada externa do fallback HTTP existente.
        issues: Coletor de avisos dos sites removidos.

    Returns:
        Entrada original no modo de validação ou cópia com URLs reparadas.

    Raises:
        ValueError: Se o modo ou ``busca_web.sites`` forem inválidos.
    """
    if not isinstance(case, dict):
        return case
    web_search = case.get("busca_web")
    if not isinstance(web_search, dict):
        return case
    sites = web_search.get("sites")
    if sites is None:
        return case
    if not isinstance(sites, list):
        raise ValueError("busca_web.sites deve ser uma lista ou null.")
    if not sites:
        return case
    if source_url_mode == "validate":
        repaired_sites = filter_source_urls(sites, issues)
        if repaired_sites == sites:
            return case
    elif source_url_mode == "repair_then_validate":
        repaired_sites = await repair_source_urls(
            sites, configuration=configuration, resolver=resolver,
            transport=transport, browser_get=browser_get, issues=issues,
        )
    else:
        raise ValueError(f"Modo de URLs inválido: {source_url_mode}")
    prepared_case = dict(case)
    prepared_web_search = dict(web_search)
    prepared_web_search["sites"] = repaired_sites
    prepared_case["busca_web"] = prepared_web_search
    return prepared_case


def _source_value_text(value: object) -> str:
    """Converte um valor de fonte em texto determinístico.

    Args:
        value: Valor literal ou estruturado recebido do provedor.

    Returns:
        String preservada ou JSON determinístico para valores não textuais.
    """
    if isinstance(value, str):
        return value
    return json.dumps(
        value,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    )


def _source_url(source: dict[str, object]) -> str | None:
    """Extrai a URL canônica da fonte bruta.

    Args:
        source: Fonte retornada pelo GPT Researcher.

    Returns:
        Primeira URL não vazia entre original_url, url e href, ou None.
    """
    for key in ("original_url", "url", "href"):
        value = source.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return None


def _source_published_at(source: dict[str, object]) -> date | None:
    """Converte a data declarada da fonte, sem inventar valor.

    Args:
        source: Fonte retornada pelo GPT Researcher.

    Returns:
        Data ISO parseável ou None quando ausente ou ilegível.
    """
    value = source.get("published_at")
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


def _source_text(source: dict[str, object], key: str) -> str | None:
    """Lê um campo textual não vazio da fonte bruta.

    Args:
        source: Fonte retornada pelo GPT Researcher.
        key: Nome do campo textual procurado.

    Returns:
        Valor textual não vazio ou None.
    """
    value = source.get(key)
    if isinstance(value, str) and value.strip():
        return value
    return None


def _canonical_evidence(
    raw_sources: list[dict[str, object]], *, id_prefix: str, provenance_ref: str
) -> list[EvidenceItem]:
    """Normaliza resultados citáveis do protocolo externo em evidências.

    Args:
        raw_sources: Fontes brutas retornadas pelo GPT Researcher.
        id_prefix: Prefixo que mantém IDs únicos entre execuções.
        provenance_ref: Execução que introduziu as evidências.

    Returns:
        Evidências com conteúdo não vazio e metadata externa opaca.
    """
    evidence: list[EvidenceItem] = []
    for raw in raw_sources:
        url = _source_url(raw)
        content = _source_text(raw, "raw_content")
        if content is None:
            continue
        title = _source_text(raw, "title")
        published_at = _source_published_at(raw)
        metadata: dict[str, object] = {}
        if url is not None:
            metadata["url"] = url
        if published_at is not None:
            metadata["published_at"] = published_at.isoformat()
        external_type = _source_text(raw, "source_type")
        if external_type is not None:
            metadata["provider_type"] = external_type
        evidence.append(
            EvidenceItem.model_validate(
                {
                    "id": f"{id_prefix}-{len(evidence) + 1}",
                    "title": title or url or f"{id_prefix}-{len(evidence) + 1}",
                    "reference": url,
                    "content": content,
                    "provenance_ref": provenance_ref,
                    "metadata": metadata,
                }
            )
        )
    return evidence


class GPTResearcherAdapter:
    """Monta execuções sequenciais do pesquisador local e evidências da etapa 3."""

    def __init__(
        self,
        configuration: DictConfig,
        *,
        trace: JsonlTrace | None = None,
        model_callbacks: Sequence[BaseCallbackHandler] = (),
        researcher_factory: Callable[..., _ResearcherRuntime] = (
            Web_Researcher._from_inputs
        ),
    ) -> None:
        """Guarda somente configuração não secreta até a execução real.

        Args:
            configuration: Configuração exclusiva do programa.
            trace: Destino opcional de eventos estruturados.
            model_callbacks: Callbacks observacionais do modelo interno.
            researcher_factory: Fronteira privada de composição do pesquisador.
        """
        self._configuration = configuration
        self._trace = trace
        self._model_callbacks = tuple(model_callbacks)
        self._researcher_factory = researcher_factory

    @staticmethod
    def _provided_evidence(stage2: Stage2Output) -> list[EvidenceItem]:
        """Converte materiais fornecidos em evidências citáveis compartilhadas."""
        return [
            EvidenceItem(
                id=f"material-{index}",
                title=entry.reference or f"material-{index}",
                reference=entry.reference,
                content=entry.content,
                provenance_ref=stage2.request_id,
                metadata=entry.metadata,
            )
            for index, entry in enumerate(stage2.materials, start=1)
        ]

    @staticmethod
    def _research_context(
        retrieved_context: object, provided_evidence: list[EvidenceItem]
    ) -> list[str]:
        """Converte contexto recuperado e materiais no contrato ``list[str]``.

        Args:
            retrieved_context: Contexto textual ou estruturado do pesquisador.
            provided_evidence: Materiais incorporados como evidências citáveis.

        Returns:
            Strings originais preservadas ou JSON determinístico para valores
            estruturados e materiais fornecidos.
        """
        retrieved_items = (
            list(retrieved_context)
            if isinstance(retrieved_context, list)
            else [retrieved_context]
        )
        combined = [_source_value_text(item) for item in retrieved_items]
        combined.extend(
            _source_value_text(
                {
                    "evidence_id": item.id,
                    "reference": item.reference,
                    "content": item.content,
                    "provenance_ref": item.provenance_ref,
                    "metadata": item.metadata,
                }
            )
            for item in provided_evidence
        )
        return combined

    async def research(
        self,
        stage2: Stage2Output,
        *,
        report_type: str | None = None,
    ) -> dict[str, list[dict[str, Any]]]:
        """Executa uma pesquisa sequencial por pergunta e devolve a etapa 3.

        Args:
            stage2: Adaptação estruturada consumida pela pesquisa.
            report_type: Tipo de relatório explicitamente solicitado.

        Returns:
            Rascunho com uma execução por pergunta e as evidências canônicas.

        Raises:
            ValueError: Se credenciais ou configuração forem inválidas.
        """
        runs: list[tuple[ResearchRun, list[EvidenceItem]]] = []
        for position, question in enumerate(stage2.questions, start=1):
            run, evidence, _ = await self.research_question(
                stage2, question.id, position, report_type=report_type,
            )
            runs.append((run, evidence))
        return self.aggregate_research(stage2, runs)

    async def research_question(
        self,
        stage2: Stage2Output,
        question_id: str,
        position: int,
        *,
        report_type: str | None = None,
        model_transport: httpx.AsyncBaseTransport | None = None,
        search_transport: HttpTransport | None = None,
        extract_transport: httpx.AsyncBaseTransport | None = None,
        response_observer: ResponseObserver | None = None,
    ) -> tuple[ResearchRun, list[EvidenceItem], float]:
        """Pesquisa uma pergunta independente do restante da execução.

        Args:
            stage2: Adaptação com contexto, materiais e data de corte.
            question_id: ID da pergunta na adaptação.
            position: Posição original da pergunta, a partir de 1.
            report_type: Modo de relatório explicitamente solicitado.
            model_transport: Transporte opcional do planejador.
            search_transport: Transporte opcional das buscas.
            extract_transport: Transporte opcional das extrações.
            response_observer: Observador HTTP opcional do planejador.

        Returns:
            Run, evidências recuperadas e duração monotônica em milissegundos.

        Raises:
            ValueError: Se a posição não corresponder à pergunta.
            NotImplementedError: Se a fonte de pesquisa não for web.
        """
        started_at = perf_counter()
        if not 1 <= position <= len(stage2.questions):
            raise ValueError(f"Posição de pergunta inválida: {position}")
        question = stage2.questions[position - 1]
        if question.id != question_id:
            raise ValueError(
                f"Pergunta {question_id} não corresponde à posição {position}"
            )
        query = build_gpt_researcher_query(stage2, question)
        settings = self._configuration.gpt_researcher
        if settings.report_source != "web":
            raise NotImplementedError("UNSUPPORTED_REPORT_SOURCE")
        mode = report_type or settings.report_type
        provided_evidence = self._provided_evidence(stage2)
        window = question.time_window if settings.tavily.send_time_window else None
        start_date = window.start if window else None
        end_date = window.end if window else None
        researcher = self._researcher_factory(
            _ApplicationInputs(
                self._configuration,
                callbacks=self._model_callbacks,
                trace=self._trace,
                execution_as_of=stage2.as_of,
                question_id=question_id,
                model_transport=model_transport,
                search_transport=search_transport,
                extract_transport=extract_transport,
                response_observer=response_observer,
            ),
            query=query,
            source_urls=stage2.source_urls,
            complement_source_urls=stage2.complement_source_urls,
            query_domains=stage2.source_domains,
            query_domains_mode=stage2.source_domains_mode,
            start_date=start_date,
            end_date=end_date,
            role=INTEGRATED_RESEARCH_ROLE,
        )
        await researcher.conduct_research()
        research_context = self._research_context(
            researcher.get_research_context(), provided_evidence
        )
        run_id = f"gpt-researcher-{position}"
        evidence = _canonical_evidence(
            researcher.get_research_sources(),
            id_prefix=f"evidence-{position}",
            provenance_ref=run_id,
        )
        evidence_ids = [item.id for item in [*evidence, *provided_evidence]]
        issues = []
        if not evidence_ids or not research_context:
            issues.append(Issue(
                severity="warning", code="RESEARCH_WITHOUT_EVIDENCE",
                path=f"researches[{run_id}]",
                message="Pesquisa sem evidência utilizável.",
                question_id=question_id,
            ))
        search_calls = researcher.usage()
        params = {
            "report_type": mode,
            "report_source": settings.report_source,
            "retriever": settings.retriever,
            "max_results": settings.max_results,
            "max_searches": settings.max_searches,
        }
        if search_calls:
            if stage2.source_domains:
                params["include_domains"] = stage2.source_domains
                params["include_domains_mode"] = stage2.source_domains_mode
            if start_date is not None:
                params["start_date"] = start_date.isoformat()
            if end_date is not None:
                params["end_date"] = end_date.isoformat()
        run = ResearchRun(
            id=run_id,
            question_ids=[question_id],
            query=query,
            instructions=INTEGRATED_RESEARCH_ROLE,
            config=ResearchConfig(
                engine="web-researcher",
                params=params,
            ),
            research_context=research_context,
            evidence_ids=evidence_ids,
            search_calls=search_calls,
            quality_issues=issues,
        )
        duration_ms = (perf_counter() - started_at) * 1000
        if self._trace is not None:
            self._trace.emit(
                "research_question_completed",
                stage="research",
                stage_number=3,
                request_id=stage2.request_id,
                question_id=question_id,
                position=position,
                duration_ms=duration_ms,
            )
        return run, evidence, duration_ms

    @staticmethod
    def aggregate_research(
        stage2: Stage2Output,
        results: Sequence[tuple[ResearchRun, list[EvidenceItem]]],
    ) -> dict[str, list[dict[str, Any]]]:
        """Monta o rascunho canônico a partir dos resultados em ordem original.

        Args:
            stage2: Adaptação que contém os materiais compartilhados.
            results: Runs e evidências recuperadas, ordenados por posição.

        Returns:
            Rascunho de Stage3 com uma única lista de materiais comuns no fim.
        """
        retrieved = [item for _, evidence in results for item in evidence]
        provided = GPTResearcherAdapter._provided_evidence(stage2)
        return {
            "researches": [run.model_dump(mode="json") for run, _ in results],
            "evidence": [
                item.model_dump(mode="json")
                for item in [*retrieved, *provided]
            ],
        }
