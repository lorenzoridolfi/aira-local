"""``SessionCatalog`` and ``SessionMaterial`` over what the v4 admin writes (LG-13, LG-31, LG-32).

The plan is a second view of the same squad version ``SqlAlchemyWorkflowRepository.get_by_id``
projects, with the same visibility rules and helpers (``squad_active``, ``visible_to``,
``seated_experts``, ``load_expert_versions``, ``load_methods``). The squad is only checked for
being active: the session already exists, so its audience is not re-evaluated (AUD-11). Origin
of each field: design §4.

Since ``v4_0012_acervo_aditivo`` (wave A7a of ``acervo-modelo-de-dados-vault``) the cast and
the phases come from the vault's tables:

- seats: ``squad_seat`` in ``ordinal`` order (an empty seat — a draft vacancy — is skipped);
  ``Seat.role_id`` is ``squad_seat.legacy_role_id``, so the step keys a running session
  persisted (``role_id/expert_key``) stay the same;
- who sits in a phase: ``squad_phase_seat``, plus every seat with ``participants_all``; the
  synthesizer with ``includes_synthesizer``.

Seat material:
- methods: ``expert_method`` → published, visible ``method_version`` (``purpose``, ``modes``),
  only when ``uses_methods``;
- slices: only when ``uses_dossiers``, from the lines of the agent's ``## Seus dossiês``
  (``expert_dossier_line``), IN THE CARD'S ORDER (D-7): a line with files gives those files
  with the line's ``purpose``; a line without files gives every published slice of its
  dossier. A seat dossier (``squad_seat.dossier_id``) restricts the seat to the lines of that
  dossier (or, with none, the whole dossier), as the manifest ``dossier:`` restricted the
  legacy card (``dossier.resolve``).

The pin (D-1, ``orch_run_pin``): a ``load_plan`` for a run reads the versions that run pinned;
with none yet (the first load, at START) it uses the published ones and pins them, in the same
session. A pinned version wins over the current published one for the agent (persona and
repertoire), its methods (body, settings) and the slices it may open — the list and, through
``SessionMaterial``, the bodies. An agent ARCHIVED after the start is still left out: archiving
is the admin removing it, not a new version.

Each call opens its own short session; only the first load of a run writes (the pins).
"""

import logging
from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.modules.orchestration.domain.session_material import (
    clean_method_body,
    clean_slice_body,
    slice_ref,
    split_slice_ref,
)
from app.modules.orchestration.domain.session_plan import (
    PARTICIPANTS_ALL,
    SYNTHESIZER_PARTICIPANT,
    PhaseSpec,
    Seat,
    SeatMethod,
    SeatSlice,
    SessionPlan,
    StrategicContext,
    parse_consolidate,
)
from app.modules.orchestration.domain.workflow import HumanReview
from app.shared.domain.errors import ValidationError
from app.shared.domain.ids import EntityId

from .ai_crew_models import (
    DossierRow,
    DossierSliceRow,
    DossierSliceVersionRow,
    ExpertRow,
    ExpertVersionRow,
    MethodRow,
    MethodVersionRow,
    SquadPhaseRow,
    SquadRow,
    SquadVersionRow,
)
from .mappers_catalog import MethodRecord
from .own_models import (
    ExpertDossierLineModel,
    ExpertDossierLineSliceModel,
    ExpertSettingsModel,
    MethodSettingsModel,
    PhaseSettingsModel,
    RunPinModel,
    SquadPhaseSeatModel,
    SquadSeatModel,
)
from .workflow_projection import (
    load_expert_versions,
    load_methods,
    squad_active,
    tenant_first,
    visible_to,
)

logger = logging.getLogger(__name__)

# Legacy defaults of the squad manifest (``loader.load_squad``).
DEFAULT_ORCHESTRATOR_TITLE = "Facilitador"
DEFAULT_LANGUAGE = "pt-BR"
# Role the legacy binds the top-level synthesizer under (``runner._binda_synthesizer``).
SYNTHESIZER_ROLE = "synthesizer"

# ``orch_run_pin.kind``: which ``*_version`` table the pinned id belongs to.
PIN_EXPERT = "expert"
PIN_METHOD = "method"
PIN_SLICE = "dossier_slice"


@dataclass(frozen=True, slots=True)
class _RunPins:
    """What a run pinned, by identity: identity id → version id (D-1)."""

    experts: Mapping[int, int] = field(default_factory=dict)
    methods: Mapping[int, int] = field(default_factory=dict)
    slices: Mapping[int, int] = field(default_factory=dict)

    @property
    def empty(self) -> bool:
        return not (self.experts or self.methods or self.slices)


@dataclass(frozen=True, slots=True)
class _DossierLine:
    dossier_id: int
    #: the line's files, with its purpose; empty = the whole dossier
    slices: tuple[SeatSlice, ...] = ()


@dataclass(frozen=True, slots=True)
class _DossierLines:
    """What the experts of a plan may open, keyed for the per-seat rule."""

    # expert_version_id → its ``## Seus dossiês`` lines, in the card's order
    lines: Mapping[int, tuple[_DossierLine, ...]]
    # dossier id → every published slice
    whole: Mapping[int, tuple[SeatSlice, ...]] = field(default_factory=dict)
    # dossier_slice id → the published version exposed (what a first load pins)
    exposed: Mapping[int, int] = field(default_factory=dict)

    def for_seat(
        self, expert_version_id: int, seat_dossier_id: int | None
    ) -> tuple[SeatSlice, ...]:
        lines = self.lines.get(expert_version_id, ())
        if seat_dossier_id is not None:
            lines = tuple(x for x in lines if x.dossier_id == seat_dossier_id) or (
                _DossierLine(seat_dossier_id),
            )
        out: list[SeatSlice] = []
        seen: set[str] = set()
        for line in lines:
            for item in line.slices or self.whole.get(line.dossier_id, ()):
                if item.ref not in seen:
                    seen.add(item.ref)
                    out.append(item)
        return tuple(out)


class SqlAlchemySessionCatalog:
    """``SessionCatalog`` over ``squad_version`` / ``squad_phase`` / ``squad_expert``."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def load_plan(
        self, workflow_id: int, *, tenant_id: str, run_id: EntityId | None = None
    ) -> SessionPlan | None:
        async with self._sessions() as session:
            head = (
                await session.execute(
                    select(SquadVersionRow, SquadRow)
                    .join(SquadRow, SquadRow.id == SquadVersionRow.squad_id)
                    # the run already exists: only "active" (AUD-11, no audience re-check)
                    .where(SquadVersionRow.id == workflow_id, squad_active())
                )
            ).one_or_none()
            if head is None:
                return None
            version, squad = head
            phases = (
                (
                    await session.execute(
                        select(SquadPhaseRow)
                        .where(SquadPhaseRow.squad_version_id == workflow_id)
                        .order_by(SquadPhaseRow.ordinal, SquadPhaseRow.phase_id)
                    )
                )
                .scalars()
                .all()
            )
            # MET-11: the authored cut per phase, one query per plan; no row = no cut.
            inject_methods: dict[str, int | None] = {
                phase_id: cut
                for phase_id, cut in (
                    await session.execute(
                        select(
                            PhaseSettingsModel.phase_id, PhaseSettingsModel.inject_methods
                        ).where(PhaseSettingsModel.squad_version_id == workflow_id)
                    )
                )
            }
            pins = await _read_pins(session, run_id) if run_id is not None else _RunPins()
            seated = await _seated(session, workflow_id, tenant_id)
            sitting = await _sitting(session, workflow_id)
            synthesizer = await _synthesizer(session, version, tenant_id)
            experts = [expert for _, expert in seated]
            if synthesizer is not None:
                experts.append(synthesizer)

            def version_of(expert: ExpertRow) -> int | None:
                return pins.experts.get(expert.id, expert.published_version_id)

            version_ids = list(
                dict.fromkeys(v for v in (version_of(e) for e in experts) if v is not None)
            )
            versions = await load_expert_versions(session, version_ids)
            methods = await _pinned_methods(
                session,
                await load_methods(
                    session, [v for v in version_ids if versions[v][0].uses_methods], tenant_id
                ),
                pins.methods,
            )
            dossier_users = [v for v in version_ids if versions[v][0].uses_dossiers]
            slices = await _load_lines(
                session,
                dossier_users,
                seat_dossiers=[
                    seat.dossier_id
                    for seat, expert in seated
                    if seat.dossier_id is not None and version_of(expert) in dossier_users
                ],
                tenant_id=tenant_id,
                pinned_slices=pins.slices if not pins.empty else None,
            )
            if run_id is not None and pins.empty:
                await _write_pins(
                    session,
                    run_id,
                    experts=version_ids,
                    methods=[r.version.id for records in methods.values() for r in records],
                    slices=list(slices.exposed.values()),
                )

            def build(expert: ExpertRow, role_id: str, seat_dossier: int | None) -> Seat | None:
                expert_version = version_of(expert)
                if expert_version not in versions:
                    return None
                row, settings = versions[expert_version]
                return _seat(
                    expert,
                    row,
                    settings,
                    role_id=role_id,
                    methods=methods.get(row.id, ()) if row.uses_methods else (),
                    slices=slices.for_seat(row.id, seat_dossier) if row.uses_dossiers else (),
                )

            seats: dict[int, Seat] = {}
            for seat_row, expert in seated:
                built = build(expert, seat_row.legacy_role_id or "", seat_row.dossier_id)
                if built is not None:
                    seats[seat_row.ordinal] = built
            synth_seat = (
                build(synthesizer, SYNTHESIZER_ROLE, None) if synthesizer is not None else None
            )
        try:
            return SessionPlan(
                squad_name=version.name,
                orchestrator_title=(version.orchestrator_title or "").strip()
                or DEFAULT_ORCHESTRATOR_TITLE,
                language=(version.language or "").strip() or DEFAULT_LANGUAGE,
                context=(version.context or "").strip(),
                posture=tuple(p.strip() for p in version.posture or () if p and p.strip()),
                synthesizer=synth_seat,
                phases=tuple(
                    _phase(
                        phase,
                        _members(phase, seats, sitting.get(phase.phase_id, frozenset())),
                        inject_methods.get(phase.phase_id),
                    )
                    for phase in phases
                ),
                strategic=StrategicContext(
                    context_strategic=version.context_strategic or "",
                    goal=version.objective_goal or "",
                    decision=version.objective_decision or "",
                    truth=version.objective_truth or "",
                ),
                squad_slug=squad.slug,
                personalizar=bool(squad.personalizar),
            )
        except ValidationError:
            logger.warning(
                "session_plan_not_executable",
                extra={"workflow_key": squad.slug, "squad_version_id": version.id},
            )
            return None


class SqlAlchemySessionMaterial:
    """``SessionMaterial`` over ``dossier_slice_version.body`` and ``method_version.body``."""

    def __init__(self, sessions: async_sessionmaker[AsyncSession]) -> None:
        self._sessions = sessions

    async def open_slice(
        self, ref: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        parts = split_slice_ref(ref)
        if parts is None:
            return None
        dossier_slug, filename = parts
        async with self._sessions() as session:
            dossier_id = (
                await session.execute(
                    select(DossierRow.id)
                    .where(DossierRow.slug == dossier_slug, visible_to(DossierRow, tenant_id))
                    .order_by(tenant_first(DossierRow))
                    .limit(1)
                )
            ).scalar_one_or_none()
            if dossier_id is None:
                return None
            of_slice = (
                DossierSliceRow.dossier_id == dossier_id,
                DossierSliceRow.filename == filename,
                DossierSliceRow.removed_at.is_(None),
            )
            pinned = (
                (
                    await session.execute(
                        select(DossierSliceVersionRow.body)
                        .join(
                            DossierSliceRow,
                            DossierSliceRow.id == DossierSliceVersionRow.dossier_slice_id,
                        )
                        .join(RunPinModel, RunPinModel.version_id == DossierSliceVersionRow.id)
                        .where(*of_slice, *_pin_of(run_id, PIN_SLICE))
                    )
                ).first()
                if run_id is not None
                else None
            )
            body = (
                pinned[0]
                if pinned is not None
                else (
                    await session.execute(
                        select(DossierSliceVersionRow.body)
                        .join(
                            DossierSliceRow,
                            DossierSliceRow.published_version_id == DossierSliceVersionRow.id,
                        )
                        .where(*of_slice)
                    )
                ).scalar_one_or_none()
            )
        return clean_slice_body(body) or None

    async def open_method(
        self, slug: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        async with self._sessions() as session:
            if run_id is not None:
                pinned = (
                    await session.execute(
                        select(MethodVersionRow.body)
                        .join(MethodRow, MethodRow.id == MethodVersionRow.method_id)
                        .join(RunPinModel, RunPinModel.version_id == MethodVersionRow.id)
                        .where(
                            MethodRow.slug == slug.strip(),
                            visible_to(MethodRow, tenant_id),
                            *_pin_of(run_id, PIN_METHOD),
                        )
                        .order_by(tenant_first(MethodRow))
                        .limit(1)
                    )
                ).first()
                if pinned is not None:
                    return clean_method_body(pinned[0]) or None
            body = (
                await session.execute(
                    select(MethodVersionRow.body)
                    .join(MethodRow, MethodRow.published_version_id == MethodVersionRow.id)
                    .where(MethodRow.slug == slug.strip(), visible_to(MethodRow, tenant_id))
                    .order_by(tenant_first(MethodRow))
                    .limit(1)
                )
            ).scalar_one_or_none()
        return clean_method_body(body) or None


# ── helpers ──────────────────────────────────────────────────────────────────


def _pin_of(run_id: EntityId, kind: str) -> tuple[Any, ...]:
    return (RunPinModel.run_id == run_id, RunPinModel.kind == kind)


async def _read_pins(session: AsyncSession, run_id: EntityId) -> _RunPins:
    """The versions ``run_id`` pinned, keyed by their identity."""

    async def pinned(identity: Any, version_id: Any, kind: str) -> dict[int, int]:
        rows = await session.execute(
            select(identity, version_id)
            .join(RunPinModel, RunPinModel.version_id == version_id)
            .where(*_pin_of(run_id, kind))
        )
        return {int(i): int(v) for i, v in rows}

    return _RunPins(
        experts=await pinned(ExpertVersionRow.expert_id, ExpertVersionRow.id, PIN_EXPERT),
        methods=await pinned(MethodVersionRow.method_id, MethodVersionRow.id, PIN_METHOD),
        slices=await pinned(
            DossierSliceVersionRow.dossier_slice_id, DossierSliceVersionRow.id, PIN_SLICE
        ),
    )


async def _write_pins(
    session: AsyncSession,
    run_id: EntityId,
    *,
    experts: Iterable[int],
    methods: Iterable[int],
    slices: Iterable[int],
) -> None:
    """Pin what the first load of a run used. Idempotent: two first loads racing (a lease
    lost mid-START) pin the same published versions."""
    rows = [
        {"run_id": run_id, "kind": kind, "version_id": version_id}
        for kind, ids in ((PIN_EXPERT, experts), (PIN_METHOD, methods), (PIN_SLICE, slices))
        for version_id in dict.fromkeys(ids)
    ]
    if not rows:
        return
    await session.execute(pg_insert(RunPinModel).values(rows).on_conflict_do_nothing())
    await session.commit()


async def _pinned_methods(
    session: AsyncSession,
    methods: Mapping[int, list[MethodRecord]],
    pinned: Mapping[int, int],
) -> dict[int, list[MethodRecord]]:
    """The published method records with the run's pinned version swapped in (D-1)."""
    stale = {
        pinned[r.identity.id]
        for records in methods.values()
        for r in records
        if r.identity.id in pinned and pinned[r.identity.id] != r.version.id
    }
    if not stale:
        return dict(methods)
    found = {
        v.id: (v, s)
        for v, s in await session.execute(
            select(MethodVersionRow, MethodSettingsModel)
            .outerjoin(
                MethodSettingsModel, MethodSettingsModel.method_version_id == MethodVersionRow.id
            )
            .where(MethodVersionRow.id.in_(stale))
        )
    }
    out: dict[int, list[MethodRecord]] = {}
    for expert_version, records in methods.items():
        out[expert_version] = []
        for record in records:
            swap = found.get(pinned.get(record.identity.id, record.version.id))
            out[expert_version].append(
                replace(record, version=swap[0], settings=swap[1]) if swap else record
            )
    return out


async def _synthesizer(
    session: AsyncSession, version: SquadVersionRow, tenant_id: str
) -> ExpertRow | None:
    """``synthesizer_fallback_expert_id`` when visible and published (LG-15)."""
    if version.synthesizer_fallback_expert_id is None:
        return None
    return (
        await session.execute(
            select(ExpertRow).where(
                ExpertRow.id == version.synthesizer_fallback_expert_id,
                visible_to(ExpertRow, tenant_id),
                ExpertRow.published_version_id.is_not(None),
            )
        )
    ).scalar_one_or_none()


async def _seated(
    session: AsyncSession, version_id: int, tenant_id: str
) -> list[tuple[SquadSeatModel, ExpertRow]]:
    """The occupied seats of a squad version in ``squad_seat.ordinal`` order.

    A vacancy (no agent), an archived, invisible or never-published expert is left out.
    """
    stmt = (
        select(SquadSeatModel, ExpertRow)
        .join(ExpertRow, ExpertRow.id == SquadSeatModel.expert_id)
        .where(
            SquadSeatModel.squad_version_id == version_id,
            visible_to(ExpertRow, tenant_id),
            ExpertRow.published_version_id.is_not(None),
        )
        .order_by(SquadSeatModel.ordinal)
    )
    return [(seat, expert) for seat, expert in await session.execute(stmt)]


async def _sitting(session: AsyncSession, version_id: int) -> dict[str, frozenset[int]]:
    """``squad_phase_seat``: phase id → the seat ordinals it convenes by name."""
    out: dict[str, set[int]] = defaultdict(set)
    for phase_id, ordinal in await session.execute(
        select(SquadPhaseSeatModel.phase_id, SquadPhaseSeatModel.seat_ordinal).where(
            SquadPhaseSeatModel.squad_version_id == version_id
        )
    ):
        out[phase_id].add(ordinal)
    return {k: frozenset(v) for k, v in out.items()}


def _members(
    row: SquadPhaseRow, seats: Mapping[int, Seat], sitting: frozenset[int]
) -> tuple[Seat, ...]:
    """The seats of a phase, in the cast order (``participants_all`` = every seat)."""
    return tuple(
        seat
        for ordinal, seat in sorted(seats.items())
        if row.participants_all or ordinal in sitting
    )


async def _load_lines(
    session: AsyncSession,
    expert_version_ids: Sequence[int],
    *,
    seat_dossiers: Sequence[int],
    tenant_id: str,
    pinned_slices: Mapping[int, int] | None = None,
) -> _DossierLines:
    """The dossier lines of the experts that use dossiers, and the whole published dossiers
    they or the seats may fall back to (visible dossiers, published slices only).

    With ``pinned_slices`` (a pinned run) only the slices the run pinned are listed: a slice
    added to the dossier after the start does not appear mid-session."""
    only_pinned = (
        (DossierSliceRow.id.in_(list(pinned_slices)),) if pinned_slices is not None else ()
    )
    if not expert_version_ids:
        return _DossierLines(lines={})
    line_rows = (
        (
            await session.execute(
                select(ExpertDossierLineModel)
                .join(DossierRow, DossierRow.id == ExpertDossierLineModel.dossier_id)
                .where(
                    ExpertDossierLineModel.expert_version_id.in_(expert_version_ids),
                    visible_to(DossierRow, tenant_id),
                )
                .order_by(ExpertDossierLineModel.expert_version_id, ExpertDossierLineModel.ordinal)
            )
        )
        .scalars()
        .all()
    )
    files: dict[tuple[int, int], list[SeatSlice]] = defaultdict(list)
    exposed: dict[int, int] = {}
    purposes = {(x.expert_version_id, x.ordinal): x.purpose.strip() for x in line_rows}
    for edge, slice_row, dossier in await session.execute(
        select(ExpertDossierLineSliceModel, DossierSliceRow, DossierRow)
        .join(DossierSliceRow, DossierSliceRow.id == ExpertDossierLineSliceModel.dossier_slice_id)
        .join(DossierRow, DossierRow.id == DossierSliceRow.dossier_id)
        .where(
            ExpertDossierLineSliceModel.expert_version_id.in_(expert_version_ids),
            DossierSliceRow.published_version_id.is_not(None),
            DossierSliceRow.removed_at.is_(None),
            *only_pinned,
        )
        .order_by(ExpertDossierLineSliceModel.ordinal)
    ):
        key = (edge.expert_version_id, edge.line_ordinal)
        if key in purposes:
            if slice_row.published_version_id is not None:
                exposed[slice_row.id] = slice_row.published_version_id
            files[key].append(
                SeatSlice(ref=slice_ref(dossier.slug, slice_row.filename), purpose=purposes[key])
            )
    lines: dict[int, list[_DossierLine]] = defaultdict(list)
    for x in line_rows:
        key = (x.expert_version_id, x.ordinal)
        lines[x.expert_version_id].append(_DossierLine(x.dossier_id, tuple(files.get(key, ()))))
    wanted = {x.dossier_id for x in line_rows} | set(seat_dossiers)
    whole: dict[int, list[SeatSlice]] = defaultdict(list)
    if wanted:
        rows = await session.execute(
            select(DossierSliceRow, DossierRow)
            .join(DossierRow, DossierRow.id == DossierSliceRow.dossier_id)
            .join(
                DossierSliceVersionRow,
                DossierSliceVersionRow.id == DossierSliceRow.published_version_id,
            )
            .where(
                DossierSliceRow.dossier_id.in_(wanted),
                DossierSliceRow.removed_at.is_(None),
                visible_to(DossierRow, tenant_id),
                *only_pinned,
            )
            .order_by(DossierSliceVersionRow.ordinal, DossierSliceRow.filename)
        )
        for slice_row, dossier in rows:
            if slice_row.published_version_id is not None:
                exposed[slice_row.id] = slice_row.published_version_id
            whole[dossier.id].append(SeatSlice(ref=slice_ref(dossier.slug, slice_row.filename)))
    return _DossierLines(
        lines={k: tuple(v) for k, v in lines.items()},
        whole={k: tuple(v) for k, v in whole.items()},
        exposed=exposed,
    )


def _seat(
    expert: ExpertRow,
    version: ExpertVersionRow,
    settings: ExpertSettingsModel | None,
    *,
    role_id: str,
    methods: Iterable[MethodRecord],
    slices: tuple[SeatSlice, ...],
) -> Seat:
    """Persona = ``orch_expert_settings.system_prompt`` → ``expert_version.persona``."""
    seat_methods: list[SeatMethod] = []
    seen: set[str] = set()
    for record in methods:
        slug = record.identity.slug
        if slug in seen:
            continue
        seen.add(slug)
        seat_methods.append(
            SeatMethod(
                slug=slug,
                purpose=(record.purpose or "").strip(),
                modes=tuple(m.strip().lower() for m in record.modes if m and m.strip()),
                description=record.version.description or "",
            )
        )
    return Seat(
        expert_key=expert.slug,
        version=version.version,
        name=version.name,
        role_id=role_id,
        persona=((settings.system_prompt if settings else None) or version.persona or ""),
        dossier_slices=slices,
        methods=tuple(seat_methods),
        description=version.description or "",
        archetype=version.archetype or "",
    )


def _phase(
    row: SquadPhaseRow, members: tuple[Seat, ...], inject_methods: int | None = None
) -> PhaseSpec:
    """One ``squad_phase``; ``budget`` is ignored (D-9) and ``writer`` never read (D-12).

    ``members`` come from :func:`_members`; ``participants`` keeps only the wildcards the
    engine still reads (``synthesizer`` for ``wants_synthesizer``).
    ``inject_methods`` comes from ``orch_phase_settings`` (MET-11, ``None`` = no cut).
    """
    participants = (
        *((PARTICIPANTS_ALL,) if row.participants_all else ()),
        *((SYNTHESIZER_PARTICIPANT,) if row.includes_synthesizer else ()),
    )
    return PhaseSpec(
        key=row.phase_id,
        name=row.name or "",
        ordinal=row.ordinal,
        primitive=row.primitive or "",
        members=members,
        tasks=_text_tasks(row.tasks),
        rounds=tuple(r for r in row.rounds or () if r),
        variant=row.variant,
        consolidate=parse_consolidate(row.consolidate),
        gate=row.gate,
        participants=participants,
        artifact=row.artifact,
        human_review=_human_review(row.hitl),
        inject_methods=inject_methods,
    )


def _human_review(hitl: str | None) -> HumanReview:
    """``squad_phase.hitl``; an unknown value never pauses (as the ``loop`` mapper)."""
    try:
        return HumanReview(hitl or HumanReview.NEVER)
    except ValueError:
        return HumanReview.NEVER


def _text_tasks(tasks: Mapping[str, Any] | None) -> dict[str, str]:
    """``squad_phase.tasks`` keeps only text values (the JSONB may hold anything)."""
    return {str(k): v for k, v in (tasks or {}).items() if isinstance(v, str)}


__all__ = [
    "DEFAULT_LANGUAGE",
    "DEFAULT_ORCHESTRATOR_TITLE",
    "SYNTHESIZER_ROLE",
    "SqlAlchemySessionCatalog",
    "SqlAlchemySessionMaterial",
]
