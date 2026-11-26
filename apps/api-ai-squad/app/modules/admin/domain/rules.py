"""Library rules on a write body (v3 contract, spec CRUD-08 and EXEC-01..03).

:func:`validate_body` collects **every** violation and raises one :class:`InvalidBodyError`,
so a client fixes the body in one round trip. Whether an ``output_schema`` is a well-formed
JSON Schema is checked by the ``SchemaChecker`` port; here only its shape (an object schema).
"""

import re
from collections.abc import Callable, Iterable
from typing import Any

from .entities import (
    AgentBody,
    DossierBody,
    EntityBody,
    MethodBody,
    SquadBody,
    SquadMember,
    SquadRole,
)
from .errors import InvalidBodyError

SLUG_PATTERN = re.compile(r"^[a-z0-9][a-z0-9_-]*$")


def validate_body(body: EntityBody) -> None:
    problems: list[str] = []
    if not SLUG_PATTERN.match(body.slug or ""):
        problems.append(
            "invalid slug: use lowercase letters, digits, '-' or '_', "
            "starting with a letter or digit"
        )
    if not (body.name or "").strip():
        problems.append("name must not be blank")
    match body:
        case AgentBody():
            problems += _agent_problems(body)
        case MethodBody():
            problems += _method_problems(body)
        case DossierBody():
            problems += _repeated(body.slices, lambda s: s.filename, "slice")
        case SquadBody():
            problems += _squad_problems(body)
    if problems:
        raise InvalidBodyError(problems)


def check_slices_kept(existing_filenames: Iterable[str], body: DossierBody) -> None:
    """A dossier update must list every existing slice: slices cannot be removed (v3 P-4)."""
    sent = {s.filename for s in body.slices}
    missing = sorted(set(existing_filenames) - sent)
    if missing:
        raise InvalidBodyError(
            ["slices cannot be removed; the body omits: " + ", ".join(repr(m) for m in missing)]
        )


def _agent_problems(body: AgentBody) -> list[str]:
    problems = _repeated(body.methods, lambda m: m.method_slug, "method")
    problems += _repeated(body.dossiers, lambda d: d.dossier_slug, "dossier")
    for link in body.dossiers:
        problems += _repeated(
            link.slices, lambda s: s.filename, f"slice of dossier {link.dossier_slug}"
        )
    problems += _repeated(body.tensions, lambda slug: slug, "tension")
    if body.slug in body.tensions:
        problems.append("an agent cannot be in tension with itself")
    if body.max_tool_calls is not None and body.max_tool_calls < 0:
        problems.append("max_tool_calls must be >= 0")
    return problems


def _method_problems(body: MethodBody) -> list[str]:
    problems = _repeated(body.generates, lambda slug: slug, "module in generates")
    problems += [
        f"generates: invalid module slug {slug!r}"
        for slug in body.generates
        if not SLUG_PATTERN.match(slug)
    ]
    if body.human_validation is not None and not body.human_validation.reason.strip():
        problems.append("human_validation: reason must not be blank")
    schema = body.output_schema
    if schema is not None and schema.get("type") != "object":
        problems.append("output_schema must be a JSON Schema of type 'object'")
    return problems


def vacant_seat_problems(vacant: Iterable[int]) -> list[str]:
    """Publishing requires an agent in every seat (D-9); a draft may keep vacancies."""
    return [f"seat {o} has no agent: publishing requires an agent in every seat" for o in vacant]


def legacy_cast_problems(roles: Iterable[SquadRole], members: Iterable[SquadMember]) -> list[str]:
    """The v3 payload's own rules (``roles`` + ``members``), checked before it becomes seats."""
    roles = tuple(roles)
    problems = _repeated(roles, lambda r: r.role_id, "role")
    known = {r.role_id for r in roles}
    for member in members:
        if member.role_id not in known:
            problems.append(
                f"agent {member.agent_slug!r} sits in role {member.role_id!r}, "
                "which is not in roles"
            )
    return problems


def _squad_problems(body: SquadBody) -> list[str]:
    problems = _repeated(body.seats, lambda s: s.ordinal, "seat")
    problems += _repeated(body.phases, lambda p: p.phase_id, "phase")
    # the engine keys a turn by (role, agent): the same agent twice in one v3 role collides
    problems += _repeated(
        [s for s in body.seats if s.agent_slug and s.legacy_role_id],
        lambda s: f"{s.agent_slug} in role {s.legacy_role_id}",
        "agent",
    )
    seats = {s.ordinal for s in body.seats}
    for phase in body.phases:
        for ordinal in sorted(set(phase.seat_ordinals) - seats):
            problems.append(f"phase {phase.phase_id!r} convenes seat {ordinal}, not in seats")
        if phase.budget is not None and phase.budget < 0:
            problems.append(f"phase {phase.phase_id!r}: budget must be >= 0")
        if phase.inject_methods is not None and phase.inject_methods < 0:
            problems.append(f"phase {phase.phase_id!r}: inject_methods must be >= 0")
    return problems


def _repeated[T](items: Iterable[T], key: Callable[[T], Any], label: str) -> list[str]:
    seen: set[Any] = set()
    problems: list[str] = []
    for item in items:
        value = key(item)
        if value in seen:
            problems.append(f"repeated {label}: {value!r}")
        seen.add(value)
    return problems
