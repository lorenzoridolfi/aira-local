"""The chat prompts (RT-01) render the legacy ``CrewRunner.answer`` byte for byte.

The ``chat_user_*`` goldens were rendered by the REAL legacy code
(``scripts/legacy_deliverable_goldens.py``); their ``args`` are the semantic inputs of the
builder. The ``chat_user_rag_*`` ones (the ``rag`` mode, CHR-02) have no legacy: they were
written by hand from the prompt files.
"""

import json
from pathlib import Path
from typing import Any

import pytest

from app.modules.orchestration.application.engine.deliverable.chat import ChatPrompts
from app.modules.orchestration.application.engine.prompt_files import (
    deliverable_prompt_repository,
)
from app.modules.orchestration.application.ports.outbound.knowledge import KnowledgePassage

GOLDEN_DIR = Path(__file__).parent / "prompts_golden"


def _chat_user_goldens(builder: str = "chat_user") -> list[tuple[str, dict[str, Any], str]]:
    found = []
    for directory in sorted(GOLDEN_DIR.iterdir()):
        spec_file = directory / "input.json"
        if not spec_file.is_file():
            continue
        spec = json.loads(spec_file.read_text(encoding="utf-8"))
        if spec.get("builder") == builder:
            expected = (directory / "expected.txt").read_text(encoding="utf-8")
            found.append((directory.name, spec["args"], expected))
    return found


GOLDENS = _chat_user_goldens()
RAG_GOLDENS = _chat_user_goldens("chat_user_rag")


def passage(section_path: tuple[str, ...], content: str) -> KnowledgePassage:
    return KnowledgePassage(
        chunk_id="c",
        document_id="d",
        title="Entregável · squad",
        kind="deliverable",
        section_path=section_path,
        content=content,
        score=1.0,
    )


@pytest.fixture
def prompts() -> ChatPrompts:
    return ChatPrompts(deliverable_prompt_repository())


def test_every_chat_user_case_has_a_golden() -> None:
    assert {name for name, _, _ in GOLDENS} == {
        "chat_user_empty_context",
        "chat_user_first_question",
        "chat_user_with_history",
    }


@pytest.mark.parametrize(("name", "args", "expected"), GOLDENS, ids=[g[0] for g in GOLDENS])
def test_chat_user_matches_the_legacy_byte_for_byte(
    prompts: ChatPrompts, name: str, args: dict[str, Any], expected: str
) -> None:
    rendered = prompts.user(
        challenge=args["challenge"],
        context=args["context"],
        question=args["question"],
        history=args["history"],
    )

    assert rendered == expected, name


def test_system_and_unavailable_are_the_legacy_texts(prompts: ChatPrompts) -> None:
    system = (GOLDEN_DIR / "chat_system" / "expected.txt").read_text(encoding="utf-8")

    assert prompts.system() == system
    assert prompts.unavailable("timeout") == "_(resposta indisponível: timeout)_"


def test_user_values_are_not_reinterpreted_as_placeholders(prompts: ChatPrompts) -> None:
    rendered = prompts.user(challenge="$x", context="${history}", question="$$", history="")

    assert rendered.startswith('Desafio original: "$x".')
    assert "Resultado da sessão:\n${history}\n\n" in rendered
    assert rendered.endswith("Pergunta do cliente: $$")


def test_every_chat_user_rag_case_has_a_golden() -> None:
    assert {name for name, _, _ in RAG_GOLDENS} == {
        "chat_user_rag_first_question",
        "chat_user_rag_with_history",
    }


@pytest.mark.parametrize(("name", "args", "expected"), RAG_GOLDENS, ids=[g[0] for g in RAG_GOLDENS])
def test_chat_user_rag_matches_its_golden_byte_for_byte(
    prompts: ChatPrompts, name: str, args: dict[str, Any], expected: str
) -> None:
    """CHR-02: two passages in rank order, each with its section; ``()`` reads ``Entregável``."""
    rendered = prompts.user_rag(
        challenge=args["challenge"],
        passages=[passage(tuple(p["section_path"]), p["content"]) for p in args["passages"]],
        question=args["question"],
        history=args["history"],
    )

    assert rendered == expected, name


def test_a_passage_without_section_reads_as_the_deliverable(prompts: ChatPrompts) -> None:
    assert prompts.passages([passage((), "texto")]) == "[seção: Entregável]\ntexto"
    assert prompts.passages([passage(("A", "B"), "x")]) == "[seção: A \u203a B]\nx"


def test_rag_values_are_not_reinterpreted_as_placeholders(prompts: ChatPrompts) -> None:
    rendered = prompts.user_rag(
        challenge="$x",
        passages=[passage(("${section}",), "${question}")],
        question="$$",
        history="",
    )

    assert "[seção: ${section}]\n${question}\n\n" in rendered
    assert rendered.endswith("Pergunta do cliente: $$")
