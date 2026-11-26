"""``LibraryReader`` over ``ai_crew``: lists and sheets of the current version (v3 §1).

The list of archived items is the same row as the active list, plus ``archived_at``/
``archived_by`` (one column builder for both, so they never drift).

The sheet is rebuilt from the version row plus its edges, slices and the v4 execution
settings of that version (``orch_*_settings``). ``model`` and ``quality_gate_judge_model``
are never read. Edge order follows the v3 queries, which the canonical form also uses.
"""

from collections.abc import Sequence
from typing import Any, cast

from sqlalchemy import RowMapping, Select, and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports.library import SliceChange
from app.modules.admin.domain import acervo
from app.modules.admin.domain.cast import CastCandidate
from app.modules.admin.domain.entities import (
    AgentBody,
    AgentDossierLink,
    AgentMethodLink,
    AgentSliceLink,
    Archetype,
    DossierBody,
    DossierSlice,
    EntityBody,
    EntityKind,
    HumanReview,
    MethodBody,
    MethodKind,
    SquadBody,
    SquadPhase,
    SquadSeat,
    VersionStatus,
)
from app.modules.admin.domain.json_types import JsonObject, JsonValue
from app.modules.admin.domain.scope import LibraryScope
from app.modules.admin.domain.sheet import Sheet, Summary
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import (
    AiCrewFeatures,
    active_in_library,
    current_version_id,
    in_library,
    visible_from,
)
from app.shared.application.pagination import Page, PageRequest, encode_cursor

type Row = RowMapping


def _tuple(value: Sequence[str] | None) -> tuple[str, ...]:
    return tuple(value or ())


def _object(value: object) -> dict[str, JsonValue]:
    return cast(dict[str, JsonValue], value) if isinstance(value, dict) else {}


# The ``visual_artifact`` category of a deliverable template (the legacy corpus ``readout-*``).
READOUT_CATEGORY = "readout"


class SqlAlchemyLibraryReader:
    def __init__(self, session: AsyncSession, features: AiCrewFeatures) -> None:
        self._session = session
        self._features = features

    # ── list ─────────────────────────────────────────────────────────────────
    async def list_page(
        self, kind: EntityKind, scope: LibraryScope, page: PageRequest
    ) -> Page[Summary]:
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        query = (
            select(*await self._summary_columns(kind))
            .select_from(i.join(v, v.c.id == current_version_id(kt)))
            .where(active_in_library(i, scope))
            .order_by(i.c.slug)
            .limit(page.limit + 1)
        )
        position = page.position()
        if position and isinstance(position.get("slug"), str):
            query = query.where(i.c.slug > position["slug"])
        rows = (await self._session.execute(query)).mappings().all()
        items = [_summary(kind, row) for row in rows[: page.limit]]
        more = len(rows) > page.limit
        cursor = encode_cursor({"slug": items[-1].slug}) if more and items else None
        return Page(tuple(items), cursor)

    async def list_readouts(self) -> tuple[str, ...]:
        va = t.visual_artifact
        rows = await self._session.execute(
            select(va.c.path)
            .where(va.c.category == READOUT_CATEGORY, va.c.published_version_id.is_not(None))
            .order_by(va.c.path)
        )
        return tuple(str(path) for (path,) in rows)

    async def list_archived(self, kind: EntityKind, scope: LibraryScope) -> tuple[Summary, ...]:
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        query = (
            select(*await self._summary_columns(kind), i.c.archived_at, i.c.archived_by)
            .select_from(i.join(v, v.c.id == current_version_id(kt)))
            .where(in_library(i, scope), i.c.archived_at.is_not(None))
            .order_by(i.c.slug)
        )
        rows = (await self._session.execute(query)).mappings().all()
        return tuple(_summary(kind, row) for row in rows)

    async def _summary_columns(self, kind: EntityKind) -> list[Any]:
        """The columns of one list row (identity + current version ``v``)."""
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        columns: list[Any] = [
            i.c.id.label("identity_id"),
            i.c.slug,
            v.c.name,
            v.c.description,
            v.c.version,
            v.c.status,
            v.c.created_at,
        ]
        badge = kind is EntityKind.AGENT and await self._features.expert_badge(self._session)
        match kind:
            case EntityKind.AGENT:
                columns.append(v.c.archetype)
                if badge:
                    columns += [v.c.avatar_url, v.c.group_label, v.c.traits]
            case EntityKind.METHOD:
                columns.append(v.c.kind.label("method_kind"))
            case EntityKind.DOSSIER:
                columns.append(
                    select(func.count())
                    .select_from(t.dossier_slice)
                    .where(
                        t.dossier_slice.c.dossier_id == i.c.id,
                        t.dossier_slice.c.removed_at.is_(None),
                    )
                    .scalar_subquery()
                    .label("slices_count")
                )
            case EntityKind.SQUAD:
                columns.append(v.c.origin)
                columns.append(
                    select(func.count())
                    .select_from(t.squad_seat)
                    .where(
                        t.squad_seat.c.squad_version_id == v.c.id,
                        t.squad_seat.c.expert_id.is_not(None),
                    )
                    .scalar_subquery()
                    .label("members_count")
                )
        return columns

    # ── sheet ────────────────────────────────────────────────────────────────
    async def sheet(
        self, kind: EntityKind, slug: str, scope: LibraryScope
    ) -> Sheet[EntityBody] | None:
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        badge = kind is EntityKind.AGENT and await self._features.expert_badge(self._session)
        query = (
            select(i.c.id.label("identity_id"), i.c.slug, *version_columns(kind, badge=badge))
            .select_from(i.join(v, v.c.id == current_version_id(kt)))
            .where(active_in_library(i, scope), i.c.slug == slug)
        )
        return await self._sheet_of(kind, query)

    async def draft_sheet(self, kind: EntityKind, identity_id: int) -> Sheet[EntityBody] | None:
        kt = t.KIND_TABLES[kind]
        i, v = kt.identity, kt.version
        badge = kind is EntityKind.AGENT and await self._features.expert_badge(self._session)
        query = (
            select(i.c.id.label("identity_id"), i.c.slug, *version_columns(kind, badge=badge))
            .select_from(
                i.join(v, and_(v.c[kt.fk] == i.c.id, v.c.status == VersionStatus.DRAFT.value))
            )
            .where(i.c.id == identity_id)
            .order_by(v.c.version.desc())
            .limit(1)
        )
        return await self._sheet_of(kind, query)

    # ── cast candidates ──────────────────────────────────────────────────────
    async def cast_candidates(self, scope: LibraryScope) -> tuple[CastCandidate, ...]:
        """Active agents the scope may seat, current version; the customer's own wins on a
        slug collision (``DISTINCT ON`` with the customer's row first), as in the resolver."""
        kt = t.KIND_TABLES[EntityKind.AGENT]
        i, v = kt.identity, kt.version
        query = (
            select(i.c.slug, v.c.name, v.c.archetype, v.c.description, v.c.tensions)
            .distinct(i.c.slug)
            .select_from(i.join(v, v.c.id == current_version_id(kt)))
            .where(i.c.archived_at.is_(None), visible_from(i, scope))
            .order_by(i.c.slug, i.c.tenant_id.is_(None))
        )
        rows = (await self._session.execute(query)).mappings().all()
        return tuple(
            CastCandidate(
                slug=row["slug"],
                name=row["name"] or "",
                archetype=row["archetype"] or "",
                description=row["description"] or "",
                tensions=tuple(row["tensions"] or ()),
            )
            for row in rows
        )

    async def _sheet_of(self, kind: EntityKind, query: Select[Any]) -> Sheet[EntityBody] | None:
        row = (await self._session.execute(query)).mappings().first()
        if row is None:
            return None
        body = await self.body_of(kind, row)
        return Sheet(
            body=body,
            identity_id=int(row["identity_id"]),
            version_id=int(row["version_id"]),
            version=int(row["version"]),
            status=VersionStatus(row["status"]),
            updated_at=row["created_at"],
            published_at=row["published_at"],
        )

    async def body_of(self, kind: EntityKind, row: Row) -> EntityBody:
        """Body of a version row (``version_id``, ``identity_id``, ``slug`` + its columns)."""
        version_id = int(row["version_id"])
        match kind:
            case EntityKind.AGENT:
                return await self._agent(row, version_id)
            case EntityKind.METHOD:
                return await self._method(row, version_id)
            case EntityKind.DOSSIER:
                return await self._dossier(row)
            case EntityKind.SQUAD:
                return await self._squad(row, version_id)

    async def _agent(self, row: Row, version_id: int) -> AgentBody:
        em, m = t.expert_method, t.method
        methods = (
            (
                await self._session.execute(
                    select(m.c.slug, em.c.purpose, em.c.modes, em.c.ordinal)
                    .select_from(em.join(m, m.c.id == em.c.method_id))
                    .where(em.c.expert_version_id == version_id)
                    .order_by(em.c.ordinal, m.c.slug)
                )
            )
            .mappings()
            .all()
        )
        dossiers = await self._agent_dossiers(version_id)
        max_tool_calls = await self._session.scalar(
            select(t.orch_expert_settings.c.max_tool_calls).where(
                t.orch_expert_settings.c.expert_version_id == version_id
            )
        )
        return AgentBody(
            slug=row["slug"],
            name=row["name"],
            archetype=Archetype(row["archetype"]),
            description=row["description"],
            persona=row["persona"],
            tensions=_tuple(row["tensions"]),
            uses_methods=bool(row["uses_methods"]),
            uses_dossiers=bool(row["uses_dossiers"]),
            uses_datasets=bool(row["uses_datasets"]),
            default_knowledge=_tuple(row["default_knowledge"]),
            avatar_url=row.get("avatar_url"),
            group_label=row.get("group_label"),
            traits=_tuple(row.get("traits")),
            methods=tuple(
                AgentMethodLink(
                    method_slug=x["slug"],
                    ordinal=int(x["ordinal"]),
                    purpose=x["purpose"],
                    modes=_tuple(x["modes"]),
                )
                for x in methods
            ),
            dossiers=dossiers,
            max_tool_calls=int(max_tool_calls) if max_tool_calls is not None else None,
        )

    async def _agent_dossiers(self, version_id: int) -> tuple[AgentDossierLink, ...]:
        """Union of ``expert_dossier`` (the group) and ``expert_dossier_slice`` (v3 §1)."""
        ed, eds, d, ds = t.expert_dossier, t.expert_dossier_slice, t.dossier, t.dossier_slice
        groups = await self._session.scalars(
            select(d.c.slug)
            .select_from(ed.join(d, d.c.id == ed.c.dossier_id))
            .where(ed.c.expert_version_id == version_id)
        )
        found: dict[str, list[AgentSliceLink]] = {slug: [] for slug in groups}
        slices = (
            await self._session.execute(
                select(d.c.slug, ds.c.filename, eds.c.purpose)
                .select_from(
                    eds.join(ds, ds.c.id == eds.c.dossier_slice_id).join(
                        d, d.c.id == ds.c.dossier_id
                    )
                )
                .where(eds.c.expert_version_id == version_id, ds.c.removed_at.is_(None))
            )
        ).all()
        for dossier_slug, filename, purpose in slices:
            found.setdefault(dossier_slug, []).append(AgentSliceLink(filename, purpose))
        return tuple(
            AgentDossierLink(slug, tuple(sorted(links, key=lambda s: s.filename)))
            for slug, links in sorted(found.items())
        )

    async def _method(self, row: Row, version_id: int) -> MethodBody:
        mva, va = t.method_visual_artifact, t.visual_artifact
        path = await self._session.scalar(
            select(va.c.path)
            .select_from(mva.join(va, va.c.id == mva.c.visual_artifact_id))
            .where(mva.c.method_version_id == version_id)
            .order_by(va.c.path)
            .limit(1)
        )
        output_schema = await self._session.scalar(
            select(t.orch_method_settings.c.output_schema).where(
                t.orch_method_settings.c.method_version_id == version_id
            )
        )
        return MethodBody(
            slug=row["slug"],
            name=row["name"],
            kind=MethodKind(row["kind"]),
            description=row["description"],
            sources=_tuple(row["sources"]),
            modes=_tuple(row["modes"]),
            body=row["body"],
            visual_artifact_path=path,
            generates=_tuple(row["gera"]),
            human_validation=acervo.human_validation_from(row["human_validation"]),
            output_schema=cast(JsonObject, output_schema) if output_schema is not None else None,
        )

    async def _dossier(self, row: Row) -> DossierBody:
        slices = await self.current_slices(int(row["identity_id"]))
        return DossierBody(
            slug=row["slug"],
            name=row["name"],
            description=row["description"],
            sources=_tuple(row["sources"]),
            index_body=row["index_body"],
            slices=tuple(s for _, _, s in slices),
        )

    async def current_slices(
        self, dossier_id: int
    ) -> list[tuple[int, VersionStatus, DossierSlice]]:
        """``(slice_id, current status, data)`` of every slice, by ``(ordinal, filename)``."""
        ds, dsv = t.dossier_slice, t.dossier_slice_version
        current = (
            select(dsv.c.id)
            .where(dsv.c.dossier_slice_id == ds.c.id)
            .order_by((dsv.c.id == ds.c.published_version_id).desc(), dsv.c.version.desc())
            .limit(1)
            .correlate(ds)
            .scalar_subquery()
        )
        rows = (
            await self._session.execute(
                select(
                    ds.c.id,
                    ds.c.filename,
                    dsv.c.status,
                    dsv.c.slice,
                    dsv.c.sources,
                    dsv.c.body,
                    dsv.c.ordinal,
                    dsv.c.description,
                )
                .select_from(ds.join(dsv, dsv.c.id == current))
                .where(ds.c.dossier_id == dossier_id, ds.c.removed_at.is_(None))
                .order_by(dsv.c.ordinal, ds.c.filename)
            )
        ).all()
        return [
            (
                int(r.id),
                VersionStatus(r.status),
                DossierSlice(
                    filename=r.filename,
                    slice=r.slice,
                    ordinal=int(r.ordinal),
                    sources=_tuple(r.sources),
                    body=r.body,
                    description=r.description,
                ),
            )
            for r in rows
        ]

    async def _squad(self, row: Row, version_id: int) -> SquadBody:
        s = self._session
        st, e, d = t.squad_seat, t.expert, t.dossier
        seats = (
            await s.execute(
                select(
                    st.c.ordinal,
                    e.c.slug,
                    st.c.archetype,
                    st.c.focus,
                    d.c.slug.label("dossier_slug"),
                    st.c.legacy_role_id,
                )
                .select_from(
                    st.outerjoin(e, e.c.id == st.c.expert_id).outerjoin(
                        d, d.c.id == st.c.dossier_id
                    )
                )
                .where(st.c.squad_version_id == version_id)
                .order_by(st.c.ordinal)
            )
        ).all()
        sitting: dict[str, list[int]] = {}
        for phase_id, ordinal in await s.execute(
            select(t.squad_phase_seat.c.phase_id, t.squad_phase_seat.c.seat_ordinal)
            .where(t.squad_phase_seat.c.squad_version_id == version_id)
            .order_by(t.squad_phase_seat.c.seat_ordinal)
        ):
            sitting.setdefault(phase_id, []).append(int(ordinal))
        ps, sp = t.orch_phase_settings, t.squad_phase
        phases = (
            await s.execute(
                select(sp, ps.c.completion_criteria, ps.c.inject_methods)
                .select_from(
                    sp.outerjoin(
                        ps,
                        and_(
                            ps.c.squad_version_id == sp.c.squad_version_id,
                            ps.c.phase_id == sp.c.phase_id,
                        ),
                    )
                )
                .where(sp.c.squad_version_id == version_id)
                .order_by(sp.c.ordinal, sp.c.phase_id)
            )
        ).mappings()
        rubric = await s.scalar(
            select(t.method.c.slug)
            .select_from(t.squad_method.join(t.method, t.method.c.id == t.squad_method.c.method_id))
            .where(t.squad_method.c.squad_version_id == version_id)
            .order_by(t.method.c.slug)
            .limit(1)
        )
        sva, va = t.squad_visual_artifact, t.visual_artifact
        readout = await s.scalar(
            select(va.c.path)
            .select_from(sva.join(va, va.c.id == sva.c.visual_artifact_id))
            .where(sva.c.squad_version_id == version_id)
            .order_by(va.c.path)
            .limit(1)
        )
        fallback_id = row["synthesizer_fallback_expert_id"]
        fallback = (
            await s.scalar(select(e.c.slug).where(e.c.id == fallback_id))
            if fallback_id is not None
            else None
        )
        return SquadBody(
            slug=row["slug"],
            name=row["name"],
            description=row["description"],
            language=row["language"],
            orchestrator_title=row["orchestrator_title"],
            context=row["context"],
            posture=_tuple(row["posture"]),
            backbone=row["backbone"],
            recipe_origin=row["recipe_origin"],
            quality_gate_enabled=bool(row["quality_gate_enabled"]),
            objective_goal=row["objective_goal"],
            objective_decision=row["objective_decision"],
            objective_truth=row["objective_truth"],
            context_strategic=row["context_strategic"],
            seats=tuple(
                SquadSeat(
                    ordinal=int(r.ordinal),
                    agent_slug=r.slug,
                    archetype=Archetype(r.archetype) if r.archetype else None,
                    focus=r.focus,
                    dossier_slug=r.dossier_slug,
                    legacy_role_id=r.legacy_role_id,
                )
                for r in seats
            ),
            phases=tuple(_phase(p, tuple(sitting.get(p["phase_id"], ()))) for p in phases),
            quality_gate_rubric=rubric,
            readout_template=readout,
            synthesizer_fallback_agent_slug=fallback,
            deliverable_layout=row["deliverable_layout"],
        )

    async def existing_slice_filenames(self, dossier_id: int) -> frozenset[str]:
        names = await self._session.scalars(
            select(t.dossier_slice.c.filename).where(
                t.dossier_slice.c.dossier_id == dossier_id,
                t.dossier_slice.c.removed_at.is_(None),
            )
        )
        return frozenset(names)

    async def live_slice(self, dossier_id: int, filename: str) -> SliceChange | None:
        ds, dsv = t.dossier_slice, t.dossier_slice_version
        row = (
            await self._session.execute(
                select(
                    ds.c.id,
                    dsv.c.version,
                    dsv.c.slice,
                    dsv.c.sources,
                    dsv.c.body,
                    dsv.c.ordinal,
                    dsv.c.description,
                )
                .select_from(ds.join(dsv, dsv.c.dossier_slice_id == ds.c.id))
                .where(
                    ds.c.dossier_id == dossier_id,
                    ds.c.filename == filename,
                    ds.c.removed_at.is_(None),
                )
                .order_by((dsv.c.id == ds.c.published_version_id).desc(), dsv.c.version.desc())
                .limit(1)
            )
        ).first()
        if row is None:
            return None
        return SliceChange(
            int(row.id),
            int(row.version),
            DossierSlice(
                filename=filename,
                slice=row.slice,
                ordinal=int(row.ordinal),
                sources=tuple(row.sources or ()),
                body=row.body,
                description=row.description,
            ),
        )


_NEVER_READ = frozenset({"id", "model", "quality_gate_judge_model", "source_path", "content_hash"})


def version_columns(kind: EntityKind, *, badge: bool) -> list[Any]:
    """Columns of a version row for :meth:`SqlAlchemyLibraryReader.body_of` (never the LLM)."""
    v = t.KIND_TABLES[kind].version
    skip = _NEVER_READ if badge else _NEVER_READ | set(t.EXPERT_BADGE_COLUMNS)
    return [v.c.id.label("version_id"), *(c for c in v.c if c.name not in skip)]


def _phase(p: Row, seat_ordinals: tuple[int, ...]) -> SquadPhase:
    return SquadPhase(
        phase_id=p["phase_id"],
        ordinal=int(p["ordinal"]),
        name=p["name"],
        primitive=p["primitive"],
        seat_ordinals=seat_ordinals,
        participants_all=bool(p["participants_all"]),
        includes_synthesizer=bool(p["includes_synthesizer"]),
        tasks=_object(p["tasks"]),
        rounds=_tuple(p["rounds"]),
        slots=_object(p["slots"]),
        artifact=p["artifact"],
        variant=p["variant"],
        gate=p["gate"],
        hitl=HumanReview(p["hitl"]),
        task=p["task"],
        budget=p["budget"],
        consolidate=p["consolidate"],
        writer=p["writer"],
        completion_criteria=p["completion_criteria"],
        inject_methods=p["inject_methods"],
    )


def _summary(kind: EntityKind, row: Row) -> Summary:
    return Summary(
        kind=kind,
        identity_id=int(row["identity_id"]),
        slug=row["slug"],
        name=row["name"],
        description=row["description"],
        version=int(row["version"]),
        status=VersionStatus(row["status"]),
        updated_at=row["created_at"],
        archetype=row.get("archetype"),
        avatar_url=row.get("avatar_url"),
        group_label=row.get("group_label"),
        traits=_tuple(row.get("traits")) if kind is EntityKind.AGENT else (),
        method_kind=row.get("method_kind"),
        slices_count=int(row["slices_count"]) if kind is EntityKind.DOSSIER else None,
        origin=row.get("origin"),
        members_count=int(row["members_count"]) if kind is EntityKind.SQUAD else None,
        archived_at=row.get("archived_at"),
        archived_by=row.get("archived_by"),
    )
