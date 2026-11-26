import io
import json
import logging

from app.shared.application.log_context import current_log_context, log_context
from app.shared.infrastructure.observability.logging import configure_logging, get_logger


def _lines(stream: io.StringIO) -> list[dict[str, object]]:
    return [json.loads(line) for line in stream.getvalue().splitlines() if line]


def test_stdlib_logs_are_json_with_application_context() -> None:
    stream = io.StringIO()
    configure_logging("INFO", stream=stream)

    with log_context(run_id="r-1", step_sequence=3):
        logging.getLogger("app.engine").info("step started", extra={"step_kind": "TASK"})

    [record] = _lines(stream)
    assert record["event"] == "step started"
    assert record["run_id"] == "r-1"
    assert record["step_sequence"] == 3
    assert record["step_kind"] == "TASK"
    assert record["level"] == "info"
    assert "timestamp" in record


def test_structlog_logger_gets_the_same_context() -> None:
    stream = io.StringIO()
    configure_logging("DEBUG", stream=stream)

    with log_context(run_id="r-2"):
        get_logger("app.worker", worker="w1").warning("lease lost")

    [record] = _lines(stream)
    assert record["run_id"] == "r-2"
    assert record["worker"] == "w1"
    assert record["level"] == "warning"


def test_log_context_nests_and_resets() -> None:
    with log_context(run_id="outer"):
        with log_context(step_sequence=1):
            assert dict(current_log_context()) == {"run_id": "outer", "step_sequence": 1}
        assert dict(current_log_context()) == {"run_id": "outer"}
    assert dict(current_log_context()) == {}
