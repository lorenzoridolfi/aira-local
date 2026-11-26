"""The cost ledger port: one ``UsageEvent`` per provider response (spec LU-01..04).

The event speaks the vocabulary of the api-app's ``POST /internal/llm-usage``
(``record-llm-usage.dto.ts``), the same body ``apps/api-ai-squad-old`` published.
"""

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Protocol

from app.modules.orchestration.domain.json_types import JsonObject


def event_key_for(provider: str, response_id: str | None) -> str:
    """The api-app's dedup key: deterministic with the provider's id (a resend is safe),
    a ``uuid4`` without one (the event survives, the idempotency does not)."""
    if response_id:
        return f"{provider}:{response_id}"
    return f"{provider}:call:{uuid.uuid4()}"


@dataclass(frozen=True, slots=True)
class UsageEvent:
    event_key: str
    provider_response_id: str | None
    tenant_id: str
    user_id: str | None
    correlation_id: str
    operation: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cached_tokens: int | None
    cache_write_tokens: int | None
    reasoning_tokens: int | None
    occurred_at: datetime

    def to_payload(self) -> JsonObject:
        """The POST body. ``total_tokens`` is always computed: the DTO refuses a total that
        is not ``input + output``, and the provider's own total adds reasoning/cache tokens.
        A naive ``occurred_at`` is taken as UTC — the DTO demands an offset."""
        occurred_at = self.occurred_at
        if occurred_at.tzinfo is None:
            occurred_at = occurred_at.replace(tzinfo=UTC)
        return {
            "event_key": self.event_key,
            "provider_response_id": self.provider_response_id,
            "tenant_id": self.tenant_id,
            "user_id": self.user_id,
            "correlation_id": self.correlation_id,
            "operation": self.operation,
            "provider": self.provider,
            "model": self.model,
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "cached_tokens": self.cached_tokens,
            "cache_write_tokens": self.cache_write_tokens,
            "reasoning_tokens": self.reasoning_tokens,
            "total_tokens": self.input_tokens + self.output_tokens,
            "occurred_at": occurred_at.isoformat(),
        }


class UsagePublisher(Protocol):
    def publish(self, event: UsageEvent) -> None:
        """Hand the event over without blocking and without raising (fail-open, LU-07)."""
        ...
