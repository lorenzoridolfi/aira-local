"""In-memory catalog: workflows and participants as the engine reads them (decisions D-2..D-4)."""

from dataclasses import dataclass
from datetime import UTC, datetime

from app.modules.orchestration.application.ports.outbound.catalog import (
    WorkflowVersionInfo,
)
from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.workflow import Workflow

DEFAULT_MAX_TOOL_CALLS = 3
DEFAULT_MAX_DELEGATIONS = 5


def _visible(owner: str | None, tenant_id: str) -> bool:
    return owner is None or owner == tenant_id


@dataclass
class _WorkflowEntry:
    workflow: Workflow
    tenant_id: str | None
    status: str
    created_at: datetime
    published_at: datetime | None

    def info(self) -> WorkflowVersionInfo:
        return WorkflowVersionInfo(
            workflow_id=self.workflow.id,
            key=self.workflow.key,
            version=self.workflow.version,
            name=self.workflow.name,
            status=self.status,
            is_active=self.workflow.is_active,
            created_at=self.created_at,
            published_at=self.published_at,
        )


class InMemoryWorkflowRepository:
    def __init__(self) -> None:
        self.entries: list[_WorkflowEntry] = []

    def add(
        self,
        workflow: Workflow,
        *,
        tenant_id: str | None = None,
        status: str = "published",
        created_at: datetime = datetime(2026, 1, 1, tzinfo=UTC),
    ) -> None:
        self.entries.append(
            _WorkflowEntry(
                workflow=workflow,
                tenant_id=tenant_id,
                status=status,
                created_at=created_at,
                published_at=created_at if status == "published" else None,
            )
        )

    def _owner_of(self, key: str, tenant_id: str) -> str | None:
        """The tenant's own workflow wins over the shared one with the same key."""
        owners = {e.tenant_id for e in self.entries if e.workflow.key == key}
        return tenant_id if tenant_id in owners else None

    def _versions(self, key: str, tenant_id: str) -> list[_WorkflowEntry]:
        owner = self._owner_of(key, tenant_id)
        return sorted(
            (e for e in self.entries if e.workflow.key == key and e.tenant_id == owner),
            key=lambda e: e.workflow.version,
        )

    async def get_active(self, key: str, *, tenant_id: str) -> Workflow | None:
        for entry in self._versions(key, tenant_id):
            if entry.workflow.is_active:
                return entry.workflow
        return None

    async def get_by_id(self, workflow_id: int, *, tenant_id: str) -> Workflow | None:
        for entry in self.entries:
            if entry.workflow.id == workflow_id and _visible(entry.tenant_id, tenant_id):
                return entry.workflow
        return None

    async def list_versions(self, key: str, *, tenant_id: str) -> list[WorkflowVersionInfo]:
        return [entry.info() for entry in self._versions(key, tenant_id)]


class InMemoryCatalogRepository:
    def __init__(self) -> None:
        self.participants: dict[tuple[str | None, str], Participant] = {}

    def add(self, participant: Participant, *, tenant_id: str | None = None) -> None:
        self.participants[(tenant_id, participant.key)] = participant

    async def get_participant(self, key: str, *, tenant_id: str) -> Participant | None:
        return self.participants.get((tenant_id, key)) or self.participants.get((None, key))

    async def list_participants(self, *, tenant_id: str) -> list[Participant]:
        visible: dict[str, Participant] = {}
        for (owner, key), participant in sorted(
            self.participants.items(), key=lambda item: item[0][0] is not None
        ):
            if _visible(owner, tenant_id):
                visible[key] = participant
        return sorted(visible.values(), key=lambda p: p.key)


@dataclass
class _Audience:
    all_clients: bool
    tenant_ids: frozenset[str]


class InMemorySquadAudienceGate:
    """``SquadAudienceGate`` (AUD-10, D-10) over the in-memory workflows.

    A squad whose audience was never set with :meth:`set` is open to every tenant, so tests
    that do not care about audiences keep running; :meth:`set` makes it behave like the SQL
    gate (``all_clients`` or associated; ``unscoped`` runs anything). A key unknown to the
    workflows and never set is ``None`` (no such squad).
    """

    def __init__(self, workflows: InMemoryWorkflowRepository) -> None:
        self._workflows = workflows
        self.audiences: dict[str, _Audience] = {}

    def set(
        self, slug: str, *, tenant_ids: tuple[str, ...] = (), all_clients: bool = False
    ) -> None:
        self.audiences[slug] = _Audience(all_clients, frozenset(tenant_ids))

    async def can_run(self, slug: str, *, tenant_id: str, unscoped: bool) -> bool | None:
        audience = self.audiences.get(slug)
        if audience is None:
            known = any(entry.workflow.key == slug for entry in self._workflows.entries)
            return True if known else None
        return unscoped or audience.all_clients or tenant_id in audience.tenant_ids
