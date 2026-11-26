"""Map-reduce summary of an attachment's text (ANX-41, borda de ANX-19): a pure service.

The text is cut into windows of at most ``window_chars`` on paragraph boundaries (a paragraph
longer than a window is hard-split); each window is summarized with the *map* prompt. While more
than one partial remains, the partials are grouped ``fanin`` at a time and each group is merged
with the *reduce* prompt, level after level, so no partial is ever truncated to fit a call. A
one-window document costs a single map call. The final summary is cut at ``max_chars``.

The LLM is the ``complete(system, user) -> str`` callable: the composition root adapts the
orchestration's ``LlmGateway`` to it (S8), so this module depends on no LLM. The prompt texts
come in as :class:`SummaryPrompts` (loaded by ``infrastructure.summary``); the document goes in
the user message, between delimiters, as data the prompts tell the model never to obey (ANX-11).
"""

import asyncio
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass

Complete = Callable[[str, str], Awaitable[str]]
"""``complete(system, user)``: one LLM call, returning the answer's text."""

PARAGRAPH_SEPARATOR = "\n\n"
PARTIAL_SEPARATOR = "\n\n---\n\n"


@dataclass(frozen=True, slots=True)
class SummaryPrompts:
    map_system: str
    """System prompt that summarizes one window of the document."""
    reduce_system: str
    """System prompt that merges partial summaries into one."""


def split_windows(text: str, *, window_chars: int) -> list[str]:
    """The non-blank paragraphs of ``text`` packed into windows of at most ``window_chars``."""
    windows: list[str] = []
    current = ""
    for raw in text.split(PARAGRAPH_SEPARATOR):
        paragraph = raw.strip()
        if not paragraph:
            continue
        pieces = [
            paragraph[start : start + window_chars]
            for start in range(0, len(paragraph), window_chars)
        ]
        for piece in pieces:
            if current and len(current) + len(PARAGRAPH_SEPARATOR) + len(piece) <= window_chars:
                current = f"{current}{PARAGRAPH_SEPARATOR}{piece}"
                continue
            if current:
                windows.append(current)
            current = piece
    if current:
        windows.append(current)
    return windows


def _map_user(title: str, window: str, *, part: int, total: int) -> str:
    return f"Documento: {title}\nTrecho {part} de {total}\n\n<documento>\n{window}\n</documento>"


def _reduce_user(title: str, partials: Sequence[str]) -> str:
    return (
        f"Documento: {title}\n\n"
        f"<resumos_parciais>\n{PARTIAL_SEPARATOR.join(partials)}\n</resumos_parciais>"
    )


async def summarize(
    title: str,
    text: str,
    *,
    complete: Complete,
    prompts: SummaryPrompts,
    window_chars: int,
    fanin: int,
    max_chars: int,
) -> str:
    """The summary of ``text`` (``""``, with no call, when it has no content)."""
    if fanin < 2:
        raise ValueError("fanin must be at least 2")
    windows = split_windows(text, window_chars=window_chars)
    if not windows:
        return ""
    total = len(windows)
    partials = list(
        await asyncio.gather(
            *(
                complete(prompts.map_system, _map_user(title, window, part=i, total=total))
                for i, window in enumerate(windows, start=1)
            )
        )
    )
    while len(partials) > 1:
        groups = [partials[start : start + fanin] for start in range(0, len(partials), fanin)]
        partials = list(
            await asyncio.gather(*(_reduce(title, group, complete, prompts) for group in groups))
        )
    return partials[0].strip()[:max_chars]


async def _reduce(
    title: str, group: Sequence[str], complete: Complete, prompts: SummaryPrompts
) -> str:
    # A group of one (the tail of a level) passes through: there is nothing to merge.
    if len(group) == 1:
        return group[0]
    return await complete(prompts.reduce_system, _reduce_user(title, group))
