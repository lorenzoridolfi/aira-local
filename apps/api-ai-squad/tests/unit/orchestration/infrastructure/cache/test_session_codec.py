"""JSON codec of the session plan kept in Redis, and the session fakes (LG-32)."""

import dataclasses

import pytest

from app.modules.orchestration.domain.session_plan import (
    ConsolidateMode,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    StrategicContext,
)
from app.modules.orchestration.domain.workflow import HumanReview
from app.modules.orchestration.infrastructure.cache import session_codec as codec
from tests.fakes.conformance import bind_session_ports
from tests.fakes.session_catalog import InMemorySessionCatalog, InMemorySessionMaterial

SEAT = Seat(
    expert_key="estrategista",
    version=2,
    name="Estrategista",
    role_id="estrategia",
    persona="Você é estrategista.",
    dossier_slices=(SeatSlice("setor/a.md", "Tendências"), SeatSlice("setor/b.md")),
    methods=(SeatMethod("swot", "Mapear", ("divergir",), "Forças e fraquezas"),),
    description="Lê o mercado",
    archetype="expert",
)
SYNTH = Seat(
    expert_key="sintetizador", version=1, name="Sintetizador", role_id="synthesizer", persona=""
)
PLAN = SessionPlan(
    squad_name="Comitê",
    orchestrator_title="Presidente",
    language="pt-BR",
    context="Contexto",
    posture=("Direto",),
    synthesizer=SYNTH,
    strategic=StrategicContext("Mirar PMEs", "Crescer", "Lançar?", "Margem positiva"),
    phases=(
        PhaseSpec(
            key="enquadrar",
            name="Enquadrar",
            ordinal=0,
            primitive="frame-challenge",
            tasks={"orchestrator": "Enquadre"},
            gate="Briefing aprovado",
            human_review=HumanReview.MANUAL,
        ),
        PhaseSpec(
            key="debate",
            name="Debate",
            ordinal=1,
            primitive="round-robin",
            members=(SEAT,),
            rounds=("abertura", "replica"),
            variant="duelo",
            consolidate=ConsolidateMode.RECORD,
            participants=("analista", "synthesizer"),
            artifact="02-debate",
        ),
    ),
)


def test_codec_round_trips_the_plan() -> None:
    decoded = codec.decode_plan(codec.encode_plan(PLAN))
    assert decoded == PLAN
    assert decoded.phases[1].participants == ("analista", "synthesizer")
    assert decoded.phases[1].artifact == "02-debate"
    assert decoded.phases[0].artifact is None
    assert decoded.phases[0].human_review is HumanReview.MANUAL
    assert decoded.phases[1].human_review is HumanReview.NEVER


def test_codec_version_was_bumped_for_the_phase_pause() -> None:
    # ``s1`` entries lack ``participants``, ``s2`` entries lack ``artifact`` (IN-01), ``s3``
    # entries lack the convocation inputs (CONV-01) and ``s4`` entries lack ``human_review``
    # (HITL-01): they must never be decoded by this deploy.
    assert codec.SESSION_CODEC_VERSION == "s5"


@pytest.mark.parametrize(
    ("cls", "encoded_fields"),
    [
        (SessionPlan, set(codec.encode_plan(PLAN))),
        (PhaseSpec, set(codec.encode_plan(PLAN)["phases"][0])),
        (Seat, set(codec.encode_seat(SEAT))),
        (SeatSlice, set(codec.encode_seat(SEAT)["dossier_slices"][0])),
        (SeatMethod, set(codec.encode_seat(SEAT)["methods"][0])),
        (StrategicContext, set(codec.encode_plan(PLAN)["strategic"])),
    ],
)
def test_codec_covers_every_domain_field(cls: type, encoded_fields: set[str]) -> None:
    """A field added to the domain must be added to the codec (and the version bumped)."""
    assert {f.name for f in dataclasses.fields(cls)} == encoded_fields


def test_session_fakes_bind_to_their_ports() -> None:
    assert bind_session_ports() == 2


async def test_fake_catalog_loads_existing_run_plan_without_audience_recheck() -> None:
    catalog = InMemorySessionCatalog()
    catalog.add(1, PLAN)
    catalog.add(2, PLAN, tenant_id="a")

    assert await catalog.load_plan(1, tenant_id="b") == PLAN
    assert await catalog.load_plan(2, tenant_id="a") == PLAN
    # AUD-11: an existing run's plan is read after the run's own authorization.
    assert await catalog.load_plan(2, tenant_id="b") == PLAN
    assert await catalog.load_plan(3, tenant_id="a") is None


async def test_fake_material_prefers_the_tenant_dossier_as_a_whole() -> None:
    material = InMemorySessionMaterial()
    material.add_slice("setor", "a.md", "compartilhado")
    material.add_slice("setor", "b.md", "só no compartilhado")
    material.add_slice("setor", "a.md", "do cliente", tenant_id="a")
    material.add_method("swot", "corpo")

    assert await material.open_slice("setor/a.md", tenant_id="a") == "do cliente"
    assert await material.open_slice("setor/b.md", tenant_id="a") is None
    assert await material.open_slice("setor/b.md", tenant_id="b") == "só no compartilhado"
    assert await material.open_slice("a.md", tenant_id="b") is None
    assert await material.open_method("swot", tenant_id="a") == "corpo"
    assert await material.open_method("nada", tenant_id="a") is None


# ── inject_methods (MET-11) ──────────────────────────────────────────────────


@pytest.mark.parametrize("value", [None, 0, 3])
def test_codec_round_trips_inject_methods(value: int | None) -> None:
    phase = dataclasses.replace(PLAN.phases[1], inject_methods=value)
    plan = dataclasses.replace(PLAN, phases=(PLAN.phases[0], phase))
    decoded = codec.decode_plan(codec.encode_plan(plan))
    assert decoded == plan
    assert decoded.phases[1].inject_methods == value


def test_codec_reads_a_payload_without_inject_methods_as_none() -> None:
    # Cache written before MET-11 has no key: it decodes as "every method" (``None``).
    data = codec.encode_plan(PLAN)
    for phase in data["phases"]:
        phase.pop("inject_methods", None)
    decoded = codec.decode_plan(data)
    assert all(p.inject_methods is None for p in decoded.phases)
