"""Draft-mode save decision (decision AD-15): the table of ``writer.gravar_squad``."""

from dataclasses import replace

import pytest

from app.modules.admin.domain.drafts import draft_save_action
from app.modules.admin.domain.entities import SquadBody, SquadPhase, SquadSeat
from app.modules.admin.domain.results import SaveAction

BODY = SquadBody(
    slug="comite",
    name="Comitê",
    seats=(SquadSeat(0, "a", legacy_role_id="r"), SquadSeat(1, "b", legacy_role_id="s")),
    phases=(SquadPhase("p1", 0, seat_ordinals=(0,)),),
)
CHANGED = replace(BODY, name="Outro nome")
# Same content, other order: canonical form sorts seats by ordinal.
REORDERED = replace(BODY, seats=BODY.seats[::-1])


@pytest.mark.parametrize(
    ("exists", "draft", "published", "expected"),
    [
        (False, None, None, SaveAction.CREATED),
        (True, BODY, None, SaveAction.UNCHANGED),
        (True, REORDERED, None, SaveAction.UNCHANGED),
        (True, CHANGED, None, SaveAction.DRAFT_SAVED),
        (True, None, BODY, SaveAction.UNCHANGED),
        (True, None, CHANGED, SaveAction.DRAFT_CREATED),
        (True, None, None, SaveAction.DRAFT_CREATED),
    ],
    ids=[
        "no-identity",
        "draft-same",
        "draft-same-other-order",
        "draft-differs",
        "published-same",
        "published-differs",
        "identity-without-versions",
    ],
)
def test_draft_save_decision_table(
    exists: bool,
    draft: SquadBody | None,
    published: SquadBody | None,
    expected: SaveAction,
) -> None:
    assert draft_save_action(BODY, exists=exists, draft=draft, published=published) is expected


def test_the_draft_wins_over_the_published_version() -> None:
    """With a draft beside a published version, the draft is what the author edits."""
    assert (
        draft_save_action(BODY, exists=True, draft=BODY, published=CHANGED) is SaveAction.UNCHANGED
    )
    assert (
        draft_save_action(BODY, exists=True, draft=CHANGED, published=BODY)
        is SaveAction.DRAFT_SAVED
    )


def test_execution_settings_count_as_a_change() -> None:
    """Same "nothing changed" as ``SaveEntity.update``: ``completion_criteria`` is content."""
    with_criteria = replace(
        BODY, phases=(replace(BODY.phases[0], completion_criteria="Riscos mapeados"),)
    )
    assert (
        draft_save_action(with_criteria, exists=True, draft=BODY, published=None)
        is SaveAction.DRAFT_SAVED
    )
