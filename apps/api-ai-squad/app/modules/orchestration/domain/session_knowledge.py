"""The outcome of a finished session as a document of the client corpus (RAG-04, spec
``api-ai-squad-v4-rag-do-cliente``).

What a later session should find is what this one CONCLUDED: the challenge, the text of each
closed phase (with the gate adjustment the user approved) and the text of the rendered
deliverable. Markdown with one ``##`` per phase, so the RAG chunker cuts it by section and every
passage keeps the phase it came from in its ``section_path``.
"""

from collections.abc import Sequence
from html.parser import HTMLParser

MAX_TITLE_CHALLENGE_CHARS = 90

_BLOCK_TAGS = frozenset(
    {
        "p", "div", "section", "article", "header", "footer", "li", "ul", "ol", "table",
        "tr", "h1", "h2", "h3", "h4", "h5", "h6", "br", "hr", "blockquote", "pre",
    }
)  # fmt: skip
_SKIPPED_TAGS = frozenset({"script", "style", "head", "title", "svg", "noscript"})


class _TextParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self._skipping = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in _SKIPPED_TAGS:
            self._skipping += 1
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n")
        elif tag in {"td", "th"}:
            self.parts.append(" | ")

    def handle_endtag(self, tag: str) -> None:
        if tag in _SKIPPED_TAGS and self._skipping:
            self._skipping -= 1
        elif tag in _BLOCK_TAGS:
            self.parts.append("\n")

    def handle_data(self, data: str) -> None:
        if not self._skipping:
            self.parts.append(data)


def html_to_text(html: str) -> str:
    """The readable text of an HTML readout: no tags, scripts or styles; one line per block."""
    parser = _TextParser()
    parser.feed(html)
    parser.close()
    lines = (" ".join(line.split()) for line in "".join(parser.parts).splitlines())
    out: list[str] = []
    for line in lines:
        if line.strip(" |"):
            out.append(line)
    return "\n".join(out)


def session_knowledge_title(squad_name: str, challenge: str) -> str:
    """``Entregável · <squad> · <challenge…>``: what the lens sees as ``[fonte: …]``."""
    clipped = " ".join(challenge.split())
    if len(clipped) > MAX_TITLE_CHALLENGE_CHARS:
        clipped = clipped[:MAX_TITLE_CHALLENGE_CHARS].rstrip() + "…"
    parts = ["Entregável", squad_name.strip() or "squad"]
    if clipped:
        parts.append(clipped)
    return " · ".join(parts)


def session_knowledge_text(
    *,
    squad_name: str,
    challenge: str,
    phases: Sequence[tuple[str, str]],
    deliverable_html: str | None,
) -> str:
    """The Markdown indexed for the session; empty when nothing was concluded."""
    sections: list[str] = []
    for name, text in phases:
        if text.strip():
            sections.append(f"## {name.strip() or 'Fase'}\n\n{text.strip()}")
    if deliverable_html:
        readout = html_to_text(deliverable_html)
        if readout:
            sections.append(f"## Entregável\n\n{readout}")
    if not sections:
        return ""
    head = f"# {squad_name.strip() or 'Sessão'}"
    if challenge.strip():
        head += f"\n\n**Desafio:** {challenge.strip()}"
    return "\n\n".join([head, *sections])
