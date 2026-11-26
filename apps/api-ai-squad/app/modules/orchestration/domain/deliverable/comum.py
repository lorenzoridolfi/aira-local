"""Shared constants and provenance tag regexes (legacy D:44-82, D:1175, D:1467, D:1565).

The quantifiers are bounded on purpose (``python:S5852``, measured in the legacy: 20k spaces
took 6.5 s with ``\\s*``); see the long comment at D:68-79.

QUIRK 1 (``pesquisa.md`` §3): the legacy module defines ``_PREMISSA_TAG_RE`` twice — D:81
(``[^\\]]{0,2000}``, no flag) and D:1175 (``[^\\]]{1,2000}``, ``IGNORECASE``). The second one wins
at call time, so ``_clean_refs`` uses it: ``[premissa:]`` stays intact and ``[PREMISSA: x]`` is
converted. Only the effective (D:1175) definition is ported, as :data:`PREMISSA_TAG_RE`.
"""

import re

#: Normalized value of a field without source (D:44).
MISSING = "não disponível"

# D:80 — removes the whole ``[fonte: …]`` tag with the space on its left (render hygiene).
FONTE_CLEAN_RE = re.compile(r"\s{0,20}\[fonte:[^\]]{0,2000}\]")
# D:1175 — the EFFECTIVE premise tag (quirk 1). Used by ``clean_refs`` and by the sizing check.
PREMISSA_TAG_RE = re.compile(r"\[premissa:\s{0,20}([^\]]{1,2000})\]", re.IGNORECASE)
# D:82 — orphan space before punctuation.
ESPACO_ORFAO_RE = re.compile(r"\s{1,20}([,.;:])")
# D:1467 — source tag WITH content, anywhere in the value (source tooth and chip inventory).
FONTE_TAG_RE = re.compile(r"\[fonte:\s{0,20}([^\]]{1,2000})\]", re.IGNORECASE)
# D:1565 — provenance tag at the START of a value (synthesis debris, removed by the lint).
LEADING_TAG_RE = re.compile(r"^\s*(?:\[(?:fonte|premissa):[^\]]*\]\s*)+")
