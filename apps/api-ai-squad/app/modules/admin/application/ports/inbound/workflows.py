"""Inbound ports of the ``workflows`` resource: the version lifecycle of a squad (A-5).

The squad content is edited through the squads CRUD; here a version is listed, inspected as
the engine will run it, published (draft → published) or activated (point back to an already
published version).
"""

from dataclasses import dataclass
from typing import Protocol

from app.modules.admin.application.ports.integrations import ExecutableWorkflow
from app.modules.admin.application.ports.library import WorkflowVersionInfo
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal


@dataclass(frozen=True, slots=True)
class WorkflowDetails:
    key: str
    active: WorkflowVersionInfo | None
    versions: tuple[WorkflowVersionInfo, ...]


@dataclass(frozen=True, slots=True)
class WorkflowVersionDetails:
    """One version and its executable view; ``executable`` is ``None`` when the engine
    cannot run it (e.g. a squad with no step the engine can project)."""

    key: str
    info: WorkflowVersionInfo
    executable: ExecutableWorkflow | None


class GetWorkflow(Protocol):
    async def execute(
        self, key: str, principal: Principal, scope: LibraryScope
    ) -> WorkflowDetails: ...


class GetWorkflowVersion(Protocol):
    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionDetails: ...


class PublishWorkflowVersion(Protocol):
    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo: ...


class ActivateWorkflowVersion(Protocol):
    async def execute(
        self, key: str, version: int, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo: ...


class UnpublishWorkflow(Protocol):
    async def execute(
        self, key: str, principal: Principal, scope: LibraryScope
    ) -> WorkflowVersionInfo: ...
