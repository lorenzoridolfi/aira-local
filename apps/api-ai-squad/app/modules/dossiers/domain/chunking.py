"""Structure-aware chunking of text and Markdown.

The text is first cut at Markdown headings (ATX ``#``..``######``, ignored inside fenced
code), keeping the heading titles as ``section_path``. A section bigger than the target is
packed paragraph by paragraph up to ``target_tokens``; a paragraph bigger than the target is
cut at whitespace. Inside a section, every chunk after the first starts with the last
``overlap_tokens`` of the previous one. Overlap never crosses a section boundary.

Tokens are estimated as ``ceil(chars / 4)`` (decision TD-6).
"""

import math
import re
from dataclasses import dataclass
from itertools import pairwise

from app.shared.domain.errors import ValidationError

CHARS_PER_TOKEN = 4

_HEADING = re.compile(r"^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$")
_FENCE = re.compile(r"^[ \t]{0,3}(```|~~~)")
_BLANK_LINES = re.compile(r"\n[ \t]*\n")


@dataclass(frozen=True, slots=True)
class ChunkDraft:
    ordinal: int
    section_path: tuple[str, ...]
    content: str
    token_count: int


@dataclass(slots=True)
class _Section:
    path: tuple[str, ...]
    heading: str | None
    body_lines: list[str]


def estimate_tokens(text: str) -> int:
    return math.ceil(len(text) / CHARS_PER_TOKEN)


def split_markdown(
    text: str, *, target_tokens: int = 800, overlap_tokens: int = 100
) -> list[ChunkDraft]:
    if target_tokens <= 0:
        raise ValidationError("target_tokens must be positive")
    if not 0 <= overlap_tokens < target_tokens:
        raise ValidationError("overlap_tokens must be in [0, target_tokens)")

    target_chars = target_tokens * CHARS_PER_TOKEN
    overlap_chars = overlap_tokens * CHARS_PER_TOKEN
    drafts: list[ChunkDraft] = []
    for section in _sections(text):
        body = "\n".join(section.body_lines).strip()
        if not body:
            continue
        prefix = f"{section.heading}\n\n" if section.heading else ""
        for content in _pack(body, target_chars - len(prefix), overlap_chars):
            full = prefix + content
            drafts.append(
                ChunkDraft(
                    ordinal=len(drafts),
                    section_path=section.path,
                    content=full,
                    token_count=estimate_tokens(full),
                )
            )
    return drafts


def _sections(text: str) -> list[_Section]:
    sections = [_Section(path=(), heading=None, body_lines=[])]
    stack: list[tuple[int, str]] = []
    in_fence = False
    for line in text.replace("\r\n", "\n").split("\n"):
        if _FENCE.match(line):
            in_fence = not in_fence
        match = None if in_fence else _HEADING.match(line)
        if match is None:
            sections[-1].body_lines.append(line)
            continue
        level, title = len(match.group(1)), match.group(2).strip()
        while stack and stack[-1][0] >= level:
            stack.pop()
        stack.append((level, title))
        sections.append(
            _Section(path=tuple(t for _, t in stack), heading=line.strip(), body_lines=[])
        )
    return sections


def _pack(body: str, target_chars: int, overlap_chars: int) -> list[str]:
    """Greedy packing of paragraphs into pieces of at most ``target_chars`` (before overlap)."""
    budget = max(target_chars, CHARS_PER_TOKEN * 16)
    units: list[str] = []
    for raw in _BLANK_LINES.split(body):
        paragraph = raw.strip()
        if paragraph:
            units.extend(_cut(paragraph, budget))

    pieces: list[str] = []
    current: list[str] = []
    size = 0
    for unit in units:
        extra = len(unit) + (2 if current else 0)
        if current and size + extra > budget:
            pieces.append("\n\n".join(current))
            current, size = [], 0
            extra = len(unit)
        current.append(unit)
        size += extra
    if current:
        pieces.append("\n\n".join(current))

    if overlap_chars == 0:
        return pieces
    overlapped = pieces[:1]
    for previous, piece in pairwise(pieces):
        tail = _tail(previous, overlap_chars)
        overlapped.append(f"{tail}\n\n{piece}" if tail else piece)
    return overlapped


def _cut(paragraph: str, budget: int) -> list[str]:
    """Cut an oversized paragraph at whitespace; a single huge word is cut hard."""
    parts: list[str] = []
    rest = paragraph
    while len(rest) > budget:
        cut = rest.rfind(" ", 0, budget + 1)
        if cut <= 0:
            cut = budget
        parts.append(rest[:cut].strip())
        rest = rest[cut:].strip()
    if rest:
        parts.append(rest)
    return parts


def _tail(text: str, overlap_chars: int) -> str:
    """Last ``overlap_chars`` of ``text``, starting at a word boundary."""
    if len(text) <= overlap_chars:
        return text
    start = len(text) - overlap_chars
    boundary = text.find(" ", start)
    if boundary == -1:
        return text[start:]
    return text[boundary + 1 :].strip()
