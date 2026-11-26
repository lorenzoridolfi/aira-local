"""Framework-real tests for the inspecting fake model boundary."""

import json
from collections.abc import Mapping, Sequence
from dataclasses import replace
from pathlib import Path
from typing import cast

import pytest
from fakes import (
    ModelRequestDump,
    ScriptedChatModel,
    ScriptedResponse,
    structured_response,
    with_request_dump,
)
from langchain_core.exceptions import ContextOverflowError
from langchain_core.messages import AIMessage, ToolMessage

from domain.models import ParticipantDefinition, ResourceReference
from services.catalog import (
    AuthoredResource,
    Catalog,
    ParticipantResources,
    create_agents,
    create_invocation_files,
    load_catalog,
)

MEMORY_MARKER = "FAKE_MEMORY_MARKER: preserve participant-specific context."
SKILL_BODY_MARKER = "Separate observed facts, hypotheses, risks, and decisions."


def test_fixed_fake_response_captures_complete_request() -> None:
    """Capture messages and model-call options even for a fixed response."""
    model = ScriptedChatModel(
        messages=iter([AIMessage(content="fixed")]),
        disable_streaming=True,
    )

    result = model.invoke(
        [{"role": "user", "content": "REQUEST_MARKER"}],
        stop=["STOP_MARKER"],
        request_option="REQUEST_OPTION",
    )

    assert result.content == "fixed"
    assert len(model.received_requests) == 1
    request = model.received_requests[0]
    assert "REQUEST_MARKER" in json.dumps(request["messages"])
    assert request["stop"] == ["STOP_MARKER"]
    assert request["model_kwargs"] == {"request_option": "REQUEST_OPTION"}


def test_scenario_step_receives_the_exact_captured_request() -> None:
    """Pass the same request object to the scenario callback and recorder."""
    observed: list[ModelRequestDump] = []

    def inspect(request: ModelRequestDump) -> AIMessage:
        """Retain the callback argument and expose it in the fake output."""
        observed.append(request)
        return with_request_dump(AIMessage(content=""), request)

    model = ScriptedChatModel(messages=iter([inspect]), disable_streaming=True)
    result = model.invoke([{"role": "user", "content": "Inspect."}])

    assert observed[0] is model.received_requests[0]
    assert json.loads(str(result.content)) == _json_value(observed[0])


def test_tool_binding_dump_is_exact_and_rebinding_is_isolated() -> None:
    """Retain exact tool schemas/options without mutating another binding."""
    base = ScriptedChatModel(
        messages=iter([AIMessage(content="first"), AIMessage(content="second")]),
        disable_streaming=True,
    )
    first = cast(
        ScriptedChatModel,
        base.bind_tools(
            [ParticipantDefinition],
            tool_choice="required",
            strict=True,
        ),
    )
    second = cast(
        ScriptedChatModel,
        base.bind_tools([_alternative_response], tool_choice="auto"),
    )

    first.invoke([{"role": "user", "content": "First binding."}])
    second.invoke([{"role": "user", "content": "Second binding."}])

    assert set(first.bound_tools) == {"ParticipantDefinition"}
    assert first.bound_tool_choice == "required"
    assert first.bound_tool_kwargs == {"strict": True}
    assert set(second.bound_tools) == {"_alternative_response"}
    assert second.bound_tool_choice == "auto"
    assert second.bound_tool_kwargs == {}
    assert base.bound_tools == {}
    assert first.received_requests[0]["tools"] == first.bound_tools
    assert second.received_requests[1]["tools"] == second.bound_tools


def test_fake_instances_keep_scripts_and_requests_independent() -> None:
    """Prevent one participant fake from consuming or recording another's call."""
    first = ScriptedChatModel(messages=iter(["first"]), disable_streaming=True)
    second = ScriptedChatModel(messages=iter(["second"]), disable_streaming=True)

    assert first.invoke("FIRST_PARTICIPANT").content == "first"
    assert second.invoke("SECOND_PARTICIPANT").content == "second"

    assert "FIRST_PARTICIPANT" in json.dumps(first.received_requests)
    assert "SECOND_PARTICIPANT" not in json.dumps(first.received_requests)
    assert "SECOND_PARTICIPANT" in json.dumps(second.received_requests)
    assert "FIRST_PARTICIPANT" not in json.dumps(second.received_requests)


def test_fake_script_exhaustion_fails_explicitly() -> None:
    """Raise a diagnostic error instead of repeating or inventing a response."""
    model = ScriptedChatModel(messages=iter([]), disable_streaming=True)

    with pytest.raises(RuntimeError, match="response script exhausted"):
        model.invoke("No scripted response remains.")


def test_context_overflow_is_reported_without_automatic_summarization() -> None:
    """Propagate provider overflow instead of summarizing or retrying context."""
    catalog = load_catalog(
        "technical-incident-triage",
        root=Path(__file__).resolve().parents[1],
    )

    def overflow(_request: ModelRequestDump) -> AIMessage:
        """Represent a provider rejecting the complete authorized context."""
        raise ContextOverflowError("Authorized context exceeds the model limit.")

    models = _models(catalog.participants, "problem_discovery", [overflow])
    agent = create_agents(catalog, models)["problem_discovery"]

    with pytest.raises(ContextOverflowError, match="exceeds the model limit"):
        agent.invoke(
            {
                "messages": [{"role": "user", "content": "Keep this context whole."}],
                "files": create_invocation_files(catalog, "problem_discovery"),
            }
        )

    assert len(models["problem_discovery"].received_requests) == 1


def test_fake_output_dumps_skill_memory_tools_and_real_tool_result() -> None:
    """Expose everything seen by the fake across native skill tool execution."""
    catalog = _catalog_with_experiment_memory()
    skill_call = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
                "id": "inspect-skill",
                "type": "tool_call",
            }
        ],
    )

    def request_skill(request: ModelRequestDump) -> AIMessage:
        """Return the initial request dump while asking for the real skill file."""
        return with_request_dump(skill_call, request)

    def finish(request: ModelRequestDump) -> AIMessage:
        """Return the post-tool request dump with a valid structured response."""
        return with_request_dump(_alternative_response("experiment_design"), request)

    models = _models(catalog.participants, "experiment_design", [request_skill, finish])
    result = create_agents(catalog, models)["experiment_design"].invoke(
        {
            "messages": [{"role": "user", "content": "Inspect all model inputs."}],
            "files": create_invocation_files(catalog, "experiment_design"),
        }
    )

    dumps = _output_dumps(result)
    assert dumps == [
        _json_value(item) for item in models["experiment_design"].received_requests
    ]
    initial_dump, post_tool_dump = dumps
    initial_text = json.dumps(initial_dump, ensure_ascii=False)
    post_tool_text = json.dumps(post_tool_dump, ensure_ascii=False)
    tools = initial_dump["tools"]

    assert set(tools) == {"AgentResponse", "read_file"}
    assert tools["read_file"]["parameters"]["properties"]["file_path"]
    assert tools["AgentResponse"]["parameters"]
    assert MEMORY_MARKER in initial_text
    assert "Design the smallest safe experiment" in initial_text
    assert "innovation-experiment" in initial_text
    assert SKILL_BODY_MARKER not in initial_text
    assert "/skills/innovation-experiment/SKILL.md" in post_tool_text
    assert SKILL_BODY_MARKER in post_tool_text

    tool_messages = [
        message for message in result["messages"] if isinstance(message, ToolMessage)
    ]
    assert tool_messages[0].name == "read_file"
    assert tool_messages[0].status == "success"
    assert tool_messages[0].tool_call_id == "inspect-skill"
    assert SKILL_BODY_MARKER in str(tool_messages[0].content)


def test_fake_output_proves_non_owner_memory_skill_and_tool_isolation() -> None:
    """Show that another participant receives none of the owner's private inputs."""
    catalog = _catalog_with_experiment_memory()

    def finish(request: ModelRequestDump) -> AIMessage:
        """Return the complete non-owner request for direct inspection."""
        return with_request_dump(_alternative_response("problem_discovery"), request)

    models = _models(catalog.participants, "problem_discovery", [finish])
    result = create_agents(catalog, models)["problem_discovery"].invoke(
        {
            "messages": [{"role": "user", "content": "Inspect isolated inputs."}],
            "files": create_invocation_files(catalog, "problem_discovery"),
        }
    )

    dump = _output_dumps(result)[0]
    serialized = json.dumps(dump, ensure_ascii=False)
    assert dump == _json_value(models["problem_discovery"].received_requests[0])
    assert set(dump["tools"]) == {"AgentResponse"}
    assert MEMORY_MARKER not in serialized
    assert "innovation-experiment" not in serialized
    assert SKILL_BODY_MARKER not in serialized


def test_compiled_agents_keep_model_history_and_bindings_isolated() -> None:
    """Keep participant markers, requests, and exposed tools in separate agents."""
    catalog = _catalog_with_experiment_memory()

    def experiment_dump(request: ModelRequestDump) -> AIMessage:
        """Expose the skill owner's independent request."""
        return with_request_dump(_alternative_response("experiment_design"), request)

    def problem_dump(request: ModelRequestDump) -> AIMessage:
        """Expose the non-owner's independent request."""
        return with_request_dump(_alternative_response("problem_discovery"), request)

    models = {
        participant_id: ScriptedChatModel(
            messages=iter(
                [experiment_dump]
                if participant_id == "experiment_design"
                else [problem_dump]
                if participant_id == "problem_discovery"
                else []
            ),
            disable_streaming=True,
        )
        for participant_id in catalog.participants
    }
    agents = create_agents(catalog, models)

    experiment_result = agents["experiment_design"].invoke(
        {
            "messages": [{"role": "user", "content": "EXPERIMENT_MARKER"}],
            "files": create_invocation_files(catalog, "experiment_design"),
        }
    )
    problem_result = agents["problem_discovery"].invoke(
        {
            "messages": [{"role": "user", "content": "PROBLEM_MARKER"}],
            "files": create_invocation_files(catalog, "problem_discovery"),
        }
    )

    experiment_dump_value = _output_dumps(experiment_result)[0]
    problem_dump_value = _output_dumps(problem_result)[0]
    experiment_text = json.dumps(experiment_dump_value, ensure_ascii=False)
    problem_text = json.dumps(problem_dump_value, ensure_ascii=False)
    assert "EXPERIMENT_MARKER" in experiment_text
    assert "PROBLEM_MARKER" not in experiment_text
    assert "PROBLEM_MARKER" in problem_text
    assert "EXPERIMENT_MARKER" not in problem_text
    assert set(experiment_dump_value["tools"]) == {"AgentResponse", "read_file"}
    assert set(problem_dump_value["tools"]) == {"AgentResponse"}
    assert len(models["experiment_design"].received_requests) == 1
    assert len(models["problem_discovery"].received_requests) == 1


def test_native_skill_read_rejects_another_participants_path() -> None:
    """Fail at the real Deep Agents filesystem boundary for an unauthorized skill."""
    catalog = _catalog_with_experiment_memory()
    unauthorized_read = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {"file_path": "/skills/proposal-evaluation/SKILL.md"},
                "id": "unauthorized-skill-read",
                "type": "tool_call",
            }
        ],
    )
    models = _models(
        catalog.participants,
        "experiment_design",
        [unauthorized_read, _alternative_response("experiment_design")],
    )

    result = create_agents(catalog, models)["experiment_design"].invoke(
        {
            "messages": [{"role": "user", "content": "Read another skill."}],
            "files": create_invocation_files(catalog, "experiment_design"),
        }
    )

    tool_message = next(
        message for message in result["messages"] if isinstance(message, ToolMessage)
    )
    assert tool_message.tool_call_id == "unauthorized-skill-read"
    assert tool_message.status == "error"
    assert "permission denied" in str(tool_message.content).lower()
    assert SKILL_BODY_MARKER not in str(tool_message.content)


def _catalog_with_experiment_memory() -> Catalog:
    """Return the active catalog with one retained test-only memory resource."""
    catalog = load_catalog(
        "technical-incident-triage",
        root=Path(__file__).resolve().parents[1],
    )
    resources = dict(catalog.resources)
    current = resources["experiment_design"]
    resources["experiment_design"] = ParticipantResources(
        dossier=current.dossier,
        memory=(
            AuthoredResource(
                reference=ResourceReference(
                    id="test-memory",
                    version="1",
                    path="test-memory/MEMORY.md",
                ),
                content=MEMORY_MARKER,
            ),
        ),
        skills=current.skills,
    )
    return replace(catalog, resources=resources)


def _models(
    participants: Mapping[str, ParticipantDefinition],
    scripted_participant: str,
    script: Sequence[ScriptedResponse],
) -> dict[str, ScriptedChatModel]:
    """Create isolated model instances with one scenario-driven participant."""
    return {
        participant_id: ScriptedChatModel(
            messages=iter(script if participant_id == scripted_participant else []),
            disable_streaming=True,
        )
        for participant_id in participants
    }


def _alternative_response(participant_id: str) -> AIMessage:
    """Build a valid alternative response for a direct Deep Agent invocation."""
    return structured_response(
        call_id=f"response-{participant_id}",
        type="alternative",
        rationale="Verified fake-model boundary.",
        alternative={
            "title": f"Alternative from {participant_id}",
            "content": "Deterministic content.",
            "benefits": [],
            "costs": [],
            "requirements": [],
        },
    )


def _output_dumps(result: Mapping[str, object]) -> list[dict[str, object]]:
    """Decode request dumps emitted in fake AI messages."""
    return [
        json.loads(str(message.content))
        for message in cast(Sequence[object], result["messages"])
        if isinstance(message, AIMessage) and str(message.content).startswith("{")
    ]


def _json_value(value: object) -> object:
    """Normalize a captured request exactly as the fake serializes its output."""
    return json.loads(
        json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    )
