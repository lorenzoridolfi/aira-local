"""Lenient JSON extraction of LLM answers (legacy D:189-281).

Used by the synthesis fragments and by the judge. :func:`extract_json` RAISES ``ValueError``
(``"sem JSON …"`` / ``"JSON não balanceado …"``); the caller degrades.
"""

import json
import re
from typing import Any

_VIRGULA_SOBRANDO_RE = re.compile(r",(\s*[}\]])")
_CERCA_INICIAL_RE = re.compile(r"^```(?:json)?")
_CERCA_FINAL_RE = re.compile(r"```$")


def loads_lenient(candidate: str) -> Any:
    """``json.loads`` repairing the trailing comma before ``}``/``]`` (D:189-195)."""
    try:
        return json.loads(candidate)
    except json.JSONDecodeError:
        return json.loads(_VIRGULA_SOBRANDO_RE.sub(r"\1", candidate))


def fim_do_objeto(s: str, start: int) -> int | None:
    """Index of the brace that CLOSES the object opened at ``start``, or ``None`` (D:198-230).

    The scan ignores what is inside strings (the judge quotes the deliverable, which is JSON).
    """
    profundidade = 0
    na_string = False
    escapado = False
    for i in range(start, len(s)):
        c = s[i]
        if escapado:
            escapado = False
        elif c == "\\":
            escapado = True
        elif c == '"':
            na_string = not na_string
        elif na_string:
            continue
        elif c == "{":
            profundidade += 1
        elif c == "}":
            profundidade -= 1
            if profundidade == 0:
                return i
    return None


def extract_json(text: str) -> Any:
    """First balanced JSON object of the text, tolerating fences and prose (D:233-281).

    The whole answer is tried first (structured path); then the string-aware scan.
    """
    s = (text or "").strip()
    s = _CERCA_INICIAL_RE.sub("", s).strip()
    s = _CERCA_FINAL_RE.sub("", s).strip()
    if s.startswith("{"):
        try:
            return loads_lenient(s)
        except ValueError:  # json.JSONDecodeError derives from ValueError
            pass  # falls into the scan: it may be JSON followed by prose
    start = s.find("{")
    if start == -1:
        raise ValueError("sem JSON na resposta da síntese")
    fim = fim_do_objeto(s, start)
    if fim is None:
        raise ValueError("JSON não balanceado na resposta da síntese")
    return loads_lenient(s[start : fim + 1])
