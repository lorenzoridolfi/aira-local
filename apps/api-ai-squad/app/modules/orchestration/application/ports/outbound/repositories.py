"""Persistence ports for the execution state: runs, steps, artifacts, human requests and the
new context brought to a session in course.

Writes happen inside an :class:`~.unit_of_work.OrchestrationUnitOfWork`; nothing is visible
to other units of work before ``commit()``.
"""

from collections.abc import Sequence
from datetime import datetime
from typing import Protocol

from app.modules.orchestration.domain.artifact import Artifact
from app.modules.orchestration.domain.human import HumanRequest
from app.modules.orchestration.domain.json_types import JsonObject
from app.modules.orchestration.domain.phase_version import PhaseVersion
from app.modules.orchestration.domain.run import Run, RunStatus
from app.modules.orchestration.domain.run_context import RunContext
from app.modules.orchestration.domain.step import RunStep, StepKind
from app.shared.application.pagination import Page, PageRequest
from app.shared.domain.ids import EntityId


class RunRepository(Protocol):
    async def add(self, run: Run) -> None:
        """Insert a new run. A duplicated ``client_request_id`` raises ``ConflictError``."""
        ...

    async def get(self, run_id: EntityId) -> Run | None: ...

    async def get_by_client_request_id(self, client_request_id: str) -> Run | None: ...

    async def find_active_by_client_request_prefix(self, prefix: str) -> Run | None:
        """The newest active run (``ACTIVE_STATUSES``) whose ``client_request_id`` starts with
        ``prefix`` (taken literally: ``%`` and ``_`` are not wildcards)."""
        ...

    async def save(self, run: Run, *, owner: str | None) -> None:
        """Persist ``run`` with optimistic locking and, for engine writes, fencing.

        The write only applies when the stored ``version`` equals ``run.version``; otherwise
        it raises ``ConcurrentModificationError``. When ``owner`` is given (writes made by the
        engine) the stored ``lease_owner`` must also equal it, else ``LeaseLostError``.
        ``owner=None`` is for API-side changes (cancel, human answer), which never hold a
        lease. On success ``run.version`` is incremented.

        Lease columns belong to :class:`~.lease.RunLeaseManager`: ``save`` never writes them,
        except that it clears them when the run leaves ``RUNNING`` for anything but ``PAUSED``
        or ``REWINDING`` (those keep the lease until the worker lets go, AD-2/AD-18).
        """
        ...

    async def list_for_tenant(
        self,
        *,
        tenant_id: str,
        page: PageRequest,
        status: RunStatus | None = None,
        workflow_key: str | None = None,
    ) -> Page[Run]:
        """Runs of ``tenant_id``, newest first."""
        ...

    async def list_queued_ids(self, *, limit: int) -> list[EntityId]:
        """Ids of ``QUEUED`` runs, oldest first (diagnostics; claiming goes by the lease)."""
        ...

    async def queue_positions(self, run_ids: Sequence[EntityId]) -> dict[EntityId, int]:
        """FILA-11: how many runs of its tenant are ahead of each ``QUEUED`` run of ``run_ids``.

        Ahead = the tenant's runs in progress (``IN_PROGRESS_STATUSES``) plus its
        ``QUEUED`` runs that arrived before (``created_at``, then ``id``). Runs that are not
        ``QUEUED`` (or do not exist) are left out of the result; read them as 0.
        """
        ...

    async def delete(self, run_id: EntityId) -> None:
        """Delete the run with everything that hangs from it: steps, artifacts, human requests
        and chat (``ON DELETE CASCADE``). ``NotFoundError`` when it does not exist (RT-04)."""
        ...


class RunStepRepository(Protocol):
    async def add(self, step: RunStep) -> None:
        """Insert a step. A duplicated ``(run_id, sequence)`` raises ``ConflictError``."""
        ...

    async def save(self, step: RunStep) -> None: ...

    async def get(self, step_id: EntityId) -> RunStep | None: ...

    async def get_by_idempotency_key(self, idempotency_key: str) -> RunStep | None: ...

    async def list_for_run(self, run_id: EntityId) -> list[RunStep]:
        """Every step of the run, ordered by ``sequence``."""
        ...

    async def page_for_run(self, run_id: EntityId, page: PageRequest) -> Page[RunStep]:
        """Steps of the run ordered by ``sequence``, paginated by cursor."""
        ...

    async def list_for_phase(
        self, run_id: EntityId, *, workflow_step_key: str, kind: StepKind | None = None
    ) -> list[RunStep]:
        """Steps of one phase (``workflow_step_key``) of the run, optionally of one ``kind``,
        ordered by ``sequence``. The ``graph`` engine uses it to resume a phase (LG-03)."""
        ...

    async def delete_for_phases(self, run_id: EntityId, keys: Sequence[str]) -> int:
        """Delete every step of the run whose ``workflow_step_key`` is in ``keys``, with their
        artifacts and gate requests (``ON DELETE CASCADE``); other phases stay. Returns how
        many steps went. Used by the rewind (AD-19), under the worker's lease."""
        ...


class ArtifactStore(Protocol):
    async def put(self, artifact: Artifact) -> None: ...

    async def get(self, artifact_id: EntityId) -> Artifact | None: ...


class HumanRequestRepository(Protocol):
    async def add(self, request: HumanRequest) -> None: ...

    async def save(self, request: HumanRequest) -> None: ...

    async def get(self, request_id: EntityId) -> HumanRequest | None: ...

    async def list_for_run(self, run_id: EntityId) -> list[HumanRequest]:
        """Requests of the run, oldest first."""
        ...

    async def get_open_for_run(self, run_id: EntityId) -> HumanRequest | None: ...


class RunContextRepository(Protocol):
    """``orch_run_context`` (AD-13): the card of new context and the user's choice."""

    async def add(self, context: RunContext) -> None: ...

    async def get_for_run(self, run_id: EntityId, context_id: EntityId) -> RunContext | None:
        """The context ``context_id`` of ``run_id``; ``None`` when absent or of another run."""
        ...

    async def save(self, context: RunContext) -> None:
        """Persist the context's state; ``NotFoundError`` when it does not exist."""
        ...

    async def list_accepted(self, run_id: EntityId, *, up_to_phase: int) -> list[RunContext]:
        """``ACCEPTED`` contexts of the run with ``since_phase <= up_to_phase``, in
        ``accepted_at`` order (AD-22). ``up_to_phase = len(phases)`` reads them all."""
        ...

    async def expire_open(self, run_id: EntityId, *, now: datetime) -> int:
        """Every ``PROPOSED`` context of the run becomes ``EXPIRED`` (AD-23); returns how many."""
        ...


class PhaseVersionRepository(Protocol):
    """``orch_phase_version`` (spec versao-da-fase-refeita): the superseded documents of the
    phases the user redid. The engine never reads them (VER-04)."""

    async def archive(
        self,
        run_id: EntityId,
        phase_key: str,
        content: JsonObject,
        *,
        created_at: datetime,
        superseded_at: datetime,
    ) -> int:
        """Store ``content`` as the next version of the phase (max + 1, starting at 1) and
        return its number (VER-01)."""
        ...

    async def counts(self, run_id: EntityId) -> dict[str, int]:
        """How many superseded versions each phase of the run has (VER-02); phases with none
        are absent."""
        ...

    async def list_for_phase(self, run_id: EntityId, phase_key: str) -> list[PhaseVersion]:
        """The superseded versions of the phase, newest first (VER-03)."""
        ...
