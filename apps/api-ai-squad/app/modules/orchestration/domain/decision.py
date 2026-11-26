"""The orchestrator's decision for one turn (value object, FONTE §5)."""

import hashlib
from dataclasses import dataclass, field
from enum import StrEnum

from .workflow import MethodRef


class DecisionAction(StrEnum):
    DELEGATE = "DELEGATE"
    ADVANCE_STEP = "ADVANCE_STEP"
    REQUEST_HUMAN = "REQUEST_HUMAN"
    FINISH = "FINISH"


@dataclass(frozen=True, slots=True)
class OrchestratorDecision:
    """What the orchestrator wants to do next.

    For ``REQUEST_HUMAN`` the question for the human travels in ``instructions``: the
    specification lists no separate field for it.
    """

    action: DecisionAction
    rationale: str = ""
    participant_key: str | None = None
    method_key: str | None = None
    instructions: str | None = None
    dossier_ids: tuple[int, ...] = field(default=())

    @property
    def method_ref(self) -> MethodRef | None:
        if self.participant_key is None or self.method_key is None:
            return None
        return MethodRef(self.participant_key, self.method_key)

    def delegation_hash(self) -> str:
        """Stable fingerprint of participant + method + instructions, used for loop detection.

        Instructions are compared after trimming and collapsing whitespace and case, so a
        cosmetic rewording of spacing does not escape detection.
        """
        normalized = " ".join((self.instructions or "").split()).casefold()
        payload = "\x1f".join((self.participant_key or "", self.method_key or "", normalized))
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()
