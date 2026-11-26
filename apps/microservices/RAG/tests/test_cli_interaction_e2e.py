"""Exercise configured participant interactions through the complete local CLI."""

import json
import shutil
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import pytest
from fakes import ModelRequestDump, QueuedStep, ResponseQueue, ScriptedChatModel
from langchain_core.messages import AIMessage
from omegaconf import OmegaConf
from scenarios import (
    SPECIALIST_IDS,
    alternative_response,
    evaluation_response,
    facilitation_response,
)

from domain.models import JSONObject, ParticipantDefinition, SquadDefinition
from infrastructure.postgres_repository import PostgresRepository
from postgres_support import postgres_database
from services.app import main

ROOT = Path(__file__).resolve().parents[1]
SQUAD = "technical-incident-triage"
EARLY_SQUAD = "technical-incident-triage-early-facilitation"


@dataclass(frozen=True)
class InteractionCase:
    """Declare expectations independently of the engine's process traversal."""

    name: str
    action: str = "advance"
    targets: tuple[str, ...] = ()
    early: bool = False
    omit_facilitator: bool = False
    restricted: bool = False
    outcome: str = "selected"
    failure: str = ""
    specialists: tuple[str, ...] = SPECIALIST_IDS
    challenge: str = "Investigate the incident without changing production."


CASES = (
    InteractionCase("advance"),
)


def _stages(case: InteractionCase, participant: str) -> tuple[str, ...]:
    """Specify the expected local call order without reading configured edges."""
    if participant == "facilitator":
        return (
            ()
            if case.omit_facilitator
            else ("triage" if case.early else "facilitation",)
        )
    if case.early:
        stages = ["proposals"]
        if case.action == "advance":
            stages.append("assess")
        elif case.action == "review":
            if participant in case.targets:
                stages.append("revise")
            stages.append("reassess")
        return tuple(stages)
    stages = ["alternatives", "evaluation"]
    if case.action == "review":
        if participant in case.targets:
            stages.append("revision")
        stages.append("reevaluation")
    return tuple(stages)


def _prepare(root: Path, case: InteractionCase) -> tuple[str, JSONObject]:
    """Copy authored configuration and apply the scenario's explicit variation."""
    shutil.copytree(ROOT / "config", root / "config")
    squad_id = EARLY_SQUAD if case.early else SQUAD
    path = root / "config/hydra/crew_catalog.yaml"
    nodes = OmegaConf.to_container(OmegaConf.load(path), resolve=True)
    squad = nodes["catalog"]["squads"][squad_id]
    phases = squad["process"]["phases"]
    if case.specialists != SPECIALIST_IDS:
        squad["participant_ids"] = [*case.specialists, "facilitator"]
        for phase in phases:
            if phase["operation"] in {
                "alternatives",
                "evaluation",
                "revision",
                "reevaluation",
            }:
                phase["participant_ids"] = list(case.specialists)
    if case.omit_facilitator:
        phases[:] = [
            phase
            for phase in phases
            if phase["operation"] in {"alternatives", "evaluation", "selection"}
        ]
        next(phase for phase in phases if phase["operation"] == "evaluation")[
            "next"
        ] = "selection"
    if case.restricted:
        next(phase for phase in phases if phase["operation"] == "facilitation")[
            "inputs"
        ] = ["initial_alternatives"]
    if case.failure == "undeclared-action":
        next(phase for phase in phases if phase["operation"] == "facilitation")[
            "on"
        ].pop("review")
        phases[:] = [
            phase
            for phase in phases
            if phase["operation"] not in {"revision", "reevaluation"}
        ]
        squad["max_revision_rounds"] = 0
    OmegaConf.save(OmegaConf.create(nodes), path)
    return squad_id, squad


def _respond(
    request: ModelRequestDump,
    *,
    participant: str,
    stage: str,
    case: InteractionCase,
    repository: PostgresRepository,
) -> AIMessage:
    """Validate actual model-visible context and return one controlled contribution."""
    messages = request["messages"]
    human = [message for message in messages if message["type"] == "human"]
    assert len(human) == 1
    assert not any(message["type"] in {"ai", "tool"} for message in messages)
    payload = json.loads(human[0]["content"])
    invocation, supplied = payload["invocation"], payload["artifacts"]
    assert invocation["participant_id"] == participant
    assert invocation["stage"] == stage
    assert invocation["challenge"] == case.challenge
    assert invocation["information"] == ["Errors increased after the release."]
    assert invocation["constraints"] == ["Human approval before production changes."]
    assert invocation["prior_artifact_ids"] == [item["id"] for item in supplied]
    stored = repository.list_artifacts(invocation["session_id"])
    by_id = {item.id: item for item in stored}
    assert by_id[invocation["id"]].data == invocation
    assert all(by_id[item["id"]].data == item for item in supplied)
    proposals = [
        item.data
        for item in stored
        if item.type == "alternative" and item.data["version"] == 1
    ]
    expected = []
    if stage in {"evaluation", "assess", "facilitation", "triage"}:
        assert len(proposals) == len(case.specialists)
        expected = proposals
        if stage == "facilitation" and not case.restricted:
            assessments = [item.data for item in stored if item.type == "assessment"]
            assert len(assessments) == len(case.specialists) ** 2
            expected = proposals + assessments
    elif stage in {"revision", "revise"}:
        expected = [item for item in proposals if item["author_ids"] == [participant]]
        assert f"Question for {participant}" in invocation["instruction"]
        for other in set(case.specialists) - {participant}:
            assert f"Question for {other}" not in invocation["instruction"]
    elif stage in {"reevaluation", "reassess"}:
        expected = [
            item.data
            for item in stored
            if item.type == "alternative"
            and item.data["version"] == (2 if item.author_id in case.targets else 1)
        ]
        assert len(expected) == len(case.specialists)
    assert {item["id"] for item in supplied} == {item["id"] for item in expected}

    if (
        case.failure == "wrong-type"
        and participant == "experiment_design"
        and stage == "evaluation"
    ):
        return alternative_response(participant)
    if (
        case.failure in {"revision-error", "reevaluation-error"}
        and participant == "experiment_design"
        and stage == case.failure.removesuffix("-error")
    ):
        raise ValueError(f"Scripted failure in {stage}.")
    if stage in {"alternatives", "proposals", "revision", "revise"}:
        return alternative_response(
            participant, 2 if stage in {"revision", "revise"} else 1
        )
    if participant == "facilitator":
        response = facilitation_response(invocation["session_id"], case.action)
        if case.action == "review":
            response.tool_calls[0]["args"]["questions"] = [
                {
                    "issue": f"Question for {target}",
                    "source_participant_id": "problem_discovery",
                    "target_participant_ids": [target],
                    "alternative_ids": [
                        item["id"]
                        for item in proposals
                        if item["author_ids"] == [target]
                    ],
                }
                for target in case.targets
            ]
        return response
    scores = {
        author: 0 if author == "problem_discovery" else 1 for author in case.specialists
    }
    if case.name == "divergence":
        scores = {
            "problem_discovery": 0 if participant == "problem_discovery" else 3,
            "experiment_design": 2,
        }
    elif case.outcome == "tie":
        scores = dict.fromkeys(case.specialists, 1)
    elif stage in {"reevaluation", "reassess"}:
        scores = {
            author: 0 if author == "experiment_design" else 2
            for author in case.specialists
        }
    response = evaluation_response(
        participant,
        specialist_ids=case.specialists,
        scores=scores,
        pending_author="experiment_design"
        if case.outcome == "blocked" and participant == "experiment_design"
        else None,
        suffix=stage,
    )
    if case.name == "divergence" and participant == "experiment_design":
        response.tool_calls[0]["args"]["assessments"][0]["position"] = "objection"
    if case.failure == "incomplete-row" and participant == "experiment_design":
        response.tool_calls[0]["args"]["assessments"].pop()
    return response


def _queues(case: InteractionCase, repository: PostgresRepository) -> dict[str, ResponseQueue]:
    """Build isolated FIFO scripts with named requests, not a global call schedule."""
    queues = {}
    for participant in (*case.specialists, "facilitator"):
        steps = [
            QueuedStep(
                stage,
                lambda request, participant=participant, stage=stage: _respond(
                    request,
                    participant=participant,
                    stage=stage,
                    case=case,
                    repository=repository,
                ),
            )
            for stage in _stages(case, participant)
        ]
        if case.failure == "exhausted" and participant == "experiment_design":
            steps = steps[:1]
        queues[participant] = ResponseQueue(participant, steps)
    return queues


def _model_factory(
    queues: dict[str, ResponseQueue],
) -> Callable[[ParticipantDefinition], ScriptedChatModel]:
    """Keep every CLI command on the same observable, offline model boundary."""

    def factory(participant: ParticipantDefinition) -> ScriptedChatModel:
        """Bind the participant's queue to a real Deep Agent-compatible model."""
        return ScriptedChatModel(
            messages=queues[participant.id], disable_streaming=True
        )

    return factory


def _start(
    root: Path,
    squad_id: str,
    queues: dict[str, ResponseQueue],
    *,
    challenge: str = "Investigate the incident without changing production.",
) -> None:
    """Invoke the production application with only its chat-model boundary replaced."""
    main(
        [
            "--database",
            postgres_database(root / "crew"),
            "start",
            squad_id,
            challenge,
            "--tenant-id",
            "tests",
            "--user-id",
            "cli-e2e",
            "--context-id",
            squad_id,
            "--information",
            "Errors increased after the release.",
            "--constraint",
            "Human approval before production changes.",
        ],
        root=root,
        model_factory=_model_factory(queues),
    )


def _events(root: Path, squad_id: str, session_id: str) -> list[JSONObject]:
    """Read the actual JSONL trace emitted by the application."""
    path = root / "traces" / squad_id / session_id / "trace.jsonl"
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()]


@pytest.mark.parametrize("case", CASES, ids=lambda case: case.name)
def test_participant_interactions_end_to_end(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    case: InteractionCase,
) -> None:
    """Verify requests, causal barriers, persistence and restart for each interaction."""
    squad_id, squad = _prepare(tmp_path, case)
    queues = _queues(case, PostgresRepository(postgres_database(tmp_path / "crew")))
    _start(tmp_path, squad_id, queues)
    result = json.loads(capsys.readouterr().out)
    session_id = result["session_id"]
    repository = PostgresRepository(postgres_database(tmp_path / "crew"))
    session = repository.get_session(session_id)
    artifacts = repository.list_artifacts(session_id)
    assert session.composition["squad"] == SquadDefinition.model_validate(
        squad
    ).model_dump(mode="json")
    for participant, queue in queues.items():
        assert tuple(queue.consumed) == _stages(case, participant)
        assert queue.remaining == ()
    assert result["selection_status"] == case.outcome
    assert (
        session.status
        == {
            "selected": "completed",
            "tie": "completed_with_divergence",
            "blocked": "inconclusive",
            "not_requested": "inconclusive",
        }[case.outcome]
    )
    alternatives = [item for item in artifacts if item.type == "alternative"]
    assert len(alternatives) == len(case.specialists) + len(case.targets)
    assert {item.author_id for item in alternatives} == set(case.specialists)
    movements = [item for item in artifacts if item.type == "facilitator_movement"]
    assert len(movements) == (0 if case.omit_facilitator else 1)
    if movements:
        assert movements[0].data["action"] == case.action
        assert movements[0].author_id == "facilitator"
    initial_count = (
        0 if case.early and case.action != "advance" else len(case.specialists) ** 2
    )
    assert (
        len(
            [
                item
                for item in artifacts
                if item.type == "assessment" and item.data["round"] == "initial"
            ]
        )
        == initial_count
    )
    initial_pairs = {
        (item.author_id, item.data["alternative_id"], item.data["alternative_version"])
        for item in artifacts
        if item.type == "assessment" and item.data["round"] == "initial"
    }
    assert initial_pairs == {
        (participant, alternative.id, 1)
        for participant in case.specialists
        for alternative in alternatives
        if alternative.data["version"] == 1 and initial_count
    }
    selections = [item for item in artifacts if item.type == "selection_result"]
    if case.outcome == "not_requested":
        assert selections == []
        assert "end" in session.result
    else:
        assert len(selections) == 1
        selection = selections[0].data
        expected_authors = (
            set(case.specialists)
            if case.outcome == "tie"
            else set()
            if case.outcome == "blocked"
            else {
                "experiment_design"
                if case.name == "divergence" or case.action == "review"
                else "problem_discovery"
            }
        )
        assert {
            item.author_id
            for item in alternatives
            if item.id in selection["selected_alternative_ids"]
        } == expected_authors
        current = {
            item.id: item
            for item in alternatives
            if item.data["version"] == (2 if item.author_id in case.targets else 1)
        }
        assert set(selection["selected_alternative_ids"]) <= set(current)
        if case.outcome != "blocked":
            assert {score["alternative_id"] for score in selection["scores"]} == set(
                current
            )
        if case.action == "review":
            final = [
                item
                for item in artifacts
                if item.type == "assessment" and item.data["round"] == "final"
            ]
            assert len(final) == len(case.specialists) ** 2
            assert {
                (item.author_id, item.data["alternative_id"]) for item in final
            } == {
                (participant, alternative_id)
                for participant in case.specialists
                for alternative_id in current
            }
            assert all(
                item.data["alternative_version"]
                == current[item.data["alternative_id"]].data["version"]
                for item in final
            )
    events = _events(tmp_path, squad_id, session_id)
    assert all(event["session_id"] == session_id for event in events)
    assert len({event["trace_id"] for event in events}) == 1
    assert [event["sequence"] for event in events] == list(range(1, len(events) + 1))
    invocations = {item.id: item for item in artifacts if item.type == "invocation"}
    calls = [event for event in events if event["event"] == "agent.invocation.started"]
    assert {event["invocation_id"] for event in calls} == set(invocations)
    for event in calls:
        invocation = invocations[event["invocation_id"]].data
        assert event["participant_id"] == invocation["participant_id"]
        assert event["stage"] == invocation["stage"]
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
            event["sequence"] for event in calls if event["stage"] in consumers
        ]
        if dependent:
            barrier = next(
                event["sequence"]
                for event in events
                if event["event"] == "orchestrator.node.completed"
                and event["stage"] == f"{producer}__collect"
            )
            assert barrier < min(dependent)
    output = tmp_path / "outputs" / squad_id / session_id
    assert session.result in (output / "result.md").read_text(encoding="utf-8")
    execution = json.loads((output / "execution.json").read_text(encoding="utf-8"))
    assert execution["session"]["status"] == session.status
    assert {item["id"] for item in execution["artifacts"]} == {
        item.id for item in artifacts
    }
    main(
        ["--database", postgres_database(tmp_path / "crew"), "show", session_id],
        root=tmp_path,
        model_factory=_model_factory(queues),
    )
    assert json.loads(capsys.readouterr().out)["selection_status"] == case.outcome
    exported = tmp_path / "export.md"
    main(
        ["--database", postgres_database(tmp_path / "crew"), "export", session_id, str(exported)],
        root=tmp_path,
        model_factory=_model_factory(queues),
    )
    assert exported.read_text(encoding="utf-8") == (output / "result.md").read_text(
        encoding="utf-8"
    )
    assert all(queue.remaining == () for queue in queues.values())


@pytest.mark.parametrize(
    "failure",
    [
        "undeclared-action",
    ],
)
def test_interaction_failure_preserves_accepted_work(
    tmp_path: Path, failure: str
) -> None:
    """Stop downstream phases while preserving completed and in-flight sibling work."""
    case = InteractionCase(failure, "review", ("experiment_design",), failure=failure)
    squad_id, _ = _prepare(tmp_path, case)
    repository = PostgresRepository(postgres_database(tmp_path / "crew"))
    queues = _queues(case, repository)
    with pytest.raises(RuntimeError) as captured:
        _start(tmp_path, squad_id, queues)
    causes = []
    error = captured.value
    while error is not None:
        causes.append(str(error))
        error = error.__cause__
    if failure == "exhausted":
        assert any(
            "Unexpected model call for experiment_design" in cause for cause in causes
        )
    elif failure.endswith("-error"):
        assert any("Scripted failure in" in cause for cause in causes)
    else:
        expected_error = {
            "wrong-type": "Response alternative received in stage requiring evaluation",
            "incomplete-row": "Assessments must cover every alternative author exactly once",
            "undeclared-action": "The composition does not authorize this movement",
        }[failure]
        assert any(expected_error in cause for cause in causes)
    trace_paths = tuple((tmp_path / "traces" / squad_id).iterdir())
    assert len(trace_paths) == 1
    session_id = trace_paths[0].name
    artifacts = repository.list_artifacts(session_id)
    assert repository.get_session(session_id).status == "failed"
    assert (
        len(
            [
                item
                for item in artifacts
                if item.type == "alternative" and item.data["version"] == 1
            ]
        )
        == 2
    )
    assert not any(item.type == "selection_result" for item in artifacts)
    stage = (
        "facilitation"
        if failure == "undeclared-action"
        else failure.removesuffix("-error")
        if failure.endswith("-error")
        else "evaluation"
    )
    participant = (
        "facilitator" if failure == "undeclared-action" else "experiment_design"
    )
    failed = next(
        item
        for item in artifacts
        if item.type == "failure" and item.data["stage"] == stage
    )
    assert failed.data["participant_id"] == participant
    assert failed.data["invocation_id"] in {
        item.id for item in artifacts if item.type == "invocation"
    }
    assert not any(
        item.type != "invocation"
        and item.type != "failure"
        and item.data.get("invocation_id") == failed.data["invocation_id"]
        for item in artifacts
    )
    expected_suffix = {
        "exhausted": (),
        "wrong-type": ("revision", "reevaluation"),
        "incomplete-row": ("revision", "reevaluation"),
        "undeclared-action": ("revision", "reevaluation"),
        "revision-error": ("reevaluation",),
        "reevaluation-error": (),
    }[failure]
    assert queues["experiment_design"].remaining == expected_suffix
    if stage == "evaluation":
        assert queues["facilitator"].remaining == ("facilitation",)
    if stage == "reevaluation":
        assert any(
            item.type == "alternative" and item.data["version"] == 2
            for item in artifacts
        )
    events = _events(tmp_path, squad_id, session_id)
    expected_event = (
        "agent.invocation.completed"
        if failure in {"incomplete-row", "undeclared-action"}
        else "agent.invocation.failed"
    )
    assert any(
        event["event"] == expected_event
        and event["invocation_id"] == failed.data["invocation_id"]
        for event in events
    )
    assert any(
        event["event"] == "orchestrator.node.failed" and event["stage"] == stage
        for event in events
    )
    assert not any(event["stage"] == "selection" for event in events)
    assert (tmp_path / "outputs" / squad_id / session_id / "result.md").exists()


def test_skill_round_trip_stays_inside_one_invocation(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Consume two model steps around a real skill read, then start a fresh phase."""
    case = InteractionCase("skill-round-trip")
    squad_id, _ = _prepare(tmp_path, case)
    skill_path = tmp_path / "config/skills/innovation-experiment/SKILL.md"
    marker = "E2E_SKILL_BODY_VISIBLE_AFTER_READ"
    skill_path.write_text(
        skill_path.read_text(encoding="utf-8") + f"\n{marker}\n", encoding="utf-8"
    )
    repository = PostgresRepository(postgres_database(tmp_path / "crew"))
    queues = _queues(case, repository)
    requests: list[ModelRequestDump] = []

    def read_skill(request: ModelRequestDump) -> AIMessage:
        """Check fresh invocation input before requesting an authorized real tool."""
        _respond(
            request,
            participant="experiment_design",
            stage="alternatives",
            case=case,
            repository=repository,
        )
        assert marker not in json.dumps(request)
        requests.append(request)
        return AIMessage(
            content="",
            tool_calls=[
                {
                    "name": "read_file",
                    "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
                    "id": "e2e-read-skill",
                    "type": "tool_call",
                }
            ],
        )

    def finish_alternative(request: ModelRequestDump) -> AIMessage:
        """Require the correlated tool result before returning the business response."""
        requests.append(request)
        tools = [
            message for message in request["messages"] if message["type"] == "tool"
        ]
        assert len(tools) == 1
        assert tools[0]["tool_call_id"] == "e2e-read-skill"
        assert tools[0]["status"] == "success"
        assert marker in str(tools[0]["content"])
        initial_human = [
            message for message in requests[0]["messages"] if message["type"] == "human"
        ]
        assert [
            message for message in request["messages"] if message["type"] == "human"
        ] == initial_human
        invocation = json.loads(initial_human[0]["content"])["invocation"]
        assert not any(
            item.type == "alternative" and item.author_id == "experiment_design"
            for item in repository.list_artifacts(invocation["session_id"])
        )
        return alternative_response("experiment_design")

    def evaluate(request: ModelRequestDump) -> AIMessage:
        """Reject leakage of the preceding invocation's internal tool history."""
        assert marker not in json.dumps(request)
        assert "e2e-read-skill" not in json.dumps(request)
        requests.append(request)
        return _respond(
            request,
            participant="experiment_design",
            stage="evaluation",
            case=case,
            repository=repository,
        )

    queues["experiment_design"] = ResponseQueue(
        "experiment_design",
        [
            QueuedStep("alternatives:read-skill", read_skill),
            QueuedStep("alternatives:respond", finish_alternative),
            QueuedStep("evaluation", evaluate),
        ],
    )
    _start(tmp_path, squad_id, queues)
    result = json.loads(capsys.readouterr().out)
    assert result["status"] == "completed"
    assert all(queue.remaining == () for queue in queues.values())
    assert queues["experiment_design"].consumed == [
        "alternatives:read-skill",
        "alternatives:respond",
        "evaluation",
    ]
    artifacts = repository.list_artifacts(result["session_id"])
    invocation = next(
        item
        for item in artifacts
        if item.type == "invocation"
        and item.data["participant_id"] == "experiment_design"
        and item.data["stage"] == "alternatives"
    )
    contributions = [
        item
        for item in artifacts
        if item.type == "alternative" and item.author_id == "experiment_design"
    ]
    assert len(contributions) == 1
    assert contributions[0].data["invocation_id"] == invocation.id
    events = _events(tmp_path, squad_id, result["session_id"])
    same_invocation = [
        event for event in events if event["invocation_id"] == invocation.id
    ]
    assert sum(event["event"] == "model.started" for event in same_invocation) == 2
    assert sum(event["event"] == "model.completed" for event in same_invocation) == 2
    assert (
        sum(event["event"] == "agent.invocation.started" for event in same_invocation)
        == 1
    )
    assert sum(event["event"] == "tool.completed" for event in same_invocation) == 1


def test_successive_sessions_keep_context_and_outputs_separate(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Run two starts on one database and reread both without new model calls."""
    first = InteractionCase("first", challenge="FIRST_SESSION: investigate latency.")
    second = InteractionCase(
        "second",
        "review",
        ("experiment_design",),
        challenge="SECOND_SESSION: investigate data loss.",
    )
    squad_id, _ = _prepare(tmp_path, first)
    repository = PostgresRepository(postgres_database(tmp_path / "crew"))
    first_queues = _queues(first, repository)
    _start(tmp_path, squad_id, first_queues, challenge=first.challenge)
    first_result = json.loads(capsys.readouterr().out)
    first_id = first_result["session_id"]
    first_session = repository.get_session(first_id)
    first_artifacts = repository.list_artifacts(first_id)
    first_paths = [
        tmp_path / "outputs" / squad_id / first_id / filename
        for filename in ("execution.json", "result.md")
    ]
    first_paths.append(tmp_path / "traces" / squad_id / first_id / "trace.jsonl")
    first_bytes = {path: path.read_bytes() for path in first_paths}
    second_queues = _queues(second, repository)

    def isolated_response(
        request: ModelRequestDump, *, participant: str, stage: str
    ) -> AIMessage:
        """Reject any first-session marker or artifact in the next session."""
        text = json.dumps(request)
        assert first.challenge not in text
        assert first_id not in text
        assert all(item.id not in text for item in first_artifacts)
        return _respond(
            request,
            participant=participant,
            stage=stage,
            case=second,
            repository=repository,
        )

    for participant, queue in tuple(second_queues.items()):
        second_queues[participant] = ResponseQueue(
            participant,
            [
                QueuedStep(
                    step.name,
                    lambda request, participant=participant, stage=step.name: (
                        isolated_response(
                            request,
                            participant=participant,
                            stage=stage,
                        )
                    ),
                )
                for step in queue.steps
            ],
        )
    _start(tmp_path, squad_id, second_queues, challenge=second.challenge)
    second_result = json.loads(capsys.readouterr().out)
    second_id = second_result["session_id"]
    assert first_id != second_id
    assert first_result["status"] == second_result["status"] == "completed"
    reopened = PostgresRepository(postgres_database(tmp_path / "crew"))
    assert reopened.get_session(first_id) == first_session
    assert reopened.list_artifacts(first_id) == first_artifacts
    assert all(path.read_bytes() == contents for path, contents in first_bytes.items())
    assert not {item.id for item in first_artifacts} & {
        item.id for item in reopened.list_artifacts(second_id)
    }
    assert (
        reopened.get_session(first_id).thread_id
        != reopened.get_session(second_id).thread_id
    )
    assert {
        event["trace_id"] for event in _events(tmp_path, squad_id, first_id)
    }.isdisjoint(
        {event["trace_id"] for event in _events(tmp_path, squad_id, second_id)}
    )
    for session_id, case, queues in (
        (first_id, first, first_queues),
        (second_id, second, second_queues),
    ):
        assert all(queue.remaining == () for queue in queues.values())
        assert all(
            tuple(queue.consumed) == _stages(case, participant)
            for participant, queue in queues.items()
        )
        main(
            ["--database", postgres_database(tmp_path / "crew"), "show", session_id],
            root=tmp_path,
            model_factory=_model_factory(queues),
        )
        shown = json.loads(capsys.readouterr().out)
        assert shown["session"]["challenge"] == case.challenge
        exported = tmp_path / f"{session_id}.md"
        main(
            [
                "--database",
                postgres_database(tmp_path / "crew"),
                "export",
                session_id,
                str(exported),
            ],
            root=tmp_path,
            model_factory=_model_factory(queues),
        )
        assert (
            exported.read_bytes()
            == (tmp_path / "outputs" / squad_id / session_id / "result.md").read_bytes()
        )
