"""Inbound ports of the Studio participant list (``GET /squad/v1/participants[/groups]``)."""

from typing import Protocol

from app.modules.admin.domain.participants import (
    Participant,
    ParticipantFilter,
    PersonaGroupCount,
    ReadScope,
)
from app.shared.application.pagination import Page, PageRequest


class ListParticipants(Protocol):
    async def execute(
        self, scope: ReadScope, filters: ParticipantFilter, page: PageRequest
    ) -> Page[Participant]:
        """One keyset page of the agents and personas visible in ``scope`` matching
        ``filters``, in list order; an invalid cursor is a ``ValidationError``."""
        ...


class ListParticipantGroups(Protocol):
    async def execute(self, scope: ReadScope) -> list[PersonaGroupCount]:
        """The persona groups of ``scope`` with their persona count (no paging)."""
        ...
