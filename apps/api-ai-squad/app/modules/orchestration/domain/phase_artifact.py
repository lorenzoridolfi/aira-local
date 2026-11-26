"""Content of the artifact of a closed ``graph`` phase (design §5, LG-03, LG-50).

The ``graph`` engine persists, per closed phase, one ``PHASE`` step (``workflow_step_key`` =
phase key, ``SUCCEEDED``) whose ``orch_artifact.content`` is exactly
:meth:`PhaseArtifactContent.to_json`. The session stream reads it back with
:meth:`PhaseArtifactContent.from_json` and sends it as the ``phase`` frame — the same fields as
the legacy v2 ``PhaseArtifact.model_dump()`` (``apps/api-ai-squad/src/v2/engine/models.py``),
minus ``phase_id``/``name``, which come from the plan.

⚠ The content never carries the provider, the model, tokens, cost nor prompts (LG-52):
:meth:`from_json` reads only the known keys and drops anything else. ``used_methods`` (the
methods each lens opened, MET-17) is optional: older artifacts have none, and the legacy
per-seat methods key of CONV-18 (superseded) is dropped on read like any unknown key.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from typing import TypeIs

from app.shared.domain.errors import ValidationError

from .json_types import JsonObject


@dataclass(frozen=True, slots=True)
class PhaseArtifactContent:
    #: The consolidated markdown of the phase: the source of truth of the step.
    text: str
    primitive: str
    #: Names of the agents/lenses that fed the phase (author legend).
    contributors: tuple[str, ...] = ()
    #: Members that really answered vs. members expected (degradation tracking).
    contributors_ok: int = 0
    contributors_total: int = 0
    #: ``False`` when the phase's orchestration call (consolidation, synthesis, round-robin)
    #: failed — degraded even with a full panel.
    phase_ok: bool = True
    #: Methods each lens used (opened) in the phase, per contributor name, in the plan's
    #: seat order (MET-17); empty when no lens used a method.
    used_methods: tuple[tuple[str, tuple[str, ...]], ...] = ()

    def __post_init__(self) -> None:
        if self.contributors_ok < 0 or self.contributors_total < 0:
            raise ValidationError("phase artifact contributor counts must be >= 0")

    def to_json(self) -> JsonObject:
        data: JsonObject = {
            "text": self.text,
            "primitive": self.primitive,
            "contributors": list(self.contributors),
            "contributors_ok": self.contributors_ok,
            "contributors_total": self.contributors_total,
            "phase_ok": self.phase_ok,
        }
        if self.used_methods:
            data["used_methods"] = {name: list(slugs) for name, slugs in self.used_methods}
        return data

    @classmethod
    def from_json(cls, content: JsonObject) -> "PhaseArtifactContent":
        """The content stored by :meth:`to_json`; ``ValidationError`` when it has another shape."""
        text = content.get("text")
        primitive = content.get("primitive")
        contributors = content.get("contributors")
        ok = content.get("contributors_ok")
        total = content.get("contributors_total")
        phase_ok = content.get("phase_ok")
        if not isinstance(text, str) or not isinstance(primitive, str):
            raise ValidationError("phase artifact needs string text and primitive")
        if not isinstance(contributors, list) or not all(
            isinstance(name, str) for name in contributors
        ):
            raise ValidationError("phase artifact contributors must be a list of strings")
        if not _is_int(ok) or not _is_int(total):
            raise ValidationError("phase artifact contributor counts must be integers")
        if not isinstance(phase_ok, bool):
            raise ValidationError("phase artifact phase_ok must be a boolean")
        return cls(
            text=text,
            primitive=primitive,
            contributors=_strings(contributors),
            contributors_ok=ok,
            contributors_total=total,
            phase_ok=phase_ok,
            used_methods=_used(content.get("used_methods")),
        )


def _used(value: object) -> tuple[tuple[str, tuple[str, ...]], ...]:
    """The optional ``used_methods`` map; absent → ``()``, malformed → error."""
    if value is None:
        return ()
    if not isinstance(value, dict) or not all(
        isinstance(slugs, list) and all(isinstance(s, str) for s in slugs)
        for slugs in value.values()
    ):
        raise ValidationError("phase artifact used_methods must map names to slug lists")
    return tuple((str(name), _strings(slugs)) for name, slugs in value.items())


def _is_int(value: object) -> TypeIs[int]:
    return isinstance(value, int) and not isinstance(value, bool)


def _strings(values: Sequence[object]) -> tuple[str, ...]:
    return tuple(str(value) for value in values)
