"""Composição do motor real e dos clientes do ambiente da Lambda."""

import asyncio
import json
import os
from collections.abc import Mapping, Sequence
from contextlib import AbstractAsyncContextManager
from datetime import date
from functools import partial
from pathlib import Path
from time import monotonic, sleep
from typing import Literal
from urllib.error import HTTPError, URLError

import boto3
import httpx
from cryptography.fernet import Fernet
from hydra.utils import get_class
from langchain_core.language_models import BaseChatModel
from omegaconf import DictConfig

from pesquisa_web import eval_gpt_researcher as app
from pesquisa_web.cli import load_configuration, project_path
from pesquisa_web.credentials import resolve_tavily_credential
from pesquisa_web.fixtures.schemas import (
    DroppedClaim,
    EvidenceItem,
    Issue,
    ResearchRun,
    Stage2Output,
    Stage4Output,
)
from pesquisa_web.gpt_researcher_adapter import (
    GPTResearcherAdapter,
    SourceURLBrowserGet,
    SourceURLResolver,
    SourceURLTransport,
)
from pesquisa_web.llm import create_research_model
from pesquisa_web.pdf_converter import convert_pdf_url
from pesquisa_web.reporting import JsonlTrace, RunArtifacts, create_run_artifacts
from pesquisa_web.researcher_pipeline import close_stage3, postprocess_stage4
from pesquisa_web.search_provider import (
    HttpTransport,
    TavilyHttpTransport,
    TransportResponse,
)
from web_researcher.researcher import Web_Researcher
from web_researcher.resources import _ApplicationInputs, _ProvidedResources
from web_researcher.safe_download import DNSResolver, resolve_addresses

from .repository import ContractError, DefinitiveError
from .usage import Usage


def profile() -> DictConfig:
    """Compõe o perfil corporativo pelo carregador compartilhado."""
    return load_configuration("web_search", directory=project_path("config/aws"))


def secret(name: str) -> dict[str, str]:
    """Lê o objeto JSON de um segredo por meio do cliente do ambiente."""
    return json.loads(boto3.client("secretsmanager").get_secret_value(
        SecretId=name,
    )["SecretString"])


def prepare_vault(configuration: DictConfig) -> None:
    """Materializa apenas cofre cifrado e chave com permissões restritas."""
    key_path = Path(configuration.credentials.llm.key_path)
    vault_path = Path(configuration.credentials.llm.vault_path)
    if key_path.is_file() and vault_path.is_file():
        return
    values = secret(configuration.service.provider_secret)
    fields = {*configuration.credentials.llm.fields.values(),
              *configuration.credentials.search.fields.values()}
    plaintext = "\n".join(f"{field}={json.dumps(values[field])}" for field in fields)
    key = Fernet.generate_key()
    for path, content in (
        (key_path, key), (vault_path, Fernet(key).encrypt(plaintext.encode())),
    ):
        path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "wb") as file:
            file.write(content)


class ResearchDeadline:
    """Orçamento monotônico compartilhado pelas chamadas de uma pergunta."""

    def __init__(self, configuration: DictConfig, remaining_seconds: float) -> None:
        """Reserva tempo para a gravação e o callback."""
        self.initial = configuration.initial_seconds
        self.deadline = monotonic() + min(
            configuration.budget_seconds, remaining_seconds - configuration.reserve_seconds,
        )

    def timeout(self, requested: float) -> float:
        """Limita cada chamada ao saldo da invocação."""
        remaining = self.deadline - monotonic()
        if remaining <= 0:
            raise httpx.TimeoutException("ResearchDeadlineExceeded")
        return min(requested, remaining)

    def retry(self, delay: float) -> bool:
        """Indica se ainda cabe uma espera e uma nova tentativa."""
        return monotonic() + delay < self.deadline


class ResearchTransport(httpx.AsyncBaseTransport):
    """Repete apenas a requisição HTTP transitória, não a pergunta."""

    def __init__(self, deadline: ResearchDeadline) -> None:
        """Usa o transporte nativo com um orçamento compartilhado."""
        self.deadline = deadline
        self.transport = httpx.AsyncHTTPTransport(retries=0, trust_env=False)

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        """Aplica backoff a timeout, 429 e 5xx e retorna o último resultado."""
        body = await request.aread()
        delay = self.deadline.initial
        while True:
            timeout = {
                key: self.deadline.timeout(value if value is not None else float("inf"))
                for key, value in request.extensions["timeout"].items()
            }
            attempt = httpx.Request(
                request.method, request.url, headers=request.headers, content=body,
                extensions={**request.extensions, "timeout": timeout},
            )
            try:
                response = await self.transport.handle_async_request(attempt)
            except httpx.TimeoutException:
                if not self.deadline.retry(delay):
                    raise
            else:
                if not (response.status_code == 429 or response.status_code >= 500):
                    return response
                if not self.deadline.retry(delay):
                    return response
                await response.aclose()
            await asyncio.sleep(delay)
            delay *= 2

    async def aclose(self) -> None:
        """Fecha as conexões pertencentes ao transporte."""
        await self.transport.aclose()


class ResearchSearch:
    """Aplica o mesmo prazo ao transporte síncrono de busca Tavily."""

    def __init__(self, deadline: ResearchDeadline) -> None:
        """Preserva o transporte de busca já usado pelo motor."""
        self.deadline = deadline
        self.transport = TavilyHttpTransport()

    def __call__(
        self, url: str, *, body: bytes, headers: Mapping[str, str], timeout: float,
    ) -> TransportResponse:
        """Retenta somente falhas transitórias da chamada corrente."""
        delay = self.deadline.initial
        while True:
            try:
                response = self.transport(
                    url, body=body, headers=headers, timeout=self.deadline.timeout(timeout),
                )
            except HTTPError as error:
                if error.code != 429 and error.code < 500:
                    raise
                if not self.deadline.retry(delay):
                    raise
                error.close()
            except (TimeoutError, URLError):
                if not self.deadline.retry(delay):
                    raise
            else:
                return response
            sleep(delay)
            delay *= 2


class Transports:
    """Fornece as fronteiras externas da composição de uma invocação."""

    def __init__(
        self, configuration: DictConfig, remaining_seconds: float,
        request_id: str, stage: int, question_id: str | None = None,
    ) -> None:
        """Preserva o orçamento e os retries da pesquisa de produção."""
        self.configuration = configuration
        self.request_id = request_id
        self.stage = stage
        self.question_id = question_id
        self.remaining_seconds = remaining_seconds
        self.deadline = (
            ResearchDeadline(configuration.service.retry, remaining_seconds)
            if stage == 3 else None
        )
        self._clients: list[ResearchTransport] = []
        if stage == 3:
            configuration.model.max_retries = configuration.service.retry.sdk_max_retries

    async def __aenter__(self) -> "Transports":
        """Abre o escopo dos transportes."""
        return self

    async def __aexit__(self, *_exception: object) -> None:
        """Fecha os transportes de pesquisa criados neste escopo."""
        for client in self._clients:
            await client.aclose()

    def llm(self) -> httpx.AsyncBaseTransport | None:
        """Usa o transporte nativo, com retry limitado na pesquisa."""
        if self.deadline is None:
            return None
        transport = ResearchTransport(self.deadline)
        self._clients.append(transport)
        return transport

    def search(self) -> HttpTransport:
        """Fornece o transporte de busca de produção."""
        assert self.deadline is not None
        return ResearchSearch(self.deadline)

    def extract(self) -> httpx.AsyncBaseTransport | None:
        """Fornece um transporte HTTP separado para extrações."""
        return self.llm()

    def pdf(self) -> httpx.BaseTransport | None:
        """Mantém o cliente PDF nativo."""
        return None

    def pdf_dns(self) -> DNSResolver:
        """Mantém o resolvedor de endereços da aquisição."""
        return resolve_addresses

    def source_dns(self) -> SourceURLResolver | None:
        """Mantém a resolução nativa para URLs de entrada."""
        return None

    def source_http(self) -> SourceURLTransport | None:
        """Mantém o cliente HTTP nativo para URLs de entrada."""
        return None

    def source_browser(self) -> SourceURLBrowserGet | None:
        """Mantém a última tentativa HTTP existente."""
        return None

    def prepare_date(self, as_of: date) -> date:
        """Mantém a data do pedido em produção."""
        return as_of

    def phase_complete(
        self, stage: int, artifacts: RunArtifacts, issues: Sequence[Issue],
    ) -> bool:
        """Não interrompe as etapas de preparação."""
        return False

    def research_timeout(self) -> AbstractAsyncContextManager[asyncio.Timeout]:
        """Aplica o prazo monotônico da pesquisa."""
        assert self.deadline is not None
        return asyncio.timeout(self.deadline.timeout(self.remaining_seconds))


class Motor:
    """Executa as mesmas unidades de pesquisa usadas pela CLI sequencial."""

    def __init__(self, configuration: DictConfig, remaining_seconds: float) -> None:
        """Recebe a configuração da invocação e seu tempo restante."""
        self.configuration = configuration
        self.remaining_seconds = remaining_seconds
        self.usage = Usage()
        self.trace_runs: list[tuple[RunArtifacts, str, str, str | None, int]] = []

    def artifacts(
        self, request_id: str, role: str, stage: int, question_id: str | None = None,
    ) -> tuple[RunArtifacts, JsonlTrace]:
        """Cria os destinos e registra sua identidade para o finally da Lambda.

        Args:
            request_id: Identidade persistida do pedido.
            role: Papel da invocação.
            stage: Etapa inicial da invocação.
            question_id: Identidade da pergunta, quando aplicável.

        Returns:
            Destinos e trace originais do motor.
        """
        config = self.configuration.artifacts
        artifacts = create_run_artifacts(
            Path(config.root_directory), program=app.PROGRAM, configuration=config,
        )
        self.trace_runs.append((artifacts, request_id, role, question_id, stage))
        return artifacts, JsonlTrace(
            artifacts.trace, run_id=artifacts.run_id, program=artifacts.program,
            encoding=artifacts.serialization.encoding,
        )

    def transports(
        self, request_id: str, stage: int, question_id: str | None = None,
    ) -> Transports:
        """Seleciona somente a fonte dos transportes pelo perfil Hydra."""
        target = self.configuration.service.transports_class
        factory = Transports if target is None else get_class(target)
        return factory(
            self.configuration, self.remaining_seconds, request_id, stage, question_id,
        )

    def model(
        self, operation: str, transports: Transports, configuration: DictConfig,
    ) -> BaseChatModel:
        """Compõe o modelo nativo e seu observador de respostas."""
        return create_research_model(
            configuration, async_transport=transports.llm(),
            response_observer=self.usage.observer(
                operation, configuration.model.name,
            ),
        )

    async def prepare(self, raw: str, request_id: str, as_of: date) -> Stage2Output:
        """Normaliza, valida e adapta a entrada na ordem original."""
        case = json.loads(raw)
        if not isinstance(case, dict) or not case.get("perguntas"):
            raise ContractError("NoQuestions")
        prepare_vault(self.configuration)
        async with self.transports(request_id, 1) as ports:
            artifacts, trace = self.artifacts(request_id, "prepare", 1)
            input_path = artifacts.directory / self.configuration.service.invocation_input_filename
            input_path.write_text(raw, encoding=artifacts.serialization.encoding)
            source_url_issues: list[Issue] = []
            try:
                normalized = await app.normalize_evaluation_input(
                    case, self.configuration,
                    resolver=ports.source_dns(), transport=ports.source_http(),
                    browser_get=ports.source_browser(),
                    issues=source_url_issues,
                )
            except ValueError as error:
                raise ContractError(str(error)) from error
            result = await app.prepare_evaluation(
                input_path, case=normalized, request_id=request_id,
                configuration=self.configuration,
                validador=app.create_initial_validator(
                    self.configuration,
                    self.model("squad_web_search_validate", ports, self.configuration),
                    artifacts,
                ),
                input_adapter=app._default_input_adapter_factory(
                    self.configuration,
                    self.model("squad_web_search_adapt", ports, self.configuration),
                    artifacts,
                ),
                artifacts=artifacts, trace=trace, execution_as_of=ports.prepare_date(as_of),
                _phase_complete=ports.phase_complete,
                source_url_issues=source_url_issues,
            )
            if not isinstance(result, Stage2Output) or not result.questions:
                raise ContractError("NoQuestions")
            return result

    async def research(
        self, stage2: Stage2Output, question_id: str, position: int,
    ) -> tuple[ResearchRun, list[EvidenceItem], float]:
        """Pesquisa uma única pergunta com prazo e transporte por chamada."""
        prepare_vault(self.configuration)
        _, trace = self.artifacts(stage2.request_id, "research", 3, question_id)
        async with self.transports(stage2.request_id, 3, question_id) as ports:
            def engine(
                application: _ApplicationInputs, *, query: str,
                source_urls: list[str], complement_source_urls: bool, role: str,
                query_domains: list[str], query_domains_mode: str | None,
                start_date: date | None, end_date: date | None,
            ) -> Web_Researcher:
                """Compõe o motor nativo com os transportes escolhidos."""
                config = application.configuration
                resources = _ProvidedResources(
                    application=application,
                    model=self.model("squad_web_search_plan", ports, config),
                    tavily_credential=resolve_tavily_credential(config.credentials.search),
                    search_transport=ports.search(), extract_transport=ports.extract(),
                    resolver=ports.pdf_dns(),
                    convert_pdf=partial(
                        convert_pdf_url, configuration=config.pdf, transport=ports.pdf(),
                    ),
                )
                return Web_Researcher._from_inputs(
                    resources, query=query, role=role, source_urls=source_urls,
                    complement_source_urls=complement_source_urls,
                    query_domains=query_domains, query_domains_mode=query_domains_mode,
                    start_date=start_date, end_date=end_date,
                )

            try:
                async with ports.research_timeout():
                    return await app._default_researcher_factory(
                        self.configuration, trace=trace, researcher_factory=engine,
                    ).research_question(stage2, question_id, position)
            except TimeoutError as error:
                raise DefinitiveError("ResearchDeadlineExceeded") from error

    async def finalize(
        self, stage2: Stage2Output,
        results: Sequence[tuple[ResearchRun, list[EvidenceItem]]],
    ) -> tuple[
        Stage4Output, Literal["partial", "completed"],
        dict[str, list[Issue] | list[DroppedClaim]],
    ]:
        """Monta a etapa 3 e devolve a etapa 4 com a qualidade do motor.

        Args:
            stage2: Pedido adaptado.
            results: Resultados das perguntas em ordem.

        Returns:
            Relatório final, qualidade e listas separadas de avisos e descartes.
        """
        prepare_vault(self.configuration)
        async with self.transports(stage2.request_id, 4) as ports:
            artifacts, _ = self.artifacts(stage2.request_id, "finalize", 4)
            stage3, issues = close_stage3(
                stage2, GPTResearcherAdapter.aggregate_research(stage2, results),
            )
            processor = app.create_gpt_postprocessor(
                self.configuration,
                self.model("squad_web_search_structure", ports, self.configuration),
                artifacts,
                editorial_model=self.model("squad_web_search_redact", ports, self.configuration),
                provider_trace=JsonlTrace(
                    artifacts.stage_provider_events[3], run_id=artifacts.run_id,
                    program=artifacts.program, encoding=artifacts.serialization.encoding,
                ),
            )
            stage4, issues, quality, drops = await postprocess_stage4(stage3, processor, issues)
            return stage4, quality, {"issues": issues, "drops": drops}
