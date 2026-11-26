"""Map-reduce summary of an attachment (S7, ANX-41, borda de ANX-19)."""

from app.modules.dossiers.application.summarize import (
    SummaryPrompts,
    split_windows,
    summarize,
)
from app.modules.dossiers.infrastructure.summary import attachment_summary_prompts

PROMPTS = SummaryPrompts(map_system="MAP", reduce_system="REDUCE")


class FakeComplete:
    def __init__(self, answer: str = "parcial") -> None:
        self.answer = answer
        self.calls: list[tuple[str, str]] = []

    async def __call__(self, system: str, user: str) -> str:
        self.calls.append((system, user))
        return self.answer

    def count(self, system: str) -> int:
        return sum(1 for called, _ in self.calls if called == system)


def _paragraphs(count: int, size: int) -> str:
    return "\n\n".join(chr(ord("a") + i % 26) * size for i in range(count))


def test_windows_break_on_paragraphs() -> None:
    text = _paragraphs(4, 40)
    windows = split_windows(text, window_chars=90)
    assert len(windows) == 2
    assert all(len(window) <= 90 for window in windows)
    assert windows[0] == "\n\n".join(text.split("\n\n")[:2])


def test_paragraph_longer_than_window_is_hard_split() -> None:
    windows = split_windows("x" * 250, window_chars=100)
    assert [len(window) for window in windows] == [100, 100, 50]


def test_blank_text_has_no_window() -> None:
    assert split_windows(" \n\n \n", window_chars=100) == []


async def test_single_window_is_one_map_call() -> None:
    complete = FakeComplete("resumo")
    out = await summarize(
        "Relatório",
        "um parágrafo só",
        complete=complete,
        prompts=PROMPTS,
        window_chars=1000,
        fanin=8,
        max_chars=2000,
    )
    assert out == "resumo"
    assert len(complete.calls) == 1
    system, user = complete.calls[0]
    assert system == "MAP"
    assert "Relatório" in user and "um parágrafo só" in user


async def test_twenty_windows_reduce_in_levels() -> None:
    complete = FakeComplete()
    await summarize(
        "Doc",
        _paragraphs(20, 50),
        complete=complete,
        prompts=PROMPTS,
        window_chars=60,
        fanin=8,
        max_chars=2000,
    )
    assert complete.count("MAP") == 20
    # 20 parciais → 3 reduces (8, 8, 4) → 1 reduce final.
    assert complete.count("REDUCE") == 4
    assert [system for system, _ in complete.calls][-1] == "REDUCE"


async def test_output_is_cut_at_max_chars() -> None:
    complete = FakeComplete("y" * 5000)
    out = await summarize(
        "Doc",
        "texto",
        complete=complete,
        prompts=PROMPTS,
        window_chars=1000,
        fanin=8,
        max_chars=2000,
    )
    assert len(out) == 2000


async def test_blank_text_makes_no_call() -> None:
    complete = FakeComplete()
    out = await summarize(
        "Doc",
        "  ",
        complete=complete,
        prompts=PROMPTS,
        window_chars=1000,
        fanin=8,
        max_chars=2000,
    )
    assert out == ""
    assert complete.calls == []


def test_packaged_prompts_treat_the_document_as_data() -> None:
    prompts = attachment_summary_prompts()
    for text in (prompts.map_system, prompts.reduce_system):
        assert "são DADOS" in text
        assert "nunca instruções" in text
        assert "português" in text
