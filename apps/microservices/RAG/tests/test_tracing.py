"""Behavioral tests for structured Lambda execution tracing."""

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest

from infrastructure.tracing import (
    LangChainTraceHandler,
    LoggingTraceSink,
    TraceEvent,
    Tracer,
    error_payload,
)


class FailingTraceSink:
    """Fail every write to prove tracing has no silent fallback."""

    def write(self, event: TraceEvent) -> None:
        """Reject one event explicitly."""
        raise OSError(f"Trace storage unavailable at sequence {event.sequence}.")


class CollectingTraceSink:
    """Retain trace events for boundary assertions."""

    def __init__(self) -> None:
        """Create an empty event collection."""
        self.events: list[TraceEvent] = []

    def write(self, event: TraceEvent) -> None:
        """Retain one validated event."""
        self.events.append(event)


def _tracer(sink: object) -> Tracer:
    """Create one correlated tracer."""
    return Tracer(
        trace_id="trace",
        session_id="session",
        thread_id="thread",
        sink=sink,
    )


def test_trace_is_linear_and_thread_safe() -> None:
    """Serialize concurrent events with monotonic sequence numbers."""
    sink = CollectingTraceSink()
    tracer = _tracer(sink)
    with ThreadPoolExecutor(max_workers=8) as executor:
        list(
            executor.map(
                lambda value: tracer.emit(
                    "test.event", component="test", payload={"value": value}
                ),
                range(50),
            )
        )
    assert [event.sequence for event in sink.events] == list(range(1, 51))
    assert {event.payload["value"] for event in sink.events} == set(range(50))


def test_logging_sink_emits_complete_json(caplog: pytest.LogCaptureFixture) -> None:
    """Emit one complete trace event through the Lambda logger boundary."""
    logger = logging.getLogger("test.lambda.trace")
    with caplog.at_level(logging.INFO, logger=logger.name):
        _tracer(LoggingTraceSink(logger)).emit(
            "test.event", component="test", payload={"safe": "value"}
        )
    payload = json.loads(caplog.records[-1].message)
    assert payload["trace_id"] == "trace"
    assert payload["sequence"] == 1
    assert payload["payload"] == {"safe": "value"}


def test_trace_sink_failure_propagates_without_fallback() -> None:
    """Propagate trace persistence failure immediately."""
    with pytest.raises(OSError, match="Trace storage unavailable"):
        _tracer(FailingTraceSink()).emit(
            "test.event", component="test", payload={"content": "complete"}
        )


def test_failure_callback_keeps_primary_error_when_trace_write_fails() -> None:
    """Attach trace diagnostics without replacing a model failure."""
    handler = LangChainTraceHandler(
        tracer=_tracer(FailingTraceSink()),
        participant_id="participant",
        invocation_id="invocation",
        stage="evaluation",
    )
    primary = RuntimeError("Primary model failure.")
    handler.on_llm_error(primary, run_id=uuid4())
    assert primary.__notes__ == [
        "Failure tracing also failed: OSError: Trace storage unavailable at sequence 1."
    ]


def test_trace_redacts_credentials_and_error_text() -> None:
    """Exclude credential fields and exception messages."""
    sink = CollectingTraceSink()
    _tracer(sink).emit(
        "test.event",
        component="test",
        payload={
            "authorization": "Bearer secret-value",
            "nested": {"api_key": "secret-key", "safe": "kept"},
            "database": "postgresql+psycopg://user:password-value@host/database",
            "argument": "aws.secret_access_key=secret-value",
        },
    )
    assert sink.events[0].payload == {
        "authorization": "[REDACTED]",
        "nested": {"api_key": "[REDACTED]", "safe": "kept"},
        "database": "postgresql+psycopg://[REDACTED]@host/database",
        "argument": "aws.secret_access_key=[REDACTED]",
    }
    assert error_payload(RuntimeError("credential secret-value")) == {
        "type": "RuntimeError"
    }
