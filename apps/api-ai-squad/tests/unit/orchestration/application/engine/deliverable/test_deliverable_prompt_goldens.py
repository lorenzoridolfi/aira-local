"""Deliverable prompts are verbatim ports of the legacy v2 texts (wave 2, W3: DLV-03, QG-04, RT-01).

The fixtures in ``prompts_golden/`` come from ``scripts/legacy_deliverable_goldens.py``, which
renders the prompts with the REAL legacy code. Each ``<name>/input.json`` may carry:

- ``template``: the prompt maps 1:1 to one ``deliverable/prompts/*.v1.txt``, and plain
  ``string.Template.substitute`` of its ``vars`` must give ``expected.txt`` byte for byte;
- ``builder`` + ``args``: the composite prompt that W5's builders render from semantic inputs
  (only checked for shape here; W5 checks them byte for byte);
- ``data``: ``expected.txt`` is JSON derived from one ``deliverable/prompts/*.v1.json``.
"""

import copy
import json
from pathlib import Path
from string import Template
from typing import Any

import pytest

from app.modules.orchestration.application.engine.prompt_files import (
    deliverable_prompt_repository,
    deliverable_prompts_root,
    load_deliverable_data,
)
from app.shared.domain.errors import NotFoundError

GOLDEN_DIR = Path(__file__).parent / "prompts_golden"

# Builders W5 must provide, by fixture ``builder`` key.
BUILDERS = {
    "hint",
    "section_prompt",
    "extra_matrix_line",
    "repair_instructions",
    "dimension_motives",
    "judge_response_format",
    "judge_user",
    "grounding_user",
    "chat_user",
    "chat_user_rag",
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
BUILDER_FIXTURES = sorted(name for name, (spec, _) in FIXTURES.items() if "builder" in spec)


def _template_names() -> set[str]:
    return {
        entry.name.split(".v", 1)[0]
        for entry in deliverable_prompts_root().iterdir()
        if entry.name.endswith(".txt")
    }


def test_goldens_exist() -> None:
    assert len(FIXTURES) >= 45
    assert TEMPLATE_FIXTURES


@pytest.mark.parametrize("name", TEMPLATE_FIXTURES)
def test_template_renders_legacy_prompt_byte_for_byte(name: str) -> None:
    spec, expected = FIXTURES[name]
    template = deliverable_prompt_repository().get(spec["template"]["name"])

    rendered = Template(template.text).substitute(spec["template"]["vars"])

    assert rendered == expected


def test_every_deliverable_template_has_a_one_to_one_golden() -> None:
    covered = {spec["template"]["name"] for spec, _ in FIXTURES.values() if "template" in spec}

    assert _template_names() == covered


def test_template_ids_are_versioned() -> None:
    repo = deliverable_prompt_repository()

    for name in _template_names():
        assert repo.get(name).id == f"{name}@v1"


def test_loader_strips_only_the_file_terminator() -> None:
    repo = deliverable_prompt_repository()

    assert repo.get("section_members").text.startswith(" Participantes")
    assert repo.get("judge_rubric").text.startswith("\n\nRubrica")
    assert repo.get("judge_rubric").text.endswith("${rubric}\n")
    assert repo.get("chat_history").text.endswith("${history}\n\n")


def test_unknown_data_file_is_not_found() -> None:
    with pytest.raises(NotFoundError, match="deliverable data nope not found"):
        load_deliverable_data("nope")


@pytest.mark.parametrize("name", BUILDER_FIXTURES)
def test_builder_goldens_are_well_formed(name: str) -> None:
    spec, expected = FIXTURES[name]

    assert spec["builder"] in BUILDERS
    assert isinstance(spec["args"], dict)
    assert expected or spec["builder"] == "hint"


def test_every_builder_has_a_golden() -> None:
    assert {FIXTURES[name][0]["builder"] for name in BUILDER_FIXTURES} == BUILDERS


def test_section_hints_match_legacy() -> None:
    _, expected = FIXTURES["section_hints"]

    version, data = load_deliverable_data("section_hints")

    assert version == 1
    assert data == json.loads(expected)


def test_hint_goldens_follow_the_data_file() -> None:
    _, data = load_deliverable_data("section_hints")
    for name in ("hint_decisao", "hint_bastidores_committee", "hint_bastidores_generic"):
        spec, expected = FIXTURES[name]
        key, schema = spec["args"]["key"], spec["args"]["schema"]
        committee = (
            key == "bastidores"
            and isinstance(schema, dict)
            and data["bastidores_committee_marker"] in schema
        )

        assert expected == (data["bastidores_committee"] if committee else data["hints"][key])
    assert FIXTURES["hint_without_entry"][1] == ""


def test_judge_data_matches_legacy() -> None:
    _, expected = FIXTURES["judge_data"]

    version, data = load_deliverable_data("judge")

    assert version == 1
    assert {k: v for k, v in data.items() if k != "response_format"} == json.loads(expected)


def test_judge_response_format_is_the_legacy_schema_with_the_dimension_enum() -> None:
    spec, expected = FIXTURES["judge_response_format"]
    _, data = load_deliverable_data("judge")

    built = copy.deepcopy(data["response_format"])
    dimension = built["json_schema"]["schema"]["properties"]["dimensoes"]["items"]["properties"]
    dimension["dimensao"]["enum"] = spec["data"]["dimensions"]

    assert built == json.loads(expected)


def test_defect_texts_match_legacy() -> None:
    spec, expected = FIXTURES["defect_texts"]
    _, texts = load_deliverable_data("defect_texts")
    cases = spec["data"]["cases"]
    legacy = json.loads(expected)

    rendered = {
        name: Template(texts[case["entry"]]).substitute(case["vars"])
        for name, case in cases.items()
    }

    assert rendered == legacy
    assert {case["entry"] for case in cases.values()} == set(texts)
