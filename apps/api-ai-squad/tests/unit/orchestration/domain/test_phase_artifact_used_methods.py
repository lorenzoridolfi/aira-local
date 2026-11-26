"""The methods the lenses used in the phase artifact and its ``phase`` frame (MET-17)."""

import pytest

from app.modules.orchestration.domain.phase_artifact import PhaseArtifactContent
from app.modules.orchestration.domain.session_stream import SessionPhase, phase_data
from app.modules.orchestration.domain.session_text import LensContribution
from app.shared.domain.errors import ValidationError

USED = (("Ana Analista", ("jtbd", "swot")), ("Caio Crítico", ()))


def test_round_trip_keeps_the_used_methods() -> None:
    content = PhaseArtifactContent(text="t", primitive="fanout", used_methods=USED)

    data = content.to_json()

    assert data["used_methods"] == {"Ana Analista": ["jtbd", "swot"], "Caio Crítico": []}
    assert "designated_methods" not in data
    assert PhaseArtifactContent.from_json(data) == content


def test_an_artifact_without_the_field_is_still_read_and_written_without_it() -> None:
    legacy = PhaseArtifactContent(text="t", primitive="fanout").to_json()

    assert "used_methods" not in legacy
    assert PhaseArtifactContent.from_json(legacy).used_methods == ()


def test_an_old_artifact_with_designated_methods_is_read_and_the_field_dropped() -> None:
    data = PhaseArtifactContent(text="t", primitive="fanout").to_json()
    data["designated_methods"] = {"Ana Analista": ["jtbd"]}

    content = PhaseArtifactContent.from_json(data)

    assert content.used_methods == ()
    assert "designated_methods" not in content.to_json()
    assert "used_methods" not in content.to_json()


def test_a_malformed_map_is_rejected() -> None:
    data = PhaseArtifactContent(text="t", primitive="fanout").to_json()
    data["used_methods"] = {"Ana": "jtbd"}

    with pytest.raises(ValidationError):
        PhaseArtifactContent.from_json(data)


def test_the_phase_frame_carries_the_used_methods_only_when_present() -> None:
    base = SessionPhase(phase_id="p", name="P", primitive="fanout", text="t", contributors=())

    assert "used_methods" not in phase_data(base)
    frame = phase_data(
        SessionPhase(
            phase_id="p", name="P", primitive="fanout", text="t", contributors=(),
            used_methods=USED,
        )
    )  # fmt: skip
    assert frame["used_methods"] == {"Ana Analista": ["jtbd", "swot"], "Caio Crítico": []}
    assert "designated_methods" not in frame


def test_a_lens_contribution_has_no_methods_by_default() -> None:
    assert LensContribution(agent_name="Ana", role="r", text="t").methods == ()
    assert LensContribution(agent_name="Ana", role="r", text="t", methods=("jtbd",)).methods == (
        "jtbd",
    )
