import pytest

from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.errors import InvalidDecisionError
from app.modules.orchestration.domain.services.decision_validator import DecisionValidator
from app.modules.orchestration.domain.workflow import MethodRef, WorkflowStep
from app.shared.domain.errors import ValidationError

STEP = WorkflowStep(
    ordinal=0,
    key="descoberta",
    goal="Entender",
    allowed_methods=frozenset({MethodRef("analista", "resumir"), MethodRef("critico", "revisar")}),
    completion_criteria="ok",
    max_delegations=2,
)
RUN_DOSSIERS = (1, 2)
validator = DecisionValidator()


def delegate(**overrides: object) -> OrchestratorDecision:
    values: dict[str, object] = {
        "action": DecisionAction.DELEGATE,
        "participant_key": "analista",
        "method_key": "resumir",
        "instructions": "Resuma",
        "dossier_ids": (1,),
        "rationale": "r",
    }
    values.update(overrides)
    return OrchestratorDecision(**values)  # type: ignore[arg-type]


def check(decision: OrchestratorDecision, delegations_used: int = 0) -> None:
    validator.validate(
        decision, step=STEP, run_dossier_ids=RUN_DOSSIERS, delegations_used=delegations_used
    )


def test_invalid_decision_is_a_validation_error() -> None:
    assert issubclass(InvalidDecisionError, ValidationError)
    assert InvalidDecisionError.code == "invalid_decision"


def test_valid_delegation_passes() -> None:
    check(delegate())
    check(delegate(participant_key="critico", method_key="revisar", dossier_ids=()))


@pytest.mark.parametrize(
    ("participant", "method"),
    [("intruso", "resumir"), ("analista", "revisar"), ("analista", "inexistente")],
)
def test_delegation_outside_step_catalog_is_rejected(participant: str, method: str) -> None:
    with pytest.raises(InvalidDecisionError) as info:
        check(delegate(participant_key=participant, method_key=method))

    message = info.value.message
    assert f"{participant}.{method}" in message
    assert "analista.resumir" in message
    assert "critico.revisar" in message


def test_dossiers_must_be_subset_of_run() -> None:
    with pytest.raises(InvalidDecisionError, match="3"):
        check(delegate(dossier_ids=(1, 3)))


@pytest.mark.parametrize("field", ["participant_key", "method_key", "instructions"])
@pytest.mark.parametrize("value", [None, "", "   "])
def test_delegation_requires_fields(field: str, value: str | None) -> None:
    with pytest.raises(InvalidDecisionError, match=field):
        check(delegate(**{field: value}))


def test_exhausted_delegations_reject_delegate() -> None:
    with pytest.raises(InvalidDecisionError) as info:
        check(delegate(), delegations_used=2)

    message = info.value.message
    for action in ("ADVANCE_STEP", "REQUEST_HUMAN", "FINISH"):
        assert action in message


@pytest.mark.parametrize("action", [DecisionAction.ADVANCE_STEP, DecisionAction.FINISH])
@pytest.mark.parametrize("used", [0, 2, 5])
def test_advance_and_finish_always_valid(action: DecisionAction, used: int) -> None:
    check(OrchestratorDecision(action=action, rationale="r"), delegations_used=used)


@pytest.mark.parametrize("used", [0, 2])
def test_request_human_needs_question(used: int) -> None:
    check(
        OrchestratorDecision(action=DecisionAction.REQUEST_HUMAN, instructions="Qual o prazo?"),
        delegations_used=used,
    )
    with pytest.raises(InvalidDecisionError, match="instructions"):
        check(OrchestratorDecision(action=DecisionAction.REQUEST_HUMAN, instructions=" "))


def test_zero_max_delegations_rejects_any_delegate() -> None:
    step = WorkflowStep(
        ordinal=0,
        key="s",
        goal="g",
        allowed_methods=frozenset({MethodRef("analista", "resumir")}),
        completion_criteria="c",
        max_delegations=0,
    )

    with pytest.raises(InvalidDecisionError):
        validator.validate(delegate(), step=step, run_dossier_ids=(1,), delegations_used=0)
