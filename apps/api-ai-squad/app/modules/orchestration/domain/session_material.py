"""Material a lens may open: dossier slices and method cards (LG-13).

Pure helpers shared by the catalog (refs offered to the lens) and the material reader (content
returned by ``abrir_dossie`` / ``abrir_metodo``). The cleaning rules are the legacy ones, so
the content the model reads is the same the v2 sent:

- slice: ``dossier.py::_strip_noise`` — HTML comments out, the authoring frontmatter keys
  ``dossier``/``slice`` out (``sources`` stays), runs of blank lines collapsed;
- method: ``methods.py::_read`` — the frontmatter out (it is loader metadata).

The ``### {file}`` / ``### {slug}`` heading and the per-file caps are prompt concerns and stay
out of here (they belong to the prompt builder).
"""

import re

# Same bounded patterns as the legacy (``S5852``: no unbounded repetition before a pattern that
# may fail, on adversarial markdown).
_HTML_COMMENT = re.compile(r"[ \t]{0,20}<!--.{0,20000}?-->[ \t]{0,20}\n?", re.DOTALL)
_SLICE_FRONTMATTER = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*\r?\n?", re.DOTALL)
_FRONTMATTER_KEY = re.compile(r"^([A-Za-z_][\w-]*):")
_DROPPED_SLICE_KEYS = frozenset({"dossier", "slice"})
_BLANK_RUNS = re.compile(r"\n{3,}")
_METHOD_FRONTMATTER = re.compile(r"\A---\r?\n.*?\r?\n---\r?\n", re.DOTALL)
# Legacy ``dossier._TITULO_RE`` (apps/api-ai-squad/src/v2/engine/dossier.py:220).
_SLICE_TITLE = re.compile(r"^#\s{1,20}(.{1,400}?)\s{0,20}$", re.MULTILINE)

SLICE_REF_SEPARATOR = "/"


def slice_ref(dossier_slug: str, filename: str) -> str:
    """The catalog key of a slice: ``'<dossier_slug>/<filename>'`` (legacy ``SliceRef.ref``)."""
    return f"{dossier_slug}{SLICE_REF_SEPARATOR}{filename}"


def split_slice_ref(ref: str) -> tuple[str, str] | None:
    """``(dossier_slug, filename)`` of a well-formed ref, else ``None``.

    Both parts must be non-blank; the filename may not contain another separator (the
    legacy dossier folder is flat) and neither part may start with a dot.
    """
    dossier, sep, filename = (ref or "").strip().partition(SLICE_REF_SEPARATOR)
    dossier, filename = dossier.strip(), filename.strip()
    if not sep or not dossier or not filename:
        return None
    if SLICE_REF_SEPARATOR in filename or dossier.startswith(".") or filename.startswith("."):
        return None
    return dossier, filename


def clean_slice_body(text: str | None) -> str:
    """Port of the legacy ``dossier._strip_noise``: authoring noise out, the facts kept."""
    cleaned = _HTML_COMMENT.sub("", text or "")
    match = _SLICE_FRONTMATTER.match(cleaned)
    if match:
        kept: list[str] = []
        dropping = False
        for line in match.group(1).splitlines():
            key = _FRONTMATTER_KEY.match(line)
            if key:
                dropping = key.group(1).lower() in _DROPPED_SLICE_KEYS
            # A line with no key continues the previous one and follows its fate.
            if not dropping:
                kept.append(line)
        block = "---\n" + "\n".join(kept) + "\n---\n" if kept else ""
        cleaned = block + cleaned[match.end() :]
    return _BLANK_RUNS.sub("\n\n", cleaned).strip()


def reader_slice_ref(dossier_slug: str, filename: str) -> str | None:
    """The ref of the slice a reader asked for by URL segments (RT-02), or ``None`` when a
    segment has the wrong shape. Same allow-list as the legacy ``read_slice_for_reader``:
    non-empty, no ``/`` nor ``\\`` and not starting with a dot."""
    for part in (dossier_slug, filename):
        if not part or "/" in part or "\\" in part or part.startswith("."):
            return None
    return slice_ref(dossier_slug, filename)


def slice_title(body: str) -> str:
    """The ``# Title`` of a slice, or ``""`` (legacy ``dossier.slice_title``, dossier.py:223):
    the chip label comes from the text its author wrote, not from the file name."""
    match = _SLICE_TITLE.search(body or "")
    return match.group(1).strip() if match else ""


def clean_method_body(text: str | None) -> str:
    """Port of the legacy ``methods._read``: the card body without its frontmatter."""
    return _METHOD_FRONTMATTER.sub("", text or "").strip()


__all__ = [
    "SLICE_REF_SEPARATOR",
    "clean_method_body",
    "clean_slice_body",
    "reader_slice_ref",
    "slice_ref",
    "slice_title",
    "split_slice_ref",
]
