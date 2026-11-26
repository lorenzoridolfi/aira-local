"""Inbound ports (use cases) for runs. Every use case receives the authenticated
:class:`~app.shared.application.principal.Principal`; runs of another tenant are reported as
not found."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Protocol
from uuid import UUID

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.session_summary import SessionStatus, SessionSummary
from app.modules.orchestration.domain.step import RunStep
from app.shared.application.pagination import Page, PageRequest
from app.shared.application.principal import Principal
from app.shared.domain.ids import EntityId


@dataclass(frozen=True, slots=True)
class RunLimitsOverride:
    """Per-run overrides of the configured limits; ``None`` keeps the default."""

    max_steps: int | None = None
    max_total_tokens: int | None = None
    max_cost_usd: Decimal | None = None
    max_repeated_delegations: int | None = None


@dataclass(frozen=True, slots=True)
class StartRunCommand:
    workflow_key: str
    dossier_ids: tuple[int, ...]
    input: JsonObject
    limits: RunLimitsOverride | None = None
    idempotency_key: str | None = None


@dataclass(frozen=True, slots=True)
class StartRunResult:
    run_id: EntityId
    status: RunStatus
    created: bool
    """``False`` when an earlier run with the same idempotency key was returned."""


class StartRun(Protocol):
    async def execute(self, command: StartRunCommand, principal: Principal) -> StartRunResult: ...


@dataclass(frozen=True, slots=True)
class StartSessionCommand:
    """The web front's "create session" (``POST /squad/v1/session``, SRUN-01)."""

    squad: str
    challenge: str
    client_key: str | None = None
    attachment_ids: tuple[UUID, ...] = ()
    """Attachments of the client corpus the session uses first (RAG-02)."""


@dataclass(frozen=True, slots=True)
class StartSessionResult:
    run_id: EntityId
    status: SessionStatus
    reused: bool
    """``True`` when an ACTIVE run started with the same ``client_key`` was returned."""
    queue_position: int = 0
    """Runs of the tenant ahead of the session (``status`` ``queued``, FILA-11), else 0."""


class StartSession(Protocol):
    async def execute(
        self, command: StartSessionCommand, principal: Principal
    ) -> StartSessionResult: ...


@dataclass(frozen=True, slots=True)
class RunView:
    run: Run
    current_step_key: str | None
    open_human_request: HumanRequest | None


class GetRun(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> RunView: ...


@dataclass(frozen=True, slots=True)
class ListRunsQuery:
    page: PageRequest = field(default_factory=PageRequest)
    status: RunStatus | None = None
    workflow_key: str | None = None


class ListRuns(Protocol):
    async def execute(self, query: ListRunsQuery, principal: Principal) -> Page[Run]: ...


class ListRunSteps(Protocol):
    async def execute(
        self, run_id: EntityId, page: PageRequest, principal: Principal
    ) -> Page[RunStep]: ...


class GetArtifact(Protocol):
    async def execute(
        self, run_id: EntityId, artifact_id: EntityId, principal: Principal
    ) -> Artifact: ...


class CancelRun(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> Run: ...


class PauseRun(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> Run: ...


@dataclass(frozen=True, slots=True)
class UnpauseResult:
    """The resumed run (``RUNNING`` or ``QUEUED``) and, when queued, how many runs of its
    tenant are ahead of it (FILA-11; 0 otherwise)."""

    run: Run
    queue_position: int


class UnpauseRun(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> UnpauseResult: ...


class ListSessionSummaries(Protocol):
    async def execute(self, principal: Principal) -> Sequence[SessionSummary]: ...
