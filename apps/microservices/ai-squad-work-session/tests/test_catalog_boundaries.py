"""Boundary tests for authored catalog, resources, and agent composition."""

import json
from pathlib import Path

import pytest
from fakes import (
    ModelRequestDump,
    ScriptedChatModel,
    structured_response,
    with_request_dump,
)
from langchain.agents.structured_output import StructuredOutputValidationError
from langchain_core.messages import AIMessage, ToolMessage

from services.catalog import (
    Catalog,
    create_agents,
    create_invocation_files,
    load_catalog,
    snapshot_catalog,
    snapshot_composition,
)
from services.dossiers import load_dossier

ROOT = Path(__file__).resolve().parents[1]
SQUAD_ID = "technical-incident-triage"


def test_missing_memory_resource_prevents_catalog_loading(tmp_path: Path) -> None:
    """Reject a participant catalog that references missing memory."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/participants.json"
    data = _json(path)
    _participant(data, "problem_discovery")["memory"] = [
        {"id": "missing-memory", "version": "1", "path": "missing/MEMORY.md"}
    ]
    _write(path, data)

    with pytest.raises(FileNotFoundError, match="Required file does not exist"):
        load_catalog(SQUAD_ID, root=root)


def test_squad_id_cannot_escape_its_direct_directory() -> None:
    """Reject squad identifiers that are not safe directory names."""
    with pytest.raises(ValueError, match="Invalid squad ID"):
        load_catalog(f"../{SQUAD_ID}", root=ROOT)


def test_non_markdown_memory_resource_prevents_catalog_loading(
    tmp_path: Path,
) -> None:
    """Reject participant memory that is not Markdown."""
    root = _copy_catalog_resources(tmp_path)
    memory = root / "config/memory/research.txt"
    memory.parent.mkdir(parents=True)
    memory.write_text("Memory content.", encoding="utf-8")
    path = root / "config/participants.json"
    data = _json(path)
    _participant(data, "problem_discovery")["memory"] = [
        {"id": "research-memory", "version": "1", "path": str(memory.relative_to(root))}
    ]
    _write(path, data)

    with pytest.raises(ValueError, match="Authored resource must be Markdown"):
        load_catalog(SQUAD_ID, root=root)


@pytest.mark.parametrize(
    ("path", "content", "error"),
    [
        ("missing/DOSSIER.md", None, FileNotFoundError),
        ("dossiers/EMPTY/DOSSIER.md", "", ValueError),
        ("dossiers/feasibility/brief.txt", "content", ValueError),
        ("../DOSSIER.md", "content", ValueError),
    ],
)
def test_invalid_dossiers_fail_fast(
    tmp_path: Path,
    path: str,
    content: str | None,
    error: type[Exception],
) -> None:
    """Reject missing, empty, non-Markdown, and escaping dossiers."""
    if content is not None and not path.startswith(".."):
        file_path = tmp_path / path
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_text(content, encoding="utf-8")
    with pytest.raises(error):
        load_dossier(tmp_path.resolve(), path)


def test_dossier_filename_is_not_a_domain_rule(tmp_path: Path) -> None:
    """Accept any confined, nonempty Markdown dossier filename."""
    path = "materials/problem-brief.md"
    dossier = tmp_path / path
    dossier.parent.mkdir(parents=True)
    dossier.write_text("Reusable dossier.", encoding="utf-8")
    assert load_dossier(tmp_path.resolve(), path) == "Reusable dossier."


def test_snapshots_preserve_participant_and_composition_ownership() -> None:
    """Snapshot participant resources separately from squad composition."""
    catalog = load_catalog(SQUAD_ID, root=ROOT)
    participants = {
        item["definition"]["id"]: item
        for item in snapshot_catalog(catalog)["participants"]
    }
    composition = snapshot_composition(catalog)
    assert participants["problem_discovery"]["definition"]["version"] == "1"
    assert participants["problem_discovery"]["skills"] == []
    assert participants["experiment_design"]["skills"][0]["id"] == (
        "innovation-experiment"
    )
    assert participants["problem_discovery"]["memory"] == []
    assert "dossier" not in participants["problem_discovery"]["definition"]
    assert composition["method"]["id"] == "minimax"
    assert composition["materials"]["problem_discovery"]["id"] == (
        "incident-problem-discovery"
    )


def test_method_reference_must_match_loaded_identity_and_version(
    tmp_path: Path,
) -> None:
    """Reject a method reference that disagrees with loaded content."""
    root = _copy_catalog_resources(tmp_path)
    path = root / f"config/squads/{SQUAD_ID}/squad.json"
    data = _json(path)
    data["method"]["version"] = "different"
    _write(path, data)
    with pytest.raises(ValueError, match="Method reference does not match"):
        load_catalog(SQUAD_ID, root=root)


def test_resolved_resources_remain_frozen_after_source_files_change(
    tmp_path: Path,
) -> None:
    """Use catalog-retained dossier, memory and skill bytes during execution."""
    root = _copy_catalog_resources(tmp_path)
    participants_path = root / "config/participants.json"
    participant_data = _json(participants_path)
    memory_path = root / "config/memory/experiment-design/MEMORY.md"
    memory_path.parent.mkdir(parents=True)
    memory_path.write_text("Frozen participant memory.", encoding="utf-8")
    _participant(participant_data, "experiment_design")["memory"] = [
        {
            "id": "experiment-memory",
            "version": "1",
            "path": "config/memory/experiment-design/MEMORY.md",
        }
    ]
    _write(participants_path, participant_data)
    catalog = load_catalog(SQUAD_ID, root=root)
    resources = catalog.resources["experiment_design"]
    original_dossier = resources.dossier.content
    original_memory = resources.memory[0].content

    (root / resources.dossier.reference.path).write_text(
        "Changed dossier.", encoding="utf-8"
    )
    (root / resources.memory[0].reference.path).write_text(
        "Changed memory.", encoding="utf-8"
    )
    (root / resources.skills[0].reference.path).write_text(
        "---\nname: changed\ndescription: Changed skill.\n---\nChanged.",
        encoding="utf-8",
    )
    skill_read = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "read_file",
                "args": {"file_path": "/skills/innovation-experiment/SKILL.md"},
                "id": "read-frozen-skill",
                "type": "tool_call",
            }
        ],
    )
    valid = _valid_response()

    def request_skill(request: ModelRequestDump) -> AIMessage:
        """Expose the initial request and request the retained skill file."""
        return with_request_dump(skill_read, request)

    def finish(request: ModelRequestDump) -> AIMessage:
        """Expose the correlated tool result before the final response."""
        return with_request_dump(valid, request)

    models = {
        participant_id: ScriptedChatModel(
            messages=iter(
                [request_skill, finish]
                if participant_id == "experiment_design"
                else [valid]
            ),
            disable_streaming=True,
        )
        for participant_id in catalog.participants
    }
    result = create_agents(catalog, models)["experiment_design"].invoke(
        {
            "messages": [{"role": "user", "content": "Use frozen resources."}],
            "files": create_invocation_files(catalog, "experiment_design"),
        }
    )
    dumps = [
        json.loads(str(message.content))
        for message in result["messages"]
        if isinstance(message, AIMessage) and str(message.content).startswith("{")
    ]
    serialized = json.dumps(dumps, ensure_ascii=False)
    tool_messages = [
        message for message in result["messages"] if isinstance(message, ToolMessage)
    ]
    assert "Design the smallest safe experiment" in serialized
    assert original_memory in serialized
    assert "Changed dossier." not in serialized
    assert "Changed memory." not in serialized
    assert "Changed skill." not in serialized
    assert "Separate observed facts, hypotheses, risks, and decisions." in str(
        tool_messages[0].content
    )
    assert snapshot_catalog(catalog)["participants"][1]["memory"][0]["content"] == (
        original_memory
    )
    assert snapshot_composition(catalog)["materials"]["experiment_design"][
        "content"
    ] == original_dossier


def test_catalog_rejects_revision_limit_beyond_workflow_capability(
    tmp_path: Path,
) -> None:
    """Reject authored revision limits the graph cannot execute."""
    root = _copy_catalog_resources(tmp_path)
    path = root / f"config/squads/{SQUAD_ID}/squad.json"
    data = _json(path)
    data["max_revision_rounds"] = 2
    _write(path, data)
    with pytest.raises(ValueError, match="revision limit exceeds"):
        load_catalog(SQUAD_ID, root=root)


def test_method_rejects_authored_artifact_capability_fields(tmp_path: Path) -> None:
    """Keep fixed stage capabilities out of authored method data."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/methods/minimax.json"
    data = _json(path)
    data["evaluation"]["allowed_artifact_types"] = ["assessment"]
    _write(path, data)
    with pytest.raises(ValueError, match="allowed_artifact_types"):
        load_catalog(SQUAD_ID, root=root)


def test_method_requires_complete_loss_rubric(tmp_path: Path) -> None:
    """Reject a method omitting a configured loss explanation."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/methods/minimax.json"
    data = _json(path)
    del data["loss_rubric"]["3"]
    _write(path, data)
    with pytest.raises(ValueError, match="rubric"):
        load_catalog(SQUAD_ID, root=root)


def test_invalid_structured_output_fails_real_deep_agent() -> None:
    """Propagate invalid structured output without retry or substitution."""
    catalog = load_catalog(SQUAD_ID, root=ROOT)
    invalid = AIMessage(
        content="",
        tool_calls=[
            {
                "name": "AgentResponse",
                "args": {
                    "type": "alternative",
                    "alternative": {
                        "title": "Alternative",
                        "content": "Missing rationale.",
                        "benefits": [],
                        "costs": [],
                        "requirements": [],
                    },
                },
                "id": "invalid",
                "type": "tool_call",
            }
        ],
    )
    models = _models(catalog, invalid)
    with pytest.raises(StructuredOutputValidationError, match="rationale"):
        create_agents(catalog, models)["problem_discovery"].invoke(
            {"messages": [{"role": "user", "content": "Contribute."}]}
        )


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        (
            "skills",
            [
                {
                    "id": "innovation-experiment",
                    "version": "1",
                    "path": "config/skills/innovation-experiment/SKILL.md",
                },
                {
                    "id": "innovation-experiment",
                    "version": "2",
                    "path": "config/skills/innovation-experiment/SKILL.md",
                },
            ],
            "Skill identities for problem_discovery must be unique",
        ),
        (
            "memory",
            [
                {"id": "example-memory", "version": "1", "path": "one.md"},
                {"id": "example-memory", "version": "2", "path": "two.md"},
            ],
            "Memory identities for problem_discovery must be unique",
        ),
        (
            "tools",
            ["unknown", "unknown"],
            "Tool references for problem_discovery must be unique",
        ),
    ],
)
def test_duplicate_catalog_references_fail(
    tmp_path: Path,
    field: str,
    value: list[object],
    message: str,
) -> None:
    """Reject duplicate participant resource references."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/participants.json"
    data = _json(path)
    _participant(data, "problem_discovery")[field] = value
    _write(path, data)
    with pytest.raises(ValueError, match=message):
        load_catalog(SQUAD_ID, root=root)


def test_empty_participant_skill_fails(tmp_path: Path) -> None:
    """Reject an empty authored participant skill."""
    root = _copy_catalog_resources(tmp_path)
    (root / "config/skills/innovation-experiment/SKILL.md").write_text(
        "", encoding="utf-8"
    )
    with pytest.raises(ValueError, match="Authored resource cannot be empty"):
        load_catalog(SQUAD_ID, root=root)


def test_squad_requires_exactly_one_dossier_per_selected_participant(
    tmp_path: Path,
) -> None:
    """Reject dossier maps that differ from the selected participants."""
    root = _copy_catalog_resources(tmp_path)
    path = root / f"config/squads/{SQUAD_ID}/squad.json"
    data = _json(path)
    del data["dossiers"]["problem_discovery"]
    _write(path, data)
    with pytest.raises(ValueError, match="dossiers must exactly match"):
        load_catalog(SQUAD_ID, root=root)


def test_squad_rejects_unknown_participant(tmp_path: Path) -> None:
    """Reject squads selecting an undefined global participant."""
    root = _copy_catalog_resources(tmp_path)
    path = root / f"config/squads/{SQUAD_ID}/squad.json"
    data = _json(path)
    data["participant_ids"].append("unknown")
    data["dossiers"]["unknown"] = data["dossiers"]["facilitator"]
    _write(path, data)
    with pytest.raises(ValueError, match="unknown participants"):
        load_catalog(SQUAD_ID, root=root)


@pytest.mark.parametrize(
    ("role_updates", "message"),
    [
        (
            {"problem_discovery": "facilitator", "experiment_design": "facilitator"},
            "at least one specialist",
        ),
        ({"facilitator": "specialist"}, "exactly one facilitator"),
        ({"problem_discovery": "facilitator"}, "exactly one facilitator"),
    ],
)
def test_squad_rejects_invalid_selected_roles(
    tmp_path: Path,
    role_updates: dict[str, str],
    message: str,
) -> None:
    """Require specialists and exactly one facilitator in every squad."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/participants.json"
    data = _json(path)
    for participant_id, role in role_updates.items():
        _participant(data, participant_id)["role"] = role
    _write(path, data)
    with pytest.raises(ValueError, match=message):
        load_catalog(SQUAD_ID, root=root)


@pytest.mark.parametrize("resource", ["memory", "skills", "dossier"])
def test_catalog_resources_cannot_escape_project_root(
    tmp_path: Path,
    resource: str,
) -> None:
    """Reject traversal from every authored-resource boundary."""
    root = _copy_catalog_resources(tmp_path)
    if resource == "dossier":
        path = root / f"config/squads/{SQUAD_ID}/squad.json"
        data = _json(path)
        data["dossiers"]["problem_discovery"]["path"] = "../DOSSIER.md"
    else:
        path = root / "config/participants.json"
        data = _json(path)
        _participant(data, "problem_discovery")[resource] = [
            {"id": "escaping", "version": "1", "path": "../RESOURCE.md"}
        ]
    _write(path, data)
    with pytest.raises(ValueError, match="outside project root"):
        load_catalog(SQUAD_ID, root=root)


def test_unknown_participant_tool_fails_catalog_loading(tmp_path: Path) -> None:
    """Reject a configured tool absent from the production registry."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/participants.json"
    data = _json(path)
    _participant(data, "problem_discovery")["tools"] = ["unknown"]
    _write(path, data)
    with pytest.raises(ValueError, match="Unknown tools for problem_discovery"):
        load_catalog(SQUAD_ID, root=root)


@pytest.mark.parametrize(
    "model_ids",
    [
        frozenset(),
        frozenset({"problem_discovery", "experiment_design"}),
        frozenset(
            {"problem_discovery", "experiment_design", "facilitator", "unexpected"}
        ),
    ],
)
def test_agent_models_must_exactly_match_selected_participants(
    model_ids: frozenset[str],
) -> None:
    """Reject missing and extraneous model dependencies."""
    catalog = load_catalog(SQUAD_ID, root=ROOT)
    models = {
        participant_id: ScriptedChatModel(messages=iter([]), disable_streaming=True)
        for participant_id in model_ids
    }
    with pytest.raises(ValueError, match="Models must exactly match participants"):
        create_agents(catalog, models)


def test_squad_resolves_reusable_participants_and_separate_method() -> None:
    """Resolve reusable participants and the referenced method."""
    catalog = load_catalog(SQUAD_ID, root=ROOT)
    assert set(catalog.participants) == {
        "problem_discovery",
        "experiment_design",
        "facilitator",
    }
    assert catalog.squad.id == SQUAD_ID
    assert catalog.method.id == "minimax"


def test_configured_memory_is_isolated_to_its_participant(tmp_path: Path) -> None:
    """Load authored memory only into the selected participant prompt."""
    root = _copy_catalog_resources(tmp_path)
    path = root / "config/participants.json"
    data = _json(path)
    memory_path = root / "config/memory/research/MEMORY.md"
    memory_path.parent.mkdir(parents=True)
    memory_path.write_text("Verified research memory.", encoding="utf-8")
    _participant(data, "problem_discovery")["memory"] = [
        {
            "id": "research-memory",
            "version": "1",
            "path": "config/memory/research/MEMORY.md",
        }
    ]
    _write(path, data)
    catalog = load_catalog(SQUAD_ID, root=root)
    response = _valid_response()
    models = {
        participant_id: ScriptedChatModel(
            messages=iter([response]),
            disable_streaming=True,
        )
        for participant_id in catalog.participants
    }
    agents = create_agents(catalog, models)
    agents["problem_discovery"].invoke(
        {"messages": [{"role": "user", "content": "Contribute."}]}
    )
    agents["experiment_design"].invoke(
        {"messages": [{"role": "user", "content": "Contribute."}]}
    )
    owner_prompt = "\n".join(
        str(message.content)
        for message in models["problem_discovery"].received_messages[0]
    )
    other_prompt = "\n".join(
        str(message.content)
        for message in models["experiment_design"].received_messages[0]
    )
    assert "# Memory" in owner_prompt
    assert "Verified research memory." in owner_prompt
    assert "Verified research memory." not in other_prompt


@pytest.mark.parametrize("tool_name", ["write_file", "execute", "task"])
def test_unauthorized_native_tool_is_rejected(tool_name: str) -> None:
    """Reject native Deep Agents tools outside the explicit boundary."""
    catalog = load_catalog(SQUAD_ID, root=ROOT)
    unauthorized = AIMessage(
        content="",
        tool_calls=[
            {
                "name": tool_name,
                "args": {},
                "id": "unauthorized",
                "type": "tool_call",
            }
        ],
    )
    models = _models(catalog, unauthorized, second=_valid_response())
    with pytest.raises(PermissionError, match="not authorized"):
        create_agents(catalog, models)["problem_discovery"].invoke(
            {"messages": [{"role": "user", "content": "Write."}]}
        )


def _valid_response() -> AIMessage:
    """Return one valid specialist contribution."""
    return structured_response(
        call_id="valid",
        type="alternative",
        rationale="Rationale.",
        alternative={
            "title": "Alternative",
            "content": "Content.",
            "benefits": [],
            "costs": [],
            "requirements": [],
        },
    )


def _models(
    catalog: Catalog,
    first: AIMessage,
    *,
    second: AIMessage | None = None,
) -> dict[str, ScriptedChatModel]:
    """Create exact participant models with one special script."""
    participants = catalog.participants
    return {
        participant_id: ScriptedChatModel(
            messages=iter(
                [first, second]
                if participant_id == "problem_discovery" and second is not None
                else [first]
            ),
            disable_streaming=True,
        )
        for participant_id in participants
    }


def _copy_catalog_resources(tmp_path: Path) -> Path:
    """Copy all authored config bytes into an isolated root."""
    for source in (ROOT / "config").rglob("*"):
        if source.is_file():
            destination = tmp_path / source.relative_to(ROOT)
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(source.read_bytes())
    return tmp_path


def _json(path: Path) -> dict[str, object]:
    """Read one mutable JSON object."""
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise TypeError(f"Expected JSON object: {path}")
    return value


def _write(path: Path, value: dict[str, object]) -> None:
    """Write one test-only JSON object."""
    path.write_text(json.dumps(value), encoding="utf-8")


def _participant(data: dict[str, object], participant_id: str) -> dict[str, object]:
    """Return one mutable participant definition."""
    participants = data["participants"]
    if not isinstance(participants, list):
        raise TypeError("Participant catalog must contain a list.")
    for participant in participants:
        if isinstance(participant, dict) and participant.get("id") == participant_id:
            return participant
    raise KeyError(participant_id)
