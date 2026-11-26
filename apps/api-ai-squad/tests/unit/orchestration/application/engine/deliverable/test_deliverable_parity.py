"""Parity of the whole deliverable build with the legacy v2 ``build_deliverable`` (W5).

The fixtures of ``parity_golden/`` come from ``scripts/legacy_build_deliverable_goldens.py``,
which ran the REAL legacy ``build_deliverable`` (with ``verify_deliverable`` as its gate) over
the same phase records with a scripted provider and recorded every call as
``sha256([system, user, structured?])`` → the answers. Here the v4 service runs over the same
run, and each request is answered by looking its hash up: a v4 prompt that differs from the
legacy one by a single byte has no answer and fails the test. The resulting ``data`` (the
template context), the degradation fields and the number of calls must match the legacy.

The squad recipe is left out (``meta.recipe`` is the v4 addition of DLV-06, covered by
``test_deliverable_service.py``), so the meta is the legacy dict byte for byte.
"""

import hashlib
import json
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

from app.modules.orchestration.application.ports.outbound.llm import LlmRequest, LlmResult
from app.modules.orchestration.domain.readout_bundle import GateConfig
from tests.fakes.llm import fake_usage
from tests.unit.orchestration.application.engine.deliverable.deliverable_harness import (
    DeliverableHarness,
    SeedLens,
    SeedPhase,
    data_of,
    system_of,
    user_of,
)

GOLDEN_DIR = Path(__file__).parent / "parity_golden"
SCENARIOS = sorted(p.stem for p in GOLDEN_DIR.glob("*.json"))


class TranscriptLlm:
    """Answers each request with the legacy answer recorded for the same prompt."""

    def __init__(self, calls: dict[str, list[str]]) -> None:
        self.calls = {k: list(v) for k, v in calls.items()}
        self.requests: list[LlmRequest] = []
        self.unknown: list[str] = []

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        structured = request.response_format is not None
        blob = json.dumps([system_of(request), user_of(request), structured], ensure_ascii=False)
        key = hashlib.sha256(blob.encode("utf-8")).hexdigest()
        answers = self.calls.get(key)
        if not answers:
            self.unknown.append(user_of(request))
            raise AssertionError(f"no legacy answer for this prompt: {user_of(request)[:400]!r}")
        body = answers.pop(0) if len(answers) > 1 else answers[0]
        if structured:
            return LlmResult(
                deployment="fake", usage=fake_usage(), latency_ms=1, output=json.loads(body)
            )
        return LlmResult(deployment="fake", usage=fake_usage(), latency_ms=1, text=body)


def _phases(fixture: dict[str, Any]) -> tuple[SeedPhase, ...]:
    return tuple(
        SeedPhase(
            key=p["key"],
            name=p["name"],
            primitive=p["primitive"],
            text=p["text"],
            artifact=p["artifact"] or None,
            contributors_ok=p["contributors_ok"],
            contributors_total=p["contributors_total"],
            phase_ok=p["phase_ok"],
            lenses=tuple(
                SeedLens(
                    name=x["name"],
                    role=x["role"],
                    text=x["text"],
                    ok=x["ok"],
                    citations=tuple(x["citations"]),
                )
                for x in p["lenses"]
            ),
        )
        for p in fixture["phases"]
    )


def test_both_production_readouts_have_a_fixture() -> None:
    assert SCENARIOS == ["crisis-committee", "opportunity-committee"]


@pytest.mark.parametrize("scenario", SCENARIOS)
async def test_the_build_matches_the_legacy_build_deliverable(scenario: str) -> None:
    fixture = json.loads((GOLDEN_DIR / f"{scenario}.json").read_text(encoding="utf-8"))
    h = DeliverableHarness(
        phases=_phases(fixture),
        example=fixture["example"],
        gate=GateConfig(enabled=fixture["gate"]),
        rubric=fixture["rubric"],
        recipe=None,
        acervo=[tuple(row) for row in fixture["acervo"]],
        squad_name=fixture["squad_name"],
        orchestrator_title=fixture["orchestrator_title"],
        challenge=fixture["challenge"],
        now=datetime.fromisoformat(fixture["now"]),
        llm=TranscriptLlm(fixture["calls"]),
    )
    llm = h.llm
    run_id = await h.start_run()

    content = await h.build(run_id)

    assert llm.unknown == []
    assert content is not None and content.rendered
    expected = fixture["expected"]
    assert content.data == expected["data"]
    assert content.degraded == expected["degraded"]
    assert content.degraded_reason == expected["degraded_reason"]
    assert (content.panel_ok, content.panel_total) == (
        expected["panel_ok"],
        expected["panel_total"],
    )
    assert list(content.missing_slots) == expected["missing_slots"]
    assert len(llm.requests) == fixture["call_count"]
    assert [m["name"] for m in data_of(content)["meta"]["members"]] == fixture["member_names"]
