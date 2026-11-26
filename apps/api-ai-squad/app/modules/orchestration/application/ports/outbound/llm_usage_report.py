"""Outbound port: what the LLM usage report of a session needs (EX-06, RL-14..16)."""

from typing import Protocol

from app.modules.orchestration.application.reports.llm_usage_report import ReportData


class LlmUsageReportReader(Protocol):
    async def load(self, run_id: str, tenant_id: str, unscoped: bool) -> ReportData | None:
        """The run, its ``orch_llm_call`` rows and the squad suggestion that preceded it.

        ``None`` when the run does not exist or, unless ``unscoped``, belongs to a tenant
        other than ``tenant_id`` (its existence must not leak). Read-only."""
        ...
