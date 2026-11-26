"""Inbound ports of the squad audience (``/squad/catalog/audience``, AUD-05..07)."""

from collections.abc import Mapping, Sequence
from typing import Protocol

from app.modules.admin.domain.audience import SquadAudience
from app.shared.application.principal import Principal


class GetAudienceMap(Protocol):
    async def execute(self, principal: Principal) -> Mapping[str, SquadAudience]:
        """Every active squad's audience, by slug (any ``mjv-*`` role, AUD-07)."""
        ...


class ReplaceSquadAudience(Protocol):
    async def execute(
        self, slug: str, tenant_ids: Sequence[str], all_clients: bool, principal: Principal
    ) -> SquadAudience:
        """Replace the audience of an active squad (``mjv-admin``, AUD-05)."""
        ...


class SetSquadPersonalizar(Protocol):
    async def execute(self, slug: str, ligado: bool, principal: Principal) -> SquadAudience:
        """Turn the squad's ``personalizar`` on/off (``mjv-admin``, AUD-06)."""
        ...
