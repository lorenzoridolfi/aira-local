"""Caps of the synthesis prior (legacy D:284-342).

⚠ Not the session ``cap`` of ``session_text``: this one ends with ``"\\n[…]"`` (one newline),
the session one with ``"\\n\\n[…]"``. The legacy ``config.SYNTH_PRIOR_*`` values became keyword
arguments with the v2 defaults.
"""

import re

#: Legacy ``SYNTH_PRIOR_SECTION_MAX_CHARS`` default.
SYNTH_PRIOR_SECTION_MAX_CHARS = 5000
#: Legacy ``SYNTH_PRIOR_MAX_CHARS`` default (local profile; 120000 in the cloud profile).
SYNTH_PRIOR_MAX_CHARS = 24000


def cap(text: str, max_chars: int) -> str:
    """Truncate keeping the beginning (D:284-289)."""
    text = text or ""
    if len(text) <= max_chars:
        return text
    return text[:max_chars].rstrip() + "\n[…]"


def cap_prior(
    text: str,
    secoes: list[str] | None = None,
    *,
    section_max_chars: int = SYNTH_PRIOR_SECTION_MAX_CHARS,
    max_chars: int = SYNTH_PRIOR_MAX_CHARS,
) -> str:
    """Per-section + total cap keeping EVERY phase represented (D:292-342).

    ``secoes`` are the REAL phase headers; with them the split is exact
    (``\\n## <phase name>\\n``) and an over-budget total is redistributed as a fair slice per
    phase. Without them the split falls back to the heuristic ``\\n## ``.
    """
    text = text or ""
    alt = "|".join(re.escape(s) for s in (secoes or []) if s)
    # Exact boundary ``\n## <phase name>\n`` with the real names, else the heuristic split.
    parts = re.split(rf"(?=\n## (?:{alt})\r?\n)" if alt else r"(?=\n## )", text)

    capped = [cap(p, section_max_chars) for p in parts]
    if alt and len(capped) > 1:
        total = sum(len(c) for c in capped)
        if total > max_chars:
            fatia = max(1, max_chars // len(capped))
            capped = [cap(c, fatia) for c in capped]
    return cap("".join(capped), max_chars)
