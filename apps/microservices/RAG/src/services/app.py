"""CLI entry point using the Lambda-master execution and persistence services."""

import argparse
import json
from collections.abc import Callable, Sequence
from contextlib import closing
from functools import partial
from pathlib import Path
from uuid import uuid4

from langchain_core.language_models import BaseChatModel

from domain.events import SessionRequest
from domain.models import ParticipantDefinition
from infrastructure.configuration import (
    CONFIGURATION_BASE,
    DEFAULT_CONFIGURATION_PATH,
    CrewConfiguration,
    load_configuration,
)
from infrastructure.execution_lease import LeaseHeartbeat
from infrastructure.model_provider import create_chat_model
from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.repository import BusinessRepository
from infrastructure.tracing import JsonlTraceSink, Tracer
from services.debugging import (
    BreakpointLog,
    DebugPause,
    pdb_pause,
)
from services.execution import execute_session
from services.outputs import (
    current_stage,
    export_session_markdown,
    selection_status,
    write_execution_output,
)
from services.workflow import CrewState


def _create_model(
    participant: ParticipantDefinition,
    *,
    configuration: CrewConfiguration,
) -> BaseChatModel:
    """Create the configured production model for one participant."""
    if configuration.credentials is None or configuration.model is None:
        raise ValueError(
            "CLI model execution requires explicit Hydra credentials and model "
            "configuration."
        )
    return create_chat_model(configuration, model_name=participant.deployment)


def main(
    argv: Sequence[str] | None = None,
    *,
    root: Path | None = None,
    model_factory: Callable[[ParticipantDefinition], BaseChatModel] | None = None,
    debug_pause: DebugPause = pdb_pause,
) -> None:
    """Run CLI commands through the Lambda-master services.

    The default catalogue comes from the master. Output files stay under the
    invocation directory; an explicit root selects both for embedding callers.
    Business migrations must already be applied, as required by the master.
    """
    arguments = _create_parser().parse_args(argv)
    output_root = (root or Path.cwd()).resolve()
    catalog_root = CONFIGURATION_BASE if root is None else root.resolve()
    overrides = tuple(arguments.config_override)
    if arguments.database is not None:
        overrides += (f"postgres.url={json.dumps(arguments.database)}",)
    configuration = load_configuration(
        arguments.config_name,
        overrides=overrides,
        configuration_path=arguments.hydra_config_dir,
    )
    if configuration.postgres is None:
        raise ValueError("CLI requires explicitly configured PostgreSQL.")
    request: SessionRequest | None = None
    if arguments.command == "start":
        if configuration.cli is None:
            raise ValueError("CLI start requires the Hydra cli group.")
        request = SessionRequest(
            request_id=str(uuid4()),
            session_id=str(uuid4()),
            thread_id=str(uuid4()),
            tenant_id=arguments.tenant_id,
            user_id=arguments.user_id,
            context_id=arguments.context_id,
            squad_id=arguments.squad_id,
            challenge=arguments.challenge,
            information=tuple(arguments.information),
            constraints=tuple(arguments.constraint),
            step_limit=(
                configuration.cli.step_limit
                if arguments.step_limit is None
                else arguments.step_limit
            ),
        )
    with closing(
        PostgresRepository(
            configuration.postgres.url, pool_size=configuration.postgres.pool_size
        )
    ) as repository:
        if arguments.command == "show":
            session = repository.get_session(arguments.session_id)
            artifacts = repository.list_artifacts(arguments.session_id)
            print(
                json.dumps(
                    {
                        "session": session.model_dump(mode="json"),
                        "current_stage": current_stage(session.status, artifacts),
                        "selection_status": selection_status(session.status, artifacts),
                        "artifacts": [
                            artifact.model_dump(mode="json") for artifact in artifacts
                        ],
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return
        if arguments.command == "export":
            markdown = export_session_markdown(repository, arguments.session_id)
            Path(arguments.output).write_text(markdown, encoding="utf-8")
            return
        if request is None:
            raise RuntimeError("CLI start request was not validated.")
        if model_factory is None:
            model_factory = partial(_create_model, configuration=configuration)
        breakpoint_log = (
            BreakpointLog(
                output_root / "traces" / request.squad_id / request.session_id
                / "breakpoints.log"
            )
            if arguments.debug_breakpoints
            else None
        )
        tracer = Tracer(
            trace_id=str(uuid4()),
            session_id=request.session_id,
            thread_id=request.thread_id,
            sink=JsonlTraceSink(
                output_root / "traces" / request.squad_id / request.session_id
                / "trace.jsonl"
            ),
        )
        owner_id = str(uuid4())
        claim = repository.claim_request(
            request_id=request.request_id,
            session_id=request.session_id,
            payload_hash=request.payload_hash(),
            owner_id=owner_id,
            lease_seconds=configuration.cli.request_lease_seconds,
        )
        if not claim.acquired:
            raise RuntimeError("The CLI could not acquire its execution lease.")
        completed_state: CrewState | None = None

        def capture_result(state: CrewState) -> None:
            """Receive the state produced by the single shared workflow."""
            nonlocal completed_state
            completed_state = state

        with repository.execution_scope(
            request.request_id, request.session_id, owner_id
        ):
            heartbeat = LeaseHeartbeat(
                repository, request.request_id, owner_id,
                configuration.cli.request_lease_seconds,
            )
            heartbeat.start()
            output_attempted = False
            try:
                with open_checkpointer(configuration.postgres.url) as checkpointer:
                    execute_session(
                        request,
                        repository=repository,
                        checkpointer=checkpointer,
                        tracer=tracer,
                        model_factory=model_factory,
                        root=catalog_root,
                        configuration=configuration,
                        debug_breakpoints=arguments.debug_breakpoints,
                        debug_pause=debug_pause,
                        debug_output=breakpoint_log,
                        output_root=output_root,
                        result_callback=capture_result,
                    )
                if completed_state is None:
                    raise RuntimeError("Shared execution did not return its state.")
                heartbeat.raise_if_failed()
                output_attempted = True
                _write_outputs(repository, request, output_root, tracer)
                repository.complete_request(request.request_id, owner_id)
            except BaseException as error:
                if output_attempted:
                    _record_secondary_failure(
                        repository,
                        session_id=request.session_id,
                        stage="output",
                        error=error,
                        primary_error=error,
                    )
                else:
                    try:
                        repository.get_session(request.session_id)
                    except KeyError:
                        error.add_note("No session was persisted to export.")
                    else:
                        try:
                            _write_outputs(repository, request, output_root, tracer)
                        except (Exception, KeyboardInterrupt) as output_error:
                            _record_secondary_failure(
                                repository,
                                session_id=request.session_id,
                                stage="output",
                                error=output_error,
                                primary_error=error,
                            )
                try:
                    repository.fail_request(request.request_id, owner_id, error)
                except Exception as persistence_error:
                    error.add_note(
                        f"Request failure persistence failed: {persistence_error}"
                    )
                raise
            finally:
                heartbeat.stop()
    print(json.dumps(completed_state, ensure_ascii=False, indent=2, default=str))


def _write_outputs(
    repository: BusinessRepository,
    request: SessionRequest,
    root: Path,
    tracer: Tracer,
) -> None:
    """Export persisted execution data without rerunning models or the workflow."""
    tracer.emit(
        "application.output.started", component="application", stage="output",
        payload={"session_id": request.session_id},
    )
    destination = write_execution_output(
        repository=repository,
        session_id=request.session_id,
        output_directory=(root / "outputs" / request.squad_id).resolve(),
    )
    tracer.emit(
        "application.output.completed", component="application", stage="output",
        payload={"path": str(destination)},
    )


def _record_secondary_failure(
    repository: BusinessRepository,
    *,
    session_id: str,
    stage: str,
    error: BaseException,
    primary_error: BaseException,
) -> None:
    """Persist a secondary failure without replacing the primary exception.

    Args:
        repository: Business-record repository.
        session_id: Session receiving the failure artifact.
        stage: Boundary stage that failed.
        error: Secondary failure to persist.
        primary_error: Exception that must continue propagating.
    """
    try:
        repository.record_failure(
            session_id=session_id,
            stage=stage,
            error=error,
        )
    except Exception as persistence_error:
        primary_error.add_note(
            "Failure persistence also failed: "
            f"{type(persistence_error).__name__}: {persistence_error}"
        )
    if error is not primary_error:
        primary_error.add_note(
            f"Secondary failure in {stage}: {type(error).__name__}: {error}"
        )


def _create_parser() -> argparse.ArgumentParser:
    """Create the strict CLI parser and its supported commands.

    Returns:
        Configured command-line parser.
    """
    parser = argparse.ArgumentParser(prog="poc")
    parser.add_argument(
        "--database",
        default=None,
        help="Explicit PostgreSQL connection string; never a SQLite file.",
    )
    parser.add_argument("--config-name", default="crew_cli")
    parser.add_argument("--hydra-config-dir", type=Path, default=DEFAULT_CONFIGURATION_PATH)
    parser.add_argument("--config-override", action="append", default=[])
    subcommands = parser.add_subparsers(dest="command", required=True)

    start = subcommands.add_parser("start")
    start.add_argument("squad_id")
    start.add_argument("challenge")
    start.add_argument("--tenant-id", required=True)
    start.add_argument("--user-id", required=True)
    start.add_argument("--context-id", required=True)
    start.add_argument("--information", action="append", default=[])
    start.add_argument("--constraint", action="append", default=[])
    _add_runtime_options(start)

    show = subcommands.add_parser("show")
    show.add_argument("session_id")

    export = subcommands.add_parser("export")
    export.add_argument("session_id")
    export.add_argument("output")

    return parser


def _add_runtime_options(parser: argparse.ArgumentParser) -> None:
    """Add model-backed runtime options to the start command.

    Args:
        parser: Subcommand parser receiving model-backed options.
    """
    parser.add_argument(
        "--step-limit",
        type=int,
        default=None,
    )
    parser.add_argument(
        "--debug-breakpoints",
        action="store_true",
        help="pause at didactic execution boundaries with pdb",
    )
