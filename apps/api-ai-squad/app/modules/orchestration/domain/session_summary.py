"""Session summary: one run as the web front's session history lists it (LIB-03).

The front's ``SquadSessionSummary`` (``apps/web/.../squad-engine.ts``) was born on the
legacy engine's ``crew.sessions``; the v4 answers the same shape from ``orch_run``. The
presentation rules live here, free of I/O:

* :func:`legacy_status` folds the :class:`~.run.RunStatus` into the words the front
  knows (``running | awaiting | done | error | interrupted | queued | paused``); ``queued`` also
  needs the run's position in its tenant's queue (FILA-10);
* :func:`challenge_from_input` picks the user's challenge out of the free-form run input.

A summary never carries the tenant, the raw input, the limits nor the usage of the run.
"""

from collections.abc import Mapping
from dataclasses import dataclass, replace
from datetime import datetime
from enum import StrEnum

from app.shared.domain.ids import EntityId

from .json_types import JsonValue
from .run import RunStatus, require_aware


class SessionStatus(StrEnum):
    """Status vocabulary of the front's session cards."""

    RUNNING = "running"
    AWAITING = "awaiting"
    DONE = "done"
    ERROR = "error"
    INTERRUPTED = "interrupted"
    QUEUED = "queued"
    PAUSED = "paused"


_LEGACY_STATUS: Mapping[RunStatus, SessionStatus] = {
    RunStatus.QUEUED: SessionStatus.RUNNING,
    RunStatus.RUNNING: SessionStatus.RUNNING,
    RunStatus.WAITING_HUMAN: SessionStatus.AWAITING,
    RunStatus.PAUSED: SessionStatus.PAUSED,
    RunStatus.REWINDING: SessionStatus.RUNNING,  # AD-21: the room shows it running
    RunStatus.COMPLETED: SessionStatus.DONE,
    RunStatus.FAILED: SessionStatus.ERROR,
    RunStatus.CANCELLED: SessionStatus.INTERRUPTED,
}

#: Input key that carries the user's challenge, as the legacy ``POST /squad/sessions`` named it.
CHALLENGE_KEY = "challenge"
#: Run input key of the session's attachments (client corpus, RAG-02): their ids, as text.
ATTACHMENTS_KEY = "attachments"
#: Run input key of the attachments' composed context (ANX-07/10): a fixed copy, taken at start.
CHALLENGE_CONTEXT_KEY = "challenge_context"


def legacy_status(status: RunStatus, queue_position: int = 0) -> SessionStatus:
    """The front's word for ``status``.

    A ``QUEUED`` run with runs of its tenant ahead (``queue_position > 0``) is ``queued``
    (FILA-10); with nobody ahead the worker is about to pick it up, so it is already shown as
    running, as before the queue (FILA-15).
    """
    if status is RunStatus.QUEUED and queue_position > 0:
        return SessionStatus.QUEUED
    return _LEGACY_STATUS[status]


def challenge_from_input(run_input: Mapping[str, JsonValue]) -> str:
    """The user's challenge carried by ``run_input``.

    [VERIFICAR] ``Run.input`` is free JSON and no starter of v4 runs fixes a key for the
    challenge yet (tests and examples use ``briefing``, ``pergunta``, ``tema``). Rule:
    ``input["challenge"]`` when it is a non-blank string; else the first non-blank string
    value in the mapping's iteration order (for a row read from ``jsonb`` that is the
    database's key order: shorter keys first); else ``""``. Values are stripped.
    """
    preferred = run_input.get(CHALLENGE_KEY)
    if isinstance(preferred, str) and preferred.strip():
        return preferred.strip()
    for value in run_input.values():
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


@dataclass(frozen=True, slots=True)
class SessionSummary:
    """One card of the session history.

    ``squad`` is the display name of the squad version the run executed; ``squad_slug`` is
    the identifier (the run's ``workflow_key``); ``recipe`` is the slug of the recipe the
    squad came from (``""`` when it has none). ``queue_position`` is how many runs of the
    tenant are ahead of a waiting run (FILA-11); 0 for every other run.
    """

    id: EntityId
    squad: str
    squad_slug: str
    recipe: str
    challenge: str
    status: SessionStatus
    created: datetime
    queue_position: int = 0

    def __post_init__(self) -> None:
        require_aware(self.created, "created")

    def queued_at(self, position: int) -> "SessionSummary":
        """This summary for a ``QUEUED`` run with ``position`` runs of its tenant ahead."""
        return replace(
            self,
            status=legacy_status(RunStatus.QUEUED, position),
            queue_position=position,
        )

    @classmethod
    def of_run(
        cls,
        *,
        run_id: EntityId,
        squad_name: str,
        workflow_key: str,
        recipe: str | None,
        run_input: Mapping[str, JsonValue],
        status: RunStatus,
        created_at: datetime,
    ) -> "SessionSummary":
        """Summary of a run from its stored fields and its executed squad version."""
        return cls(
            id=run_id,
            squad=squad_name,
            squad_slug=workflow_key,
            recipe=recipe or "",
            challenge=challenge_from_input(run_input),
            status=legacy_status(status),
            created=created_at,
        )
