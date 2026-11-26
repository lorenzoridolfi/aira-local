"""In-memory ``SessionSummaryReader``: what the SQL adapter does, over a plain list.

Each entry pairs a summary with the tenant of its run; ``for_tenant`` keeps the tenant's
entries and orders them newest ``created`` first (ties by id, descending — UUID v7 ids are
time ordered, as in the store).
"""

from collections.abc import Sequence
from dataclasses import dataclass, field

from app.modules.orchestration.domain.session_summary import SessionSummary


@dataclass
class InMemorySessionSummaryReader:
    runs: list[tuple[str, SessionSummary]] = field(default_factory=list)
    calls: list[str] = field(default_factory=list)

    def add(self, tenant_id: str, summary: SessionSummary) -> None:
        self.runs.append((tenant_id, summary))

    async def for_tenant(self, tenant_id: str) -> Sequence[SessionSummary]:
        self.calls.append(tenant_id)
        mine = [summary for tenant, summary in self.runs if tenant == tenant_id]
        return sorted(mine, key=lambda s: (s.created, s.id), reverse=True)
