"""Navigable source inventory behind the reader's source chips (legacy D:1868-2069).

The legacy read the dossier titles and the collection from the disk (``_titulos_do_disco``,
``_fontes_do_disco``). Here they are PARAMETERS — the v4 reads them from ``ai_crew``
(``dossier_slice*``, E-4) — and :func:`titulos_por_arquivo` / :func:`fontes_do_acervo`
rebuild the same maps from ``(slug, file, body)`` triples so the adapter computes them
exactly as the legacy did.
"""

import re
import unicodedata
from collections.abc import Iterable, Iterator
from typing import Any

from .artefatos import PhaseRecord
from .comum import FONTE_TAG_RE

PARECE_ARQUIVO = re.compile(r"\.(md|markdown|txt|pdf)\s*$|/", re.IGNORECASE)
_EXTENSAO_RE = re.compile(r"\.(md|markdown|txt|pdf)$", re.IGNORECASE)
# Legacy ``dossier._TITULO_RE`` (apps/api-ai-squad/src/v2/engine/dossier.py:220).
TITULO_RE = re.compile(r"^#\s{1,20}(.{1,400}?)\s{0,20}$", re.MULTILINE)


def slice_title(body: str) -> str:
    """The ``# Title`` of a slice, or ``""`` (legacy ``dossier.slice_title``, dossier.py:223)."""
    m = TITULO_RE.search(body or "")
    return m.group(1).strip() if m else ""


def titulos_por_arquivo(slices: Iterable[tuple[str, str, str]]) -> dict[str, str]:
    """``{lowercased file name → title}`` from ``(slug, file, body)`` (legacy D:1912-1939).

    Only ``.md`` files with a non-empty title; a later file with the same name overwrites."""
    out: dict[str, str] = {}
    for _slug, arquivo, corpo in slices:
        if not arquivo.endswith(".md"):
            continue
        titulo = slice_title(corpo)
        if titulo:
            out[arquivo.lower()] = titulo
    return out


def fontes_do_acervo(arquivos: Iterable[tuple[str, str]]) -> set[str]:
    """Every dossier file in both citable forms, ``arquivo.md`` and ``slug/arquivo.md``
    (legacy ``_fontes_do_disco``, D:164-184)."""
    out: set[str] = set()
    for slug, arquivo in arquivos:
        if arquivo.endswith(".md"):
            out.add(arquivo)
            out.add(f"{slug}/{arquivo}")
    return out


def strings_de(valor: Any) -> Iterator[str]:
    """Every text inside the structured analysis, depth-first (D:1886-1895)."""
    if isinstance(valor, str):
        yield valor
    elif isinstance(valor, dict):
        for v in valor.values():
            yield from strings_de(v)
    elif isinstance(valor, list):
        for v in valor:
            yield from strings_de(v)


def rotulo_do_filename(ref: str) -> str:
    """Human name derived from the PATH — last resort (D:1898-1909)."""
    base = ref.strip().strip("`").split("/")[-1]
    base = _EXTENSAO_RE.sub("", base)
    base = base.replace("-", " ").replace("_", " ").strip()
    return (base[:1].upper() + base[1:]) if base else ref.strip()


SEPARADOR_DE_TITULO = re.compile(r"\s{1,20}[—–]\s{1,20}|\s{1,20}-\s{1,20}")  # noqa: RUF001
_NAO_SLUG_RE = re.compile(r"[^a-z0-9]+")


def sem_acento(s: str) -> str:
    """D:1945-1948."""
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def rotulo_curto(titulo: str, dossie: str) -> str:
    """The file title cut to what fits a CHIP (D:1951-1974)."""
    partes = [p.strip() for p in SEPARADOR_DE_TITULO.split(titulo.strip(), maxsplit=1)]
    if len(partes) < 2 or not partes[1]:
        return titulo.strip()
    slug_do_primeiro = _NAO_SLUG_RE.sub("-", sem_acento(partes[0]).lower()).strip("-")
    return partes[1] if slug_do_primeiro == dossie.strip().lower() else partes[0]


def rotulo_de_fonte(ref: str, titulos: dict[str, str] | None = None) -> str:
    """Human name of the source: the file ``# Title`` when known, else the path (D:1977-1991)."""
    limpo = ref.strip().strip("`")
    partes = limpo.split("/")
    arquivo = partes[-1].lower()
    do_disco = (titulos or {}).get(arquivo)
    if not do_disco:
        return rotulo_do_filename(ref)
    return rotulo_curto(do_disco, partes[0] if len(partes) > 1 else "")


G_ID_DE_CITACAO_RE = re.compile(r"^\s*G\d+\s*(?:[,:;–—-]|$)")  # noqa: RUF001
_PREFIXO_DE_CITACAO_RE = re.compile(r"^\s*(?:fonte|premissa)\s*:\s*", re.IGNORECASE)


def refs_da_citacao(valor: str) -> list[str]:
    """The individual citations inside ONE ``[fonte: …]`` tag (D:2005-2014)."""
    out: list[str] = []
    for parte in valor.split(";"):
        ref = _PREFIXO_DE_CITACAO_RE.sub("", parte)
        ref = ref.strip().strip("`").strip()
        if not ref or G_ID_DE_CITACAO_RE.match(ref):
            continue
        out.append(ref)
    return out


def referencia_navegavel(ref: str, titulos: dict[str, str]) -> dict[str, Any]:
    """A citation becomes the chip the front renders (D:2017-2036)."""
    chave = ref.lower()
    partes = ref.split("/")
    return {
        "id": _NAO_SLUG_RE.sub("-", chave).strip("-"),
        "rotulo": rotulo_de_fonte(ref, titulos),
        "ref": ref,
        "dossie": partes[0] if len(partes) > 1 else "",
        "arquivo": partes[-1] if len(partes) > 1 else "",
        "tipo": "dossie" if PARECE_ARQUIVO.search(ref) else "registro",
        "ancora": None,
    }


def ancora_nos_artefatos(
    vistos: dict[str, dict[str, Any]], artifacts: Iterable[PhaseRecord] | None
) -> None:
    """The anchor is the first session artifact that cites the SAME source (D:2039-2050).

    Legacy ``getattr(a, "artifact", None) or getattr(a, "phase_id", None)``: the empty trail
    name falls back to the phase id."""
    for a in artifacts or []:
        alvo = a.artifact or a.phase_id
        texto = (a.text or "").lower()
        if alvo is None or not texto:
            continue
        for chave, item in vistos.items():
            if item["ancora"] is None and chave in texto:
                item["ancora"] = str(alvo)


def inventario_de_fontes(
    analysis: Any,
    artifacts: Iterable[PhaseRecord] | None,
    titulos: dict[str, str] | None = None,
) -> list[dict[str, Any]]:
    """The sources cited in the deliverable as navigable references, in first-appearance
    order (D:2053-2069). ``titulos`` replaces the legacy ``_titulos_do_disco()``."""
    mapa = titulos or {}
    vistos: dict[str, dict[str, Any]] = {}
    for texto in strings_de(analysis):
        for valor in FONTE_TAG_RE.findall(texto):
            for ref in refs_da_citacao(valor):
                vistos.setdefault(ref.lower(), referencia_navegavel(ref, mapa))
    ancora_nos_artefatos(vistos, artifacts)
    return list(vistos.values())
