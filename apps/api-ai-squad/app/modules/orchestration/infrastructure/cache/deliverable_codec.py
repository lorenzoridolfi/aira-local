"""Explicit JSON encoding of the ``ReadoutBundle`` and the source collection kept in the Redis
cache (no pickle).

``DELIVERABLE_CODEC_VERSION`` is part of every deliverable cache key: changing the encoding (or
the domain types it mirrors) must bump it, so entries written by an older deploy are never
decoded.
"""

from typing import Any

from app.modules.orchestration.domain.readout_bundle import AcervoSlice, GateConfig, ReadoutBundle

DELIVERABLE_CODEC_VERSION = "d1"


def _optional_text(value: Any) -> str | None:
    return str(value) if value is not None else None


def encode_bundle(bundle: ReadoutBundle) -> dict[str, Any]:
    return {
        "entry": bundle.entry,
        "templates": dict(bundle.templates),
        "context_example": dict(bundle.context_example),
        "recipe": bundle.recipe,
        "rubric": bundle.rubric,
        "gate": {"enabled": bundle.gate.enabled, "judge_model": bundle.gate.judge_model},
    }


def decode_bundle(data: Any) -> ReadoutBundle:
    if not isinstance(data, dict):
        raise TypeError("cached readout bundle must be an object")
    templates = data["templates"]
    context_example = data["context_example"]
    gate = data["gate"]
    if not isinstance(templates, dict) or not isinstance(context_example, dict):
        raise TypeError("cached readout bundle is malformed")
    if not isinstance(gate, dict):
        raise TypeError("cached readout bundle gate is malformed")
    return ReadoutBundle(
        entry=str(data["entry"]),
        templates={str(k): str(v) for k, v in templates.items()},
        context_example=context_example,
        recipe=_optional_text(data["recipe"]),
        rubric=_optional_text(data["rubric"]),
        gate=GateConfig(
            enabled=bool(gate["enabled"]), judge_model=_optional_text(gate["judge_model"])
        ),
    )


def encode_acervo(slices: tuple[AcervoSlice, ...]) -> list[list[str]]:
    return [[s.dossier_slug, s.filename, s.body] for s in slices]


def decode_acervo(data: Any) -> tuple[AcervoSlice, ...]:
    if not isinstance(data, list):
        raise TypeError("cached source collection must be a list")
    return tuple(
        AcervoSlice(dossier_slug=str(slug), filename=str(filename), body=str(body))
        for slug, filename, body in data
    )
