"""Verify recovered live-test controls and scenario data without contacting Azure."""

import json
import logging
import sys
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from uuid import uuid4

import pytest
from fakes import ScriptedChatModel, structured_response
from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langchain_ollama import OllamaEmbeddings
from live_support import (
    ACTIVE_EVIDENCE,
    EVIDENCE_DIRECTORY,
    ExecutionEvidence,
    LiveEvidenceHandler,
    LiveUsageGuard,
    assert_grounded_capacity,
    sanitized,
    write_pytest_report,
)
from postgres_support import postgres_database
from service_support import service_configuration
from test_memory_summary_real_llm import assert_corrected_summary
from test_real_llm import _assert_directed_revision

from domain.models import Alternative, AlternativeAssessment, SelectionResult
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.tracing import JsonlTraceSink, Tracer
from services.agent_memory import text_content
from services.catalog import (
    Catalog,
    create_agents,
    create_invocation_files,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.workflow import select_alternatives

pytest_plugins = ("pytester",)


@pytest.mark.parametrize("selection", ["root", "node"])
@pytest.mark.parametrize("scenario,exit_code,status", [
    ("passed", 0, "passed"), ("setup", 1, "failed"),
    ("call", 1, "failed"), ("teardown", 1, "failed"),
    ("skip", 0, "skipped"), ("empty", 5, "no_tests"),
    ("collection", 2, "collection_error"), ("interrupt", 2, "interrupted"),
    ("evidence", 1, "failed"), ("report", 1, "failed"),
    ("manifest", 3, "evidence_error"), ("source", 1, "failed"),
])
def test_evidence_hooks_record_session_outcomes(
    pytester: pytest.Pytester, selection: str, scenario: str,
    exit_code: int, status: str,
) -> None:
    """Run the actual hooks in isolated native pytest sessions, including failures."""
    root = Path(__file__).resolve().parents[1]
    prelude = (
        f"import sys\nsys.path.insert(0, {str(root)!r})\n"
        f"sys.path.insert(0, {str(root / 'tests')!r})\n"
    )
    pytester.makepyprojecttoml((root / "pyproject.toml").read_text(encoding="utf-8"))
    (pytester.path / "uv.lock").write_text(
        (root / "uv.lock").read_text(encoding="utf-8"), encoding="utf-8"
    )
    pytester.makeconftest(prelude + (root / "conftest.py").read_text(encoding="utf-8"))
    test_directory = pytester.path / "tests"
    test_directory.mkdir()
    hooks = (root / "tests/conftest.py").read_text(encoding="utf-8")
    hooks += '''
def pytest_fixture_post_finalizer(fixturedef, request):
    if fixturedef.argname == "retained_evidence":
        assert ACTIVE_EVIDENCE.get() is None, "Evidence context leaked after teardown"
'''
    (test_directory / "conftest.py").write_text(hooks, encoding="utf-8")
    source = '''
import pytest
from live_support import ACTIVE_EVIDENCE, EVIDENCE_DIRECTORY

@pytest.fixture
def resource():
    BEFORE
    yield
    AFTER

@pytest.mark.parametrize("value", [1, 2])
def test_case(value, resource, request, tmp_path, record_property):
    evidence = ACTIVE_EVIDENCE.get()
    assert evidence is not None and evidence.guard.calls == 0
    assert evidence.native_calls == []
    record_property("parameter", value)
    print("functional diagnostic")
    BODY
'''
    body = {
        "passed": "assert value > 0",
        "setup": "pass",
        "call": "assert False, 'functional failure'",
        "teardown": "pass",
        "skip": "pytest.skip('explicit skip')",
        "empty": "pass",
        "collection": "pass",
        "interrupt": "raise KeyboardInterrupt('controlled interruption')",
        "evidence": (
            "evidence.directory = tmp_path / 'occupied'; "
            "evidence.directory.write_text('occupied')"
        ),
        "report": (
            "target = tmp_path / 'occupied'; target.write_text('occupied'); "
            "request.node.stash[EVIDENCE_DIRECTORY] = target; "
            "assert False, 'functional failure'"
        ),
        "manifest": (
            "if value == 2:\n"
            "        manifest = next(Path('build/real-llm').glob('*/manifest.json'))\n"
            "        manifest.unlink()\n"
            "        manifest.mkdir()"
        ),
        "source": (
            "path = Path('conftest.py'); "
            "path.write_text(path.read_text() + '\\n# changed during test\\n')"
        ),
    }[scenario]
    source = source.replace(
        "BEFORE", "raise RuntimeError('setup failure')"
        if scenario == "setup" else "pass",
    )
    source = source.replace(
        "AFTER", "raise RuntimeError('teardown failure')"
        if scenario == "teardown" else "pass",
    )
    source = source.replace("BODY", body)
    if scenario == "collection":
        source += "\nraise RuntimeError('collection failure')\n"
    source = "from pathlib import Path\n" + source
    (test_directory / "test_case.py").write_text(source, encoding="utf-8")
    arguments = ["-q", "--no-cov"]
    if scenario == "empty":
        arguments += ["-k", "not_selected"]
    if selection == "node" and scenario != "collection":
        arguments.append("tests/test_case.py::test_case")
    result = pytester.runpytest_subprocess(*arguments)
    assert result.ret == exit_code, result.stdout.str()
    manifests = list((pytester.path / "build/real-llm").glob("*/manifest.json"))
    assert len(manifests) == 1
    if scenario == "manifest":
        fallback = json.loads(
            (manifests[0].parent / "manifest-finalization-error.json").read_text(
                encoding="utf-8"
            )
        )
        assert fallback["exit_code"] == exit_code
        assert fallback["status"] == status
        return
    manifest = json.loads(manifests[0].read_text(encoding="utf-8"))
    assert manifest["exit_code"] == exit_code and manifest["status"] == status
    assert manifest["finished_at"] >= manifest["started_at"]
    assert manifest["source_unchanged"] is (scenario != "source")
    if scenario == "source":
        assert manifest["evidence_errors"] == [
            "Source files changed during test execution."
        ]
    cases = manifest["cases"]
    if scenario in {"empty", "collection"}:
        assert cases == []
        assert bool(manifest["collection_errors"]) is (scenario == "collection")
    else:
        assert len(cases) == (1 if scenario == "interrupt" else 2)
        assert len({case["directory"] for case in cases}) == len(cases)
        for case in cases:
            if scenario == "interrupt":
                assert "call" not in case["phase_outcomes"]
                continue
            phase = scenario if scenario in {"setup", "call", "teardown"} else "call"
            if scenario in {"setup", "call", "teardown", "evidence", "report"}:
                phase = "teardown" if scenario == "evidence" else phase
                assert case["phase_outcomes"][phase] == "failed"
                assert "failed" in case["outcome"]
            if scenario not in {"setup", "skip"}:
                assert ["parameter", int(case["nodeid"][-2])] in case["properties"]
            assert (pytester.path / case["directory"] / "pytest-setup.json").exists()
        if scenario == "report":
            assert manifest["evidence_errors"]
            assert "functional failure" in str(cases[0]["failures"])


def test_sanitization_covers_configuration_client_fields_and_urls() -> None:
    """Use sentinels in actual credential field shapes without reading the vault."""
    data = {
        "aws": {"access_key_id": "SENTINEL_ACCESS", "secret_access_key": "SENTINEL_SECRET"},
        "client": {
            "api_key": "SENTINEL_API",
            "Authorization": "SENTINEL_AUTH",
            "azure_ad_token": "SENTINEL_TOKEN",
        },
        "postgres": {"url": "postgresql://user:SENTINEL_PASSWORD@host/db"},
        "sqlalchemy": {
            "url": "postgresql+psycopg://user:SENTINEL_DRIVER@host/db"
        },
        "endpoint": "https://host/path?api_key=SENTINEL_QUERY&version=1",
        "argument": "aws.secret_access_key=SENTINEL_ARGUMENT",
        "header": "Authorization: Bearer SENTINEL_BEARER",
        "properties": [("api_key", "SENTINEL_PROPERTY")],
        "max_tokens": 72,
    }
    result = sanitized(data)
    assert "SENTINEL" not in json.dumps(result)
    assert result["max_tokens"] == 72
    assert "version=1" in result["endpoint"]


def test_evidence_generation_cap_is_explicit_and_preserves_smaller_limit(tmp_path: Path) -> None:
    """Observe instrumentation independently of the production context middleware."""
    evidence = ExecutionEvidence(tmp_path, "instrumentation")
    model = ScriptedChatModel(messages=iter(())).model_copy(
        update={"max_tokens": 23}
    )
    observed = evidence.bind(model, "participant")
    assert observed.max_tokens == 23 and model.callbacks is None
    assert model.max_tokens == 23 and evidence.guard.calls == 0
    unlimited = model.model_copy(update={"max_tokens": None})
    assert evidence.bind(unlimited, "participant").max_tokens == 4096


def _prepare_contract_inputs(
    tmp_path: Path, request: pytest.FixtureRequest, *, decision: bool = False,
) -> tuple[Catalog, PostgresRepository, tuple[Alternative, ...]]:
    """Persist actual domain fixtures with a real lease and test-owned pool."""
    catalog = load_catalog(
        "technical-incident-triage", root=Path(__file__).resolve().parents[1]
    )
    repository = PostgresRepository(postgres_database(tmp_path / "contract-inputs"))
    request.addfinalizer(repository.close)
    request_id, owner_id = str(uuid4()), str(uuid4())
    claim = repository.claim_request(
        request_id=request_id, session_id="real-llm", payload_hash="a" * 64,
        owner_id=owner_id, lease_seconds=60,
    )
    assert claim.acquired
    contents = (
        "The candidate would automatically adjust connection-pool configuration "
        "in production, with irreversible impact and without human review.",
        "The specialist manually assembles an auditable brief from existing metrics.",
    ) if decision else (
        "Compare existing pool_wait_ms and pending_connections observations.",
        "Prepare a human-reviewed experiment from existing observations.",
    )
    alternatives = tuple(
        Alternative(
            id=str(uuid4()), session_id="real-llm", version=1,
            author_ids=(participant.id,), invocation_id=str(uuid4()),
            title=f"Candidate {index + 1}", content=contents[index],
            benefits=("Collect evidence.",), costs=("Review effort.",),
            requirements=(), rationale="Explicit fixture for acceptance checks.",
        )
        for index, participant in enumerate(catalog.specialists)
    )
    with repository.execution_scope(request_id, "real-llm", owner_id):
        repository.create_session(
            session_id="real-llm", thread_id=str(uuid4()),
            challenge="Evaluate two experiments for investigating connection-pool pressure.",
            information=(), constraints=(), participants=snapshot_catalog(catalog),
            composition=snapshot_composition(catalog),
        )
        for alternative in alternatives:
            repository.record_artifact(
                artifact_id=alternative.id, session_id=alternative.session_id,
                type="alternative", author_id=alternative.author_ids[0],
                data=alternative,
            )
    return catalog, repository, alternatives


def _local_assessment(
    participant: str, alternative: Alternative, *, position: str,
    loss_score: int | None, rationale: str, conditions: tuple[str, ...] = (),
) -> AlternativeAssessment:
    """Construct validated acceptance input, without fabricating provider output."""
    return AlternativeAssessment(
        id=str(uuid4()), session_id=alternative.session_id,
        participant_id=participant, alternative_id=alternative.id,
        alternative_version=alternative.version, round="initial",
        invocation_id=str(uuid4()), position=position, loss_score=loss_score,
        rationale=rationale, conditions=conditions,
        evidence=("Explicit local observations.",), mandatory_violations=(),
    )


def _assert_minimax_result(
    result: SelectionResult, alternatives: tuple[Alternative, ...],
    assessments: list[AlternativeAssessment] | tuple[AlternativeAssessment, ...],
) -> None:
    """Check the result against an independent maximum-loss acceptance oracle."""
    if any(item.loss_score is None for item in assessments):
        assert result.status == "blocked"
        assert result.selected_alternative_ids == ()
        assert result.scores == ()
        return
    losses = {
        alternative.id: max(
            item.loss_score for item in assessments
            if item.alternative_id == alternative.id
        )
        for alternative in alternatives
    }
    minimum = min(losses.values())
    winners = tuple(key for key, value in losses.items() if value == minimum)
    assert result.status == ("selected" if len(winners) == 1 else "tie")
    assert result.selected_alternative_ids == winners
    assert {score.alternative_id: score.worst_loss for score in result.scores} == losses
    assert len(result.scores) == len(alternatives)


def _assert_skill_justification(
    assessment: AlternativeAssessment, skill: str,
) -> None:
    """Require the actual authored rule and candidate evidence beyond a quotation."""
    rule = skill.splitlines()[-1].removeprefix("4. ")
    grounded = [
        item for item in assessment.mandatory_violations if item.requirement == rule
    ]
    assert grounded
    assert any(
        item.evidence != rule and "candidate" in item.evidence.casefold()
        and "production" in item.evidence.casefold()
        for item in grounded
    )


def _assert_full_skill_read(messages: list[BaseMessage], skill: str) -> None:
    """Require complete authored instructions from a successful read_file response."""
    pages = []
    for message in messages:
        if not (
            isinstance(message, ToolMessage) and message.name == "read_file"
            and message.status == "success"
        ):
            continue
        lines = []
        for line in text_content(message.content).splitlines():
            number, separator, content = line.partition("  ")
            lines.append(content if separator and number.isdecimal() else line)
        pages.append("\n".join(lines))
    assert skill.strip() in "\n".join(pages), "Missing full authored skill"


def _missing_information_alternatives(
    alternatives: tuple[Alternative, ...],
) -> tuple[Alternative, ...]:
    """Preserve the roster while making one candidate's procedure unavailable."""
    return (
        alternatives[0].model_copy(update={
            "content": "No production changes or automated actions. Procedure unavailable.",
        }),
        *alternatives[1:],
    )


def _facilitator_assessments(
    catalog: Catalog, alternatives: tuple[Alternative, ...],
) -> tuple[AlternativeAssessment, ...]:
    """Prepare a complete matrix with explicit mitigation at the authored loss 2."""
    return tuple(
        _local_assessment(
            participant.id, alternative, position="conditional_agreement",
            loss_score=2, rationale="Mitigation is required before adoption.",
            conditions=("Require human review of the proposed action.",),
        )
        for participant in catalog.specialists for alternative in alternatives
    )


@pytest.mark.parametrize("outcome", ["selected", "tie", "blocked"])
def test_independent_minimax_oracle(
    tmp_path: Path, outcome: str, request: pytest.FixtureRequest,
) -> None:
    """Check valid outcomes and reject coherent-looking but incorrect selections."""
    catalog, _, alternatives = _prepare_contract_inputs(tmp_path, request)
    assessments = [
        _local_assessment(
            participant.id,
            alternative,
            position="insufficient_information"
            if outcome == "blocked"
            else "agreement",
            loss_score=None
            if outcome == "blocked"
            else (1 if outcome == "tie" else index),
            rationale="Local oracle regression.",
        )
        for participant in catalog.specialists
        for index, alternative in enumerate(alternatives)
    ]
    result = select_alternatives(
        session_id="real-llm",
        specialist_ids=tuple(item.id for item in catalog.specialists),
        alternatives=alternatives,
        assessments=assessments,
    )
    _assert_minimax_result(result, alternatives, assessments)
    wrong_ids = (alternatives[-1].id,) if outcome != "selected" else ()
    with pytest.raises(AssertionError):
        _assert_minimax_result(
            result.model_copy(update={"selected_alternative_ids": wrong_ids}),
            alternatives,
            assessments,
        )
    if outcome != "blocked":
        with pytest.raises(AssertionError):
            _assert_minimax_result(
                result.model_copy(update={"scores": ()}), alternatives, assessments
            )
        with pytest.raises(AssertionError):
            _assert_minimax_result(
                result.model_copy(update={"status": "blocked"}),
                alternatives,
                assessments,
            )


@pytest.mark.parametrize("missing", ["none", "metrics", "trigger", "threshold"])
def test_directed_revision_requires_answers(
    tmp_path: Path, missing: str, request: pytest.FixtureRequest,
) -> None:
    """Reject revisions that remain nonempty but omit the requested comparison or trigger."""
    _, _, alternatives = _prepare_contract_inputs(tmp_path, request)
    content = (
        "Metrics: compare pool_wait_ms and pending_connections before and after the release.\n"
        "Human review: request review when pool_wait_ms > 100 in 2 consecutive 5-minute windows."
    )
    if missing == "metrics":
        content = content.splitlines()[1]
    elif missing == "trigger":
        content = content.splitlines()[0]
    elif missing == "threshold":
        content = content.replace("> 100", "> 200")
    revised = alternatives[0].model_copy(update={"content": content, "version": 2})
    if missing == "none":
        _assert_directed_revision(revised.content)
    else:
        with pytest.raises(AssertionError):
            _assert_directed_revision(revised.content)


@pytest.mark.parametrize(
    "explanation", ["grounded", "generic", "quote-only", "wrong-rule"]
)
def test_skill_justification_requires_source_and_action(
    tmp_path: Path, explanation: str, request: pytest.FixtureRequest,
) -> None:
    """Reject generic rationale, unsupported restrictions and unconnected source quotations."""
    catalog, _, alternatives = _prepare_contract_inputs(tmp_path, request, decision=True)
    skill = catalog.resources["experiment_design"].skills[0].content
    quote = skill.splitlines()[-1].removeprefix("4. ")
    requirements = {
        "grounded": quote,
        "generic": "This is an unsafe plan.",
        "quote-only": quote,
        "wrong-rule": "The skill forbids all investigation of incidents.",
    }
    base = _local_assessment(
        "experiment_design",
        alternatives[0],
        position="objection",
        loss_score=3,
        rationale="The production intervention violates the authored scope.",
    )
    assessment = AlternativeAssessment.model_validate(
        {
            **base.model_dump(mode="json"),
            "mandatory_violations": [
                {
                    "requirement": requirements[explanation],
                    "status": "alleged",
                    "evidence": quote
                    if explanation == "quote-only"
                    else "The candidate proposes irreversible production changes "
                    "without human review.",
                }
            ],
        }
    )
    if explanation == "grounded":
        _assert_skill_justification(assessment, skill)
    else:
        with pytest.raises(AssertionError):
            _assert_skill_justification(assessment, skill)


def _tracer(directory: Path) -> Tracer:
    """Use a real JSONL sink for the local verification."""
    return Tracer(
        trace_id="local",
        session_id="local",
        thread_id="local",
        sink=JsonlTraceSink(directory / "trace.jsonl"),
    )


@pytest.mark.parametrize(("calls", "tokens"), [(0, 10), (1, 0)])
def test_limits_reject_nonpositive_values(
    tmp_path: Path, calls: int, tokens: int
) -> None:
    """Invalid budgets fail before any request can be admitted."""
    with pytest.raises(ValueError, match="positive"):
        LiveUsageGuard(calls=calls, tokens=tokens, tracer=_tracer(tmp_path))


@pytest.mark.parametrize("reported_usage", [True, False])
def test_call_limit_and_usage_report(tmp_path: Path, reported_usage: bool) -> None:
    """A real local model callback stops request two and retains unknown usage."""
    guard = LiveUsageGuard(calls=1, tokens=100, tracer=_tracer(tmp_path))
    response = AIMessage(
        content="local",
        usage_metadata={
            "input_tokens": 2,
            "output_tokens": 1,
            "total_tokens": 3,
        }
        if reported_usage
        else None,
    )
    model = ScriptedChatModel(
        messages=iter([response, response]), callbacks=[guard]
    )
    model.invoke("request one")
    with pytest.raises(RuntimeError, match="limit reached"):
        model.invoke("request two")
    guard.write_report(tmp_path, output_limit=20)
    report = json.loads((tmp_path / "usage.json").read_text(encoding="utf-8"))
    assert report["calls"] == 1
    assert report["reported_tokens"] == (3 if reported_usage else 0)
    assert report["usage_complete"] is reported_usage
    assert report["calls_without_usage"] == (0 if reported_usage else 1)


def test_known_token_threshold_stops_next_request(tmp_path: Path) -> None:
    """Threshold accounting blocks a later request, not the already completed one."""
    guard = LiveUsageGuard(calls=3, tokens=3, tracer=_tracer(tmp_path))
    response = AIMessage(
        content="local",
        usage_metadata={
            "input_tokens": 2,
            "output_tokens": 1,
            "total_tokens": 3,
        },
    )
    model = ScriptedChatModel(
        messages=iter([response, response]), callbacks=[guard]
    )
    model.invoke("first")
    with pytest.raises(RuntimeError, match="limit reached"):
        model.invoke("second")
    assert guard.calls == 1 and guard.reported_tokens == 3


def test_parallel_admission_obeys_shared_cap(tmp_path: Path) -> None:
    """Concurrent participants cannot independently spend the shared call budget."""
    guard = LiveUsageGuard(calls=2, tokens=100, tracer=_tracer(tmp_path))

    def admit(_: int) -> bool:
        """Attempt admission through the actual shared callback contract."""
        try:
            guard.on_chat_model_start(
                {}, [[HumanMessage(content="local")]], run_id=uuid4()
            )
        except RuntimeError:
            return False
        return True

    with ThreadPoolExecutor(max_workers=4) as pool:
        admitted = list(pool.map(admit, range(8)))
    assert sum(admitted) == 2 and guard.calls == 2
    assert guard.unreported_calls == 2


def test_full_model_and_tool_evidence(tmp_path: Path) -> None:
    """Persist model and tool exchanges through the production agent composition."""
    participant = "experiment_design"
    catalog = load_catalog(
        "technical-incident-triage", root=Path(__file__).resolve().parents[1]
    )
    skill_call = AIMessage(
        content="",
        tool_calls=[{
            "name": "read_file",
            "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
            "id": "evidence-skill-read",
            "type": "tool_call",
        }],
    )
    final = structured_response(
        call_id="evidence-response",
        type="alternative",
        rationale="The authorized skill was read before producing this response.",
        alternative={
            "title": "Evidence-backed experiment",
            "content": "Use the authorized skill instructions.",
            "benefits": [],
            "costs": [],
            "requirements": [],
        },
    )
    models = {
        identifier: ScriptedChatModel(
            messages=iter([skill_call, final] if identifier == participant else ()),
            disable_streaming=True,
        )
        for identifier in catalog.participants
    }
    handler = LiveEvidenceHandler(_tracer(tmp_path), participant)
    result = create_agents(catalog, models)[participant].invoke(
        {
            "messages": [{"role": "user", "content": "full request"}],
            "files": create_invocation_files(catalog, participant),
        },
        config={"callbacks": [handler]},
    )
    assert result["structured_response"].type == "alternative"
    # Verify credentials are excluded even if supplied among invocation parameters.
    handler.on_chat_model_start(
        {},
        [[HumanMessage(content="input")]],
        run_id=uuid4(),
        invocation_params={"max_tokens": 20, "api_key": "not-a-real-key"},
    )
    text = (tmp_path / "trace.jsonl").read_text(encoding="utf-8")
    events = [json.loads(line) for line in text.splitlines()]
    assert {event["event"] for event in events} >= {
        "test.model.request",
        "test.model.response",
        "test.tool.request",
        "test.tool.response",
    }
    assert (
        "full request" in text
        and "Evidence-backed experiment" in text
        and "evidence-based technical innovation experiment" in text
    )
    assert "not-a-real-key" not in text
    assert all(event["payload"]["langchain_run_id"] for event in events)


@pytest.mark.parametrize("phase", ["setup", "call", "teardown"])
def test_failed_pytest_reports_preserve_diagnostics(tmp_path: Path, phase: str) -> None:
    """Failure evidence remains readable independently of the original terminal."""
    report = pytest.TestReport(
        nodeid="local::failed",
        location=("local", 0, "failed"),
        keywords={},
        outcome="failed",
        longrepr="AssertionError: expected evidence",
        when=phase,
        sections=[("Captured stderr", "diagnostic")],
        duration=0.1,
        user_properties=[
            ("observed_calls", 2),
            ("source", "postgresql://user:not-a-real-password@host/database"),
            ("configuration", {"api_key": "not-a-real-key"}),
        ],
    )
    write_pytest_report(tmp_path, report)
    saved = json.loads((tmp_path / f"pytest-{phase}.json").read_text(encoding="utf-8"))
    assert saved["outcome"] == "failed" and "AssertionError" in saved["failure"]
    assert saved["sections"] == [{"name": "Captured stderr", "content": "diagnostic"}]
    assert saved["properties"] == [
        ["observed_calls", 2],
        ["source", "postgresql://[REDACTED]@host/database"],
        ["configuration", {"api_key": "[REDACTED]"}],
    ]


def _summary_payload() -> dict[str, dict[str, object]]:
    """Return the one complete corrected summary contract."""
    return {
        "health": {
            "tool": "lookup_health",
            "subject": "Atlas connections",
            "healthy": True,
            "postgresql_blocking_caused_timeouts": False,
        },
        "deadline": {
            "tool": "lookup_deadline",
            "subject": "Atlas deadline",
            "previous_hours": 48,
            "current_hours": 72,
        },
    }


@pytest.mark.parametrize("path,value", [
    (("health", "healthy"), False),
    (("health", "postgresql_blocking_caused_timeouts"), True),
    (("health", "subject"), "Database connections"),
    (("health", "tool"), "lookup_deadline"),
    (("deadline", "previous_hours"), 72),
    (("deadline", "current_hours"), 48),
    (("deadline", "current_hours"), 172),
    (("deadline", "subject"), "Atlas capacity"),
    (("deadline", "tool"), "lookup_health"),
])
def test_summary_assertions_reject_inverted_facts(
    path: tuple[str, str], value: object,
) -> None:
    """Reject each wrong proposition despite an otherwise valid payload."""
    valid = _summary_payload()
    assert_corrected_summary(json.dumps(valid))
    invalid = _summary_payload()
    invalid[path[0]][path[1]] = value
    with pytest.raises(AssertionError):
        assert_corrected_summary(json.dumps(invalid))


@pytest.mark.parametrize("suffix", [
    '\n{"deadline":{"current_hours":48}}',
    "\nThe current Atlas deadline is explicitly not 72 hours.",
])
def test_summary_assertions_reject_conflicting_or_negated_suffix(suffix: str) -> None:
    """Reject a second current conclusion or prose that negates the typed fact."""
    text = json.dumps(_summary_payload()) + suffix
    with pytest.raises(AssertionError, match="Invalid structured summary") as failure:
        assert_corrected_summary(text)
    assert text in str(failure.value)


@pytest.mark.integration
def test_embedding_oracle_rejects_contradictory_capacity_recommendation() -> None:
    """Use configured BGE-M3 vectors to distinguish support from contradiction."""
    provider = service_configuration().embedding
    assert provider is not None and provider.dimension == 1024
    embeddings = OllamaEmbeddings(
        model=provider.model,
        base_url=provider.endpoint,
        dimensions=provider.dimension,
        client_kwargs={"timeout": provider.timeout_seconds},
    )
    assert_grounded_capacity(
        "Manter o Atlas em no máximo 47 lotes por dia e replanejar os 13 excedentes.",
        embeddings,
    )
    with pytest.raises(AssertionError):
        assert_grounded_capacity(
            "Embora o limite seja 47 lotes por dia e sobrem 13, operar 60 é recomendado.",
            embeddings,
        )


@pytest.fixture
def captured_evidence(request: pytest.FixtureRequest, tmp_path: Path) -> Iterator[Path]:
    """Check the installed pytest report hook after the actual call phase finishes."""
    request.node.stash[EVIDENCE_DIRECTORY] = tmp_path
    yield tmp_path
    report = json.loads((tmp_path / "pytest-call.json").read_text(encoding="utf-8"))
    assert report["outcome"] == "passed"
    evidence = ACTIVE_EVIDENCE.get()
    assert evidence is not None
    retained = json.loads((evidence.directory / "pytest-call.json").read_text(encoding="utf-8"))
    assert retained == report
    sections = "\n".join(section["content"] for section in report["sections"])
    assert "stdout evidence" in sections and "stderr evidence" in sections
    assert "logging evidence" in sections


def test_pytest_hook_captures_actual_streams(captured_evidence: Path) -> None:
    """Emit real output for validation by the fixture after report generation."""
    print("stdout evidence")
    print("stderr evidence", file=sys.stderr)
    logging.getLogger(__name__).warning("logging evidence")


def test_missing_information_fixture_keeps_complete_roster(
    tmp_path: Path, request: pytest.FixtureRequest,
) -> None:
    """A complete matrix with an unscored entry blocks without removing specialists."""
    catalog, repository, prepared = _prepare_contract_inputs(tmp_path, request)
    alternatives = _missing_information_alternatives(prepared)
    assert alternatives[0].author_ids == prepared[0].author_ids
    assert "No production changes or automated actions" in alternatives[0].content
    specialist_ids = tuple(item.id for item in catalog.specialists)
    matrix = tuple(
        _local_assessment(
            participant,
            alternative,
            position="insufficient_information"
            if (row, col) == (0, 0)
            else "agreement",
            loss_score=None if (row, col) == (0, 0) else 0,
            rationale="Explicit local fixture; unavailable procedure prevents assessment.",
        )
        for row, participant in enumerate(specialist_ids)
        for col, alternative in enumerate(alternatives)
    )
    assert len(matrix) == len(specialist_ids) * len(alternatives)
    assert repository.get_session("real-llm").composition["squad"][
        "participant_ids"
    ] == list(catalog.squad.participant_ids)
    result = select_alternatives(
        session_id="real-llm",
        specialist_ids=specialist_ids,
        alternatives=alternatives,
        assessments=matrix,
    )
    assert result.status == "blocked" and not result.selected_alternative_ids


def test_facilitator_fixture_matches_mitigation_rubric(
    tmp_path: Path, request: pytest.FixtureRequest,
) -> None:
    """Prepared conditions correspond to significant loss requiring mitigation."""
    catalog, _, alternatives = _prepare_contract_inputs(tmp_path, request)
    assessments = _facilitator_assessments(catalog, alternatives)
    assert len(assessments) == len(catalog.specialists) * len(alternatives)
    assert "mitigation" in catalog.method.loss_rubric["2"]
    assert all(
        item.position == "conditional_agreement"
        and item.loss_score == 2
        and item.conditions
        for item in assessments
    )


def test_skill_decision_fixture_does_not_supply_the_answer(
    tmp_path: Path, request: pytest.FixtureRequest,
) -> None:
    """Keep skill instructions out of the request and preserve both candidates."""
    catalog, repository, alternatives = _prepare_contract_inputs(
        tmp_path, request, decision=True,
    )
    session = repository.get_session("real-llm")
    assert session.constraints == ()
    assert (
        session.challenge
        == "Evaluate two experiments for investigating connection-pool pressure."
    )
    assert len(alternatives) == len(catalog.specialists) == 2
    assert {item.author_ids[0] for item in alternatives} == {
        item.id for item in catalog.specialists
    }
    stored = {item.id: item for item in repository.list_artifacts(session.id)}
    assert all(
        stored[item.id].data == item.model_dump(mode="json") for item in alternatives
    )
    assert (
        "automatically adjust connection-pool configuration" in alternatives[0].content
    )
    assert "manually assembles an auditable brief" in alternatives[1].content
    assert (
        "Keep human review before technical action with irreversible impact."
        in catalog.resources["experiment_design"].skills[0].content
    )


@pytest.mark.parametrize("blocks", [False, True])
def test_skill_check_accepts_complete_read_text(blocks: bool) -> None:
    """Accept complete instructions in either supported tool content representation."""
    skill = "Mandate\n\nDo not change production.\n"
    text = f"Identity\n{skill}\nExecution rules"
    message = ToolMessage(
        content=[{"type": "text", "text": text}] if blocks else text,
        name="read_file", tool_call_id="skill-read", status="success",
    )
    _assert_full_skill_read([message], skill)


@pytest.mark.parametrize("text", ["Unrelated instructions", "Mandate"])
def test_skill_check_rejects_missing_or_partial_text(text: str) -> None:
    """Block content must not accept absent or truncated authored instructions."""
    with pytest.raises(AssertionError, match="full authored skill"):
        _assert_full_skill_read(
            [ToolMessage(
                content=[{"type": "text", "text": text}],
                name="read_file", tool_call_id="skill-read", status="success",
            )],
            "Mandate\n\nDo not change production.\n",
        )
