"""Entrada única da Lambda para SQS e as tarefas diretas do orquestrador."""

import asyncio
import json
import logging
import os
import re
import traceback
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit
from uuid import UUID
from zoneinfo import ZoneInfo

import asyncpg
import boto3
from botocore.exceptions import (
    ClientError,
    ConnectionClosedError,
    ConnectTimeoutError,
    EndpointConnectionError,
    ReadTimeoutError,
)
from cryptography.fernet import InvalidToken
from omegaconf import DictConfig
from pydantic import ValidationError

from pesquisa_web.fixtures.schemas import EvidenceItem, ResearchRun, Stage2Output
from pesquisa_web.search_provider import (
    ProviderHTTPError,
    ProviderResponseError,
    ProviderTransportError,
)
from pesquisa_web.validacao_inicial import FalhaValidacao
from utils.dotenv_vault import DotenvVault

from .bootstrap import Motor, profile, secret
from .publisher import PUBLISHER, Publisher
from .repository import ContractError, DefinitiveError, Repository, RetryableError

LOGGER = logging.getLogger(__name__)


def credential_values(
    configuration: DictConfig, sensitive_values: tuple[str, ...] = (),
) -> set[str]:
    """Reúne as credenciais disponíveis para sanitizar a saída da invocação.

    Args:
        configuration: Perfil da invocação, incluindo o cofre.
        sensitive_values: Segredos já disponíveis na fronteira da invocação.

    Returns:
        Valores a remover dos diagnósticos.
    """
    values = set(sensitive_values)
    values.update(
        value for name, value in os.environ.items()
        if name.endswith(("_API_KEY", "_SECRET_ACCESS_KEY", "_SESSION_TOKEN"))
    )
    credentials = configuration.credentials.llm
    vault_path = Path(credentials.vault_path)
    key_path = Path(credentials.key_path)
    if vault_path.is_file() and key_path.is_file():
        fields = DotenvVault(key_path).decrypt_dotenv(vault_path)
        for name in (
            credentials.fields.api_key,
            configuration.credentials.search.fields.tavily_api_key,
        ):
            value = fields.get(name)
            if value:
                values.add(value)
    return values


def redact_message(message: str, values: set[str]) -> str:
    """Remove credenciais de uma string sem alterar os demais diagnósticos.

    Args:
        message: Texto original.
        values: Credenciais conhecidas da invocação.

    Returns:
        Texto sem credenciais.
    """
    for value in sorted(filter(None, values), key=len, reverse=True):
        message = message.replace(value, "[REDACTED]")
    message = re.sub(r"(?i)(://)[^/\s@]+@", r"\1[REDACTED]@", message)
    message = re.sub(r"(?i)(\bBearer\s+)\S+", r"\1[REDACTED]", message)
    message = re.sub(
        r"""(?i)(\b(?:api[-_]?key|password|secret|token)["']?\s*[:=]\s*)"""
        r"""(?:"[^"]*"|'[^']*'|[^\s,;}&]+)""",
        r"\1[REDACTED]",
        message,
    )
    return message


def safe_message(
    message: str, configuration: DictConfig, sensitive_values: tuple[str, ...] = (),
) -> str:
    """Remove credenciais conhecidas antes de limitar o diagnóstico.

    Args:
        message: Mensagem original da exceção.
        configuration: Perfil da invocação, incluindo cofre e limite de log.
        sensitive_values: Segredos já disponíveis na fronteira da invocação.

    Returns:
        Mensagem sanitizada, sem valores de credenciais.
    """
    try:
        values = credential_values(configuration, sensitive_values)
    except (OSError, ValueError, InvalidToken):
        return "[diagnóstico omitido: cofre ilegível]"
    return redact_message(message, values)[:configuration.operations.error_body_trace_chars]


def sanitize_trace_value(value: Any, credentials: set[str]) -> Any:
    """Retira unicamente campos de conteúdo privado e credenciais do trace.

    Args:
        value: Valor JSON do evento original.
        credentials: Credenciais disponíveis na invocação.

    Returns:
        Valor JSON com metadados e diagnósticos preservados.
    """
    if isinstance(value, dict):
        return {
            redact_message(key, credentials): sanitize_trace_value(item, credentials)
            for key, item in value.items()
            if key.lower() not in {
                "messages", "generations", "prompt", "prompts", "query",
                "response", "response_body", "raw_response", "content",
                "text", "preview", "title", "page_content", "research_context",
                "report", "input", "output", "body", "headers", "authorization",
                "api_key", "api-key", "apikey", "password", "secret",
                "credentials", "token", "task_token", "access_token",
            }
        }
    if isinstance(value, list):
        return [sanitize_trace_value(item, credentials) for item in value]
    if isinstance(value, str):
        return redact_message(value, credentials)
    return value


def emit_invocation_traces(
    motor: Motor, configuration: DictConfig, sensitive_values: tuple[str, ...] = (),
) -> None:
    """Publica os eventos dos arquivos desta invocação, inclusive após falha.

    Args:
        motor: Motor com os diretórios efetivamente criados na invocação.
        configuration: Perfil que contém as credenciais da execução.
        sensitive_values: Credenciais já obtidas pelo handler.
    """
    if not motor.trace_runs:
        return
    credentials = credential_values(configuration, sensitive_values)
    for artifacts, request_id, role, question_id, stage in motor.trace_runs:
        paths = [
            (artifacts.trace, stage),
            *zip(artifacts.stage_provider_events, (1, 2, 3, 4), strict=False),
        ]
        for path, default_stage in paths:
            if not path.is_file():
                continue
            with path.open(encoding=artifacts.serialization.encoding) as stream:
                for line in stream:
                    original = json.loads(line)
                    event = sanitize_trace_value(original, credentials)
                    if original.get("request_id") not in (None, request_id):
                        event["provider_request_id"] = event["request_id"]
                    event.update(
                        request_id=request_id, role=role, question_id=question_id,
                        stage_number=original.get("stage_number", default_stage),
                    )
                    print(json.dumps(event, ensure_ascii=False), flush=True)


def redact_artifact_value(value: Any, credentials: set[str]) -> Any:
    """Redige valores de credenciais sem retirar campos do artefato JSON."""
    if isinstance(value, dict):
        return {
            redact_message(key, credentials): redact_artifact_value(item, credentials)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [redact_artifact_value(item, credentials) for item in value]
    if isinstance(value, str):
        return redact_message(value, credentials)
    return value


def artifact_body(path: Path, encoding: str, credentials: set[str]) -> bytes:
    """Preserva o conteúdo do arquivo, redigindo apenas credenciais conhecidas."""
    text = path.read_text(encoding=encoding)
    if path.suffix in (".json", ".jsonl"):
        lines = text.splitlines(keepends=True) if path.suffix == ".jsonl" else [text]
        redacted = []
        for line in lines:
            try:
                original = json.loads(line)
            except json.JSONDecodeError:
                # Preserve incomplete files from interrupted executions as well.
                redacted.append(redact_message(line, credentials))
                continue
            value = redact_artifact_value(original, credentials)
            if value == original:
                redacted.append(line)
            else:
                redacted.append(json.dumps(value, ensure_ascii=False))
                if line.endswith("\n"):
                    redacted.append("\n")
        text = "".join(redacted)
    else:
        text = redact_message(text, credentials)
    return text.encode(encoding)


def publish_invocation_artifacts(
    motor: Motor, configuration: DictConfig, event: dict[str, Any],
    owner: str, started: datetime, finished: datetime,
    result: dict[str, Any] | None, errors: dict[str | None, BaseException],
    sensitive_values: tuple[str, ...] = (), *, s3: Any = None,
) -> None:
    """Envia os artefatos completos e o resultado de cada item da invocação.

    Args:
        motor: Diretórios produzidos efetivamente nesta invocação.
        configuration: Perfil com bucket, prefixo e credenciais.
        event: Evento original da Lambda.
        owner: Identificador AWS da invocação.
        started: Instante de início.
        finished: Instante anterior ao envio.
        result: Resultado original do despacho, quando existe.
        errors: Exceções originais por mensagem SQS ou tarefa direta.
        sensitive_values: Credenciais já obtidas pelo handler.
        s3: Cliente de envio, injetável nos testes.
    """
    storage = configuration.service.invocation_artifacts
    bucket = storage.bucket
    if bucket is None:
        LOGGER.warning("Invocation artifacts not uploaded: bucket is not configured")
        return
    key = storage.prefix
    credentials = set(sensitive_values)
    try:
        credentials.update(credential_values(configuration, sensitive_values))
        llm = configuration.credentials.llm
        excluded = {Path(llm.key_path).resolve(), Path(llm.vault_path).resolve()}
        if all(path.is_file() for path in excluded):
            fields = DotenvVault(Path(llm.key_path)).decrypt_dotenv(Path(llm.vault_path))
            credentials.update(value for value in fields.values() if value)
        if s3 is None:
            s3 = boto3.client("s3")

        def put(object_key: str, body: bytes) -> None:
            """Isola a falha de um objeto para continuar enviando os demais."""
            try:
                s3.put_object(Bucket=bucket, Key=object_key, Body=body)
            except Exception:
                LOGGER.error(
                    "Invocation artifact upload failed bucket=%s key=%s error=%s",
                    bucket, object_key,
                    redact_message(traceback.format_exc(), credentials),
                )

        service = configuration.service
        if "Records" in event:
            items = []
            for record in event["Records"]:
                body = json.loads(record["body"])
                role = {
                    service.entry_queue_arn: "start",
                    service.research_queue_arn: "research",
                    service.entry_dlq_arn: "entry_dlq",
                    service.research_dlq_arn: "research_dlq",
                }[record["eventSourceARN"]]
                if body.get("task_token"):
                    credentials.add(body["task_token"])
                items.append((body["request_id"], role, body.get("question_id"), record["messageId"]))
        else:
            items = [(event["request_id"], event["type"], None, None)]
        for request_id, role, question_id, message_id in items:
            key = f"{storage.prefix}/{request_id}/{role}/{question_id or 'pedido'}/{owner}"
            for artifacts, run_request, run_role, run_question, _stage in motor.trace_runs:
                if (run_request, run_role, run_question) != (request_id, role, question_id):
                    continue
                for path in sorted(artifacts.directory.rglob("*")):
                    if not path.is_file() or path.resolve() in excluded:
                        continue
                    object_key = f"{key}/{artifacts.directory.name}/{path.relative_to(artifacts.directory).as_posix()}"
                    try:
                        body_bytes = artifact_body(path, artifacts.serialization.encoding, credentials)
                    except Exception:
                        LOGGER.error(
                            "Invocation artifact read failed bucket=%s key=%s error=%s",
                            bucket, object_key,
                            redact_message(traceback.format_exc(), credentials),
                        )
                    else:
                        put(object_key, body_bytes)
            error = errors.get(message_id, errors.get(None))
            metadata = {
                "request_id": request_id,
                "role": role,
                "question_id": question_id,
                "aws_request_id": owner,
                "started_at": started.isoformat(),
                "finished_at": finished.isoformat(),
                "duration_ms": (finished - started).total_seconds() * 1000,
                "result": result,
                "error": None if error is None else {
                    "class": type(error).__name__,
                    "message": str(error),
                    "traceback": "".join(traceback.format_exception(error)),
                },
            }
            put(f"{key}/invocacao.json", json.dumps(
                redact_artifact_value(metadata, credentials), ensure_ascii=False,
            ).encode(configuration.artifacts.serialization.encoding))
    except Exception:
        LOGGER.error(
            "Invocation artifact upload failed bucket=%s key=%s error=%s",
            bucket, key, redact_message(traceback.format_exc(), credentials),
        )


def classify_error(
    error: Exception, configuration: DictConfig,
    sensitive_values: tuple[str, ...] = (),
) -> ContractError | DefinitiveError | RetryableError:
    """Classifica falhas da invocação sem repetir chamadas esgotadas do motor.

    Args:
        error: Exceção recebida de uma fronteira ou do motor.
        configuration: Perfil da invocação.
        sensitive_values: Credenciais e tokens já disponíveis.

    Returns:
        Erro tipado e sanitizado para a orquestração.
    """
    message = (
        error.json(include_input=False, include_context=False, include_url=False)
        if isinstance(error, ValidationError) else str(error)
    )
    if not isinstance(error, (ContractError, DefinitiveError, RetryableError)):
        message = f"{type(error).__name__}: {message}"
    message = safe_message(message, configuration, sensitive_values)
    # No locals, source lines or unsanitized exception text in the traceback.
    frames = "\n".join(
        f'  File "{frame.f_code.co_filename}", line {line}, in {frame.f_code.co_name}'
        for frame, line in traceback.walk_tb(error.__traceback__)
    )
    LOGGER.error("Traceback (most recent call last):\n%s\n%s: %s",
                 frames, type(error).__name__, message)
    if isinstance(error, (ContractError, DefinitiveError, RetryableError)):
        return type(error)(message)
    if isinstance(error, ProviderResponseError):
        return RetryableError(message)
    if isinstance(error, ProviderTransportError) and isinstance(error.__cause__, TimeoutError):
        return RetryableError(message)
    if isinstance(error, ProviderHTTPError) and (
        error.status == 429 or 500 <= error.status < 600
    ):
        return RetryableError(message)
    if isinstance(error, (
        asyncpg.ConnectionDoesNotExistError,
        asyncpg.ConnectionFailureError,
        asyncpg.ClientCannotConnectError,
        asyncpg.CannotConnectNowError,
        asyncpg.TooManyConnectionsError,
        asyncpg.SerializationError,
        asyncpg.DeadlockDetectedError,
        asyncpg.LockNotAvailableError,
        asyncpg.AdminShutdownError,
        asyncpg.CrashShutdownError,
        ConnectionClosedError,
        ConnectTimeoutError,
        EndpointConnectionError,
        ReadTimeoutError,
    )):
        return RetryableError(message)
    if isinstance(error, ClientError):
        code = error.response["Error"]["Code"]
        status = error.response.get("ResponseMetadata", {}).get("HTTPStatusCode")
        if status == 429 or (status is not None and 500 <= status < 600) or code in (
            "Throttling", "ThrottlingException", "TooManyRequestsException",
            "RequestLimitExceeded", "RequestTimeout", "RequestTimeoutException",
        ):
            return RetryableError(message)
    if isinstance(error, (ValueError, KeyError, FalhaValidacao)):
        return ContractError(message)
    return DefinitiveError(message)


def cutoff(created_at: datetime, configuration: DictConfig) -> date:
    """Deriva a data do instante persistido no fuso corporativo."""
    return created_at.astimezone(ZoneInfo(configuration.service.timezone)).date()


def failure(
    code: str, stage: str, *, question_id: str | None = None,
    source_queue: str | None = None, message_id: str | None = None,
    message: str | None = None,
) -> dict[str, Any]:
    """Constrói uma causa segura, sem conteúdo privado de provedores ou tokens."""
    return {
        "code": code, "message": code if message is None else message,
        "stage": stage, "question_id": question_id,
        "source_queue": source_queue, "message_id": message_id,
    }


class Handler:
    """Coordena o motor, a persistência e os callbacks por invocação."""

    def __init__(
        self, configuration: DictConfig, repository: Repository,
        motor: Motor, states: Any, owner: str,
        sensitive_values: tuple[str, ...] = (),
    ) -> None:
        """Recebe as fronteiras da invocação, sem estado compartilhado."""
        self.config = configuration
        self.repository = repository
        self.motor = motor
        self.states = states
        self.owner = owner
        self.sensitive_values = sensitive_values
        self.invocation_errors: dict[str | None, BaseException] = {}

    async def start(self, request_id: UUID) -> None:
        """Inicia uma única execução com nome e input determinísticos."""
        row = await self.repository.request(request_id)
        if row["status"] in ("FAILED", "COMPLETED"):
            return
        name = str(request_id)
        arn = self.config.service.execution_arn
        try:
            result = self.states.start_execution(
                stateMachineArn=arn, name=name,
                input=json.dumps({"request_id": name}, separators=(",", ":")),
            )
            execution = result["executionArn"]
        except ClientError as error:
            if error.response["Error"]["Code"] != "ExecutionAlreadyExists":
                raise
            execution = arn.replace(":stateMachine:", ":execution:") + f":{name}"
        await self.repository.execution(request_id, execution)

    async def prepare(self, request_id: UUID) -> dict[str, Any]:
        """Prepara o pedido uma vez e retorna IDs na ordem persistida."""
        row = await self.repository.begin_prepare(request_id)
        if row["status"] == "RESEARCHING":
            stage2 = Stage2Output.model_validate_json(row["stage2"])
        else:
            self.motor.usage.bind(request_id, row["tenant_id"], row["user_id"])
            stage2 = await self.motor.prepare(
                row["input"], str(request_id), cutoff(row["created_at"], self.config),
            )
            stage2 = await self.repository.finish_prepare(request_id, stage2)
        return {"request_id": str(request_id), "question_ids": [q.id for q in stage2.questions]}

    def callback(
        self, token: str, request_id: UUID, question_id: str,
        error: dict[str, Any] | None = None,
    ) -> None:
        """Confirma o callback ou reconhece tokens já encerrados, sem expô-los."""
        try:
            if error is None:
                self.states.send_task_success(
                    taskToken=token, output=json.dumps({"question_id": question_id}),
                )
            else:
                self.states.send_task_failure(
                    taskToken=token, error=error["code"], cause=json.dumps(error),
                )
        except ClientError as exc:
            code = exc.response["Error"]["Code"]
            if code not in ("TaskTimedOut", "TaskDoesNotExist", "InvalidToken"):
                raise
            if code == "InvalidToken":
                LOGGER.error("ContractError request_id=%s question_id=%s", request_id, question_id)

    def failed_callback(
        self, row: asyncpg.Record, request_id: UUID, question_id: str,
        token: str, message_id: str, *, dlq: bool = False,
    ) -> None:
        """Reenvia a causa original apenas quando a mensagem é a mesma."""
        persisted = json.loads(row["error"])
        cause = persisted if persisted["message_id"] == message_id else failure(
            "DeadLetter" if dlq else "RequestAlreadyFailed", "research",
            question_id=question_id, message_id=message_id,
            source_queue="pesquisa-dlq" if dlq else "pesquisa",
        )
        self.callback(token, request_id, question_id, cause)

    async def research(
        self, request_id: UUID, question_id: str, token: str, message_id: str,
    ) -> None:
        """Pesquisa sob lease e reenvia callbacks sem repetir uma pergunta concluída."""
        row, question = await self.repository.acquire(
            request_id, question_id, self.owner, self.config.service.lease_seconds,
        )
        if row["status"] == "FAILED":
            self.failed_callback(row, request_id, question_id, token, message_id)
            return
        if question is None:
            raise ContractError("QuestionNotFound")
        if question["status"] == "COMPLETED":
            self.callback(token, request_id, question_id)
            return
        try:
            self.motor.usage.bind(request_id, row["tenant_id"], row["user_id"])
            run, evidence, duration = await self.motor.research(
                Stage2Output.model_validate_json(row["stage2"]),
                question_id, question["position"],
            )
        except Exception as error:
            self.invocation_errors[message_id] = error
            classified = classify_error(error, self.config, (*self.sensitive_values, token))
            if isinstance(classified, RetryableError):
                raise classified from None
            LOGGER.error(
                "Research failed request_id=%s question_id=%s error_type=%s",
                request_id, question_id, type(classified).__name__,
            )
            row = await self.repository.finish_question(
                request_id, question_id, self.owner,
                error=failure(
                    type(classified).__name__, "research", question_id=question_id,
                    source_queue="pesquisa", message_id=message_id,
                    message=str(classified),
                ),
            )
        else:
            row = await self.repository.finish_question(
                request_id, question_id, self.owner,
                run=run, evidence=evidence, duration_ms=duration,
            )
        if row["status"] == "FAILED":
            self.failed_callback(row, request_id, question_id, token, message_id)
        else:
            self.callback(token, request_id, question_id)

    async def finalize(self, request_id: UUID) -> dict[str, str]:
        """Monta na ordem original e persiste o relatório com sua qualidade."""
        row, questions = await self.repository.begin_finalize(request_id)
        if row["status"] != "COMPLETED":
            stage2 = Stage2Output.model_validate_json(row["stage2"])
            self.motor.usage.bind(request_id, row["tenant_id"], row["user_id"])
            result, quality, quality_issues = await self.motor.finalize(stage2, [
                (ResearchRun.model_validate_json(q["research_run"]), [
                    EvidenceItem.model_validate(item) for item in json.loads(q["evidence"])
                ]) for q in questions
            ])
            await self.repository.finish_finalize(request_id, result, quality, quality_issues)
        return {"request_id": str(request_id), "status": "COMPLETED"}

    async def mark_failed(self, request_id: UUID, cause: dict[str, Any]) -> dict[str, str]:
        """Persiste a primeira falha do orquestrador, sem reabrir terminais."""
        code = cause["Error"]
        current = await self.repository.request(request_id)
        stage = {
            "QUEUED": "prepare", "PREPARING": "prepare", "RESEARCHING": "research",
            "FINALIZING": "finalize",
        }.get(current["status"], "orchestration")
        message = None
        if code in ("ContractError", "DefinitiveError", "RetryableError"):
            try:
                details = json.loads(cause.get("Cause", "null"))
            except json.JSONDecodeError:
                details = None
            if isinstance(details, dict) and isinstance(details.get("errorMessage"), str):
                message = safe_message(
                    details["errorMessage"], self.config, self.sensitive_values,
                )
        row = await self.repository.fail(request_id, failure(code, stage, message=message))
        if row["status"] == "COMPLETED":
            LOGGER.info("Failure after completion request_id=%s", request_id)
        return {"request_id": str(request_id), "status": "FAILED"}

    async def sqs(self, record: dict[str, Any]) -> None:
        """Despacha um registro segundo o ARN configurado da respectiva fila."""
        body = json.loads(record["body"])
        request_id = UUID(body["request_id"])
        message_id = record["messageId"]
        arn = record["eventSourceARN"]
        service = self.config.service
        if arn == service.entry_queue_arn:
            await self.start(request_id)
        elif arn == service.research_queue_arn:
            await self.research(request_id, body["question_id"], body["task_token"], message_id)
        elif arn == service.entry_dlq_arn:
            await self.repository.fail(request_id, failure(
                "DeadLetter", "start", source_queue="entrada-dlq", message_id=message_id,
            ))
        elif arn == service.research_dlq_arn:
            question_id = body["question_id"]
            row = await self.repository.fail(request_id, failure(
                "DeadLetter", "research", question_id=question_id,
                source_queue="pesquisa-dlq", message_id=message_id,
            ))
            if row["status"] == "FAILED":
                self.failed_callback(
                    row, request_id, question_id, body["task_token"], message_id, dlq=True,
                )
            else:
                self.callback(body["task_token"], request_id, question_id)
        else:
            raise ContractError("UnknownQueue")

    async def dispatch(self, event: dict[str, Any]) -> dict[str, Any]:
        """Traduz falhas das filas em respostas de lote; tarefas têm erros tipados."""
        if "Records" in event:
            failures = []
            for record in event["Records"]:
                try:
                    await self.sqs(record)
                except Exception as error:
                    self.invocation_errors.setdefault(record["messageId"], error)
                    LOGGER.error("Queue item failed error_type=%s", type(error).__name__)
                    failures.append({"itemIdentifier": record["messageId"]})
            return {"batchItemFailures": failures}
        try:
            request_id = UUID(event["request_id"])
            match event["type"]:
                case "prepare":
                    return await self.prepare(request_id)
                case "finalize":
                    return await self.finalize(request_id)
                case "mark_failed":
                    return await self.mark_failed(request_id, event["failure"])
                case _:
                    raise ContractError("UnknownRole")
        except Exception as error:
            self.invocation_errors[None] = error
            raise classify_error(error, self.config, self.sensitive_values) from None


async def invoke(
    event: dict[str, Any], context: Any, configuration: DictConfig, motor: Motor,
    *, read_secret: Callable[[str], dict[str, str]] = secret,
    connect: Callable[[str], Awaitable[asyncpg.Connection]] = asyncpg.connect,
    states: Any = None,
    s3: Any = None, publisher: Publisher = PUBLISHER,
) -> dict[str, Any]:
    """Compõe as fronteiras de banco, orquestração e publicação para o evento.

    Args:
        event: Evento recebido pela Lambda.
        context: Identidade e orçamento da invocação.
        configuration: Perfil efetivo da Lambda.
        motor: Motor da invocação.
        read_secret: Fronteira de leitura do segredo do banco.
        connect: Fronteira de conexão ao banco.
        states: Cliente de orquestração, injetável nos testes.
        s3: Cliente de artefatos, injetável nos testes.
        publisher: Publisher com circuito compartilhado entre invocações.

    Returns:
        Resultado original do despacho.
    """
    started = datetime.now(UTC)
    sensitive_values: tuple[str, ...] = ()
    connection = None
    service = None
    result = None
    errors: dict[str | None, BaseException] = {}
    try:
        credentials = read_secret(configuration.service.database_secret)
        dsn = credentials["dsn"]
        password = urlsplit(dsn).password
        sensitive_values = (*credentials.values(), unquote(password) if password else "")
        try:
            connection = await connect(dsn)
        except (ConnectionError, TimeoutError) as error:
            errors[None] = error
            classified = classify_error(error, configuration, sensitive_values)
            raise RetryableError(str(classified)) from None
        service = Handler(
            configuration, Repository(connection), motor,
            boto3.client("stepfunctions") if states is None else states, context.aws_request_id,
            sensitive_values,
        )
        result = await service.dispatch(event)
        return result
    except BaseException as error:
        errors.setdefault(None, error)
        raise
    finally:
        try:
            try:
                emit_invocation_traces(motor, configuration, sensitive_values)
            finally:
                try:
                    if service is not None:
                        errors.update(service.invocation_errors)
                    publish_invocation_artifacts(
                        motor, configuration, event, context.aws_request_id,
                        started, datetime.now(UTC), result, errors, sensitive_values, s3=s3,
                    )
                finally:
                    if connection is not None:
                        await connection.close()
        finally:
            try:
                settings = configuration.service
                if settings.usage_url is not None:
                    budget = min(
                        settings.retry.reserve_seconds,
                        context.get_remaining_time_in_millis() / 1000
                        - settings.usage.exit_reserve_seconds,
                    )
                    request_ids = (
                        [json.loads(record["body"])["request_id"] for record in event["Records"]]
                        if "Records" in event else [event["request_id"]]
                    )
                    await publisher.publish(
                        motor.usage.events, settings.usage_url, settings.usage,
                        budget, context.aws_request_id, request_ids,
                    )
            except Exception as error:
                LOGGER.error(
                    "Usage publication failed: %s\n%s", type(error).__name__,
                    "\n".join(
                        f'  File "{frame.f_code.co_filename}", line {line}, in {frame.f_code.co_name}'
                        for frame, line in traceback.walk_tb(error.__traceback__)
                    ),
                )


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """Entrada síncrona do runtime Lambda."""
    configuration = None
    try:
        configuration = profile()
        return asyncio.run(invoke(
            event, context, configuration,
            Motor(configuration, context.get_remaining_time_in_millis() / 1000),
        ))
    except Exception as error:
        LOGGER.error("Invocation failed error_type=%s", type(error).__name__)
        if "Records" in event:
            return {"batchItemFailures": [
                {"itemIdentifier": item["messageId"]} for item in event["Records"]
            ]}
        if isinstance(error, (ContractError, DefinitiveError, RetryableError)):
            raise error from None
        if configuration is None:
            raise DefinitiveError(type(error).__name__) from None
        raise classify_error(error, configuration) from None
