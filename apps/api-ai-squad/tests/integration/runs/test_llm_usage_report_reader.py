"""EX-03/EX-06: ``SqlLlmUsageReportReader`` over the real ``orch_run`` + ``orch_llm_call``.

The run (with the executed version's name), its calls in order, the tenant scope (another
tenant is ``None`` unless unscoped) and the squad suggestion matched by challenge digest +
tenant + user (``IS NOT DISTINCT FROM``, so a non-UUID ``sub`` matches a NULL ``user_id``),
the most recent one inside the window.
"""

from datetime import timedelta

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.infrastructure.persistence.llm_call_log import SqlLlmCallLog
from app.modules.orchestration.infrastructure.persistence.llm_usage_report import (
    SqlLlmUsageReportReader,
)
from app.shared.application.llm_call_context import challenge_digest
from app.shared.infrastructure.clock import UuidV7Generator
from tests.integration.runs.conftest import RunsDatabase
from tests.integration.runs.test_llm_call_log import _entry
from tests.integration.runs.test_repositories import NOW, TENANT, UowFactory, insert, new_run

USER = "22222222-2222-2222-2222-222222222222"
CHALLENGE = "Como reduzir o churn\n no segmento PME?"
DIGEST = challenge_digest(CHALLENGE)


def _triage(**overrides: object) -> dict[str, object]:
    return {
        "operation": "squad_triage",
        "call_role": "triage",
        "run_id": None,
        "user_id": USER,
        "challenge_digest": DIGEST,
        **overrides,
    }


async def test_loads_the_run_its_calls_and_the_latest_matching_suggestion(
    runs_database: RunsDatabase,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(
        runs_database,
        input={"challenge": CHALLENGE, "name": "Churn PME"},
        created_by=USER,
        created_by_name="Fulana",
    )
    await insert(uow_factory, run)
    run_id = str(run.id)
    log = SqlLlmCallLog(session_factory, UuidV7Generator())
    await log.record(_entry(run_id=run_id, created_at=NOW + timedelta(minutes=2), purpose="b"))
    await log.record(
        _entry(
            run_id=run_id,
            created_at=NOW + timedelta(minutes=1),
            purpose="a",
            status="error",
            error="NotFoundError: deployment gpt-5.4",
            output=None,
        )
    )
    await log.record(_entry(**_triage(created_at=NOW - timedelta(hours=2), purpose="velha")))
    await log.record(_entry(**_triage(created_at=NOW - timedelta(minutes=5), purpose="certa")))
    await log.record(_entry(**_triage(created_at=NOW - timedelta(minutes=1), user_id=None)))
    await log.record(_entry(**_triage(created_at=NOW - timedelta(minutes=1), tenant_id="tenant-b")))
    await log.record(_entry(**_triage(created_at=NOW - timedelta(hours=25), purpose="fora")))
    await log.record(_entry(**_triage(created_at=NOW + timedelta(minutes=1), purpose="depois")))

    data = await SqlLlmUsageReportReader(session_factory).load(run_id, TENANT, unscoped=False)

    assert data is not None
    assert (data.run.run_id, data.run.tenant_id) == (run_id, TENANT)
    assert (data.run.squad_name, data.run.squad_slug) == ("Squad exemplo", "squad-exemplo")
    assert (data.run.session_name, data.run.challenge) == ("Churn PME", CHALLENGE)
    assert (data.run.created_by, data.run.created_by_name) == (USER, "Fulana")
    assert data.run.created_at == NOW
    assert [c.purpose for c in data.calls] == ["a", "b"]
    first = data.calls[0]
    assert (first.status, first.error, first.output) == (
        "error",
        "NotFoundError: deployment gpt-5.4",
        None,
    )
    assert data.calls[1].request_meta == {"response_format": "lens", "tools": ["abrir_dossie"]}
    assert data.calls[1].input == [{"role": "user", "content": "oi ```crase```"}]
    assert data.calls[1].output == {"json": {"a": 1}}
    assert data.calls[1].model == "gpt-5.4"
    assert data.suggestion is not None
    assert data.suggestion.purpose == "certa"


async def test_another_tenant_is_none_unless_unscoped(
    runs_database: RunsDatabase,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database)
    await insert(uow_factory, run)
    reader = SqlLlmUsageReportReader(session_factory)

    assert await reader.load(str(run.id), "tenant-b", unscoped=False) is None
    unscoped = await reader.load(str(run.id), "tenant-b", unscoped=True)
    assert unscoped is not None
    assert unscoped.run.tenant_id == TENANT
    assert (unscoped.calls, unscoped.suggestion) == ([], None)
    assert await reader.load(str(UuidV7Generator().new_id()), TENANT, unscoped=True) is None


async def test_a_non_uuid_sub_matches_a_suggestion_without_user(
    runs_database: RunsDatabase,
    uow_factory: UowFactory,
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    run = new_run(runs_database, input={"challenge": CHALLENGE}, created_by="user-1")
    await insert(uow_factory, run)
    log = SqlLlmCallLog(session_factory, UuidV7Generator())
    await log.record(_entry(**_triage(created_at=NOW - timedelta(minutes=3), purpose="com user")))
    await log.record(
        _entry(**_triage(created_at=NOW - timedelta(minutes=9), user_id=None, purpose="sem user"))
    )

    data = await SqlLlmUsageReportReader(session_factory).load(str(run.id), TENANT, False)

    assert data is not None and data.suggestion is not None
    assert data.suggestion.purpose == "sem user"
