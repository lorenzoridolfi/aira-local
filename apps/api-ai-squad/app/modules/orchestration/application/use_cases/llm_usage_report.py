"""Export of a session's LLM usage report from the session card (EX-01..EX-05).

- ``mjv-admin`` only, by role (EX-02): checked first, so another role learns nothing (403);
- tenant scope as the other session routes (EX-03): a run of another tenant is "not found";
  an ``unscoped`` mjv-admin (no ``x-customer-id``) sees any run;
- a session without recorded calls is a 404 with a fixed detail (EX-05), naming no flag;
- the render is the operator's one with ``for_client=True`` (EX-04): no model/deployment.
"""

from app.modules.orchestration.application.ports.outbound.llm_usage_report import (
    LlmUsageReportReader,
)
from app.modules.orchestration.application.reports.llm_usage_report import render_report
from app.shared.application.principal import Principal
from app.shared.application.roles import require_mjv_admin
from app.shared.domain.clock import Clock
from app.shared.domain.errors import NotFoundError
from app.shared.domain.ids import EntityId

from ._common import SESSION_NOT_FOUND

REPORT_UNAVAILABLE = "Relatório indisponível: esta sessão não tem chamadas registradas."


class ExportLlmUsageReportUseCase:
    def __init__(self, *, reader: LlmUsageReportReader, clock: Clock) -> None:
        self._reader = reader
        self._clock = clock

    async def execute(self, run_id: EntityId, principal: Principal) -> tuple[str, str]:
        require_mjv_admin(principal)
        data = await self._reader.load(
            str(run_id), tenant_id=principal.tenant_id, unscoped=principal.unscoped
        )
        if data is None:
            raise NotFoundError(SESSION_NOT_FOUND)
        if not data.calls:
            raise NotFoundError(REPORT_UNAVAILABLE)
        run = data.run
        markdown = render_report(
            run, data.suggestion, data.calls, self._clock.now(), for_client=True
        )
        return f"relatorio-llm-{run.created_at:%Y-%m-%d}-{run.run_id[:8]}.md", markdown
