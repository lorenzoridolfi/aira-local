"""Verify progressive disclosure through real LangGraph agents and queued models."""

import json
import shutil
from pathlib import Path

import pytest
from fakes import (
    ModelRequestDump,
    QueuedStep,
    ResponseQueue,
    ScenarioStep,
    ScriptedChatModel,
)
from langchain_core.messages import AIMessage, ToolMessage
from omegaconf import OmegaConf
from scenarios import alternative_response

from services.catalog import (
    Catalog,
    create_agents,
    create_invocation_files,
    load_catalog,
)

ROOT = Path(__file__).resolve().parents[1]
SQUAD = "technical-incident-triage"


def _skill_catalog(root: Path, participant: str = "experiment_design") -> Catalog:
    """Select either existing skill owner using the official Hydra catalog."""
    shutil.copytree(ROOT / "config", root / "config")
    path = root / "config/hydra/crew_catalog.yaml"
    configuration = OmegaConf.load(path)
    if participant == "product_design":
        squad = configuration.catalog.squads[SQUAD]
        squad.participant_ids = [
            participant if item == "experiment_design" else item
            for item in squad.participant_ids
        ]
        for phase in squad.process.phases:
            phase.participant_ids = [
                participant if item == "experiment_design" else item
                for item in phase.participant_ids
            ]
    OmegaConf.save(configuration, path)
    return load_catalog(SQUAD, root=root)


@pytest.mark.asyncio
@pytest.mark.parametrize("asynchronous", [False, True])
@pytest.mark.parametrize("participant", ["experiment_design", "product_design"])
async def test_skill_is_discovered_then_read_through_real_agent(
    tmp_path: Path, participant: str, asynchronous: bool,
) -> None:
    """Expose only metadata initially and the frozen owner body after a real tool."""
    catalog = _skill_catalog(tmp_path, participant)
    skill = catalog.resources[participant].skills[0]
    path = f"/skills/{skill.reference.id}/SKILL.md"
    marker = skill.content.splitlines()[-1]

    def discover(request: ModelRequestDump) -> AIMessage:
        """Require metadata and usage instructions before choosing the skill."""
        text = json.dumps(request)
        assert skill.name in text
        assert skill.description in text
        assert "then follow them" in text
        assert marker not in text
        return AIMessage(content="", tool_calls=[{
            "name": "read_file", "args": {"file_path": path},
            "id": "read-owner-skill", "type": "tool_call",
        }])

    def apply(request: ModelRequestDump) -> AIMessage:
        """Require the actual correlated tool result before producing output."""
        messages = [item for item in request["messages"] if item["type"] == "tool"]
        assert len(messages) == 1
        assert messages[0]["status"] == "success"
        assert messages[0]["tool_call_id"] == "read-owner-skill"
        assert marker in messages[0]["content"]
        assert "FORGED_SKILL" not in messages[0]["content"]
        return alternative_response(participant)

    queue = ResponseQueue(participant, [
        QueuedStep("discover", discover), QueuedStep("apply", apply),
    ])
    models = {
        identifier: ScriptedChatModel(messages=(
            queue if identifier == participant
            else iter([alternative_response(identifier)])
        ))
        for identifier in catalog.participants
    }
    agent = create_agents(catalog, models)[participant]
    (tmp_path / skill.reference.path).write_text("Changed on disk.", encoding="utf-8")
    files = create_invocation_files(catalog, participant)
    assert files[path] == skill.content
    files[path] = "FORGED_SKILL"
    request = {
        "messages": [{"role": "user", "content": "Apply your configured skill."}],
        "files": files,
    }
    result = (
        await agent.ainvoke(request) if asynchronous else agent.invoke(request)
    )
    assert result["structured_response"].type == "alternative"
    assert queue.remaining == ()
    assert queue.consumed == ["discover", "apply"]


@pytest.mark.parametrize("path", [
    "/skills/proposal-evaluation/SKILL.md",
    "/skills/innovation-experiment/../proposal-evaluation/SKILL.md",
    "config/skills/innovation-experiment/SKILL.md",
])
def test_skill_reader_rejects_non_owner_and_noncanonical_paths(
    tmp_path: Path, path: str,
) -> None:
    """Deny another owner's skill and traversal before exposing any bytes."""
    catalog = _skill_catalog(tmp_path)
    models = {
        identifier: ScriptedChatModel(messages=iter([
            AIMessage(content="", tool_calls=[{
                "name": "read_file", "args": {"file_path": path},
                "id": "denied-read", "type": "tool_call",
            }]), alternative_response(identifier),
        ]))
        for identifier in catalog.participants
    }
    result = create_agents(catalog, models)["experiment_design"].invoke({
        "messages": [{"role": "user", "content": "Read the supplied path."}],
    })
    message = next(item for item in result["messages"] if isinstance(item, ToolMessage))
    assert message.status == "error"
    assert message.tool_call_id == "denied-read"
    assert "permission denied" in message.content.lower()
    assert "Identify the smallest" not in message.content


def test_skill_read_uses_hydra_default_and_explicit_pagination(tmp_path: Path) -> None:
    """Keep zero-based offsets, original line numbers and a Hydra default page."""
    _skill_catalog(tmp_path)
    configuration_path = tmp_path / "config/hydra/crew_catalog.yaml"
    configuration = OmegaConf.load(configuration_path)
    configuration.skills.read_default_lines = 2
    OmegaConf.save(configuration, configuration_path)
    catalog = load_catalog(SQUAD, root=tmp_path)
    participant = "experiment_design"
    path = "/skills/innovation-experiment/SKILL.md"
    calls = [
        {"file_path": path}, {"file_path": path, "offset": 2, "limit": 2},
        {"file_path": path, "offset": -1},
    ]

    def page_step(index: int, arguments: dict[str, str | int]) -> ScenarioStep:
        """Bind each requested page in its own request-validating callback."""
        def respond(request: ModelRequestDump) -> AIMessage:
            """Require the skill tool at the actual model boundary."""
            assert "read_file" in request["tools"]
            return AIMessage(content="", tool_calls=[{
                "name": "read_file", "args": arguments,
                "id": f"page-{index}", "type": "tool_call",
            }])
        return respond

    def finish(_request: ModelRequestDump) -> AIMessage:
        """Return the structured alternative after the requested pages."""
        return alternative_response(participant)

    queue = ResponseQueue(participant, [
        *[QueuedStep(str(index), page_step(index, arguments))
          for index, arguments in enumerate(calls)],
        QueuedStep("finish", finish),
    ])
    models = {
        identifier: ScriptedChatModel(messages=(
            queue if identifier == participant
            else iter([alternative_response(identifier)])
        ))
        for identifier in catalog.participants
    }
    result = create_agents(catalog, models)[participant].invoke({
        "messages": [{"role": "user", "content": "Read successive pages."}],
    })
    messages = [item for item in result["messages"] if isinstance(item, ToolMessage)]
    assert messages[0].content == "1  ---\n2  name: innovation-experiment"
    assert messages[1].content == (
        "3  description: Structures a safe, evidence-based technical innovation "
        "experiment.\n4  ---"
    )
    assert messages[2].status == "error"
    assert queue.remaining == ()


@pytest.mark.parametrize("content, message", [
    ("# Missing frontmatter", "YAML frontmatter"),
    ("---\nname: another-skill\ndescription: Valid.\n---\nBody", "name must match"),
    ("---\nname: innovation-experiment\n---\nBody", "valid description"),
    (
        "---\nname: innovation-experiment\ndescription: Valid.\n---\n",
        "must not be empty",
    ),
])
def test_skill_catalog_rejects_invalid_authored_metadata(
    tmp_path: Path, content: str, message: str,
) -> None:
    """Fail at catalog loading rather than silently omitting a configured skill."""
    _skill_catalog(tmp_path)
    path = tmp_path / "config/skills/innovation-experiment/SKILL.md"
    path.write_text(content, encoding="utf-8")
    with pytest.raises(ValueError, match=message):
        load_catalog(SQUAD, root=tmp_path)
