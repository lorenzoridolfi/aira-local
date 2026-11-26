"""Content of the ``DELIVERABLE`` step artifact of a ``graph`` run (DLV-07, E-8).

The deliverable service persists exactly :meth:`DeliverableArtifactContent.to_json`; the
session stream and the detail (W6) read it back with :meth:`from_json`:

- ``html`` is the rendered readout, ``None`` when the render failed — the run then keeps the
  markdown readout of the synthesis (E-8, legacy ``build_deliverable`` returning ``None``);
- ``data`` is the template context (``meta``, the analysis, ``fontes``, ``degradacao``,
  ``verificacao``…), the front's native deliverable; ``None`` together with ``html``;
- ``degraded`` / ``degraded_reason`` / ``panel_*`` / ``missing_slots`` as the legacy
  ``Deliverable`` model (``v2/engine/models.py``).

⚠ Never the provider, the model, tokens nor prompts (LG-52): ``data`` is the deterministic
context the legacy handed to Jinja.
"""

from dataclasses import dataclass

from app.shared.domain.errors import ValidationError

from .json_types import JsonObject


@dataclass(frozen=True, slots=True)
class DeliverableArtifactContent:
    html: str | None
    data: JsonObject | None
    degraded: bool
    degraded_reason: str = ""
    panel_ok: int = 0
    panel_total: int = 0
    missing_slots: tuple[str, ...] = ()

    @property
    def rendered(self) -> bool:
        """``True`` when the readout rendered: the ``ended`` frame goes out as ``html``."""
        return self.html is not None

    def to_json(self) -> JsonObject:
        return {
            "html": self.html,
            "data": self.data,
            "degraded": self.degraded,
            "degraded_reason": self.degraded_reason,
            "panel_ok": self.panel_ok,
            "panel_total": self.panel_total,
            "missing_slots": list(self.missing_slots),
        }

    @classmethod
    def from_json(cls, content: JsonObject) -> "DeliverableArtifactContent":
        """The content stored by :meth:`to_json`; ``ValidationError`` on another shape."""
        html = content.get("html")
        data = content.get("data")
        degraded = content.get("degraded")
        reason = content.get("degraded_reason", "")
        panel_ok = content.get("panel_ok", 0)
        panel_total = content.get("panel_total", 0)
        missing = content.get("missing_slots", [])
        if html is not None and not isinstance(html, str):
            raise ValidationError("deliverable html must be a string or null")
        if data is not None and not isinstance(data, dict):
            raise ValidationError("deliverable data must be an object or null")
        if not isinstance(degraded, bool) or not isinstance(reason, str):
            raise ValidationError("deliverable degraded must be a boolean, its reason a string")
        if not isinstance(panel_ok, int) or not isinstance(panel_total, int):
            raise ValidationError("deliverable panel counts must be integers >= 0")
        if not _is_count(panel_ok) or not _is_count(panel_total):
            raise ValidationError("deliverable panel counts must be integers >= 0")
        if not isinstance(missing, list) or not all(isinstance(m, str) for m in missing):
            raise ValidationError("deliverable missing_slots must be a list of strings")
        return cls(
            html=html,
            data=data,
            degraded=degraded,
            degraded_reason=reason,
            panel_ok=panel_ok,
            panel_total=panel_total,
            missing_slots=tuple(str(m) for m in missing),
        )


def _is_count(value: int) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and value >= 0


__all__ = ["DeliverableArtifactContent"]
