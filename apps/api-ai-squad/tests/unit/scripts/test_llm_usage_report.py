"""Unit tests of the LLM usage report CLI (exits, stdout), no database: the rendering is
pinned down in ``tests/unit/orchestration/application/reports``."""

from pathlib import Path

import pytest

from app.modules.orchestration.application.reports.llm_usage_report import ReportData
from scripts import llm_usage_report as report
from tests.unit.orchestration.application.reports.test_llm_usage_report import (
    RUN,
    RUN_ID,
    SESSION_CALLS,
    SUGGESTION,
)


def test_main_exits_2_without_calls(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def fake_load(database_url: str, run_id: str) -> ReportData:
        return ReportData(run=RUN, suggestion=None, calls=[])

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/db")
    monkeypatch.setattr(report, "load_report", fake_load)

    assert report.main(["--session", RUN_ID]) == 2
    captured = capsys.readouterr()
    assert "não tem chamadas de LLM gravadas" in captured.err
    assert captured.out == ""


def test_main_exits_2_when_session_is_missing(
    monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    async def fake_load(database_url: str, run_id: str) -> None:
        return None

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/db")
    monkeypatch.setattr(report, "load_report", fake_load)

    assert report.main(["--session", RUN_ID]) == 2
    assert "não encontrada" in capsys.readouterr().err


def test_main_exits_2_without_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert report.main(["--session", RUN_ID]) == 2


def test_main_prints_the_report_and_saves_nothing(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    async def fake_load(database_url: str, run_id: str) -> ReportData:
        return ReportData(run=RUN, suggestion=SUGGESTION, calls=SESSION_CALLS)

    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/db")
    monkeypatch.setattr(report, "load_report", fake_load)
    monkeypatch.chdir(tmp_path)

    assert report.main(["--session", RUN_ID]) == 0
    captured = capsys.readouterr()
    assert captured.out.startswith("# Relatório de uso da LLM")
    assert captured.err == ""
    # The operator's report is the complete one (for_client=False): model and provider error.
    assert "| Modelo | `gpt-4.1` |" in captured.out
    assert "RateLimitError: 429 too many requests" in captured.out
    # Printed, never saved: nothing appears in the working directory.
    assert list(tmp_path.iterdir()) == []


def test_out_option_no_longer_exists() -> None:
    with pytest.raises(SystemExit):
        report.main(["--session", RUN_ID, "--out", "docs/relatorios"])
