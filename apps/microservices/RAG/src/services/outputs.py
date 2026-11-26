"""Materialize business outputs from persisted squad-session records."""

import json
from pathlib import Path

from domain.models import (
    Alternative,
    AlternativeAssessment,
    Artifact,
    SelectionResult,
    Session,
    SessionStatus,
)
from infrastructure.repository import BusinessRepository


def write_execution_output(
    *,
    repository: BusinessRepository,
    session_id: str,
    output_directory: Path,
) -> Path:
    """Write JSON and Markdown projections for one persisted execution.

    Args:
        repository: Business-record repository used as the source of truth.
        session_id: Persisted execution identifier.
        output_directory: Conventional squad output directory.

    Returns:
        Newly created execution output directory.

    Raises:
        FileExistsError: If an output directory already exists for the execution.
        KeyError: If the session does not exist.
    """
    session = repository.get_session(session_id)
    artifacts = repository.list_artifacts(session_id)
    execution_directory = output_directory / session_id
    execution_directory.mkdir(parents=True, exist_ok=False)
    payload = {
        "session": session.model_dump(mode="json"),
        "current_stage": current_stage(session.status, artifacts),
        "selection_status": selection_status(session.status, artifacts),
        "artifacts": [artifact.model_dump(mode="json") for artifact in artifacts],
    }
    (execution_directory / "execution.json").write_text(
        json.dumps(payload, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (execution_directory / "result.md").write_text(
        render_session_markdown(session, artifacts),
        encoding="utf-8",
    )
    return execution_directory


def export_session_markdown(
    storage: BusinessRepository,
    session_id: str,
) -> str:
    """Render one stored session as Markdown without invoking an agent.

    Args:
        storage: Injected business-record storage.
        session_id: Session to render.

    Returns:
        Markdown projection of the session and its artifacts.
    """
    return render_session_markdown(
        storage.get_session(session_id),
        storage.list_artifacts(session_id),
    )


def render_session_markdown(session: Session, artifacts: list[Artifact]) -> str:
    """Render already loaded business records as Markdown.

    Args:
        session: Persisted business session.
        artifacts: Session artifacts in insertion order.

    Returns:
        Markdown projection without storage-specific behavior.
    """
    lines = [
        f"# Session {session.id}",
        "",
        f"- Status: `{session.status}`",
        f"- Thread: `{session.thread_id}`",
        f"- Challenge: {session.challenge}",
        f"- Information: {json.dumps(session.information, ensure_ascii=False)}",
        f"- Constraints: {json.dumps(session.constraints, ensure_ascii=False)}",
        f"- Result: {session.result or ''}",
        (
            "- Decision responsibility: the minimax result supports the human "
            "decision; it does not replace it."
        ),
        "",
        "## Participant snapshot",
        "",
        "```json",
        json.dumps(session.participants, ensure_ascii=False, indent=2),
        "```",
        "",
        "## Composition snapshot",
        "",
        "```json",
        json.dumps(session.composition, ensure_ascii=False, indent=2),
        "```",
        "",
        "## Artifacts",
    ]
    invocations = {
        artifact.id: artifact for artifact in artifacts if artifact.type == "invocation"
    }
    for artifact in artifacts:
        provenance = _artifact_provenance(artifact, invocations)
        lines.extend(
            [
                "",
                f"### {artifact.type}: `{artifact.id}`",
                f"Author: `{artifact.author_id or 'system'}`",
                *provenance,
                "",
                "```json",
                json.dumps(artifact.data, ensure_ascii=False, indent=2),
                "```",
            ]
        )
    return "\n".join(lines) + "\n"


def current_stage(status: SessionStatus, artifacts: list[Artifact]) -> str:
    """Derive a display stage from persisted business records only.

    Args:
        status: Persisted session status.
        artifacts: Persisted artifacts in insertion order.

    Returns:
        Terminal status or latest invocation stage.
    """
    if status in {
        "completed",
        "completed_with_divergence",
        "inconclusive",
        "interrupted",
        "failed",
    }:
        return status
    for artifact in reversed(artifacts):
        if artifact.type == "invocation":
            stage = artifact.data.get("stage")
            if isinstance(stage, str):
                return stage
    return status


def selection_status(status: SessionStatus, artifacts: list[Artifact]) -> str:
    """Map a persisted status to its display selection state.

    Args:
        status: Persisted session status.
        artifacts: Persisted business artifacts in insertion order.

    Returns:
        Declared selection state derived without checkpoint access.
    """
    for artifact in reversed(artifacts):
        if artifact.type == "selection_result":
            value = artifact.data.get("status")
            if isinstance(value, str):
                return value
    return {
        "completed": "not_requested",
        "completed_with_divergence": "not_requested",
        "inconclusive": "not_requested",
        "interrupted": "interrupted",
        "failed": "failed",
    }.get(status, "pending")


def render_selection(
    result: SelectionResult,
    alternatives: tuple[Alternative, ...],
    assessments: tuple[AlternativeAssessment, ...],
) -> str:
    """Render minimax decision support with calculation and provenance.

    Args:
        result: Persisted deterministic selection result.
        alternatives: Alternatives referenced by the result.
        assessments: Assessment matrix used by minimax.

    Returns:
        Markdown decision-support projection.
    """
    lines = [
        "# Minimax result",
        "",
        (
            "This result supports the human decision. The person remains "
            "responsible for the final decision."
        ),
        "",
        f"Status: `{result.status}`",
        "",
        result.explanation,
        "",
        "## Selected alternatives",
    ]
    by_id = {item.id: item for item in alternatives}
    for alternative_id in result.selected_alternative_ids:
        alternative = by_id[alternative_id]
        lines.extend(
            [
                "",
                f"### {alternative.title}",
                f"- Alternative: `{alternative.id}` version `{alternative.version}`",
                f"- Authors: {list(alternative.author_ids)}",
                f"- Invocation: `{alternative.invocation_id}`",
                "",
                alternative.content,
            ]
        )
    lines.extend(
        [
            "",
            "## Minimax calculation",
            "",
            "Only each alternative's maximum declared loss is compared.",
        ]
    )
    for score in result.scores:
        lines.append(f"- `{score.alternative_id}`: maximum loss `{score.worst_loss}`")
    if result.pending_alternative_ids:
        lines.append(
            "- Pending alternatives that block selection: "
            f"{list(result.pending_alternative_ids)}"
        )
    lines.extend(["", "## Assessments"])
    for assessment in assessments:
        lines.extend(
            [
                "",
                f"### {assessment.participant_id} on {assessment.alternative_id}",
                f"- Alternative version: `{assessment.alternative_version}`",
                f"- Invocation: `{assessment.invocation_id}`",
                f"- Assessment round: `{assessment.round}`",
                f"- Position: `{assessment.position}`",
                f"- Loss: `{assessment.loss_score}`",
                f"- Rationale: {assessment.rationale}",
                f"- Conditions: {list(assessment.conditions)}",
                f"- Evidence: {list(assessment.evidence)}",
            ]
        )
        for violation in assessment.mandatory_violations:
            lines.extend(
                [
                    f"- Restriction allegation: {violation.requirement}",
                    f"- Allegation status: `{violation.status}`",
                    f"- Allegation evidence: {violation.evidence}",
                    "- Selection effect: none; minimax uses declared losses only.",
                ]
            )
    return "\n".join(lines) + "\n"


def _artifact_provenance(
    artifact: Artifact,
    invocations: dict[str, Artifact],
) -> list[str]:
    """Render direct contribution and invocation provenance links."""
    if artifact.type == "invocation":
        materials = artifact.data.get("material_references", [])
        return [
            f"Participant: `{artifact.data.get('participant_id', '')}`",
            f"Stage: `{artifact.data.get('stage', '')}`",
            f"Stage execution: `{artifact.data.get('stage_execution_id', '')}`",
            "Materials: " + json.dumps(materials, ensure_ascii=False),
        ]
    invocation_id = artifact.data.get("invocation_id")
    if not isinstance(invocation_id, str):
        return []
    invocation = invocations.get(invocation_id)
    if invocation is None:
        return [f"Invocation: `{invocation_id}` (record not found)"]
    return [
        f"Invocation: `{invocation_id}`",
        f"Stage: `{invocation.data.get('stage', '')}`",
        f"Stage execution: `{invocation.data.get('stage_execution_id', '')}`",
        "Materials: "
        + json.dumps(
            invocation.data.get("material_references", []),
            ensure_ascii=False,
        ),
    ]
