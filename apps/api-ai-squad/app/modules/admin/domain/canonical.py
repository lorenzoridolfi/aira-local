"""Canonical form of a body: the basis of "nothing changed" and of the content hash.

Same ordering rules as v3 ``escrita.canonico`` (``v3-reference.md`` §2.5):

- agent: ``methods`` by ``(ordinal, method_slug)``, ``dossiers`` by ``dossier_slug`` and the
  slices of each dossier by ``filename``;
- dossier: ``slices`` by ``(ordinal, filename)``;
- squad: ``seats`` by ``ordinal``, ``phases`` by ``(ordinal, phase_id)`` and the seats each
  convenes as a sorted set;
- method: nothing to sort.

Every other list keeps its order (it is meaningful: ``tensions``, ``posture``…). The
execution settings are part of the canonical form, so changing them is a change (EXEC-04).
The hash is SHA-256 of the canonical JSON with ``sort_keys``, ``ensure_ascii=False`` and
``(",", ":")`` separators, the v3 format.
"""

import hashlib
import json
from collections.abc import Mapping
from dataclasses import fields, is_dataclass, replace
from enum import Enum
from typing import Any

from .entities import AgentBody, AgentDossierLink, DossierBody, EntityBody, MethodBody, SquadBody
from .json_types import JsonObject, JsonValue


def canonical(body: EntityBody) -> JsonObject:
    result = _to_json(_sorted(body))
    if not isinstance(result, dict):  # a dataclass always converts to an object
        raise TypeError("canonical form of a body must be a JSON object")
    return result


def same_content(a: EntityBody, b: EntityBody) -> bool:
    return type(a) is type(b) and canonical(a) == canonical(b)


def content_hash(body: EntityBody) -> str:
    raw = json.dumps(
        canonical(body), sort_keys=True, ensure_ascii=False, separators=(",", ":"), default=str
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _sorted(body: EntityBody) -> EntityBody:
    match body:
        case AgentBody():
            return replace(
                body,
                methods=tuple(sorted(body.methods, key=lambda m: (m.ordinal, m.method_slug))),
                dossiers=tuple(
                    replace(d, slices=tuple(sorted(d.slices, key=lambda s: s.filename)))
                    for d in sorted(body.dossiers, key=_dossier_slug)
                ),
            )
        case DossierBody():
            return replace(
                body, slices=tuple(sorted(body.slices, key=lambda s: (s.ordinal, s.filename)))
            )
        case SquadBody():
            return replace(
                body,
                seats=tuple(sorted(body.seats, key=lambda s: s.ordinal)),
                phases=tuple(
                    replace(p, seat_ordinals=tuple(sorted(set(p.seat_ordinals))))
                    for p in sorted(body.phases, key=lambda p: (p.ordinal, p.phase_id))
                ),
            )
        case MethodBody():
            return body


def _dossier_slug(link: AgentDossierLink) -> str:
    return link.dossier_slug


def _to_json(value: Any) -> JsonValue:
    if isinstance(value, Enum):
        result: JsonValue = value.value
        return result
    if is_dataclass(value) and not isinstance(value, type):
        return {f.name: _to_json(getattr(value, f.name)) for f in fields(value)}
    if isinstance(value, Mapping):
        return {str(k): _to_json(v) for k, v in value.items()}
    if isinstance(value, tuple | list):
        return [_to_json(v) for v in value]
    if value is None or isinstance(value, str | int | float | bool):
        return value
    raise TypeError(f"not JSON-serialisable: {type(value).__name__}")
