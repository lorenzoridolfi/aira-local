"""Outbound port of the library catalog (``GET /squad/v1/catalog/*``): card rows of a tenant.

Scope of agents (D-2): the shared library (``tenant_id IS NULL``) plus the tenant's own items;
when the tenant has a copy of a shared slug, only the tenant's copy is returned. Squads have no
library: the audience decides (squad audience D-10, AUD-08). Archived identities are out. Each
item is in its current version — the published one its pointer names, else the highest
``version`` (the same rule as ``GET /squad/v1/agents``).

Never returned: an agent version's ``model``/``persona``, a squad version's ``context``/
``posture``/``quality_gate_*`` (prompt text, never sent to the client).
"""

from collections.abc import Sequence
from typing import Protocol

from app.modules.admin.domain.catalog import ExpertRow, SquadRow


class CatalogCardReader(Protocol):
    async def experts(self, tenant_id: str) -> Sequence[ExpertRow]:
        """Every visible agent ordered by ``lower(name)``, ``slug``, with its methods in the
        ``expert_method`` order (archived methods out, each in its current version). Badge
        columns (``avatar_url``/``group_label``/``traits``) are null/empty where the database
        does not have them (MAP-5)."""
        ...

    async def squads(self, tenant_id: str, *, unscoped: bool = False) -> Sequence[SquadRow]:
        """PUBLISHED squads (``published_version_id`` set) in the tenant's audience
        (``all_clients`` or associated, D-10; every one when ``unscoped``), each read in its
        published version, ordered by ``lower(name)``, ``slug``. Members follow
        ``squad_expert.ordinal``; a member whose agent is archived or out of the scope comes
        with ``available=False``."""
        ...
