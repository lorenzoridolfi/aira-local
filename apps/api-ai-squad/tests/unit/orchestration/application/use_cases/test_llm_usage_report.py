"""EX-01..EX-05: ``ExportLlmUsageReportUseCase`` over an in-memory reader.

mjv-admin only (by role, before anything is read), tenant scope like the other session
routes (another tenant = not found; ``unscoped`` sees any), no calls = a 404 with a fixed
detail, the file name, and the client render (no model).
"""

from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from uuid import UUID

import pytest

from app.modules.orchestration.application.reports.llm_usage_report import ReportData
from app.modules.orchestration.application.use_cases.llm_usage_report import (
    REPORT_UNAVAILABLE,
    ExportLlmUsageReportUseCase,
)
from app.shared.application.principal import Principal
from app.shared.application.roles import MJV_ADMIN_ROLE
from app.shared.domain.errors import ForbiddenError, NotFoundError
from tests.unit.orchestration.application.reports.test_llm_usage_report import (
    RUN,
    RUN_ID,
    SESSION_CALLS,
    SUGGESTION,
)

NOW = datetime(2026, 10, 16, 21, 0, tzinfo=UTC)
DATA = ReportData(run=RUN, suggestion=SUGGESTION, calls=SESSION_CALLS)


@dataclass
class FixedClock:
    moment: datetime = NOW

    def now(self) -> datetime:
        return self.moment


@dataclass
class InMemoryReportReader:
    """Scoped like ``SqlLlmUsageReportReader``: the run's tenant must match unless unscoped."""

    reports: dict[str, ReportData] = field(default_factory=dict)
    loads: list[tuple[str, str, bool]] = field(default_factory=list)

    async def load(self, run_id: str, tenant_id: str, unscoped: bool) -> ReportData | None:
        self.loads.append((run_id, tenant_id, unscoped))
        data = self.reports.get(run_id)
        if data is None or not (unscoped or data.run.tenant_id == tenant_id):
            return None
        return data


def admin(tenant_id: str = "tenant-a", *, unscoped: bool = False) -> Principal:
    return Principal(
        sub="admin-1",
        tenant_id=tenant_id,
        scopes=frozenset({"runs:read"}),
        roles=frozenset({MJV_ADMIN_ROLE}),
        unscoped=unscoped,
    )


@pytest.fixture
def reader() -> InMemoryReportReader:
    return InMemoryReportReader(reports={RUN_ID: DATA})


@pytest.fixture
def use_case(reader: InMemoryReportReader) -> ExportLlmUsageReportUseCase:
    return ExportLlmUsageReportUseCase(reader=reader, clock=FixedClock())


async def test_admin_of_the_tenant_gets_the_client_report(
    use_case: ExportLlmUsageReportUseCase, reader: InMemoryReportReader
) -> None:
    filename, markdown = await use_case.execute(UUID(RUN_ID), admin())

    assert filename == "relatorio-llm-2026-10-16-0190a1b2.md"
    assert markdown.startswith("# Relatório de uso da LLM")
    assert "gerado em 16/10/2026 18:00:00" in markdown  # the clock, in São Paulo time
    assert "Modelo" not in markdown and "gpt-4.1" not in markdown  # for_client=True
    assert "RateLimitError: 429" not in markdown and "RateLimitError" in markdown
    assert reader.loads == [(RUN_ID, "tenant-a", False)]


async def test_another_role_is_forbidden_before_anything_is_read(
    use_case: ExportLlmUsageReportUseCase, reader: InMemoryReportReader
) -> None:
    client = Principal(
        sub="u", tenant_id="tenant-a", scopes=frozenset({"runs:read"}), roles=frozenset({"cliente"})
    )
    with pytest.raises(ForbiddenError):
        await use_case.execute(UUID(RUN_ID), client)
    assert reader.loads == []


async def test_a_scope_does_not_replace_the_role(use_case: ExportLlmUsageReportUseCase) -> None:
    scoped = Principal(
        sub="u", tenant_id="tenant-a", scopes=frozenset({"runs:read", "catalog:admin"})
    )
    with pytest.raises(ForbiddenError):
        await use_case.execute(UUID(RUN_ID), scoped)


async def test_session_of_another_tenant_is_not_found(
    use_case: ExportLlmUsageReportUseCase,
) -> None:
    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await use_case.execute(UUID(RUN_ID), admin("tenant-b"))


async def test_unknown_session_is_not_found(use_case: ExportLlmUsageReportUseCase) -> None:
    with pytest.raises(NotFoundError, match="sessão não encontrada"):
        await use_case.execute(UUID("0190a1b2-0000-7000-8000-000000000000"), admin())


async def test_unscoped_admin_sees_any_tenant(
    use_case: ExportLlmUsageReportUseCase, reader: InMemoryReportReader
) -> None:
    filename, _ = await use_case.execute(UUID(RUN_ID), admin("tenant-mjv", unscoped=True))
    assert filename.endswith("-0190a1b2.md")
    assert reader.loads == [(RUN_ID, "tenant-mjv", True)]


async def test_session_without_calls_is_not_found_with_the_fixed_detail(
    use_case: ExportLlmUsageReportUseCase, reader: InMemoryReportReader
) -> None:
    reader.reports[RUN_ID] = replace(DATA, calls=[])
    with pytest.raises(NotFoundError) as caught:
        await use_case.execute(UUID(RUN_ID), admin())
    assert str(caught.value) == REPORT_UNAVAILABLE
    assert REPORT_UNAVAILABLE == "Relatório indisponível: esta sessão não tem chamadas registradas."
    assert "LLM_CALL_LOG" not in REPORT_UNAVAILABLE
