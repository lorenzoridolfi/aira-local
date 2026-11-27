"""Executável independente de avaliação baseado no GPT Researcher."""

from __future__ import annotations

import asyncio
import logging
import re
from collections.abc import Callable, Sequence
from datetime import date
from functools import partial
from importlib.metadata import version
from pathlib import Path
from string import Formatter
from time import perf_counter
from typing import Any, Literal, Protocol, cast
from uuid import UUID, uuid4

from langchain_core.language_models import BaseChatModel
from langchain_core.messages import BaseMessage
from omegaconf import DictConfig
from omegaconf.errors import OmegaConfBaseException
from openai import RateLimitError
from pydantic import ValidationError

from web_researcher import Web_Researcher

from .cli import (
    RESEARCHER_PROFILE,
    build_parser,
    classify_input_error,
    decode_json_document,
    error_payload,
    load_configuration,
    print_payload,
    project_path,
)
from .domain.models import ParticipantDefinition
from .fixtures.schemas import (
    Issue,
    Stage2Output,
    Stage3Output,
    Stage4Output,
    Stage4Redaction,
    Stage4StructureDraft,
)
from .fixtures.validate import check_stage2
from .fixtures.write_metadata import write as write_stage_metadata
from .gpt_researcher_adapter import (
    GPTResearcherAdapter,
    SourceURLBrowserGet,
    SourceURLRepairError,
    SourceURLResolver,
    SourceURLTransport,
    _ResearcherRuntime,
    declared_source_domains,
    declared_source_urls,
    filter_source_urls,
    normalize_source_domains,
    prepare_fixture_source_urls,
)
from .input_agent import (
    InputInterpretationError,
    Stage2Draft,
    Stage2InputAdapter,
    semantic_input,
)
from .live_chain import ChainModelCallback
from .llm import _stage4_response_sink, create_research_model
from .prompts import (
    INPUT_INTERPRETATION_PROMPT,
    POSTPROCESS_REDACTION_PROMPT,
    POSTPROCESS_STRUCTURING_PROMPT,
    PROMPT_VALIDACAO_INICIAL,
)
from .reporting import (
    ArtifactResearchStageRecorder,
    JsonlTrace,
    LiveBatteryContext,
    RunArtifacts,
    create_run_artifacts,
    existing_artifact_locations,
    failure_artifact_locations,
    input_manifest,
    payload_manifest,
    reserved_artifact_locations,
    write_json,
)
from .researcher_pipeline import (
    GPTReportPostprocessor,
    ResearcherPipeline,
    ResearcherPipelineResult,
    ResearchRunner,
)
from .services.catalog import Catalog, create_agents
from .validacao_inicial import DecisaoValidacao, FalhaValidacao, ValidadorInicial

PROGRAM = "eval_gpt_researcher"
LOGGER = logging.getLogger(__name__)
Origin = Literal["example", "live"]
ConfigLoader = Callable[[], DictConfig]
ModelFactory = Callable[[DictConfig], BaseChatModel]
ResearcherFactory = Callable[
    [DictConfig, JsonlTrace], ResearchRunner
]
_PhaseComplete = Callable[[int, RunArtifacts, Sequence[Issue]], bool]
_STAGES = (1, 2, 3, 4)
_artifact_locations = partial(reserved_artifact_locations, stages=_STAGES)
_load_default_configuration = partial(load_configuration, RESEARCHER_PROFILE)
_failure_artifact_locations = partial(failure_artifact_locations, stages=_STAGES)


def _configure_logging(configuration: DictConfig) -> None:
    """Abre o próximo arquivo de log no destino escolhido pelo Hydra.

    Args:
        configuration: Perfil carregado para a execução.
    """
    settings = configuration.logging
    directory = project_path(settings.directory)
    directory.mkdir(parents=True, exist_ok=True)
    parts = list(Formatter().parse(settings.filename_pattern))
    pattern = re.compile("".join(
        re.escape(prefix) + (r"(?P<sequence>\d+)" if field == "sequence" else "")
        for prefix, field, _, _ in parts
    ))
    sequences = (
        int(match["sequence"]) for path in directory.iterdir()
        if (match := pattern.fullmatch(path.name)) is not None
    )
    path = directory / settings.filename_pattern.format(
        sequence=max(sequences, default=0) + 1
    )
    logging.basicConfig(
        level=settings.level,
        format=settings.format,
        handlers=[
            logging.StreamHandler(),
            logging.FileHandler(
                path, encoding=configuration.artifacts.serialization.encoding
            ),
        ],
        force=True,
    )
    for logger_name in settings.debug_loggers:
        logging.getLogger(logger_name).setLevel(settings.level)


class _Stage4ModelCallback(ChainModelCallback):
    """Vincula o corpo HTTP à chamada observada no trace da etapa 4."""

    run_inline = True

    def __init__(self, trace: JsonlTrace, raw_response_pattern: str) -> None:
        """Vincula os nomes Hydra ao trace do provedor.

        Args:
            trace: Trace da etapa.
            raw_response_pattern: Padrão dos arquivos de corpo bruto.
        """
        super().__init__(trace)
        self.raw_response_pattern = raw_response_pattern

    def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[BaseMessage]],
        *,
        run_id: UUID,
        **kwargs: Any,
    ) -> None:
        """Registra a chamada e vincula seu destino ao contexto do modelo.

        Args:
            serialized: Modelo serializado fornecido pelo callback.
            messages: Mensagens da chamada.
            run_id: Identificador da chamada no trace.
            **kwargs: Metadados recebidos do callback.
        """
        super().on_chat_model_start(serialized, messages, run_id=run_id, **kwargs)

        def persist(body: bytes) -> None:
            """Grava cada corpo recebido, inclusive em novas tentativas HTTP.

            Args:
                body: Bytes do corpo, sem cabeçalhos da requisição ou resposta.
            """
            path = self.trace.path.with_name(
                self.raw_response_pattern.format(
                    trace=self.trace.path.stem, model_run_id=run_id, uuid=uuid4().hex
                )
            )
            with path.open("xb") as stream:
                stream.write(body)
            self.trace.emit(
                "llm_raw_response",
                model_run_id=str(run_id),
                raw_response_path=path.name,
            )

        _stage4_response_sink.set(persist)


class InputAdapter(Protocol):
    """Interface mínima do primeiro agente consumida pelo entrypoint."""

    @property
    def model_name(self) -> str:
        """Retorna o nome público do modelo subjacente."""
        ...

    async def interpret(
        self, case: object, request_id: str, as_of: date
    ) -> Stage2Output:
        """Interpreta o valor JSON integral na etapa 2."""
        ...


InputAdapterFactory = Callable[
    [DictConfig, BaseChatModel, RunArtifacts], InputAdapter
]


class _ResearcherCredentialsError(ValueError):
    """Indica falha ao construir o pesquisador depois do preview."""


def _default_researcher_factory(
    configuration: DictConfig, trace: JsonlTrace | None,
    *,
    researcher_factory: Callable[..., _ResearcherRuntime] = Web_Researcher._from_inputs,
) -> GPTResearcherAdapter:
    """Cria o adaptador real explicitamente selecionado na configuração.

    Args:
        configuration: Configuração exclusiva do programa.
        trace: Trace da execução atual.
        researcher_factory: Compositor privado do motor e suas fronteiras.

    Returns:
        Adaptador GPT Researcher configurado sem fallback.
    """
    callbacks: tuple[ChainModelCallback, ...] = ()
    if trace is not None:
        provider_trace = JsonlTrace(
            trace.path.parent
            / configuration.artifacts.filenames.stage_provider_events_pattern.format(
                stage=3
            ),
            run_id=trace.run_id,
            program=PROGRAM,
            encoding=configuration.artifacts.serialization.encoding,
        )
        callbacks = (ChainModelCallback(provider_trace),)
    return GPTResearcherAdapter(
        configuration,
        trace=trace,
        model_callbacks=callbacks,
        researcher_factory=researcher_factory,
    )


def _default_input_adapter_factory(
    configuration: DictConfig,
    model: BaseChatModel,
    artifacts: RunArtifacts,
) -> InputAdapter:
    """Cria o agente da etapa 2 com observabilidade exclusiva da etapa.

    Args:
        configuration: Configuração exclusiva do programa.
        model: Modelo configurado e compartilhado pela cadeia.
        artifacts: Destinos exclusivos da execução.

    Returns:
        Adaptador atual da etapa 2.
    """
    catalog = Catalog(participants={
        "interpret": ParticipantDefinition(
            id="interpret", description=INPUT_INTERPRETATION_PROMPT,
            role="specialist", tools=(),
        ),
    })
    agents = create_agents(
        catalog, {"interpret": model}, response_schemas={"interpret": Stage2Draft}
    )
    return Stage2InputAdapter(
        agents["interpret"],
        model=model,
        max_structured_output_repairs=(
            configuration.operations.max_structured_output_repairs
        ),
        model_callbacks=(
            ChainModelCallback(
                JsonlTrace(
                    artifacts.stage_provider_events[1],
                    run_id=artifacts.run_id,
                    program=PROGRAM,
                    encoding=artifacts.serialization.encoding,
                )
            ),
        ),
    )


def create_initial_validator(
    configuration: DictConfig, model: BaseChatModel, artifacts: RunArtifacts,
) -> ValidadorInicial:
    """Compõe o validador e seus reparos com o modelo da validação.

    Args:
        configuration: Configuração da execução.
        model: Modelo nativo de validação, com seu observador quando necessário.
        artifacts: Destinos exclusivos da execução.

    Returns:
        Validador inicial com trace da etapa 1.
    """
    catalog = Catalog(participants={
        "validate": ParticipantDefinition(
            id="validate", description=PROMPT_VALIDACAO_INICIAL,
            role="specialist", tools=(),
        ),
    })
    agents = create_agents(
        catalog, {"validate": model}, response_schemas={"validate": DecisaoValidacao},
    )
    return ValidadorInicial(
        agents["validate"],
        modelo=model,
        max_structured_output_repairs=(
            configuration.operations.initial_validation_max_structured_output_repairs
        ),
        callbacks_modelo=(
            ChainModelCallback(
                JsonlTrace(
                    artifacts.stage_provider_events[0],
                    run_id=artifacts.run_id,
                    program=PROGRAM,
                    encoding=artifacts.serialization.encoding,
                )
            ),
        ),
    )


def create_gpt_postprocessor(
    configuration: DictConfig,
    model: BaseChatModel,
    artifacts: RunArtifacts,
    *,
    editorial_model: BaseChatModel | None = None,
    provider_trace: JsonlTrace,
) -> GPTReportPostprocessor:
    """Compõe os especialistas da etapa 4 e vincula sua captura bruta.

    Args:
        configuration: Configuração da execução.
        model: Modelo nativo da estruturação.
        artifacts: Destinos exclusivos da execução.
        editorial_model: Modelo distinto da redação, quando observado por papel.
        provider_trace: Trace exclusivo das chamadas da etapa 4.

    Returns:
        Pós-processador com estruturação, redação e seus reparos.
    """
    descriptions = {
        "postprocess_structuring": POSTPROCESS_STRUCTURING_PROMPT,
        "postprocess_redaction": POSTPROCESS_REDACTION_PROMPT,
    }
    catalog = Catalog(participants={
        participant_id: ParticipantDefinition(
            id=participant_id, description=description, role="specialist", tools=(),
        )
        for participant_id, description in descriptions.items()
    })
    agents = create_agents(
        catalog,
        {
            "postprocess_structuring": model,
            "postprocess_redaction": (
                editorial_model if editorial_model is not None else model
            ),
        },
        response_schemas={
            "postprocess_structuring": Stage4StructureDraft,
            "postprocess_redaction": Stage4Redaction,
        },
    )
    return GPTReportPostprocessor(
        agents["postprocess_structuring"],
        agents["postprocess_redaction"],
        specialist_ids=", ".join(item.id for item in catalog.specialists),
        model=model,
        editorial_model=editorial_model,
        max_structured_output_repairs=configuration.operations.max_structured_output_repairs,
        input_token_limit=configuration.operations.stage4_input_token_limit,
        corrections=configuration.operations.corrections,
        model_callbacks=(
            _Stage4ModelCallback(
                provider_trace, artifacts.configuration.filenames.raw_response_pattern,
            ),
        ),
    )


def _persist_validation_stage(
    decision: DecisaoValidacao,
    *,
    input_path: Path,
    artifacts: RunArtifacts,
    trace: JsonlTrace,
    origin: Origin,
) -> None:
    """Persiste a decisão estruturada como saída observável da etapa 1.

    Args:
        decision: Decisão produzida integralmente pelo LLM configurado.
        input_path: Arquivo JSON externo consumido pela validação.
        artifacts: Destinos exclusivos da execução.
        trace: Trace sanitizado da execução.
        origin: Origem dos artefatos persistidos.
    """
    response_path = artifacts.stage_responses[0]
    write_json(response_path, decision, serialization=artifacts.serialization)
    trace.emit(
        "stage_response_persisted",
        stage="validacao",
        stage_number=1,
        output_ref=input_manifest(response_path),
    )
    write_json(
        artifacts.stage_output(1),
        decision,
        serialization=artifacts.serialization,
    )
    write_stage_metadata(
        artifacts.directory,
        artifacts.run_id,
        1,
        origin,
        case_input=input_path,
        configuration=artifacts.configuration,
    )


def _persist_research_plan_preview(
    decision: Literal["PRE_RESEARCH_READY", "REJECTED"],
    *,
    input_path: Path,
    validation: DecisaoValidacao,
    artifacts: RunArtifacts,
    adapted_request: Stage2Output | None = None,
) -> dict[str, object]:
    """Persiste a decisão e os dados já produzidos antes da pesquisa.

    Args:
        decision: Decisão terminal do checkpoint anterior à pesquisa.
        input_path: Arquivo externo que originou a execução.
        validation: Decisão estruturada da etapa 1.
        artifacts: Destinos exclusivos da execução.
        adapted_request: Adaptação da etapa 2, quando ela foi executada.

    Returns:
        Payload persistido no artefato de preview.
    """
    preview: dict[str, object] = {
        "decision": decision,
        "input": input_manifest(input_path),
        "validation": validation.model_dump(mode="json"),
    }
    if adapted_request is not None:
        preview["adapted_request"] = adapted_request.model_dump(mode="json")
    write_json(
        artifacts.directory / artifacts.configuration.filenames.research_plan_preview,
        preview,
        serialization=artifacts.serialization,
    )
    return preview


async def normalize_evaluation_input(
    case: object,
    configuration: DictConfig,
    *,
    resolver: SourceURLResolver | None = None,
    transport: SourceURLTransport | None = None,
    browser_get: SourceURLBrowserGet | None = None,
    issues: list[Issue] | None = None,
) -> object:
    """Prepara a política de fontes antes de qualquer interpretação por LLM.

    Args:
        case: Entrada JSON decodificada.
        configuration: Configuração da execução.
        resolver: Fronteira DNS opcional do reparo.
        transport: Transporte opcional do cliente de reparo.
        browser_get: Fronteira HTTP opcional do browser de reparo.
        issues: Coletor de avisos de fontes descartadas.

    Returns:
        Entrada com as fontes efetivas, preservando o objeto original.

    Raises:
        ValueError: Se a estrutura ou a política de fontes for inválida.
    """
    if not isinstance(case, dict) or case.get("busca_web") is None:
        return case
    policy = case["busca_web"]
    if not isinstance(policy, dict):
        raise ValueError("busca_web deve ser um objeto ou null.")
    for key in ("sites", "dominios"):
        if policy.get(key) is not None and not isinstance(policy[key], list):
            raise ValueError(f"busca_web.{key} deve ser uma lista ou null.")
    exclusive = policy.get("buscar_apenas_nos_sites_listados")
    if exclusive is not None and not isinstance(exclusive, bool):
        raise ValueError("buscar_apenas_nos_sites_listados deve ser booleano.")
    has_sources = bool(policy.get("sites") or policy.get("dominios"))
    if has_sources and exclusive is None:
        raise ValueError("buscar_apenas_nos_sites_listados é obrigatório com fontes.")

    domains = declared_source_domains(case)
    if domains is not None:
        normalized_domains = normalize_source_domains(
            domains, configuration.source_domains, issues,
        )
        case = {**case, "busca_web": {**policy, "dominios": normalized_domains}}
    prepared = await prepare_fixture_source_urls(
        case,
        source_url_mode=configuration.operations.source_url_mode,
        configuration=configuration.source_urls,
        resolver=resolver,
        transport=transport,
        browser_get=browser_get,
        issues=issues,
    )
    if (
        has_sources and exclusive
        and not declared_source_urls(prepared)
        and not declared_source_domains(prepared)
    ):
        raise ValueError(
            "Nenhum site ou domínio fornecido é utilizável e a busca é exclusiva."
        )
    return prepared


async def prepare_evaluation(
    input_path: Path,
    *,
    case: object,
    request_id: str,
    configuration: DictConfig,
    validador: ValidadorInicial,
    input_adapter: InputAdapter,
    artifacts: RunArtifacts,
    trace: JsonlTrace,
    execution_as_of: date,
    origin: Origin = "live",
    stop_before_research: bool = False,
    _phase_complete: _PhaseComplete | None = None,
    source_url_issues: Sequence[Issue] = (),
) -> Stage2Output | dict[str, object]:
    """Valida e adapta a entrada normalizada para uma pesquisa independente.

    Args:
        input_path: Arquivo de entrada aceito pela fronteira JSON externa.
        case: Valor JSON integral aceito pela fronteira externa.
        request_id: Identificador explícito associado à adaptação.
        configuration: Configuração exclusiva do programa.
        validador: Validador semântico governado pelo LLM configurado.
        input_adapter: Primeiro agente LLM, que interpreta a entrada.
        artifacts: Destinos exclusivos da execução.
        trace: Trace JSONL da execução.
        execution_as_of: Referência temporal explícita da execução.
        origin: Origem dos artefatos persistidos da cadeia.
        stop_before_research: Para depois da adaptação e persiste o preview.
        _phase_complete: Limite interno consultado após cada saída persistida.
        source_url_issues: Avisos registrados na preparação das fontes.

    Returns:
        Stage2 adaptado e persistido ou payload de parada antecipada.

    Raises:
        FalhaValidacao: Se o LLM rejeitar ou não produzir decisão utilizável.
        ValueError: Se a adaptação violar o contrato.
    """
    recorder = ArtifactResearchStageRecorder(artifacts, trace)
    stage_delay_seconds = (
        configuration.operations.stage_delay_seconds if origin == "live" else 0.0
    )
    started_at = perf_counter()
    validacao_iniciada_em = perf_counter()
    validation_case = semantic_input(case)
    trace.emit(
        "validacao_iniciada",
        stage="validacao",
        stage_number=1,
        request_id=request_id,
        input_ref=str(input_path),
        input_size=payload_manifest(validation_case),
        provider="llm",
        model=validador.nome_modelo,
    )
    try:
        decisao_validacao = await validador.validar(validation_case)
    except (Exception, asyncio.CancelledError) as error:
        if isinstance(error, FalhaValidacao):
            raw_decision = error.detalhes.get("decisao")
            if isinstance(raw_decision, dict):
                rejected_decision = DecisaoValidacao.model_validate(raw_decision)
                _persist_validation_stage(
                    rejected_decision,
                    input_path=input_path,
                    artifacts=artifacts,
                    trace=trace,
                    origin=origin,
                )
                if stop_before_research:
                    _persist_research_plan_preview(
                        "REJECTED",
                        input_path=input_path,
                        validation=rejected_decision,
                        artifacts=artifacts,
                    )
        trace.emit(
            "validacao_falhou",
            error_type=type(error).__name__,
            exception_type=type(error).__name__,
            stage="validacao",
            stage_number=1,
            error_stage="validacao",
            request_id=request_id,
            duration_ms=(perf_counter() - validacao_iniciada_em) * 1000,
            validation_status="failed",
        )
        raise
    _persist_validation_stage(
        decisao_validacao,
        input_path=input_path,
        artifacts=artifacts,
        trace=trace,
        origin=origin,
    )
    trace.emit(
        "validacao_concluida",
        stage="validacao",
        stage_number=1,
        request_id=request_id,
        duration_ms=(perf_counter() - validacao_iniciada_em) * 1000,
        output_size=payload_manifest(
            decisao_validacao.model_dump(mode="json")
        ),
        validation_status="valid",
        validation_issues=[],
        veredito=decisao_validacao.veredito,
    )
    if _phase_complete is not None and _phase_complete(1, artifacts, ()):
        return {"completed_phase": 1}
    if stage_delay_seconds > 0:
        LOGGER.info(
            "Stage delay started: from_stage=1 to_stage=2 delay_seconds=%s",
            stage_delay_seconds,
        )
        await asyncio.sleep(stage_delay_seconds)
        LOGGER.info(
            "Stage delay completed: from_stage=1 to_stage=2 delay_seconds=%s",
            stage_delay_seconds,
        )
    trace.emit(
        "input_adaptation_started",
        stage="input_adaptation",
        stage_number=2,
        request_id=request_id,
        input_ref=str(input_path),
        input_size=payload_manifest(validation_case),
        provider="llm",
        model=input_adapter.model_name,
    )
    try:
        stage2 = await input_adapter.interpret(case, request_id, execution_as_of)
        issues = [*source_url_issues, *stage2.quality_issues]
        source_urls = filter_source_urls(declared_source_urls(case) or [], issues)
        source_domains = cast(list[str], declared_source_domains(case) or [])
        exclusive = (
            isinstance(case, dict)
            and isinstance(case.get("busca_web"), dict)
            and case["busca_web"].get("buscar_apenas_nos_sites_listados") is True
        )
        complement = bool(source_urls) and (not exclusive or bool(source_domains))
        stage2 = Stage2Output.model_validate({
            **stage2.model_dump(),
            "source_urls": source_urls,
            "complement_source_urls": complement,
            "source_domains": source_domains,
            "source_domains_mode": (
                ("restrict" if exclusive else "prefer") if source_domains else None
            ),
            "quality_issues": issues,
        })
        stage2_issues = check_stage2(stage2)
        recorder.record_adaptation_response(stage2)
        recorder.record_adapted_request(stage2)
        write_json(
            artifacts.stage_output(2),
            stage2,
            serialization=artifacts.serialization,
        )
        write_stage_metadata(
            artifacts.directory,
            artifacts.run_id,
            2,
            origin,
            case_input=input_path,
            configuration=artifacts.configuration,
        )
    except (Exception, asyncio.CancelledError) as error:
        trace.emit(
            "input_adaptation_failed",
            error_type=type(error).__name__,
            exception_type=type(error).__name__,
            stage="input_adaptation",
            stage_number=2,
            error_stage="input_adaptation",
            request_id=request_id,
            duration_ms=(perf_counter() - started_at) * 1000,
            validation_status="failed",
        )
        raise
    trace.emit(
        "input_adaptation_completed",
        question_ids=[question.id for question in stage2.questions],
        stage="input_adaptation",
        stage_number=2,
        request_id=request_id,
        duration_ms=(perf_counter() - started_at) * 1000,
        output_ref=str(artifacts.adapted_request),
        output_size=payload_manifest(stage2.model_dump(mode="json")),
        validation_status="valid",
        validation_issues=[issue.model_dump(mode="json") for issue in stage2_issues],
    )
    if _phase_complete is not None and _phase_complete(2, artifacts, stage2_issues):
        return {"completed_phase": 2}
    if stop_before_research:
        return _persist_research_plan_preview(
            "PRE_RESEARCH_READY",
            input_path=input_path,
            validation=decisao_validacao,
            adapted_request=stage2,
            artifacts=artifacts,
        )
    return stage2


async def run_evaluation(
    input_path: Path,
    *,
    case: object,
    configuration: DictConfig,
    model: BaseChatModel,
    validador: ValidadorInicial,
    input_adapter: InputAdapter,
    researcher: ResearchRunner | None,
    artifacts: RunArtifacts,
    trace: JsonlTrace,
    execution_as_of: date,
    live_context: LiveBatteryContext | None = None,
    origin: Origin = "live",
    stop_before_research: bool = False,
    researcher_factory: ResearcherFactory | None = None,
    _phase_complete: _PhaseComplete | None = None,
    _request_id: str | None = None,
    source_url_issues: Sequence[Issue] = (),
) -> ResearcherPipelineResult | dict[str, object]:
    """Executa a cadeia GPT Researcher com uma pesquisa por pergunta.

    Args:
        input_path: Arquivo externo consumido pelo fluxo sequencial.
        case: Valor JSON com URLs já preparadas.
        configuration: Configuração exclusiva do programa.
        model: LLM usada no pós-processamento.
        validador: Validador semântico da entrada.
        input_adapter: Agente que adapta a entrada.
        researcher: Executor GPT Researcher já construído, quando fornecido.
        artifacts: Destinos exclusivos da execução.
        trace: Trace JSONL da execução.
        execution_as_of: Referência temporal explícita da execução.
        live_context: Metadados internos de uma bateria live autorizada.
        origin: Origem dos artefatos persistidos da cadeia.
        stop_before_research: Para depois da adaptação e persiste o preview.
        researcher_factory: Fábrica adiada do pesquisador real.
        _phase_complete: Limite interno consultado após cada saída persistida.
        _request_id: Identidade de gravação; a CLI usa o nome do fixture.
        source_url_issues: Avisos da preparação das fontes.

    Returns:
        Resultado validado e persistido ou payload de parada antecipada.

    Raises:
        FalhaValidacao: Se o LLM rejeitar a entrada.
        ValueError: Se pesquisa ou saída violarem o contrato.
    """
    if live_context is not None and live_context.program != PROGRAM:
        raise ValueError("Contexto live pertence a outro programa.")
    started_at = perf_counter()
    request_id = input_path.stem if _request_id is None else _request_id
    stage2 = await prepare_evaluation(
        input_path,
        case=case, request_id=request_id, configuration=configuration,
        validador=validador, input_adapter=input_adapter, artifacts=artifacts,
        trace=trace, execution_as_of=execution_as_of, origin=origin,
        stop_before_research=stop_before_research, _phase_complete=_phase_complete,
        source_url_issues=source_url_issues,
    )
    if isinstance(stage2, dict):
        return stage2
    recorder = ArtifactResearchStageRecorder(artifacts, trace)
    stage_delay_seconds = (
        configuration.operations.stage_delay_seconds if origin == "live" else 0.0
    )
    if researcher is None:
        if researcher_factory is None:
            raise ValueError("Fábrica do pesquisador não foi fornecida.")
        try:
            researcher = researcher_factory(configuration, trace)
        except (OSError, ValueError) as error:
            raise _ResearcherCredentialsError(str(error)) from error
    postprocess_provider_trace = JsonlTrace(
        artifacts.stage_provider_events[3],
        run_id=artifacts.run_id,
        program=PROGRAM,
        encoding=configuration.artifacts.serialization.encoding,
    )
    if stage_delay_seconds > 0:
        LOGGER.info(
            "Stage delay started: from_stage=2 to_stage=3 delay_seconds=%s",
            stage_delay_seconds,
        )
        await asyncio.sleep(stage_delay_seconds)
        LOGGER.info(
            "Stage delay completed: from_stage=2 to_stage=3 delay_seconds=%s",
            stage_delay_seconds,
        )
    postprocessor = create_gpt_postprocessor(
        configuration, model, artifacts, provider_trace=postprocess_provider_trace,
    )

    def persist_research(stage3: Stage3Output, issues: Sequence[Issue]) -> bool:
        """Grava a pesquisa e consulta o ponto interno de parada.

        Args:
            stage3: Resultado finalizado da pesquisa.
            issues: Diagnósticos da pesquisa já calculados pela pipeline.

        Returns:
            True se a execução deve parar antes do pós-processamento.
        """
        write_json(
            artifacts.stage_output(3),
            stage3,
            serialization=artifacts.serialization,
        )
        write_stage_metadata(
            artifacts.directory, artifacts.run_id, 3, origin,
            configuration=artifacts.configuration,
        )
        return _phase_complete is not None and _phase_complete(3, artifacts, issues)

    def publish(stage3: Stage3Output, stage4: Stage4Output) -> None:
        """Publica o relatório depois de materializar o predecessor.

        Args:
            stage3: Pesquisa já persistida no fluxo progressivo.
            stage4: Relatório finalizado pela pipeline.
        """
        if _phase_complete is None:
            persist_research(stage3, ())
        recorder.publish_stage4(stage4, origin)

    pipeline = ResearcherPipeline(
        researcher=researcher,
        postprocessor=postprocessor,
        recorder=recorder,
        default_report_type=configuration.gpt_researcher.report_type,
        trace=trace,
        artifact_filenames=configuration.artifacts.filenames,
        stage_delay_seconds=stage_delay_seconds,
        publish_stage4=publish,
    )
    result: ResearcherPipelineResult | Stage3Output
    if _phase_complete is None:
        result = await pipeline.run(stage2, synthetic=origin == "example")
    else:
        result = await pipeline._run(
            stage2, synthetic=origin == "example", research_complete=persist_research,
        )
        if isinstance(result, Stage3Output):
            return {"completed_phase": 3}
    locations = _artifact_locations(artifacts)
    result = result.model_copy(
        update={"run_id": artifacts.run_id, "artifact_locations": locations}
    )
    write_json(
        artifacts.result,
        result,
        serialization=artifacts.serialization,
    )
    trace.emit(
        "researcher_pipeline_completed",
        quality_status=result.quality_status,
        search_calls=result.search_calls,
        stage="e2e",
        request_id=request_id,
        duration_ms=(perf_counter() - started_at) * 1000,
        output_ref=input_manifest(artifacts.result),
        validation_status=result.quality_status,
        validation_issues=result.validation_issues,
    )
    if _phase_complete is not None:
        _phase_complete(4, artifacts, ())
    return result


def main(
    argv: Sequence[str] | None = None,
    *,
    config_loader: ConfigLoader = _load_default_configuration,
    model_factory: ModelFactory = create_research_model,
    input_adapter_factory: InputAdapterFactory = _default_input_adapter_factory,
    researcher_factory: ResearcherFactory = _default_researcher_factory,
    artifact_root: Path | None = None,
    execution_as_of: date | None = None,
    live_context: LiveBatteryContext | None = None,
    source_url_resolver: SourceURLResolver | None = None,
    source_url_transport: SourceURLTransport | None = None,
    source_url_browser_get: SourceURLBrowserGet | None = None,
    _phase_complete: _PhaseComplete | None = None,
    _request_id: str | None = None,
) -> int:
    """Executa a CLI independente do GPT Researcher.

    Args:
        argv: Argumentos sem o nome do processo.
        config_loader: Carregador injetável da configuração exclusiva.
        model_factory: Fábrica injetável da LLM.
        input_adapter_factory: Fábrica injetável do primeiro agente LLM.
        researcher_factory: Fábrica injetável do pesquisador completo.
        artifact_root: Sobrescrita injetável da raiz configurada no Hydra.
        execution_as_of: Referência temporal injetável da execução.
        live_context: Metadados de uma bateria live previamente autorizada.
        source_url_resolver: Fronteira DNS opcional da preparação de URLs.
        source_url_transport: Transporte HTTP opcional da preparação de URLs.
        source_url_browser_get: Chamada externa do fallback HTTP existente.
        _phase_complete: Checkpoint interno, sem opção correspondente na CLI.
        _request_id: ID explícito do runner interno, não exposto pela CLI.

    Returns:
        Código 0 para conclusão completa ou parcial, 2 para entrada ou
        configuração inválida e 1 para falha operacional.
    """
    parser = build_parser(PROGRAM, "Avalia um JSON completo com GPT Researcher.")
    parser.add_argument(
        "--stop-before-research",
        action="store_true",
        help="Persiste o plano adaptado e encerra antes da pesquisa.",
    )
    try:
        arguments = parser.parse_args(argv)
    except ValueError as error:
        print_payload(error_payload("CLI_USAGE", str(error)))
        return 2
    if live_context is not None and live_context.program != PROGRAM:
        print_payload(
            error_payload(
                "LIVE_BATTERY_INVALID",
                "Contexto live pertence a outro programa.",
            )
        )
        return 2

    try:
        case = decode_json_document(arguments.input.read_bytes())
        input_identity = input_manifest(arguments.input)
    except (OSError, UnicodeDecodeError, ValueError, ValidationError) as error:
        print_payload(
            error_payload(
                classify_input_error(error),
                str(error),
                details={"input": str(arguments.input)},
            )
        )
        return 2

    try:
        configuration = config_loader()
        if argv is None:
            _configure_logging(configuration)
    except (OSError, ValueError, OmegaConfBaseException) as error:
        print_payload(error_payload("CONFIG_INVALID", str(error)))
        return 2

    source_url_issues: list[Issue] = []
    try:
        case = asyncio.run(
            normalize_evaluation_input(
                case, configuration,
                resolver=source_url_resolver,
                transport=source_url_transport,
                browser_get=source_url_browser_get,
                issues=source_url_issues,
            )
        )
    except ValueError as error:
        payload = error_payload(
            "INPUT_SCHEMA_INVALID",
            str(error),
            details={"input": str(arguments.input)},
        )
        if isinstance(error, SourceURLRepairError):
            payload["source_urls"] = error.source_urls
        print_payload(payload)
        return 2

    try:
        artifacts = create_run_artifacts(
            artifact_root or project_path(configuration.artifacts.root_directory),
            program=PROGRAM,
            configuration=configuration.artifacts,
        )
        trace = JsonlTrace(
            artifacts.trace,
            run_id=artifacts.run_id,
            program=PROGRAM,
            encoding=artifacts.serialization.encoding,
        )
        locations = _artifact_locations(artifacts)
        write_json(
            artifacts.manifest,
            {
                "schema_version": 2,
                "package_version": version("pesquisa-web"),
                "program": PROGRAM,
                "run_id": artifacts.run_id,
                "input": input_identity,
                "configuration_limits": {
                    "max_structured_output_repairs": (
                        configuration.operations.max_structured_output_repairs
                    ),
                    "retriever": configuration.gpt_researcher.retriever,
                    "max_results_per_query": (
                        configuration.gpt_researcher.max_results
                    ),
                },
                "artifact_locations": locations,
                "live_battery": (
                    live_context.as_manifest_value()
                    if live_context is not None
                    else None
                ),
            },
            serialization=artifacts.serialization,
        )
    except OSError as error:
        artifact_locations = (
            existing_artifact_locations(artifacts, _STAGES)
            if "artifacts" in locals()
            else {}
        )
        print_payload(
            error_payload(
                "PERSISTENCE_FAILED",
                str(error),
                artifact_locations=artifact_locations,
            )
        )
        return 1

    try:
        model = model_factory(configuration)
        input_adapter = input_adapter_factory(configuration, model, artifacts)
        validador = create_initial_validator(configuration, model, artifacts)
    except (OSError, ValueError) as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "CREDENTIALS_INVALID",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 2

    try:
        try:
            result = asyncio.run(
                run_evaluation(
                    arguments.input,
                    case=case,
                    configuration=configuration,
                    model=model,
                    validador=validador,
                    input_adapter=input_adapter,
                    researcher=None,
                    artifacts=artifacts,
                    trace=trace,
                    execution_as_of=(
                        execution_as_of
                        or date.fromisoformat(
                            configuration.live_chain.execution_as_of
                        )
                    ),
                    live_context=live_context,
                    stop_before_research=arguments.stop_before_research,
                    researcher_factory=researcher_factory,
                    _phase_complete=_phase_complete,
                    _request_id=_request_id,
                    source_url_issues=source_url_issues,
                )
            )
        except RateLimitError as error:
            LOGGER.error("%s: HTTP %d", type(error).__name__, error.status_code)
            raise
    except _ResearcherCredentialsError as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "CREDENTIALS_INVALID",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 2
    except TimeoutError as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "EXECUTION_TIMEOUT",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    except asyncio.CancelledError as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "EXECUTION_CANCELLED",
            "A execução foi cancelada.",
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    except FalhaValidacao as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "VALIDACAO_FALHOU",
            str(error),
            details=error.detalhes,
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    except InputInterpretationError as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "INPUT_INVALID",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 2
    except ValueError as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "QUALITY_VALIDATION_FAILED",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    except (OSError, RuntimeError) as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "PROVIDER_ERROR",
            str(error),
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    except Exception as error:
        trace.emit("run_failed", error_type=type(error).__name__)
        payload = error_payload(
            "INTERNAL_ERROR",
            "Falha interna não classificada.",
            details={"error_type": type(error).__name__},
            artifact_locations=_failure_artifact_locations(artifacts),
        )
        write_json(
            artifacts.result,
            payload,
            serialization=artifacts.serialization,
        )
        print_payload(payload)
        return 1
    print_payload(result)
    if isinstance(result, dict):
        return 0
    return 0
