"""Inbound ports of the canvas' session actions (wave 2, RT-01..RT-05).

Each one answers the contract of a legacy route the web front calls: the chat about a session,
the dossier slice behind a source chip, renaming, deleting and rerunning a session. A session
of another tenant is ``NotFoundError``, never a 403 (its existence must not leak).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.modules.orchestration.domain.chat import ChatMessage, ChatReply
from app.modules.orchestration.domain.run import Run
from app.modules.orchestration.domain.run_context import ContextChoice
from app.modules.orchestration.domain.session_summary import SessionStatus
from app.shared.application.principal import Principal
from app.shared.domain.ids import EntityId


@dataclass(frozen=True, slots=True)
class KnowledgeSlice:
    """A dossier slice as the reader sees it (legacy ``GET /squad/v2/knowledge/...``)."""

    ref: str
    dossie: str
    arquivo: str
    titulo: str
    markdown: str


@dataclass(frozen=True, slots=True)
class RerunResult:
    run_id: EntityId
    status: SessionStatus
    resumed_from_phases: int
    """How many phases were already done and are not executed again (legacy: a count)."""
    queue_position: int = 0
    """Runs of the tenant ahead of the session (``status`` ``queued``, FILA-11), else 0."""


class AskSessionChat(Protocol):
    async def execute(self, run_id: EntityId, question: str, principal: Principal) -> ChatReply:
        """What the chat did with ``question`` (AD-15): the answer of a question, the card of
        new context, or new context accepted from phase 1; stored once answered."""
        ...


@dataclass(frozen=True, slots=True)
class ContextChoiceCommand:
    """The user's option on a card (AD-16). ``from_phase`` is 1-based and only read (and
    required) for :attr:`ContextChoice.REDO`."""

    context_id: EntityId
    choice: ContextChoice
    from_phase: int | None = None


@dataclass(frozen=True, slots=True)
class ContextChoiceResult:
    """The run after the choice and what the chat confirmed (CTX-12). ``from_phase`` is the
    1-based first phase that reads the context and ``phase_key`` its key; both ``None`` when
    only the deliverable reads it."""

    run: Run
    choice: ContextChoice
    from_phase: int | None
    phase_key: str | None
    message: str


class ChooseContext(Protocol):
    async def execute(
        self, run_id: EntityId, command: ContextChoiceCommand, principal: Principal
    ) -> ContextChoiceResult: ...


class GetSessionChat(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> list[ChatMessage]: ...


@dataclass(frozen=True, slots=True)
class PhaseDocumentVersion:
    """One version of a phase's document (spec versao-da-fase-refeita, VER-03)."""

    version: int
    text: str
    created_at: datetime
    #: ``None`` on the current version.
    superseded_at: datetime | None


class ListPhaseVersions(Protocol):
    async def execute(
        self, run_id: EntityId, phase_key: str, principal: Principal
    ) -> list[PhaseDocumentVersion]: ...


class GetKnowledgeSlice(Protocol):
    async def execute(
        self, dossier_slug: str, filename: str, principal: Principal
    ) -> KnowledgeSlice: ...


class RenameSession(Protocol):
    async def execute(self, run_id: EntityId, challenge: str, principal: Principal) -> str:
        """The challenge as stored (stripped)."""
        ...


class DeleteSession(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> None: ...


class RerunSession(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> RerunResult: ...


@dataclass(frozen=True, slots=True)
class ApproveGateCommand:
    """The user's answer to the session gate (legacy v1 ``ApproveGate``): both optional."""

    run_id: EntityId
    adjustment: str | None = None
    winner: str | None = None


class ApproveSessionGate(Protocol):
    async def execute(self, command: ApproveGateCommand, principal: Principal) -> SessionStatus:
        """Answer the open gate and requeue the run (HITL-09); the session status after it."""
        ...


class ExportLlmUsageReport(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> tuple[str, str]:
        """``(filename, markdown)`` of the session's LLM usage report for the client (EX-01):
        ``mjv-admin`` only (403), a session of another tenant or without recorded calls is a
        404, and no model/deployment appears in it (EX-04)."""
        ...
