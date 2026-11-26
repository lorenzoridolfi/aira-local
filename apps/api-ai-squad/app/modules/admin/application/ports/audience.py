"""Outbound port of the squad audience (AUD-05..07): ``squad.all_clients``/``personalizar`` and
the N:N ``squad_tenant``.

Every method acts on ACTIVE squads only (``archived_at IS NULL``) and runs in its own
transaction; ``None`` means there is no active squad with that slug (→ 404).
"""

from collections.abc import Mapping
from typing import Protocol

from app.modules.admin.domain.audience import SquadAudience


class SquadAudienceRepository(Protocol):
    async def map(self) -> Mapping[str, SquadAudience]:
        """The audience of every active squad, by slug (an Interno squad included)."""
        ...

    async def get(self, slug: str) -> SquadAudience | None: ...

    async def replace(
        self, slug: str, *, tenant_ids: frozenset[str], all_clients: bool, by: str
    ) -> SquadAudience | None:
        """Swap the whole audience in one transaction (the list and ``all_clients``);
        ``personalizar`` is untouched. Rows kept keep their ``created_at``/``created_by``."""
        ...

    async def set_personalizar(self, slug: str, *, ligado: bool) -> SquadAudience | None: ...
