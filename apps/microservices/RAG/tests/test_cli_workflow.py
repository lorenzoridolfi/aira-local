"""Deterministic integration tests for the configured minimax workflow."""

import json
from collections.abc import Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from types import FrameType
from uuid import NAMESPACE_URL, uuid5

import pytest
from fakes import (
    InMemoryTraceSink,
    ModelRequestDump,
    ScenarioStep,
    ScriptedChatModel,
    with_request_dump,
)
from langchain_core.messages import AIMessage
from postgres_support import postgres_database
from test_workflow_postgres import _run as run_postgres_workflow
from scenarios import (
    facilitation_response as _facilitation,
)
from scenarios import (
    workflow_scripts,
)
from scenarios import (
    workflow_scripts as _scripts,
)

from domain.models import Alternative, AlternativeAssessment, MandatoryViolation
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.tracing import TraceEvent, Tracer
from services.catalog import (
    Catalog,
    create_agents,
    load_catalog,
)
from services.outputs import render_selection, write_execution_output
from services.workflow import (
    _debug_selection_input,
    _describe_requested_update,
    initial_state,
    select_alternatives,
)

SPECIALIST_IDS = ("problem_discovery", "experiment_design")
CHALLENGE = "Choose a safe response to a production incident."
INFORMATION = ("The regression started after the latest release.",)
CONSTRAINTS = ("No automated production changes.",)


def _load_catalog() -> Catalog:
    """Load the configured technical incident squad."""
    return load_catalog(
        "technical-incident-triage", root=Path(__file__).resolve().parents[1]
    )


def _create_agents(
    catalog: Catalog,
    scripts: Mapping[str, Sequence[AIMessage | ScenarioStep]],
) -> tuple[dict[str, ScriptedChatModel], dict[str, object]]:
    """Create independent fake models and real LangGraph agents."""
    models = {
        participant_id: ScriptedChatModel(
            messages=iter(scripts[participant_id]), disable_streaming=True
        )
        for participant_id in catalog.participants
    }
    return models, create_agents(catalog, models)


def _run(
    tmp_path: Path,
    *,
    session_id: str,
    scripts: Mapping[str, Sequence[AIMessage | ScenarioStep]],
    challenge: str = CHALLENGE,
    trace_sink: InMemoryTraceSink | None = None,
    catalog: Catalog | None = None,
    storage: PostgresRepository | None = None,
) -> tuple[dict[str, object], PostgresRepository, dict[str, ScriptedChatModel]]:
    """Run one complete token-free workflow with runtime session input."""
    repository = storage or PostgresRepository(postgres_database(tmp_path / session_id))
    result, models = run_postgres_workflow(
        repository,
        session_id=session_id,
        scripts=scripts,
        challenge=challenge,
        catalog=catalog,
        trace_sink=trace_sink,
    )
    return result, repository, models


def _tracer(
    session_id: str,
    thread_id: str,
    sink: InMemoryTraceSink | None = None,
) -> Tracer:
    """Create one isolated in-memory tracer for a deterministic test."""
    return Tracer(
        trace_id=f"trace-{session_id}",
        session_id=session_id,
        thread_id=thread_id,
        sink=sink if sink is not None else InMemoryTraceSink(),
    )


@pytest.mark.parametrize("action", ["advance", "review", "end"])
def test_composition_can_facilitate_before_evaluation(
    tmp_path: Path, action: str
) -> None:
    """Execute a different configured order, route and context with the same engine."""
    catalog = load_catalog(
        "technical-incident-triage-early-facilitation",
        root=Path(__file__).resolve().parents[1],
    )
    session_id = f"early-facilitation-{action}"
    scripts = workflow_scripts(session_id, action=action)
    if action in {"review", "end"}:
        for participant_id in SPECIALIST_IDS:
            del scripts[participant_id][1]
    sink = InMemoryTraceSink()
    result, repository, _ = _run(
        tmp_path,
        session_id=session_id,
        scripts=scripts,
        catalog=catalog,
        trace_sink=sink,
    )
    artifacts = repository.list_artifacts(session_id)
    invocations = [item for item in artifacts if item.type == "invocation"]
    stages = [item.data["stage"] for item in invocations]
    assert stages[:3] == ["proposals", "proposals", "triage"]
    proposals = [
        item
        for item in artifacts
        if item.type == "alternative" and item.data["version"] == 1
    ]
    assert set(invocations[2].data["prior_artifact_ids"]) == {
        item.id for item in proposals
    }
    snapshot = repository.get_session(session_id).composition
    assert snapshot["squad"]["process"] == catalog.squad.process.model_dump(mode="json")
    if action == "advance":
        assert stages[3:] == ["assess", "assess"]
        assert result["status"] == "completed"
    elif action == "review":
        assert stages[3:] == ["revise", "reassess", "reassess"]
        assert result["revision_round"] == 1
        assert not any(
            item.type == "assessment" and item.data["round"] == "initial"
            for item in artifacts
        )
        assert result["status"] == "completed"
    else:
        assert stages == ["proposals", "proposals", "triage"]
        assert result["selection_status"] == "not_requested"
        assert not any(
            item.type in {"assessment", "selection_result"} for item in artifacts
        )
    started = [
        event.stage
        for event in sink.events
        if event.event == "orchestrator.node.started"
    ]
    assert started.index("triage") > started.index("proposals__collect")
    if action == "review":
        assert started.index("reassess") > started.index("revise__collect")


def test_composition_can_omit_facilitation(tmp_path: Path) -> None:
    """Select a scored matrix without inserting an undeclared facilitator phase."""
    catalog = _load_catalog()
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
                "process": catalog.squad.process.model_copy(update={"phases": phases}),
            }
        ),
    )
    result, repository, _ = _run(
        tmp_path,
        session_id="no-facilitator-phase",
        catalog=catalog,
        scripts=workflow_scripts("no-facilitator-phase", action="advance"),
    )
    assert result["status"] == "completed"
    assert not any(
        item.author_id == "facilitator"
        for item in repository.list_artifacts("no-facilitator-phase")
    )


def test_phase_does_not_receive_undeclared_existing_assessments(tmp_path: Path) -> None:
    """Keep existing shared results out of a phase that does not authorize them."""
    catalog = _load_catalog()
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
                "process": catalog.squad.process.model_copy(update={"phases": phases}),
            }
        ),
    )
    _, repository, _ = _run(
        tmp_path,
        session_id="restricted-context",
        catalog=catalog,
        scripts=workflow_scripts("restricted-context", action="advance"),
    )
    artifacts = repository.list_artifacts("restricted-context")
    assert sum(item.type == "assessment" for item in artifacts) == 4
    invocation = next(
        item
        for item in artifacts
        if item.type == "invocation" and item.author_id == "facilitator"
    )
    assert set(invocation.data["prior_artifact_ids"]) == {
        item.id for item in artifacts if item.type == "alternative"
    }


def test_configured_phase_failure_preserves_work_and_phase_identity(
    tmp_path: Path,
) -> None:
    """Record a renamed phase's failure without discarding its earlier results."""
    catalog = load_catalog(
        "technical-incident-triage-early-facilitation",
        root=Path(__file__).resolve().parents[1],
    )
    scripts = workflow_scripts("configured-failure", action="advance")
    scripts["problem_discovery"] = scripts["problem_discovery"][:1]
    repository = PostgresRepository(postgres_database(tmp_path / "configured-failure"))
    with pytest.raises(RuntimeError, match="evaluated alternatives"):
        _run(
            tmp_path,
            session_id="configured-failure",
            catalog=catalog,
            storage=repository,
            scripts=scripts,
        )
    artifacts = repository.list_artifacts("configured-failure")
    failure = next(item for item in artifacts if item.type == "failure")
    assert failure.data["stage"] == "assess"
    invocation = next(
        item for item in artifacts if item.id == failure.data["invocation_id"]
    )
    assert invocation.data["stage"] == "assess"
    assert repository.get_session("configured-failure").status == "failed"
    assert sum(item.type == "alternative" for item in artifacts) == 2
    assert any(item.type == "facilitator_movement" for item in artifacts)


def test_review_flow_freezes_revisions_before_separate_reevaluation(
    tmp_path: Path,
) -> None:
    """Reevaluate the identical revised set only after the revision barrier."""
    result, repository, models = _run(
        tmp_path,
        session_id="review",
        scripts=_scripts("review", action="review"),
    )

    assert result["status"] == "completed"
    assert result["selection_status"] == "selected"
    artifacts = repository.list_artifacts("review")
    assert {item.type for item in artifacts} >= {
        "alternative",
        "assessment",
        "facilitator_movement",
        "selection_result",
    }
    alternatives = [item for item in artifacts if item.type == "alternative"]
    assert {(item.author_id, item.data["version"]) for item in alternatives} == {
        ("problem_discovery", 1),
        ("experiment_design", 1),
        ("experiment_design", 2),
    }
    frozen_ids = {
        _stable_id("review", "alternative", "problem_discovery", "1"),
        _stable_id("review", "alternative", "experiment_design", "2"),
    }
    frozen_versions = {
        _stable_id("review", "alternative", "problem_discovery", "1"): 1,
        _stable_id("review", "alternative", "experiment_design", "2"): 2,
    }
    final_assessments = [
        item
        for item in artifacts
        if item.type == "assessment" and item.data["round"] == "final"
    ]
    assert {
        (item.author_id, item.data["alternative_id"], item.data["alternative_version"])
        for item in final_assessments
    } == {
        (participant_id, alternative_id, frozen_versions[alternative_id])
        for participant_id in SPECIALIST_IDS
        for alternative_id in frozen_ids
    }
    reevaluation_payloads = []
    for participant_id in SPECIALIST_IDS:
        call_index = 3 if participant_id == "experiment_design" else 2
        reevaluation_payloads.append(
            "\n".join(
                str(message.content)
                for message in models[participant_id].received_messages[call_index]
            )
        )
    assert all(
        "Technical content from experiment_design, version 2." in payload
        for payload in reevaluation_payloads
    )
    assert all(
        "Technical content from problem_discovery, version 1." in payload
        for payload in reevaluation_payloads
    )


def test_advance_selects_initial_matrix_without_revision(tmp_path: Path) -> None:
    """Allow the facilitator to advance directly to deterministic minimax."""
    result, repository, _ = _run(
        tmp_path,
        session_id="advance",
        scripts=_scripts("advance", action="advance"),
    )

    assert result["status"] == "completed"
    assert result["selection_status"] == "selected"
    artifacts = repository.list_artifacts("advance")
    assert len([item for item in artifacts if item.type == "alternative"]) == 2
    assert len([item for item in artifacts if item.type == "assessment"]) == 4
    assert not [item for item in artifacts if item.data.get("round") == "final"]


@pytest.mark.parametrize(
    ("session_id", "scripts", "expected_status", "expected_selection"),
    [
        (
            "workflow-tie",
            workflow_scripts(
                "workflow-tie",
                action="advance",
                initial_scores={
                    "problem_discovery": {
                        "problem_discovery": 2,
                        "experiment_design": 2,
                    },
                    "experiment_design": {
                        "problem_discovery": 2,
                        "experiment_design": 0,
                    },
                },
            ),
            "completed_with_divergence",
            "tie",
        ),
        (
            "workflow-insufficient",
            workflow_scripts(
                "workflow-insufficient",
                action="advance",
                initial_pending_author="experiment_design",
            ),
            "inconclusive",
            "blocked",
        ),
    ],
)
def test_complete_workflow_preserves_tie_and_blocks_insufficient_matrix(
    tmp_path: Path,
    session_id: str,
    scripts: Mapping[str, Sequence[AIMessage | ScenarioStep]],
    expected_status: str,
    expected_selection: str,
) -> None:
    """Prove non-success outcomes through agents, graph, records, and result."""
    result, repository, _ = _run(
        tmp_path,
        session_id=session_id,
        scripts=scripts,
    )

    assert result["status"] == expected_status
    assert result["selection_status"] == expected_selection
    assert repository.get_session(session_id).status == expected_status
    selection = next(
        artifact
        for artifact in repository.list_artifacts(session_id)
        if artifact.type == "selection_result"
    )
    assert selection.data["status"] == expected_selection


def test_review_is_rejected_when_squad_authorizes_no_revision(tmp_path: Path) -> None:
    """Reject an agent review when the valid composition declares no review route."""
    catalog = _load_catalog()
    phases = tuple(
        phase.model_copy(update={"on": {"advance": "selection", "end": "end"}})
        if phase.operation == "facilitation" else phase
        for phase in catalog.squad.process.phases
        if phase.operation not in {"revision", "reevaluation"}
    )
    catalog = replace(
        catalog,
        squad=catalog.squad.model_copy(update={
            "max_revision_rounds": 0,
            "process": catalog.squad.process.model_copy(update={"phases": phases}),
        }),
    )
    storage = PostgresRepository(postgres_database(tmp_path / "review-forbidden"))

    with pytest.raises(RuntimeError, match="facilitation"):
        _run(
            tmp_path,
            session_id="review-forbidden",
            scripts=workflow_scripts("review-forbidden", action="review"),
            catalog=catalog,
            storage=storage,
        )

    artifacts = storage.list_artifacts("review-forbidden")
    assert storage.get_session("review-forbidden").status == "failed"
    assert any(item.type == "failure" for item in artifacts)
    assert not any(item.type == "facilitator_movement" for item in artifacts)
    assert not any(item.type == "revision" for item in artifacts)


def test_end_preserves_partial_work_and_reason(tmp_path: Path) -> None:
    """Allow an explicit early end without claiming a minimax result."""
    result, repository, _ = _run(
        tmp_path,
        session_id="early-end",
        scripts=_scripts("early-end", action="end"),
    )

    assert result["status"] == "inconclusive"
    assert result["selection_status"] == "not_requested"
    session = repository.get_session("early-end")
    assert "chose end" in (session.result or "")
    assert not [
        item
        for item in repository.list_artifacts("early-end")
        if item.type == "selection_result"
    ]


def test_same_squad_accepts_distinct_runtime_challenges(tmp_path: Path) -> None:
    """Keep user challenges in sessions rather than authored squad composition."""
    first_challenge = "Investigate latency."
    second_challenge = "Investigate data loss."
    _, first_repository, _ = _run(
        tmp_path,
        session_id="first-input",
        challenge=first_challenge,
        scripts=_scripts("first-input", action="advance"),
    )
    _, second_repository, _ = _run(
        tmp_path,
        session_id="second-input",
        challenge=second_challenge,
        scripts=_scripts("second-input", action="advance"),
    )

    assert first_repository.get_session("first-input").challenge == first_challenge
    assert second_repository.get_session("second-input").challenge == second_challenge
    assert (
        first_repository.get_session("first-input").composition
        == second_repository.get_session("second-input").composition
    )


def test_initial_fanouts_are_isolated_and_revision_is_targeted(tmp_path: Path) -> None:
    """Hide peer answers during fanouts and reveal only authorized revision context."""
    catalog = _load_catalog()
    _, _, models = _run(
        tmp_path,
        session_id="isolation",
        scripts=_scripts("isolation", action="review"),
    )

    for specialist_id in SPECIALIST_IDS:
        alternative_messages = "\n".join(
            str(message.content)
            for message in models[specialist_id].received_messages[0]
        )
        evaluation_messages = "\n".join(
            str(message.content)
            for message in models[specialist_id].received_messages[1]
        )
        assert catalog.participants[specialist_id].description in alternative_messages
        for other_id in set(SPECIALIST_IDS) - {specialist_id}:
            assert catalog.participants[other_id].description not in alternative_messages
        assert '"type": "assessment"' not in evaluation_messages
    assert len(models["problem_discovery"].received_messages) == 3
    revision_messages = "\n".join(
        str(message.content)
        for message in models["experiment_design"].received_messages[2]
    )
    assert "Clarify evidence before production action." in revision_messages
    assert "Technical content from problem_discovery" not in revision_messages


def test_model_request_dumps_prove_every_workflow_context_boundary(
    tmp_path: Path,
) -> None:
    """Inspect model-facing dumps for fanout, facilitation, revision, and reevaluation."""
    scripts = {
        participant_id: [_dumping_step(response) for response in responses]
        for participant_id, responses in _scripts("dumped-context", action="review").items()
    }
    _, _, models = _run(
        tmp_path,
        session_id="dumped-context",
        scripts=scripts,
    )

    problem_requests = models["problem_discovery"].received_requests
    experiment_requests = models["experiment_design"].received_requests
    facilitator_requests = models["facilitator"].received_requests

    for specialist_id, requests in (
        ("problem_discovery", problem_requests),
        ("experiment_design", experiment_requests),
    ):
        alternative_context = _request_messages_text(requests[0])
        assert CHALLENGE in alternative_context
        assert "Technical content from problem_discovery" not in alternative_context
        assert "Technical content from experiment_design" not in alternative_context

        evaluation_context = _request_messages_text(requests[1])
        assert "Technical content from problem_discovery, version 1." in evaluation_context
        assert "Technical content from experiment_design, version 1." in evaluation_context
        assert "assessment of problem_discovery" not in evaluation_context
        assert "assessment of experiment_design" not in evaluation_context
        assert specialist_id in evaluation_context
        human = next(item for item in requests[1]["messages"] if item["type"] == "human")
        supplied = json.loads(human["content"])["artifacts"]
        assert len(supplied) == 2
        assert all("author_ids" in item and "participant_id" not in item for item in supplied)

    facilitation_context = _request_messages_text(facilitator_requests[0])
    assert "Technical content from problem_discovery, version 1." in facilitation_context
    assert "Technical content from experiment_design, version 1." in facilitation_context
    human = next(
        item for item in facilitator_requests[0]["messages"] if item["type"] == "human"
    )
    supplied = json.loads(human["content"])["artifacts"]
    rows = [item for item in supplied if "participant_id" in item]
    assert len(rows) == 4
    assert {(item["participant_id"], item["alternative_id"]) for item in rows} == {
        (participant, _stable_id("dumped-context", "alternative", author, "1"))
        for participant in SPECIALIST_IDS for author in SPECIALIST_IDS
    }

    revision_context = _request_messages_text(experiment_requests[2])
    assert "Clarify evidence before production action." in revision_context
    assert "Technical content from experiment_design, version 1." in revision_context
    assert "Technical content from problem_discovery, version 1." not in revision_context
    assert '"type": "assessment"' not in revision_context
    assert '"type": "facilitator_movement"' not in revision_context

    final_contexts = (
        _request_messages_text(problem_requests[2]),
        _request_messages_text(experiment_requests[3]),
    )
    assert all(
        content in context
        for context in final_contexts
        for content in (
            "Technical content from problem_discovery, version 1.",
            "Technical content from experiment_design, version 2.",
        )
    )
    for context in final_contexts:
        assert '"round": "initial"' not in context


@pytest.mark.parametrize(
    ("source", "targets", "alternatives"),
    [
        ("unknown", ["experiment_design"], None),
        ("problem_discovery", [], None),
        ("problem_discovery", ["experiment_design"], ["unknown"]),
    ],
)
def test_invalid_facilitator_references_fail_at_boundary(
    tmp_path: Path,
    source: str,
    targets: list[str],
    alternatives: list[str] | None,
) -> None:
    """Reject facilitator movements that reference unknown work or participants."""
    session_id = f"invalid-{source}-{len(targets)}-{alternatives is not None}"
    scripts = _scripts(session_id)
    scripts["facilitator"] = [
        _facilitation(
            session_id,
            "review",
            source_participant_id=source,
            target_participant_ids=targets,
            alternative_ids=alternatives,
        )
    ]

    with pytest.raises(RuntimeError, match="facilitation"):
        _run(tmp_path, session_id=session_id, scripts=scripts)


def test_exhausted_fake_fails_without_participant_substitution(tmp_path: Path) -> None:
    """Preserve completed alternatives when one evaluator returns no response."""
    scripts = _scripts("exhausted")
    scripts["experiment_design"] = scripts["experiment_design"][:1]
    repository = PostgresRepository(postgres_database(tmp_path / "exhausted"))

    with pytest.raises(RuntimeError):
        _run(
            tmp_path,
            session_id="exhausted",
            scripts=scripts,
            storage=repository,
        )

    assert repository.get_session("exhausted").status == "failed"
    failures = [
        item for item in repository.list_artifacts("exhausted") if item.type == "failure"
    ]
    assert len(
        [
            artifact
            for artifact in repository.list_artifacts("exhausted")
            if artifact.type == "alternative"
        ]
    ) == 2
    assert failures[0].data["stage"] == "evaluation"
    assert failures[0].data["participant_id"] == "experiment_design"
    assert failures[0].data["invocation_id"] is not None
    assert "Fake model response script exhausted" in failures[0].data["message"]


@pytest.mark.parametrize(
    ("stage", "participant_id", "response_count"),
    [
        ("revision", "experiment_design", 2),
        ("reevaluation", "problem_discovery", 2),
    ],
)
def test_review_failure_preserves_work_and_exact_stage_correlation(
    tmp_path: Path,
    stage: str,
    participant_id: str,
    response_count: int,
) -> None:
    """Preserve accepted work when revision or reevaluation fails explicitly."""
    session_id = f"failed-{stage}"
    scripts = _scripts(session_id, action="review")
    scripts[participant_id] = scripts[participant_id][:response_count]
    repository = PostgresRepository(postgres_database(tmp_path / session_id))

    with pytest.raises(RuntimeError):
        _run(
            tmp_path,
            session_id=session_id,
            scripts=scripts,
            storage=repository,
        )

    artifacts = repository.list_artifacts(session_id)
    failure = next(
        artifact
        for artifact in artifacts
        if artifact.type == "failure" and artifact.data["stage"] == stage
    )
    assert repository.get_session(session_id).status == "failed"
    assert failure.data["participant_id"] == participant_id
    assert failure.data["invocation_id"] is not None
    assert len([artifact for artifact in artifacts if artifact.type == "alternative"]) >= 2
    if stage == "reevaluation":
        assert any(
            artifact.type == "alternative" and artifact.data["version"] == 2
            for artifact in artifacts
        )


def test_trace_sink_failure_does_not_replace_participant_failure(tmp_path: Path) -> None:
    """Keep the participant error primary when its failure event cannot be traced."""

    class FailedEventSink(InMemoryTraceSink):
        """Reject failure events after accepting normal execution events."""

        def write(self, event: TraceEvent) -> None:
            """Fail only while recording an already-active error."""
            if event.event.endswith(".failed"):
                raise OSError("Failure event trace rejected.")
            super().write(event)

    scripts = _scripts("trace-failure")
    scripts["problem_discovery"] = []
    repository = PostgresRepository(postgres_database(tmp_path / "trace-failure"))

    with pytest.raises(RuntimeError, match="problem_discovery authored") as captured:
        _run(
            tmp_path,
            session_id="trace-failure",
            scripts=scripts,
            trace_sink=FailedEventSink(),
            storage=repository,
        )

    causes: list[BaseException] = []
    cause = captured.value.__cause__
    while cause is not None:
        causes.append(cause)
        cause = cause.__cause__
    assert any("response script exhausted" in str(error) for error in causes)
    failure = next(
        artifact
        for artifact in repository.list_artifacts("trace-failure")
        if artifact.type == "failure"
    )
    assert "response script exhausted" in failure.data["message"]


def test_trace_records_linear_model_and_tool_events(tmp_path: Path) -> None:
    """Trace concurrent orchestration, model, and authorized tool boundaries."""
    scripts = _scripts("traced")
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

    _, repository, _ = _run(
        tmp_path, session_id="traced", scripts=scripts, trace_sink=sink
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
    assert len({event.trace_id for event in sink.events}) == 1
    assert all(event.trace_id and event.session_id == "traced" for event in sink.events)
    assert all(
        event.thread_id == repository.get_session("traced").thread_id
        for event in sink.events
    )
    node_completions = [
        event
        for event in sink.events
        if event.event == "orchestrator.node.completed"
    ]
    route_completions = [
        event
        for event in sink.events
        if event.event == "orchestrator.route.completed"
    ]
    assert all(
        event.payload["transition"]["matches_expectation"]  # type: ignore[index]
        for event in node_completions
    )
    assert all(
        event.payload["routing"]["matches_expectation"]  # type: ignore[index]
        for event in route_completions
    )


def test_minimax_selects_lowest_maximum_loss_and_preserves_tie() -> None:
    """Apply only maximum loss and preserve alternatives tied on that value."""
    alternatives = _selection_alternatives("minimax")
    selected = select_alternatives(
        session_id="minimax",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=_selection_assessments(
            "minimax", alternatives, scores=((3, 1), (0, 1))
        ),
    )
    tied = select_alternatives(
        session_id="tie",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=_selection_assessments(
            "minimax", alternatives, scores=((2, 2), (2, 0))
        ),
    )

    assert selected.status == "selected"
    assert selected.selected_alternative_ids == (alternatives[1].id,)
    assert tied.status == "tie"
    assert tied.selected_alternative_ids == tuple(item.id for item in alternatives)


def test_minimax_result_is_independent_of_record_order() -> None:
    """Produce the same scores and winner after reversing every input sequence."""
    alternatives = _selection_alternatives("order-independent")
    assessments = _selection_assessments(
        "order-independent",
        alternatives,
        scores=((3, 1), (0, 1)),
    )

    forward = select_alternatives(
        session_id="order-independent",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments,
    )
    reversed_inputs = select_alternatives(
        session_id="order-independent",
        specialist_ids=("b", "a"),
        alternatives=tuple(reversed(alternatives)),
        assessments=tuple(reversed(assessments)),
    )

    assert reversed_inputs.status == forward.status
    assert set(reversed_inputs.selected_alternative_ids) == set(
        forward.selected_alternative_ids
    )
    assert {
        score.alternative_id: score.worst_loss for score in reversed_inputs.scores
    } == {score.alternative_id: score.worst_loss for score in forward.scores}


def test_minimax_blocks_missing_or_insufficient_assessment() -> None:
    """Refuse minimax when its matrix is incomplete or explicitly unscored."""
    alternatives = _selection_alternatives("blocked")
    complete = _selection_assessments(
        "blocked", alternatives, scores=((0, 1), (0, 1))
    )
    missing = select_alternatives(
        session_id="blocked",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=complete[:-1],
    )
    pending_assessment = complete[0].model_copy(
        update={"position": "insufficient_information", "loss_score": None}
    )
    pending = select_alternatives(
        session_id="blocked",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=(pending_assessment, *complete[1:]),
    )

    assert missing.status == "blocked"
    assert pending.status == "blocked"


def test_selection_boundary_pauses_before_rejecting_inconsistent_input() -> None:
    """Pause at the workflow boundary before rejecting inconsistent input."""
    alternatives = _selection_alternatives("debug-invalid")
    assessments = _selection_assessments(
        "debug-invalid", alternatives, scores=((0, 1), (0, 1))
    )
    pause_count = 0

    def record_pause(_frame: FrameType) -> None:
        """Record access to inconsistent state before fail-fast propagation."""
        nonlocal pause_count
        pause_count += 1

    with pytest.raises(AssertionError, match="share the session"):
        _debug_selection_input(
            session_id="debug-invalid",
            specialist_ids=("a", "b"),
            alternatives=(
                alternatives[0].model_copy(update={"session_id": "foreign"}),
                alternatives[1],
            ),
            assessments=assessments,
            revision_round=0,
            using_revised_matrix=False,
            enabled=True,
            pause=record_pause,
        )

    with pytest.raises(AssertionError, match="specialist-alternative pair"):
        _debug_selection_input(
            session_id="debug-invalid",
            specialist_ids=("a", "b"),
            alternatives=alternatives,
            assessments=(
                assessments[0].model_copy(update={"alternative_id": "unknown"}),
                *assessments[1:],
            ),
            revision_round=0,
            using_revised_matrix=False,
            enabled=True,
            pause=record_pause,
        )

    with pytest.raises(AssertionError, match="current alternative versions"):
        _debug_selection_input(
            session_id="debug-invalid",
            specialist_ids=("a", "b"),
            alternatives=alternatives,
            assessments=(
                assessments[0].model_copy(update={"alternative_version": 2}),
                *assessments[1:],
            ),
            revision_round=0,
            using_revised_matrix=False,
            enabled=True,
            pause=record_pause,
        )

    assert pause_count == 3


def test_trace_transition_reports_expected_and_requested_state_changes() -> None:
    """Explain a node update without claiming LangGraph already merged it."""
    state = initial_state(
        session_id="trace-transition",
        thread_id="thread",
        challenge="Challenge",
        information=(),
        constraints=(),
    )

    transition = _describe_requested_update(
        state,
        {"status": "running", "unexpected": 1},
        expected_update_keys=frozenset({"status", "current_stage"}),
    )

    assert transition == {
        "expected_update_keys": ["current_stage", "status"],
        "requested_update_keys": ["status", "unexpected"],
        "missing_expected_keys": ["current_stage"],
        "unexpected_keys": ["unexpected"],
        "matches_expectation": False,
        "changes": {
            "status": {
                "input_value": "created",
                "requested_value": "running",
                "status": "changed",
            },
            "unexpected": {
                "input_value": None,
                "requested_value": 1,
                "status": "added",
            },
        },
    }


def test_workflow_uses_authored_non_contiguous_loss_scale(tmp_path: Path) -> None:
    """Accept only exact values from the selected method scale and rubric."""
    catalog = _load_catalog()
    authored_catalog = replace(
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
    valid_scores = {
        participant_id: {
            "problem_discovery": 0,
            "experiment_design": 10,
        }
        for participant_id in SPECIALIST_IDS
    }
    result, _, models = _run(
        tmp_path,
        session_id="authored-scale",
        scripts=_scripts(
            "authored-scale",
            action="advance",
            initial_scores=valid_scores,
        ),
        catalog=authored_catalog,
    )

    assert result["selection_status"] == "selected"
    evaluation_request = "\n".join(
        str(message.content)
        for message in models["problem_discovery"].received_messages[1]
    )
    assert "Valid values: [0, 10, 20]" in evaluation_request
    assert "Critical loss." in evaluation_request

    invalid_scores = {
        participant_id: {
            "problem_discovery": 0,
            "experiment_design": 5,
        }
        for participant_id in SPECIALIST_IDS
    }
    with pytest.raises(RuntimeError, match="evaluated alternatives"):
        _run(
            tmp_path,
            session_id="invalid-authored-scale",
            scripts=_scripts(
                "invalid-authored-scale",
                action="advance",
                initial_scores=invalid_scores,
            ),
            catalog=authored_catalog,
        )


def test_restriction_allegations_are_visible_and_do_not_change_minimax() -> None:
    """Render non-certifying allegations without changing minimax eligibility."""
    alternatives = _selection_alternatives("allegation")
    assessments = _selection_assessments(
        "allegation", alternatives, scores=((0, 1), (0, 1))
    )
    allegation = MandatoryViolation(
        requirement="No irreversible production action.",
        status="alleged",
        evidence="The proposal mentions a production command.",
    )
    assessments_with_allegation = (
        assessments[0].model_copy(
            update={"mandatory_violations": (allegation,)}
        ),
        *assessments[1:],
    )

    baseline = select_alternatives(
        session_id="baseline",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments,
    )
    with_allegation = select_alternatives(
        session_id="with-allegation",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments_with_allegation,
    )
    rendered = render_selection(
        with_allegation,
        alternatives,
        assessments_with_allegation,
    )

    assert with_allegation.selected_alternative_ids == baseline.selected_alternative_ids
    assert "No irreversible production action." in rendered
    assert "Allegation status: `alleged`" in rendered
    assert "Selection effect: none" in rendered
    assert "supports the human decision" in rendered
    assert "## Minimax calculation" in rendered
    assert "maximum loss" in rendered
    assert "Invocation:" in rendered


def test_execution_output_is_derived_from_persisted_records(tmp_path: Path) -> None:
    """Write JSON and Markdown projections after a complete execution."""
    _, repository, _ = _run(
        tmp_path,
        session_id="output",
        scripts=_scripts("output", action="advance"),
    )
    execution_directory = write_execution_output(
        repository=repository,
        session_id="output",
        output_directory=tmp_path / "outputs/technical-incident-triage",
    )
    payload = json.loads(
        (execution_directory / "execution.json").read_text(encoding="utf-8")
    )

    assert payload["session"]["status"] == "completed"
    assert payload["selection_status"] == "selected"
    markdown = (execution_directory / "result.md").read_text(encoding="utf-8")
    assert "# Minimax result" in markdown
    assert "Decision responsibility" in markdown
    assert "Stage execution:" in markdown
    assert "config/hydra/crew_catalog.yaml" in markdown
    invocations = [
        artifact for artifact in payload["artifacts"] if artifact["type"] == "invocation"
    ]
    assert invocations
    assert all(item["data"]["material_references"] for item in invocations)


def _selection_alternatives(session_id: str) -> tuple[Alternative, ...]:
    """Build two frozen alternatives for pure selection tests."""
    return tuple(
        Alternative(
            id=_stable_id(session_id, "alternative", author, "1"),
            session_id=session_id,
            version=1,
            author_ids=(author,),
            invocation_id=f"invocation-{author}",
            title=author,
            content=f"Content {author}",
            benefits=(),
            costs=(),
            requirements=(),
            rationale="Rationale.",
        )
        for author in ("a", "b")
    )


def _selection_assessments(
    session_id: str,
    alternatives: tuple[Alternative, ...],
    *,
    scores: tuple[tuple[int, int], tuple[int, int]],
) -> tuple[AlternativeAssessment, ...]:
    """Build a complete assessment matrix for pure selection tests."""
    return tuple(
        AlternativeAssessment(
            id=f"{participant_id}-{alternative.id}",
            session_id=session_id,
            participant_id=participant_id,
            alternative_id=alternative.id,
            alternative_version=alternative.version,
            round="final",
            invocation_id=f"invocation-{participant_id}",
            position="agreement" if score == 0 else "objection",
            loss_score=score,
            rationale="Explained assessment.",
            conditions=(),
            evidence=("Configured evidence.",),
            mandatory_violations=(),
        )
        for participant_index, participant_id in enumerate(("a", "b"))
        for alternative_index, alternative in enumerate(alternatives)
        for score in (scores[participant_index][alternative_index],)
    )


def _stable_id(*parts: str) -> str:
    """Mirror production deterministic IDs for scripted references."""
    return str(uuid5(NAMESPACE_URL, json.dumps(parts, ensure_ascii=True)))


def _dumping_step(response: AIMessage) -> ScenarioStep:
    """Wrap one scripted response so its complete request is emitted as content."""

    def dump(request: ModelRequestDump) -> AIMessage:
        """Preserve the response tool call and expose the model-facing request."""
        return with_request_dump(response, request)

    return dump


def _request_messages_text(request: ModelRequestDump) -> str:
    """Join model-message contents while excluding tool schemas from assertions."""
    messages = request["messages"]
    if not isinstance(messages, list):
        raise TypeError("Fake request messages must be a list.")
    return "\n".join(
        str(message["content"])
        for message in messages
        if isinstance(message, dict) and "content" in message
    )
