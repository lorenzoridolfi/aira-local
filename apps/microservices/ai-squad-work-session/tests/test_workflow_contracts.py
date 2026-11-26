"""Pure workflow contract tests independent of persistence infrastructure."""

import json
from uuid import NAMESPACE_URL, uuid5

from domain.models import Alternative, AlternativeAssessment, MandatoryViolation
from services.outputs import render_selection
from services.workflow import (
    _describe_requested_update,
    initial_state,
    select_alternatives,
)


def test_minimax_selects_lowest_maximum_loss_and_preserves_tie() -> None:
    """Select by maximum loss and preserve alternatives tied on that value."""
    alternatives = _alternatives("minimax")
    selected = select_alternatives(
        session_id="minimax",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=_assessments("minimax", alternatives, ((3, 1), (0, 1))),
    )
    tied = select_alternatives(
        session_id="tie",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=_assessments("minimax", alternatives, ((2, 2), (2, 0))),
    )
    assert selected.status == "selected"
    assert selected.selected_alternative_ids == (alternatives[1].id,)
    assert tied.status == "tie"
    assert tied.selected_alternative_ids == tuple(item.id for item in alternatives)


def test_minimax_result_is_independent_of_record_order() -> None:
    """Produce the same scores and winner after reversing inputs."""
    alternatives = _alternatives("order-independent")
    assessments = _assessments(
        "order-independent", alternatives, ((3, 1), (0, 1))
    )
    forward = select_alternatives(
        session_id="order-independent",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments,
    )
    reverse = select_alternatives(
        session_id="order-independent",
        specialist_ids=("b", "a"),
        alternatives=tuple(reversed(alternatives)),
        assessments=tuple(reversed(assessments)),
    )
    assert reverse.status == forward.status
    assert set(reverse.selected_alternative_ids) == set(
        forward.selected_alternative_ids
    )
    assert {score.alternative_id: score.worst_loss for score in reverse.scores} == {
        score.alternative_id: score.worst_loss for score in forward.scores
    }


def test_minimax_matches_an_independent_acceptance_oracle() -> None:
    """Verify blocked state, worst losses and winners without engine helpers."""
    alternatives = _alternatives("oracle")
    assessments = _assessments("oracle", alternatives, ((3, 1), (0, 1)))
    result = select_alternatives(
        session_id="oracle",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments,
    )
    losses = {
        alternative.id: max(
            assessment.loss_score
            for assessment in assessments
            if assessment.alternative_id == alternative.id
            and assessment.loss_score is not None
        )
        for alternative in alternatives
    }
    minimum = min(losses.values())
    winners = {
        alternative_id
        for alternative_id, worst_loss in losses.items()
        if worst_loss == minimum
    }
    assert {score.alternative_id: score.worst_loss for score in result.scores} == losses
    assert set(result.selected_alternative_ids) == winners
    assert result.status == ("tie" if len(winners) > 1 else "selected")


def test_minimax_blocks_missing_or_insufficient_assessment() -> None:
    """Block minimax for incomplete or explicitly unscored matrices."""
    alternatives = _alternatives("blocked")
    complete = _assessments("blocked", alternatives, ((0, 1), (0, 1)))
    missing = select_alternatives(
        session_id="blocked",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=complete[:-1],
    )
    pending = select_alternatives(
        session_id="blocked",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=(
            complete[0].model_copy(
                update={"position": "insufficient_information", "loss_score": None}
            ),
            *complete[1:],
        ),
    )
    assert missing.status == "blocked"
    assert pending.status == "blocked"


def test_transition_description_reports_requested_state_changes() -> None:
    """Describe expected and requested updates without claiming a merge."""
    state = initial_state(
        session_id="trace-transition",
        thread_id="thread",
        challenge="Challenge",
        information=(),
        constraints=(),
    )
    transition = _describe_requested_update(
        state,
        {"status": "running", "unexpected": 1},
        expected_update_keys=frozenset({"status", "current_stage"}),
    )
    assert transition["missing_expected_keys"] == ["current_stage"]
    assert transition["unexpected_keys"] == ["unexpected"]
    assert transition["matches_expectation"] is False
    assert transition["changes"]["status"]["status"] == "changed"


def test_restriction_allegations_are_visible_and_do_not_change_minimax() -> None:
    """Render non-certifying allegations without changing selection."""
    alternatives = _alternatives("allegation")
    assessments = _assessments("allegation", alternatives, ((0, 1), (0, 1)))
    allegation = MandatoryViolation(
        requirement="No irreversible production action.",
        status="alleged",
        evidence="The proposal mentions a production command.",
    )
    alleged = (
        assessments[0].model_copy(update={"mandatory_violations": (allegation,)}),
        *assessments[1:],
    )
    baseline = select_alternatives(
        session_id="baseline",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=assessments,
    )
    result = select_alternatives(
        session_id="with-allegation",
        specialist_ids=("a", "b"),
        alternatives=alternatives,
        assessments=alleged,
    )
    rendered = render_selection(result, alternatives, alleged)
    assert result.selected_alternative_ids == baseline.selected_alternative_ids
    assert "No irreversible production action." in rendered
    assert "Allegation status: `alleged`" in rendered
    assert "Selection effect: none" in rendered


def _alternatives(session_id: str) -> tuple[Alternative, ...]:
    """Build two frozen alternatives for pure selection tests."""
    return tuple(
        Alternative(
            id=_stable_id(session_id, "alternative", author, "1"),
            session_id=session_id,
            version=1,
            author_ids=(author,),
            invocation_id=f"invocation-{author}",
            title=author,
            content=f"Content {author}",
            benefits=(),
            costs=(),
            requirements=(),
            rationale="Rationale.",
        )
        for author in ("a", "b")
    )


def _assessments(
    session_id: str,
    alternatives: tuple[Alternative, ...],
    scores: tuple[tuple[int, int], tuple[int, int]],
) -> tuple[AlternativeAssessment, ...]:
    """Build a complete assessment matrix for pure selection tests."""
    return tuple(
        AlternativeAssessment(
            id=f"{participant_id}-{alternative.id}",
            session_id=session_id,
            participant_id=participant_id,
            alternative_id=alternative.id,
            alternative_version=alternative.version,
            round="final",
            invocation_id=f"invocation-{participant_id}",
            position="agreement" if score == 0 else "objection",
            loss_score=score,
            rationale="Explained assessment.",
            conditions=(),
            evidence=("Configured evidence.",),
            mandatory_violations=(),
        )
        for participant_index, participant_id in enumerate(("a", "b"))
        for alternative_index, alternative in enumerate(alternatives)
        for score in (scores[participant_index][alternative_index],)
    )


def _stable_id(*parts: str) -> str:
    """Mirror deterministic workflow IDs for pure test data."""
    return str(uuid5(NAMESPACE_URL, json.dumps(parts, ensure_ascii=True)))
