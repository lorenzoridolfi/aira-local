"""Session prompts are verbatim ports of the legacy v2 engine (LG-20, LG-21, T6).

The fixtures in ``prompts_golden/`` come from ``scripts/legacy_prompt_goldens.py``, which renders
the prompts with the REAL legacy code. Each ``<name>/input.json`` may carry:

- ``template``: the prompt maps 1:1 to one ``prompts/session/*.v1.txt``, and plain
  ``string.Template.substitute`` of its ``vars`` must give ``expected.txt`` byte for byte
  (checked here);
- ``builder`` + ``args``: the composite prompt that T7's ``SessionPromptBuilder`` renders from
  semantic inputs mapped to domain objects (checked byte for byte at the end of this file);
- ``data``: ``expected.txt`` is JSON derived from ``generic_tasks.v1.json`` or ``tools.v1.json``.
"""

import json
from pathlib import Path
from string import Template
from typing import Any

import pytest

from app.modules.orchestration.application.engine.phases.prompts import (
    DebateTurn,
    RenderedPrompt,
    SessionPromptBuilder,
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.toolbox import ContentLoader
from app.modules.orchestration.application.engine.prompt_files import (
    load_session_data,
    session_prompt_repository,
    session_prompts_root,
)
from app.modules.orchestration.domain.session_plan import (
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    parse_consolidate,
)
from app.modules.orchestration.domain.session_text import LensContribution
from app.shared.domain.errors import NotFoundError

GOLDEN_DIR = Path(__file__).parent / "prompts_golden"

# Builders T7 must provide, by fixture ``builder`` key.
BUILDERS = {
    "orchestrator_system",
    "lens_system",
    "strip_declarations",
    "lens_user",
    "frame_challenge",
    "synthesis",
    "phase_without_members",
    "consolidate",
    "join_contribs",
    "round_robin_turn",
    "round_robin_consolidate",
}


def _fixtures() -> dict[str, tuple[dict[str, Any], str]]:
    out: dict[str, tuple[dict[str, Any], str]] = {}
    for directory in sorted(GOLDEN_DIR.iterdir()):
        if not (directory / "input.json").is_file():
            continue
        spec = json.loads((directory / "input.json").read_text(encoding="utf-8"))
        expected = (directory / "expected.txt").read_text(encoding="utf-8")
        out[directory.name] = (spec, expected)
    return out


FIXTURES = _fixtures()
TEMPLATE_FIXTURES = sorted(name for name, (spec, _) in FIXTURES.items() if "template" in spec)


def _session_template_names() -> set[str]:
    return {
        entry.name.split(".v", 1)[0]
        for entry in session_prompts_root().iterdir()
        if entry.name.endswith(".txt")
    }


def test_goldens_exist() -> None:
    assert len(FIXTURES) >= 40
    assert TEMPLATE_FIXTURES


@pytest.mark.parametrize("name", TEMPLATE_FIXTURES)
def test_template_renders_legacy_prompt_byte_for_byte(name: str) -> None:
    spec, expected = FIXTURES[name]
    template = session_prompt_repository().get(spec["template"]["name"])

    rendered = Template(template.text).substitute(spec["template"]["vars"])

    assert rendered == expected


def test_every_session_template_has_a_one_to_one_golden() -> None:
    covered = {spec["template"]["name"] for spec, _ in FIXTURES.values() if "template" in spec}

    assert _session_template_names() == covered


def test_template_ids_are_versioned() -> None:
    repo = session_prompt_repository()

    for name in _session_template_names():
        assert repo.get(name).id == f"{name}@v1"


@pytest.mark.parametrize(
    "name", sorted(name for name, (spec, _) in FIXTURES.items() if "builder" in spec)
)
def test_builder_goldens_are_well_formed(name: str) -> None:
    spec, expected = FIXTURES[name]

    assert spec["builder"] in BUILDERS
    assert isinstance(spec["args"], dict)
    assert expected


def test_generic_tasks_match_legacy() -> None:
    _, expected = FIXTURES["generic_tasks"]

    version, data = load_session_data("generic_tasks")

    assert version == 1
    assert data == json.loads(expected)


def _tool(entry: dict[str, str], values: list[str]) -> dict[str, Any]:
    return {
        "type": "function",
        "function": {
            "name": entry["name"],
            "description": entry["description"],
            "parameters": {
                "type": "object",
                "properties": {
                    entry["param"]: {
                        "type": "string",
                        "enum": values,
                        "description": entry["param_description"],
                    },
                },
                "required": [entry["param"]],
                "additionalProperties": False,
            },
        },
    }


def test_tool_definitions_match_legacy() -> None:
    spec, expected = FIXTURES["tool_definitions"]
    _, tools = load_session_data("tools")

    built = [
        _tool(tools["dossier"], spec["data"]["dossier_enum"]),
        _tool(tools["method"], spec["data"]["method_enum"]),
    ]

    assert built == json.loads(expected)


def test_tool_dispatch_messages_match_legacy() -> None:
    spec, expected = FIXTURES["tool_messages"]
    _, tools = load_session_data("tools")
    answers = json.loads(expected)
    templated = {k: v for k, v in spec["data"]["cases"].items() if v["message"] is not None}

    for case, entry in templated.items():
        message = Template(tools["messages"][entry["message"]]).substitute(entry["vars"])
        assert message == answers[case], case
    # The ``knowledge_*`` answers are new in the v4 (client corpus, RAG-05): no legacy golden.
    legacy = {k for k in tools["messages"] if not k.startswith("knowledge_")}
    assert {entry["message"] for entry in templated.values()} == legacy


def test_session_repository_strips_only_the_file_terminator(tmp_path: Path) -> None:
    (tmp_path / "rule.v1.txt").write_text("linha \n\n", encoding="utf-8")
    (tmp_path / "plain.v1.txt").write_text("sem quebra", encoding="utf-8")

    repo = session_prompt_repository(tmp_path)

    assert repo.get("rule").text == "linha \n"
    assert repo.get("plain").text == "sem quebra"


def test_load_session_data_picks_highest_version(tmp_path: Path) -> None:
    (tmp_path / "tasks.v1.json").write_text('{"v": 1}', encoding="utf-8")
    (tmp_path / "tasks.v2.json").write_text('{"v": 2}', encoding="utf-8")
    (tmp_path / "other.v9.json").write_text('{"v": 9}', encoding="utf-8")

    assert load_session_data("tasks", tmp_path) == (2, {"v": 2})
    with pytest.raises(NotFoundError):
        load_session_data("missing", tmp_path)


# ── T7: every composite golden rendered by ``SessionPromptBuilder`` ─────────


def _builder(config: dict[str, Any]) -> SessionPromptBuilder:
    return build_session_prompt_builder(
        SessionPromptConfig(
            spawn_word_cap=config["SPAWN_WORD_CAP"],
            orch_section_max_chars=config["ORCH_SECTION_MAX_CHARS"],
            orch_context_max_chars=config["ORCH_CONTEXT_MAX_CHARS"],
            dossier_file_max_chars=config["DOSSIER_FILE_MAX_CHARS"],
            dossier_agent_max_chars=config["DOSSIER_AGENT_MAX_CHARS"],
            method_file_max_chars=config["METHOD_FILE_MAX_CHARS"],
            method_agent_max_chars=config["METHOD_AGENT_MAX_CHARS"],
        )
    )


def _phase(args: dict[str, Any], *, members: tuple[Seat, ...] = ()) -> PhaseSpec:
    return PhaseSpec(
        key="p1",
        name=args.get("phase_name", "Fase"),
        ordinal=0,
        primitive=args.get("primitive", ""),
        members=members,
        tasks=args.get("tasks", {}),
        variant=args.get("variant"),
        consolidate=parse_consolidate(args.get("consolidate")),
        gate=args.get("gate"),
    )


def _plan(args: dict[str, Any], *, title: str = "Orquestrador") -> SessionPlan:
    return SessionPlan(
        squad_name="golden",
        orchestrator_title=args.get("title", title),
        language=args.get("language", "pt-BR"),
        context=args.get("context", ""),
        posture=tuple(args.get("posture", ())),
        phases=(PhaseSpec(key="p1", name="Fase", ordinal=0, primitive=""),),
    )


def _seat(
    key: str,
    *,
    role: str | None = None,
    persona: str = "",
    material: dict[str, Any] | None = None,
) -> Seat:
    material = material or {}
    return Seat(
        expert_key=key,
        version=1,
        name=key,
        role_id=role or key,
        persona=persona,
        dossier_slices=tuple(SeatSlice(**s) for s in material.get("dossier_slices", ())),
        methods=tuple(
            SeatMethod(slug=m["slug"], purpose=m["purpose"], modes=tuple(m["modes"]))
            for m in material.get("methods", ())
        ),
    )


def _contribs(args: dict[str, Any]) -> list[LensContribution]:
    return [LensContribution(**c) for c in args["contributions"]]


def _turns(items: list[dict[str, str]]) -> list[DebateTurn]:
    return [
        DebateTurn(round=t["round"], agent_name=t["agent_name"], role=t["role"], text=t["text"])
        for t in items
    ]


def _loader(bodies: dict[str, str]) -> ContentLoader:
    async def load(ref: str) -> str | None:
        return bodies.get(ref)

    return load


async def _lens_user(builder: SessionPromptBuilder, args: dict[str, Any]) -> RenderedPrompt:
    material_args = args["material"]
    seat = _seat(args["agent_key"], role=args["role"], material=material_args)
    open_slice = _loader(material_args["slice_bodies"])
    open_method = _loader(material_args["method_bodies"])
    if material_args["path"] == "tools":
        material = builder.lens_tools(
            seat,
            open_slice=open_slice,
            open_method=open_method,
            mode=material_args["mode"],
            dossier_limit=material_args["dossier_limit"],
            methods_limit=material_args["methods_limit"],
        ).material
    else:
        material = (
            await builder.preinjected_material(
                seat, open_slice=open_slice, open_method=open_method, mode=material_args["mode"]
            )
        ).material
    return builder.lens_user(
        challenge=args["challenge"],
        phase=_phase(args),
        seat=seat,
        prior=args["prior"],
        material=material,
    )


async def _render_builder(  # noqa: PLR0911 (one case per golden builder)
    name: str, args: dict[str, Any], b: SessionPromptBuilder
) -> str:
    match name:
        case "orchestrator_system":
            return b.orchestrator_system(_plan(args)).text
        case "lens_system":
            seat = _seat("lente", persona=args["persona"])
            return b.lens_system(
                _plan(args), seat, word_cap=args["word_cap"], mode=args["mode"]
            ).text
        case "strip_declarations":
            return b.persona(_seat("lente", persona=args["persona"]))
        case "lens_user":
            return (await _lens_user(b, args)).text
        case "frame_challenge":
            return b.frame_challenge(phase=_phase(args), challenge=args["challenge"]).text
        case "synthesis":
            return b.synthesis(phase=_phase(args), prior=args["prior"]).text
        case "phase_without_members":
            return b.phase_without_members(phase=_phase(args), prior=args["prior"]).text
        case "consolidate":
            return b.consolidate(
                phase=_phase(args),
                contributions=_contribs(args),
                challenge=args["challenge"],
                briefing=args["briefing"],
                prior=args["prior"],
                mode=args["mode"],
                units=bool(args["inject_record"]),
            ).text
        case "join_contribs":
            return b.join_contribs(_contribs(args))
        case "round_robin_turn":
            seat = _seat(args["role"])
            return b.round_robin_turn(
                challenge=args["challenge"],
                phase=_phase(args),
                seat=seat,
                round_name=args["round"],
                prior=args["prior"],
                previous_turns=_turns(args["previous_turns"]),
            ).text
        case "round_robin_consolidate":
            return b.round_robin_consolidate(phase=_phase(args), turns=_turns(args["turns"])).text
    raise AssertionError(f"builder {name} not mapped")


BUILDER_FIXTURES = sorted(name for name, (spec, _) in FIXTURES.items() if "builder" in spec)


def test_every_builder_has_a_golden() -> None:
    assert {FIXTURES[name][0]["builder"] for name in BUILDER_FIXTURES} == BUILDERS


@pytest.mark.parametrize("name", BUILDER_FIXTURES)
async def test_builder_renders_legacy_prompt_byte_for_byte(name: str) -> None:
    spec, expected = FIXTURES[name]

    rendered = await _render_builder(spec["builder"], spec["args"], _builder(spec["config"]))

    assert rendered == expected


def test_builder_tool_definitions_match_legacy() -> None:
    spec, _ = FIXTURES["lens_user_tools"]
    material = spec["args"]["material"]
    seat = _seat("especialista-setorial", material=material)
    tools = _builder(spec["config"]).lens_tools(
        seat, open_slice=_loader({}), open_method=_loader({})
    )

    assert tools.toolbox is not None
    as_openai = [
        {
            "type": "function",
            "function": {"name": t.name, "description": t.description, "parameters": t.parameters},
        }
        for t in tools.toolbox.tools
    ]
    assert as_openai == json.loads(FIXTURES["tool_definitions"][1])
