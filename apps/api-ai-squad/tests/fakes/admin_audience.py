"""In-memory ``SquadAudienceRepository``: what the SQL adapter does, over a dict of squads."""

from collections.abc import Mapping
from dataclasses import dataclass, field, replace

from app.modules.admin.domain.audience import SquadAudience


@dataclass
class InMemorySquadAudienceRepository:
    """slug → audience of the ACTIVE squads; ``archived`` slugs exist but are never served."""

    squads: dict[str, SquadAudience] = field(default_factory=dict)
    archived: set[str] = field(default_factory=set)
    writers: list[str] = field(default_factory=list)

    def add(
        self, slug: str, audience: SquadAudience | None = None, *, archived: bool = False
    ) -> None:
        self.squads[slug] = audience or SquadAudience()
        if archived:
            self.archived.add(slug)

    def _active(self, slug: str) -> SquadAudience | None:
        return None if slug in self.archived else self.squads.get(slug)

    async def map(self) -> Mapping[str, SquadAudience]:
        return {slug: a for slug, a in sorted(self.squads.items()) if slug not in self.archived}

    async def get(self, slug: str) -> SquadAudience | None:
        return self._active(slug)

    async def replace(
        self, slug: str, *, tenant_ids: frozenset[str], all_clients: bool, by: str
    ) -> SquadAudience | None:
        current = self._active(slug)
        if current is None:
            return None
        self.writers.append(by)
        updated = replace(current, tenant_ids=tenant_ids, all_clients=all_clients)
        self.squads[slug] = updated
        return updated

    async def set_personalizar(self, slug: str, *, ligado: bool) -> SquadAudience | None:
        current = self._active(slug)
        if current is None:
            return None
        updated = replace(current, personalizar=ligado)
        self.squads[slug] = updated
        return updated
