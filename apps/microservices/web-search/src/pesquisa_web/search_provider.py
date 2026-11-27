"""Provedores de busca síncronos com contrato neutro e injetável."""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, timedelta
from http.client import HTTPException, HTTPSConnection
from types import TracebackType
from typing import Protocol
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from uuid import uuid4

from omegaconf import DictConfig


class TraceSink(Protocol):
    """Destino mínimo para eventos estruturados de diagnóstico."""

    def emit(self, event: str, **payload: object) -> None:
        """Registra um evento sem expor credenciais."""


@dataclass(frozen=True)
class SearchRequest:
    """Consulta neutra entregue a qualquer provedor de busca."""

    query: str
    max_results: int
    include_domains: tuple[str, ...] = ()
    exclude_domains: tuple[str, ...] = ()
    start_date: date | None = None
    end_date: date | None = None
    group_include_domains: bool = True
    skip_invalid_results: bool = False
    prefer_description: bool = True
    http_error_as_transport: bool = False
    include_domains_mode: str | None = None

    def __post_init__(self) -> None:
        """Valida os limites e a política de domínios da requisição."""
        if self.max_results < 0:
            raise ValueError("max_results não pode ser negativo.")
        if self.include_domains_mode not in (None, "restrict", "prefer"):
            raise ValueError("Modo de domínios desconhecido.")
        if not self.include_domains and self.include_domains_mode is not None:
            raise ValueError("Modo de domínios exige uma lista de domínios.")
        if self.include_domains and self.include_domains_mode is None:
            object.__setattr__(self, "include_domains_mode", "restrict")


@dataclass(frozen=True)
class SearchHit:
    """Resultado normalizado independente do provedor remoto."""

    url: str
    title: str
    content: str
    raw_content: str | None = None
    published_date: str | None = None


@dataclass(frozen=True)
class SearchResponse:
    """Resposta normalizada e metadados observáveis da chamada remota."""

    hits: tuple[SearchHit, ...]
    status: int
    response_bytes: int
    total_results: int


class SearchProvider(Protocol):
    """Contrato síncrono comum aos provedores de busca."""

    name: str

    def search(self, request: SearchRequest) -> SearchResponse:
        """Executa uma consulta e devolve resultados normalizados."""
        ...


@dataclass(frozen=True)
class SearchProviderSettings:
    """Configuração comum entregue às implementações concretas."""

    api_key: str
    country: str
    language: str
    timeout_seconds: float
    error_body_trace_chars: int


@dataclass(frozen=True)
class TransportResponse:
    """Resposta HTTP mínima independente do transporte."""

    status: int
    headers: Mapping[str, str]
    body: bytes


class HttpTransport(Protocol):
    """Transporte HTTP síncrono e injetável."""

    def __call__(
        self,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
        timeout: float,
    ) -> TransportResponse:
        """Executa uma requisição POST e devolve a resposta integral."""
        ...


class SerperHTTPResponse(Protocol):
    """Resposta mínima devolvida pela conexão Serper."""

    status: int

    def read(self) -> bytes:
        """Lê o corpo integral da resposta."""
        ...

    def getheaders(self) -> list[tuple[str, str]]:
        """Retorna os cabeçalhos recebidos."""
        ...


class SerperConnection(Protocol):
    """Conexão HTTPS mínima usada pelo transporte Serper."""

    def request(
        self,
        method: str,
        path: str,
        body: str,
        headers: Mapping[str, str],
    ) -> None:
        """Envia uma requisição ao endpoint Serper."""
        ...

    def getresponse(self) -> SerperHTTPResponse:
        """Retorna a resposta da requisição."""
        ...

    def close(self) -> None:
        """Fecha a conexão."""
        ...


class SerperConnectionFactory(Protocol):
    """Fábrica injetável de conexões Serper."""

    def __call__(self, host: str, *, timeout: float) -> SerperConnection:
        """Abre uma conexão HTTPS com timeout explícito."""
        ...


class BrightDataHTTPResponse(Protocol):
    """Resposta mínima devolvida pelo opener Bright Data."""

    status: int
    headers: Mapping[str, str]

    def read(self) -> bytes:
        """Lê o corpo integral da resposta."""
        ...

    def __enter__(self) -> BrightDataHTTPResponse:
        """Abre o contexto da resposta."""
        ...

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc_value: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        """Fecha o contexto da resposta."""
        ...


class BrightDataOpener(Protocol):
    """Opener injetável do transporte Bright Data."""

    def __call__(
        self, request: Request, *, timeout: float
    ) -> BrightDataHTTPResponse:
        """Executa a requisição Bright Data."""
        ...


class ProviderTransportError(RuntimeError):
    """Falha transitória de transporte de um único provedor."""


class ProviderResponseError(ProviderTransportError):
    """Corpo de resposta do Tavily inválido para o contrato de busca."""


class ProviderHTTPError(RuntimeError):
    """Erro HTTP de um único provedor de busca."""

    def __init__(
        self, provider: str, status: int, retry_after_seconds: float | None
    ) -> None:
        """Inicializa a falha com status e eventual espera sugerida."""
        super().__init__(f"{provider} respondeu com HTTP {status}.")
        self.status = status
        self.retry_after_seconds = retry_after_seconds


def _open_serper_connection(host: str, *, timeout: float) -> SerperConnection:
    """Abre a conexão HTTPS padrão do Serper."""
    return HTTPSConnection(host, timeout=timeout)


def _open_brightdata(
    request: Request, *, timeout: float
) -> BrightDataHTTPResponse:
    """Abre a requisição padrão do Bright Data."""
    return urlopen(request, timeout=timeout)


class SerperHttpTransport:
    """Transporte Serper baseado em conexão HTTPS explícita."""

    def __init__(
        self, connection_factory: SerperConnectionFactory = _open_serper_connection
    ) -> None:
        """Armazena a fábrica de conexões injetável."""
        self._connection_factory = connection_factory

    def __call__(
        self,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
        timeout: float,
    ) -> TransportResponse:
        """Executa POST Serper e sempre fecha a conexão."""
        endpoint = urlsplit(url)
        connection = self._connection_factory(endpoint.netloc, timeout=timeout)
        target = endpoint.path or "/"
        if endpoint.query:
            target += f"?{endpoint.query}"
        try:
            connection.request(
                "POST", target, body.decode("utf-8"), headers
            )
            response = connection.getresponse()
            return TransportResponse(
                status=response.status,
                headers=dict(response.getheaders()),
                body=response.read(),
            )
        finally:
            connection.close()


class _OpenerHttpTransport:
    """Implementação compartilhada de POST com um opener síncrono."""

    def __init__(self, opener: BrightDataOpener = _open_brightdata) -> None:
        """Configura o cliente HTTP síncrono.

        Args:
            opener: Abre uma requisição com o timeout informado.
        """
        self._opener = opener

    def __call__(
        self,
        url: str,
        *,
        body: bytes,
        headers: Mapping[str, str],
        timeout: float,
    ) -> TransportResponse:
        """Executa POST sem alterar os erros devolvidos pelo opener.

        Args:
            url: Destino da requisição.
            body: Corpo já serializado.
            headers: Cabeçalhos da requisição.
            timeout: Prazo recebido do provedor.

        Returns:
            Status, cabeçalhos e corpo devolvidos pelo opener.
        """
        request = Request(url, data=body, headers=dict(headers), method="POST")
        with self._opener(request, timeout=timeout) as response:
            return TransportResponse(
                status=response.status,
                headers=dict(response.headers.items()),
                body=response.read(),
            )


class BrightDataHttpTransport(_OpenerHttpTransport):
    """Transporte Bright Data baseado em opener da biblioteca padrão."""


class TavilyHttpTransport(_OpenerHttpTransport):
    """Transporte Tavily baseado em opener da biblioteca padrão."""


def _request_id() -> str:
    """Cria um identificador público de requisição."""
    return uuid4().hex[:12]


def _query_text(request: SearchRequest) -> str:
    """Compõe a consulta sem descartar domínios ou datas."""
    if request.include_domains_mode == "prefer":
        raise ValueError("Modo prefer não é suportado por este provedor.")
    parts = [request.query]
    if request.include_domains:
        included = " OR ".join(
            f"site:{domain}" for domain in request.include_domains
        )
        parts.append(f"({included})" if request.group_include_domains else included)
    parts.extend(f"-site:{domain}" for domain in request.exclude_domains)
    if request.start_date is not None:
        parts.append(f"after:{request.start_date.isoformat()}")
    if request.end_date is not None:
        if request.end_date == date.max:
            raise ValueError("A data final não permite calcular o limite exclusivo.")
        parts.append(f"before:{(request.end_date + timedelta(days=1)).isoformat()}")
    return " ".join(parts)


def _retry_after(headers: Mapping[str, str]) -> float | None:
    """Extrai um atraso numérico de Retry-After quando presente."""
    value = next(
        (item for key, item in headers.items() if key.lower() == "retry-after"),
        None,
    )
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        return None


def _decoded_object(body: bytes, provider: str) -> dict[str, object]:
    """Decodifica uma resposta JSON de provedor."""
    try:
        payload = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ValueError(f"{provider} retornou JSON inválido.") from error
    if not isinstance(payload, dict):
        raise ValueError(f"{provider} retornou um objeto inválido.")
    return payload


def _normalize_organic(
    payload: Mapping[str, object],
    *,
    provider: str,
    request: SearchRequest,
    content_fields: tuple[str, ...],
) -> tuple[tuple[SearchHit, ...], int]:
    """Normaliza a lista orgânica e preserva sua contagem original."""
    organic = payload.get("organic", [])
    if not isinstance(organic, list):
        raise ValueError(f"{provider} retornou organic em formato inválido.")
    hits: list[SearchHit] = []
    selected = organic if request.max_results == 0 else organic[: request.max_results]
    for item in selected:
        if not isinstance(item, dict):
            if request.skip_invalid_results:
                continue
            raise ValueError(f"{provider} retornou um resultado inválido.")
        link = item.get("link")
        if not isinstance(link, str) or not link.strip():
            if request.skip_invalid_results:
                continue
            raise ValueError(f"{provider} retornou resultado sem URL válida.")
        published_date = item.get("date")
        content = next(
            (item[field] for field in content_fields if field in item), ""
        )
        hits.append(
            SearchHit(
                url=link,
                title=str(item.get("title", "")),
                content=str(content),
                published_date=(
                    str(published_date) if published_date is not None else None
                ),
            )
        )
    return tuple(hits), len(organic)


class _BaseSearchProvider:
    """Compartilha somente transporte e diagnóstico comuns aos provedores."""

    name: str
    event_prefix: str

    def __init__(
        self,
        settings: SearchProviderSettings,
        *,
        transport: HttpTransport,
        trace: TraceSink | None = None,
        request_id_factory: Callable[[], str] = _request_id,
    ) -> None:
        """Inicializa credencial, localização e dependências injetáveis."""
        if not settings.api_key.strip():
            raise ValueError(f"Credencial {self.name} vazia.")
        self._settings = settings
        self._transport = transport
        self._trace = trace
        self._request_id_factory = request_id_factory

    def _post(
        self,
        *,
        url: str,
        body: bytes,
        headers: Mapping[str, str],
        request_id: str,
        request: SearchRequest,
    ) -> TransportResponse:
        """Executa POST e traduz falhas mantendo contexto do provedor."""
        try:
            response = self._transport(
                url,
                body=body,
                headers=headers,
                timeout=self._settings.timeout_seconds,
            )
        except HTTPError as error:
            if not request.http_error_as_transport:
                response = TransportResponse(
                    status=error.code,
                    headers=(
                        dict(error.headers.items())
                        if error.headers is not None
                        else {}
                    ),
                    body=error.read(),
                )
            else:
                self._transport_failure(request_id, error)
                raise ProviderTransportError(
                    f"Falha de transporte ao consultar o {self.name}."
                ) from error
        except (HTTPException, OSError, TimeoutError) as error:
            self._transport_failure(request_id, error)
            raise ProviderTransportError(
                f"Falha de transporte ao consultar o {self.name}."
            ) from error
        if not 200 <= response.status < 300:
            if self._trace is not None:
                self._trace.emit(
                    f"{self.event_prefix}_http_error",
                    request_id=request_id,
                    status=response.status,
                    response_body=response.body.decode(
                        "utf-8", errors="replace"
                    )[:self._settings.error_body_trace_chars],
                )
            raise ProviderHTTPError(
                self.name,
                response.status,
                _retry_after(response.headers),
            )
        return response

    def _transport_failure(
        self, request_id: str, error: BaseException
    ) -> None:
        """Emite o diagnóstico de falha de transporte."""
        if self._trace is not None:
            self._trace.emit(
                f"{self.event_prefix}_transport_error",
                request_id=request_id,
                error_type=type(error).__name__,
                message=str(error),
            )

    def _payload_failure(self, request_id: str, error: ValueError) -> None:
        """Emite um terminal sanitizado para uma resposta 2xx inválida.

        Args:
            request_id: Identificador da tentativa correlacionada.
            error: Falha de decodificação ou normalização propagada.
        """
        if self._trace is not None:
            self._trace.emit(
                f"{self.event_prefix}_payload_error",
                request_id=request_id,
                error_type=type(error).__name__,
            )

    def _response(
        self,
        *,
        hits: tuple[SearchHit, ...],
        total_results: int,
        response: TransportResponse,
        request_id: str,
    ) -> SearchResponse:
        """Normaliza resultados e emite o evento de resposta."""
        if self._trace is not None:
            self._trace.emit(
                f"{self.event_prefix}_response",
                request_id=request_id,
                status=response.status,
                response_bytes=len(response.body),
                organic_count=total_results,
                returned_count=len(hits),
                results=[{"title": hit.title, "url": hit.url} for hit in hits],
            )
        return SearchResponse(
            hits=hits,
            status=response.status,
            response_bytes=len(response.body),
            total_results=total_results,
        )


class SerperSearchProvider(_BaseSearchProvider):
    """Implementação Serper do contrato neutro de busca."""

    name = "Serper"
    event_prefix = "serper"

    def __init__(
        self,
        settings: SearchProviderSettings,
        *,
        serper: DictConfig,
        transport: HttpTransport | None = None,
        trace: TraceSink | None = None,
        request_id_factory: Callable[[], str] = _request_id,
    ) -> None:
        """Inicializa Serper com seu transporte HTTPS próprio."""
        self._serper = serper
        super().__init__(
            settings,
            transport=SerperHttpTransport() if transport is None else transport,
            trace=trace,
            request_id_factory=request_id_factory,
        )

    def search(self, request: SearchRequest) -> SearchResponse:
        """Executa uma consulta Serper e normaliza sua resposta."""
        query = _query_text(request)
        request_id = self._request_id_factory()
        if self._trace is not None:
            self._trace.emit(
                "serper_request",
                request_id=request_id,
                query=query,
                query_length=len(query),
                query_domains=list(request.include_domains),
                max_results=request.max_results,
                country=self._settings.country,
                language=self._settings.language,
            )
        limit = self._serper.max_query_length
        if len(query) > limit:
            if self._trace is not None:
                self._trace.emit(
                    "serper_query_rejected",
                    request_id=request_id,
                    query_length=len(query),
                    max_query_length=limit,
                )
            raise ValueError(
                "Consulta Serper excede o limite de "
                f"{limit} caracteres: {len(query)}."
            )
        body: dict[str, object] = {
            "q": query,
            "gl": self._settings.country,
            "hl": self._settings.language,
        }
        if request.max_results > 0:
            body["num"] = request.max_results
        response = self._post(
            url=f"{self._serper.base_url.rstrip('/')}/search",
            body=json.dumps(body).encode("utf-8"),
            headers={
                "X-API-KEY": self._settings.api_key,
                "Content-Type": "application/json",
            },
            request_id=request_id,
            request=request,
        )
        try:
            payload = _decoded_object(response.body, self.name)
            hits, total_results = _normalize_organic(
                payload,
                provider=self.name,
                request=request,
                content_fields=(
                    ("description", "snippet")
                    if request.prefer_description
                    else ("snippet",)
                ),
            )
        except ValueError as error:
            self._payload_failure(request_id, error)
            raise
        return self._response(
            hits=hits,
            total_results=total_results,
            response=response,
            request_id=request_id,
        )


class BrightDataSearchProvider(_BaseSearchProvider):
    """Implementação Bright Data do contrato neutro de busca."""

    name = "Bright Data"
    event_prefix = "brightdata"

    def __init__(
        self,
        settings: SearchProviderSettings,
        *,
        zone: str,
        brightdata: DictConfig,
        transport: HttpTransport | None = None,
        trace: TraceSink | None = None,
        request_id_factory: Callable[[], str] = _request_id,
    ) -> None:
        """Inicializa Bright Data com zona e transporte próprios."""
        if not zone.strip():
            raise ValueError("Zona Bright Data vazia.")
        super().__init__(
            settings,
            transport=(
                BrightDataHttpTransport() if transport is None else transport
            ),
            trace=trace,
            request_id_factory=request_id_factory,
        )
        self._zone = zone
        self._brightdata = brightdata

    def search(self, request: SearchRequest) -> SearchResponse:
        """Executa uma consulta Bright Data e normaliza sua resposta."""
        query = _query_text(request)
        request_id = self._request_id_factory()
        if self._trace is not None:
            self._trace.emit(
                "brightdata_request",
                request_id=request_id,
                query=query,
                query_domains=list(request.include_domains),
                max_results=request.max_results,
                country=self._settings.country,
                language=self._settings.language,
            )
        query_parameters: dict[str, object] = {
            "q": query,
            "gl": self._settings.country,
            "hl": self._settings.language,
        }
        if request.max_results > 0:
            query_parameters["num"] = request.max_results
        search_url = (
            self._brightdata.google_search_url + "?" + urlencode(query_parameters)
        )
        response = self._post(
            url=f"{self._brightdata.base_url.rstrip('/')}/request",
            body=json.dumps(
                {
                    "zone": self._zone,
                    "url": search_url,
                    "format": "json",
                    "data_format": "parsed",
                }
            ).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {self._settings.api_key}",
                "Content-Type": "application/json",
            },
            request_id=request_id,
            request=request,
        )
        try:
            decoded = _decoded_object(response.body, self.name)
            payload: object = decoded.get("body", decoded)
            if payload is not decoded and isinstance(payload, str):
                try:
                    payload = json.loads(payload)
                except json.JSONDecodeError as error:
                    raise ValueError(
                        "Bright Data retornou body com JSON inválido."
                    ) from error
            if not isinstance(payload, dict):
                raise ValueError("Bright Data retornou um objeto inválido.")
            hits, total_results = _normalize_organic(
                payload,
                provider=self.name,
                request=request,
                content_fields=("description", "snippet"),
            )
        except ValueError as error:
            self._payload_failure(request_id, error)
            raise
        return self._response(
            hits=hits,
            total_results=total_results,
            response=response,
            request_id=request_id,
        )


class TavilySearchProvider(_BaseSearchProvider):
    """Implementação Tavily do contrato neutro de busca."""

    name = "Tavily"
    event_prefix = "tavily"

    def __init__(
        self,
        settings: SearchProviderSettings,
        *,
        tavily: DictConfig,
        transport: HttpTransport | None = None,
        trace: TraceSink | None = None,
        request_id_factory: Callable[[], str] = _request_id,
    ) -> None:
        """Inicializa Tavily com transporte HTTP injetável."""
        self._tavily = tavily
        super().__init__(
            settings,
            transport=TavilyHttpTransport() if transport is None else transport,
            trace=trace,
            request_id_factory=request_id_factory,
        )

    def search(self, request: SearchRequest) -> SearchResponse:
        """Executa uma consulta Tavily e normaliza sua resposta."""
        query = request.query.strip()
        options = self._tavily
        if request.max_results == 0:
            raise ValueError("max_results deve ser positivo para Tavily.")
        request_id = self._request_id_factory()
        if self._trace is not None:
            self._trace.emit(
                "tavily_request",
                request_id=request_id,
                boundary="provider",
                query=query,
                query_length=len(query),
                query_domains=list(request.include_domains),
                include_domains_mode=request.include_domains_mode,
                start_date=request.start_date.isoformat() if request.start_date else None,
                end_date=request.end_date.isoformat() if request.end_date else None,
                max_results=request.max_results,
            )
        if len(query) > options.max_query_length:
            if self._trace is not None:
                self._trace.emit(
                    "tavily_query_rejected",
                    request_id=request_id,
                    query_length=len(query),
                    max_query_length=options.max_query_length,
                )
            raise ValueError(
                "Consulta Tavily excede o limite de "
                f"{options.max_query_length} caracteres: {len(query)}."
            )
        body: dict[str, object] = {
            "api_key": self._settings.api_key,
            "query": query,
            "search_depth": options.search_depth,
            "topic": options.topic,
            "include_answer": options.include_answer,
            "include_raw_content": options.include_raw_content,
            "include_images": options.include_images,
            "max_results": request.max_results,
            "include_domains": list(request.include_domains),
            "exclude_domains": list(request.exclude_domains),
        }
        if request.include_domains_mode is not None:
            body["include_domains_mode"] = request.include_domains_mode
        if request.start_date is not None:
            body["start_date"] = request.start_date.isoformat()
        if request.end_date is not None:
            body["end_date"] = request.end_date.isoformat()
        if request.start_date is not None or request.end_date is not None:
            body["include_published_date"] = options.include_published_date
        response = self._post(
            url=f"{options.base_url.rstrip('/')}/search",
            body=json.dumps(body).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            request_id=request_id,
            request=request,
        )
        try:
            payload = _decoded_object(response.body, self.name)
            raw_results = payload.get("results", [])
            if not isinstance(raw_results, list):
                raise ValueError("Tavily retornou results em formato inválido.")
        except ValueError as error:
            self._payload_failure(request_id, error)
            raise ProviderResponseError(str(error)) from error
        try:
            selected = raw_results[: request.max_results]
            hits: list[SearchHit] = []
            for item in selected:
                if not isinstance(item, dict):
                    if request.skip_invalid_results:
                        continue
                    raise ValueError("Tavily retornou um resultado inválido.")
                url = item.get("url")
                if not isinstance(url, str) or not url.strip():
                    if request.skip_invalid_results:
                        continue
                    raise ValueError("Tavily retornou resultado sem URL válida.")
                raw_content = item.get("raw_content")
                published_date = item.get("published_date")
                hits.append(
                    SearchHit(
                        url=url,
                        title=str(item.get("title", "")),
                        content=str(item.get("content", "")),
                        raw_content=(
                            str(raw_content) if raw_content is not None else None
                        ),
                        published_date=(
                            str(published_date)
                            if published_date is not None
                            else None
                        ),
                    )
                )
        except ValueError as error:
            self._payload_failure(request_id, error)
            raise
        return self._response(
            hits=tuple(hits),
            total_results=len(raw_results),
            response=response,
            request_id=request_id,
        )


class SearchProviderFactory(Protocol):
    """Fábrica injetável da implementação explicitamente selecionada."""

    def __call__(
        self,
        provider: str,
        *,
        settings: SearchProviderSettings,
        provider_options: Mapping[str, object] | None = None,
        trace: TraceSink | None = None,
    ) -> SearchProvider:
        """Constrói exatamente um provedor."""
        ...


class SearchProviderBuilder(Protocol):
    """Composição uniforme das implementações registradas."""

    def __call__(
        self,
        settings: SearchProviderSettings,
        *,
        provider_options: Mapping[str, object],
        transport: HttpTransport | None,
        trace: TraceSink | None,
        request_id_factory: Callable[[], str],
    ) -> SearchProvider:
        """Constrói uma implementação concreta do contrato neutro."""
        ...


def _build_serper(
    settings: SearchProviderSettings,
    *,
    provider_options: Mapping[str, object],
    transport: HttpTransport | None,
    trace: TraceSink | None,
    request_id_factory: Callable[[], str],
) -> SearchProvider:
    """Compõe o Serper com as opções selecionadas em Hydra."""
    serper = provider_options.get("serper")
    if not isinstance(serper, DictConfig):
        raise TypeError("Configuração Serper ausente ou inválida.")
    return SerperSearchProvider(
        settings,
        serper=serper,
        transport=transport,
        trace=trace,
        request_id_factory=request_id_factory,
    )


def _build_brightdata(
    settings: SearchProviderSettings,
    *,
    provider_options: Mapping[str, object],
    transport: HttpTransport | None,
    trace: TraceSink | None,
    request_id_factory: Callable[[], str],
) -> SearchProvider:
    """Compõe Bright Data validando sua zona exclusiva."""
    zone = provider_options.get("zone")
    if not isinstance(zone, str) or not zone.strip():
        raise ValueError("Zona Bright Data ausente.")
    brightdata = provider_options.get("brightdata")
    if not isinstance(brightdata, DictConfig):
        raise TypeError("Configuração Bright Data ausente ou inválida.")
    return BrightDataSearchProvider(
        settings,
        zone=zone,
        brightdata=brightdata,
        transport=transport,
        trace=trace,
        request_id_factory=request_id_factory,
    )


def _build_tavily(
    settings: SearchProviderSettings,
    *,
    provider_options: Mapping[str, object],
    transport: HttpTransport | None,
    trace: TraceSink | None,
    request_id_factory: Callable[[], str],
) -> SearchProvider:
    """Compõe Tavily com as opções do programa de pesquisa."""
    tavily = provider_options.get("tavily")
    if not isinstance(tavily, DictConfig):
        raise TypeError("Configuração Tavily inválida.")
    return TavilySearchProvider(
        settings,
        tavily=tavily,
        transport=transport,
        trace=trace,
        request_id_factory=request_id_factory,
    )


def create_search_provider(
    provider: str,
    *,
    settings: SearchProviderSettings,
    provider_options: Mapping[str, object] | None = None,
    trace: TraceSink | None = None,
    transport: HttpTransport | None = None,
    request_id_factory: Callable[[], str] = _request_id,
) -> SearchProvider:
    """Compõe somente o provedor selecionado, sem fallback."""
    providers: dict[str, SearchProviderBuilder] = {
        "serper": _build_serper,
        "brightdata": _build_brightdata,
        "tavily": _build_tavily,
    }
    try:
        implementation = providers[provider]
    except KeyError as error:
        raise ValueError(f"Provedor de busca não suportado: {provider}") from error
    return implementation(
        settings,
        provider_options={} if provider_options is None else provider_options,
        trace=trace,
        transport=transport,
        request_id_factory=request_id_factory,
    )
