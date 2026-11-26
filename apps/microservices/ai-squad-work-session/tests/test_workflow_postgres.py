"""Workflow parity tests against PostgreSQL business and checkpoint storage."""

import json
import os
import shutil
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from uuid import uuid4

import pytest
from dotenv import load_dotenv
from fakes import (
    InMemoryTraceSink,
    ModelRequestDump,
    ScenarioStep,
    ScriptedChatModel,
    with_request_dump,
)
from langchain_core.messages import AIMessage
from scenarios import (
    SPECIALIST_IDS,
    alternative_response,
    facilitation_response,
    workflow_scripts,
)

from infrastructure.postgres_checkpoints import open_checkpointer
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.tracing import TraceEvent, Tracer
from services.catalog import (
    Catalog,
    create_agents,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.workflow import create_workflow, initial_state

PROJECT_ROOT = Path(__file__).resolve().parents[1]
load_dotenv(PROJECT_ROOT / ".env")
pytestmark = pytest.mark.integration
CHALLENGE = "Choose a safe response to a production incident."
INFORMATION = ("The regression started after the latest release.",)
CONSTRAINTS = ("No automated production changes.",)


@dataclass(frozen=True)
class InteractionCase:
    """Declare one complete participant-interaction scenario."""

    name: str
    action: str = "advance"
    revision_targets: tuple[str, ...] = ()
    early: bool = False
    omit_facilitator: bool = False
    restricted: bool = False
    selection_status: str = "selected"
    specialist_ids: tuple[str, ...] = SPECIALIST_IDS


INTERACTION_CASES = (
    InteractionCase("advance"),
    InteractionCase("review-one", "review", ("experiment_design",)),
    InteractionCase("review-both", "review", SPECIALIST_IDS),
    InteractionCase("end", "end", selection_status="not_requested"),
    InteractionCase("early-advance", early=True),
    InteractionCase(
        "early-review",
        "review",
        ("experiment_design",),
        early=True,
    ),
    InteractionCase(
        "early-end",
        "end",
        early=True,
        selection_status="not_requested",
    ),
    InteractionCase("no-facilitator", omit_facilitator=True),
    InteractionCase("restricted-context", restricted=True),
    InteractionCase("divergence"),
    InteractionCase("tie", selection_status="tie"),
    InteractionCase("insufficient", selection_status="blocked"),
    InteractionCase("one-specialist", specialist_ids=("problem_discovery",)),
    InteractionCase(
        "three-specialists-review-two",
        "review",
        ("experiment_design", "feasibility"),
        specialist_ids=(*SPECIALIST_IDS, "feasibility"),
    ),
)


def _database_url() -> str:
    """Return the required MiniStack PostgreSQL connection string."""
    value = os.environ.get("CREW_DATABASE_URL", "").strip()
    if not value:
        raise RuntimeError("Workflow integration requires CREW_DATABASE_URL.")
    return value


def _catalog(squad_id: str = "technical-incident-triage") -> Catalog:
    """Load one authored standalone Lambda squad."""
    return load_catalog(squad_id, root=PROJECT_ROOT)


def _models_and_agents(
    catalog: Catalog,
    scripts: Mapping[str, Sequence[AIMessage | ScenarioStep | BaseException]],
) -> tuple[dict[str, ScriptedChatModel], dict[str, object]]:
    """Create participant-isolated models and real Deep Agents."""
    models = {
        participant_id: ScriptedChatModel(
            messages=iter(scripts[participant_id]),
            disable_streaming=True,
        )
        for participant_id in catalog.participants
    }
    return models, create_agents(catalog, models)


def _run(
    repository: PostgresRepository,
    *,
    session_id: str,
    scripts: Mapping[str, Sequence[AIMessage | ScenarioStep | BaseException]],
    challenge: str = CHALLENGE,
    catalog: Catalog | None = None,
    trace_sink: InMemoryTraceSink | None = None,
) -> tuple[dict[str, object], dict[str, ScriptedChatModel]]:
    """Run one workflow through real PostgreSQL records and checkpoints."""
    selected_catalog = catalog or _catalog()
    models, agents = _models_and_agents(selected_catalog, scripts)
    request_id = str(uuid4())
    owner_id = str(uuid4())
    thread_id = str(uuid4())
    repository.claim_request(
        request_id=request_id,
        session_id=session_id,
        payload_hash="a" * 64,
        owner_id=owner_id,
        lease_seconds=120,
    )
    sink = trace_sink or InMemoryTraceSink()
    tracer = Tracer(
        trace_id=str(uuid4()),
        session_id=session_id,
        thread_id=thread_id,
        sink=sink,
    )
    with repository.execution_scope(request_id, session_id, owner_id):
        repository.create_session(
            session_id=session_id,
            thread_id=thread_id,
            challenge=challenge,
            information=INFORMATION,
            constraints=CONSTRAINTS,
            participants=snapshot_catalog(selected_catalog),
            composition=snapshot_composition(selected_catalog),
        )
        with open_checkpointer(_database_url()) as checkpointer:
            workflow = create_workflow(
                catalog=selected_catalog,
                agents=agents,
                repository=repository,
                checkpointer=checkpointer,
                step_limit=25,
                tracer=tracer,
            )
            result = workflow.invoke(
                initial_state(
                    session_id=session_id,
                    thread_id=thread_id,
                    challenge=challenge,
                    information=INFORMATION,
                    constraints=CONSTRAINTS,
                ),
                config={"configurable": {"thread_id": thread_id}},
            )
    return result, models


@pytest.mark.parametrize("action", ["advance", "review", "end"])
def test_early_facilitation_preserves_configured_phase_order(action: str) -> None:
    """Execute every route of the authored early-facilitation composition."""
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action=action)
    if action in {"review", "end"}:
        for participant_id in SPECIALIST_IDS:
            del scripts[participant_id][1]
    try:
        result, _ = _run(
            repository,
            session_id=session_id,
            scripts=scripts,
            catalog=_catalog("technical-incident-triage-early-facilitation"),
        )
        artifacts = repository.list_artifacts(session_id)
        stages = [
            item.data["stage"] for item in artifacts if item.type == "invocation"
        ]
        assert stages[:3] == ["proposals", "proposals", "triage"]
        if action == "advance":
            assert stages[3:] == ["assess", "assess"]
            assert result["status"] == "completed"
        elif action == "review":
            assert stages[3:] == ["revise", "reassess", "reassess"]
            assert result["revision_round"] == 1
        else:
            assert stages == ["proposals", "proposals", "triage"]
            assert result["selection_status"] == "not_requested"
    finally:
        repository.close()


def test_composition_can_omit_facilitation() -> None:
    """Select a scored matrix without inserting an undeclared facilitator phase."""
    catalog = _catalog()
    phases = tuple(
        phase.model_copy(update={"next": "selection"})
        if phase.operation == "evaluation"
        else phase
        for phase in catalog.squad.process.phases
        if phase.operation in {"alternatives", "evaluation", "selection"}
    )
    catalog = replace(
        catalog,
        squad=catalog.squad.model_copy(
            update={
                "process": catalog.squad.process.model_copy(update={"phases": phases})
            }
        ),
    )
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    try:
        result, _ = _run(
            repository,
            session_id=session_id,
            catalog=catalog,
            scripts=workflow_scripts(session_id, action="advance"),
        )
        assert result["status"] == "completed"
        assert not any(
            item.author_id == "facilitator"
            for item in repository.list_artifacts(session_id)
        )
    finally:
        repository.close()


def test_phase_receives_only_declared_artifact_inputs() -> None:
    """Keep assessments out of facilitation when only alternatives are declared."""
    catalog = _catalog()
    phases = tuple(
        phase.model_copy(update={"inputs": ("initial_alternatives",)})
        if phase.operation == "facilitation"
        else phase
        for phase in catalog.squad.process.phases
    )
    catalog = replace(
        catalog,
        squad=catalog.squad.model_copy(
            update={
                "process": catalog.squad.process.model_copy(update={"phases": phases})
            }
        ),
    )
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    try:
        _run(
            repository,
            session_id=session_id,
            catalog=catalog,
            scripts=workflow_scripts(session_id, action="advance"),
        )
        artifacts = repository.list_artifacts(session_id)
        invocation = next(
            item
            for item in artifacts
            if item.type == "invocation" and item.author_id == "facilitator"
        )
        assert set(invocation.data["prior_artifact_ids"]) == {
            item.id for item in artifacts if item.type == "alternative"
        }
    finally:
        repository.close()


def test_review_freezes_revisions_and_isolates_model_context() -> None:
    """Reevaluate one frozen revised set without leaking peer-only context."""
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    try:
        result, models = _run(
            repository,
            session_id=session_id,
            scripts=workflow_scripts(session_id, action="review"),
        )
        artifacts = repository.list_artifacts(session_id)
        assert result["status"] == "completed"
        assert {
            (item.author_id, item.data["version"])
            for item in artifacts
            if item.type == "alternative"
        } == {
            ("problem_discovery", 1),
            ("experiment_design", 1),
            ("experiment_design", 2),
        }
        final = [
            item
            for item in artifacts
            if item.type == "assessment" and item.data["round"] == "final"
        ]
        assert len(final) == len(SPECIALIST_IDS) ** 2
        first_messages = "\n".join(
            str(message.content)
            for message in models["problem_discovery"].received_messages[0]
        )
        assert "Technical content from experiment_design" not in first_messages
        revision_messages = "\n".join(
            str(message.content)
            for message in models["experiment_design"].received_messages[2]
        )
        assert "Clarify evidence before production action." in revision_messages
        assert "Technical content from problem_discovery" not in revision_messages
    finally:
        repository.close()


def test_model_request_dumps_cover_every_context_boundary() -> None:
    """Expose and verify model inputs for proposal, evaluation and review phases."""
    session_id = str(uuid4())
    scripts = {
        participant_id: [_dumping_step(response) for response in responses]
        for participant_id, responses in workflow_scripts(
            session_id, action="review"
        ).items()
    }
    repository = PostgresRepository(_database_url())
    try:
        _, models = _run(repository, session_id=session_id, scripts=scripts)
        problem = models["problem_discovery"].received_requests
        experiment = models["experiment_design"].received_requests
        facilitator = models["facilitator"].received_requests
        for requests in (problem, experiment):
            proposal = _request_text(requests[0])
            evaluation = _request_text(requests[1])
            assert CHALLENGE in proposal
            assert "Technical content from problem_discovery" not in proposal
            assert "Technical content from experiment_design" not in proposal
            assert "Technical content from problem_discovery, version 1." in evaluation
            assert "Technical content from experiment_design, version 1." in evaluation
            assert '"type": "assessment"' not in evaluation
        facilitation = _request_text(facilitator[0])
        assert "problem_discovery assessed problem_discovery." in facilitation
        assert "experiment_design assessed experiment_design." in facilitation
        revision = _request_text(experiment[2])
        assert "Technical content from experiment_design, version 1." in revision
        assert "Technical content from problem_discovery, version 1." not in revision
        assert '"type": "assessment"' not in revision
        final_contexts = (_request_text(problem[2]), _request_text(experiment[3]))
        assert all(
            "Technical content from experiment_design, version 2." in context
            for context in final_contexts
        )
        assert all('"round": "initial"' not in context for context in final_contexts)
    finally:
        repository.close()


@pytest.mark.parametrize(
    ("source", "targets", "alternatives"),
    [
        ("unknown", ["experiment_design"], None),
        ("problem_discovery", [], None),
        ("problem_discovery", ["experiment_design"], ["unknown"]),
    ],
)
def test_invalid_facilitator_references_fail_at_boundary(
    source: str,
    targets: list[str],
    alternatives: list[str] | None,
) -> None:
    """Reject review references to unknown work or participants."""
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="review")
    scripts["facilitator"] = [
        facilitation_response(
            session_id,
            "review",
            source_participant_id=source,
            target_participant_ids=targets,
            alternative_ids=alternatives,
        )
    ]
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(RuntimeError, match="facilitation"):
            _run(repository, session_id=session_id, scripts=scripts)
        assert repository.get_session(session_id).status == "failed"
        assert any(
            item.type == "failure" for item in repository.list_artifacts(session_id)
        )
    finally:
        repository.close()


@pytest.mark.parametrize(
    ("stage", "participant_id", "response_count"),
    [
        ("evaluation", "experiment_design", 1),
        ("revision", "experiment_design", 2),
        ("reevaluation", "problem_discovery", 2),
    ],
)
def test_phase_failure_preserves_work_and_stage_correlation(
    stage: str,
    participant_id: str,
    response_count: int,
) -> None:
    """Preserve accepted artifacts and identify the exact failing invocation."""
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="review")
    scripts[participant_id] = scripts[participant_id][:response_count]
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(RuntimeError):
            _run(repository, session_id=session_id, scripts=scripts)
        artifacts = repository.list_artifacts(session_id)
        failure = next(
            item
            for item in artifacts
            if item.type == "failure" and item.data["stage"] == stage
        )
        assert failure.data["participant_id"] == participant_id
        assert failure.data["invocation_id"] is not None
        assert len([item for item in artifacts if item.type == "alternative"]) >= 2
    finally:
        repository.close()


def test_trace_records_linear_model_tool_and_route_events() -> None:
    """Trace ordered orchestration, model, tool and route boundaries."""
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="advance")
    scripts["experiment_design"].insert(
        0,
        AIMessage(
            content="",
            tool_calls=[
                {
                    "name": "read_file",
                    "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
                    "id": "trace-skill-read",
                    "type": "tool_call",
                }
            ],
        ),
    )
    sink = InMemoryTraceSink()
    repository = PostgresRepository(_database_url())
    try:
        _run(
            repository,
            session_id=session_id,
            scripts=scripts,
            trace_sink=sink,
        )
        assert [event.sequence for event in sink.events] == list(
            range(1, len(sink.events) + 1)
        )
        assert {
            "orchestrator.node.started",
            "orchestrator.route.completed",
            "agent.invocation.completed",
            "model.completed",
            "tool.completed",
        } <= {event.event for event in sink.events}
    finally:
        repository.close()


def test_trace_failure_does_not_replace_participant_failure() -> None:
    """Keep the participant exception primary when failure tracing also fails."""

    class FailedEventSink(InMemoryTraceSink):
        """Reject failure events after accepting ordinary events."""

        def write(self, event: TraceEvent) -> None:
            """Fail only while recording an active error."""
            if event.event.endswith(".failed"):
                raise OSError("Failure event trace rejected.")
            super().write(event)

    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="advance")
    scripts["problem_discovery"] = []
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(
            RuntimeError,
            match="problem_discovery authored",
        ) as captured:
            _run(
                repository,
                session_id=session_id,
                scripts=scripts,
                trace_sink=FailedEventSink(),
            )
        causes: list[BaseException] = []
        cause = captured.value.__cause__
        while cause is not None:
            causes.append(cause)
            cause = cause.__cause__
        assert any("response script exhausted" in str(error) for error in causes)
        failure = next(
            item
            for item in repository.list_artifacts(session_id)
            if item.type == "failure"
        )
        assert "response script exhausted" in failure.data["message"]
    finally:
        repository.close()


def test_workflow_uses_authored_non_contiguous_loss_scale() -> None:
    """Use the selected method's exact scale in prompts and validation."""
    catalog = _catalog()
    authored = replace(
        catalog,
        method=catalog.method.model_copy(
            update={
                "loss_scale": (0, 10, 20),
                "loss_rubric": {
                    "0": "No material loss.",
                    "10": "Material loss.",
                    "20": "Critical loss.",
                },
            }
        ),
    )
    scores = {
        participant_id: {"problem_discovery": 0, "experiment_design": 10}
        for participant_id in SPECIALIST_IDS
    }
    repository = PostgresRepository(_database_url())
    session_id = str(uuid4())
    try:
        result, models = _run(
            repository,
            session_id=session_id,
            catalog=authored,
            scripts=workflow_scripts(
                session_id,
                action="advance",
                initial_scores=scores,
            ),
        )
        assert result["selection_status"] == "selected"
        request = "\n".join(
            str(message.content)
            for message in models["problem_discovery"].received_messages[1]
        )
        assert "Valid values: [0, 10, 20]" in request
        assert "Critical loss." in request
    finally:
        repository.close()


def test_same_squad_keeps_successive_session_context_isolated() -> None:
    """Persist distinct challenges without changing authored composition."""
    repository = PostgresRepository(_database_url())
    first_id = str(uuid4())
    second_id = str(uuid4())
    try:
        _run(
            repository,
            session_id=first_id,
            challenge="Investigate latency.",
            scripts=workflow_scripts(first_id, action="advance"),
        )
        _run(
            repository,
            session_id=second_id,
            challenge="Investigate data loss.",
            scripts=workflow_scripts(second_id, action="advance"),
        )
        first = repository.get_session(first_id)
        second = repository.get_session(second_id)
        assert first.challenge == "Investigate latency."
        assert second.challenge == "Investigate data loss."
        assert first.composition == second.composition
        assert {item.session_id for item in repository.list_artifacts(first_id)} == {
            first_id
        }
        assert {item.session_id for item in repository.list_artifacts(second_id)} == {
            second_id
        }
    finally:
        repository.close()


@pytest.mark.parametrize(
    "specialist_ids",
    [
        ("problem_discovery",),
        ("problem_discovery", "experiment_design", "feasibility"),
    ],
)
def test_workflow_supports_authored_specialist_roster_sizes(
    tmp_path: Path,
    specialist_ids: tuple[str, ...],
) -> None:
    """Build complete matrices for one- and three-specialist squads."""
    shutil.copytree(PROJECT_ROOT / "config", tmp_path / "config")
    squad_path = (
        tmp_path / "config/squads/technical-incident-triage/squad.json"
    )
    squad = json.loads(squad_path.read_text(encoding="utf-8"))
    squad["participant_ids"] = [*specialist_ids, "facilitator"]
    dossier_template = next(iter(squad["dossiers"].values()))
    for specialist_id in specialist_ids:
        if specialist_id not in squad["dossiers"]:
            dossier_path = tmp_path / f"{specialist_id}-DOSSIER.md"
            dossier_path.write_text(
                f"Assess incident feasibility as {specialist_id}.",
                encoding="utf-8",
            )
            squad["dossiers"][specialist_id] = {
                **dossier_template,
                "id": f"{specialist_id}-test",
                "path": dossier_path.name,
            }
    squad["dossiers"] = {
        key: value
        for key, value in squad["dossiers"].items()
        if key in squad["participant_ids"]
    }
    for phase in squad["process"]["phases"]:
        if phase["operation"] in {
            "alternatives",
            "evaluation",
            "revision",
            "reevaluation",
        }:
            phase["participant_ids"] = list(specialist_ids)
    squad_path.write_text(json.dumps(squad), encoding="utf-8")
    catalog = load_catalog("technical-incident-triage", root=tmp_path)
    session_id = str(uuid4())
    repository = PostgresRepository(_database_url())
    try:
        result, _ = _run(
            repository,
            session_id=session_id,
            catalog=catalog,
            scripts=workflow_scripts(
                session_id,
                action="advance",
                specialist_ids=specialist_ids,
            ),
        )
        artifacts = repository.list_artifacts(session_id)
        assert result["status"] == "completed"
        assert len([item for item in artifacts if item.type == "alternative"]) == len(
            specialist_ids
        )
        assert len([item for item in artifacts if item.type == "assessment"]) == (
            len(specialist_ids) ** 2
        )
    finally:
        repository.close()


def _interaction_catalog(
    root: Path,
    case: InteractionCase,
) -> Catalog:
    """Create one authored catalog variation for the interaction matrix.

    Args:
        root: Temporary standalone project root.
        case: Interaction scenario to encode in authored configuration.

    Returns:
        Validated catalog containing the requested process variation.
    """
    shutil.copytree(PROJECT_ROOT / "config", root / "config")
    squad_id = (
        "technical-incident-triage-early-facilitation"
        if case.early
        else "technical-incident-triage"
    )
    path = root / "config" / "squads" / squad_id / "squad.json"
    squad = json.loads(path.read_text(encoding="utf-8"))
    phases = squad["process"]["phases"]
    if case.specialist_ids != SPECIALIST_IDS:
        squad["participant_ids"] = [*case.specialist_ids, "facilitator"]
        dossier_template = next(iter(squad["dossiers"].values()))
        for participant_id in case.specialist_ids:
            if participant_id not in squad["dossiers"]:
                dossier_path = root / f"{participant_id}-DOSSIER.md"
                dossier_path.write_text(
                    f"Assess incident feasibility as {participant_id}.",
                    encoding="utf-8",
                )
                squad["dossiers"][participant_id] = {
                    **dossier_template,
                    "id": f"{participant_id}-interaction",
                    "path": dossier_path.name,
                }
        squad["dossiers"] = {
            key: value
            for key, value in squad["dossiers"].items()
            if key in squad["participant_ids"]
        }
        for phase in phases:
            if phase["operation"] in {
                "alternatives",
                "evaluation",
                "revision",
                "reevaluation",
            }:
                phase["participant_ids"] = list(case.specialist_ids)
    if case.omit_facilitator:
        phases[:] = [
            phase
            for phase in phases
            if phase["operation"] in {"alternatives", "evaluation", "selection"}
        ]
        next(
            phase for phase in phases if phase["operation"] == "evaluation"
        )["next"] = "selection"
    if case.restricted:
        next(
            phase for phase in phases if phase["operation"] == "facilitation"
        )["inputs"] = ["initial_alternatives"]
    path.write_text(json.dumps(squad), encoding="utf-8")
    return load_catalog(squad_id, root=root)


def _interaction_scripts(
    session_id: str,
    case: InteractionCase,
) -> dict[str, list[AIMessage | ScenarioStep | BaseException]]:
    """Build deterministic scripts for one interaction scenario.

    Args:
        session_id: Session identity used by artifact references.
        case: Interaction scenario to execute.

    Returns:
        Participant-local response scripts.
    """
    initial_scores: dict[str, dict[str, int]] | None = None
    final_scores: dict[str, dict[str, int]] | None = None
    pending_author: str | None = None
    if case.name == "divergence":
        initial_scores = {
            "problem_discovery": {
                "problem_discovery": 0,
                "experiment_design": 2,
            },
            "experiment_design": {
                "problem_discovery": 3,
                "experiment_design": 2,
            },
        }
    elif case.selection_status == "tie":
        initial_scores = {
            evaluator: dict.fromkeys(case.specialist_ids, 1)
            for evaluator in case.specialist_ids
        }
    elif case.selection_status == "blocked":
        pending_author = case.specialist_ids[-1]
    if case.action == "review":
        selected_author = case.revision_targets[0]
        final_scores = {
            evaluator: {
                author: 0 if author == selected_author else 2
                for author in case.specialist_ids
            }
            for evaluator in case.specialist_ids
        }
    scripts = workflow_scripts(
        session_id,
        action=case.action,
        initial_scores=initial_scores,
        final_scores=final_scores,
        initial_pending_author=pending_author,
        specialist_ids=case.specialist_ids,
        revision_targets=case.revision_targets,
    )
    if case.early and case.action in {"review", "end"}:
        for participant_id in case.specialist_ids:
            del scripts[participant_id][1]
    return scripts


def _expected_model_calls(case: InteractionCase, participant_id: str) -> int:
    """Return expected model calls for one participant in a scenario."""
    if participant_id == "facilitator":
        return 0 if case.omit_facilitator else 1
    if case.early:
        if case.action == "end":
            return 1
        if case.action == "review":
            return 3 if participant_id in case.revision_targets else 2
        return 2
    if case.action == "review":
        return 4 if participant_id in case.revision_targets else 3
    return 2


@pytest.mark.parametrize("case", INTERACTION_CASES, ids=lambda case: case.name)
def test_complete_participant_interaction_matrix(
    tmp_path: Path,
    case: InteractionCase,
) -> None:
    """Preserve complete participant, route, persistence and barrier semantics."""
    catalog = _interaction_catalog(tmp_path, case)
    session_id = str(uuid4())
    sink = InMemoryTraceSink()
    repository = PostgresRepository(_database_url())
    try:
        result, models = _run(
            repository,
            session_id=session_id,
            catalog=catalog,
            scripts=_interaction_scripts(session_id, case),
            trace_sink=sink,
        )
        session = repository.get_session(session_id)
        artifacts = repository.list_artifacts(session_id)
        assert result["selection_status"] == case.selection_status
        assert session.status == {
            "selected": "completed",
            "tie": "completed_with_divergence",
            "blocked": "inconclusive",
            "not_requested": "inconclusive",
        }[case.selection_status]
        assert {
            participant_id: len(model.received_requests)
            for participant_id, model in models.items()
        } == {
            participant_id: _expected_model_calls(case, participant_id)
            for participant_id in (*case.specialist_ids, "facilitator")
        }
        alternatives = [item for item in artifacts if item.type == "alternative"]
        assert len(alternatives) == len(case.specialist_ids) + len(
            case.revision_targets
        )
        assert {item.author_id for item in alternatives} == set(case.specialist_ids)
        movements = [
            item for item in artifacts if item.type == "facilitator_movement"
        ]
        assert len(movements) == (0 if case.omit_facilitator else 1)
        if movements:
            assert movements[0].data["action"] == case.action
        initial = [
            item
            for item in artifacts
            if item.type == "assessment" and item.data["round"] == "initial"
        ]
        expected_initial = (
            0
            if case.early and case.action in {"review", "end"}
            else len(case.specialist_ids) ** 2
        )
        assert len(initial) == expected_initial
        selections = [
            item for item in artifacts if item.type == "selection_result"
        ]
        if case.selection_status == "not_requested":
            assert selections == []
        else:
            assert len(selections) == 1
            selected_ids = set(selections[0].data["selected_alternative_ids"])
            selected_authors = {
                item.author_id for item in alternatives if item.id in selected_ids
            }
            expected_authors = (
                set(case.specialist_ids)
                if case.selection_status == "tie"
                else set()
                if case.selection_status == "blocked"
                else {case.revision_targets[0]}
                if case.action == "review"
                else {"experiment_design"}
                if case.name == "divergence"
                else {case.specialist_ids[0]}
            )
            assert selected_authors == expected_authors
        calls = [
            event
            for event in sink.events
            if event.event == "agent.invocation.started"
        ]
        for producer, consumers in (
            (
                "proposals" if case.early else "alternatives",
                {"triage"} if case.early else {"evaluation"},
            ),
            (
                "revise" if case.early else "revision",
                {"reassess" if case.early else "reevaluation"},
            ),
        ):
            dependent = [
                event.sequence for event in calls if event.stage in consumers
            ]
            if dependent:
                barrier = next(
                    event.sequence
                    for event in sink.events
                    if event.event == "orchestrator.node.completed"
                    and event.stage == f"{producer}__collect"
                )
                assert barrier < min(dependent)
    finally:
        repository.close()


@pytest.mark.parametrize(
    ("failure", "expected_stage", "expected_text"),
    [
        ("exhausted", "evaluation", "response script exhausted"),
        (
            "wrong-type",
            "evaluation",
            "Response alternative received in stage requiring evaluation",
        ),
        (
            "incomplete-row",
            "evaluation",
            "Assessments must cover every alternative author exactly once",
        ),
        ("revision-error", "revision", "Scripted failure in revision"),
        (
            "reevaluation-error",
            "reevaluation",
            "Scripted failure in reevaluation",
        ),
    ],
)
def test_interaction_failures_preserve_accepted_postgres_work(
    failure: str,
    expected_stage: str,
    expected_text: str,
) -> None:
    """Stop downstream phases while preserving accepted business artifacts."""
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="review")
    if failure == "exhausted":
        scripts["experiment_design"] = scripts["experiment_design"][:1]
    elif failure == "wrong-type":
        scripts["experiment_design"][1] = alternative_response(
            "experiment_design"
        )
    elif failure == "incomplete-row":
        response = scripts["experiment_design"][1]
        response.tool_calls[0]["args"]["assessments"].pop()
    elif failure == "revision-error":
        scripts["experiment_design"][2] = ValueError(
            "Scripted failure in revision"
        )
    else:
        scripts["problem_discovery"][2] = ValueError(
            "Scripted failure in reevaluation"
        )
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(RuntimeError) as captured:
            _run(repository, session_id=session_id, scripts=scripts)
        causes: list[str] = []
        error: BaseException | None = captured.value
        while error is not None:
            causes.append(str(error))
            error = error.__cause__
        assert any(expected_text in message for message in causes)
        artifacts = repository.list_artifacts(session_id)
        assert repository.get_session(session_id).status == "failed"
        assert len(
            [
                item
                for item in artifacts
                if item.type == "alternative" and item.data["version"] == 1
            ]
        ) == 2
        assert not any(item.type == "selection_result" for item in artifacts)
        failure_artifact = next(
            item
            for item in artifacts
            if item.type == "failure" and item.data["stage"] == expected_stage
        )
        assert failure_artifact.data["invocation_id"] is not None
    finally:
        repository.close()


def test_workflow_skill_round_trip_does_not_leak_into_next_phase(
    tmp_path: Path,
) -> None:
    """Keep a skill tool exchange inside its originating agent invocation."""
    shutil.copytree(PROJECT_ROOT / "config", tmp_path / "config")
    skill_path = tmp_path / "config/skills/innovation-experiment/SKILL.md"
    marker = "WORKFLOW_SKILL_BODY_VISIBLE_AFTER_READ"
    skill_path.write_text(
        f"{skill_path.read_text(encoding='utf-8')}\n{marker}\n",
        encoding="utf-8",
    )
    catalog = load_catalog("technical-incident-triage", root=tmp_path)
    session_id = str(uuid4())
    scripts = workflow_scripts(session_id, action="advance")
    scripts["experiment_design"].insert(
        0,
        AIMessage(
            content="",
            tool_calls=[
                {
                    "name": "read_file",
                    "args": {
                        "file_path": "/skills/innovation-experiment/SKILL.md"
                    },
                    "id": "workflow-read-skill",
                    "type": "tool_call",
                }
            ],
        ),
    )
    repository = PostgresRepository(_database_url())
    try:
        _, models = _run(
            repository,
            session_id=session_id,
            catalog=catalog,
            scripts=scripts,
        )
        requests = models["experiment_design"].received_requests
        assert len(requests) == 3
        assert marker not in json.dumps(requests[0])
        assert marker in json.dumps(requests[1])
        assert "workflow-read-skill" in json.dumps(requests[1])
        assert marker not in json.dumps(requests[2])
        assert "workflow-read-skill" not in json.dumps(requests[2])
        alternatives = [
            item
            for item in repository.list_artifacts(session_id)
            if item.type == "alternative"
            and item.author_id == "experiment_design"
        ]
        assert len(alternatives) == 1
    finally:
        repository.close()


def test_review_is_rejected_when_authored_process_disables_revisions(
    tmp_path: Path,
) -> None:
    """Reject a facilitator movement absent from the authored process routes."""
    shutil.copytree(PROJECT_ROOT / "config", tmp_path / "config")
    path = tmp_path / "config/squads/technical-incident-triage/squad.json"
    squad = json.loads(path.read_text(encoding="utf-8"))
    phases = squad["process"]["phases"]
    facilitation = next(
        phase for phase in phases if phase["operation"] == "facilitation"
    )
    facilitation["on"].pop("review")
    phases[:] = [
        phase
        for phase in phases
        if phase["operation"] not in {"revision", "reevaluation"}
    ]
    squad["max_revision_rounds"] = 0
    path.write_text(json.dumps(squad), encoding="utf-8")
    catalog = load_catalog("technical-incident-triage", root=tmp_path)
    session_id = str(uuid4())
    repository = PostgresRepository(_database_url())
    try:
        with pytest.raises(
            RuntimeError,
            match="facilitation",
        ) as captured:
            _run(
                repository,
                session_id=session_id,
                catalog=catalog,
                scripts=workflow_scripts(session_id, action="review"),
            )
        causes: list[str] = []
        error: BaseException | None = captured.value
        while error is not None:
            causes.append(str(error))
            error = error.__cause__
        assert any(
            "does not authorize this movement" in message for message in causes
        )
        assert repository.get_session(session_id).status == "failed"
        assert not any(
            item.type == "selection_result"
            for item in repository.list_artifacts(session_id)
        )
    finally:
        repository.close()


def _dumping_step(response: AIMessage) -> ScenarioStep:
    """Wrap a response so its complete model request is emitted as content."""

    def dump(request: ModelRequestDump) -> AIMessage:
        """Preserve the response tool call and expose the request."""
        return with_request_dump(response, request)

    return dump


def _request_text(request: ModelRequestDump) -> str:
    """Join captured model-message contents without tool schemas."""
    messages = request["messages"]
    if not isinstance(messages, list):
        raise TypeError("Fake request messages must be a list.")
    return "\n".join(
        str(message["content"])
        for message in messages
        if isinstance(message, dict) and "content" in message
    )
