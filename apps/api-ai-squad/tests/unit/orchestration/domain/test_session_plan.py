from types import MappingProxyType

import pytest

from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    StrategicContext,
    parse_consolidate,
    resolve_participants,
    seat_in_phase,
)
from app.modules.orchestration.domain.workflow import HumanReview
from app.shared.domain.errors import ValidationError


def make_seat(key: str = "analista-de-mercado", role_id: str = "market", **kw: object) -> Seat:
    values: dict[str, object] = {
        "expert_key": key,
        "version": 1,
        "name": key.replace("-", " ").title(),
        "role_id": role_id,
        "persona": "Você é a lente.",
    }
    values.update(kw)
    return Seat(**values)  # type: ignore[arg-type]


def make_phase(key: str = "f1", ordinal: int = 0, **kw: object) -> PhaseSpec:
    values: dict[str, object] = {
        "key": key,
        "name": "Fase",
        "ordinal": ordinal,
        "primitive": "parallel-inquiry",
    }
    values.update(kw)
    return PhaseSpec(**values)  # type: ignore[arg-type]


# ── consolidate (legacy loader._consolidate + D-10) ──────────────────────────


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        (None, ConsolidateMode.SYNTHESIZE),
        ("", ConsolidateMode.SYNTHESIZE),
        ("synthesize", ConsolidateMode.SYNTHESIZE),
        (" RECORD ", ConsolidateMode.RECORD),
        ("none", ConsolidateMode.NONE),
        ("transpose", ConsolidateMode.SYNTHESIZE),  # SPEC_DEVIATION: wave 2
        ("estranho", ConsolidateMode.SYNTHESIZE),
    ],
)
def test_parse_consolidate(raw: str | None, expected: ConsolidateMode) -> None:
    assert parse_consolidate(raw) is expected


def test_phase_consolidate_defaults_to_synthesize() -> None:
    assert make_phase().consolidate is ConsolidateMode.SYNTHESIZE
    phase = make_phase(consolidate=parse_consolidate("record"))
    assert phase.consolidate is ConsolidateMode.RECORD


# ── participants (Studio seatInPhase, D-11) ──────────────────────────────────


def test_seat_in_phase_all() -> None:
    assert seat_in_phase(["all"], "market", "analista")


def test_seat_in_phase_by_agent_slug() -> None:
    assert seat_in_phase(["analista"], "market", "analista")
    assert not seat_in_phase(["analista"], "market", "outro")


def test_seat_in_phase_by_role_id() -> None:
    assert seat_in_phase(["market"], "market", "analista")
    assert seat_in_phase(["market"], "market")
    assert not seat_in_phase(["ops"], "market", "analista")


def test_seat_in_phase_empty_participants() -> None:
    assert not seat_in_phase([], "market", "analista")


def test_resolve_participants_three_forms_keep_seat_order() -> None:
    a = make_seat("ana", "market")
    b = make_seat("bia", "market")
    c = make_seat("caio", "ops")
    seats = [a, b, c]
    assert resolve_participants(["all"], seats) == (a, b, c)
    assert resolve_participants(["market"], seats) == (a, b)
    # A slug picks one face of a shared seat.
    assert resolve_participants(["caio", "bia"], seats) == (b, c)
    # Mixed slug + role.
    assert resolve_participants(["ops", "ana"], seats) == (a, c)
    assert resolve_participants([], seats) == ()
    # Engine symbols (e.g. 'sintetizador') match nobody.
    assert resolve_participants(["sintetizador"], seats) == ()


# ── seat ─────────────────────────────────────────────────────────────────────


def test_seat_defaults_and_name_fallback() -> None:
    seat = Seat(expert_key="ana", version=2, name="  ", role_id="market", persona="p")
    assert seat.name == "ana"
    assert seat.dossier_slices == ()
    assert seat.methods == ()


def test_seat_rejects_blank_key() -> None:
    with pytest.raises(ValidationError):
        make_seat(" ")


def test_seat_material() -> None:
    seat = make_seat(
        dossier_slices=(SeatSlice("bnpl/2.1", "mercado"),),
        methods=(SeatMethod("jtbd", "dores", ("divergence",)),),
    )
    assert seat.dossier_slices[0].ref == "bnpl/2.1"
    assert seat.methods[0].modes == ("divergence",)


# ── phase tasks ──────────────────────────────────────────────────────────────


def test_task_for_prefers_slug_then_role() -> None:
    """Same order as the Studio's ``seatTask``: the agent's own task wins over the role's."""
    seat = make_seat("ana", "market")
    phase = make_phase(tasks={"market": "pelo papel", "ana": "pelo agente"})
    assert phase.task_for(seat) == "pelo agente"
    only_role = make_phase(tasks={"market": "pelo papel"})
    assert only_role.task_for(seat) == "pelo papel"


def test_task_for_blank_or_missing_is_none() -> None:
    seat = make_seat("ana", "market")
    assert make_phase(tasks={"market": "  "}).task_for(seat) is None
    assert make_phase().task_for(seat) is None


def test_orchestrator_task_auto_and_manual() -> None:
    both = make_phase(tasks={"orchestrator": "manual", "orchestrator_auto": "auto"})
    assert both.orchestrator_task(auto=True) == "auto"
    assert both.orchestrator_task(auto=False) == "manual"
    only_manual = make_phase(tasks={"orchestrator": "manual"})
    assert only_manual.orchestrator_task(auto=True) == "manual"
    assert make_phase().orchestrator_task(auto=True) is None
    assert make_phase(tasks={"orchestrator_auto": " "}).orchestrator_task(auto=True) is None


def test_gate_phase_in_auto_mode_uses_auto_gate_guidance() -> None:
    """Legacy ``_orch_task``: an autonomous gate phase never gets the interactive script."""
    gated = make_phase(tasks={"orchestrator": "roteiro com o usuário"}, gate=" framing ")
    assert gated.gate == "framing"
    assert gated.orchestrator_task(auto=True) is None
    assert gated.needs_auto_gate_guidance(auto=True)
    assert gated.orchestrator_task(auto=False) == "roteiro com o usuário"
    assert not gated.needs_auto_gate_guidance(auto=False)
    with_auto = make_phase(tasks={"orchestrator_auto": "auto"}, gate="framing")
    assert with_auto.orchestrator_task(auto=True) == "auto"
    assert not with_auto.needs_auto_gate_guidance(auto=True)
    assert not make_phase(tasks={"orchestrator": "x"}).needs_auto_gate_guidance(auto=True)


def test_phase_normalizes_fields() -> None:
    phase = make_phase(name=" ", variant="  ", primitive=" synthesis ", tasks={"a": "b"})
    assert phase.name == "f1"
    assert phase.variant is None
    assert phase.primitive == "synthesis"
    assert isinstance(phase.tasks, MappingProxyType)
    assert not phase.has_members


def test_phase_rejects_blank_key_and_negative_ordinal() -> None:
    with pytest.raises(ValidationError):
        make_phase(key=" ")
    with pytest.raises(ValidationError):
        make_phase(ordinal=-1)


# ── plan ─────────────────────────────────────────────────────────────────────


def test_plan_orders_phases_and_exposes_roles() -> None:
    a = make_seat("ana", "market")
    c = make_seat("caio", "ops")
    plan = SessionPlan(
        squad_name="Comitê",
        orchestrator_title="Facilitador",
        language="pt-BR",
        posture=("cética",),
        synthesizer=c,
        phases=(
            make_phase("f2", 1, members=(a, c)),
            make_phase("f1", 0, primitive="frame-challenge"),
        ),
    )
    assert [p.key for p in plan.phases] == ["f1", "f2"]
    assert plan.session_roles == frozenset({"market", "ops"})
    assert plan.phase_at(0) is plan.phases[0]
    assert plan.phase_at(2) is None
    assert plan.phase_at(-1) is None


def test_plan_rejects_empty_and_duplicated_phases() -> None:
    with pytest.raises(ValidationError):
        SessionPlan(squad_name="s", orchestrator_title="o", language="pt-BR")
    with pytest.raises(ValidationError):
        SessionPlan(
            squad_name="s",
            orchestrator_title="o",
            language="pt-BR",
            phases=(make_phase("f1", 0), make_phase("f1", 1)),
        )


def test_phase_keeps_raw_participants_normalized() -> None:
    p = PhaseSpec(
        key="p", name="", ordinal=0, primitive="x", participants=(" synthesizer ", "", "  ", "a")
    )
    assert p.participants == ("synthesizer", "a")
    assert p.wants_synthesizer is True
    assert PhaseSpec(key="q", name="", ordinal=0, primitive="x").participants == ()
    assert (
        PhaseSpec(
            key="r", name="", ordinal=0, primitive="x", participants=("all",)
        ).wants_synthesizer
        is False
    )


@pytest.mark.parametrize(
    ("raw", "expected"),
    [(None, None), ("", None), ("   ", None), (" 04-refinamento ", "04-refinamento")],
)
def test_phase_artifact_is_the_trimmed_trail_name_or_none(
    raw: str | None, expected: str | None
) -> None:
    """IN-01: ``squad_phase.artifact``, blank → ``None`` (the phase key is the fallback)."""
    assert PhaseSpec(key="p", name="", ordinal=0, primitive="x", artifact=raw).artifact == expected


# --- convocation inputs (CONV-01) ------------------------------------------------------------


def test_seat_summary_fields_default_empty_and_are_stripped() -> None:
    assert make_seat().description == ""
    assert make_seat().archetype == ""
    seat = make_seat(description="  Lê o mercado.  ", archetype=" expert ")
    assert (seat.description, seat.archetype) == ("Lê o mercado.", "expert")


def test_seat_method_description_defaults_empty() -> None:
    assert SeatMethod("jtbd").description == ""
    assert SeatMethod("jtbd", description="Jobs to be done").description == "Jobs to be done"


def test_strategic_context_defaults_empty_and_strips() -> None:
    assert StrategicContext().is_empty
    strategic = StrategicContext(context_strategic=" mirar PMEs ", goal="", decision=" lançar? ")
    assert not strategic.is_empty
    assert (strategic.context_strategic, strategic.decision) == ("mirar PMEs", "lançar?")


def test_plan_strategic_defaults_to_empty() -> None:
    plan = SessionPlan(
        squad_name="s",
        orchestrator_title="Orquestrador",
        language="pt-BR",
        phases=(PhaseSpec(key="f1", name="F1", ordinal=0, primitive="fanout"),),
    )
    assert plan.strategic.is_empty


@pytest.mark.parametrize(
    ("review", "pauses"),
    [(HumanReview.NEVER, False), (HumanReview.MANUAL, True), (HumanReview.ALWAYS, True)],
)
def test_phase_pauses_when_the_studio_asks_for_it(review: HumanReview, pauses: bool) -> None:
    # HITL-01, D-1: ``manual`` and ``sempre`` pause; the session's Auto/Manual mode is ignored.
    phase = PhaseSpec(
        key="enquadrar", name="", ordinal=0, primitive="frame-challenge", human_review=review
    )
    assert phase.pauses is pauses


def test_phase_does_not_pause_by_default() -> None:
    assert PhaseSpec(key="x", name="", ordinal=0, primitive="synthesis").pauses is False


# ── inject_methods (MET-11) ──────────────────────────────────────────────────


def test_phase_inject_methods_defaults_to_none() -> None:
    assert make_phase().inject_methods is None


@pytest.mark.parametrize("value", [0, 1, 3])
def test_phase_accepts_non_negative_inject_methods(value: int) -> None:
    assert make_phase(inject_methods=value).inject_methods == value


def test_phase_rejects_negative_inject_methods() -> None:
    with pytest.raises(ValidationError):
        make_phase(inject_methods=-1)
