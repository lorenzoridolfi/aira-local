"""In-memory ``CatalogCardReader``: what the SQL adapter does, over plain lists.

Each stored row carries its identity's ``tenant_id`` (``None`` = shared library) and whether
it is archived. Archived rows are out; for agents, shared plus tenant, the tenant's copy wins on
slug. A squad has no library (squad audience D-8): its row carries the audience instead
(``tenant_ids``/``all_clients``); it is listed when published and in the tenant's audience, or
always for ``unscoped`` (D-10, AUD-08). Order is ``(lower(name), slug)``.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field

from app.modules.admin.domain.catalog import (
    ExpertRow,
    SquadRow,
)


@dataclass(frozen=True, slots=True)
class Stored[R: (ExpertRow, SquadRow)]:
    row: R
    tenant_id: str | None = None
    archived: bool = False
    # squads only: the audience (D-10)
    tenant_ids: tuple[str, ...] = ()
    all_clients: bool = False


def _visible[R: (ExpertRow, SquadRow)](items: list[Stored[R]], tenant_id: str) -> list[R]:
    by_slug: dict[str, Stored[R]] = {}
    for item in items:
        if item.archived or item.tenant_id not in (None, tenant_id):
            continue
        current = by_slug.get(item.row.slug)
        if current is None or (current.tenant_id is None and item.tenant_id is not None):
            by_slug[item.row.slug] = item
    return sorted((i.row for i in by_slug.values()), key=lambda r: (r.name.lower(), r.slug))


@dataclass
class InMemoryCatalogCardReader:
    expert_rows: list[Stored[ExpertRow]] = field(default_factory=list)
    squad_rows: list[Stored[SquadRow]] = field(default_factory=list)
    calls: list[tuple[str, str]] = field(default_factory=list)

    async def experts(self, tenant_id: str) -> Sequence[ExpertRow]:
        self.calls.append(("experts", tenant_id))
        return _visible(self.expert_rows, tenant_id)

    async def squads(self, tenant_id: str, *, unscoped: bool = False) -> Sequence[SquadRow]:
        self.calls.append(("squads" if not unscoped else "squads:unscoped", tenant_id))
        rows = [
            s.row
            for s in self.squad_rows
            if not s.archived
            and s.row.published_version_id is not None
            and (unscoped or s.all_clients or tenant_id in s.tenant_ids)
        ]
        return sorted(rows, key=lambda r: (r.name.lower(), r.slug))
