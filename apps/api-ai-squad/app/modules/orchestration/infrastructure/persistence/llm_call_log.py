"""``LlmCallLog`` over ``ai_crew.orch_llm_call`` (spec RL-01, RL-06; design D-3).

One short transaction of its OWN per entry (never the step's unit of work): the call log
must not hold the run's locks nor roll back with it.
"""

from typing import cast
from uuid import UUID

from sqlalchemy import Table, insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.application.ports.outbound.llm_call_log import LlmCallEntry
from app.shared.domain.clock import IdGenerator

from .own_models import LlmCallModel

LLM_CALLS = cast(Table, LlmCallModel.__table__)


class SqlLlmCallLog:
    def __init__(self, sessions: async_sessionmaker[AsyncSession], ids: IdGenerator) -> None:
        self._sessions = sessions
        self._ids = ids

    async def record(self, entry: LlmCallEntry) -> None:
        row = {
            "id": self._ids.new_id(),
            "tenant_id": entry.tenant_id,
            "correlation_id": entry.correlation_id,
            "run_id": UUID(entry.run_id) if entry.run_id else None,
            "operation": entry.operation,
            "call_role": entry.call_role,
            "purpose": entry.purpose,
            "model": entry.model,
            "input": entry.input,
            "prompt": entry.prompt,
            "request_meta": entry.request_meta,
            "output": entry.output,
            "status": entry.status,
            "error": entry.error,
            "input_tokens": entry.input_tokens,
            "output_tokens": entry.output_tokens,
            "latency_ms": entry.latency_ms,
            "user_id": entry.user_id,
            "user_name": entry.user_name,
            "challenge_digest": entry.challenge_digest,
            "created_at": entry.created_at,
        }
        async with self._sessions() as session, session.begin():
            await session.execute(insert(LLM_CALLS).values(**row))
