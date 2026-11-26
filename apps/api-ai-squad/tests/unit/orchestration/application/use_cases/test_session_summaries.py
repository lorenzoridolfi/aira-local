"""ListSessionSummaries (LIB-03): the caller's tenant only, newest first, ``runs:read``."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest

from app.modules.orchestration.application.use_cases.run_queries import (
    ListSessionSummariesUseCase,
)
from app.modules.orchestration.domain.run import RunStatus
from app.modules.orchestration.domain.session_summary import SessionStatus, SessionSummary
from app.shared.domain.errors import ForbiddenError
from tests.fakes.conformance import FakePorts
from tests.fakes.session_summaries import InMemorySessionSummaryReader
from tests.unit.orchestration.domain.conftest import make_run

from .conftest import OTHER_TENANT, TENANT, principal

T0 = datetime(2026, 10, 8, 12, 0, tzinfo=UTC)


def summary(n: int, *, minutes: int, status: RunStatus = RunStatus.COMPLETED) -> SessionSummary:
    return SessionSummary.of_run(
        run_id=UUID(f"01920000-0000-7000-8000-{n:012d}"),
        squad_name=f"Squad {n}",
        workflow_key=f"squad-{n}",
        recipe="crisis-committee",
        run_input={"challenge": f"desafio {n}"},
        status=status,
        created_at=T0 + timedelta(minutes=minutes),
    )


@pytest.fixture
def reader() -> InMemorySessionSummaryReader:
    return InMemorySessionSummaryReader()


async def test_lists_the_callers_tenant_newest_first(
    reader: InMemorySessionSummaryReader, ports: FakePorts
) -> None:
    old, new = summary(1, minutes=0), summary(2, minutes=5, status=RunStatus.RUNNING)
    reader.add(TENANT, old)
    reader.add(OTHER_TENANT, summary(3, minutes=10))
    reader.add(TENANT, new)

    found = await ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory).execute(
        principal()
    )

    assert list(found) == [new, old]
    assert reader.calls == [TENANT]


async def test_reads_the_effective_tenant_of_the_principal(
    reader: InMemorySessionSummaryReader, ports: FakePorts
) -> None:
    other = summary(3, minutes=0)
    reader.add(TENANT, summary(1, minutes=0))
    reader.add(OTHER_TENANT, other)

    found = await ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory).execute(
        principal(tenant_id=OTHER_TENANT)
    )

    assert list(found) == [other]


async def test_empty_tenant_is_an_empty_list(
    reader: InMemorySessionSummaryReader, ports: FakePorts
) -> None:
    uc = ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory)
    assert list(await uc.execute(principal())) == []


async def test_requires_read_scope(reader: InMemorySessionSummaryReader, ports: FakePorts) -> None:
    with pytest.raises(ForbiddenError):
        await ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory).execute(
            principal(scopes=frozenset({"runs:write"}))
        )
    assert reader.calls == []


async def test_logs_counts_never_challenges(
    reader: InMemorySessionSummaryReader, ports: FakePorts, caplog: pytest.LogCaptureFixture
) -> None:
    reader.add(TENANT, summary(1, minutes=0))
    caplog.set_level("INFO")

    await ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory).execute(
        principal()
    )

    record = next(r for r in caplog.records if r.getMessage() == "session summaries listed")
    assert record.__dict__["sessions"] == 1
    assert "desafio" not in caplog.text


# --- FILA-10/11/14: runs waiting in the tenant's queue ---------------------------------------


async def store(ports: FakePorts, n: int, *, minutes: int, status: RunStatus) -> SessionSummary:
    """A run of TENANT in the store and its summary as the reader gives it."""
    item = summary(n, minutes=minutes, status=status)
    run = make_run(run_id=item.id, tenant_id=TENANT, now=item.created)
    if status is RunStatus.RUNNING:
        run.start(owner="w", lease_expires_at=item.created + timedelta(minutes=5), now=item.created)
    elif status is not RunStatus.QUEUED:
        raise AssertionError(status)
    async with ports.uow_factory() as uow:
        await uow.runs.add(run)
        await uow.commit()
    return item


async def test_a_run_waiting_behind_others_of_the_tenant_is_queued_with_its_position(
    reader: InMemorySessionSummaryReader, ports: FakePorts
) -> None:
    running = await store(ports, 1, minutes=0, status=RunStatus.RUNNING)
    first = await store(ports, 2, minutes=1, status=RunStatus.QUEUED)
    second = await store(ports, 3, minutes=2, status=RunStatus.QUEUED)
    done = summary(4, minutes=-5)
    for item in (running, first, second, done):
        reader.add(TENANT, item)

    found = await ListSessionSummariesUseCase(reader=reader, uow_factory=ports.uow_factory).execute(
        principal()
    )

    assert [(s.id, s.status, s.queue_position) for s in found] == [
        (second.id, SessionStatus.QUEUED, 2),
        (first.id, SessionStatus.QUEUED, 1),
        (running.id, SessionStatus.RUNNING, 0),
        (done.id, SessionStatus.DONE, 0),
    ]


async def test_a_queued_run_with_nobody_ahead_is_still_running(
    reader: InMemorySessionSummaryReader, ports: FakePorts
) -> None:
    """FILA-15: the worker just has not picked it up yet."""
    item = await store(ports, 1, minutes=0, status=RunStatus.QUEUED)
    reader.add(TENANT, item)

    [found] = await ListSessionSummariesUseCase(
        reader=reader, uow_factory=ports.uow_factory
    ).execute(principal())

    assert (found.status, found.queue_position) == (SessionStatus.RUNNING, 0)
