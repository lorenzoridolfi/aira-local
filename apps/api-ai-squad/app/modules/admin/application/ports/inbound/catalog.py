"""Inbound ports of the library catalog (``GET /squad/v1/catalog/{agents,profiles,squads}``)."""

from typing import Protocol

from app.modules.admin.domain.catalog import ExpertCard, SquadCard
from app.shared.application.principal import Principal


class ListCatalogExperts(Protocol):
    async def execute(self, principal: Principal) -> list[ExpertCard]:
        """The agent cards visible to the caller's tenant (requires ``runs:read``)."""
        ...


class ListCatalogSquads(Protocol):
    async def execute(self, principal: Principal) -> list[SquadCard]:
        """The published squad cards visible to the caller's tenant (requires ``runs:read``)."""
        ...
