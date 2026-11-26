import pytest

from app.modules.orchestration.domain.catalog import (
    DEFAULT_OUTPUT_SCHEMA,
    Method,
    Participant,
)
from app.modules.orchestration.domain.workflow import (
    HumanReview,
    MethodRef,
    Workflow,
    WorkflowStep,
)
from app.shared.domain.errors import NotFoundError, ValidationError

ANALYST_SUMMARY = MethodRef(participant_key="analista", method_key="resumir")
CRITIC_REVIEW = MethodRef(participant_key="critico", method_key="revisar")


def make_step(ordinal: int = 0, key: str = "descoberta", **overrides: object) -> WorkflowStep:
    values: dict[str, object] = {
        "ordinal": ordinal,
        "key": key,
        "goal": "Entender o problema",
        "allowed_methods": frozenset({ANALYST_SUMMARY}),
        "completion_criteria": "Problema descrito",
        "max_delegations": 3,
    }
    values.update(overrides)
    return WorkflowStep(**values)  # type: ignore[arg-type]


def make_workflow(*steps: WorkflowStep) -> Workflow:
    return Workflow(
        id=10,
        key="squad-exemplo",
        version=2,
        name="Squad de exemplo",
        steps=steps or (make_step(0, "descoberta"), make_step(1, "sintese")),
        is_active=True,
    )


def test_method_ref_is_hashable_and_readable() -> None:
    assert MethodRef("analista", "resumir") == ANALYST_SUMMARY
    assert len({ANALYST_SUMMARY, MethodRef("analista", "resumir")}) == 1
    assert str(ANALYST_SUMMARY) == "analista.resumir"


def test_step_allows_only_listed_pairs() -> None:
    step = make_step()

    assert step.allows(ANALYST_SUMMARY)
    assert not step.allows(CRITIC_REVIEW)
    assert not step.allows(MethodRef("analista", "revisar"))


def test_step_rejects_negative_delegations() -> None:
    with pytest.raises(ValidationError, match="max_delegations"):
        make_step(max_delegations=-1)


def test_step_rejects_blank_key() -> None:
    with pytest.raises(ValidationError, match="key"):
        make_step(key=" ")


def test_workflow_requires_steps() -> None:
    with pytest.raises(ValidationError, match="at least one step"):
        Workflow(id=1, key="k", version=1, name="n", steps=(), is_active=True)


def test_workflow_orders_steps_by_ordinal() -> None:
    workflow = make_workflow(make_step(5, "b"), make_step(2, "a"))

    assert [s.key for s in workflow.steps] == ["a", "b"]
    assert workflow.step_count == 2


def test_workflow_rejects_duplicated_step_keys() -> None:
    with pytest.raises(ValidationError, match="duplicated"):
        make_workflow(make_step(0, "a"), make_step(1, "a"))


def test_workflow_rejects_duplicated_ordinals() -> None:
    with pytest.raises(ValidationError, match="duplicated"):
        make_workflow(make_step(0, "a"), make_step(0, "b"))


def test_step_at_index() -> None:
    workflow = make_workflow()

    assert workflow.step_at(1).key == "sintese"
    with pytest.raises(ValidationError, match="out of range"):
        workflow.step_at(2)


def test_steps_without_methods_are_reported() -> None:
    empty = make_step(1, "vazia", allowed_methods=frozenset())
    workflow = make_workflow(make_step(0, "a"), empty)

    assert workflow.steps_without_methods() == ("vazia",)


def test_all_method_refs() -> None:
    workflow = make_workflow(
        make_step(0, "a"), make_step(1, "b", allowed_methods=frozenset({CRITIC_REVIEW}))
    )

    assert workflow.all_method_refs() == frozenset({ANALYST_SUMMARY, CRITIC_REVIEW})


def make_method(key: str = "resumir", **overrides: object) -> Method:
    values: dict[str, object] = {
        "id": 7,
        "key": key,
        "name": "Resumir",
        "description": "Resume o material",
        "instructions": "Faça um resumo",
        "output_schema": DEFAULT_OUTPUT_SCHEMA,
        "uses_dossier": True,
    }
    values.update(overrides)
    return Method(**values)  # type: ignore[arg-type]


def make_participant(**overrides: object) -> Participant:
    values: dict[str, object] = {
        "id": 3,
        "key": "analista",
        "version": 4,
        "name": "Analista",
        "description": "Analisa",
        "system_prompt": "Você é um analista.",
        "max_tool_calls": 3,
        "methods": (make_method(),),
    }
    values.update(overrides)
    return Participant(**values)  # type: ignore[arg-type]


def test_participant_finds_method() -> None:
    participant = make_participant()

    assert participant.method("resumir").id == 7
    assert participant.has_method("resumir")
    assert not participant.has_method("revisar")
    with pytest.raises(NotFoundError, match="revisar"):
        participant.method("revisar")


def test_participant_rejects_duplicated_methods() -> None:
    with pytest.raises(ValidationError, match="duplicated"):
        make_participant(methods=(make_method(), make_method(id=8)))


def test_participant_rejects_negative_tool_calls() -> None:
    with pytest.raises(ValidationError, match="max_tool_calls"):
        make_participant(max_tool_calls=-1)


def test_method_requires_object_schema() -> None:
    with pytest.raises(ValidationError, match="output_schema"):
        make_method(output_schema={"type": "string"})


def test_default_output_schema_is_strict_compatible() -> None:
    assert DEFAULT_OUTPUT_SCHEMA["type"] == "object"
    assert DEFAULT_OUTPUT_SCHEMA["additionalProperties"] is False
    assert DEFAULT_OUTPUT_SCHEMA["required"] == ["text"]


# --- name, role guidance and human review (MAP-2, MAP-4) -----------------------------------


def test_step_name_falls_back_to_key_and_review_defaults_to_never() -> None:
    step = make_step(key="descoberta")

    assert step.name == "descoberta"
    assert step.human_review is HumanReview.NEVER
    assert dict(step.role_guidance) == {}
    assert step.orchestrator_guidance is None


def test_step_keeps_name_guidance_and_review_signal() -> None:
    step = make_step(
        name=" Descoberta do problema ",
        role_guidance={"orchestrator": " conduza ", "analista": "foque em dados", "x": "  "},
        human_review="sempre",
    )

    assert step.name == "Descoberta do problema"
    assert step.human_review is HumanReview.ALWAYS
    assert step.orchestrator_guidance == "conduza"
    assert step.guidance_for("analista") == "foque em dados"
    assert step.guidance_for("x") is None  # blank guidance is dropped
    assert step.guidance_for("orchestrator") is None  # never handed to a participant


def test_step_guidance_is_read_only() -> None:
    step = make_step(role_guidance={"analista": "a"})

    with pytest.raises(TypeError):
        step.role_guidance["analista"] = "b"  # type: ignore[index]


def test_step_rejects_unknown_human_review() -> None:
    with pytest.raises(ValidationError, match="human_review"):
        make_step(human_review="talvez")


def test_step_with_guidance_is_still_hashable() -> None:
    step = make_step(role_guidance={"analista": "a"})

    assert hash(step) == hash(make_step(role_guidance={"analista": "outra"}))


def test_step_keeps_the_raw_gate_trimmed() -> None:
    # HITL-07: the kind of the session gate comes from the raw ``squad_phase.gate``.
    assert make_step(gate=" framing ").gate == "framing"
    assert make_step(gate="  ").gate is None
    assert make_step().gate is None
