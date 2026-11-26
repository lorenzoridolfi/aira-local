"""Unit of work of the orchestration module."""

from typing import Protocol

from app.shared.application.unit_of_work import UnitOfWork

from .chat import ChatRepository
from .repositories import (
    ArtifactStore,
    HumanRequestRepository,
    PhaseVersionRepository,
    RunContextRepository,
    RunRepository,
    RunStepRepository,
)


class OrchestrationUnitOfWork(UnitOfWork, Protocol):
    """Repositories are read-only members so adapters may expose their concrete types."""

    @property
    def runs(self) -> RunRepository: ...

    @property
    def steps(self) -> RunStepRepository: ...

    @property
    def artifacts(self) -> ArtifactStore: ...

    @property
    def human_requests(self) -> HumanRequestRepository: ...

    @property
    def chats(self) -> ChatRepository: ...

    @property
    def contexts(self) -> RunContextRepository: ...

    @property
    def phase_versions(self) -> PhaseVersionRepository: ...
