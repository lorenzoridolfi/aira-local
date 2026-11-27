"""Fachada pública e orquestração da pesquisa local por uma única execução."""

from collections.abc import Callable
from dataclasses import replace
from datetime import date
from typing import Any, Self

from .acquisition import acquire
from .contracts import ReportSource, ReportType, ResearchObserver, Tone
from .planner import plan_queries
from .resources import _CompositionInputs, compose_resources
from .search import SearchBudget, search_group
from .selection import select_chunks
from .sources import (
    Candidate,
    PreparedDocument,
    QueryGroup,
    admit_source_urls,
    project_chunk,
    project_source,
)


class Web_Researcher:
    """Pesquisa web local com superfície pública contratada e recursos privados."""

    def __init__(
        self,
        query: str,
        report_type: str = ReportType.ResearchReport.value,
        report_format: str = "markdown",
        report_source: str = ReportSource.Web.value,
        tone: Tone = Tone.Objective,
        source_urls: list[str] | None = None,
        document_urls: list[str] | None = None,
        complement_source_urls: bool = False,
        query_domains: list[str] | None = None,
        documents=None,
        vector_store=None,
        vector_store_filter=None,
        config_path=None,
        websocket=None,
        agent=None,
        role=None,
        parent_query: str = "",
        subtopics: list | None = None,
        visited_urls: set | None = None,
        verbose: bool = True,
        context=None,
        headers: dict | None = None,
        max_subtopics: int | None = None,
        log_handler=None,
        prompt_family: str | None = None,
        mcp_configs: list[dict] | None = None,
        mcp_max_iterations: int | None = None,
        mcp_strategy: str | None = None,
        research_observer: ResearchObserver | Callable[..., Any] | None = None,
        *,
        query_domains_mode: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
        **kwargs,
    ):
        """Valida a superfície compatível e compõe os recursos privados.

        Args:
            query: Consulta literal da pesquisa.
            report_type: Tipo compatível; somente o padrão é operacional.
            report_format: Formato compatível; somente o padrão é operacional.
            report_source: Origem compatível; somente web é operacional.
            tone: Tom compatível; somente o valor objetivo é operacional.
            source_urls: URLs admitidas antes da composição.
            document_urls: Capacidade excluída; aceita somente None.
            complement_source_urls: Acrescenta busca às URLs fornecidas.
            query_domains: Domínios repassados ao provedor.
            documents: Capacidade excluída; aceita somente None.
            vector_store: Capacidade excluída; aceita somente None.
            vector_store_filter: Capacidade excluída; aceita somente None.
            config_path: Nome, diretório ou arquivo .yaml da configuração Hydra.
            websocket: Capacidade excluída; aceita somente None.
            agent: Capacidade excluída; aceita somente None.
            role: Instrução integrada opcional para o planejador.
            parent_query: Compatibilidade; aceita somente o padrão.
            subtopics: Capacidade excluída; aceita somente None.
            visited_urls: Capacidade excluída; aceita somente None.
            verbose: Sinalizador neutro de compatibilidade.
            context: Capacidade excluída; aceita somente None.
            headers: Capacidade excluída; aceita somente None.
            max_subtopics: Compatibilidade; aceita somente o valor do perfil.
            log_handler: Capacidade excluída; aceita somente None.
            prompt_family: Capacidade excluída; aceita somente None.
            mcp_configs: Capacidade excluída; aceita somente None.
            mcp_max_iterations: Capacidade excluída; aceita somente None.
            mcp_strategy: Capacidade excluída; aceita somente None.
            research_observer: Capacidade excluída; aceita somente None.
            query_domains_mode: Modo restritivo ou preferencial dos domínios.
            start_date: Limite inicial absoluto para Search.
            end_date: Limite final absoluto para Search.
            **kwargs: Não há extensões públicas adicionais.

        Raises:
            NotImplementedError: Se um parâmetro pedir uma capacidade excluída.
            TypeError: Se houver kwargs desconhecidos ou tipos inválidos.
        """
        if kwargs:
            raise TypeError("Unsupported Web_Researcher keyword arguments.")
        neutral = {
            "report_type": (report_type, ReportType.ResearchReport.value),
            "report_format": (report_format, "markdown"),
            "report_source": (report_source, ReportSource.Web.value),
            "tone": (tone, Tone.Objective),
            "parent_query": (parent_query, ""),
        }
        excluded = {
            "document_urls": document_urls, "documents": documents,
            "vector_store": vector_store, "vector_store_filter": vector_store_filter,
            "websocket": websocket, "agent": agent, "subtopics": subtopics,
            "visited_urls": visited_urls, "context": context, "headers": headers,
            "log_handler": log_handler, "prompt_family": prompt_family,
            "mcp_configs": mcp_configs, "mcp_max_iterations": mcp_max_iterations,
            "mcp_strategy": mcp_strategy, "research_observer": research_observer,
        }
        for name, (value, default) in neutral.items():
            if value is not None and value != default:
                raise NotImplementedError(name)
        for name, value in excluded.items():
            if value is not None:
                raise NotImplementedError(name)
        if verbose is not None and not isinstance(verbose, bool):
            raise TypeError("verbose must be bool or None.")
        self._initialize(
            None, query=query, source_urls=source_urls,
            complement_source_urls=complement_source_urls,
            query_domains=query_domains, role=role, config_path=config_path,
            max_subtopics=max_subtopics,
            query_domains_mode=query_domains_mode,
            start_date=start_date, end_date=end_date,
        )

    @classmethod
    def _from_inputs(
        cls, inputs: _CompositionInputs, *, query: str,
        source_urls: list[str] | None = None,
        complement_source_urls: bool = False,
        query_domains: list[str] | None = None,
        role: str | None = None,
        query_domains_mode: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> Self:
        """Converge a entrada privada para o inicializador da fachada."""
        instance = cls.__new__(cls)
        instance._initialize(
            inputs, query=query, source_urls=source_urls,
            complement_source_urls=complement_source_urls,
            query_domains=query_domains, role=role, config_path=None,
            query_domains_mode=query_domains_mode,
            start_date=start_date, end_date=end_date,
        )
        return instance

    def _initialize(
        self, inputs: _CompositionInputs | None, *, query: str,
        source_urls: list[str] | None, complement_source_urls: bool,
        query_domains: list[str] | None, role: str | None, config_path: object,
        max_subtopics: int | None = None,
        query_domains_mode: str | None = None,
        start_date: date | None = None,
        end_date: date | None = None,
    ) -> None:
        """Admite entradas e retém somente recursos e estado da pesquisa."""
        if not isinstance(query, str) or not query.strip():
            raise ValueError("query must be a nonempty string.")
        if role is not None and not isinstance(role, str):
            raise TypeError("role must be str or None.")
        if not isinstance(complement_source_urls, bool):
            raise TypeError("complement_source_urls must be bool.")
        self._supplied = admit_source_urls(source_urls)
        self._query = query
        self._role = role
        self._complement = complement_source_urls
        self._domains = tuple(query_domains or ())
        if query_domains_mode not in (None, "restrict", "prefer"):
            raise ValueError("Modo de domínios desconhecido.")
        if not self._domains and query_domains_mode is not None:
            raise ValueError("Modo de domínios exige uma lista de domínios.")
        self._domains_mode = query_domains_mode or (
            "restrict" if self._domains else None
        )
        self._start_date = start_date
        self._end_date = end_date
        self._resources = compose_resources(
            inputs, config_path=config_path, max_subtopics=max_subtopics
        )
        self._budget = SearchBudget(self._resources.max_searches)
        self._state = "new"
        self._context: list[dict[str, Any]] = []
        self._sources: list[dict[str, Any]] = []

    async def conduct_research(
        self, on_progress=None
    ) -> dict[str, list[dict[str, Any]]]:
        """Executa uma vez e publica somente após sucesso integral.

        Args:
            on_progress: Somente None é suportado.

        Returns:
            Contexto selecionado e fontes canônicas completas.

        Raises:
            RuntimeError: Se a instância já iniciou uma execução.
            NotImplementedError: Se houver callback público de progresso.
        """
        if on_progress is not None:
            raise NotImplementedError("on_progress")
        if self._state != "new":
            raise RuntimeError("RESEARCH_ALREADY_STARTED")
        self._state = "running"
        try:
            async with self._resources.extract_client:
                context, sources = await self._research()
        except BaseException:
            self._state = "failed"
            raise
        self._context, self._sources = context, sources
        self._state = "succeeded"
        return {"context": self._context, "sources": self._sources}

    async def _research(self) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        """Coordena grupos, primeira propriedade global e aquisição única."""
        groups: list[QueryGroup] = []
        owners: dict[str, Candidate] = {}

        def own(candidates: tuple[Candidate, ...]) -> None:
            """Atribui somente candidatos ainda sem proprietário."""
            for candidate in candidates:
                if candidate.key not in owners:
                    owners[candidate.key] = replace(
                        candidate, discovery_index=len(owners)
                    )

        async def search(
            group: QueryGroup, *, fatal: bool
        ) -> tuple[Candidate, ...]:
            """Executa a busca aplicando a política de falha da etapa."""
            outcome = await search_group(
                group, provider=self._resources.provider, budget=self._budget,
                max_results=self._resources.max_results, query_domains=self._domains,
                query_domains_mode=self._domains_mode,
                start_date=self._start_date, end_date=self._end_date,
                domain_extractor=self._resources.domain_extractor,
                trace=self._resources.trace,
            )
            if outcome.error is not None and fatal:
                raise outcome.error
            own(outcome.candidates)
            return outcome.candidates

        if not self._supplied or self._complement:
            initial = QueryGroup(0, self._query, "initial")
            groups.append(initial)
            candidates = await search(initial, fatal=True)
            queries = await plan_queries(
                self._query, role=self._role, candidates=candidates,
                resources=self._resources,
            )
            for query in queries:
                group = QueryGroup(len(groups), query, "planned")
                groups.append(group)
                await search(group, fatal=False)
            repeated = QueryGroup(len(groups), self._query, "literal_repeat")
            groups.append(repeated)
            await search(repeated, fatal=False)
        if self._supplied:
            supplied = QueryGroup(len(groups), self._query, "supplied")
            groups.append(supplied)
            own(tuple(
                Candidate(key, url, supplied.ordinal, index)
                for index, (url, key) in enumerate(self._supplied)
            ))
        documents: list[PreparedDocument] = []
        for candidate in owners.values():
            document = await acquire(candidate, resources=self._resources)
            if document is not None:
                documents.append(document)
        context: list[dict[str, Any]] = []
        for group in groups:
            selected = select_chunks(
                group.query,
                [
                    doc
                    for doc in documents
                    if doc.candidate.group_ordinal == group.ordinal
                ],
                tokenize=self._resources.tokenize,
                config=self._resources.local,
            )
            context.extend(
                project_chunk(chunk, owners[chunk.key]) for chunk in selected
            )
        return context, [project_source(document) for document in documents]

    def get_research_context(self) -> list[dict[str, Any]]:
        """Retorna o contexto publicado, vazio antes do sucesso."""
        return self._context

    def get_research_sources(self) -> list[dict[str, Any]]:
        """Retorna todas as fontes utilizáveis, inclusive não selecionadas."""
        return self._sources

    def usage(self) -> int:
        """Retorna tentativas Search reais, inclusive as que falharam."""
        return self._budget.calls
