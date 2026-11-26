"""Tests for local CLI presentation without model construction."""

import json
import shutil
from collections.abc import Callable, Iterator, Mapping, Sequence
from contextlib import ExitStack, closing
from pathlib import Path
from types import FrameType

import psycopg
import pytest
from fakes import ScriptedChatModel, ScriptedResponse
from postgres_support import owned_postgres_repository, postgres_database
from pydantic import ValidationError
from scenarios import workflow_scripts

from domain.models import ParticipantDefinition
from infrastructure.postgres_repository import PostgresRepository
from services.app import main
from services.outputs import write_execution_output


@pytest.fixture
def owned_repository() -> Iterator[Callable[[str, str], PostgresRepository]]:
    """Keep each explicitly claimed test repository open until fixture teardown."""
    with ExitStack() as resources:
        def create(connection_info: str, session_id: str) -> PostgresRepository:
            """Open the real PostgreSQL repository under its required lease."""
            return resources.enter_context(
                owned_postgres_repository(connection_info, session_id)
            )

        yield create


def _model_factory(
    scripts: Mapping[str, Sequence[ScriptedResponse]],
    created_models: dict[str, ScriptedChatModel] | None = None,
) -> Callable[[ParticipantDefinition], ScriptedChatModel]:
    """Create participant-isolated scripted models for an application execution."""

    def create(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Create one model from the selected participant's script."""
        model = ScriptedChatModel(
            messages=iter(scripts[participant.id]),
            disable_streaming=True,
        )
        if created_models is not None:
            created_models[participant.id] = model
        return model

    return create


def _only_session_id(database: str) -> str:
    """Return the sole session ID persisted by one isolated application test."""
    with closing(psycopg.connect(database)) as connection:
        rows = connection.execute("SELECT id FROM sessions").fetchall()
    assert len(rows) == 1
    return str(rows[0][0])


@pytest.mark.parametrize(
    "squad_id",
    [
        "technical-incident-triage",
        "technical-incident-triage-early-facilitation",
    ],
)
def test_start_runs_full_application_then_reopens_shows_and_exports(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    squad_id: str,
) -> None:
    """Run both configured processes through the same CLI, restart, and export."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "crew")
    scripts = workflow_scripts("unused-for-advance", action="advance")
    created_models: dict[str, ScriptedChatModel] = {}

    main(
        [
            "--database",
            str(database),
            "start",
            squad_id,
            "Runtime challenge",
            "--tenant-id",
            "tests",
            "--user-id",
            "cli",
            "--context-id",
            "runtime",
            "--information",
            "Runtime fact",
            "--constraint",
            "Runtime constraint",
        ],
        root=tmp_path,
        model_factory=_model_factory(scripts, created_models),
    )
    start_payload = json.loads(capsys.readouterr().out)
    execution_directories = tuple(
        (tmp_path / "outputs" / squad_id).iterdir()
    )
    assert len(execution_directories) == 1
    session_id = execution_directories[0].name

    reopened = PostgresRepository(database)
    session = reopened.get_session(session_id)
    artifacts = reopened.list_artifacts(session_id)
    assert session.challenge == "Runtime challenge"
    assert session.information == ("Runtime fact",)
    assert session.constraints == ("Runtime constraint",)
    assert session.status in {"completed", "completed_with_divergence"}
    assert start_payload["selection_status"] == "selected"
    assert not tuple((tmp_path / "traces" / squad_id).glob("*/breakpoints.log"))
    assert {artifact.type for artifact in artifacts} >= {
        "invocation",
        "alternative",
        "assessment",
        "facilitator_movement",
        "selection_result",
    }
    model_requests = sum(
        len(model.received_requests) for model in created_models.values()
    )

    main(["--database", str(database), "show", session_id], root=tmp_path)
    shown = json.loads(capsys.readouterr().out)
    export_path = tmp_path / "reopened.md"
    main(
        ["--database", str(database), "export", session_id, str(export_path)],
        root=tmp_path,
    )

    assert shown["session"]["challenge"] == "Runtime challenge"
    assert shown["selection_status"] == "selected"
    assert "Runtime challenge" in export_path.read_text(encoding="utf-8")
    assert sum(len(model.received_requests) for model in created_models.values()) == (
        model_requests
    )


def test_debug_breakpoints_explain_concrete_files_artifacts_and_business_frames(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Exercise every debug boundary without opening an interactive pdb session."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "debug")
    paused_functions: list[str] = []

    def record_pause(frame: FrameType) -> None:
        """Record the business frame selected for each debugger pause."""
        paused_functions.append(frame.f_code.co_name)

    main(
        [
            "--database",
            str(database),
            "start",
            "technical-incident-triage",
            "Debug challenge",
            "--tenant-id",
            "tests",
            "--user-id",
            "cli",
            "--context-id",
            "debug",
            "--debug-breakpoints",
        ],
        root=tmp_path,
        model_factory=_model_factory(
            workflow_scripts("unused-for-debug", action="advance")
        ),
        debug_pause=record_pause,
    )

    captured = capsys.readouterr()
    assert json.loads(captured.out)["selection_status"] == "selected"
    assert len(paused_functions) == 21
    assert set(paused_functions) == {
        "execute_session",
        "_invoke_agent",
        "_record_model",
        "_debug_selection_input",
        "select",
    }
    assert "DEBUG BREAKPOINT: Catalog loaded" in captured.err
    assert "DEBUG BREAKPOINT: Before agent invocation" in captured.err
    assert "DEBUG BREAKPOINT: Agent response validated" in captured.err
    assert "DEBUG BREAKPOINT: Before business artifact persistence" in captured.err
    assert "DEBUG BREAKPOINT: Deterministic minimax input" in captured.err
    assert "DEBUG BREAKPOINT: Final result persisted" in captured.err
    assert "Módulo: services.execution" in captured.err
    assert "Função: execute_session" in captured.err
    assert "Função: _invoke_agent" in captured.err
    assert "Função: _record_model" in captured.err
    assert "Função: _debug_selection_input" in captured.err
    assert "Função: create_workflow.<locals>.select" in captured.err
    assert "Arquivo: src/services/execution.py" in captured.err
    assert "Arquivo: src/services/workflow.py" in captured.err
    assert "Linha:" in captured.err
    assert "Posição no processo:" in captured.err
    assert "Responsável:" in captured.err
    assert "crew_catalog.yaml#catalog.participants" in captured.err
    assert "crew_catalog.yaml#catalog.squads.technical-incident-triage" in captured.err
    assert "crew_catalog.yaml#catalog.methods.minimax" in captured.err
    assert (
        "'authorial_files': ('config/hydra/crew_catalog.yaml',)" in captured.err
    )
    with closing(PostgresRepository(database)) as repository:
        invocations = [
            artifact
            for artifact in repository.list_artifacts(_only_session_id(database))
            if artifact.type == "invocation"
        ]
    assert len(invocations) == 5
    assert all(
        artifact.data["material_references"] == [{
            "id": "minimax", "version": "1", "path": "config/hydra/crew_catalog.yaml",
        }]
        for artifact in invocations
    )
    assert "'type': 'alternative'" in captured.err
    assert "'type': 'assessment'" in captured.err
    assert "'task':" in captured.err
    assert "'received_response':" in captured.err
    assert "'assessment_matrix':" in captured.err
    assert "'worst_declared_loss':" in captured.err
    assert "'computed_selection':" in captured.err
    assert "'persisted_selection':" in captured.err
    assert "'database':" in captured.err
    assert "'table': 'artifacts'" in captured.err
    assert "execution.json" in captured.err
    assert "result.md" in captured.err
    assert "pp invocation" in captured.err
    assert "pp model" in captured.err
    assert "Comparações:" in captured.err
    assert "esperado:" in captured.err
    assert "observado:" in captured.err
    assert "Confirma a tarefa e os IDs autorizados persistidos." in captured.err
    assert "[FAIL]" not in captured.err
    breakpoint_logs = tuple(
        tmp_path.glob(
            "traces/technical-incident-triage/*/breakpoints.log"
        )
    )
    assert len(breakpoint_logs) == 1
    assert breakpoint_logs[0].read_text(encoding="utf-8") == captured.err
    assert captured.err.count("DEBUG BREAKPOINT:") == 21
    assert breakpoint_logs[0].with_name("trace.jsonl").is_file()


def test_first_debug_breakpoint_is_persisted_before_abort(tmp_path: Path) -> None:
    """Keep the catalog output when debugging aborts before session creation."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")

    def abort_debugging(_frame: FrameType) -> None:
        """Represent quitting the first interactive pdb session."""
        raise KeyboardInterrupt

    with pytest.raises(KeyboardInterrupt):
        main(
            [
                "--database",
                postgres_database(tmp_path / "debug"),
                "start",
                "technical-incident-triage",
                "Debug challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "debug-abort",
                "--debug-breakpoints",
            ],
            root=tmp_path,
            debug_pause=abort_debugging,
        )

    breakpoint_logs = tuple(
        tmp_path.glob(
            "traces/technical-incident-triage/*/breakpoints.log"
        )
    )
    assert len(breakpoint_logs) == 1
    audit = breakpoint_logs[0].read_text(encoding="utf-8")
    assert audit.count("DEBUG BREAKPOINT:") == 1
    assert "DEBUG BREAKPOINT: Catalog loaded" in audit
    trace = breakpoint_logs[0].with_name("trace.jsonl")
    assert trace.is_file()
    assert trace.read_text(encoding="utf-8") == ""


def test_start_persists_agent_construction_failure(tmp_path: Path) -> None:
    """Persist a failed session when explicit model construction fails."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "construction-failure")

    def fail_model_construction(
        participant: ParticipantDefinition,
    ) -> ScriptedChatModel:
        """Fail before any participant agent can be compiled."""
        raise OSError(f"Cannot construct model for {participant.id}.")

    with pytest.raises(OSError, match="Cannot construct model"):
        main(
            [
                "--database",
                str(database),
                "start",
                "technical-incident-triage",
                "Runtime challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "construction-failure",
            ],
            root=tmp_path,
            model_factory=fail_model_construction,
        )

    session_id = _only_session_id(database)
    repository = PostgresRepository(database)
    assert repository.get_session(session_id).status == "failed"
    failure = next(
        artifact
        for artifact in repository.list_artifacts(session_id)
        if artifact.type == "failure"
    )
    assert failure.data["stage"] == "execution"
    assert "Cannot construct model" in failure.data["message"]


@pytest.mark.parametrize("step_limit", [0, -1])
def test_start_rejects_invalid_step_limit_before_persistence(
    tmp_path: Path, step_limit: int,
) -> None:
    """Reject invalid requests before creating sessions, leases, models or traces."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "initialization-failure")
    created_models: dict[str, ScriptedChatModel] = {}
    scripts = workflow_scripts("unused", action="advance")

    with pytest.raises(ValidationError) as captured:
        main(
            [
                "--database",
                str(database),
                "start",
                "technical-incident-triage",
                "Runtime challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "initialization-failure",
                "--step-limit",
                str(step_limit),
            ],
            root=tmp_path,
            model_factory=_model_factory(scripts, created_models),
        )

    assert any(
        error["loc"] == ("step_limit",) and error["type"] == "greater_than"
        for error in captured.value.errors()
    )
    assert created_models == {}
    with psycopg.connect(database) as connection:
        assert connection.execute("SELECT count(*) FROM sessions").fetchone() == (0,)
        assert connection.execute(
            "SELECT count(*) FROM execution_requests"
        ).fetchone() == (0,)
    assert not (tmp_path / "traces").exists()
    assert not (tmp_path / "outputs").exists()


def test_start_persists_workflow_failure_and_completed_work(tmp_path: Path) -> None:
    """Materialize diagnostics while preserving work completed before model failure."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "workflow-failure")
    scripts = workflow_scripts("unused", action="advance")
    scripts["experiment_design"] = scripts["experiment_design"][:1]

    with pytest.raises(RuntimeError, match="evaluated alternatives"):
        main(
            [
                "--database",
                str(database),
                "start",
                "technical-incident-triage",
                "Runtime challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "workflow-failure",
            ],
            root=tmp_path,
            model_factory=_model_factory(scripts),
        )

    session_id = _only_session_id(database)
    repository = PostgresRepository(database)
    artifacts = repository.list_artifacts(session_id)
    assert repository.get_session(session_id).status == "failed"
    assert len([item for item in artifacts if item.type == "alternative"]) == 2
    assert any(
        item.type == "failure" and item.data["stage"] == "evaluation"
        for item in artifacts
    )
    assert (tmp_path / "outputs/technical-incident-triage" / session_id).is_dir()


def test_start_records_projection_failure_after_business_completion(
    tmp_path: Path,
) -> None:
    """Keep the terminal business result when its filesystem projection fails."""
    project_root = Path(__file__).resolve().parents[1]
    shutil.copytree(project_root / "config", tmp_path / "config")
    database = postgres_database(tmp_path / "projection-failure")
    (tmp_path / "outputs").write_text("blocks output directory", encoding="utf-8")
    scripts = workflow_scripts("unused", action="advance")

    with pytest.raises(OSError):
        main(
            [
                "--database",
                str(database),
                "start",
                "technical-incident-triage",
                "Runtime challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "projection-failure",
            ],
            root=tmp_path,
            model_factory=_model_factory(scripts),
        )

    session_id = _only_session_id(database)
    repository = PostgresRepository(database)
    assert repository.get_session(session_id).status in {
        "completed",
        "completed_with_divergence",
    }
    assert any(
        item.type == "failure" and item.data["stage"] == "output"
        for item in repository.list_artifacts(session_id)
    )


def test_show_prints_session_snapshot_and_all_artifacts(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    owned_repository: Callable[[str, str], PostgresRepository],
) -> None:
    """Present the complete persisted business view for one session."""
    database = postgres_database(tmp_path / "show")
    repository = owned_repository(database, "session")
    repository.create_session(
        session_id="session",
        thread_id="thread",
        challenge="Challenge",
        information=("Fact",),
        constraints=("Constraint",),
        participants={"id": "participants", "version": "1"},
        composition={"squad": {"id": "squad", "version": "1"}},
    )
    repository.record_artifact(
        artifact_id="invocation",
        session_id="session",
        type="invocation",
        author_id="problem_discovery",
        data={"stage": "fanout"},
    )

    main(["--database", str(database), "show", "session"])

    output = json.loads(capsys.readouterr().out)
    assert output["session"]["id"] == "session"
    assert output["session"]["participants"] == {"id": "participants", "version": "1"}
    assert output["session"]["composition"] == {
        "squad": {"id": "squad", "version": "1"}
    }
    assert output["current_stage"] == "fanout"
    assert output["selection_status"] == "pending"
    assert output["artifacts"][0]["id"] == "invocation"
    assert output["artifacts"][0]["data"]["stage"] == "fanout"


def test_export_writes_all_persisted_artifacts(
    tmp_path: Path,
    owned_repository: Callable[[str, str], PostgresRepository],
) -> None:
    """Export the complete persisted artifact list without invoking a model."""
    database = postgres_database(tmp_path / "export")
    output = tmp_path / "session.md"
    repository = owned_repository(database, "session")
    repository.create_session(
        session_id="session",
        thread_id="thread",
        challenge="Challenge",
        information=(),
        constraints=(),
        participants={"id": "participants", "version": "1"},
        composition={"squad": {"id": "squad", "version": "1"}},
    )
    repository.record_artifact(
        artifact_id="selection",
        session_id="session",
        type="selection_result",
        author_id=None,
        data={"status": "selected"},
    )

    main(["--database", str(database), "export", "session", str(output)])

    markdown = output.read_text(encoding="utf-8")
    assert "# Session session" in markdown
    assert "## Participant snapshot" in markdown
    assert "## Composition snapshot" in markdown
    assert '"id": "participants"' in markdown
    assert "### selection_result: `selection`" in markdown
    assert '"status": "selected"' in markdown


@pytest.mark.parametrize("command", ["show", "export"])
def test_read_commands_reject_missing_database_without_creating_it(
    tmp_path: Path,
    command: str,
) -> None:
    """Reject missing business tables without initializing them in read commands."""
    database = postgres_database(tmp_path / "missing", initialize=False)
    arguments = ["--database", str(database), command, "session"]
    if command == "export":
        arguments.append(str(tmp_path / "session.md"))

    with pytest.raises(psycopg.errors.UndefinedTable, match="sessions"):
        main(arguments)

    with psycopg.connect(database) as connection:
        assert connection.execute(
            "SELECT to_regclass('sessions')"
        ).fetchone() == (None,)


def test_show_preserves_the_persisted_selection_result(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    owned_repository: Callable[[str, str], PostgresRepository],
) -> None:
    """Present the selection status recorded by a minimax execution.

    Args:
        tmp_path: Temporary database location.
        capsys: Captured command-line output.
    """
    database = postgres_database(tmp_path / "selection")
    repository = owned_repository(database, "selection")
    repository.create_session(
        session_id="selection",
        thread_id="thread",
        challenge="Challenge",
        information=(),
        constraints=(),
        participants={"id": "participants", "version": "1"},
        composition={"squad": {"id": "squad", "version": "1"}},
    )
    repository.update_status("selection", "running")
    repository.record_artifact(
        artifact_id="selection-result",
        session_id="selection",
        type="selection_result",
        author_id=None,
        data={"status": "selected"},
    )
    repository.update_status("selection", "completed", result="Selection result")

    main(["--database", str(database), "show", "selection"])

    output = json.loads(capsys.readouterr().out)
    assert output["current_stage"] == "completed"
    assert output["selection_status"] == "selected"


def test_execution_output_contains_json_and_markdown(
    tmp_path: Path,
    owned_repository: Callable[[str, str], PostgresRepository],
) -> None:
    """Materialize both conventional output files from persisted records."""
    repository = owned_repository(
        postgres_database(tmp_path / "execution"), "execution"
    )
    repository.create_session(
        session_id="execution",
        thread_id="thread",
        challenge="Challenge",
        information=("Fact",),
        constraints=("Constraint",),
        participants={"id": "participants"},
        composition={"squad": {"id": "technical-incident-triage"}},
    )
    repository.record_failure(
        session_id="execution",
        stage="test",
        error=RuntimeError("expected failure"),
    )

    execution_directory = write_execution_output(
        repository=repository,
        session_id="execution",
        output_directory=tmp_path / "outputs/technical-incident-triage",
    )

    payload = json.loads(
        (execution_directory / "execution.json").read_text(encoding="utf-8")
    )
    markdown = (execution_directory / "result.md").read_text(encoding="utf-8")
    assert payload["session"]["composition"]["squad"]["id"] == (
        "technical-incident-triage"
    )
    assert payload["session"]["information"] == ["Fact"]
    assert payload["session"]["status"] == "failed"
    assert payload["artifacts"][0]["type"] == "failure"
    assert "# Session execution" in markdown

    with pytest.raises(FileExistsError):
        write_execution_output(
            repository=repository,
            session_id="execution",
            output_directory=tmp_path / "outputs/technical-incident-triage",
        )


def test_invalid_squad_does_not_interrupt_existing_session(
    tmp_path: Path,
    owned_repository: Callable[[str, str], PostgresRepository],
) -> None:
    """Validate the selected squad before reconciling incomplete sessions."""
    database = postgres_database(tmp_path / "invalid-squad")
    repository = owned_repository(database, "existing")
    repository.create_session(
        session_id="existing",
        thread_id="existing-thread",
        challenge="Existing challenge",
        information=(),
        constraints=(),
        participants={},
        composition={},
    )

    with pytest.raises(FileNotFoundError):
        main(
            [
                "--database",
                str(database),
                "start",
                "missing-squad",
                "New challenge",
                "--tenant-id",
                "tests",
                "--user-id",
                "cli",
                "--context-id",
                "invalid-squad",
            ]
        )

    assert repository.get_session("existing").status == "created"
