"""Outbound port of the session history (LIB-03): run summaries of one tenant."""

from collections.abc import Sequence
from typing import Protocol

from app.modules.orchestration.domain.session_summary import SessionSummary


class SessionSummaryReader(Protocol):
    async def for_tenant(self, tenant_id: str) -> Sequence[SessionSummary]:
        """Every run of ``tenant_id`` (``orch_run.tenant_id``), newest ``created_at`` first,
        with no pagination.

        ``squad`` is the name of the ``squad_version`` the run executed (not the squad's
        current one), ``recipe`` that version's ``recipe_origin``. Runs of any other tenant
        never come back; the run's tenant, raw input, limits and usage never leave the store.
        """
        ...
