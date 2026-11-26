"""Trace JSONL sanitizado e persistência dos artefatos de execução."""

from __future__ import annotations

import asyncio
import json
import os
import sys
from collections.abc import Sequence
from contextlib import redirect_stdout
from dataclasses import asdict, dataclass, is_dataclass
from datetime import UTC, datetime
from pathlib import Path
from threading import Lock
from typing import Protocol
from uuid import uuid4

from omegaconf import DictConfig
from pydantic import BaseModel

from .fixtures.schemas import (
    DroppedClaim,
    Origin,
    Stage2Output,
    Stage3Output,
    Stage4Output,
)
from .fixtures.validate import main as validate_chain
from .fixtures.write_metadata import build_stage_metadata


class JsonlTrace:
    """Grava eventos autorizados, sem estado ou credenciais implícitos."""

    def __init__(
        self,
        path: Path,
        *,
        run_id: str,
        program: str,
        encoding: str = "utf-8",
    ) -> None:
        """Define o destino e a identidade sanitizada da execução.

        Args:
            path: Arquivo JSONL exclusivo da execução.
            run_id: Identificador público da execução.
            program: Programa que produziu os eventos.
            encoding: Codificação configurada para o arquivo.

        Raises:
            FileExistsError: Se o arquivo de trace já existir.
        """
        self.path = path
        self.run_id = run_id
        self.program = program
        self.encoding = encoding
        self._lock = Lock()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.touch(exist_ok=False)

    def emit(self, event: str, **payload: object) -> None:
        """Acrescenta um evento JSON em uma operação sincronizada.

        Args:
            event: Nome estável do evento.
            **payload: Campos sanitizados associados ao evento.
        """
        record = {
            "event": event,
            "run_id": self.run_id,
            "program": self.program,
            "timestamp": datetime.now(UTC).isoformat(),
            **payload,
        }
        encoded = json.dumps(record, ensure_ascii=False, default=str)
        with self._lock, self.path.open("a", encoding=self.encoding) as stream:
            stream.write(encoded + "\n")


@dataclass(frozen=True)
class RunArtifacts:
    """Caminhos exclusivos de uma execução.

    Attributes:
        program: Nome do programa executado.
        run_id: Identificador único da execução.
        directory: Diretório append-only da execução.
        trace: Arquivo JSONL de eventos.
        result: Resultado público em JSON.
        manifest: Manifesto da execução em JSON.
        raw_report: Relatório bruto, quando produzido.
        sources: Evidências da execução, no nome de artefato configurado.
        search_responses: Respostas brutas de busca, quando produzidas.
        adapted_request: Solicitação adaptada e validada.
        structured_report: Relatório estruturado antes da renderização.
        final_report: Relatório Markdown final.
        stage_responses: Respostas completas retornadas pelas quatro etapas.
        stage_provider_events: Prompts e respostas dos provedores por etapa.
        configuration: Nomes e serialização selecionados para a execução.
    """

    program: str
    run_id: str
    directory: Path
    trace: Path
    result: Path
    manifest: Path
    raw_report: Path
    sources: Path
    search_responses: Path
    adapted_request: Path
    structured_report: Path
    final_report: Path
    stage_drops: Path
    stage_responses: tuple[Path, Path, Path, Path]
    stage_provider_events: tuple[Path, Path, Path, Path]
    configuration: DictConfig

    @property
    def serialization(self) -> DictConfig:
        """Retorna a serialização selecionada para a execução."""
        return self.configuration.serialization

    def stage_output(self, stage: int) -> Path:
        """Resolve a saída da etapa no diretório desta execução.

        Args:
            stage: Número global da etapa.

        Returns:
            Caminho reservado da saída.
        """
        return (
            self.directory
            / self.configuration.filenames.stage_output_pattern.format(stage=stage)
        )

    def stage_metadata(self, stage: int) -> Path:
        """Resolve o metadado da etapa no diretório desta execução.

        Args:
            stage: Número global da etapa.

        Returns:
            Caminho reservado do metadado.
        """
        return (
            self.directory
            / self.configuration.filenames.stage_metadata_pattern.format(stage=stage)
        )


@dataclass(frozen=True)
class LiveBatteryContext:
    """Identidade interna de uma execução pertencente à bateria autorizada.

    Attributes:
        program: Programa autorizado para a execução.
        battery_id: Identificador ``live-`` seguido de 12 hex de um UUID.
        authorization_reference: Referência curta à autorização do usuário.
        sequence: Posição da execução na bateria ordenada.
        total: Total de execuções autorizadas na bateria.
    """

    program: str
    battery_id: str
    authorization_reference: str
    sequence: int
    total: int

    def __post_init__(self) -> None:
        """Valida a identidade sem consultar rede ou credenciais.

        Raises:
            ValueError: Se qualquer campo violar o contrato da bateria.
        """
        if self.program not in {
            "eval_gpt_researcher",
            "eval_custom_agents",
        }:
            raise ValueError("Programa inválido no contexto da bateria live.")
        battery_suffix = self.battery_id.removeprefix("live-")
        if (
            not self.battery_id.startswith("live-")
            or len(battery_suffix) != 12
            or any(character not in "0123456789abcdef" for character in battery_suffix)
        ):
            raise ValueError("battery_id deve seguir live-<12 hex>.")
        allowed = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:/-"
        if not 1 <= len(self.authorization_reference) <= 120 or any(
            character not in allowed for character in self.authorization_reference
        ):
            raise ValueError("authorization_reference é inválida.")
        if self.total < 1 or not 1 <= self.sequence <= self.total:
            raise ValueError("sequence deve estar entre 1 e total.")

    def as_manifest_value(self) -> dict[str, object]:
        """Serializa o contexto para o manifesto da execução.

        Returns:
            Campos públicos e sanitizados da autorização.
        """
        return asdict(self)


class ResearchStageRecorder(Protocol):
    """Define a persistência append-only dos estágios da pesquisa."""

    def record_adaptation_response(self, response: Stage2Output) -> None:
        """Persiste a resposta estruturada da etapa 2 antes da semântica.

        Args:
            response: Adaptação estruturada produzida pelo parser do caso.
        """

    def record_adapted_request(self, request: Stage2Output) -> None:
        """Persiste a solicitação imediatamente após a adaptação.

        Args:
            request: Adaptação validada consumida pela pesquisa integrada.
        """

    def record_research_result(self, result: Stage3Output) -> None:
        """Persiste o retorno bruto antes das validações posteriores.

        Args:
            result: Execuções, relatórios e evidências concluídos na etapa 3.
        """

    def record_postprocess_response(self, response: BaseModel) -> None:
        """Persiste a resposta estruturada da etapa 4 antes da semântica.

        Args:
            response: Rascunho tipado retornado pelo pós-processador.
        """

    def record_structured_report(
        self,
        report: Stage4Output,
        rendered_report: str,
    ) -> None:
        """Persiste o relatório estruturado e registra sua renderização.

        Args:
            report: Pós-processamento finalizado com Markdown determinístico.
            rendered_report: Markdown renderizado deterministicamente.
        """

    def record_stage4_drops(self, drops: Sequence[DroppedClaim]) -> None:
        """Persiste as citações e claims descartadas pela degradação.

        Args:
            drops: Registro de descartes; lista vazia não persiste arquivo.
        """


class ArtifactResearchStageRecorder:
    """Materializa cada estágio em arquivos exclusivos da execução.

    Attributes:
        _artifacts: Caminhos append-only reservados para a execução.
        _trace: Trace sanitizado que registra cada persistência.
    """

    def __init__(self, artifacts: RunArtifacts, trace: JsonlTrace) -> None:
        """Inicializa o recorder com caminhos e trace da mesma execução.

        Args:
            artifacts: Caminhos exclusivos da execução.
            trace: Trace sanitizado da execução.
        """
        self._artifacts = artifacts
        self._trace = trace

    def record_adaptation_response(self, response: Stage2Output) -> None:
        """Persiste a resposta da etapa 2 antes das validações semânticas.

        Args:
            response: Adaptação estruturada produzida pelo parser do caso.
        """
        path = self._artifacts.stage_responses[1]
        write_json(path, response, serialization=self._artifacts.serialization)
        self._trace.emit(
            "stage_response_persisted",
            stage="input_adaptation",
            stage_number=2,
            output_ref=input_manifest(path),
        )

    def record_adapted_request(self, request: Stage2Output) -> None:
        """Persiste a solicitação adaptada sem sobrescrever arquivo existente.

        Args:
            request: Adaptação validada consumida pela pesquisa integrada.
        """
        write_json(
            self._artifacts.adapted_request,
            request,
            serialization=self._artifacts.serialization,
        )
        self._trace.emit(
            "adapted_request_persisted",
            path=str(self._artifacts.adapted_request),
            stage="input_adaptation",
            request_id=request.request_id,
            output_ref=input_manifest(self._artifacts.adapted_request),
            validation_status="valid",
            validation_issues=[],
        )

    def record_research_result(self, result: Stage3Output) -> None:
        """Persiste relatório e evidências antes de qualquer validação posterior.

        Args:
            result: Execuções da etapa 3 finalizadas.
        """
        response_path = self._artifacts.stage_responses[2]
        write_json(response_path, result, serialization=self._artifacts.serialization)
        self._trace.emit(
            "stage_response_persisted",
            stage="research",
            stage_number=3,
            output_ref=input_manifest(response_path),
        )
        write_text(
            self._artifacts.raw_report,
            result.combined_report,
            encoding=self._artifacts.serialization.encoding,
        )
        write_json(
            self._artifacts.sources,
            {
                "evidence": [
                    item.model_dump(mode="json") for item in result.evidence
                ]
            },
            serialization=self._artifacts.serialization,
        )
        self._trace.emit(
            "raw_research_persisted",
            raw_report_path=str(self._artifacts.raw_report),
            sources_path=str(self._artifacts.sources),
            search_calls=result.search_calls,
            stage="research",
            output_ref=input_manifest(self._artifacts.raw_report),
            artifact_paths=[input_manifest(self._artifacts.sources)],
        )

    def record_postprocess_response(self, response: BaseModel) -> None:
        """Persiste a resposta da etapa 4 antes das validações semânticas.

        Args:
            response: Rascunho tipado retornado pelo pós-processador.
        """
        path = self._artifacts.stage_responses[3]
        write_json(path, response, serialization=self._artifacts.serialization)
        self._trace.emit(
            "stage_response_persisted",
            stage="postprocess",
            stage_number=4,
            output_ref=input_manifest(path),
        )

    def record_structured_report(
        self,
        report: Stage4Output,
        rendered_report: str,
    ) -> None:
        """Persiste o contrato tipado e registra o Markdown renderizado.

        Args:
            report: Pós-processamento finalizado com Markdown determinístico.
            rendered_report: Markdown renderizado deterministicamente.
        """
        write_json(
            self._artifacts.structured_report,
            report,
            serialization=self._artifacts.serialization,
        )
        rendered_path = self._artifacts.final_report
        write_text(
            rendered_path,
            rendered_report,
            encoding=self._artifacts.serialization.encoding,
        )
        self.record_report_publication()

    def record_report_publication(self) -> None:
        """Emite os eventos do relatório após a gravação dos dois produtos."""
        self._trace.emit(
            "structured_report_persisted",
            path=str(self._artifacts.structured_report),
            stage="postprocess",
            output_ref=input_manifest(self._artifacts.structured_report),
        )
        self._trace.emit(
            "report_rendered",
            stage="postprocess",
            output_ref=input_manifest(self._artifacts.final_report),
        )

    def publish_stage4(self, report: Stage4Output, origin: Origin) -> None:
        """Valida a publicação da CLI antes de emitir eventos de sucesso.

        Args:
            report: Saída finalizada da etapa 4.
            origin: Origem do conteúdo da cadeia.

        Raises:
            OSError: Se não for possível publicar um destino com exclusividade.
            ValueError: Se a cadeia reprovar na validação.
        """
        artifacts = self._artifacts
        publish_stage4(
            report,
            directory=artifacts.directory,
            run_id=artifacts.run_id,
            origin=origin,
            configuration=artifacts.configuration,
            structured_report=artifacts.structured_report,
            final_report=artifacts.final_report,
            validation_error="A cadeia reprovou na validação mecânica.",
        )
        self.record_report_publication()

    def record_stage4_drops(self, drops: Sequence[DroppedClaim]) -> None:
        """Persiste o registro de descartes quando houver ao menos um.

        Args:
            drops: Citações e claims descartadas pela degradação; lista
                vazia não persiste arquivo algum.
        """
        if not drops:
            return
        write_json(
            self._artifacts.stage_drops,
            [drop.model_dump(mode="json") for drop in drops],
            serialization=self._artifacts.serialization,
        )
        self._trace.emit(
            "stage4_drops_persisted",
            stage="postprocess",
            stage_number=4,
            output_ref=input_manifest(self._artifacts.stage_drops),
            drop_count=len(drops),
        )


def create_run_artifacts(
    root: Path,
    *,
    program: str,
    configuration: DictConfig,
) -> RunArtifacts:
    """Cria um diretório exclusivo sem reutilizar artefatos anteriores.

    Args:
        root: Raiz exclusiva do programa.
        program: Nome do programa executado.
        configuration: Nomes e serialização compostos pelo Hydra.

    Returns:
        Caminhos reservados para a nova execução.

    Raises:
        FileExistsError: Se o identificador gerado já existir.
    """
    timestamp = datetime.now(UTC).strftime(configuration.timestamp_format)
    run_id = f"run-{uuid4().hex}"
    directory = root / configuration.run_directory_pattern.format(
        timestamp=timestamp,
        run_id=run_id,
    )
    directory.mkdir(parents=True, exist_ok=False)
    filenames = configuration.filenames
    return RunArtifacts(
        program=program,
        run_id=run_id,
        directory=directory,
        trace=directory / filenames.trace,
        result=directory / filenames.result,
        manifest=directory / filenames.manifest,
        raw_report=directory / filenames.raw_report,
        sources=directory / filenames.sources,
        search_responses=directory / filenames.search_responses,
        adapted_request=directory / filenames.adapted_request,
        structured_report=directory / filenames.structured_report,
        final_report=directory / filenames.final_report,
        stage_drops=directory / filenames.stage_drops,
        stage_responses=(
            directory / filenames.stage_response_pattern.format(stage=1),
            directory / filenames.stage_response_pattern.format(stage=2),
            directory / filenames.stage_response_pattern.format(stage=3),
            directory / filenames.stage_response_pattern.format(stage=4),
        ),
        stage_provider_events=(
            directory / filenames.stage_provider_events_pattern.format(stage=1),
            directory / filenames.stage_provider_events_pattern.format(stage=2),
            directory / filenames.stage_provider_events_pattern.format(stage=3),
            directory / filenames.stage_provider_events_pattern.format(stage=4),
        ),
        configuration=configuration,
    )


def publish_stage4(
    report: Stage4Output,
    *,
    directory: Path,
    run_id: str,
    origin: Origin,
    configuration: DictConfig,
    structured_report: Path,
    final_report: Path,
    validation_error: str,
) -> None:
    """Publica e valida a etapa 4, retirando somente os produtos da tentativa.

    Args:
        report: Saída tipada com Markdown já renderizado.
        directory: Diretório da cadeia com os predecessores já gravados.
        run_id: Identificador esperado nos metadados da cadeia.
        origin: Origem do conteúdo da cadeia.
        configuration: Nomes e serialização selecionados para a execução.
        structured_report: Destino do relatório estruturado.
        final_report: Destino do Markdown.
        validation_error: Mensagem pública de reprovação do chamador.

    Raises:
        OSError: Se um arquivo não puder ser gravado ou publicado exclusivamente.
        ValueError: Se a cadeia reprovar na validação mecânica.
    """
    filenames = configuration.filenames
    serialization = configuration.serialization
    output = directory / filenames.stage_output_pattern.format(stage=4)
    metadata = directory / filenames.stage_metadata_pattern.format(stage=4)
    validation = directory / filenames.validation_report
    pending = directory / filenames.stage_pending_directory_pattern.format(
        stage=4, nonce=uuid4().hex
    )
    pending.mkdir(exist_ok=False)
    destinations = (structured_report, final_report, output, metadata)
    staged = tuple(pending / path.name for path in destinations)
    diagnostic = pending / validation.name
    published: list[Path] = []
    try:
        try:
            write_json(staged[0], report, serialization=serialization)
            write_text(
                staged[1], report.rendered_markdown, encoding=serialization.encoding
            )
            write_json(staged[2], report, serialization=serialization)
            meta = build_stage_metadata(
                directory, run_id, 4, origin,
                configuration=configuration, pending_output=staged[2],
            )
            write_json(staged[3], meta, serialization=serialization)
            for source, destination in zip(staged, destinations, strict=True):
                os.link(source, destination)
                published.append(destination)
            with redirect_stdout(sys.stderr):
                status = validate_chain(
                    directory, run_id, diagnostic, configuration=configuration
                )
            os.link(diagnostic, validation)
            if status != 0:
                raise ValueError(validation_error)
        finally:
            for path in (*staged, diagnostic):
                path.unlink(missing_ok=True)
            pending.rmdir()
    except (Exception, asyncio.CancelledError):
        for path in reversed(published):
            path.unlink(missing_ok=True)
        raise


def input_manifest(path: Path) -> dict[str, object]:
    """Descreve um artefato persistido.

    Args:
        path: Arquivo referenciado.

    Returns:
        Nome, caminho resolvido e tamanho informativo.
    """
    return {
        "name": path.name,
        "path": str(path.resolve()),
        "size_bytes": path.stat().st_size,
    }


def payload_manifest(value: object) -> dict[str, object]:
    """Registra o tamanho de um payload sem expor seu conteúdo nos eventos.

    Args:
        value: Payload serializável recebido ou produzido pela etapa.

    Returns:
        Tamanho UTF-8 da representação JSON.
    """
    encoded = json.dumps(
        value, ensure_ascii=False, sort_keys=True, allow_nan=False
    ).encode("utf-8")
    return {"size_bytes": len(encoded)}


def _artifact_paths(
    artifacts: RunArtifacts, stages: tuple[int, ...]
) -> dict[str, Path]:
    """Monta o inventário de destinos que as vistas públicas consultam.

    Args:
        artifacts: Caminhos reservados da execução.
        stages: Estágios pertencentes ao programa.

    Returns:
        Destinos reservados e o caminho opcional de respostas de busca.
    """
    return {
        "directory": artifacts.directory,
        "trace": artifacts.trace,
        "result": artifacts.result,
        "manifest": artifacts.manifest,
        "raw_report": artifacts.raw_report,
        "sources": artifacts.sources,
        "adapted_request": artifacts.adapted_request,
        "structured_report": artifacts.structured_report,
        "final_report": artifacts.final_report,
        "validation_report": (
            artifacts.directory / artifacts.configuration.filenames.validation_report
        ),
        **{
            f"stage_{stage}_output": artifacts.stage_output(stage)
            for stage in stages
        },
        **{
            f"stage_{stage}_metadata": artifacts.stage_metadata(stage)
            for stage in stages
        },
        **{
            f"stage_{stage}_response": artifacts.stage_responses[stage - 1]
            for stage in stages
        },
        **{
            f"stage_{stage}_provider_events": artifacts.stage_provider_events[stage - 1]
            for stage in stages
        },
        "search_responses": artifacts.search_responses,
    }


def reserved_artifact_locations(
    artifacts: RunArtifacts, stages: tuple[int, ...]
) -> dict[str, str]:
    """Lista os destinos públicos reservados, ainda que não gravados.

    Args:
        artifacts: Caminhos reservados da execução.
        stages: Estágios pertencentes ao programa.

    Returns:
        Mapa de sucesso, sem o caminho opcional de respostas de busca.
    """
    return {
        name: str(path)
        for name, path in _artifact_paths(artifacts, stages).items()
        if name != "search_responses"
    }


def existing_artifact_locations(
    artifacts: RunArtifacts, stages: tuple[int, ...] = (1, 2, 3, 4)
) -> dict[str, str]:
    """Lista somente os artefatos existentes no momento da consulta.

    Args:
        artifacts: Caminhos reservados da execução.
        stages: Estágios do programa, ou todos quando não há filtro.

    Returns:
        Mapa dos arquivos e diretório já materializados.
    """
    return {
        name: str(path)
        for name, path in _artifact_paths(artifacts, stages).items()
        if path.exists()
    }


def failure_artifact_locations(
    artifacts: RunArtifacts, stages: tuple[int, ...]
) -> dict[str, str]:
    """Inclui os artefatos existentes e o destino do resultado de falha.

    Args:
        artifacts: Caminhos reservados da execução.
        stages: Estágios pertencentes ao programa.

    Returns:
        Mapa de falha para o chamador que persistirá o resultado.
    """
    locations = existing_artifact_locations(artifacts, stages)
    locations["result"] = str(artifacts.result)
    return locations


def write_json(
    path: Path,
    value: BaseModel | dict[str, object] | object,
    *,
    serialization: DictConfig,
) -> Path:
    """Persiste um único objeto JSON sem sobrescrever conteúdo.

    Args:
        path: Novo arquivo de destino.
        value: Modelo ou objeto JSON serializável.
        serialization: Codificação e indentação configuradas pelo Hydra.

    Returns:
        Caminho gravado.

    Raises:
        FileExistsError: Se o destino já existir.
        TypeError: Se o valor não puder ser serializado como JSON.
        ValueError: Se a serialização rejeitar o valor, como um número não finito.
    """
    payload: object
    if isinstance(value, BaseModel):
        payload = value.model_dump(mode="json")
    elif is_dataclass(value) and not isinstance(value, type):
        payload = asdict(value)
    else:
        payload = value
    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        indent=serialization.json_indent,
        allow_nan=False,
    )
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding=serialization.encoding) as stream:
        stream.write(encoded + "\n")
    return path


def write_text(path: Path, value: str, *, encoding: str = "utf-8") -> Path:
    """Persiste texto sem sobrescrever conteúdo.

    Args:
        path: Novo arquivo de destino.
        value: Conteúdo textual.
        encoding: Codificação configurada para o arquivo.

    Returns:
        Caminho gravado.

    Raises:
        FileExistsError: Se o destino já existir.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding=encoding) as stream:
        stream.write(value)
    return path
