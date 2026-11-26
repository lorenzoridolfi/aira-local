"""One call-log row per tool the LLM asks for (spec CLT-01, CLT-04).

Both engines answer a tool call with text (the graph's lens toolbox, the loop's dossier
search); :func:`recorded_tool` wraps that answer so the row holds the call (as the
assistant's tool-call message, the shape ``render_prompt`` already prints), the text that
went back to the model, the latency and, on failure, the error — which is re-raised intact.
Recording never fails the tool (RL-03).
"""

import logging
from collections.abc import Awaitable, Callable
from datetime import datetime
from time import monotonic

from app.modules.orchestration.application.ports.outbound.llm import ToolCall
from app.modules.orchestration.application.ports.outbound.llm_call_log import (
    CallRecorder,
    call_entry,
)
from app.modules.orchestration.domain.json_types import JsonObject
from app.shared.application.llm_call_context import OP_TOOL

logger = logging.getLogger(__name__)

TOOL_CALL_ROLE = "tool"
ERROR_MAX_CHARS = 500


def _record(
    recorder: CallRecorder,
    now: Callable[[], datetime],
    call: ToolCall,
    started: float,
    *,
    text: str | None,
    exc: Exception | None,
) -> None:
    try:
        tool_call: JsonObject = {"id": call.id, "name": call.name, "arguments": call.arguments}
        message: JsonObject = {"role": "assistant", "content": "", "tool_calls": [tool_call]}
        entry = call_entry(
            operation=OP_TOOL,
            default_operation=OP_TOOL,
            call_role=TOOL_CALL_ROLE,
            input=[message],
            request_meta={"tool": call.name},
            created_at=now(),
            detail=call.name,
            output={"text": text} if text is not None else None,
            error=f"{type(exc).__name__}: {exc}"[:ERROR_MAX_CHARS] if exc is not None else None,
            latency_ms=int((monotonic() - started) * 1000),
        )
    except Exception as failure:
        logger.warning("llm_call_log_failed", extra={"error_type": type(failure).__name__})
        return
    recorder.submit(entry)


async def recorded_tool(
    recorder: CallRecorder | None,
    now: Callable[[], datetime],
    call: ToolCall,
    execute: Callable[[], Awaitable[str]],
) -> str:
    """Run ``execute`` (the answer to ``call``) and record it; ``recorder`` ``None`` only in
    unit harnesses that do not wire one."""
    if recorder is None:
        return await execute()
    started = monotonic()
    try:
        text = await execute()
    except Exception as exc:
        _record(recorder, now, call, started, text=None, exc=exc)
        raise
    _record(recorder, now, call, started, text=text, exc=None)
    return text
