"""Execução live das etapas 2-4 com os artefatos do contrato."""

import asyncio
import json
import os
from collections.abc import Callable
from datetime import date
from pathlib import Path
from time import perf_counter
from typing import Any, Literal
from uuid import UUID, uuid4

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.outputs import LLMResult
from omegaconf import DictConfig

from .fixtures.finalize import finalize_stage3, finalize_stage4
from .fixtures.schemas import (
    Stage2Output,
    Stage3Output,
    Stage4Output,
    StageMetadata,
)
from .fixtures.write_metadata import write as write_stage_metadata
from .input_agent import Stage2InputAdapter
from .reporting import (
    JsonlTrace,
    input_manifest,
    publish_stage4,
    write_json,
    write_text,
)
from .researcher_pipeline import ResearchPostprocessor, ResearchRunner

StageNumber = Literal[2, 3, 4]
InputAdapterFactory = Callable[[JsonlTrace], Stage2InputAdapter]
ResearchFactory = Callable[[JsonlTrace], ResearchRunner]
PostprocessFactory = Callable[[JsonlTrace], ResearchPostprocessor]


def _configured_path(
    directory: Path,
    pattern: str,
    *,
    stage: StageNumber,
    nonce: str | None = None,
) -> Path:
    """Renderiza um destino previamente validado pela configuração Hydra.

    Args:
        directory: Diretório persistente da cadeia.
        pattern: Nome ou padrão configurado.
        stage: Número da etapa.
        nonce: Identificador necessário ao diretório de publicação temporária.

    Returns:
        Caminho da etapa sob o diretório da cadeia.
    """
    values: dict[str, object] = {"stage": stage}
    if nonce is not None:
        values["nonce"] = nonce
    return directory.resolve() / pattern.format(**values)


def _chain_run_id(
    directory: Path, stage: StageNumber, configuration: DictConfig
) -> str:
    """Lê o run_id comum da cadeia a partir do metadado do predecessor.

    Args:
        directory: Diretório persistente da cadeia.
        stage: Etapa do metadado a ler.
        configuration: Nomes e serialização da cadeia.

    Returns:
        Identificador comum das etapas 2-4.

    Raises:
        ValueError: Se o metadado não pertencer à etapa esperada.
    """
    path = directory / configuration.filenames.stage_metadata_pattern.format(
        stage=stage
    )
    metadata = StageMetadata.model_validate_json(
        path.read_text(encoding=configuration.serialization.encoding)
    )
    if metadata.stage != stage:
        raise ValueError(
            f"Metadado da etapa {metadata.stage} não pertence à etapa {stage}."
        )
    return metadata.run_id


class ChainModelCallback(BaseCallbackHandler):
    """Grava mensagens e respostas, nunca configuração, headers ou erro bruto."""

    raise_error = True

    def __init__(self, trace: JsonlTrace) -> None:
        """Liga os diagnósticos ao trace exclusivo da etapa."""
        self.trace = trace

    def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[BaseMessage]],
        *,
        run_id: UUID,
        **kwargs: Any,
    ) -> None:
        """Persiste prompts completos ignorando metadados potencialmente secretos."""
        del serialized, kwargs
        self.trace.emit(
            "llm_request",
            model_run_id=str(run_id),
            messages=[
                [_message_payload(message) for message in batch]
                for batch in messages
            ],
        )

    def on_llm_end(
        self,
        response: LLMResult,
        *,
        run_id: UUID,
        **kwargs: Any,
    ) -> None:
        """Preserva texto, tool calls e uso sem serializar configuração do cliente."""
        del kwargs
        self.trace.emit(
            "llm_response",
            model_run_id=str(run_id),
            generations=[
                [
                    {
                        "text": generation.text,
                        "message": _message_payload(generation.message),
                    }
                    if hasattr(generation, "message")
                    and isinstance(generation.message, AIMessage)
                    else {"text": generation.text}
                    for generation in batch
                ]
                for batch in response.generations
            ],
            usage=_token_usage(response),
        )

    def on_llm_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        **kwargs: Any,
    ) -> None:
        """Registra falha correlacionada sem persistir mensagens de autenticação."""
        del kwargs
        self.trace.emit(
            "llm_error",
            model_run_id=str(run_id),
            error_type=type(error).__name__,
        )


def _message_payload(message: BaseMessage) -> dict[str, object]:
    """Preserva conteúdo e tool calls, excluindo metadata e headers do provedor."""
    payload: dict[str, object] = {
        "type": message.type,
        "content": message.content,
        "name": message.name,
        "id": message.id,
    }
    if isinstance(message, AIMessage):
        payload.update(
            {
                "tool_calls": message.tool_calls,
                "invalid_tool_calls": message.invalid_tool_calls,
                "usage_metadata": message.usage_metadata,
            }
        )
    return payload


def _token_usage(response: LLMResult) -> object | None:
    """Extrai somente uso de tokens, sem metadados de cliente ou autenticação.

    Args:
        response: Resposta LangChain observada.

    Returns:
        Telemetria explícita de uso, quando fornecida pelo modelo.
    """
    if response.llm_output is None:
        return None
    for key in ("token_usage", "usage", "usage_metadata"):
        if key in response.llm_output:
            return response.llm_output[key]
    return None


class LiveStage:
    """Reserva uma etapa exclusiva e só anuncia saída após sucesso completo."""

    def __init__(
        self,
        directory: Path,
        stage: StageNumber,
        run_id: str,
        configuration: DictConfig,
    ) -> None:
        """Cria traces separados usando somente os nomes configurados no Hydra.

        Args:
            directory: Diretório persistente da cadeia.
            stage: Etapa reservada.
            run_id: Identificador comum da cadeia.
            configuration: Nomes e serialização dos artefatos.
        """
        self.directory = directory.resolve()
        self.configuration = configuration
        self.run_id = run_id
        filenames = configuration.filenames
        encoding = configuration.serialization.encoding
        self.trace = JsonlTrace(
            _configured_path(
                self.directory,
                filenames.stage_trace_pattern,
                stage=stage,
            ),
            run_id=run_id,
            program="live_chain",
            encoding=encoding,
        )
        self.provider_events = JsonlTrace(
            _configured_path(
                self.directory,
                filenames.stage_provider_events_pattern,
                stage=stage,
            ),
            run_id=run_id,
            program="live_chain_provider",
            encoding=encoding,
        )
        self.stage = stage
        self.started = perf_counter()
        self.trace.emit("stage_started", stage=stage)

    @property
    def response_path(self) -> Path:
        """Retorna o destino configurado da resposta integral da etapa."""
        return _configured_path(
            self.directory,
            self.configuration.filenames.stage_response_pattern,
            stage=self.stage,
        )

    @property
    def stage_output_path(self) -> Path:
        """Retorna o destino da saída contratada da etapa."""
        return (
            self.directory
            / self.configuration.filenames.stage_output_pattern.format(stage=self.stage)
        )

    @property
    def stage_metadata_path(self) -> Path:
        """Retorna o destino do metadado físico da etapa."""
        return (
            self.directory
            / self.configuration.filenames.stage_metadata_pattern.format(
                stage=self.stage
            )
        )

    @property
    def validation_report_path(self) -> Path:
        """Retorna o destino do relatório de validação da cadeia."""
        return self.directory / self.configuration.filenames.validation_report

    def assert_available(self, paths: tuple[Path, ...]) -> None:
        """Falha antes do provedor se qualquer destino planejado já existir.

        Args:
            paths: Destinos append-only que a etapa pretende materializar.

        Raises:
            FileExistsError: Se algum destino já existir, inclusive como symlink.
        """
        for path in paths:
            if os.path.lexists(path):
                raise FileExistsError(
                    f"Destino da etapa {self.stage} já existe: {path}"
                )

    def persist_response(self, response: object) -> None:
        """Persiste a resposta retornada antes de validações semânticas posteriores.

        Args:
            response: Resposta tipada integral devolvida pela etapa.
        """
        path = write_json(
            self.response_path,
            response,
            serialization=self.configuration.serialization,
        )
        self.trace.emit(
            "stage_response_persisted",
            stage=self.stage,
            output=input_manifest(path),
        )

    def persist_output(
        self,
        output: Stage2Output | Stage3Output,
        *,
        case_input: Path | None = None,
    ) -> Path:
        """Escreve saída e metadado exclusivos; imprime o handoff verificável.

        Args:
            output: Saída contratada da etapa, já finalizada.
            case_input: Arquivo do caso, obrigatório na primeira etapa executada.

        Returns:
            Caminho da saída persistida.
        """
        write_json(
            self.stage_output_path,
            output,
            serialization=self.configuration.serialization,
        )
        write_stage_metadata(
            self.directory,
            self.run_id,
            self.stage,
            "live",
            case_input=case_input,
            configuration=self.configuration,
        )
        self.trace.emit(
            "stage_completed",
            stage=self.stage,
            duration_ms=(perf_counter() - self.started) * 1000,
            output=input_manifest(self.stage_output_path),
        )
        print(f"CHAIN_OUTPUT={self.stage_output_path}", flush=True)
        return self.stage_output_path

    def assert_postprocessing_destinations_available(self) -> None:
        """Falha antes do modelo se qualquer destino final da etapa 4 existir."""
        self.assert_available(
            (
                self.response_path,
                *self._postprocessing_destinations(),
                self.stage_metadata_path,
                self.validation_report_path,
            )
        )

    def persist_postprocessing(self, stage4: Stage4Output) -> Path:
        """Publica todos os arquivos da etapa 4 ou desfaz a tentativa atual.

        Args:
            stage4: Pós-processamento finalizado com Markdown determinístico.

        Returns:
            Caminho da saída persistida.

        Raises:
            ValueError: Se a cadeia publicada reprovar na validação mecânica.
        """
        structured, rendered, _ = self._postprocessing_destinations()
        publish_stage4(
            stage4,
            directory=self.directory,
            run_id=self.run_id,
            origin="live",
            configuration=self.configuration,
            structured_report=structured,
            final_report=rendered,
            validation_error="A cadeia live reprovou na validação mecânica.",
        )
        self.trace.emit(
            "stage_completed",
            stage=self.stage,
            duration_ms=(perf_counter() - self.started) * 1000,
            output=input_manifest(self.stage_output_path),
        )
        print(f"CHAIN_OUTPUT={self.stage_output_path}", flush=True)
        return self.stage_output_path

    def _postprocessing_destinations(self) -> tuple[Path, Path, Path]:
        """Retorna os destinos finais exclusivos da etapa 4."""
        filenames = self.configuration.filenames
        return (
            self.directory / filenames.structured_report,
            self.directory / filenames.final_report,
            self.stage_output_path,
        )

    def failed(self, error: BaseException) -> None:
        """Registra falha sem produzir um payload de sucesso ou esconder o erro."""
        self.trace.emit(
            "stage_failed",
            stage=self.stage,
            error_type=type(error).__name__,
            duration_ms=(perf_counter() - self.started) * 1000,
        )


async def run_adaptation(
    input_path: Path,
    directory: Path,
    *,
    execution_as_of: date,
    configuration: DictConfig,
    factory: InputAdapterFactory,
) -> Path:
    """Executa a interpretação por LLM e persiste a saída da etapa 2.

    Args:
        input_path: Entrada original da cadeia.
        directory: Diretório persistente compartilhado pelas etapas.
        execution_as_of: Referência temporal explícita.
        configuration: Nomes e serialização compostos pelo Hydra.
        factory: Fábrica do primeiro agente LLM ligada ao trace do provedor.

    Returns:
        Saída validada da etapa 2.
    """
    case = json.loads(
        input_path.read_text(encoding=configuration.serialization.encoding)
    )
    stage = LiveStage(directory, 2, uuid4().hex, configuration)
    try:
        stage.assert_available(
            (
                stage.response_path,
                stage.stage_output_path,
                stage.stage_metadata_path,
            )
        )
        stage2 = await factory(stage.provider_events).interpret(
            case, input_path.stem, execution_as_of
        )
        stage.persist_response(stage2)
        return stage.persist_output(stage2, case_input=input_path)
    except (Exception, asyncio.CancelledError) as error:
        stage.failed(error)
        raise


async def run_research(
    input_path: Path,
    directory: Path,
    factory: ResearchFactory,
    *,
    report_type: str,
    configuration: DictConfig,
) -> Path:
    """Consome a etapa 2 e persiste as pesquisas antes da semântica.

    Args:
        input_path: Saída íntegra da etapa 2.
        directory: Diretório persistente compartilhado pelas etapas.
        factory: Fábrica do pesquisador real ou fake manual.
        report_type: Tipo de relatório configurado.
        configuration: Nomes e serialização compostos pelo Hydra.

    Returns:
        Saída validada da etapa 3.
    """
    stage2 = Stage2Output.model_validate_json(
        input_path.read_text(encoding=configuration.serialization.encoding)
    )
    run_id = _chain_run_id(directory, 2, configuration)
    stage = LiveStage(directory, 3, run_id, configuration)
    filenames = configuration.filenames
    serialization = configuration.serialization
    try:
        stage.assert_available(
            (
                stage.response_path,
                stage.directory / filenames.raw_report,
                stage.directory / filenames.sources,
                stage.stage_output_path,
                stage.stage_metadata_path,
            )
        )
        draft = await factory(stage.provider_events).research(
            stage2,
            report_type=report_type,
        )
        stage.persist_response(draft)
        stage3 = finalize_stage3(stage2, draft)
        if stage3.search_calls <= 0:
            raise ValueError("Pesquisa live exige buscas reais.")
        write_text(
            stage.directory / filenames.raw_report,
            stage3.combined_report,
            encoding=serialization.encoding,
        )
        write_json(
            stage.directory / filenames.sources,
            {
                "evidence": [
                    item.model_dump(mode="json") for item in stage3.evidence
                ]
            },
            serialization=serialization,
        )
        return stage.persist_output(stage3)
    except (Exception, asyncio.CancelledError) as error:
        stage.failed(error)
        raise


async def run_postprocessing(
    input_path: Path,
    directory: Path,
    factory: PostprocessFactory,
    *,
    configuration: DictConfig,
) -> Path:
    """Persiste a resposta da etapa 4 antes de validar e publicar o sucesso.

    Args:
        input_path: Saída íntegra da etapa 3.
        directory: Diretório persistente compartilhado pelas etapas.
        factory: Fábrica do pós-processador estruturado.
        configuration: Nomes e serialização compostos pelo Hydra.

    Returns:
        Saída validada da etapa 4.
    """
    stage3 = Stage3Output.model_validate_json(
        input_path.read_text(encoding=configuration.serialization.encoding)
    )
    run_id = _chain_run_id(directory, 3, configuration)
    stage = LiveStage(directory, 4, run_id, configuration)
    try:
        stage.assert_postprocessing_destinations_available()
        draft, drops = await factory(stage.provider_events).process(stage3)
        stage.persist_response(draft)
        write_json(
            stage.directory / configuration.filenames.stage_drops,
            [drop.model_dump(mode="json") for drop in drops],
            serialization=configuration.serialization,
        )
        stage4 = finalize_stage4(
            stage3, draft.model_dump(mode="json", exclude={"quality_issues"})
        )
        return stage.persist_postprocessing(stage4)
    except (Exception, asyncio.CancelledError) as error:
        stage.failed(error)
        raise
