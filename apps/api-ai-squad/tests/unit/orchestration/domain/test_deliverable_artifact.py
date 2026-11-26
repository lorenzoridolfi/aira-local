"""``DeliverableArtifactContent``: the ``DELIVERABLE`` step artifact (DLV-07, E-8)."""

import pytest

from app.modules.orchestration.domain.deliverable_artifact import DeliverableArtifactContent
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.domain.errors import ValidationError

RENDERED = DeliverableArtifactContent(
    html="<html></html>",
    data={"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
    degraded=True,
    degraded_reason="painel incompleto: 1 de 2 membros",
    panel_ok=1,
    panel_total=2,
    missing_slots=("titulo",),
)


def test_round_trip() -> None:
    stored = RENDERED.to_json()

    assert stored == {
        "html": "<html></html>",
        "data": {"meta": {"recipe": "opportunity-committee"}, "titulo": "Crédito PME"},
        "degraded": True,
        "degraded_reason": "painel incompleto: 1 de 2 membros",
        "panel_ok": 1,
        "panel_total": 2,
        "missing_slots": ["titulo"],
    }
    assert DeliverableArtifactContent.from_json(stored) == RENDERED
    assert RENDERED.rendered


def test_a_failed_render_has_neither_html_nor_data() -> None:
    content = DeliverableArtifactContent(html=None, data=None, degraded=True)

    assert not content.rendered
    assert DeliverableArtifactContent.from_json(content.to_json()) == content


@pytest.mark.parametrize(
    "patch",
    [
        {"html": 1},
        {"data": []},
        {"degraded": "sim"},
        {"degraded_reason": None},
        {"panel_ok": -1},
        {"panel_total": "2"},
        {"panel_ok": True},
        {"missing_slots": "titulo"},
        {"missing_slots": [1]},
    ],
)
def test_another_shape_is_refused(patch: JsonObject) -> None:
    stored = {**RENDERED.to_json(), **patch}

    with pytest.raises(ValidationError):
        DeliverableArtifactContent.from_json(stored)
