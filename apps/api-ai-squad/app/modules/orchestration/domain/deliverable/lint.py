"""Surface lint of the structured analysis (legacy D:1560-1649).

Leading provenance debris, clustering suffixes on concept NAMES only, mutilated tags, bold
wrapping, Spanish leaks and literal ``null``.
"""

import re
from typing import Any

from .comum import ESPACO_ORFAO_RE, LEADING_TAG_RE

#: Keys whose value is a concept/idea NAME — the only ones in name matching (D:1571-1573).
CHAVES_DE_NOME = frozenset({"nome", "ideia", "conceito", "territorio", "nome_da_recomendacao"})
#: ``criterios[].nome`` shares the key but never enters name matching (D:1578).
CAMINHO_SEM_CLUSTER = ("criterio",)

LINT_SUBS_NOME: list[tuple[re.Pattern[str], str]] = [
    # Numbered clustering suffix on a concept name ("Microcrédito … (4)"), D:1580-1592.
    (re.compile(r"\s*\(\d+\)\s*$"), ""),
]

LINT_SUBS: list[tuple[re.Pattern[str], str]] = [
    # D:1594-1623, in the legacy order.
    (re.compile(r"^\s*Cluster\s+\d+\s*:\s*"), ""),
    (re.compile(r"^\s*\*\*(.+?)\*\*\s*$"), r"\1"),
    (
        re.compile(r"\**\[\s*(?:fonte|premissa|preissma|hip[oó]tese)\s*\][\s:*]*", re.IGNORECASE),
        "",
    ),
    (re.compile(r"\bConcepto\b"), "Conceito"),
    (re.compile(r"\bconcepto\b"), "conceito"),
    (re.compile(r"\bSectorial\b"), "Setorial"),
    (re.compile(r"\bsectorial\b"), "setorial"),
    (re.compile(r"canibalizaçao"), "canibalização"),
    (re.compile(r"\bnull\b", re.IGNORECASE), "não disponível"),
]


def lint(value: Any, chave: str = "", caminho: str = "") -> Any:
    """Surface lint (D:1626-1649). ``chave``/``caminho`` carry the field name and path so the
    clustering rules run ONLY on concept names; a list of strings inherits the key."""
    if isinstance(value, str):
        value = LEADING_TAG_RE.sub("", value)
        if chave in CHAVES_DE_NOME and not any(t in caminho for t in CAMINHO_SEM_CLUSTER):
            for rx, rep in LINT_SUBS_NOME:
                value = rx.sub(rep, value)
        for rx, rep in LINT_SUBS:
            value = rx.sub(rep, value)
        return ESPACO_ORFAO_RE.sub(r"\1", value)
    if isinstance(value, dict):
        return {k: lint(v, k, f"{caminho}.{k}" if caminho else k) for k, v in value.items()}
    if isinstance(value, list):
        return [lint(v, chave, caminho) for v in value]
    return value
