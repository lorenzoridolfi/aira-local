"""Contratos locais da fachada e dos recursos de execução."""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from enum import Enum
from typing import Any, Protocol

import httpx
from langchain_core.language_models import BaseChatModel
from langchain_core.runnables import RunnableConfig
from omegaconf import DictConfig
from tldextract import TLDExtract

from pesquisa_web.search_provider import SearchProvider, TraceSink

from .safe_download import DNSResolver


class ReportType(Enum):
    """Valor de relatório necessário ao default público compatível."""

    ResearchReport = "research_report"


class ReportSource(Enum):
    """Origem necessária ao contrato público web."""

    Web = "web"


class Tone(Enum):
    """Valor do default público preservado da interface de referência."""

    Objective = "Objective (impartial and unbiased presentation of facts and findings)"


class ResearchObserver(Protocol):
    """Forma da anotação pública, sem implementar observabilidade upstream."""

    def on_event(self, event: str, **fields: Any) -> Any:
        """Recebe um evento conforme a assinatura de compatibilidade."""
        ...


class PDFConverter(Protocol):
    """Conversor existente, responsável pelo próprio download."""

    def __call__(self, url: str, *, timeout_seconds: float) -> str | None:
        """Converte o endereço admitido para Markdown."""
        ...


@dataclass(frozen=True)
class ExecutionResources:
    """Recursos da mesma instância, construídos somente pela composição privada."""

    model: BaseChatModel = field(repr=False)
    provider: SearchProvider = field(repr=False)
    extract_client: httpx.AsyncClient = field(repr=False)
    tokenize: Callable[[str], list[str]] = field(repr=False)
    convert_pdf: PDFConverter = field(repr=False)
    looks_like_pdf: Callable[[str], bool] = field(repr=False)
    reflow: Callable[[str], str] = field(repr=False)
    resolver: DNSResolver = field(repr=False)
    execution_as_of: date
    max_searches: int
    max_results: int
    timeout_seconds: float
    max_structured_output_repairs: int
    local: DictConfig
    tavily: DictConfig
    domain_extractor: TLDExtract = field(repr=False)
    runnable_config: RunnableConfig | None = field(default=None, repr=False)
    trace: TraceSink | None = field(default=None, repr=False)
