"""``LlmUsageReportReader`` over ``ai_crew.orch_run`` + ``ai_crew.orch_llm_call`` (EX-06).

The single read of the report, shared by the HTTP export and the operator script
(``scripts/llm_usage_report.py``). Read-only, one short session per call.

The squad suggestion has no ``run_id``: it is tied to the session by the challenge digest +
tenant + user, at most ``SUGGESTION_WINDOW`` before the run, the most recent one (RL-16).
"""

import json
from datetime import datetime

from sqlalchemy import RowMapping, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.application.reports.llm_usage_report import (
    SUGGESTION_WINDOW,
    ReportCall,
    ReportData,
    ReportRun,
)
from app.shared.application.llm_call_context import challenge_digest
from app.shared.application.llm_usage import OP_TRIAGE, user_id_from_sub

_CALL_COLUMNS = """
    id::text AS id, tenant_id, correlation_id, run_id::text AS run_id, operation, call_role,
    purpose, model, input, prompt, request_meta, output, status, error, input_tokens, output_tokens,
    latency_ms, user_id, user_name, challenge_digest, created_at
"""

_RUN_SQL = text(
    """
    SELECT r.id::text AS run_id, r.tenant_id, r.workflow_key AS squad_slug,
           sv.name AS squad_name, r.input->>'name' AS session_name,
           r.input->>'challenge' AS challenge, r.created_at, r.created_by, r.created_by_name
      FROM ai_crew.orch_run r
      LEFT JOIN ai_crew.squad_version sv ON sv.id = r.squad_version_id
     WHERE r.id = CAST(:run_id AS uuid)
       AND (CAST(:unscoped AS boolean) OR r.tenant_id = :tenant_id)
    """
)

_CALLS_SQL = text(
    f"SELECT {_CALL_COLUMNS} FROM ai_crew.orch_llm_call "  # noqa: S608 - fixed column list
    "WHERE run_id = CAST(:run_id AS uuid) ORDER BY created_at, id"
)

_SUGGESTION_SQL = text(
    f"SELECT {_CALL_COLUMNS} FROM ai_crew.orch_llm_call "  # noqa: S608 - fixed column list
    "WHERE operation = :operation AND tenant_id = :tenant_id "
    "AND user_id IS NOT DISTINCT FROM CAST(:user_id AS text) "
    "AND challenge_digest = :digest AND created_at BETWEEN :since AND :until "
    "ORDER BY created_at DESC, id DESC LIMIT 1"
)


class SqlLlmUsageReportReader:
    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def load(self, run_id: str, tenant_id: str, unscoped: bool) -> ReportData | None:
        async with self._sessions() as session:
            run = await _load_run(session, run_id, tenant_id, unscoped)
            if run is None:
                return None
            calls = await _load_calls(session, run.run_id)
            suggestion = await _load_suggestion(session, run)
        return ReportData(run=run, suggestion=suggestion, calls=calls)


async def _load_run(
    session: AsyncSession, run_id: str, tenant_id: str, unscoped: bool
) -> ReportRun | None:
    params = {"run_id": run_id, "tenant_id": tenant_id, "unscoped": unscoped}
    row = (await session.execute(_RUN_SQL, params)).mappings().first()
    if row is None:
        return None
    return ReportRun(
        run_id=str(row["run_id"]),
        tenant_id=str(row["tenant_id"]),
        squad_name=row["squad_name"],
        squad_slug=row["squad_slug"],
        session_name=row["session_name"],
        challenge=row["challenge"],
        created_at=row["created_at"],
        created_by=str(row["created_by"]),
        created_by_name=row["created_by_name"],
    )


async def _load_calls(session: AsyncSession, run_id: str) -> list[ReportCall]:
    rows = (await session.execute(_CALLS_SQL, {"run_id": run_id})).mappings().all()
    return [_call_from_row(row) for row in rows]


async def _load_suggestion(session: AsyncSession, run: ReportRun) -> ReportCall | None:
    """The squad suggestion that preceded the run (RL-16), or ``None``."""
    digest = challenge_digest(run.challenge)
    if digest is None:
        return None
    params = {
        "operation": OP_TRIAGE,
        "tenant_id": run.tenant_id,
        "user_id": user_id_from_sub(run.created_by),
        "digest": digest,
        "since": run.created_at - SUGGESTION_WINDOW,
        "until": run.created_at,
    }
    row = (await session.execute(_SUGGESTION_SQL, params)).mappings().first()
    return None if row is None else _call_from_row(row)


def _json(value: object) -> object:
    """jsonb as Python: asyncpg may hand it over as text when no codec is set."""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


def _call_from_row(row: RowMapping) -> ReportCall:
    meta = _json(row["request_meta"])

    def opt_str(key: str) -> str | None:
        value = row[key]
        return None if value is None else str(value)

    def opt_int(key: str) -> int | None:
        value = row[key]
        return value if isinstance(value, int) else None

    created_at = row["created_at"]
    if not isinstance(created_at, datetime):
        raise TypeError("orch_llm_call.created_at is not a timestamp")
    return ReportCall(
        id=str(row["id"]),
        tenant_id=str(row["tenant_id"]),
        correlation_id=str(row["correlation_id"]),
        run_id=opt_str("run_id"),
        operation=str(row["operation"]),
        call_role=str(row["call_role"]),
        purpose=str(row["purpose"]),
        model=opt_str("model"),
        input=_json(row["input"]),
        output=_json(row["output"]),
        status=str(row["status"]),
        error=opt_str("error"),
        input_tokens=opt_int("input_tokens"),
        output_tokens=opt_int("output_tokens"),
        latency_ms=opt_int("latency_ms"),
        user_id=opt_str("user_id"),
        user_name=opt_str("user_name"),
        challenge_digest=opt_str("challenge_digest"),
        created_at=created_at,
        request_meta=meta if isinstance(meta, dict) else {},
        prompt=str(row["prompt"] or ""),
    )
