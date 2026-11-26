"""W5 builders render the legacy deliverable prompts byte for byte (DLV-03, QG-01..03).

The ``builder`` goldens of ``prompts_golden/`` were rendered by the REAL legacy code
(``scripts/legacy_deliverable_goldens.py``); their ``args`` are the semantic inputs of the
builder. ``chat_user`` and ``chat_user_rag`` are covered by ``test_chat_prompts.py`` (W7).
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.orchestration.application.engine.deliverable.prompt_builder import (
    DeliverablePrompts,
    build_deliverable_prompts,
)

GOLDEN_DIR = Path(__file__).parent / "prompts_golden"


def _builder_goldens() -> list[tuple[str, str, dict[str, Any], str]]:
    found = []
    for directory in sorted(GOLDEN_DIR.iterdir()):
        spec_file = directory / "input.json"
        if not spec_file.is_file():
            continue
        spec = json.loads(spec_file.read_text(encoding="utf-8"))
        builder = spec.get("builder")
        if builder is None or builder in {"chat_user", "chat_user_rag"}:
            continue
        expected = (directory / "expected.txt").read_text(encoding="utf-8")
        found.append((directory.name, builder, spec["args"], expected))
    return found


GOLDENS = _builder_goldens()


@pytest.fixture(scope="module")
def prompts() -> DeliverablePrompts:
    return build_deliverable_prompts()


def _render(prompts: DeliverablePrompts, builder: str, args: dict[str, Any]) -> str:  # noqa: PLR0911
    match builder:
        case "hint":
            return prompts.hint(args["key"], args["schema"])
        case "section_prompt":
            return prompts.section_prompt(
                args["challenge"], args["fragment"], args["prior"], args["members"], args["extra"]
            )
        case "extra_matrix_line":
            return prompts.extra_matrix_line(args["name"], args["n_cols"], args["lenses"])
        case "repair_instructions":
            return prompts.repair_instructions(
                args["items"],
                args["dimension_motives"],
                matrix_defect=args["matrix_defect"],
                parity_defect=args["parity_defect"],
                mapa_defect=args["mapa_defect"],
                fonte_defect=args["fonte_defect"],
            )
        case "dimension_motives":
            return json.dumps(
                prompts.dimension_motives(args["verification"]), ensure_ascii=False, indent=2
            )
        case "judge_response_format":
            return json.dumps(
                prompts.judge_response_format(args["dimensions"]), ensure_ascii=False, indent=2
            )
        case "judge_user":
            return prompts.judge_user(
                args["challenge"],
                args["deliverable_text"],
                args["dimensions"],
                args["rubric_text"],
                structured=args["structured"],
            )
        case "grounding_user":
            return prompts.grounding_user(args["claims"], args["artifacts_text"], args["sections"])
    raise AssertionError(f"unknown builder {builder}")


def test_every_w5_builder_has_goldens() -> None:
    assert {builder for _, builder, _, _ in GOLDENS} == {
        "hint",
        "section_prompt",
        "extra_matrix_line",
        "repair_instructions",
        "dimension_motives",
        "judge_response_format",
        "judge_user",
        "grounding_user",
    }


@pytest.mark.parametrize(
    ("builder", "args", "expected"),
    [pytest.param(b, a, e, id=name) for name, b, a, e in GOLDENS],
)
def test_builder_renders_legacy_prompt_byte_for_byte(
    prompts: DeliverablePrompts, builder: str, args: dict[str, Any], expected: str
) -> None:
    rendered = _render(prompts, builder, args)

    if builder in ("dimension_motives", "judge_response_format"):
        assert json.loads(rendered) == json.loads(expected)
    else:
        assert rendered == expected


def test_single_template_extras_match_their_goldens(prompts: DeliverablePrompts) -> None:
    def golden(name: str) -> str:
        return (GOLDEN_DIR / name / "expected.txt").read_text(encoding="utf-8")

    def var(name: str, key: str) -> str:
        spec = json.loads((GOLDEN_DIR / name / "input.json").read_text(encoding="utf-8"))
        return str(spec["template"]["vars"][key])

    assert prompts.synth_system() == golden("synth_system")
    assert prompts.extra_winner(var("extra_winner", "winner")) == golden("extra_winner")
    assert prompts.extra_concept_card(var("extra_concept_card", "name")) == golden(
        "extra_concept_card"
    )
    assert prompts.extra_lens_line(var("extra_lens_line", "name")) == golden("extra_lens_line")
    assert prompts.extra_headline_repair(var("extra_headline_repair", "winner")) == golden(
        "extra_headline_repair"
    )
    assert prompts.extra_gate_repair(var("extra_gate_repair", "fixes")) == golden(
        "extra_gate_repair"
    )
    assert prompts.judge_system(var("judge_system", "language")) == golden("judge_system")
    assert prompts.grounding_system(var("grounding_system", "language")) == golden(
        "grounding_system"
    )
