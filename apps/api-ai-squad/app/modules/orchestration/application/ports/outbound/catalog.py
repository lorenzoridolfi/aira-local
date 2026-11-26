"""Catalog ports: workflows, participants and methods stored in ``ai_crew``.

Every read takes the caller's ``tenant_id`` (decision D-4): the visible catalog is the shared
MJV collection (``tenant_id IS NULL``) plus the tenant's own entries, the tenant's winning when
both have the same key. Archived entries are never visible.
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from app.modules.orchestration.domain.catalog import Participant
from app.modules.orchestration.domain.workflow import Workflow


@dataclass(frozen=True, slots=True)
class WorkflowVersionInfo:
    """One version of a workflow, as listed in its history."""

    workflow_id: int
    key: str
    version: int
    name: str
    status: str
    is_active: bool
    created_at: datetime
    published_at: datetime | None


class WorkflowRepository(Protocol):
    async def get_active(self, key: str, *, tenant_id: str) -> Workflow | None:
        """The published version the workflow ``key`` currently points to."""
        ...

    async def get_by_id(self, workflow_id: int, *, tenant_id: str) -> Workflow | None:
        """A specific version by its id (``squad_version.id``), active or not."""
        ...

    async def list_versions(self, key: str, *, tenant_id: str) -> list[WorkflowVersionInfo]:
        """Every version of ``key``, oldest first."""
        ...


class CatalogRepository(Protocol):
    async def get_participant(self, key: str, *, tenant_id: str) -> Participant | None:
        """The current published version of participant ``key`` with its methods."""
        ...

    async def list_participants(self, *, tenant_id: str) -> list[Participant]: ...


class CatalogCacheInvalidator(Protocol):
    """Drops cached catalog reads after a write, so the next read sees the new version.

    Best effort: the cache has a TTL and is never the source of truth.
    """

    async def invalidate_workflow(self, key: str) -> None: ...

    async def invalidate_participant(self, key: str) -> None: ...
