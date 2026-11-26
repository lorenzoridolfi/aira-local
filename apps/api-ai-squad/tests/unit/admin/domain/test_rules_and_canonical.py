from dataclasses import replace

import pytest

from app.modules.admin.domain import acervo
from app.modules.admin.domain.canonical import canonical, content_hash, same_content
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityKind,
    HumanReview,
    HumanValidation,
    InheritedValues,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    ValidationDegree,
    kind_of,
)
from app.modules.admin.domain.errors import (
    InUseError,
    InvalidBodyError,
    InvalidReferenceError,
    SlugArchivedError,
    SlugTakenError,
)
from app.modules.admin.domain.results import Reference
from app.modules.admin.domain.rules import (
    check_slices_kept,
    legacy_cast_problems,
    vacant_seat_problems,
    validate_body,
)
from app.modules.admin.domain.scope import LibraryScope
from app.shared.domain.errors import ConflictError, ValidationError


def agent(**kw: object) -> AgentBody:
    base = AgentBody(slug="analista", name="Analista", archetype=Archetype.EXPERT)
    return replace(base, **kw)  # type: ignore[arg-type]


def squad(**kw: object) -> SquadBody:
    base = SquadBody(
        slug="comite",
        name="Comitê",
        seats=(
            SquadSeat(0, "a", legacy_role_id="lider"),
            SquadSeat(1, "b", legacy_role_id="apoio"),
        ),
        phases=(
            SquadPhase(phase_id="p1", ordinal=0, seat_ordinals=(0,)),
            SquadPhase(phase_id="p2", ordinal=1, seat_ordinals=(0, 1)),
        ),
    )
    return replace(base, **kw)  # type: ignore[arg-type]


def problems_of(body: object) -> tuple[str, ...]:
    with pytest.raises(InvalidBodyError) as info:
        validate_body(body)  # type: ignore[arg-type]
    return info.value.problems


# ─────────────── rules ───────────────


@pytest.mark.parametrize("slug", ["", "Upper", "-starts-dash", "has space", "acentuação"])
def test_invalid_slug_is_rejected(slug: str) -> None:
    assert any("invalid slug" in p for p in problems_of(agent(slug=slug)))


@pytest.mark.parametrize("slug", ["a", "a1", "a-b_c", "9x"])
def test_valid_slugs_pass(slug: str) -> None:
    validate_body(agent(slug=slug))


def test_blank_name_is_rejected() -> None:
    assert "name must not be blank" in problems_of(agent(name="   "))


def test_every_problem_is_reported_at_once() -> None:
    problems = problems_of(agent(slug="X", name="", max_tool_calls=-1))
    assert len(problems) == 3


def test_agent_repeated_method_dossier_and_slice() -> None:
    body = agent(
        methods=(AgentMethodLink("m", 0), AgentMethodLink("m", 1)),
        dossiers=(
            AgentDossierLink("d", (AgentSliceLink("f.md"), AgentSliceLink("f.md"))),
            AgentDossierLink("d"),
        ),
    )
    problems = problems_of(body)
    assert "repeated method: 'm'" in problems
    assert "repeated dossier: 'd'" in problems
    assert "repeated slice of dossier d: 'f.md'" in problems


def test_agent_negative_max_tool_calls() -> None:
    assert "max_tool_calls must be >= 0" in problems_of(agent(max_tool_calls=-1))
    validate_body(agent(max_tool_calls=0))


def test_method_output_schema_must_be_an_object_schema() -> None:
    method = MethodBody(slug="m", name="M", kind=MethodKind.TECHNIQUE)
    validate_body(method)
    validate_body(replace(method, output_schema={"type": "object", "properties": {}}))
    assert problems_of(replace(method, output_schema={"type": "string"})) == (
        "output_schema must be a JSON Schema of type 'object'",
    )


def test_an_agent_in_tension_with_itself_or_twice_with_another() -> None:
    validate_body(agent(tensions=("critico", "em prosa")))
    assert problems_of(agent(tensions=("analista", "critico", "critico"))) == (
        "repeated tension: 'critico'",
        "an agent cannot be in tension with itself",
    )


def test_method_generates_module_slugs_once_and_explains_its_human_validation() -> None:
    method = MethodBody(slug="m", name="M", kind=MethodKind.TECHNIQUE)
    validate_body(
        replace(
            method,
            generates=("matriz",),
            human_validation=HumanValidation(ValidationDegree.REQUIRED, "o cliente decide"),
        )
    )
    assert problems_of(
        replace(
            method,
            generates=("matriz", "Matriz X", "matriz"),
            human_validation=HumanValidation(ValidationDegree.SUGGESTED, " "),
        )
    ) == (
        "repeated module in generates: 'matriz'",
        "generates: invalid module slug 'Matriz X'",
        "human_validation: reason must not be blank",
    )


def test_dossier_repeated_slice() -> None:
    body = DossierBody(
        slug="d", name="D", slices=(DossierSlice("a.md", "A", 0), DossierSlice("a.md", "A2", 1))
    )
    assert problems_of(body) == ("repeated slice: 'a.md'",)


def test_squad_repeated_seat_and_phase_and_a_phase_convening_an_unknown_seat() -> None:
    body = squad(
        seats=(SquadSeat(0, "a"), SquadSeat(0, "b"), SquadSeat(1, "a")),
        phases=(SquadPhase("p1", 0, seat_ordinals=(1, 7)), SquadPhase("p1", 1)),
    )
    assert problems_of(body) == (
        "repeated seat: 0",
        "repeated phase: 'p1'",
        "phase 'p1' convenes seat 7, not in seats",
    )


def test_the_same_agent_may_sit_twice_but_not_twice_in_one_v3_role() -> None:
    validate_body(squad(seats=(SquadSeat(0, "a"), SquadSeat(1, "a")), phases=()))
    twice = (SquadSeat(0, "a", legacy_role_id="r"), SquadSeat(1, "a", legacy_role_id="r"))
    assert problems_of(squad(seats=twice, phases=())) == ("repeated agent: 'a in role r'",)


def test_a_draft_may_keep_a_vacant_seat_publishing_may_not() -> None:
    validate_body(squad(seats=(SquadSeat(0), SquadSeat(1, "a")), phases=()))
    assert vacant_seat_problems([0, 2]) == [
        "seat 0 has no agent: publishing requires an agent in every seat",
        "seat 2 has no agent: publishing requires an agent in every seat",
    ]


def test_the_v3_cast_has_its_own_rules() -> None:
    roles = (SquadRole("lider", 0), SquadRole("lider", 1))
    members = (SquadMember("a", "lider", 0), SquadMember("b", "ghost", 1))
    assert legacy_cast_problems(roles, members) == [
        "repeated role: 'lider'",
        "agent 'b' sits in role 'ghost', which is not in roles",
    ]


def test_squad_negative_budget() -> None:
    body = squad(phases=(SquadPhase("p1", 0, budget=-1),))
    assert problems_of(body) == ("phase 'p1': budget must be >= 0",)


def test_squad_negative_inject_methods() -> None:
    body = squad(phases=(SquadPhase("p1", 0, inject_methods=-1),))
    assert problems_of(body) == ("phase 'p1': inject_methods must be >= 0",)


@pytest.mark.parametrize("value", [None, 0, 3])
def test_squad_inject_methods_none_zero_or_n_passes(value: int | None) -> None:
    validate_body(squad(phases=(SquadPhase("p1", 0, inject_methods=value),)))


def test_squad_inject_methods_defaults_to_none() -> None:
    assert SquadPhase("p1", 0).inject_methods is None


def test_valid_squad_passes() -> None:
    validate_body(squad())


def test_v3_phase_citing_someone_no_seat_answers_to_is_an_orphan() -> None:
    seats = acervo.seats_from_roles(
        (SquadRole("lider", 0), SquadRole("vago", 1)), (SquadMember("a", "lider", 0),)
    )
    # A role (even a vacant one), a seated agent, ``all`` and ``synthesizer`` answer.
    assert acervo.orphan_participants(["lider", "vago", "a", "all", "synthesizer"], seats) == []
    assert acervo.orphan_participants(["lider", "saiu", " ", "fantasma"], seats) == [
        "fantasma",
        "saiu",
    ]


def test_slices_cannot_be_removed() -> None:
    body = DossierBody(slug="d", name="D", slices=(DossierSlice("a.md", "A", 0),))
    check_slices_kept(["a.md"], body)
    with pytest.raises(InvalidBodyError) as info:
        check_slices_kept(["a.md", "z.md", "b.md"], body)
    assert info.value.problems == ("slices cannot be removed; the body omits: 'b.md', 'z.md'",)


# ─────────────── canonical ───────────────


def test_agent_canonical_ignores_order_of_sorted_lists() -> None:
    a = agent(
        methods=(AgentMethodLink("y", 1), AgentMethodLink("x", 0), AgentMethodLink("a", 1)),
        dossiers=(
            AgentDossierLink("z", (AgentSliceLink("b.md"), AgentSliceLink("a.md"))),
            AgentDossierLink("c"),
        ),
    )
    b = agent(
        methods=(AgentMethodLink("x", 0), AgentMethodLink("a", 1), AgentMethodLink("y", 1)),
        dossiers=(
            AgentDossierLink("c"),
            AgentDossierLink("z", (AgentSliceLink("a.md"), AgentSliceLink("b.md"))),
        ),
    )
    assert same_content(a, b)
    assert content_hash(a) == content_hash(b)
    methods = canonical(a)["methods"]
    assert isinstance(methods, list)
    assert [m["method_slug"] for m in methods if isinstance(m, dict)] == ["x", "a", "y"]


def test_unsorted_lists_keep_their_order() -> None:
    assert not same_content(agent(tensions=("a", "b")), agent(tensions=("b", "a")))


def test_squad_canonical_sorts_seats_phases_and_the_seats_a_phase_convenes() -> None:
    a = squad()
    b = replace(
        a,
        seats=tuple(reversed(a.seats)),
        phases=tuple(
            replace(p, seat_ordinals=tuple(reversed(p.seat_ordinals))) for p in reversed(a.phases)
        ),
    )
    assert same_content(a, b)


def test_dossier_canonical_sorts_slices_by_ordinal_then_filename() -> None:
    s1, s2, s3 = (
        DossierSlice("b.md", "B", 0),
        DossierSlice("a.md", "A", 0),
        DossierSlice("c.md", "C", 1),
    )
    a = DossierBody(slug="d", name="D", slices=(s3, s1, s2))
    slices = canonical(a)["slices"]
    assert isinstance(slices, list)
    assert [s["filename"] for s in slices if isinstance(s, dict)] == ["a.md", "b.md", "c.md"]
    assert same_content(a, replace(a, slices=(s2, s1, s3)))


def test_execution_settings_are_part_of_the_content() -> None:
    method = MethodBody(slug="m", name="M", kind=MethodKind.RUBRIC)
    assert not same_content(method, replace(method, output_schema={"type": "object"}))
    assert not same_content(agent(), agent(max_tool_calls=3))
    phase = SquadPhase("p1", 0)
    assert not same_content(
        squad(phases=(phase,)), squad(phases=(replace(phase, completion_criteria="ok"),))
    )
    assert not same_content(
        squad(phases=(phase,)), squad(phases=(replace(phase, inject_methods=0),))
    )
    assert not same_content(
        squad(phases=(replace(phase, inject_methods=0),)),
        squad(phases=(replace(phase, inject_methods=2),)),
    )


def test_canonical_is_plain_json_and_hash_is_stable() -> None:
    body = squad(phases=(SquadPhase("p1", 0, hitl=HumanReview.ALWAYS, tasks={"lider": "x"}),))
    data = canonical(body)
    phases = data["phases"]
    assert isinstance(phases, list) and isinstance(phases[0], dict)
    assert phases[0]["hitl"] == "sempre"
    assert phases[0]["tasks"] == {"lider": "x"}
    assert content_hash(body) == content_hash(body)
    assert len(content_hash(body)) == 64


def test_different_kinds_are_never_the_same_content() -> None:
    assert not same_content(
        DossierBody(slug="x", name="X"), MethodBody(slug="x", name="X", kind=MethodKind.RUBRIC)
    )


# ─────────────── entities, scope, errors ───────────────


def test_kind_of_and_table() -> None:
    assert kind_of(agent()) is EntityKind.AGENT
    assert EntityKind.AGENT.table == "expert"
    assert EntityKind.SQUAD.table == "squad"
    assert kind_of(squad()) is EntityKind.SQUAD
    assert kind_of(DossierBody(slug="d", name="D")) is EntityKind.DOSSIER
    assert kind_of(MethodBody(slug="m", name="M", kind=MethodKind.RUBRIC)) is EntityKind.METHOD


def test_initial_inherited_values() -> None:
    assert InheritedValues.initial(EntityKind.SQUAD).origin == "panel"
    assert InheritedValues.initial(EntityKind.AGENT) == InheritedValues()


def test_slice_content_differs_treats_empty_as_absent() -> None:
    s = DossierSlice("a.md", "A", 0)
    assert not s.content_differs(replace(s, body=""))
    assert not s.content_differs(replace(s, sources=()))
    assert not s.content_differs(replace(s, description=""))
    assert s.content_differs(replace(s, body="x"))
    assert s.content_differs(replace(s, description="Resumo"))
    assert s.content_differs(replace(s, ordinal=1))
    assert s.content_differs(replace(s, slice="B"))


def test_scope() -> None:
    assert LibraryScope.shared().is_shared
    customer = LibraryScope.of_customer("t1")
    assert not customer.is_shared
    assert customer.sees(None) and customer.sees("t1") and not customer.sees("t2")
    assert LibraryScope.shared().sees(None) and not LibraryScope.shared().sees("t1")
    with pytest.raises(ValidationError):
        LibraryScope.of_customer("  ")


def test_error_hierarchy_and_messages() -> None:
    assert isinstance(SlugTakenError(EntityKind.AGENT, "x"), ConflictError)
    archived = SlugArchivedError(EntityKind.METHOD, "m")
    assert isinstance(archived, ConflictError) and "restore" in archived.message
    ref = InvalidReferenceError(["method 'x'", "dossier 'y'"])
    assert isinstance(ref, ValidationError) and isinstance(ref, InvalidBodyError)
    assert ref.missing == ("method 'x'", "dossier 'y'")
    assert "method 'x', dossier 'y'" in ref.message
    refs = [Reference(EntityKind.SQUAD, "s", "S")]
    in_use = InUseError(EntityKind.AGENT, "a", refs)
    assert isinstance(in_use, ConflictError) and in_use.references == tuple(refs)
