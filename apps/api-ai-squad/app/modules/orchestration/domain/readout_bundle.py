"""What the template deliverable reads from the catalog (DLV-02, QG-04, QG-05).

``ReadoutBundle`` is the published readout template of a squad version with every published
partial, its ``context_schema`` example, the quality-gate rubric and settings and the recipe
the version came from. ``AcervoSlice`` is one published dossier slice of the source collection
the deliverable cites (``_fonte_defect`` and the source chip titles).

``index_templates`` is the legacy ``store_corpus.fetch_visual_bundle`` (``:424-452``) indexing:
each template by its full path AND its basename, refusing two different bodies under the same
basename (one would win silently and the readout would render with the wrong partial).
"""

import json
import posixpath
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

from app.shared.domain.errors import ValidationError


class AmbiguousTemplateError(ValidationError):
    """Two visual artifacts with the same basename and different bodies."""

    code = "ambiguous_template"


@dataclass(frozen=True, slots=True)
class GateConfig:
    """``squad_version.quality_gate_enabled`` / ``quality_gate_judge_model`` (QG-04).

    ``samples`` and ``grounding`` are not stored in the database and keep the v2 defaults
    (1 sample, grounding on) in the service.
    """

    enabled: bool = False
    judge_model: str | None = None


@dataclass(frozen=True, slots=True)
class ReadoutBundle:
    """The readout template of a squad version, ready for the ``DictLoader``."""

    #: Basename of the readout template, the name rendered (``env.get_template(entry)``).
    entry: str
    #: Readout plus every published partial, by full path and by basename.
    templates: Mapping[str, str]
    #: Parsed ``visual_artifact_version.context_schema`` (the legacy ``context.json``: example
    #: and schema, with ``_opcionais``); ``{}`` when empty, as the legacy ``_jobj``.
    context_example: Mapping[str, Any] = field(default_factory=dict)
    #: ``squad_version.recipe_origin`` (``meta.recipe``, the front's ``KIND_BY_RECIPE``).
    recipe: str | None = None
    #: Published ``method_version.body`` of the ``quality_gate_rubric`` method, raw.
    rubric: str | None = None
    gate: GateConfig = field(default_factory=GateConfig)


@dataclass(frozen=True, slots=True)
class AcervoSlice:
    """One published slice of a visible dossier: ``dossier_slug/filename`` and its raw body."""

    dossier_slug: str
    filename: str
    body: str


def index_templates(rows: Iterable[tuple[str, str]]) -> dict[str, str]:
    """``{path: html, basename: html}`` of ``(path, html)`` rows (readout first, then partials).

    Raises ``AmbiguousTemplateError`` when two rows share a basename with different bodies.
    """
    templates: dict[str, str] = {}
    for path, html in rows:
        base = posixpath.basename(path)
        previous = templates.get(base)
        if previous is not None and previous != html:
            raise AmbiguousTemplateError(f"ambiguous visual artifact basename: {base}")
        templates[path] = html
        templates[base] = html
    return templates


def parse_context_schema(value: str | None) -> dict[str, Any]:
    """JSON object in text → dict, ``{}`` when empty (legacy ``store_corpus._jobj``)."""
    if not value:
        return {}
    try:
        parsed = json.loads(value)
    except ValueError as exc:
        raise ValidationError("readout context_schema is not valid JSON") from exc
    if not isinstance(parsed, dict):
        raise ValidationError("readout context_schema is not a JSON object")
    return parsed


__all__ = [
    "AcervoSlice",
    "AmbiguousTemplateError",
    "GateConfig",
    "ReadoutBundle",
    "index_templates",
    "parse_context_schema",
]
