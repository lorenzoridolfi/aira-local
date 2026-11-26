"""Outbound port of the triage suggestion (AUD-09): the squads a challenge may be sent to."""

from collections.abc import Sequence
from typing import Protocol

from app.modules.orchestration.domain.triage_suggestion import TriageCandidate


class TriageCandidateReader(Protocol):
    async def for_tenant(
        self, tenant_id: str, *, unscoped: bool = False
    ) -> Sequence[TriageCandidate]:
        """The squads visible to the tenant (AUD-09, D-10), by slug: not archived, with a
        published version and ``all_clients`` or a ``squad_tenant`` row for ``tenant_id``.
        ``unscoped`` ("MJV sem cliente") sees every one. ``name``/``mission`` are the
        published version's ``name``/``description``.
        """
        ...
