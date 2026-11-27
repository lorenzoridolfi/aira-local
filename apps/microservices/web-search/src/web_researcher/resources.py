"""Composição privada por instância, fronteira com configuração e fábricas."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from functools import partial
from pathlib import Path

import httpx
import spacy
from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from omegaconf import DictConfig
from pydantic import SecretStr
from spacy.language import Language
from tldextract import TLDExtract

from pesquisa_web.cli import RESEARCHER_PROFILE, load_configuration
from pesquisa_web.credentials import resolve_tavily_credential
from pesquisa_web.llm import ResponseObserver, create_research_model
from pesquisa_web.pdf_converter import convert_pdf_url
from pesquisa_web.search_provider import (
    HttpTransport,
    SearchProviderSettings,
    TraceSink,
    create_search_provider,
)
from pesquisa_web.text_reflow import looks_like_pdf_extract, reflow

from .contracts import ExecutionResources, PDFConverter
from .safe_download import DNSResolver, resolve_addresses
from .selection import tokenize_portuguese


@dataclass(frozen=True)
class _ApplicationInputs:
    """Dados transitórios da aplicação; não são parâmetros da fachada pública.

    Attributes:
        configuration: Perfil Hydra da execução.
        callbacks: Observadores da chamada de planejamento.
        trace: Destino opcional do trace do motor.
        execution_as_of: Data explícita, quando há um Stage2 persistido.
        question_id: Identidade da pergunta para composição por invocação.
        model_transport: Transporte HTTP da LLM.
        search_transport: Transporte das buscas Tavily.
        extract_transport: Transporte das extrações Tavily.
        response_observer: Observador HTTP do modelo de planejamento.
    """

    configuration: DictConfig = field(repr=False)
    callbacks: tuple[BaseCallbackHandler, ...] = field(default=(), repr=False)
    trace: TraceSink | None = field(default=None, repr=False)
    execution_as_of: date | None = None
    question_id: str | None = None
    model_transport: httpx.AsyncBaseTransport | None = field(default=None, repr=False)
    search_transport: HttpTransport | None = field(default=None, repr=False)
    extract_transport: httpx.AsyncBaseTransport | None = field(default=None, repr=False)
    response_observer: ResponseObserver | None = field(default=None, repr=False)


@dataclass(frozen=True)
class _ProvidedResources:
    """Entradas privadas com recursos prontos ou apenas fronteiras substituídas.

    Attributes:
        resources: Recursos completos para chamadas isoladas.
        application: Configuração produtiva para compor um motor real.
        model: Modelo nativo fornecido à composição.
        tavily_credential: Credencial Tavily fornecida à composição.
        search_transport: Transporte externo de busca.
        extract_transport: Transporte HTTP externo de extração.
        resolver: Fronteira de resolução DNS.
        convert_pdf: Fronteira de conversão de PDF.
    """

    resources: ExecutionResources | None = field(default=None, repr=False)
    application: _ApplicationInputs | None = field(default=None, repr=False)
    model: BaseChatModel | None = field(default=None, repr=False)
    tavily_credential: SecretStr | None = field(default=None, repr=False)
    search_transport: HttpTransport | None = field(default=None, repr=False)
    extract_transport: httpx.AsyncBaseTransport | None = field(default=None, repr=False)
    resolver: DNSResolver = field(default=resolve_addresses, repr=False)
    convert_pdf: PDFConverter | None = field(default=None, repr=False)


type _CompositionInputs = _ApplicationInputs | _ProvidedResources


def _compose_execution_resources(
    application: _ApplicationInputs,
    *,
    model: BaseChatModel,
    tavily_credential: SecretStr,
    search_transport: HttpTransport | None = None,
    extract_transport: httpx.AsyncBaseTransport | None = None,
    language: Language | None = None,
    convert_pdf: PDFConverter | None = None,
    looks_like_pdf: Callable[[str], bool] | None = None,
    reflow_text: Callable[[str], str] | None = None,
    resolver: DNSResolver = resolve_addresses,
) -> ExecutionResources:
    """Compõe recursos com fronteiras externas explicitamente injetáveis.

    Args:
        application: Configuração e contexto transitório da aplicação.
        model: Modelo concreto usado pela instância.
        tavily_credential: Credencial Tavily já resolvida.
        search_transport: Transporte opcional para chamadas Search.
        extract_transport: Transporte opcional para chamadas Extract.
        language: Pipeline opcional de linguagem portuguesa.
        convert_pdf: Conversor de PDF usado pela aquisição.
        looks_like_pdf: Detector de conteúdo PDF extraído.
        reflow_text: Normalizador de texto extraído.
        resolver: Resolvedor DNS usado antes da conversão de PDF.

    Returns:
        Recursos imutáveis pertencentes à nova instância.
    """
    configuration = application.configuration
    settings = configuration.gpt_researcher
    psl = configuration.source_domains.tldextract
    domain_extractor = TLDExtract(
        suffix_list_urls=list(psl.suffix_list_urls),
        fallback_to_snapshot=psl.fallback_to_snapshot,
        include_psl_private_domains=psl.include_psl_private_domains,
        cache_dir=psl.cache_dir,
    )
    provider = create_search_provider(
        "tavily",
        settings=SearchProviderSettings(
            api_key=tavily_credential.get_secret_value(),
            country=settings.country,
            language=settings.language,
            timeout_seconds=settings.search_timeout_seconds,
            error_body_trace_chars=configuration.operations.error_body_trace_chars,
        ),
        provider_options={"tavily": settings.tavily},
        trace=application.trace,
        transport=search_transport,
    )
    portuguese = language or spacy.load(settings.nlp_model)
    client = httpx.AsyncClient(
        trust_env=False,
        timeout=settings.search_timeout_seconds,
        headers={"Authorization": f"Bearer {tavily_credential.get_secret_value()}"},
        transport=extract_transport,
    )
    return ExecutionResources(
        model=model,
        provider=provider,
        extract_client=client,
        tokenize=partial(
            tokenize_portuguese, language=portuguese,
            negations=frozenset(settings.negation_terms),
        ),
        convert_pdf=convert_pdf or partial(
            convert_pdf_url, configuration=configuration.pdf
        ),
        looks_like_pdf=looks_like_pdf or partial(
            looks_like_pdf_extract, configuration=configuration.pdf.reflow
        ),
        reflow=reflow_text or partial(reflow, configuration=configuration.pdf.reflow),
        resolver=resolver,
        execution_as_of=(
            application.execution_as_of
            or date.fromisoformat(configuration.live_chain.execution_as_of)
        ),
        max_searches=settings.max_searches,
        max_results=settings.max_results,
        timeout_seconds=settings.search_timeout_seconds,
        max_structured_output_repairs=(
            configuration.operations.max_structured_output_repairs
        ),
        local=settings.engine,
        tavily=settings.tavily,
        domain_extractor=domain_extractor,
        runnable_config={"callbacks": list(application.callbacks)},
        trace=application.trace,
    )


def _load_public_configuration(config_path: object) -> DictConfig:
    """Traduz o parâmetro público para o loader Hydra existente."""
    if config_path is None:
        return load_configuration(RESEARCHER_PROFILE)
    if not isinstance(config_path, (str, Path)):
        raise ValueError("INVALID_CONFIG_PATH")
    path = Path(config_path).expanduser()
    if path.suffix == ".yml":
        raise ValueError("CONFIG_PATH_REQUIRES_YAML")
    if path.is_dir():
        return load_configuration(RESEARCHER_PROFILE, directory=path)
    if path.is_file() and path.suffix == ".yaml":
        return load_configuration(path.stem, directory=path.parent)
    if (
        isinstance(config_path, str)
        and config_path
        and path.name == config_path
        and not path.suffix
        and config_path not in {".", ".."}
    ):
        return load_configuration(config_path)
    raise ValueError("INVALID_CONFIG_PATH")


def compose_resources(
    inputs: _CompositionInputs | None, *, config_path: object,
    max_subtopics: int | None = None,
) -> ExecutionResources:
    """Compõe recursos exclusivamente a partir da fachada Web_Researcher.

    Args:
        inputs: Entrada privada da aplicação ou recursos de teste.
        config_path: Configuração da chamada pública sem entrada privada.
        max_subtopics: Valor neutro opcional da interface de compatibilidade.

    Returns:
        Conjunto imutável de recursos pertencentes à nova instância.

    Raises:
        ValueError: Se o provedor ou as entradas explícitas forem inválidos.
    """
    provided = inputs if isinstance(inputs, _ProvidedResources) else None
    if provided is not None:
        if provided.resources is not None:
            return provided.resources
        if provided.application is None:
            raise ValueError("PROVIDED_APPLICATION_REQUIRED")
        application = provided.application
    else:
        application = (
            inputs if isinstance(inputs, _ApplicationInputs)
            else _ApplicationInputs(_load_public_configuration(config_path))
        )
    configuration = application.configuration
    settings = configuration.gpt_researcher
    if max_subtopics is not None and max_subtopics != settings.max_subtopics:
        raise NotImplementedError("max_subtopics")
    if settings.retriever != "tavily" or settings.scraper != "tavily_extract":
        raise ValueError("UNSUPPORTED_WEB_PROVIDER")
    if provided is not None:
        if provided.model is None or provided.tavily_credential is None:
            raise ValueError("PROVIDED_MODEL_AND_TAVILY_CREDENTIAL_REQUIRED")
        return _compose_execution_resources(
            application,
            model=provided.model,
            tavily_credential=provided.tavily_credential,
            search_transport=provided.search_transport,
            extract_transport=provided.extract_transport,
            resolver=provided.resolver,
            convert_pdf=provided.convert_pdf,
        )
    credential = resolve_tavily_credential(configuration.credentials.search)
    model = create_research_model(
        configuration,
        async_transport=application.model_transport,
        response_observer=application.response_observer,
    )
    return _compose_execution_resources(
        application,
        model=model,
        tavily_credential=credential,
        search_transport=application.search_transport,
        extract_transport=application.extract_transport,
    )
