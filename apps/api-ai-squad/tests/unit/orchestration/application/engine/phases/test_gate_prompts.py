"""The gate question prompt: a verbatim port of the legacy fork's prompt.

The fixtures in ``gate_prompt_golden/`` hold ``_GATE_QUESTION_USER.format(...)`` rendered from the
legacy constant itself (read with ``ast``, never re-typed). They live out of ``prompts_golden/``
because ``scripts/legacy_prompt_goldens.py`` rewrites that directory from the develop's legacy
engine, which has no gate question.
"""

import json
from pathlib import Path
from string import Template
from typing import Any

import pytest

from app.modules.orchestration.application.engine.phases.gate_prompts import (
    GatePromptBuilder,
    build_gate_prompt_builder,
)
from app.modules.orchestration.application.engine.phases.prompts import (
    SessionPromptConfig,
    build_session_prompt_builder,
)
from app.modules.orchestration.application.engine.prompt_files import gate_prompt_repository
from app.modules.orchestration.domain.session_plan import PhaseSpec, SessionPlan

GOLDEN_DIR = Path(__file__).parent / "gate_prompt_golden"


def _fixtures() -> dict[str, tuple[dict[str, Any], str]]:
    out: dict[str, tuple[dict[str, Any], str]] = {}
    for directory in sorted(GOLDEN_DIR.iterdir()):
        if (directory / "input.json").is_file():
            spec = json.loads((directory / "input.json").read_text(encoding="utf-8"))
            out[directory.name] = (spec, (directory / "expected.txt").read_text(encoding="utf-8"))
    return out


FIXTURES = _fixtures()
PLAN = SessionPlan(
    squad_name="Comitê",
    orchestrator_title="Facilitadora",
    language="pt-BR",
    phases=(PhaseSpec(key="p", name="Fase", ordinal=0, primitive="synthesis"),),
)


def _builder(section_cap: int = 2800) -> GatePromptBuilder:
    session = build_session_prompt_builder(SessionPromptConfig(orch_section_max_chars=section_cap))
    return build_gate_prompt_builder(session)


def test_both_goldens_exist() -> None:
    assert set(FIXTURES) == {"gate_question_guided", "gate_question_plain"}


@pytest.mark.parametrize("name", sorted(FIXTURES))
def test_template_renders_the_legacy_prompt_byte_for_byte(name: str) -> None:
    spec, expected = FIXTURES[name]
    template = gate_prompt_repository().get(spec["template"]["name"])

    assert template.id == "gate_question@v1"
    assert Template(template.text).substitute(spec["template"]["vars"]) == expected


def test_the_builder_renders_the_guided_golden_from_the_phase() -> None:
    spec, expected = FIXTURES["gate_question_guided"]
    values = spec["template"]["vars"]
    phase = PhaseSpec(
        key="enquadramento",
        name="Enquadramento",
        ordinal=0,
        primitive="frame-challenge",
        tasks={"orchestrator": "Proponha o enquadramento e pergunte ao usuário."},
        gate="framing",
    )

    user = _builder().user(
        challenge=values["challenge"], phase=phase, kind="framing", artifact=values["artefato"]
    )

    assert user.text == expected
    assert user.versions == ("gate_question@v1",)


def test_the_builder_without_guidance_renders_the_plain_golden() -> None:
    spec, expected = FIXTURES["gate_question_plain"]
    values = spec["template"]["vars"]
    phase = PhaseSpec(key="p", name="Priorização", ordinal=0, primitive="converge-cluster")

    user = _builder().user(
        challenge=values["challenge"], phase=phase, kind="validacao", artifact=values["artefato"]
    )

    assert user.text == expected


def test_the_artifact_is_capped_like_a_consolidation_section() -> None:
    phase = PhaseSpec(key="p", name="Fase", ordinal=0, primitive="synthesis")

    user = _builder(section_cap=10).user(
        challenge="x", phase=phase, kind="validacao", artifact="a" * 50
    )

    assert user.text.endswith("a" * 10 + "\n\n[…]")


def test_the_system_is_the_session_orchestrators() -> None:
    session = build_session_prompt_builder(SessionPromptConfig())

    assert build_gate_prompt_builder(session).system(PLAN) == session.orchestrator_system(PLAN)
