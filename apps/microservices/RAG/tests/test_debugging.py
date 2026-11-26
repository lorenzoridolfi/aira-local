"""Tests for conditional didactic debugger assertions."""

from collections.abc import Callable
from pathlib import Path
from types import FrameType

import pytest

from services.debugging import BreakpointLog, DebugCheck, debug_breakpoint

BREAKPOINT_DETAILS = {
    "position": "input -> operation",
    "actor": "test participant",
    "completed": "Input prepared.",
    "pending": "Operation not called.",
    "question": "Is the input correct?",
    "divergence": "Input preparation is inconsistent.",
    "commands": (("pp value", "Inspect the business value."),),
}


def test_debug_breakpoint_reports_passing_assertion(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Print a passing status and pause once for valid debug state."""
    pauses = 0

    def pause(_frame: FrameType) -> None:
        """Record debugger entry."""
        nonlocal pauses
        pauses += 1

    debug_breakpoint(
        enabled=True,
        title="Passing boundary",
        explanation="Inspect valid state.",
        **BREAKPOINT_DETAILS,
        assertions={
            "Value is positive.": lambda: DebugCheck(
                expected="positive integer", observed=1, passed=True
            )
        },
        pause=pause,
    )

    assert pauses == 1
    stderr = capsys.readouterr().err
    assert "[PASS] Value is positive." in stderr
    assert "esperado: 'positive integer'" in stderr
    assert "observado: 1" in stderr


def test_debug_breakpoint_pauses_then_reraises_multiple_failures(
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    """Enter the debugger before aggregating failed assertions."""
    paused = False
    log = BreakpointLog(tmp_path / "breakpoints.log")

    def pause(_frame: FrameType) -> None:
        """Record that failed state remained inspectable."""
        nonlocal paused
        paused = True

    with pytest.raises(
        AssertionError, match="First invariant.*Second invariant"
    ) as raised:
        debug_breakpoint(
            enabled=True,
            title="Failing boundary",
            explanation="Inspect invalid state.",
            **BREAKPOINT_DETAILS,
            assertions={
                "First invariant": lambda: DebugCheck(
                    expected=1, observed=0, passed=False
                ),
                "Second invariant": lambda: DebugCheck(
                    expected="ready", observed="invalid", passed=False
                ),
            },
            pause=pause,
            output=log,
        )

    assert paused is True
    assert isinstance(raised.value.__cause__, ExceptionGroup)
    stderr = capsys.readouterr().err
    assert "[FAIL] First invariant" in stderr
    assert "[FAIL] Second invariant" in stderr
    assert "esperado: 1" in stderr
    assert "observado: 0" in stderr
    assert "esperado: 'ready'" in stderr
    assert "observado: 'invalid'" in stderr
    assert "Continuing from pdb will re-raise AssertionError." in stderr
    assert log.path.read_text(encoding="utf-8") == stderr


def test_debug_breakpoint_converts_check_error_after_pause() -> None:
    """Preserve a check-evaluation error as the aggregate assertion cause."""
    paused = False

    def broken_check() -> DebugCheck:
        """Raise an unexpected error while evaluating an invariant."""
        raise ValueError("invalid check")

    def pause(_frame: FrameType) -> None:
        """Record debugger entry after the check error."""
        nonlocal paused
        paused = True

    with pytest.raises(AssertionError, match="check raised ValueError") as raised:
        debug_breakpoint(
            enabled=True,
            title="Broken check",
            explanation="Inspect check failure.",
            **BREAKPOINT_DETAILS,
            assertions={"Check can execute.": broken_check},
            pause=pause,
        )

    assert paused is True
    assert isinstance(raised.value.__cause__, ValueError)


def test_disabled_debug_breakpoint_is_lazy() -> None:
    """Avoid evaluating checks or pausing when debugging is disabled."""
    calls: list[str] = []

    def record(name: str) -> Callable[[], DebugCheck]:
        """Build a check that records accidental evaluation."""

        def check() -> DebugCheck:
            """Record one check call."""
            calls.append(name)
            return DebugCheck(expected=True, observed=True, passed=True)

        return check

    debug_breakpoint(
        enabled=False,
        title="Disabled",
        explanation="Must do nothing.",
        **BREAKPOINT_DETAILS,
        assertions={"Lazy check": record("assertion")},
        pause=lambda _frame: calls.append("pause"),
    )

    assert calls == []


def test_debug_breakpoint_prints_guidance_and_opens_business_frame(
    capsys: pytest.CaptureFixture[str],
) -> None:
    """Show concrete guidance and open pdb in the calling business frame."""
    observed_frame: FrameType | None = None

    def pause(frame: FrameType) -> None:
        """Capture the exact frame selected for pdb."""
        nonlocal observed_frame
        observed_frame = frame

    def business_operation() -> None:
        """Represent the business function that owns the breakpoint."""
        artifact_id = "artifact-1"
        debug_breakpoint(
            enabled=True,
            title="Separated output",
            explanation="Inspect concise output.",
            **BREAKPOINT_DETAILS,
            summary={"artifact_id": artifact_id},
            pause=pause,
        )

    business_operation()

    stderr = capsys.readouterr().err
    assert "Módulo: test_debugging" in stderr
    assert "Função: test_debug_breakpoint_prints_guidance_and_opens_business_frame.<locals>.business_operation" in stderr
    assert "Arquivo: tests/test_debugging.py" in stderr
    assert "Linha:" in stderr
    assert "Posição no processo: input -> operation" in stderr
    assert "Responsável: test participant" in stderr
    assert "Já aconteceu: Input prepared." in stderr
    assert "Ainda não aconteceu: Operation not called." in stderr
    assert "Pergunta: Is the input correct?" in stderr
    assert "Se divergir: Input preparation is inconsistent." in stderr
    assert "'artifact_id': 'artifact-1'" in stderr
    assert "pp value" in stderr
    assert "Inspect the business value." in stderr
    assert observed_frame is not None
    assert observed_frame.f_code.co_name == "business_operation"
    assert observed_frame.f_locals["artifact_id"] == "artifact-1"


def test_breakpoint_log_is_complete_before_pdb_pause(
    capsys: pytest.CaptureFixture[str],
    tmp_path: Path,
) -> None:
    """Flush the exact terminal block before entering the debugger."""
    log = BreakpointLog(tmp_path / "breakpoints.log")
    persisted_during_pause = ""

    def pause(_frame: FrameType) -> None:
        """Read the audit file at the instant pdb would open."""
        nonlocal persisted_during_pause
        persisted_during_pause = log.path.read_text(encoding="utf-8")

    debug_breakpoint(
        enabled=True,
        title="Audited boundary",
        explanation="Persist this complete block.",
        **BREAKPOINT_DETAILS,
        summary={"artifact_id": "artifact-1"},
        pause=pause,
        output=log,
    )

    terminal_output = capsys.readouterr().err
    assert persisted_during_pause == terminal_output
    assert log.path.read_text(encoding="utf-8") == terminal_output
