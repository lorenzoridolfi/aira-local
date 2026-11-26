"""Independent structured tracing for orchestrator, agents, models, and tools."""

import json
import logging
import threading
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic
from typing import Any, Protocol
from urllib.parse import parse_qsl, urlencode
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler
from langchain_core.load.dump import dumpd
from langchain_core.outputs import LLMResult
from pydantic import BaseModel, ConfigDict

from domain.models import JSONObject


class TraceEvent(BaseModel):
    """Represent one immutable event in an execution trace.

    Attributes:
        sequence: Monotonic event sequence within the trace.
        timestamp: UTC event timestamp.
        trace_id: Execution trace identifier.
        session_id: Business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        event: Event name.
        component: Emitting component.
        participant_id: Correlated participant, when applicable.
        invocation_id: Correlated invocation, when applicable.
        stage: Correlated workflow stage, when applicable.
        payload: Redacted event details.
    """

    model_config = ConfigDict(extra="forbid", frozen=True)

    sequence: int
    timestamp: str
    trace_id: str
    session_id: str
    thread_id: str
    event: str
    component: str
    participant_id: str | None
    invocation_id: str | None
    stage: str | None
    payload: JSONObject


class TraceSink(Protocol):
    """Persistence boundary for immutable trace events."""

    def write(self, event: TraceEvent) -> None:
        """Persist one trace event.

        Args:
            event: Validated immutable trace event.
        """
        ...


class LoggingTraceSink:
    """Write redacted structured trace events to the runtime logger."""

    def __init__(self, logger: logging.Logger | None = None) -> None:
        """Bind the sink to an explicit logger or the Crew runtime logger."""
        self.logger = logger or logging.getLogger("crew_lambda.trace")

    def write(self, event: TraceEvent) -> None:
        """Emit one complete event as compact JSON.

        Args:
            event: Validated immutable trace event.
        """
        self.logger.info(
            json.dumps(
                event.model_dump(mode="json"),
                ensure_ascii=False,
                separators=(",", ":"),
                sort_keys=True,
            )
        )


class JsonlTraceSink:
    """Append validated trace events to a new JSONL file."""

    def __init__(self, path: Path) -> None:
        """Create an empty trace file without replacing an existing trace.

        Args:
            path: New JSONL trace path.

        Raises:
            FileExistsError: If the execution trace already exists.
        """
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.path.open("x", encoding="utf-8"):
            pass

    def write(self, event: TraceEvent) -> None:
        """Append one complete event as one JSON line.

        Args:
            event: Validated event to persist.
        """
        serialized = json.dumps(
            event.model_dump(mode="json"),
            ensure_ascii=False,
            sort_keys=True,
        )
        with self.path.open("a", encoding="utf-8") as trace_file:
            trace_file.write(f"{serialized}\n")


class Tracer:
    """Build ordered trace events and delegate persistence to an injected sink."""

    def __init__(
        self,
        *,
        trace_id: str,
        session_id: str,
        thread_id: str,
        sink: TraceSink,
    ) -> None:
        """Bind one tracer to one workflow execution.

        Args:
            trace_id: Stable trace identity.
            session_id: Owning business session.
            thread_id: LangGraph checkpoint thread.
            sink: Explicit event persistence dependency.
        """
        self.trace_id = trace_id
        self.session_id = session_id
        self.thread_id = thread_id
        self.sink = sink
        self._sequence = 0
        self._lock = threading.Lock()

    def emit(
        self,
        event: str,
        *,
        component: str,
        payload: object,
        participant_id: str | None = None,
        invocation_id: str | None = None,
        stage: str | None = None,
    ) -> None:
        """Build and persist one ordered event.

        Args:
            event: Stable event name.
            component: Component producing the event.
            payload: Complete event content.
            participant_id: Optional participant correlation.
            invocation_id: Optional invocation correlation.
            stage: Optional workflow stage correlation.
        """
        with self._lock:
            self._sequence += 1
            trace_event = TraceEvent(
                sequence=self._sequence,
                timestamp=datetime.now(UTC).isoformat(),
                trace_id=self.trace_id,
                session_id=self.session_id,
                thread_id=self.thread_id,
                event=event,
                component=component,
                participant_id=participant_id,
                invocation_id=invocation_id,
                stage=stage,
                payload=_json_object(payload),
            )
            self.sink.write(trace_event)


class LangChainTraceHandler(BaseCallbackHandler):
    """Translate LangChain model and tool callbacks into execution trace events."""

    raise_error = True

    def __init__(
        self,
        *,
        tracer: Tracer,
        participant_id: str,
        invocation_id: str,
        stage: str,
    ) -> None:
        """Bind callbacks to one agent invocation.

        Args:
            tracer: Injected execution tracer.
            participant_id: Invoked participant.
            invocation_id: Business invocation identity.
            stage: Workflow stage.
        """
        self.tracer = tracer
        self.participant_id = participant_id
        self.invocation_id = invocation_id
        self.stage = stage
        self._started: dict[UUID, float] = {}
        self._lock = threading.Lock()

    def on_chat_model_start(
        self,
        serialized: dict[str, Any],
        messages: list[list[Any]],
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        tags: list[str] | None = None,
        metadata: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> None:
        """Record a correlated model call without persisting prompt content.

        Args:
            serialized: Serialized model metadata; content is not persisted.
            messages: Model message batches used only for counts.
            run_id: LangChain model-run identifier.
            parent_run_id: Parent LangChain run identifier.
            tags: LangChain run tags.
            metadata: LangChain metadata; content is not persisted.
            **kwargs: Additional LangChain callback fields.
        """
        self._mark_started(run_id)
        self._emit(
            "model.started",
            "model",
            run_id,
            {
                "message_batches": len(messages),
                "message_count": sum(len(batch) for batch in messages),
                "tags": tags or [],
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
            },
        )

    def on_llm_end(
        self,
        response: LLMResult,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        tags: list[str] | None = None,
        **kwargs: Any,
    ) -> None:
        """Record model completion without persisting generated content.

        Args:
            response: Model result used only for generation counts.
            run_id: LangChain model-run identifier.
            parent_run_id: Parent LangChain run identifier.
            tags: LangChain run tags.
            **kwargs: Additional LangChain callback fields.
        """
        self._emit(
            "model.completed",
            "model",
            run_id,
            {
                "generation_batches": len(response.generations),
                "tags": tags or [],
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
                "duration_ms": self._duration_ms(run_id),
            },
        )

    def on_llm_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        tags: list[str] | None = None,
        **kwargs: Any,
    ) -> None:
        """Record a model failure without persisting exception text.

        Args:
            error: Model failure; only its type is persisted.
            run_id: LangChain model-run identifier.
            parent_run_id: Parent LangChain run identifier.
            tags: LangChain run tags.
            **kwargs: Additional LangChain callback fields.
        """
        self._emit_failure(
            "model.failed",
            "model",
            run_id,
            error,
            {
                "error": error_payload(error),
                "tags": tags or [],
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
                "duration_ms": self._duration_ms(run_id),
            },
        )

    def on_tool_start(
        self,
        serialized: dict[str, Any],
        input_str: str,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        tags: list[str] | None = None,
        metadata: dict[str, Any] | None = None,
        inputs: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> None:
        """Record one correlated tool request without arguments.

        Args:
            serialized: Serialized tool metadata used to identify the tool.
            input_str: Tool arguments; deliberately not persisted.
            run_id: LangChain tool-run identifier.
            parent_run_id: Parent LangChain run identifier.
            tags: LangChain run tags.
            metadata: LangChain metadata; deliberately not persisted.
            inputs: Structured tool arguments; deliberately not persisted.
            **kwargs: Additional LangChain callback fields.
        """
        self._mark_started(run_id)
        self._emit(
            "tool.started",
            "tool",
            run_id,
            {
                "tool": serialized.get("name") or serialized.get("id") or "unknown",
                "tags": tags or [],
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
            },
        )

    def on_tool_end(
        self,
        output: Any,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: Any,
    ) -> None:
        """Record tool completion without persisting returned content.

        Args:
            output: Tool result; deliberately not persisted.
            run_id: LangChain tool-run identifier.
            parent_run_id: Parent LangChain run identifier.
            **kwargs: Additional LangChain callback fields.
        """
        self._emit(
            "tool.completed",
            "tool",
            run_id,
            {
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
                "duration_ms": self._duration_ms(run_id),
            },
        )

    def on_tool_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: UUID | None = None,
        **kwargs: Any,
    ) -> None:
        """Record a tool failure without persisting exception text.

        Args:
            error: Tool failure; only its type is persisted.
            run_id: LangChain tool-run identifier.
            parent_run_id: Parent LangChain run identifier.
            **kwargs: Additional LangChain callback fields.
        """
        self._emit_failure(
            "tool.failed",
            "tool",
            run_id,
            error,
            {
                "error": error_payload(error),
                "langchain_parent_run_id": str(parent_run_id)
                if parent_run_id
                else None,
                "duration_ms": self._duration_ms(run_id),
            },
        )

    def _emit(
        self,
        event: str,
        component: str,
        run_id: UUID,
        payload: dict[str, Any],
    ) -> None:
        """Emit one callback event with invocation correlation."""
        self.tracer.emit(
            event,
            component=component,
            payload={"langchain_run_id": str(run_id), **payload},
            participant_id=self.participant_id,
            invocation_id=self.invocation_id,
            stage=self.stage,
        )

    def _emit_failure(
        self,
        event: str,
        component: str,
        run_id: UUID,
        error: BaseException,
        payload: dict[str, Any],
    ) -> None:
        """Keep the primary runtime error if recording its trace also fails."""
        try:
            self._emit(event, component, run_id, payload)
        except (Exception, KeyboardInterrupt) as trace_error:
            error.add_note(
                "Failure tracing also failed: "
                f"{type(trace_error).__name__}: {trace_error}"
            )

    def _mark_started(self, run_id: UUID) -> None:
        """Store a monotonic callback start time."""
        with self._lock:
            self._started[run_id] = monotonic()

    def _duration_ms(self, run_id: UUID) -> float | None:
        """Consume and return one callback duration in milliseconds."""
        with self._lock:
            started = self._started.pop(run_id, None)
        return None if started is None else (monotonic() - started) * 1000


def error_payload(error: BaseException) -> JSONObject:
    """Serialize only non-sensitive exception classification.

    Args:
        error: Failure to serialize.

    Returns:
        JSON-compatible error details.
    """
    return {
        "type": type(error).__name__,
    }


def _json_object(value: object) -> JSONObject:
    """Convert framework values into JSON while redacting credential fields."""
    converted = dumpd(value)
    serialized = json.dumps(converted, ensure_ascii=False, default=repr)
    normalized = json.loads(serialized)
    if isinstance(normalized, dict):
        return _redact_credentials(normalized)
    return {"value": normalized}


def _credential_key(value: str) -> bool:
    """Recognize configured credential field and argument names."""
    normalized = "".join(
        character for character in value.casefold() if character.isalnum()
    )
    return (
        any(marker in normalized for marker in (
            "password", "secret", "apikey", "accesskey", "credential",
            "authorization",
        ))
        or normalized.endswith("token")
    )


def _redact_text(value: str) -> str:
    """Redact URL userinfo, credential query values and CLI-style assignments."""
    tokens = value.split()
    for index, token in enumerate(tokens):
        if token.endswith(":") and _credential_key(token[:-1]):
            return " ".join([*tokens[: index + 1], "[REDACTED]"])
    redacted_tokens: list[str] = []
    redact_next = False
    changed = False
    for token in tokens:
        leading_length = len(token) - len(token.lstrip("([{<'\""))
        trailing_length = len(token) - len(token.rstrip(")]}>,'\";"))
        leading = token[:leading_length]
        trailing = token[len(token) - trailing_length:] if trailing_length else ""
        core_end = len(token) - trailing_length if trailing_length else len(token)
        core = token[leading_length:core_end]
        if redact_next:
            core = "[REDACTED]"
            redact_next = False
            changed = True
        elif "://" in core:
            original_core = core
            base_query, fragment_separator, fragment = core.partition("#")
            base, query_separator, query = base_query.partition("?")
            scheme, scheme_separator, remainder = base.partition("://")
            authority, path_separator, path = remainder.partition("/")
            if "@" in authority:
                authority = f"[REDACTED]@{authority.rsplit('@', 1)[1]}"
            if query_separator:
                query = urlencode([
                    (key, "[REDACTED]" if _credential_key(key) else item)
                    for key, item in parse_qsl(query, keep_blank_values=True)
                ])
            core = (
                f"{scheme}{scheme_separator}{authority}"
                f"{path_separator}{path}{query_separator}{query}"
                f"{fragment_separator}{fragment}"
            )
            changed = changed or core != original_core
        elif "=" in core:
            key, separator, _ = core.partition("=")
            if _credential_key(key):
                core = f"{key}{separator}[REDACTED]"
                changed = True
        elif core.endswith(":") and _credential_key(core[:-1]):
            redact_next = True
        elif core.startswith("-") and _credential_key(core.lstrip("-")):
            redact_next = True
        redacted_tokens.append(f"{leading}{core}{trailing}")
    return " ".join(redacted_tokens) if changed else value


def redact_sensitive_data(value: object) -> object:
    """Redact credential-bearing keys and string values recursively."""
    if isinstance(value, dict):
        return {
            str(key): "[REDACTED]"
            if _credential_key(str(key))
            else redact_sensitive_data(child)
            for key, child in value.items()
        }
    if isinstance(value, (list, tuple)):
        if len(value) == 2 and isinstance(value[0], str) and _credential_key(value[0]):
            return [value[0], "[REDACTED]"]
        return [redact_sensitive_data(child) for child in value]
    if isinstance(value, str):
        return _redact_text(value)
    return value


def _redact_credentials(value: JSONObject) -> JSONObject:
    """Redact credential-bearing keys and strings in a JSON object."""
    redacted = redact_sensitive_data(value)
    if not isinstance(redacted, dict):
        raise TypeError("Credential redaction must preserve a JSON object.")
    return redacted
