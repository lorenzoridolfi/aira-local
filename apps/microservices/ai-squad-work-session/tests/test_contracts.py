"""Behavioral tests for domain contracts and configured workflow methods."""

import pytest
from langchain_core.utils.function_calling import convert_to_openai_tool
from pydantic import ValidationError

from domain.models import (
    AgentResponse,
    AssessmentDraft,
    MethodDefinition,
    PhaseDefinition,
    SquadDefinition,
)


def _alternative() -> dict[str, object]:
    """Return one valid alternative payload."""
    return {
        "title": "Alternative",
        "content": "Content",
        "benefits": [],
        "costs": [],
        "requirements": [],
    }


def _assessment() -> dict[str, object]:
    """Return one valid explained assessment payload."""
    return {
        "alternative_author_id": "specialist",
        "position": "agreement",
        "loss_score": 0,
        "rationale": "No relevant domain loss.",
        "conditions": [],
        "evidence": ["Configured evidence."],
        "mandatory_violations": [],
    }


def _question() -> dict[str, object]:
    """Return one valid facilitator question payload."""
    return {
        "issue": "Clarify the evidence.",
        "source_participant_id": "specialist",
        "target_participant_ids": ["specialist"],
        "alternative_ids": ["alternative"],
    }


def test_model_visible_contract_explains_facilitator_only_action() -> None:
    """Expose the payload rule to Azure without weakening runtime validation."""
    tool = convert_to_openai_tool(AgentResponse)
    description = tool["function"]["parameters"]["properties"]["action"][
        "description"
    ]
    assert "Must be null for alternative, revision and evaluation" in description
    for action in ("advance", "end"):
        with pytest.raises(ValidationError, match="Invalid payload"):
            AgentResponse.model_validate(
                {
                    "type": "alternative",
                    "rationale": "Completed my proposal.",
                    "alternative": _alternative(),
                    "action": action,
                }
            )


@pytest.mark.parametrize(
    ("position", "loss_score", "valid"),
    [
        ("agreement", 0, True),
        ("conditional_agreement", 2, True),
        ("objection", 3, True),
        ("insufficient_information", None, True),
        ("insufficient_information", 1, False),
        ("agreement", None, False),
        ("objection", None, False),
    ],
)
def test_assessment_requires_score_consistent_with_position(
    position: str,
    loss_score: int | None,
    valid: bool,
) -> None:
    """Accept only explained score presence consistent with the position."""
    payload = {
        **_assessment(),
        "position": position,
        "loss_score": loss_score,
    }
    if valid:
        assessment = AssessmentDraft.model_validate(payload)
        assert assessment.loss_score == loss_score
        return

    with pytest.raises(ValidationError):
        AssessmentDraft.model_validate(payload)


@pytest.mark.parametrize(
    ("response_type", "alternative", "assessments", "action", "questions"),
    [
        ("alternative", _alternative(), [], None, []),
        ("evaluation", None, [_assessment()], None, []),
        ("facilitation", None, [], "review", [_question()]),
        ("revision", _alternative(), [], None, []),
    ],
)
def test_agent_response_accepts_exact_stage_payload(
    response_type: str,
    alternative: dict[str, object] | None,
    assessments: list[dict[str, object]],
    action: str | None,
    questions: list[dict[str, object]],
) -> None:
    """Accept each declared response type only with its required payload."""
    response = AgentResponse.model_validate(
        {
            "type": response_type,
            "rationale": "Explicit rationale.",
            "alternative": alternative,
            "assessments": assessments,
            "action": action,
            "questions": questions,
        }
    )
    assert response.type == response_type


@pytest.mark.parametrize(
    ("response_type", "alternative", "assessments", "action", "questions"),
    [
        ("alternative", None, [], None, []),
        ("alternative", _alternative(), [_assessment()], None, []),
        ("evaluation", None, [], None, []),
        ("facilitation", _alternative(), [], "review", [_question()]),
        ("revision", _alternative(), [_assessment()], None, []),
    ],
)
def test_agent_response_rejects_mismatched_stage_payload(
    response_type: str,
    alternative: dict[str, object] | None,
    assessments: list[dict[str, object]],
    action: str | None,
    questions: list[dict[str, object]],
) -> None:
    """Reject missing or extraneous payload fields for a response type."""
    with pytest.raises(ValidationError, match="Invalid payload"):
        AgentResponse.model_validate(
            {
                "type": response_type,
                "rationale": "Explicit rationale.",
                "alternative": alternative,
                "assessments": assessments,
                "action": action,
                "questions": questions,
            }
        )


@pytest.mark.parametrize("missing_phase", ["evaluation", "facilitation", "revision"])
def test_minimax_method_requires_every_phase(missing_phase: str) -> None:
    """Reject a minimax method missing any mandatory phase."""
    phases: dict[str, object] = {
        "id": "minimax",
        "version": "1",
        "loss_scale": [0, 1, 2, 3],
        "loss_rubric": {"0": "none", "1": "low", "2": "high", "3": "critical"},
        "alternatives": {"instruction": "Alternatives"},
        "evaluation": {"instruction": "Evaluation"},
        "facilitation": {"instruction": "Facilitate"},
        "revision": {"instruction": "Revision"},
    }
    phases.pop(missing_phase)

    with pytest.raises(ValidationError):
        MethodDefinition.model_validate(phases)


def test_minimax_method_requires_complete_rubric() -> None:
    """Reject a loss scale without a rubric for every value."""
    with pytest.raises(ValidationError, match="rubric"):
        MethodDefinition(
            id="minimax",
            version="1",
            loss_scale=(0, 1),
            loss_rubric={"0": "none"},
            alternatives=PhaseDefinition(
                instruction="Create one independent analysis."
            ),
            evaluation=PhaseDefinition(instruction="Evaluate."),
            facilitation=PhaseDefinition(instruction="Facilitate."),
            revision=PhaseDefinition(instruction="Revise."),
        )


@pytest.mark.parametrize(
    "loss_scale",
    [(), (0, 0), (False, 1), ("0", 1)],
)
def test_minimax_method_requires_unique_integer_scale(
    loss_scale: tuple[object, ...],
) -> None:
    """Reject empty, duplicate, boolean, and string loss scales."""
    rubric = {str(value): f"Loss {value}" for value in loss_scale}
    with pytest.raises(ValidationError):
        MethodDefinition.model_validate(
            {
                "id": "minimax",
                "version": "1",
                "loss_scale": loss_scale,
                "loss_rubric": rubric,
                "alternatives": {"instruction": "Alternatives"},
                "evaluation": {"instruction": "Evaluation"},
                "facilitation": {"instruction": "Facilitation"},
                "revision": {"instruction": "Revision"},
            }
        )


def test_minimax_method_accepts_authored_non_contiguous_scale() -> None:
    """Accept an authored scale without assuming zero through three."""
    method = MethodDefinition.model_validate(
        {
            "id": "minimax",
            "version": "1",
            "loss_scale": [0, 10, 20],
            "loss_rubric": {"0": "none", "10": "material", "20": "critical"},
            "alternatives": {"instruction": "Alternatives"},
            "evaluation": {"instruction": "Evaluation"},
            "facilitation": {"instruction": "Facilitation"},
            "revision": {"instruction": "Revision"},
        }
    )

    assert method.loss_scale == (0, 10, 20)


def test_minimax_method_accepts_authored_unsorted_scale() -> None:
    """Use numeric magnitude without imposing declaration order."""
    method = MethodDefinition.model_validate(
        {
            "id": "minimax",
            "version": "1",
            "loss_scale": [20, 0, 10],
            "loss_rubric": {"0": "none", "10": "material", "20": "critical"},
            "alternatives": {"instruction": "Alternatives"},
            "evaluation": {"instruction": "Evaluation"},
            "facilitation": {"instruction": "Facilitation"},
            "revision": {"instruction": "Revision"},
        }
    )

    assert method.loss_scale == (20, 0, 10)


@pytest.mark.parametrize(
    "update",
    [
        {"participant_ids": ()},
        {
            "participant_ids": ("a", "a"),
            "dossiers": {"a": {"id": "dossier", "version": "1", "path": "a.md"}},
        },
        {
            "participant_ids": ("a", "b"),
            "dossiers": {"a": {"id": "dossier", "version": "1", "path": "a.md"}},
        },
    ],
)
def test_squad_rejects_inconsistent_participants_and_dossiers(
    update: dict[str, object],
) -> None:
    """Reject empty, duplicate, missing, and blank squad references."""
    payload: dict[str, object] = {
        "id": "squad",
        "version": "1",
        "name": "Squad",
        "participant_ids": ("a",),
        "dossiers": {
            "a": {"id": "dossier", "version": "1", "path": "a.md"}
        },
        "method": {
            "id": "minimax",
            "version": "1",
            "path": "config/methods/minimax.json",
        },
        "max_revision_rounds": 1,
    }
    payload.update(update)

    with pytest.raises(ValidationError):
        SquadDefinition.model_validate(payload)
