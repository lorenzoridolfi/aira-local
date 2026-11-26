"""Pure text functions of the session engine, ported from the legacy v2 (LG-10, LG-18).

Sources: ``apps/api-ai-squad/src/v2/engine/runner.py`` (prior composition, lens slicing,
persona cleaning, record compilation, contribution join, word cap and units) and
``apps/api-ai-squad/src/llm/provider.py`` (``_sanitize``). The ports keep the same output
for the same input; only the tunables (the legacy ``config.*`` values) became parameters,
because the domain does not read settings.

Recipe fields absent from the v4 structure (``inject.*``, ``units``, ``budget`` as word cap)
collapse to the v2 defaults (D-9, D-10).
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Protocol

from app.modules.orchestration.domain.session_plan import PRIMITIVE_SYNTHESIS

# Legacy defaults (``v2/config.py``); the engine passes the configured values.
DEFAULT_PRIOR_DIRECT_MAX_CHARS = 8000
DEFAULT_PRIOR_SUMMARY_MAX_CHARS = 3500
DEFAULT_PRIOR_DIRECT_SYNTHESIS = 3
DEFAULT_ORCH_SECTION_MAX_CHARS = 2800
DEFAULT_ORCH_CONTEXT_MAX_CHARS = 12000


# ── sanitize (llm/provider.py) ───────────────────────────────────────────────

_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)
_DOC_FENCE_RE = re.compile(r"^```[\w-]*[ \t]*\r?\n(.*?)\r?\n?```$", re.DOTALL)
_DASH_REPL = (
    (" —, ", ", "),
    ("—, ", ", "),
    (" — ", ", "),
    ("— ", ", "),
    (" —", ", "),
    ("—", ", "),
)


def strip_think(text: str) -> str:
    return _THINK_RE.sub("", text or "").strip()


def strip_doc_fence(text: str) -> str:
    """Unwrap a fence that covers the WHOLE document; inner code fences stay."""
    m = _DOC_FENCE_RE.match((text or "").strip())
    return m.group(1) if m else (text or "")


def clean_dash(text: str) -> str:
    """Aira voice rule: em dash (U+2014) and horizontal bar (U+2015) become ``, ``.

    En dash (U+2013) and hyphens are untouched.
    """
    s = (text or "").replace("―", "—")
    if "—" not in s:
        return text or ""
    for old, new in _DASH_REPL:
        s = s.replace(old, new)
    return s.replace("  ", " ")


def sanitize(text: str) -> str:
    """Standard cleanup of every LLM output (LG-18): ``<think>``, document fence, dash."""
    return clean_dash(strip_doc_fence(strip_think(text)))


# ── caps and artifact parts (runner.py) ──────────────────────────────────────


def cap(text: str, max_chars: int) -> str:
    """Truncate keeping the beginning (instructions and older phases stay)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n\n[…]"


# Same expression as the legacy ``_RESUMO_RE`` (the grouped lookahead is deliberate).
_RESUMO_RE = re.compile(
    r"(?ims)^##+\s*Resumo\s*$\n(.*?)(?=(?:^##+\s)|\Z)"  # NOSONAR(S6019,S6395)
)

# Separator between the orchestrator header and the verbatim record (``consolidate: record``).
RECORD_HEADING = "## Registro das contribuições (na íntegra)"


def summary_of(text: str, *, max_chars: int = DEFAULT_PRIOR_SUMMARY_MAX_CHARS) -> str:
    """Compressed form of an artifact for the non-direct prior blocks (legacy ``_resumo``).

    Order: the record header, then the ``## Resumo`` block, then a cut of the beginning.
    """
    text = text or ""
    head, marker, _ = text.partition(RECORD_HEADING)
    if marker and head.strip():
        return cap(head.strip(), max_chars)
    m = _RESUMO_RE.search(text)
    body = m.group(1).strip() if m else ""
    return cap(body or text, max_chars)


def header_of(text: str) -> str:
    """The artifact without the verbatim record (legacy ``_cabecalho``)."""
    text = text or ""
    head, marker, _ = text.partition(RECORD_HEADING)
    return head.strip() if marker and head.strip() else text


def record_of(text: str) -> str:
    """Only the verbatim record of an artifact (legacy ``_registro``)."""
    text = text or ""
    _, marker, body = text.partition(RECORD_HEADING)
    return body.strip() if marker and body.strip() else text


# ── prior (LG-10) ────────────────────────────────────────────────────────────


def direct_for(primitive: str, *, synthesis_direct: int = DEFAULT_PRIOR_DIRECT_SYNTHESIS) -> int:
    """How many recent artifacts enter whole: 3 in ``synthesis``, 1 elsewhere (D-10)."""
    return synthesis_direct if primitive == PRIMITIVE_SYNTHESIS else 1


def prior_blocks_for(blocks: Sequence[tuple[str, str, str]]) -> list[tuple[str, str]]:
    """Prior blocks a phase receives: all of them, in order (D-10, no ``inject.prior``).

    ``blocks`` are ``(phase_key, name, text)`` triples; the result drops the key.
    """
    return [(name, text) for _, name, text in blocks]


#: Heading of the user's gate adjustment (legacy v1 ``_bloco_do_prior``): it comes AFTER the
#: phase text and says it replaces it — the model has no other way to know which one holds.
ADJUSTMENT_HEADING = "## Ajuste do facilitador (substitui o acima)"


def with_adjustment(text: str, adjustment: str | None) -> str:
    """``text`` followed by the gate adjustment of its phase, when there is one (HITL-05)."""
    if not adjustment:
        return text
    return f"{text}\n\n{ADJUSTMENT_HEADING}\n{adjustment}"


def compose_prior(
    blocks: Sequence[tuple[str, str]],
    *,
    direct: int = 1,
    record: bool = False,
    direct_max_chars: int = DEFAULT_PRIOR_DIRECT_MAX_CHARS,
    summary_max_chars: int = DEFAULT_PRIOR_SUMMARY_MAX_CHARS,
    adjustments: Mapping[int, str] | None = None,
) -> str:
    """Input of a phase: the last ``direct`` artifacts whole, the older ones summarized.

    ``adjustments`` maps a block index to the user's gate adjustment of that phase, appended
    after the block body (whole or summarized) under :data:`ADJUSTMENT_HEADING`.

    ``record`` (legacy ``inject.record``, always false in the v4, D-10) picks the verbatim
    record instead of the header for the direct blocks.
    """
    if not blocks:
        return ""
    adjustments = adjustments or {}
    cut = max(0, len(blocks) - max(1, direct))
    parts = []
    for i, (name, text) in enumerate(blocks):
        if i < cut:
            body = summary_of(text, max_chars=summary_max_chars)
        else:
            body = cap(record_of(text) if record else header_of(text), direct_max_chars)
        # The adjustment is never summarized with an old phase (HITL-05, DD-3).
        adjustment = adjustments.get(i)
        if adjustment:
            body = with_adjustment(body, cap(adjustment, direct_max_chars))
        parts.append(f"## {name}\n{body}")
    return "\n\n".join(parts)


# ── lens slicing ─────────────────────────────────────────────────────────────

_BLANKS_RE = re.compile(r"\n{3,}")
_LENS_HEAD_RE = re.compile(
    r"^###[ \t]{1,20}.{1,400}?[ \t]{0,20}\(([a-z][a-z0-9_-]{0,100})\)[ \t]{0,20}$"
)


def slice_lens(text: str, role: str, roles: set[str] | frozenset[str]) -> str:
    """The input without the contributions attributed to OTHER session roles.

    Only ``### … (role)`` headings with a known role are cut; any other heading reopens
    the flow. (Unused by default in the v4: ``inject.lens`` does not exist, D-10.)
    """
    if not text or not roles:
        return text
    out: list[str] = []
    skipping = False
    for ln in text.split("\n"):
        if ln.startswith("#"):
            m = _LENS_HEAD_RE.match(ln)
            other = m.group(1) if m else ""
            skipping = bool(other) and other in roles and other != role
        if not skipping:
            out.append(ln)
    return _BLANKS_RE.sub("\n\n", "\n".join(out)).strip()


# ── persona cleaning ─────────────────────────────────────────────────────────

# Same expression as the legacy ``_DECLARACOES_RE``.
_DECLARACOES_RE = re.compile(
    r"(?ims)^##\s+Seus\s+(?:dossi\S*|instrumentos)\s*$.*?(?=(?:^##\s)|\Z)"  # NOSONAR(S6019,S6395)
)
_HTML_COMMENT_RE = re.compile(r"[ \t]{0,20}<!--.{0,20000}?-->[ \t]{0,20}\n?", re.DOTALL)


def _table_only(m: re.Match[str]) -> str:
    """Drop the declaration TABLE and its heading; keep the prose of the section."""
    body = [line for line in m.group(0).splitlines()[1:] if not line.lstrip().startswith("|")]
    text = "\n".join(body).strip()
    return f"\n\n{text}\n\n" if text else ""


def strip_declarations(persona: str) -> str:
    """Persona without the ``## Seus dossiês``/``## Seus instrumentos`` tables and HTML
    authoring comments (legacy ``_strip_declarations``, LG-22)."""
    clean = _HTML_COMMENT_RE.sub("", persona or "")
    return _BLANKS_RE.sub("\n\n", _DECLARACOES_RE.sub(_table_only, clean)).strip()


# ── contributions ────────────────────────────────────────────────────────────


class ContributionLike(Protocol):
    @property
    def agent_name(self) -> str: ...

    @property
    def role(self) -> str: ...

    @property
    def text(self) -> str: ...


@dataclass(frozen=True, slots=True)
class LensContribution:
    """One lens output of a phase (legacy ``PhaseContribution``)."""

    agent_name: str
    role: str
    text: str
    ok: bool = True
    #: Slugs of the methods the lens opened while answering, in opening order (MET-17).
    methods: tuple[str, ...] = ()


def compile_record(contribs: Sequence[ContributionLike]) -> str:
    """The phase contributions VERBATIM with authorship as structure (no LLM)."""
    return "\n\n".join(f"### {c.agent_name} ({c.role})\n{c.text.strip()}" for c in contribs)


def join_contribs(
    contribs: Sequence[ContributionLike],
    *,
    section_max_chars: int = DEFAULT_ORCH_SECTION_MAX_CHARS,
    context_max_chars: int = DEFAULT_ORCH_CONTEXT_MAX_CHARS,
) -> str:
    """Contributions as consolidation input: each capped at a share of the window (floor:
    the section cap), the whole capped at the window."""
    if not contribs:
        return ""
    share = max(section_max_chars, context_max_chars // len(contribs))
    joined = "\n\n".join(f"### {c.agent_name} ({c.role})\n{cap(c.text, share)}" for c in contribs)
    return cap(joined, context_max_chars)


# ── word cap and units (D-9, D-10) ───────────────────────────────────────────


def phase_word_cap(spawn_word_cap: int) -> int:
    """Lens word cap of a phase.

    In the legacy, with the primitives absent from disk (``budget_per_unit = 0``), the cap
    is ``budget:`` of the recipe or ``CREW_SPAWN_WORD_CAP``. ``squad_phase.budget`` is
    ignored in the v4 (D-9), so the cap is the configured ``SPAWN_WORD_CAP`` (0 = no cap).
    """
    return spawn_word_cap


def phase_units() -> int:
    """Record units a lens must have room for: always 1 (D-10, no ``units:`` and an empty
    primitive ``record_unit``)."""
    return 1
