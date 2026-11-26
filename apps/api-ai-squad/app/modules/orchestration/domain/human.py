"""``HumanRequest``: a question the orchestrator asked a human (``REQUEST_HUMAN``)."""

from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from app.shared.domain.errors import InvalidTransitionError, ValidationError
from app.shared.domain.ids import EntityId

from .run import require_aware

#: The answer of a session gate approved without a text (``HumanRequest.answer_with`` needs
#: one); never shown to the model (HITL-05, DD-4).
GATE_APPROVED = "Aprovado sem ajuste."
#: The gate kinds the canvas renders; any other ``squad_phase.gate`` is a generic review.
GATE_KINDS = frozenset({"framing", "winner"})
GATE_REVIEW = "review"


def gate_kind(gate: str | None) -> str:
    """The ``kind`` of the session gate frame (HITL-07)."""
    return gate if gate in GATE_KINDS else GATE_REVIEW


def gate_question(phase_name: str) -> str:
    """The text of the human request the engine opens when a phase pauses."""
    return f"Revise a fase {phase_name} antes de seguir."


def compose_gate_answer(*, adjustment: str | None, winner: str | None) -> str:
    """The stored answer of a gate (legacy v1 ``approve_gate``): the confirmed winner, then the
    adjustment; :data:`GATE_APPROVED` when both are blank."""
    parts: list[str] = []
    if winner and winner.strip():
        parts.append(f"Vencedora confirmada pelo facilitador: {winner.strip()}.")
    if adjustment and adjustment.strip():
        parts.append(adjustment.strip())
    return "\n".join(parts) or GATE_APPROVED


def gate_adjustment(answer: str | None) -> str | None:
    """What a gate answer adds to the prior: ``None`` for a plain approval."""
    text = (answer or "").strip()
    return None if not text or text == GATE_APPROVED else text


class HumanRequestStatus(StrEnum):
    OPEN = "OPEN"
    ANSWERED = "ANSWERED"
    CANCELLED = "CANCELLED"


@dataclass(slots=True)
class HumanRequest:
    id: EntityId
    run_id: EntityId
    step_id: EntityId
    question: str
    status: HumanRequestStatus
    created_at: datetime
    answer: str | None = None
    answered_by: str | None = None
    answered_at: datetime | None = None

    @classmethod
    def open(
        cls,
        *,
        request_id: EntityId,
        run_id: EntityId,
        step_id: EntityId,
        question: str,
        now: datetime,
    ) -> "HumanRequest":
        require_aware(now, "now")
        if not question.strip():
            raise ValidationError("human request question must not be blank")
        return cls(
            id=request_id,
            run_id=run_id,
            step_id=step_id,
            question=question,
            status=HumanRequestStatus.OPEN,
            created_at=now,
        )

    def answer_with(self, answer: str, *, answered_by: str, now: datetime) -> None:
        self._expect_open("answer")
        require_aware(now, "now")
        if not answer.strip():
            raise ValidationError("answer must not be blank")
        self.answer = answer
        self.answered_by = answered_by
        self.answered_at = now
        self.status = HumanRequestStatus.ANSWERED

    def cancel(self) -> None:
        """Close an open request because its run was cancelled."""
        self._expect_open("cancel")
        self.status = HumanRequestStatus.CANCELLED

    def _expect_open(self, action: str) -> None:
        if self.status is not HumanRequestStatus.OPEN:
            raise InvalidTransitionError(
                f"cannot {action} human request {self.id}: status is {self.status}"
            )
