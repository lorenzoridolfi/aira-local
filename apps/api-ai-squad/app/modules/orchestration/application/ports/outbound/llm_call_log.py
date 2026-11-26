"""``LlmCallLog``: where every LLM call is recorded for the usage report (spec RL-01..06, D-3).

Besides the LLM calls, the log holds the tool runs the LLM asks for and the embedding and
rerank calls of the knowledge search (spec CLT-01..03): :func:`call_entry` builds any of them
with the same identity, and :class:`CallRecorder` takes them without blocking the caller.

One :class:`LlmCallEntry` per call, success or error. The row's ``id`` is the adapter's
(``IdGenerator``); ``created_at`` is the instant of the response or the error, from the
clock the logging gateway was given, so the report orders calls as they happened.

``prompt`` is the exact text sent to the LLM, rendered from ``input`` by
:func:`render_prompt` (RL-22). Migration ``v4_0006_llm_call_prompt`` backfills older rows
with a frozen copy of the same rule (RL-23): change one, change the other.
"""

import json
import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Literal, Protocol

from app.modules.orchestration.domain.json_types import JsonObject, JsonValue
from app.shared.application.llm_call_context import current_call_context, purpose_for
from app.shared.application.llm_usage import current_usage_scope

logger = logging.getLogger(__name__)

UNSCOPED = "unscoped"
"""``tenant_id`` (and fallback ``correlation_id``) of a call made outside a ``UsageScope``."""

type LlmCallStatus = Literal["ok", "error"]


@dataclass(frozen=True, slots=True)
class LlmCallEntry:
    """One row of ``ai_crew.orch_llm_call`` (D-2), minus the generated ``id``."""

    tenant_id: str
    correlation_id: str
    operation: str
    call_role: str
    purpose: str
    input: list[JsonValue]
    prompt: str
    request_meta: JsonObject
    status: LlmCallStatus
    created_at: datetime
    run_id: str | None = None
    model: str | None = None
    output: JsonObject | None = None
    error: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    latency_ms: int | None = None
    user_id: str | None = None
    user_name: str | None = None
    challenge_digest: str | None = None


def _tool_calls(message: Mapping[str, object]) -> list[Mapping[str, object]]:
    calls = message.get("tool_calls")
    if not isinstance(calls, list):
        return []
    return [call for call in calls if isinstance(call, Mapping)]


def _tool_header(message: Mapping[str, object], names: Mapping[str, str]) -> str:
    call_id = message.get("tool_call_id")
    if not isinstance(call_id, str):
        return "### tool"
    name = names.get(call_id)
    return f"### tool {name} ({call_id})" if name else f"### tool ({call_id})"


def render_prompt(messages: Sequence[Mapping[str, object]]) -> str:
    """The text sent to the LLM, from the messages stored in ``orch_llm_call.input`` (RL-22).

    Messages in order, joined by a blank line. Each one: a ``### <role>`` header (a tool
    result: ``### tool <name> (<tool_call_id>)``, the name taken from the assistant's earlier
    tool call with that id), then the content VERBATIM (no strip, no cut) and one
    ``→ name(<JSON arguments>)`` line per tool call the assistant asked for. An assistant
    message with tool calls and no content has no content line.
    """
    names: dict[str, str] = {}
    blocks: list[str] = []
    for message in messages:
        role = str(message.get("role", ""))
        raw = message.get("content")
        content = "" if raw is None else str(raw)
        calls = _tool_calls(message)
        header = _tool_header(message, names) if role == "tool" else f"### {role}"
        lines = [header]
        if content or not calls:
            lines.append(content)
        for call in calls:
            name = str(call.get("name", ""))
            call_id = call.get("id")
            if isinstance(call_id, str):
                names[call_id] = name
            arguments = json.dumps(call.get("arguments"), ensure_ascii=False, sort_keys=True)
            lines.append(f"→ {name}({arguments})")
        blocks.append("\n".join(lines))
    return "\n\n".join(blocks)


def call_entry(
    *,
    operation: str | None,
    default_operation: str,
    call_role: str,
    input: list[JsonValue],
    request_meta: JsonObject,
    created_at: datetime,
    detail: str | None = None,
    model: str | None = None,
    output: JsonObject | None = None,
    error: str | None = None,
    input_tokens: int | None = None,
    output_tokens: int | None = None,
    latency_ms: int | None = None,
) -> LlmCallEntry:
    """One row with the identity of the CURRENT context (CLS-02, CLT-04).

    ``operation`` ``None`` = the ``UsageScope``'s, else ``default_operation``. ``detail``
    is appended to the context's own detail in the purpose. Without a ``UsageScope`` the
    row still goes in, as ``unscoped``, tied to the run of the call context.
    """
    scope = current_usage_scope()
    context = current_call_context()
    run_id = context.run_id if context else None
    if scope is None:
        logger.warning("llm_call_log_scope_missing", extra={"call_role": call_role})
    resolved = operation or (scope.operation if scope else None) or default_operation
    details = [part for part in (detail, context.detail if context else None) if part]
    messages = [item for item in input if isinstance(item, Mapping)]
    return LlmCallEntry(
        tenant_id=scope.tenant_id if scope else UNSCOPED,
        correlation_id=scope.correlation_id if scope else (run_id or UNSCOPED),
        operation=resolved,
        call_role=call_role,
        purpose=purpose_for(resolved, " · ".join(details) or None),
        input=input,
        prompt=render_prompt(messages),
        request_meta=request_meta,
        status="error" if error is not None else "ok",
        created_at=created_at,
        run_id=run_id,
        model=model,
        output=output,
        error=error,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        latency_ms=latency_ms,
        user_id=scope.user_id if scope else None,
        user_name=context.user_name if context else None,
        challenge_digest=context.challenge_digest if context else None,
    )


class LlmCallLog(Protocol):
    async def record(self, entry: LlmCallEntry) -> None:
        """Persist one call. May raise: the caller logs and moves on (fail-open, RL-03)."""
        ...


class CallRecorder(Protocol):
    def submit(self, entry: LlmCallEntry) -> None:
        """Schedule ``entry`` for the log and return at once. Never raises (RL-03, RL-06)."""
        ...
