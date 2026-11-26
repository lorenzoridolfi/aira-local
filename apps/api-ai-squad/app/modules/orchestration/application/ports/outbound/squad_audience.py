"""Outbound port of the squad audience gate (AUD-10, D-10): may this caller START a run?"""

from typing import Protocol


class SquadAudienceGate(Protocol):
    async def can_run(self, slug: str, *, tenant_id: str, unscoped: bool) -> bool | None:
        """``None`` when there is no active, published squad ``slug`` (→ 404); else whether
        ``tenant_id`` is in its audience (``all_clients`` or a ``squad_tenant`` row).
        ``unscoped`` ("MJV sem cliente") may run every such squad. Reads of an existing run
        never call it (AUD-11)."""
        ...
