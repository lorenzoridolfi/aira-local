"""Business errors specific to the orchestration module."""

from app.shared.domain.errors import ForbiddenError, ValidationError


class InvalidDecisionError(ValidationError):
    """The orchestrator's decision breaks a rule.

    ``message`` is written to be sent back to the LLM on the retry, so it states what was
    wrong and what is allowed.
    """

    code = "invalid_decision"


class SquadUnavailableError(ForbiddenError):
    """The squad exists but is not in the audience of the caller's tenant (AUD-10, D-10)."""

    code = "squad_indisponivel_para_o_cliente"
