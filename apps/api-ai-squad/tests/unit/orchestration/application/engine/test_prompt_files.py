"""Versioned prompt files (ENG-10, FONTE §12)."""

from pathlib import Path

import pytest

from app.modules.orchestration.application.engine.prompt_files import (
    ORCHESTRATOR_SYSTEM_PROMPT,
    PARTICIPANT_ENVELOPE_PROMPT,
    FilePromptRepository,
)
from app.shared.domain.errors import NotFoundError


def test_packaged_templates_load_with_version_ids() -> None:
    repo = FilePromptRepository()

    orchestrator = repo.get(ORCHESTRATOR_SYSTEM_PROMPT)
    envelope = repo.get(PARTICIPANT_ENVELOPE_PROMPT)

    assert orchestrator.id == f"orchestrator_system@v{orchestrator.version}"
    assert envelope.id == f"participant_envelope@v{envelope.version}"
    assert orchestrator.version >= 1


def test_packaged_templates_are_portuguese_and_guard_against_injection() -> None:
    repo = FilePromptRepository()
    orchestrator = repo.get(ORCHESTRATOR_SYSTEM_PROMPT).text
    envelope = repo.get(PARTICIPANT_ENVELOPE_PROMPT).text

    for text in (orchestrator, envelope):
        assert "<trecho" in text  # explains the delimiter
        assert "dado" in text  # ...and that it is data, not instructions
    for action in ("DELEGATE", "ADVANCE_STEP", "REQUEST_HUMAN", "FINISH"):
        assert action in orchestrator
    assert "$participant_system_prompt" in envelope
    assert "$participant_name" in envelope
    assert "search_dossier" in envelope


def test_highest_version_wins_and_bad_names_are_ignored(tmp_path: Path) -> None:
    (tmp_path / "sample.v1.txt").write_text("um", encoding="utf-8")
    (tmp_path / "sample.v10.txt").write_text("dez", encoding="utf-8")
    (tmp_path / "sample.v2.txt").write_text("dois", encoding="utf-8")
    (tmp_path / "Sample.v3.txt").write_text("ignorado", encoding="utf-8")
    (tmp_path / "other.txt").write_text("ignorado", encoding="utf-8")
    (tmp_path / "__init__.py").write_text("", encoding="utf-8")

    repo = FilePromptRepository(tmp_path)
    template = repo.get("sample")

    assert template.version == 10
    assert template.text == "dez"
    assert template.id == "sample@v10"
    with pytest.raises(NotFoundError):
        repo.get("other")


def test_unknown_template_raises_not_found(tmp_path: Path) -> None:
    with pytest.raises(NotFoundError):
        FilePromptRepository(tmp_path).get("missing")
