"""Deterministic model scripts covering every supported workflow route."""

import json
from collections.abc import Mapping
from uuid import NAMESPACE_URL, uuid5

from fakes import structured_response
from langchain_core.messages import AIMessage

SPECIALIST_IDS = ("problem_discovery", "experiment_design")


def stable_id(*parts: str) -> str:
    """Return the deterministic identifier used by workflow records.

    Args:
        *parts: Ordered identity components.

    Returns:
        Stable UUID string.
    """
    return str(uuid5(NAMESPACE_URL, json.dumps(parts, ensure_ascii=True)))


def alternative_response(participant_id: str, version: int = 1) -> AIMessage:
    """Create one specialist alternative or revision response.

    Args:
        participant_id: Specialist author identifier.
        version: Alternative version number.

    Returns:
        Structured fake model response.
    """
    return structured_response(
        call_id=f"alternative-{participant_id}-{version}",
        type="alternative" if version == 1 else "revision",
        rationale=f"{participant_id} domain rationale.",
        alternative={
            "title": f"Alternative from {participant_id}",
            "content": f"Technical content from {participant_id}, version {version}.",
            "benefits": ["Explicit benefit."],
            "costs": ["Explicit cost."],
            "requirements": ["Configured evidence only."],
        },
    )


def evaluation_response(
    participant_id: str,
    *,
    specialist_ids: tuple[str, ...] = SPECIALIST_IDS,
    scores: Mapping[str, int] | None = None,
    pending_author: str | None = None,
    suffix: str = "initial",
) -> AIMessage:
    """Create one complete independent evaluation response.

    Args:
        participant_id: Evaluating specialist identifier.
        specialist_ids: Complete specialist roster for the matrix row.
        scores: Optional losses indexed by alternative author.
        pending_author: Author whose assessment lacks sufficient information.
        suffix: Tool-call identity suffix.

    Returns:
        Structured fake model response containing the complete matrix row.
    """
    values = scores or {
        author_id: 0 if author_id == "problem_discovery" else 1
        for author_id in specialist_ids
    }
    assessments = [
        {
            "alternative_author_id": author_id,
            "position": (
                "insufficient_information"
                if author_id == pending_author
                else "agreement"
                if values[author_id] == 0
                else "conditional_agreement"
            ),
            "loss_score": None if author_id == pending_author else values[author_id],
            "rationale": f"{participant_id} assessed {author_id}.",
            "conditions": [] if values[author_id] == 0 else ["Monitor cost."],
            "evidence": ["Configured incident fact."],
            "mandatory_violations": [],
        }
        for author_id in specialist_ids
    ]
    return structured_response(
        call_id=f"evaluation-{participant_id}-{suffix}",
        type="evaluation",
        rationale="Independent evaluation.",
        assessments=assessments,
    )


def facilitation_response(
    session_id: str,
    action: str,
    *,
    source_participant_id: str = "problem_discovery",
    target_participant_ids: list[str] | None = None,
    alternative_ids: list[str] | None = None,
) -> AIMessage:
    """Create one facilitator route decision with valid review questions.

    Args:
        session_id: Session used to derive referenced alternative IDs.
        action: Configured facilitator route action.
        source_participant_id: Participant raising a review issue.
        target_participant_ids: Participants directed to answer the issue.
        alternative_ids: Alternatives referenced by the issue.

    Returns:
        Structured fake facilitator response.
    """
    questions: list[dict[str, object]] = []
    if action == "review":
        targets = (
            ["experiment_design"]
            if target_participant_ids is None
            else target_participant_ids
        )
        references = (
            [stable_id(session_id, "alternative", "problem_discovery", "1")]
            if alternative_ids is None
            else alternative_ids
        )
        questions = [
            {
                "issue": "Clarify evidence before production action.",
                "source_participant_id": source_participant_id,
                "target_participant_ids": targets,
                "alternative_ids": references,
            }
        ]
    return structured_response(
        call_id=f"facilitation-{action}",
        type="facilitation",
        rationale=f"Facilitator chose {action} within the configured process.",
        action=action,
        questions=questions,
    )


def workflow_scripts(
    session_id: str = "default",
    *,
    action: str = "advance",
    initial_scores: Mapping[str, Mapping[str, int]] | None = None,
    final_scores: Mapping[str, Mapping[str, int]] | None = None,
    initial_pending_author: str | None = None,
    final_pending_author: str | None = None,
    specialist_ids: tuple[str, ...] = SPECIALIST_IDS,
    revision_targets: tuple[str, ...] = ("experiment_design",),
) -> dict[str, list[AIMessage]]:
    """Return participant-local responses for one complete workflow route.

    Args:
        session_id: Session used by deterministic artifact references.
        action: Facilitator route action.
        initial_scores: Optional initial matrix rows by evaluator and author.
        final_scores: Optional final matrix rows by evaluator and author.
        initial_pending_author: Initially unscored alternative author.
        final_pending_author: Finally unscored alternative author.
        specialist_ids: Complete specialist roster for this execution.
        revision_targets: Specialists authorized to revise during review.

    Returns:
        Ordered model responses indexed by participant identifier.
    """
    scripts: dict[str, list[AIMessage]] = {}
    for participant_id in specialist_ids:
        responses = [
            alternative_response(participant_id),
            evaluation_response(
                participant_id,
                specialist_ids=specialist_ids,
                scores=(initial_scores or {}).get(participant_id),
                pending_author=initial_pending_author,
            ),
        ]
        if action == "review":
            if participant_id in revision_targets:
                responses.append(alternative_response(participant_id, version=2))
            responses.append(
                evaluation_response(
                    participant_id,
                    specialist_ids=specialist_ids,
                    scores=(final_scores or {}).get(participant_id),
                    pending_author=final_pending_author,
                    suffix="final",
                )
            )
        scripts[participant_id] = responses
    facilitation = facilitation_response(session_id, action)
    if action == "review" and revision_targets != ("experiment_design",):
        facilitation.tool_calls[0]["args"]["questions"] = [
            {
                "issue": f"Question for {target}",
                "source_participant_id": specialist_ids[0],
                "target_participant_ids": [target],
                "alternative_ids": [
                    stable_id(session_id, "alternative", target, "1")
                ],
            }
            for target in revision_targets
        ]
    scripts["facilitator"] = [facilitation]
    return scripts
