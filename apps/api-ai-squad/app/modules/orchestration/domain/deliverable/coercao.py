"""Shape alignment of the LLM injection to the example (legacy D:345-540).

Skeleton/merge, coercion (numbers as strings, single item where a list is expected, empty
rows, prose leaves receiving non-strings, hint echoes), normalization of empty values to
``MISSING`` and the optional paths declared by ``_opcionais`` in the ``context.json``.
Nothing is invented: what does not match becomes ``None`` and then ``MISSING``.
"""

import re
from typing import Any

from .comum import MISSING


def skeleton(example: Any) -> Any:
    """Shape of the example with zeroed leaves (D:345-351)."""
    if isinstance(example, dict):
        return {k: skeleton(v) for k, v in example.items()}
    if isinstance(example, list):
        return []
    return None


def merge(base: Any, over: Any) -> Any:
    """Deep merge: dicts merge by key; lists/scalars of ``over`` replace (D:354-361)."""
    if isinstance(base, dict) and isinstance(over, dict):
        out = dict(base)
        for k, v in over.items():
            out[k] = merge(base.get(k), v) if k in base else v
        return out
    return over if over is not None else base


#: Numeric scalar keys (D:372) — only when the example leaf is not a string.
NUMERIC_KEYS = frozenset({"impacto", "viabilidade", "score", "total", "peso", "rank"})
_NUM_RE = re.compile(r"-?\d+(?:[.,]\d+)?")


def coerce_num(value: Any) -> Any:
    """Number, or numeric string (``"80"``, ``"80%"``, ``"4,5"``, ``"nota 3"``) → number (int when
    integral); otherwise ``None``. A bool never becomes a number (D:376-388)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        m = _NUM_RE.search(value.replace(",", "."))
        if m:
            f = float(m.group())
            return int(f) if f.is_integer() else f
    return None


def is_empty(value: Any) -> bool:
    """No real content: ``None``, blank string, or list/dict whose leaves are all empty
    (D:391-402). Numbers and bools count as filled."""
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    if isinstance(value, dict):
        return all(is_empty(v) for v in value.values())
    if isinstance(value, list):
        return all(is_empty(v) for v in value)
    return False


def coerce_lista(tmpl: Any, value: Any) -> list[Any]:
    """Single item where a list is expected is wrapped (D:405-421). A POSITIONAL numeric list
    (matrix cells) keeps its nulls; lists of objects/strings drop 100%-empty items."""
    if isinstance(value, list):
        items = value
    elif is_empty(value):
        items = []
    else:
        items = [value]
    coerced = [coerce(tmpl, v) for v in items]
    if isinstance(tmpl, bool) or not isinstance(tmpl, (int, float)):
        coerced = [c for c in coerced if not is_empty(c)]
    return coerced


def coerce_bool(value: Any) -> bool:
    """D:424-429."""
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        return value.strip().lower() in ("true", "verdadeiro", "sim", "yes", "1")
    return bool(value)


def e_eco_do_hint(example: str, value: Any) -> bool:
    """The model copied the example instruction instead of producing content (D:432-442).
    Only SENTENCES (>= 30 chars) count."""
    return (
        isinstance(value, str) and len(example.strip()) >= 30 and value.strip() == example.strip()
    )


def coerce_folha_de_prosa(example: str, value: Any) -> Any:
    """Text leaf: drops non-text and the hint echo (D:445-457)."""
    if value is not None and not isinstance(value, str):
        return None
    if e_eco_do_hint(example, value):
        return None
    return value


def coerce(example: Any, value: Any, key: str | None = None) -> Any:  # noqa: PLR0911 (literal port)
    """Align what the LLM injected (``value``) to the shape of ``example`` (D:460-484)."""
    if key in NUMERIC_KEYS and not isinstance(example, str):
        return coerce_num(value)
    if isinstance(example, dict):
        src = value if isinstance(value, dict) else {}
        return {k: coerce(ex, src.get(k), k) for k, ex in example.items()}
    if isinstance(example, list):
        return coerce_lista(example[0] if example else None, value)
    if isinstance(example, bool):
        return coerce_bool(value)
    if isinstance(example, (int, float)):
        return coerce_num(value)
    if isinstance(example, str):
        return coerce_folha_de_prosa(example, value)
    return value


def normalize(value: Any, missing: list[str], path: str = "") -> Any:
    """``None``/blank → ``MISSING``, recording the missing path (D:487-497)."""
    if value is None or (isinstance(value, str) and not value.strip()):
        if path:
            missing.append(path)
        return MISSING
    if isinstance(value, dict):
        return {k: normalize(v, missing, f"{path}.{k}" if path else k) for k, v in value.items()}
    if isinstance(value, list):
        return [normalize(v, missing, f"{path}[{i}]") for i, v in enumerate(value)]
    return value


#: Contract metadata key listing the optional paths (D:526).
OPCIONAIS = "_opcionais"
_INDICE_RE = re.compile(r"\[\d+\]")


def e_opcional(path: str, opcionais: frozenset[str]) -> bool:
    """``recomendacao.plano_de_acao[2].parceiro`` matches the index-free pattern (D:529-531)."""
    return _INDICE_RE.sub("", path) in opcionais


def paths_opcionais(example: dict[str, Any]) -> frozenset[str]:
    """Paths declared optional by the contract; absent/malformed → empty (D:534-540)."""
    bruto = example.get(OPCIONAIS)
    if not isinstance(bruto, list):
        return frozenset()
    return frozenset(p for p in bruto if isinstance(p, str) and p.strip())
