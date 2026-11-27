"""Testes de contrato do handler sem chamadas a provedores."""

import asyncio
import json
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from uuid import UUID, uuid4

import httpx
import pytest
from cryptography.fernet import Fernet
from test_publisher import destination
from web_search_lambda.bootstrap import Motor, profile
from web_search_lambda.handler import (
    Handler,
    classify_error,
    cutoff,
    emit_invocation_traces,
    failure,
    invoke,
    publish_invocation_artifacts,
)
from web_search_lambda.publisher import Publisher
from web_search_lambda.repository import (
    ContractError,
    DefinitiveError,
    Repository,
    RetryableError,
)

from pesquisa_web.cli import load_configuration
from pesquisa_web.fixtures.schemas import (
    DroppedClaim,
    Issue,
    Stage2Output,
    Stage3Output,
    Stage4Output,
)
from pesquisa_web.reporting import JsonlTrace
from pesquisa_web.search_provider import (
    ProviderHTTPError,
    ProviderResponseError,
    ProviderTransportError,
)


@pytest.fixture
def recorded_stage2() -> Stage2Output:
    """Load the adapted request from the existing research recording.

    Returns:
        The recorded Stage 2 output.
    """
    root = Path(__file__).resolve().parents[5]
    stage3 = json.loads((
        root / "test-support/case-15/etapa-3-sequencial.json"
    ).read_text())
    return Stage2Output.model_validate(stage3["request"])


class RecordedRepository:
    """Representa respostas da fronteira de persistência, sem simular o motor."""

    def __init__(self, stage2: Stage2Output, status: str, question_status: str) -> None:
        """Prepare the persistence boundary's recorded responses.

        Args:
            stage2: Adapted request from the recording.
            status: Current request status.
            question_status: Current question status.
        """
        self.row = {"status": status, "stage2": stage2.model_dump_json()}
        self.question = {"status": question_status, "position": 1}

    async def begin_prepare(self, request_id):
        """Return the recorded request.

        Args:
            request_id: Request identifier.

        Returns:
            Recorded request row.
        """
        return self.row

    async def acquire(self, request_id, question_id, owner, lease_seconds):
        """Return the recorded request and question unless the lease is busy.

        Args:
            request_id: Request identifier.
            question_id: Question identifier.
            owner: Lease owner.
            lease_seconds: Lease duration.

        Returns:
            Recorded request and question rows.

        Raises:
            RetryableError: If the question is already running.
        """
        if self.question["status"] == "RUNNING":
            raise RetryableError("LeaseBusy")
        return self.row, self.question

    async def begin_finalize(self, request_id):
        """Return the recorded request with an empty research collection.

        Args:
            request_id: Request identifier.

        Returns:
            Recorded request row and research collection.
        """
        return self.row, []


class Callbacks:
    """Registra apenas chamadas de controle da máquina."""

    def __init__(self):
        """Initialize the lists of recorded callbacks."""
        self.successes = []
        self.failures = []

    def send_task_success(self, **request):
        """Record a successful callback's decoded output.

        Args:
            **request: Callback request containing the output JSON.
        """
        self.successes.append(json.loads(request["output"]))

    def send_task_failure(self, **request):
        """Record a failed callback's decoded cause.

        Args:
            **request: Callback request containing the cause JSON.
        """
        self.failures.append(json.loads(request["cause"]))


def application(stage2, status, question_status):
    """Construct the real handler with recorded persistence and callbacks.

    Args:
        stage2: Adapted request from the recording.
        status: Current request status.
        question_status: Current question status.

    Returns:
        Handler under test.
    """
    configuration = profile()
    return Handler(
        configuration, RecordedRepository(stage2, status, question_status),
        Motor(configuration, configuration.service.retry.budget_seconds),
        Callbacks(), "unit-invocation",
    )


def test_cutoff(recorded_stage2):
    """Check that the cutoff precedes the date of the recorded request.

    Args:
        recorded_stage2: Adapted request fixture.
    """
    configuration = profile()
    instant = datetime.combine(
        recorded_stage2.as_of, datetime.min.time(), tzinfo=UTC,
    )
    assert cutoff(instant, configuration) < recorded_stage2.as_of


def test_prepare_and_finalize_reentry(recorded_stage2):
    """Verify that reentry returns the existing preparation and completion.

    Args:
        recorded_stage2: Adapted request fixture.
    """
    request_id = UUID(recorded_stage2.request_id)
    service = application(recorded_stage2, "RESEARCHING", "COMPLETED")
    prepared = asyncio.run(service.prepare(request_id))
    assert prepared == {
        "request_id": str(request_id),
        "question_ids": [q.id for q in recorded_stage2.questions],
    }
    service.repository.row["status"] = "COMPLETED"
    assert asyncio.run(service.finalize(request_id))["status"] == "COMPLETED"


@pytest.mark.parametrize("status", ["RESEARCHING", "FINALIZING", "COMPLETED"])
def test_completed_question_reentry(recorded_stage2, status):
    """Verify the successful callback for an already completed question.

    Args:
        recorded_stage2: Adapted request fixture.
        status: Current request status.
    """
    service = application(recorded_stage2, status, "COMPLETED")
    request_id = UUID(recorded_stage2.request_id)
    question_id = recorded_stage2.questions[0].id
    asyncio.run(service.research(request_id, question_id, "callback-token", "message"))
    assert service.states.successes == [{"question_id": question_id}]


def test_busy_lease_returns_item(recorded_stage2):
    """Verify that a busy lease returns its queue item for retry.

    Args:
        recorded_stage2: Adapted request fixture.
    """
    service = application(recorded_stage2, "RESEARCHING", "RUNNING")
    event = {"Records": [{
        "eventSourceARN": service.config.service.research_queue_arn,
        "messageId": "message",
        "body": json.dumps({
            "request_id": recorded_stage2.request_id,
            "question_id": recorded_stage2.questions[0].id,
            "task_token": "callback-token",
        }),
    }]}
    assert asyncio.run(service.dispatch(event)) == {
        "batchItemFailures": [{"itemIdentifier": "message"}],
    }
    assert not service.states.successes


def test_failed_request_precedes_completed_question(recorded_stage2):
    """Verify that a failed request takes precedence over question completion.

    Args:
        recorded_stage2: Adapted request fixture.
    """
    service = application(recorded_stage2, "FAILED", "COMPLETED")
    request_id = UUID(recorded_stage2.request_id)
    question_id = recorded_stage2.questions[0].id
    original = failure(
        "ContractError", "research", question_id=question_id, message_id="same",
        source_queue="pesquisa",
    )
    service.repository.row["error"] = json.dumps(original)
    asyncio.run(service.research(request_id, question_id, "callback-token", "same"))
    asyncio.run(service.research(request_id, question_id, "callback-token", "different"))
    assert service.states.failures[0] == original
    assert service.states.failures[1]["code"] == "RequestAlreadyFailed"
    assert not service.states.successes


def test_no_questions_without_provider(recorded_stage2):
    """Verify that a request without questions fails during preparation.

    Args:
        recorded_stage2: Adapted request fixture.
    """
    configuration = profile()
    motor = Motor(configuration, configuration.service.retry.budget_seconds)
    with pytest.raises(ContractError, match="NoQuestions"):
        asyncio.run(motor.prepare(
            json.dumps({"contexto": {}, "perguntas": {}}),
            recorded_stage2.request_id, recorded_stage2.as_of,
        ))


@pytest.mark.parametrize(("policy", "message"), [
    ({"dominios": ["gov.br"]}, "buscar_apenas_nos_sites_listados"),
    ({
        "sites": ["https://"], "dominios": ["invalid"],
        "buscar_apenas_nos_sites_listados": True,
    }, "Nenhum site ou domínio"),
])
def test_invalid_source_policy_before_llm(tmp_path, recorded_stage2, policy, message):
    """A preparação real rejeita a política antes de criar o modelo."""
    configuration = profile()
    configuration.artifacts.root_directory = str(tmp_path)
    configuration.operations.source_url_mode = "validate"
    key_path = tmp_path / "key"
    vault_path = tmp_path / "vault"
    configuration.credentials.llm.key_path = str(key_path)
    configuration.credentials.llm.vault_path = str(vault_path)
    key = Fernet.generate_key()
    key_path.write_bytes(key)
    fields = [
        *configuration.credentials.llm.fields.values(),
        *configuration.credentials.search.fields.values(),
    ]
    credentials = "\n".join(f"{field}={uuid4().hex}" for field in fields)
    vault_path.write_bytes(Fernet(key).encrypt(credentials.encode()))
    motor = Motor(configuration, configuration.service.retry.budget_seconds)
    raw = json.dumps({"perguntas": {"B1": "Pergunta"}, "busca_web": policy})
    with pytest.raises(ContractError, match=message):
        asyncio.run(motor.prepare(raw, recorded_stage2.request_id, recorded_stage2.as_of))
    assert not list(tmp_path.rglob("stage-1-provider-events.jsonl"))


def test_finalize_value_error_is_persisted_and_logged(caplog):
    """Exercise the real SQL boundary and the orchestrator's error handoff."""
    configuration = profile()
    original = "stage3: evidence references are invalid"
    secret_value = "private-database-credential"
    message = f"{original}; password={secret_value}"
    request_id = UUID("a714947a-c18c-405b-935f-219c8f2562fe")

    class Connection:
        """Record the parameters passed to the repository's SQL statements."""

        def __init__(self):
            self.row = {"status": "FINALIZING", "questions_done": 1, "questions_total": 1}
            self.persisted = None

        @asynccontextmanager
        async def transaction(self):
            """Provide the database transaction interface."""
            yield

        async def fetchrow(self, sql, *args):
            """Return the request from its existing state."""
            return self.row

        async def fetch(self, sql, *args):
            """Raise a definite failure on the finalize path."""
            raise ValueError(message)

        async def execute(self, sql, *args):
            """Capture the JSON passed to the actual terminal update."""
            assert "status='FAILED'" in sql
            self.persisted = json.loads(args[1])
            self.row["status"] = "FAILED"

    connection = Connection()
    service = Handler(
        configuration, Repository(connection),
        Motor(configuration, configuration.service.retry.budget_seconds),
        Callbacks(), "unit-invocation", (secret_value,),
    )

    async def exercise():
        with pytest.raises(ContractError) as caught:
            await service.dispatch({"type": "finalize", "request_id": str(request_id)})
        error = caught.value
        await service.dispatch({
            "type": "mark_failed", "request_id": str(request_id),
            "failure": {
                "Error": type(error).__name__,
                "Cause": json.dumps({"errorMessage": str(error)}),
            },
        })

    asyncio.run(exercise())
    assert connection.persisted["code"] == "ContractError"
    assert connection.persisted["stage"] == "finalize"
    assert original in connection.persisted["message"]
    assert secret_value not in connection.persisted["message"]
    assert len(connection.persisted["message"]) <= configuration.operations.error_body_trace_chars
    assert original in caplog.text
    assert "Traceback (most recent call last)" in caplog.text
    assert "in fetch" in caplog.text
    assert secret_value not in caplog.text


@pytest.mark.parametrize(
    ("quality", "fail_motor"),
    [("partial", False), ("completed", False), ("completed", True)],
)
@pytest.mark.asyncio
async def test_partial_stage4_is_persisted_as_completed(quality, fail_motor, tmp_path, capsys):
    """Exercise invocation closure when the usage destination is unavailable.

    The recorded Stage4 and a synthetic provider response isolate the motor
    contract; dispatch, usage observation, artifact upload and HTTP publication
    use their production implementations.
    """
    configuration = load_configuration(
        "web_search", directory=Path(__file__).resolve().parents[1] / "config/aws",
    )
    configuration.artifacts.root_directory = str(tmp_path)
    configuration.credentials.llm.vault_path = str(tmp_path / "vault")
    configuration.credentials.llm.key_path = str(tmp_path / "key")
    configuration.service.invocation_artifacts.bucket = "unit-artifacts"
    configuration.service.invocation_artifacts.prefix = "web-search/unit"
    root = Path(__file__).resolve().parents[5]
    reference = root / "artifacts/steps/step-1/caso_financeiro_light"
    stage3 = Stage3Output.model_validate_json(
        (reference / "etapa-3-sequencial.json").read_text()
    )
    stage2 = stage3.request
    stage4 = Stage4Output.model_validate_json(
        (reference / "etapa-4-sequencial.json").read_text()
    )
    claim = stage4.claims[0]
    issues = [Issue(
        severity="warning", code="CLAIM_DROPPED", path="claims",
        message="Afirmação descartada.", claim_id=claim.id,
    )] if quality == "partial" else []
    drops = [DroppedClaim(
        claim_id=claim.id, motivo="CLAIM_SOURCE_URL", detalhe="URL inválida",
        original_claim=claim,
    )] if quality == "partial" else []

    response_id = uuid4().hex
    token_counts = {"prompt_tokens": 9, "completion_tokens": 5}
    original_error = "Motor failed after observing usage"
    owner = str(uuid4())
    s3 = RecordedS3()

    class PartialMotor(Motor):
        """Supply a recorded result or a typed unit failure after observation."""

        async def finalize(self, request, results):
            """Observe consumption and retain a trace before returning or raising."""
            assert request == stage2
            assert [run for run, _ in results] == stage3.researches
            _, trace = self.artifacts(request.request_id, "finalize", 4)
            observer = self.usage.observer("squad_web_search_structure", configuration.model.name)
            await observer(httpx.Response(200, json={
                "id": response_id, "usage": token_counts,
            }))
            trace.emit("llm_response", provider_response_id=response_id, usage=token_counts)
            if fail_motor:
                raise DefinitiveError(original_error)
            return stage4, quality, {"issues": issues, "drops": drops}

    class Connection:
        """Record the real repository's terminal UPDATE without network."""

        def __init__(self):
            self.row = {
                "status": "RESEARCHING", "questions_done": len(stage3.researches),
                "questions_total": len(stage3.researches),
                "stage2": stage2.model_dump_json(),
                "tenant_id": str(uuid4()),
                "user_id": str(uuid4()),
            }
            self.result = None
            self.quality = None
            self.quality_issues = None
            self.closed = False

        @asynccontextmanager
        async def transaction(self):
            yield

        async def fetchrow(self, sql, *args):
            return self.row

        async def fetch(self, sql, *args):
            return [
                {
                    "research_run": run.model_dump_json(),
                    "evidence": json.dumps([
                        item.model_dump(mode="json") for item in stage3.evidence
                        if item.id in run.evidence_ids
                    ]),
                }
                for run in stage3.researches
            ]

        async def execute(self, sql, *args):
            if "status='FINALIZING'" in sql:
                self.row["status"] = "FINALIZING"
            else:
                assert "status='COMPLETED'" in sql and "quality_status=$3" in sql
                assert "quality_issues=$4" in sql
                self.row["status"] = "COMPLETED"
                self.result = json.loads(args[1])
                self.quality = args[2]
                self.quality_issues = json.loads(args[3])

        async def close(self):
            """Require artifact upload and connection closure before publication."""
            assert s3.objects and not bodies
            self.closed = True

    connection = Connection()
    dsn = "postgresql://unit@localhost/unit"

    def read_secret(name):
        """Return the synthetic database secret without a network call."""
        assert name == configuration.service.database_secret
        return {"dsn": dsn}

    async def connect(address):
        """Use the recorded persistence boundary for this invocation only."""
        assert address == dsn
        return connection

    context = SimpleNamespace(
        aws_request_id=owner,
        get_remaining_time_in_millis=lambda: configuration.service.retry.budget_seconds * 1000,
    )
    motor = PartialMotor(configuration, configuration.service.retry.budget_seconds)
    event = {"type": "finalize", "request_id": stage2.request_id}
    expected = {"request_id": stage2.request_id, "status": "COMPLETED"}
    async with destination([503]) as (url, bodies, _):
        configuration.service.usage_url = url
        invocation = invoke(
            event, context, configuration, motor, read_secret=read_secret,
            connect=connect, states=Callbacks(), s3=s3, publisher=Publisher(),
        )
        if fail_motor:
            with pytest.raises(DefinitiveError, match=original_error):
                await invocation
        else:
            assert await invocation == expected

    assert connection.closed
    assert len(bodies) == configuration.service.usage.max_attempts
    for body in bodies:
        assert body["event_key"] == f"azure:{response_id}"
        assert body["tenant_id"] == connection.row["tenant_id"]
        assert body["user_id"] == connection.row["user_id"]
        assert body["correlation_id"] == stage2.request_id
        assert body["operation"] == "squad_web_search_structure"
        assert body["input_tokens"] == token_counts["prompt_tokens"]
        assert body["output_tokens"] == token_counts["completion_tokens"]
        assert body["total_tokens"] == sum(token_counts.values())
    artifacts, *_ = motor.trace_runs[0]
    prefix = f"web-search/unit/{stage2.request_id}/finalize/pedido/{owner}"
    bucket = configuration.service.invocation_artifacts.bucket
    trace_key = f"{prefix}/{artifacts.directory.name}/{artifacts.trace.name}"
    assert s3.objects[(bucket, trace_key)] == artifacts.trace.read_bytes()
    metadata = json.loads(s3.objects[(bucket, f"{prefix}/invocacao.json")])
    records = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    publication = next(r for r in records if r["event"] == "llm_usage_publication")
    assert publication["reason"] == "attempts_exhausted" and publication["status"] == 503
    assert publication["attempts"] == configuration.service.usage.max_attempts
    assert records[-1]["delivered"] == 0 and records[-1]["discarded"] == 1
    if fail_motor:
        assert connection.row["status"] == "FINALIZING" and connection.result is None
        assert metadata["result"] is None
        assert metadata["error"]["class"] == "DefinitiveError"
        assert metadata["error"]["message"] == original_error
        assert original_error in metadata["error"]["traceback"]
    else:
        assert metadata["result"] == expected and metadata["error"] is None
        assert connection.row["status"] == "COMPLETED"
        assert connection.result == stage4.model_dump(mode="json")
        assert connection.quality == quality
        assert connection.quality_issues == {
            "issues": [item.model_dump(mode="json") for item in issues],
            "drops": [item.model_dump(mode="json") for item in drops],
        }


@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (ProviderResponseError("invalid body"), RetryableError),
        (ProviderHTTPError("Tavily", 429, None), RetryableError),
        (ProviderHTTPError("Tavily", 503, None), RetryableError),
        (ProviderHTTPError("Tavily", 400, None), DefinitiveError),
        (DefinitiveError("ResearchDeadlineExceeded"), DefinitiveError),
        (RuntimeError("CacheMiss"), DefinitiveError),
        (ValueError("invalid contract"), ContractError),
    ],
)
def test_provider_failure_classification(error, expected):
    """Distingue falhas transitórias de falhas definitivas e de contrato."""
    assert isinstance(classify_error(error, profile()), expected)


def test_provider_timeout_is_retryable():
    """Classifica o timeout pela causa tipada, não pelo texto."""
    try:
        try:
            raise TimeoutError("request timeout")
        except TimeoutError as cause:
            raise ProviderTransportError("transport failed") from cause
    except ProviderTransportError as error:
        assert isinstance(classify_error(error, profile()), RetryableError)


def test_invocation_trace_preserves_metadata_and_removes_private_content(tmp_path, capsys):
    """Mirror the original JSONL in the finalizer, preserving safe nested data."""
    configuration = profile()
    configuration.artifacts.root_directory = str(tmp_path)
    configuration.credentials.llm.vault_path = str(tmp_path / "unit-vault")
    configuration.credentials.llm.key_path = str(tmp_path / "unit-key")
    motor = Motor(configuration, configuration.service.retry.budget_seconds)
    request_id = "7a9c2de7-3447-4bb3-91e3-60b3c9246ffa"
    artifacts, trace = motor.artifacts(request_id, "research", 3, "B1")
    provider = JsonlTrace(
        artifacts.stage_provider_events[2], run_id=artifacts.run_id,
        program=artifacts.program, encoding=artifacts.serialization.encoding,
    )
    trace.emit(
        "source_acquisition", request_id="provider-id", status=429,
        duration_ms=12.5, message="provider timeout; password=private-key",
        validation_issues=[{"code": "COVERAGE_ORDER", "message": "order differs"}],
        results=[{"url": "https://example.org", "content": "private-page"}],
    )
    provider.emit(
        "llm_response", usage={"prompt_tokens": 17, "completion_tokens": 8},
        messages=[{"content": "private-prompt"}], generations=[{"text": "private-answer"}],
    )
    emit_invocation_traces(motor, configuration, ("private-key",))
    output = capsys.readouterr().out
    records = [json.loads(line) for line in output.splitlines()]
    assert len(records) == 2
    assert all(
        event["request_id"] == request_id and event["role"] == "research"
        and event["question_id"] == "B1" and event["stage_number"] == 3
        for event in records
    )
    assert records[0]["provider_request_id"] == "provider-id"
    assert records[0]["status"] == 429 and records[0]["duration_ms"] == 12.5
    assert records[0]["message"] == "provider timeout; password=[REDACTED]"
    assert records[0]["validation_issues"] == [
        {"code": "COVERAGE_ORDER", "message": "order differs"}
    ]
    assert records[0]["results"] == [{"url": "https://example.org"}]
    assert records[1]["usage"] == {"prompt_tokens": 17, "completion_tokens": 8}
    assert "private-" not in output
    assert "private-prompt" in artifacts.stage_provider_events[2].read_text()


class RecordedS3:
    """Recebe os objetos enviados pela fronteira S3 sem acesso à rede."""

    def __init__(self, *, fail: bool = False):
        """Inicializa os objetos e a falha opcional de escrita."""
        self.objects = {}
        self.fail = fail

    def put_object(self, *, Bucket, Key, Body):
        """Registra o objeto ou propaga a falha do cliente."""
        if self.fail:
            raise OSError("S3 unavailable")
        self.objects[(Bucket, Key)] = Body


def test_invocation_artifacts_preserve_full_content(tmp_path, recorded_stage2):
    """Envia todos os arquivos, sem segredos nem arquivos de credenciais."""
    configuration = profile()
    configuration.artifacts.root_directory = str(tmp_path)
    configuration.service.invocation_artifacts.bucket = "unit-artifacts"
    configuration.service.invocation_artifacts.prefix = "web-search/unit"
    motor = Motor(configuration, configuration.service.retry.budget_seconds)
    request_id = recorded_stage2.request_id
    artifacts, trace = motor.artifacts(request_id, "prepare", 1)
    key_path = artifacts.directory / "unit-key"
    vault_path = artifacts.directory / "unit-vault"
    configuration.credentials.llm.key_path = str(key_path)
    configuration.credentials.llm.vault_path = str(vault_path)
    key = Fernet.generate_key()
    key_path.write_bytes(key)
    provider_value = "private-provider-value"
    field = configuration.credentials.llm.fields.api_key
    vault_path.write_bytes(Fernet(key).encrypt(f"{field}={provider_value}".encode()))
    trace.emit("event", content="private-content", message=provider_value)
    provider = JsonlTrace(
        artifacts.stage_provider_events[0], run_id=artifacts.run_id,
        program=artifacts.program, encoding=artifacts.serialization.encoding,
    )
    provider.emit("llm_request", messages=[[{"content": "complete prompt"}]])
    provider.emit(
        "llm_response", generations=[[{"text": f"complete answer {provider_value}"}]],
        usage={"prompt_tokens": 17, "completion_tokens": 8},
    )
    nested = artifacts.directory / "nested" / "output.json"
    nested.parent.mkdir()
    nested.write_text(json.dumps({"text": "full text", "password": provider_value}))
    started = datetime.now(UTC)
    result = {"request_id": request_id, "question_ids": ["B1"]}
    s3 = RecordedS3()
    publish_invocation_artifacts(
        motor, configuration, {"type": "prepare", "request_id": request_id},
        "unit-invocation", started, datetime.now(UTC), result, {}, s3=s3,
    )
    prefix = f"web-search/unit/{request_id}/prepare/pedido/unit-invocation"
    objects = {
        name.removeprefix(f"{prefix}/"): body
        for (bucket, name), body in s3.objects.items()
        if bucket == "unit-artifacts" and name.startswith(f"{prefix}/")
    }
    run = artifacts.directory.name
    assert set(objects) == {
        "invocacao.json", f"{run}/{artifacts.trace.name}",
        f"{run}/{provider.path.name}", f"{run}/nested/output.json",
    }
    assert all(provider_value.encode() not in body and key not in body for body in objects.values())
    emitted = [json.loads(line) for line in objects[f"{run}/{provider.path.name}"].splitlines()]
    assert emitted[0]["messages"] == [[{"content": "complete prompt"}]]
    assert emitted[1]["generations"] == [[{"text": "complete answer [REDACTED]"}]]
    assert emitted[1]["usage"] == {"prompt_tokens": 17, "completion_tokens": 8}
    assert json.loads(objects[f"{run}/{artifacts.trace.name}"])["content"] == "private-content"
    assert json.loads(objects[f"{run}/nested/output.json"]) == {
        "text": "full text", "password": "[REDACTED]",
    }
    metadata = json.loads(objects["invocacao.json"])
    assert metadata["result"] == result and metadata["error"] is None
    assert metadata["request_id"] == request_id
    assert metadata["role"] == "prepare" and metadata["question_id"] is None
    assert metadata["aws_request_id"] == "unit-invocation"
    assert metadata["started_at"] == started.isoformat()
    assert metadata["duration_ms"] >= 0


@pytest.mark.parametrize("upload_fails", [False, True])
def test_invocation_artifacts_finalize_error(recorded_stage2, tmp_path, caplog, upload_fails):
    """Registra o erro original de Finalize e não substitui sua exceção."""
    configuration = profile()
    configuration.artifacts.root_directory = str(tmp_path)
    configuration.credentials.llm.key_path = str(tmp_path / "key")
    configuration.credentials.llm.vault_path = str(tmp_path / "vault")
    configuration.service.invocation_artifacts.bucket = "unit-artifacts"
    configuration.service.invocation_artifacts.prefix = "web-search/unit"
    motor = Motor(configuration, configuration.service.retry.budget_seconds)
    request_id = recorded_stage2.request_id
    artifacts, _ = motor.artifacts(request_id, "finalize", 4)
    artifacts.structured_report.write_text('{"text":"complete report"}')
    original_message = "invalid Stage4 " + "full message " * 200
    secret_value = "private-database-value"
    event = {"type": "finalize", "request_id": request_id}
    s3 = RecordedS3(fail=upload_fails)
    started = datetime.now(UTC)
    with pytest.raises(ValueError, match="invalid Stage4"):
        try:
            raise ValueError(f"{original_message}{secret_value}")
        except ValueError as error:
            publish_invocation_artifacts(
                motor, configuration, event, "unit-error", started,
                datetime.now(UTC), None, {None: error}, (secret_value,), s3=s3,
            )
            raise
    if upload_fails:
        assert not s3.objects
        assert "Invocation artifact upload failed bucket=unit-artifacts" in caplog.text
        assert "invocacao.json" in caplog.text and "S3 unavailable" in caplog.text
    else:
        prefix = f"web-search/unit/{request_id}/finalize/pedido/unit-error"
        metadata = json.loads(s3.objects[("unit-artifacts", f"{prefix}/invocacao.json")])
        assert metadata["result"] is None
        assert metadata["error"]["class"] == "ValueError"
        assert metadata["error"]["message"] == f"{original_message}[REDACTED]"
        assert "Traceback (most recent call last)" in metadata["error"]["traceback"]
        assert "test_invocation_artifacts_finalize_error" in metadata["error"]["traceback"]
        assert secret_value not in metadata["error"]["traceback"]


def test_invocation_artifacts_upload_failure_keeps_success(recorded_stage2, tmp_path, caplog):
    """O envio indisponível não modifica o resultado já produzido."""
    service = application(recorded_stage2, "COMPLETED", "COMPLETED")
    configuration = service.config
    configuration.credentials.llm.key_path = str(tmp_path / "key")
    configuration.credentials.llm.vault_path = str(tmp_path / "vault")
    configuration.service.invocation_artifacts.bucket = "unit-artifacts"
    configuration.service.invocation_artifacts.prefix = "web-search/unit"
    event = {"type": "finalize", "request_id": recorded_stage2.request_id}
    started = datetime.now(UTC)
    result = asyncio.run(service.dispatch(event))
    publish_invocation_artifacts(
        service.motor, configuration, event, service.owner, started,
        datetime.now(UTC), result, service.invocation_errors, s3=RecordedS3(fail=True),
    )
    assert result == {"request_id": recorded_stage2.request_id, "status": "COMPLETED"}
    assert "S3 unavailable" in caplog.text
