"""Conditional, didactic debugger pauses for local executions."""

import pdb  # noqa: T100 - This module intentionally implements opt-in debugging.
import sys
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from io import StringIO
from pathlib import Path
from pprint import pformat
from types import FrameType

type DebugPause = Callable[[FrameType], None]
type DebugOutput = Callable[[str], None]


class BreakpointLog:
    """Persist complete breakpoint output blocks in one execution log."""

    def __init__(self, path: Path) -> None:
        """Create an exclusive empty log before the first breakpoint."""
        self.path = path
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("x", encoding="utf-8"):
            pass

    def __call__(self, output: str) -> None:
        """Append and flush one complete breakpoint block."""
        with self.path.open("a", encoding="utf-8") as stream:
            stream.write(output)
            stream.flush()


@dataclass(frozen=True)
class DebugCheck:
    """One diagnostic comparison shown before entering pdb."""

    expected: object
    observed: object
    passed: bool


type DebugAssertion = Callable[[], DebugCheck]


def pdb_pause(frame: FrameType) -> None:
    """Enter pdb in the supplied business frame and reject non-interactive use."""
    if not sys.stdin.isatty():
        raise RuntimeError("Debug breakpoints require an interactive stdin terminal.")
    pdb.Pdb().set_trace(frame)


def debug_breakpoint(
    *,
    enabled: bool,
    title: str,
    explanation: str,
    position: str,
    actor: str,
    completed: str,
    pending: str,
    question: str,
    divergence: str,
    summary: Mapping[str, object] | None = None,
    commands: tuple[tuple[str, str], ...] = (),
    assertions: Mapping[str, DebugAssertion] | None = None,
    pause: DebugPause = pdb_pause,
    output: DebugOutput | None = None,
) -> None:
    """Evaluate boundary assertions, print a summary, and conditionally pause.

    Args:
        enabled: Whether this breakpoint is active.
        title: Short name identifying the execution boundary.
        explanation: What should be inspected at this boundary.
        position: Current position in the configured business process.
        actor: Participant or application component responsible for this step.
        completed: Work already completed before the pause.
        pending: Operation that has not executed yet.
        question: Concrete diagnostic question for this pause.
        divergence: Diagnostic meaning when observed values violate expectations.
        summary: Small terminal-safe view of the boundary.
        commands: Standard pdb commands valid in the business frame.
        assertions: Lazy named invariants evaluated only when debugging is active.
        pause: Injected debugger entry point.
        output: Optional sink receiving the exact terminal block before the pause.

    Raises:
        AssertionError: After the pause returns when any invariant failed.
    """
    if not enabled:
        return
    business_frame = sys._getframe(1)
    source_path = Path(business_frame.f_code.co_filename)
    try:
        displayed_path = source_path.relative_to(Path.cwd())
    except ValueError:
        displayed_path = source_path
    assertion_results: dict[str, bool] = {}
    assertion_failures: dict[str, str] = {}
    assertion_details: dict[str, DebugCheck] = {}
    assertion_causes: list[BaseException] = []
    if __debug__:
        for description, check in (assertions or {}).items():
            try:
                detail = check()
                assertion_details[description] = detail
                assert detail.passed, description
            except AssertionError as error:
                assertion_results[description] = False
                assertion_failures[description] = str(error)
                assertion_causes.append(error)
            except Exception as error:  # noqa: BLE001 - Re-raised after pdb.
                failure = (
                    f"{description} (check raised {type(error).__name__}: {error})"
                )
                assertion_results[description] = False
                assertion_failures[description] = failure
                assertion_causes.append(error)
            else:
                assertion_results[description] = True
    assertion_error = (
        AssertionError(
            "Debug assertions failed: " + "; ".join(assertion_failures.values())
        )
        if assertion_failures
        else None
    )
    rendered = StringIO()
    print(f"\n{'=' * 80}\nDEBUG BREAKPOINT: {title}", file=rendered)
    print(f"Módulo: {business_frame.f_globals.get('__name__', '<unknown>')}", file=rendered)
    print(f"Função: {business_frame.f_code.co_qualname}", file=rendered)
    print(f"Arquivo: {displayed_path}", file=rendered)
    print(f"Linha: {business_frame.f_lineno}", file=rendered)
    print(f"Posição no processo: {position}", file=rendered)
    print(f"Responsável: {actor}", file=rendered)
    print(explanation, file=rendered)
    print(f"Já aconteceu: {completed}", file=rendered)
    print(f"Ainda não aconteceu: {pending}", file=rendered)
    print(f"Pergunta: {question}", file=rendered)
    print(f"Se divergir: {divergence}", file=rendered)
    if summary:
        print("Dados relevantes:", file=rendered)
        print(pformat(dict(summary), sort_dicts=False), file=rendered)
    if assertion_details or assertion_failures:
        print("Comparações:", file=rendered)
        for description in (assertions or {}):
            detail = assertion_details.get(description)
            if detail is None:
                print(f"[FAIL] {description}", file=rendered)
                print(f"  erro: {assertion_failures[description]}", file=rendered)
                continue
            status = "PASS" if detail.passed else "FAIL"
            print(f"[{status}] {description}", file=rendered)
            print(f"  esperado: {pformat(detail.expected)}", file=rendered)
            print(f"  observado: {pformat(detail.observed)}", file=rendered)
    if assertion_error is not None:
        print(
            "Continuing from pdb will re-raise AssertionError.",
            file=rendered,
        )
    if commands:
        print("Inspecione com comandos padrão do PDB:", file=rendered)
        for command, purpose in commands:
            print(command, file=rendered)
            print(f"  {purpose}", file=rendered)
    print("Use 'c' para continuar ou 'q' para abortar.\n", file=rendered)
    block = rendered.getvalue()
    print(block, file=sys.stderr, end="", flush=True)
    if output is not None:
        output(block)
    pause(business_frame)
    if assertion_error is not None:
        cause: BaseException = assertion_causes[0]
        if len(assertion_causes) > 1:
            cause = ExceptionGroup("Debug assertion causes", assertion_causes)
        raise assertion_error from cause
