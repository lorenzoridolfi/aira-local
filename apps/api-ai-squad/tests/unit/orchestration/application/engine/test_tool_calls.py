"""``recorded_tool``: one call-log row per tool run, ok or error (spec CLT-01, CLT-04)."""

from datetime import UTC, datetime

import pytest

from app.modules.orchestration.application.engine.tool_calls import recorded_tool
from app.modules.orchestration.application.ports.outbound.llm import ToolCall
from app.shared.application.llm_call_context import call_context, call_detail
from app.shared.application.llm_usage import usage_scope
from tests.fakes.call_log import RecordingCallRecorder

NOW = datetime(2026, 10, 26, 12, 0, tzinfo=UTC)
RUN = "0199f0aa-0000-7000-8000-000000000001"
CALL = ToolCall(id="c1", name="abrir_metodo", arguments={"metodo": "swot"})


async def test_the_run_is_recorded_with_the_context_identity() -> None:
    recorder = RecordingCallRecorder()

    async def execute() -> str:
        return "# SWOT"

    with (
        usage_scope(tenant_id="t1", correlation_id=RUN, user_id="u1"),
        call_context(run_id=RUN, user_name="Ana"),
        call_detail("fase Diagnóstico"),
    ):
        text = await recorded_tool(recorder, lambda: NOW, CALL, execute)

    assert text == "# SWOT"
    (entry,) = recorder.entries
    assert (entry.tenant_id, entry.correlation_id, entry.run_id) == ("t1", RUN, RUN)
    assert (entry.user_id, entry.user_name) == ("u1", "Ana")
    assert entry.call_role == "tool" and entry.operation == "squad_tool"
    assert entry.purpose == (
        "Executar a ferramenta pedida pela LLM — abrir_metodo · fase Diagnóstico"
    )
    assert entry.output == {"text": "# SWOT"}
    assert entry.status == "ok" and entry.error is None
    assert entry.created_at == NOW


async def test_a_failing_tool_is_recorded_and_reraised_untouched() -> None:
    recorder = RecordingCallRecorder()
    boom = RuntimeError("db down")

    async def execute() -> str:
        raise boom

    with pytest.raises(RuntimeError) as raised:
        await recorded_tool(recorder, lambda: NOW, CALL, execute)

    assert raised.value is boom
    (entry,) = recorder.entries
    assert entry.status == "error" and entry.error == "RuntimeError: db down"
    assert entry.output is None
    assert entry.tenant_id == "unscoped"


async def test_without_a_recorder_the_tool_just_runs() -> None:
    async def execute() -> str:
        return "ok"

    assert await recorded_tool(None, lambda: NOW, CALL, execute) == "ok"
