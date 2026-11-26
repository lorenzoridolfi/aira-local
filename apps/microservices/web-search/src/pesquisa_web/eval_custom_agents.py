"""Executável independente de agentes customizados com busca configurável."""

from __future__ import annotations

import asyncio
from collections.abc import Callable, Mapping, Sequence
from datetime import date
from functools import partial
from importlib.metadata import version
from pathlib import Path
from time import perf_counter
from typing import Literal

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.language_models import BaseChatModel
from omegaconf import DictConfig
from omegaconf.errors import OmegaConfBaseException
from pydantic import ValidationError

from .cli import (
    CUSTOM_AGENTS_PROFILE,
    build_parser,
    classify_input_error,
    decode_json_document,
    error_payload,
    load_configuration,
    print_payload,
    project_path,
)
from .contracts import Evaluation, Preparation, ResearchPlan
from .domain.models import ParticipantDefinition
from .fixtures.schemas import DroppedClaim, Stage2Output, Stage3Output, Stage4Output
from .fixtures.write_metadata import write as write_stage_metadata
from .graph import ResearchDependencies, SearchClient, research_web
from .input_agent import InputInterpretationError, Stage2Draft, Stage2InputAdapter
from .live_chain import ChainModelCallback
from .llm import create_research_model
from .nodes import invoke_structured
from .prompts import (
    CONSOLIDATOR_PROMPT,
    EVALUATOR_PROMPT,
    INPUT_INTERPRETATION_PROMPT,
    PLANNER_PROMPT,
    PREPARATION_PROMPT,
    SYNTHESIZER_PROMPT,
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
    PostprocessDraft,
    ResearcherPipeline,
    ResearcherPipelineResult,
)
from .search_adapters import create_search_client
from .services.catalog import Agent, Catalog, create_agents

PROGRAM: Literal["eval_custom_agents"] = "eval_custom_agents"
_STAGES = (2, 3, 4)
_artifact_locations = partial(reserved_artifact_locations, stages=_STAGES)
_load_default_configuration = partial(load_configuration, CUSTOM_AGENTS_PROFILE)
_failure_artifact_locations = partial(failure_artifact_locations, stages=_STAGES)
Origin = Literal["example", "live"]
ConfigLoader = Callable[[], DictConfig]
ModelFactory = Callable[
    [DictConfig], BaseChatModel,
]
SearchFactory = Callable[
    [DictConfig, JsonlTrace], SearchClient
]
InputAdapterFactory = Callable[
    [DictConfig, JsonlTrace], Stage2InputAdapter
]


class _GraphResearcher:
    """Adapta a pesquisa hierárquica do grafo à fronteira da pipeline."""

    def __init__(
        self,
        agents: Mapping[str, Agent],
        models: Mapping[str, BaseChatModel],
        search: SearchClient,
        configuration: DictConfig,
        trace: JsonlTrace,
        model_callbacks: Sequence[BaseCallbackHandler],
    ) -> None:
        """Inicializa as dependências explícitas do grafo.

        Args:
            agents: Agentes compilados por papel.
            models: Modelos dos agentes para telemetria.
            search: Cliente do provedor de busca configurado.
            configuration: Configuração exclusiva do programa.
            trace: Trace sanitizado da execução.
            model_callbacks: Observadores das chamadas da etapa 3.
        """
        self._agents = agents
        self._models = models
        self._search = search
        self._configuration = configuration
        self._trace = trace
        self._model_callbacks = tuple(model_callbacks)

    async def research(
        self,
        stage2: Stage2Output,
        *,
        report_type: str | None = None,
    ) -> dict[str, object]:
        """Executa o grafo de pesquisa hierárquica para a adaptação.

        Args:
            stage2: Adaptação estruturada consumida pela pesquisa.
            report_type: Tipo opcional de relatório ignorado pelo grafo.

        Returns:
            Rascunho com a chamada integrada e as fontes da pesquisa.
        """
        return await research_web(
            stage2,
            dependencies=ResearchDependencies(
                agents=self._agents,
                models=self._models,
                search=self._search,
                trace=self._trace,
                max_structured_output_repairs=(
                    self._configuration.operations.max_structured_output_repairs
                ),
                model_callbacks=self._model_callbacks,
            ),
            config=self._configuration,
        )


class _SynthesisPostprocessor:
    """Executa o agente de síntese recebido na fronteira da pipeline."""

    def __init__(
        self,
        agent: Agent,
        *,
        model: BaseChatModel,
        max_structured_output_repairs: int,
        model_callbacks: Sequence[BaseCallbackHandler],
    ) -> None:
        """Inicializa as dependências explícitas da etapa 4.

        Args:
            agent: Agente de síntese compilado pelo catálogo Crew.
            model: Modelo do agente usado pela telemetria.
            max_structured_output_repairs: Reparos de saída estruturada.
            model_callbacks: Observadores das chamadas da etapa 4.
        """
        self._agent = agent
        self._model = model
        self._max_structured_output_repairs = max_structured_output_repairs
        self._model_callbacks = tuple(model_callbacks)

    async def process(
        self, stage3: Stage3Output
    ) -> tuple[PostprocessDraft, list[DroppedClaim]]:
        """Organiza o resultado da pesquisa no rascunho da etapa 4.

        Args:
            stage3: Chamada integrada, relatório e fontes da pesquisa.

        Returns:
            Rascunho tipado e lista vazia de descartes: a degradação por
            claim é exclusiva da cadeia GPT Researcher.
        """
        payload = {
            "request": stage3.request.model_dump(
                mode="json", exclude={"quality_issues", "request_id"}
            ),
            "reports": [
                {
                    "research_id": research.id,
                    "question_ids": research.question_ids,
                    "report": research.report,
                }
                for research in stage3.researches
            ],
            "sources": [
                {"title": item.title, "url": item.reference}
                for item in stage3.evidence
                if item.reference is not None
            ],
        }
        draft = await invoke_structured(
            self._agent,
            model=self._model,
            payload=payload,
            schema=PostprocessDraft,
            max_structured_output_repairs=self._max_structured_output_repairs,
            config=(
                {"callbacks": list(self._model_callbacks)}
                if self._model_callbacks
                else None
            ),
        )
        return draft, []


def _default_input_adapter_factory(
    configuration: DictConfig,
    trace: JsonlTrace,
) -> Stage2InputAdapter:
    """Cria o primeiro agente LLM, que interpreta a entrada integral.

    Args:
        configuration: Configuração exclusiva do programa.
        trace: Eventos LLM da etapa 2.

    Returns:
        Adaptador da etapa 2 sobre o modelo de chat do programa.
    """
    model = create_research_model(configuration)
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
        model_callbacks=(ChainModelCallback(trace),),
    )


def _default_search_factory(
    configuration: DictConfig,
    trace: JsonlTrace,
) -> SearchClient:
    """Cria somente o cliente de busca selecionado na configuração.

    Args:
        configuration: Configuração exclusiva do programa.
        trace: Eventos de busca compartilhados da etapa 3.

    Returns:
        Cliente Serper ou Bright Data compatível com o grafo.
    """
    return create_search_client(configuration, trace=trace)


async def run_evaluation(
    input_path: Path,
    *,
    case: object,
    configuration: DictConfig,
    input_adapter: Stage2InputAdapter,
    agents: Mapping[str, Agent],
    models: Mapping[str, BaseChatModel],
    research_callbacks: Sequence[BaseCallbackHandler],
    synthesis_callbacks: Sequence[BaseCallbackHandler],
    search: SearchClient,
    artifacts: RunArtifacts,
    trace: JsonlTrace,
    execution_as_of: date,
    live_context: LiveBatteryContext | None = None,
    origin: Origin = "live",
) -> ResearcherPipelineResult:
    """Executa a pipeline dos agentes customizados para todo o arquivo JSON.

    Args:
        input_path: Arquivo de entrada aceito pela fronteira externa.
        case: Valor JSON integral aceito pela fronteira externa.
        configuration: Configuração exclusiva do programa.
        input_adapter: Primeiro agente LLM, que interpreta a entrada.
        agents: Agentes compilados por papel.
        models: Modelos dos agentes usados pela telemetria.
        research_callbacks: Observadores das chamadas da etapa 3.
        synthesis_callbacks: Observadores das chamadas da etapa 4.
        search: Cliente do provedor de busca configurado.
        artifacts: Destinos exclusivos da execução.
        trace: Trace JSONL da execução.
        execution_as_of: Referência temporal explícita da execução.
        live_context: Metadados internos de uma bateria live autorizada.
        origin: Origem dos artefatos persistidos da cadeia.

    Returns:
        Resultado com a cadeia integral validada e persistida.

    Raises:
        TimeoutError: Se a execução exceder o prazo global.
        ValueError: Se entrada, pesquisa ou saída violarem o contrato.
    """
    if live_context is not None and live_context.program != PROGRAM:
        raise ValueError("Contexto live pertence a outro programa.")
    recorder = ArtifactResearchStageRecorder(artifacts, trace)
    started_at = perf_counter()
    request_id = input_path.stem
    trace.emit(
        "input_adaptation_started",
        stage="input_adaptation",
        stage_number=2,
        request_id=request_id,
        input_ref=str(input_path),
        input_size=payload_manifest(case),
        provider="llm",
        model=input_adapter.model_name,
    )
    async with asyncio.timeout(configuration.operations.max_elapsed_seconds):
        try:
            stage2 = await input_adapter.interpret(case, request_id, execution_as_of)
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
            validation_issues=[],
        )
        def publish(stage3: Stage3Output, stage4: Stage4Output) -> None:
            """Persiste a pesquisa e publica o relatório validado.

            Args:
                stage3: Predecessor finalizado pela pipeline.
                stage4: Relatório finalizado pela pipeline.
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
            recorder.publish_stage4(stage4, origin)

        pipeline = ResearcherPipeline(
            researcher=_GraphResearcher(
                agents, models, search, configuration, trace, research_callbacks
            ),
            postprocessor=_SynthesisPostprocessor(
                agents["synthesize"],
                model=models["synthesize"],
                max_structured_output_repairs=(
                    configuration.operations.max_structured_output_repairs
                ),
                model_callbacks=synthesis_callbacks,
            ),
            recorder=recorder,
            default_report_type=configuration.search.provider,
            trace=trace,
            program=PROGRAM,
            publish_stage4=publish,
        )
        result = await pipeline.run(
            stage2,
            synthetic=origin == "example",
        )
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
    return result


def main(
    argv: Sequence[str] | None = None,
    *,
    config_loader: ConfigLoader = _load_default_configuration,
    input_adapter_factory: InputAdapterFactory = _default_input_adapter_factory,
    model_factory: ModelFactory = create_research_model,
    search_factory: SearchFactory = _default_search_factory,
    artifact_root: Path | None = None,
    execution_as_of: date | None = None,
    live_context: LiveBatteryContext | None = None,
) -> int:
    """Executa a CLI independente dos agentes customizados.

    Args:
        argv: Argumentos sem o nome do processo.
        config_loader: Carregador injetável da configuração exclusiva.
        input_adapter_factory: Fábrica injetável do primeiro agente LLM.
        model_factory: Fábrica injetável do LLM compartilhado pelos agentes.
        search_factory: Fábrica injetável do cliente de busca configurado.
        artifact_root: Raiz append-only dos artefatos deste programa.
        execution_as_of: Referência temporal injetável da execução.
        live_context: Metadados de uma bateria live previamente autorizada.

    Returns:
        Código 0 para conclusão, 3 para resultado parcial, 2 para entrada ou
        configuração inválida e 1 para falha operacional.
    """
    parser = build_parser(
        PROGRAM,
        "Avalia um JSON completo com agentes customizados e LangGraph.",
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
    except (OSError, ValueError, OmegaConfBaseException) as error:
        print_payload(error_payload("CONFIG_INVALID", str(error)))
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
                    "search_provider": configuration.search.provider,
                    "max_results_per_query": configuration.search.max_results,
                    "max_elapsed_seconds": (
                        configuration.operations.max_elapsed_seconds
                    ),
                    "max_rounds": configuration.operations.max_rounds,
                    "max_transport_attempts": (
                        configuration.operations.max_transport_attempts
                    ),
                    "retry_backoff_base_seconds": (
                        configuration.operations.retry_backoff_base_seconds
                    ),
                    "retry_backoff_max_seconds": (
                        configuration.operations.retry_backoff_max_seconds
                    ),
                    "context_character_budget": (
                        configuration.operations.context_character_budget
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
        provider_traces = tuple(
            JsonlTrace(
                path,
                run_id=artifacts.run_id,
                program=PROGRAM,
                encoding=artifacts.serialization.encoding,
            )
            for path in artifacts.stage_provider_events[1:]
        )
        stage2_trace, stage3_trace, stage4_trace = provider_traces
        input_adapter = input_adapter_factory(configuration, stage2_trace)
        model = model_factory(configuration)
        catalog = Catalog(participants={
            participant_id: ParticipantDefinition(
                id=participant_id, description=prompt, role="specialist", tools=()
            )
            for participant_id, prompt in (
                ("prepare", PREPARATION_PROMPT),
                ("plan", PLANNER_PROMPT),
                ("evaluate", EVALUATOR_PROMPT),
                ("consolidate", CONSOLIDATOR_PROMPT),
                ("synthesize", SYNTHESIZER_PROMPT),
            )
        })
        models = {participant_id: model for participant_id in catalog.participants}
        agents = create_agents(
            catalog,
            models,
            response_schemas={
                "prepare": Preparation,
                "plan": ResearchPlan,
                "evaluate": Evaluation,
                "consolidate": Evaluation,
                "synthesize": PostprocessDraft,
            },
        )
        search = search_factory(configuration, stage3_trace)
    except (OSError, ValueError) as error:
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
        result = asyncio.run(
            run_evaluation(
                arguments.input,
                case=case,
                configuration=configuration,
                input_adapter=input_adapter,
                agents=agents,
                models=models,
                research_callbacks=(ChainModelCallback(stage3_trace),),
                synthesis_callbacks=(ChainModelCallback(stage4_trace),),
                search=search,
                artifacts=artifacts,
                trace=trace,
                execution_as_of=execution_as_of or date.today(),
                live_context=live_context,
            )
        )
    except TimeoutError as error:
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
    except InputInterpretationError as error:
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
        trace.emit("run_failed", error_type=type(error).__name__, message=str(error))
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
    return 0 if result.quality_status == "completed" else 3
