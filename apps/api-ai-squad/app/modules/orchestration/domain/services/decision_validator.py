"""``DecisionValidator``: the code-side check of every orchestrator decision (ENG-03, ENG-05).

"The LLM decides, the code controls": a ``DELEGATE`` is only executed when its participant +
method pair is in the current step's ``allowed_methods``, its dossiers belong to the run and
the step still has delegations left. Once they are exhausted only ``ADVANCE_STEP``,
``REQUEST_HUMAN`` and ``FINISH`` are valid.
"""

from collections.abc import Collection

from app.modules.orchestration.domain.decision import DecisionAction, OrchestratorDecision
from app.modules.orchestration.domain.errors import InvalidDecisionError
from app.modules.orchestration.domain.workflow import WorkflowStep

_NON_DELEGATING = ", ".join(
    a.value
    for a in (DecisionAction.ADVANCE_STEP, DecisionAction.REQUEST_HUMAN, DecisionAction.FINISH)
)


def _blank(value: str | None) -> bool:
    return value is None or not value.strip()


class DecisionValidator:
    def validate(
        self,
        decision: OrchestratorDecision,
        *,
        step: WorkflowStep,
        run_dossier_ids: Collection[int],
        delegations_used: int,
    ) -> None:
        """Raise :class:`InvalidDecisionError` when ``decision`` cannot be applied."""
        match decision.action:
            case DecisionAction.DELEGATE:
                self._validate_delegation(decision, step, run_dossier_ids, delegations_used)
            case DecisionAction.REQUEST_HUMAN:
                if _blank(decision.instructions):
                    raise InvalidDecisionError(
                        "REQUEST_HUMAN requires the question for the human in 'instructions'."
                    )
            case DecisionAction.ADVANCE_STEP | DecisionAction.FINISH:
                return

    def _validate_delegation(
        self,
        decision: OrchestratorDecision,
        step: WorkflowStep,
        run_dossier_ids: Collection[int],
        delegations_used: int,
    ) -> None:
        missing = [
            name
            for name, value in (
                ("participant_key", decision.participant_key),
                ("method_key", decision.method_key),
                ("instructions", decision.instructions),
            )
            if _blank(value)
        ]
        if missing:
            raise InvalidDecisionError(f"DELEGATE requires non-empty: {', '.join(missing)}.")

        if delegations_used >= step.max_delegations:
            raise InvalidDecisionError(
                f"Step '{step.key}' has no delegations left "
                f"({delegations_used}/{step.max_delegations}). "
                f"Valid actions now: {_NON_DELEGATING}."
            )

        ref = decision.method_ref
        if ref is None or not step.allows(ref):
            allowed = ", ".join(str(r) for r in sorted(step.allowed_methods)) or "none"
            raise InvalidDecisionError(
                f"'{decision.participant_key}.{decision.method_key}' is not allowed in step "
                f"'{step.key}'. Allowed participant.method pairs: {allowed}."
            )

        foreign = sorted(set(decision.dossier_ids) - set(run_dossier_ids))
        if foreign:
            raise InvalidDecisionError(
                f"Dossiers {foreign} do not belong to this run. "
                f"Use only: {sorted(run_dossier_ids)}."
            )
