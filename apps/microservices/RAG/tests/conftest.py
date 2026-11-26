"""Shared service configuration and real-LLM safety controls."""

from collections.abc import Generator
from dataclasses import asdict
from datetime import UTC, datetime
from hashlib import sha256
from importlib.metadata import version
import json
from pathlib import Path
from uuid import uuid4

import pytest
from live_support import (
    EVIDENCE_DIRECTORY,
    ACTIVE_EVIDENCE,
    ExecutionEvidence,
    LIVE_OUTPUT_DIRECTORY,
    sanitized,
    write_pytest_report,
)
from postgres_support import (
    configure_postgres,
    configure_services as configure_postgres_services,
)
from service_support import (
    configure_services as configure_runtime_services,
    register_test_runtime,
)

from infrastructure.configuration import load_configuration

RUN_DIRECTORY = pytest.StashKey[Path]()
SESSION_REPORTS = pytest.StashKey[dict[str, dict[str, pytest.TestReport]]]()
EVIDENCE_ERRORS = pytest.StashKey[list[str]]()
COLLECTION_ERRORS = pytest.StashKey[list[str]]()
FINALIZATION_ERROR = "manifest-finalization-error.json"


def source_hashes() -> dict[str, str]:
    """Hash source, fixtures, configuration and lockfile without reading secrets."""
    root = Path(__file__).resolve().parents[1]
    root_files = (
        root / ".dockerignore",
        root / "Dockerfile.lambda",
        root / "Dockerfile.tests",
        root / "conftest.py",
        root / "pyproject.toml",
        root / "uv.lock",
    )
    files = [path for path in root_files if path.is_file()]
    for directory, pattern in (
        ("src", "*.py"), ("tests", "*.py"),
        ("config", "*.yaml"), ("config", "*.md"),
        ("migrations", "*.sql"),
    ):
        files.extend((root / directory).rglob(pattern))
    return {
        str(path.relative_to(root)): sha256(path.read_bytes()).hexdigest()
        for path in sorted(files)
    }


def pytest_configure(config: pytest.Config) -> None:
    """Initialize evidence even when this conftest loads during full collection."""
    run_id = f"{datetime.now(UTC):%Y%m%dT%H%M%S}-{uuid4().hex}"
    directory = (LIVE_OUTPUT_DIRECTORY / run_id).resolve()
    directory.mkdir(parents=True, exist_ok=False)
    config.stash[RUN_DIRECTORY] = directory
    config.stash[SESSION_REPORTS] = {}
    config.stash[EVIDENCE_ERRORS] = []
    config.stash[COLLECTION_ERRORS] = []
    manifest = {
        "status": "running",
        "exit_code": None,
        "started_at": datetime.now(UTC).isoformat(),
        "arguments": config.invocation_params.args,
        "source_hashes": source_hashes(),
        "versions": {name: version(name) for name in (
            "langchain", "langgraph", "langmem", "lightrag-hku",
            "langgraph-checkpoint-postgres", "psycopg", "pgvector",
        )},
    }
    (directory / "manifest.json").write_text(
        json.dumps(sanitized(manifest), indent=2), encoding="utf-8"
    )


@pytest.fixture(autouse=True)
def retained_evidence(request: pytest.FixtureRequest) -> Generator[None, None, None]:
    """Keep every case and parameterization separate using existing report hooks."""
    directory = request.node.stash[EVIDENCE_DIRECTORY]
    evidence = ExecutionEvidence(directory, request.node.nodeid)
    token = ACTIVE_EVIDENCE.set(evidence)
    try:
        yield
    finally:
        try:
            evidence.write()
        except (OSError, TypeError, ValueError) as error:
            request.config.stash[EVIDENCE_ERRORS].append(
                f"{request.node.nodeid}: final evidence: {error}"
            )
            raise
        finally:
            ACTIVE_EVIDENCE.reset(token)


@pytest.hookimpl(trylast=True)
def pytest_sessionfinish(
    session: pytest.Session, exitstatus: int,
) -> None:
    """Finalize even empty, failed-collection and interrupted sessions explicitly."""
    config = session.config
    directory = config.stash[RUN_DIRECTORY]
    manifest_path = directory / "manifest.json"
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        manifest["source_hashes_after"] = source_hashes()
        manifest["source_unchanged"] = (
            manifest["source_hashes"] == manifest["source_hashes_after"]
        )
        if not manifest["source_unchanged"]:
            config.stash[EVIDENCE_ERRORS].append(
                "Source files changed during test execution."
            )
        cases = []
        for nodeid, reports in sorted(config.stash[SESSION_REPORTS].items()):
            result = reports.get("call", reports["setup"])
            case = {
                "nodeid": nodeid,
                "outcome": result.outcome,
                "duration_seconds": sum(report.duration for report in reports.values()),
                "properties": list(reports.values())[-1].user_properties,
                "directory": str(directory / sha256(nodeid.encode()).hexdigest()[:20]),
                "failures": {
                    phase: report.longreprtext
                    for phase, report in reports.items() if report.failed
                },
            }
            case["phase_outcomes"] = {
                phase: report.outcome for phase, report in reports.items()
            }
            if "failed" in case["phase_outcomes"].values():
                case["outcome"] = "failed"
            for filename, key in (
                ("usage.json", "usage"),
                ("native-calls.json", "native_callback_calls"),
            ):
                path = Path(case["directory"]) / filename
                try:
                    if path.exists():
                        value = json.loads(path.read_text(encoding="utf-8"))
                        case[key] = (
                            len(value) if key == "native_callback_calls" else value
                        )
                except (OSError, ValueError, TypeError) as error:
                    config.stash[EVIDENCE_ERRORS].append(
                        f"{nodeid}: {filename}: {error}"
                    )
            cases.append(case)
        manifest["cases"] = cases
        manifest["collected"] = session.testscollected
        manifest["collection_errors"] = config.stash[COLLECTION_ERRORS]
        manifest["evidence_errors"] = config.stash[EVIDENCE_ERRORS]
        if config.stash[EVIDENCE_ERRORS] and session.exitstatus == pytest.ExitCode.OK:
            session.exitstatus = pytest.ExitCode.TESTS_FAILED
        manifest["exit_code"] = int(session.exitstatus)
        manifest["status"] = {
            0: (
                "passed"
                if any(case["outcome"] == "passed" for case in cases)
                else "skipped"
            ),
            1: "failed", 2: "interrupted", 3: "internal_error",
            4: "usage_error", 5: "no_tests",
        }[int(session.exitstatus)]
        if manifest["collection_errors"]:
            manifest["status"] = "collection_error"
        manifest["finished_at"] = datetime.now(UTC).isoformat()
        manifest_path.write_text(
            json.dumps(sanitized(manifest), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    except (KeyError, OSError, TypeError, ValueError) as error:
        session.exitstatus = pytest.ExitCode.INTERNAL_ERROR
        fallback = {
            "status": "evidence_error",
            "exit_code": int(session.exitstatus),
            "finished_at": datetime.now(UTC).isoformat(),
            "error": f"{type(error).__name__}: {error}",
        }
        (directory / FINALIZATION_ERROR).write_text(
            json.dumps(sanitized(fallback), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


@pytest.hookimpl(wrapper=True)
def pytest_make_collect_report(
    collector: pytest.Collector,
) -> Generator[None, pytest.CollectReport, pytest.CollectReport]:
    """Associate collection failures with this session's manifest."""
    report = yield
    if report.failed:
        collector.config.stash[COLLECTION_ERRORS].append(report.longreprtext)
    return report


def pytest_terminal_summary(terminalreporter: object, config: pytest.Config) -> None:
    """Expose the finalized manifest through the approved runner."""
    directory = config.stash[RUN_DIRECTORY]
    manifest_path = directory / "manifest.json"
    fallback_path = directory / FINALIZATION_ERROR
    if fallback_path.exists():
        fallback = json.loads(fallback_path.read_text(encoding="utf-8"))
        terminalreporter.write_sep("=", f"Evidence: {directory.resolve()}")
        terminalreporter.write_line(json.dumps(fallback, ensure_ascii=False))
        return
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    terminalreporter.write_sep("=", f"Evidence: {directory.resolve()}")
    terminalreporter.write_line(
        f"Source unchanged: {manifest['source_unchanged']}; "
        f"manifest SHA256: {sha256(manifest_path.read_bytes()).hexdigest()}"
    )
    for case in manifest["cases"]:
        if (
            case["properties"] or case.get("native_callback_calls")
            or case.get("usage", {}).get("calls")
        ):
            terminalreporter.write_line(json.dumps(case, ensure_ascii=False))


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(
    item: pytest.Item,
    call: pytest.CallInfo[None],
) -> Generator[None, pytest.TestReport, pytest.TestReport]:
    """Persist reports after pytest captures each test phase's diagnostics."""
    report = yield
    case_id = sha256(item.nodeid.encode()).hexdigest()[:20]
    directory = item.config.stash[RUN_DIRECTORY] / case_id
    item.config.stash[SESSION_REPORTS].setdefault(item.nodeid, {})[report.when] = report
    try:
        write_pytest_report(directory, report)
        if EVIDENCE_DIRECTORY in item.stash and item.stash[EVIDENCE_DIRECTORY] != directory:
            write_pytest_report(item.stash[EVIDENCE_DIRECTORY], report)
    except (OSError, TypeError, ValueError) as error:
        diagnostic = f"Evidence write failed for {item.nodeid} ({report.when}): {error}"
        item.config.stash[EVIDENCE_ERRORS].append(diagnostic)
        original = report.longreprtext
        report.outcome = "failed"
        report.longrepr = f"{original}\n{diagnostic}"
    return report


@pytest.fixture(scope="session", autouse=True)
def configured_services(request: pytest.FixtureRequest) -> None:
    """Share explicit Hydra provider settings with service integration tests."""
    name = request.config.getoption("rag_config")
    if name is not None:
        register_test_runtime()
        configuration = load_configuration(
            name,
            overrides=tuple(request.config.getoption("config_override")),
            configuration_path=request.config.getoption("hydra_config_dir"),
        )
        configure_runtime_services(configuration)
        configure_postgres_services(configuration)
        directory = request.config.stash[RUN_DIRECTORY]
        (directory / "configuration.json").write_text(
            json.dumps(sanitized(asdict(configuration)), ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        if configuration.postgres is None:
            raise ValueError("Test configuration must contain PostgreSQL settings.")
        configure_postgres(configuration.postgres.url)


def pytest_collection_modifyitems(
    config: pytest.Config,
    items: list[pytest.Item],
) -> None:
    """Skip every real-LLM test unless the operator explicitly opts in.

    Args:
        config: Active pytest configuration.
        items: Collected test items.

    """
    run_real_llm = config.getoption("--run-real-llm")
    for item in items:
        case_id = sha256(item.nodeid.encode()).hexdigest()[:20]
        directory = config.stash[RUN_DIRECTORY] / case_id
        directory.mkdir(exist_ok=True)
        item.stash[EVIDENCE_DIRECTORY] = directory
    if run_real_llm:
        if config.getoption("capture") == "no":
            raise pytest.UsageError(
                "Real-LLM tests require output capture; remove -s/--capture=no."
            )
        return
    skip = pytest.mark.skip(reason="requires both -m real_llm and --run-real-llm")
    for item in items:
        if "real_llm" in item.keywords:
            item.add_marker(skip)
