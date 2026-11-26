"""The vault's shape and the v3 one, each derived from the other (``acervo-modelo-de-dados-vault``).

The body speaks seats (wave B); the v3 payload (roles, members, participants by name) is
still accepted and answered for one version, and the v3 tables are still written
(dual-write). Every function here is the SAME rule the migration ``v4_0012_acervo_aditivo``
used for the backfill, so a save and the backfill agree:

- :func:`seats_from_roles`: one seat per member and one empty seat per role with no member,
  in role → member order (D-9: the seat absorbs the role);
- :func:`phase_seat_ordinals` / :func:`convene`: a participant sits a seat by the agent slug
  OR by the role, as ``session_plan.seat_in_phase`` does (D-2);
- :func:`legacy_roles` / :func:`legacy_members` / :func:`legacy_participants`: the way back,
  for the v3 payload read for one more version and the v3 tables kept until wave C;
- :func:`dossier_lines`: one line per (dossier, purpose), in the body's order; a dossier with
  no file is one line with no file (= the whole dossier, D-7);
- :func:`phase_vault_columns`: ``hitl``/``gate``/``budget`` in the vault's terms
  (participation, checkpoint, word budget) and the two wildcards;
- :func:`quality_gate_block`: the ``verificacao`` block, ``None`` when nothing is declared;
- :func:`fontes`: a source string is promoted to ``{"ref": …}``;
- :func:`human_validation_block` / :func:`human_validation_from`: the method's
  ``validacao-humana`` as stored (``{grau, motivo}``, ``None`` = the card does not declare it).
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace

from app.modules.admin.domain.entities import (
    AgentDossierLink,
    HumanReview,
    HumanValidation,
    SquadBody,
    SquadMember,
    SquadPhase,
    SquadRole,
    SquadSeat,
    ValidationDegree,
)
from app.modules.admin.domain.errors import InvalidBodyError
from app.modules.admin.domain.json_types import JsonObject

PARTICIPANTS_ALL = "all"
SYNTHESIZER_PARTICIPANT = "synthesizer"

#: ``hitl`` → the vault's ``participacao``: ``manual`` and ``sempre`` are the gate;
#: ``sempre`` also stops in Auto (``pausa_obrigatoria``).
_PARTICIPATION = {
    HumanReview.NEVER: "none",
    HumanReview.MANUAL: "gate",
    HumanReview.ALWAYS: "gate",
}


def fontes(sources: Iterable[str]) -> list[JsonObject]:
    """Source strings as ``Fonte`` objects (only ``ref``), in order."""
    return [{"ref": s} for s in sources]


def seats_from_roles(
    roles: Sequence[SquadRole], members: Sequence[SquadMember]
) -> tuple[SquadSeat, ...]:
    by_role: dict[str, list[SquadMember]] = {}
    for member in members:
        by_role.setdefault(member.role_id, []).append(member)
    seats: list[SquadSeat] = []
    for role in sorted(roles, key=lambda r: (r.ordinal, r.role_id)):
        sitting: list[SquadMember | None] = [
            *sorted(by_role.get(role.role_id, ()), key=lambda m: m.ordinal)
        ]
        for seated in sitting or [None]:
            seats.append(
                SquadSeat(
                    ordinal=len(seats),
                    agent_slug=seated.agent_slug if seated else None,
                    archetype=role.archetype,
                    focus=role.hint or None,
                    dossier_slug=seated.dossier_slug if seated else None,
                    legacy_role_id=role.role_id,
                )
            )
    return tuple(seats)


def phase_seat_ordinals(participants: Iterable[str], seats: Sequence[SquadSeat]) -> tuple[int, ...]:
    """The seats a phase convenes by name (``all`` is a flag, not a name)."""
    names = _names(participants) - {PARTICIPANTS_ALL}
    return tuple(
        s.ordinal
        for s in seats
        if (s.legacy_role_id or "") in names or (s.agent_slug or "") in names
    )


def orphan_participants(participants: Iterable[str], seats: Sequence[SquadSeat]) -> list[str]:
    """The v3 names a phase cites that no seat answers to (neither its role nor its agent,
    nor ``all``/``synthesizer``). ``convene`` drops them, so the phase would silently convene
    nobody for them: the write refuses them instead (22/10). A vacant seat still answers by
    its role, since a draft may be mid-edit."""
    known = {PARTICIPANTS_ALL, SYNTHESIZER_PARTICIPANT}
    for seat in seats:
        known.update(x for x in (seat.legacy_role_id, seat.agent_slug) if x)
    return sorted(_names(participants) - known)


def convene(
    phase: SquadPhase, participants: Iterable[str], seats: Sequence[SquadSeat]
) -> SquadPhase:
    """A v3 phase (``participants`` by role or agent slug) in seats and wildcards. A name no
    seat answers to is refused (``orphan_participants``): only the write paths convene."""
    orphans = orphan_participants(participants, seats)
    if orphans:
        raise InvalidBodyError(
            [
                f"phase {phase.phase_id!r} cites "
                + ", ".join(repr(o) for o in orphans)
                + ", which is neither a role nor an agent in the cast"
            ]
        )
    names = _names(participants)
    return replace(
        phase,
        seat_ordinals=phase_seat_ordinals(names, seats),
        participants_all=PARTICIPANTS_ALL in names,
        includes_synthesizer=SYNTHESIZER_PARTICIPANT in names,
    )


def from_v3(
    body: SquadBody,
    roles: Sequence[SquadRole],
    members: Sequence[SquadMember],
    participants: Mapping[str, Iterable[str]] | None = None,
) -> SquadBody:
    """A squad written in v3 terms (roles, members, participants by phase id) in seats."""
    seats = seats_from_roles(roles, members)
    by_phase = participants or {}
    return replace(
        body,
        seats=seats,
        phases=tuple(convene(p, by_phase.get(p.phase_id, ()), seats) for p in body.phases),
    )


def _names(participants: Iterable[str]) -> set[str]:
    return {p.strip() for p in participants if p and p.strip()}


# ── the v3 view of the seats (one version of read compat, wave B) ─────────────


def role_key(seat: SquadSeat) -> str:
    """The v3 role of a seat: the one it came from, or one of its own."""
    return seat.legacy_role_id or f"assento-{seat.ordinal}"


def legacy_roles(seats: Sequence[SquadSeat]) -> tuple[SquadRole, ...]:
    roles: dict[str, SquadRole] = {}
    for seat in sorted(seats, key=lambda s: s.ordinal):
        key = role_key(seat)
        if key not in roles:
            roles[key] = SquadRole(key, len(roles), seat.archetype, seat.focus)
    return tuple(roles.values())


def legacy_members(seats: Sequence[SquadSeat]) -> tuple[SquadMember, ...]:
    return tuple(
        SquadMember(s.agent_slug, role_key(s), s.ordinal, s.dossier_slug)
        for s in sorted(seats, key=lambda s: s.ordinal)
        if s.agent_slug
    )


def legacy_participants(phase: SquadPhase, seats: Sequence[SquadSeat]) -> tuple[str, ...]:
    """A role whose every seat sits names the role; a partial one names its agents. A vacant
    seat of a partial role has no name to give and is left out."""
    sitting = set(phase.seat_ordinals)
    names: list[str] = []
    if phase.participants_all:
        names.append(PARTICIPANTS_ALL)
    if phase.includes_synthesizer:
        names.append(SYNTHESIZER_PARTICIPANT)
    by_role: dict[str, list[SquadSeat]] = {}
    for seat in sorted(seats, key=lambda s: s.ordinal):
        by_role.setdefault(role_key(seat), []).append(seat)
    for key, role_seats in by_role.items():
        inside = [s for s in role_seats if s.ordinal in sitting]
        if inside and len(inside) == len(role_seats):
            names.append(key)
        else:
            names.extend(s.agent_slug for s in inside if s.agent_slug)
    return tuple(dict.fromkeys(names))


def phase_vault_columns(phase: SquadPhase) -> JsonObject:
    return {
        "participants_all": phase.participants_all,
        "includes_synthesizer": phase.includes_synthesizer,
        "participation": _PARTICIPATION[phase.hitl],
        "gate_required": phase.hitl is HumanReview.ALWAYS,
        "checkpoint": phase.gate or None,
        "budget_words": phase.budget,
    }


@dataclass(frozen=True, slots=True)
class DossierLineRow:
    ordinal: int
    dossier_slug: str
    purpose: str
    filenames: tuple[str, ...]


def dossier_lines(dossiers: Sequence[AgentDossierLink]) -> tuple[DossierLineRow, ...]:
    lines: list[DossierLineRow] = []
    for link in dossiers:
        groups: dict[str, list[str]] = {}
        for item in link.slices:
            groups.setdefault(item.purpose or "", []).append(item.filename)
        for purpose, filenames in (groups or {"": []}).items():
            lines.append(DossierLineRow(len(lines), link.dossier_slug, purpose, tuple(filenames)))
    return tuple(lines)


def quality_gate_block(
    *, enabled: bool, rubric: str | None, judge: str | None
) -> JsonObject | None:
    """``None`` = no gate (the vault's absent block); otherwise the whole block, with the
    vault's defaults for what v3 does not carry (``amostras: 1``, ``ancoragem: true``)."""
    if not (enabled or rubric or judge):
        return None
    block: JsonObject = {"ativa": enabled, "amostras": 1, "ancoragem": True}
    if rubric:
        block["rubrica"] = rubric
    if judge:
        block["juiz"] = judge
    return block


def human_validation_block(value: HumanValidation | None) -> JsonObject | None:
    if value is None:
        return None
    return {"grau": value.degree.value, "motivo": value.reason}


def human_validation_from(block: Mapping[str, object] | None) -> HumanValidation | None:
    if block is None:
        return None
    return HumanValidation(ValidationDegree(str(block["grau"])), str(block.get("motivo") or ""))
