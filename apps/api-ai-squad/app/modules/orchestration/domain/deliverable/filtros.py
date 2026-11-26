"""The Jinja filters of the readout as plain functions (legacy D:85-125).

The infrastructure renderer registers them as ``clean_refs`` and ``committee_order``; the
domain never imports Jinja.
"""

import re
import unicodedata
from typing import Any

from .comum import ESPACO_ORFAO_RE, FONTE_CLEAN_RE, PREMISSA_TAG_RE

_ESPACOS_RE = re.compile(r"[ \t]{2,}")


def clean_refs(value: Any) -> Any:
    """Provenance hygiene at render time (D:85-91): drops ``[fonte: …]``, turns
    ``[premissa: x]`` into ``(premissa: x)`` and fixes the orphan spaces. Non-strings pass."""
    if not isinstance(value, str):
        return value
    s = FONTE_CLEAN_RE.sub("", value)
    s = PREMISSA_TAG_RE.sub(lambda m: f"(premissa: {m.group(1).strip()})", s)
    s = ESPACO_ORFAO_RE.sub(r"\1", s)
    return _ESPACOS_RE.sub(" ", s).strip()


#: Reading order of the opportunity-committee lenses (D:100), mirrors the front's
#: ``COMMITTEE_LENS_ORDER``.
LENS_ORDER = ("cliente", "crescimento", "viabilidade", "parceria", "regulatoria", "setorial")


def lens_rank(nome: Any) -> int:
    """Reading position by the criterion NAME (D:103-112): accent-free stem match (the last
    letter of the key is dropped). Unknown names go to the end."""
    crua = unicodedata.normalize("NFD", str(nome or ""))
    chave = "".join(c for c in crua if not unicodedata.combining(c)).lower()
    for i, lente in enumerate(LENS_ORDER):
        if lente[:-1] in chave:
            return i
    return len(LENS_ORDER)


def committee_order(criterios: Any) -> list[tuple[int, Any]]:
    """``(original index, criterion)`` in the lens reading order (D:115-125). The index travels
    along because the matrix cell is POSITIONAL; ``sorted`` is stable."""
    if not isinstance(criterios, list):
        return []
    return sorted(
        enumerate(criterios),
        key=lambda par: lens_rank(par[1].get("nome") if isinstance(par[1], dict) else par[1]),
    )
