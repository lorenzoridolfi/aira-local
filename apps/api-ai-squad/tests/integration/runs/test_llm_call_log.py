"""RL-01/02/06: ``SqlLlmCallLog`` writes ``ai_crew.orch_llm_call`` in its own transaction."""

from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.application.ports.outbound.llm_call_log import LlmCallEntry
from app.modules.orchestration.infrastructure.persistence.llm_call_log import (
    LLM_CALLS,
    SqlLlmCallLog,
)
from app.shared.infrastructure.clock import UuidV7Generator

NOW = datetime(2026, 10, 16, 12, 0, tzinfo=UTC)
RUN = "0199f0aa-0000-7000-8000-000000000001"


def _entry(**overrides: object) -> LlmCallEntry:
    values: dict[str, object] = {
        "tenant_id": "tenant-a",
        "correlation_id": "corr-1",
        "operation": "squad_spawn",
        "call_role": "participant",
        "purpose": "Contribuição de um especialista (lente) — fase X",
        "input": [{"role": "user", "content": "oi ```crase```"}],
        "prompt": "### user\noi ```crase```",
        "request_meta": {"response_format": "lens", "tools": ["abrir_dossie"]},
        "status": "ok",
        "created_at": NOW,
        "run_id": RUN,
        "model": "gpt-5.4",
        "output": {"json": {"a": 1}},
        "input_tokens": 10,
        "output_tokens": 2,
        "latency_ms": 33,
        "user_id": "22222222-2222-2222-2222-222222222222",
        "user_name": "Diogo",
        "challenge_digest": "d" * 64,
    }
    values.update(overrides)
    return LlmCallEntry(**values)  # type: ignore[arg-type]


async def test_records_an_ok_and_an_error_call(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    log = SqlLlmCallLog(session_factory, UuidV7Generator())
    await log.record(_entry())
    await log.record(
        _entry(
            status="error",
            error="LlmError: boom",
            output=None,
            model=None,
            input_tokens=None,
            output_tokens=None,
            run_id=None,
            request_meta={},
        )
    )

    async with session_factory() as session:
        rows = (await session.execute(select(LLM_CALLS).order_by(LLM_CALLS.c.status.desc()))).all()

    ok, error = rows
    assert ok.status == "ok"
    assert ok.run_id == UUID(RUN)
    assert ok.input == [{"role": "user", "content": "oi ```crase```"}]
    assert ok.prompt == "### user\noi ```crase```"
    assert ok.request_meta == {"response_format": "lens", "tools": ["abrir_dossie"]}
    assert ok.output == {"json": {"a": 1}}
    assert (ok.input_tokens, ok.output_tokens, ok.latency_ms) == (10, 2, 33)
    assert (ok.user_name, ok.model, ok.created_at) == ("Diogo", "gpt-5.4", NOW)
    assert ok.id.version == 7
    assert error.status == "error"
    assert error.error == "LlmError: boom"
    assert error.output is None and error.run_id is None and error.model is None
    assert error.request_meta == {}
