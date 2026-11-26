"""``VersionWriter``: versions, edges, slices and execution settings (v3 §2.6-2.10).

- ``rewrite_draft`` is ``UPDATE … WHERE id = :v AND status = 'draft'``: a published version is
  never touched (INV-10), the number, status and pointer stay.
- ``insert_published`` inserts ``max(version) + 1`` over every version of the identity as
  ``published`` and moves the pointer; ``insert_draft`` (draft-mode save, AD-15) inserts it as
  ``draft`` and leaves the pointer alone (a second draft trips INV-08's unique index →
  ``ConcurrentModificationError``).
- Edges are cleared and re-inserted in the v3 order (``squad_expert`` before ``squad_role``
  because of the INV-05 composite key; ``orch_phase_settings`` before ``squad_phase``).
- Execution settings (``orch_*_settings``) are stored per version, next to the edges.
- Slices are versioned on their own, always ``published``, whatever the dossier status.
- Wave A of the vault model (``v4_0012_acervo_aditivo``) is DUAL-WRITE: next to the v3
  columns and edges, every save also stores the vault's shape derived by
  :mod:`app.modules.admin.domain.acervo` (seats, phase seats, dossier lines, ``Fonte``
  sources, the ``quality_gate`` block, the phase's participation columns).

Database errors become domain errors (:func:`translate_integrity_error`); every insert that
may collide runs in a SAVEPOINT so the surrounding transaction stays usable.
"""

import hashlib
import json
from collections.abc import Sequence
from typing import Any

from sqlalchemy import Table, delete, func, insert, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.application.ports.library import (
    ResolvedReferences,
    SliceChange,
    VersionRef,
)
from app.modules.admin.domain import acervo
from app.modules.admin.domain.entities import (
    INITIAL_SQUAD_ORIGIN,
    AgentBody,
    DossierBody,
    DossierSlice,
    EntityBody,
    EntityKind,
    InheritedValues,
    MethodBody,
    SquadBody,
    VersionStatus,
)
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import (
    AiCrewFeatures,
    next_version_number,
    savepoint,
)
from app.shared.domain.errors import InvalidTransitionError


class SqlAlchemyVersionWriter:
    def __init__(self, session: AsyncSession, features: AiCrewFeatures) -> None:
        self._session = session
        self._features = features

    async def inherited(self, kind: EntityKind, version_id: int) -> InheritedValues:
        match kind:
            case EntityKind.AGENT:
                v = t.expert_version
                model = await self._session.scalar(select(v.c.model).where(v.c.id == version_id))
                return InheritedValues(model=model)
            case EntityKind.SQUAD:
                v = t.squad_version
                row = (
                    await self._session.execute(
                        select(v.c.quality_gate_judge_model, v.c.origin).where(v.c.id == version_id)
                    )
                ).one()
                return InheritedValues(quality_gate_judge_model=row[0], origin=row[1])
            case EntityKind.METHOD | EntityKind.DOSSIER:
                return InheritedValues()

    async def rewrite_draft(
        self,
        kind: EntityKind,
        version_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> None:
        v = t.KIND_TABLES[kind].version
        columns = await self._columns(body, refs, inherited)
        async with savepoint(self._session):
            rewritten = await self._session.scalar(
                update(v)
                .where(v.c.id == version_id, v.c.status == VersionStatus.DRAFT.value)
                .values(**columns, content_hash=content_hash)
                .returning(v.c.id)
            )
        if rewritten is None:
            raise InvalidTransitionError("a published version is immutable")
        await self._clear_edges(kind, version_id)
        await self._write_edges(body, version_id, refs)

    async def insert_published(
        self,
        kind: EntityKind,
        identity_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        ref = await self._insert_version(
            kind,
            identity_id,
            VersionStatus.PUBLISHED,
            body=body,
            refs=refs,
            inherited=inherited,
            content_hash=content_hash,
        )
        kt = t.KIND_TABLES[kind]
        await self._session.execute(
            update(kt.identity)
            .where(kt.identity.c.id == identity_id)
            .values(published_version_id=ref.version_id)
        )
        return ref

    async def insert_draft(
        self,
        kind: EntityKind,
        identity_id: int,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        return await self._insert_version(
            kind,
            identity_id,
            VersionStatus.DRAFT,
            body=body,
            refs=refs,
            inherited=inherited,
            content_hash=content_hash,
        )

    async def _insert_version(
        self,
        kind: EntityKind,
        identity_id: int,
        status: VersionStatus,
        *,
        body: EntityBody,
        refs: ResolvedReferences,
        inherited: InheritedValues,
        content_hash: str,
    ) -> VersionRef:
        """Version ``max + 1`` with its edges; a published one is stamped ``published_at``."""
        kt = t.KIND_TABLES[kind]
        v = kt.version
        columns = await self._columns(body, refs, inherited)
        published = status is VersionStatus.PUBLISHED
        async with savepoint(self._session):
            row = (
                await self._session.execute(
                    insert(v)
                    .values(
                        **columns,
                        **{kt.fk: identity_id},
                        version=next_version_number(v, kt.fk, identity_id),
                        status=status.value,
                        published_at=func.now() if published else None,
                        content_hash=content_hash,
                        source_path=None,
                    )
                    .returning(v.c.id, v.c.version)
                )
            ).one()
        version_id, number = int(row[0]), int(row[1])
        await self._write_edges(body, version_id, refs)
        return VersionRef(version_id, number, status)

    # ── version columns ──────────────────────────────────────────────────────
    async def _columns(
        self, body: EntityBody, refs: ResolvedReferences, inherited: InheritedValues
    ) -> dict[str, Any]:
        match body:
            case AgentBody():
                columns: dict[str, Any] = {
                    "name": body.name,
                    "archetype": body.archetype.value,
                    "description": body.description,
                    "persona": body.persona,
                    "tensions": list(body.tensions),
                    "uses_methods": body.uses_methods,
                    "uses_dossiers": body.uses_dossiers,
                    "uses_datasets": body.uses_datasets,
                    "default_knowledge": list(body.default_knowledge),
                    "model": inherited.model,
                }
                if await self._features.expert_badge(self._session):
                    columns |= {
                        "avatar_url": body.avatar_url,
                        "group_label": body.group_label,
                        "traits": list(body.traits),
                    }
                return columns
            case MethodBody():
                return {
                    "name": body.name,
                    "kind": body.kind.value,
                    "description": body.description,
                    "sources": list(body.sources),
                    "sources_v2": acervo.fontes(body.sources),
                    "modes": list(body.modes),
                    "body": body.body,
                    "gera": list(body.generates),
                    "human_validation": acervo.human_validation_block(body.human_validation),
                }
            case DossierBody():
                return {
                    "name": body.name,
                    "description": body.description,
                    "sources": list(body.sources),
                    "sources_v2": acervo.fontes(body.sources),
                    "index_body": body.index_body,
                }
            case SquadBody():
                fallback = body.synthesizer_fallback_agent_slug
                return {
                    "name": body.name,
                    "description": body.description,
                    "language": body.language,
                    "orchestrator_title": body.orchestrator_title,
                    "context": body.context,
                    "posture": list(body.posture),
                    "backbone": body.backbone,
                    "recipe_origin": body.recipe_origin,
                    "quality_gate_enabled": body.quality_gate_enabled,
                    "objective_goal": body.objective_goal,
                    "objective_decision": body.objective_decision,
                    "objective_truth": body.objective_truth,
                    "context_strategic": body.context_strategic,
                    "deliverable_layout": body.deliverable_layout,
                    "quality_gate_judge_model": inherited.quality_gate_judge_model,
                    "quality_gate": acervo.quality_gate_block(
                        enabled=body.quality_gate_enabled,
                        rubric=body.quality_gate_rubric,
                        judge=inherited.quality_gate_judge_model,
                    ),
                    "origin": inherited.origin or INITIAL_SQUAD_ORIGIN,
                    "synthesizer_fallback_expert_id": refs.agents[fallback] if fallback else None,
                }

    # ── edges and settings ───────────────────────────────────────────────────
    async def _clear_edges(self, kind: EntityKind, version_id: int) -> None:
        by_version: list[tuple[Table, str]]
        match kind:
            case EntityKind.AGENT:
                by_version = [
                    (t.expert_dossier_line_slice, "expert_version_id"),
                    (t.expert_dossier_line, "expert_version_id"),
                    (t.expert_tension, "expert_version_id"),
                    (t.expert_method, "expert_version_id"),
                    (t.expert_dossier, "expert_version_id"),
                    (t.expert_dossier_slice, "expert_version_id"),
                ]
            case EntityKind.METHOD:
                by_version = [(t.method_visual_artifact, "method_version_id")]
            case EntityKind.SQUAD:
                by_version = [
                    (t.squad_phase_seat, "squad_version_id"),
                    (t.squad_seat, "squad_version_id"),
                    (t.orch_phase_settings, "squad_version_id"),
                    (t.squad_expert, "squad_version_id"),
                    (t.squad_role, "squad_version_id"),
                    (t.squad_phase, "squad_version_id"),
                    (t.squad_method, "squad_version_id"),
                    (t.squad_visual_artifact, "squad_version_id"),
                ]
            case EntityKind.DOSSIER:
                by_version = []
        for table, column in by_version:
            await self._session.execute(delete(table).where(table.c[column] == version_id))

    async def _write_edges(
        self, body: EntityBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        match body:
            case AgentBody():
                await self._agent_edges(body, version_id, refs)
            case MethodBody():
                await self._method_edges(body, version_id, refs)
            case SquadBody():
                await self._squad_edges(body, version_id, refs)
            case DossierBody():
                return

    async def _insert(self, table: Table, rows: list[dict[str, Any]]) -> None:
        if rows:
            await self._session.execute(insert(table), rows)

    async def _agent_edges(
        self, body: AgentBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        await self._insert(
            t.expert_method,
            [
                {
                    "expert_version_id": version_id,
                    "method_id": refs.methods[m.method_slug],
                    "purpose": m.purpose,
                    "modes": list(m.modes),
                    "ordinal": m.ordinal,
                }
                for m in body.methods
            ],
        )
        await self._insert(
            t.expert_dossier,
            [
                {"expert_version_id": version_id, "dossier_id": refs.dossiers[d.dossier_slug]}
                for d in body.dossiers
            ],
        )
        await self._insert(
            t.expert_dossier_slice,
            [
                {
                    "expert_version_id": version_id,
                    "dossier_slice_id": refs.slices[(d.dossier_slug, s.filename)],
                    "purpose": s.purpose,
                }
                for d in body.dossiers
                for s in d.slices
            ],
        )
        await self._agent_dossier_lines(body, version_id, refs)
        await self._insert(
            t.expert_tension,
            [
                {"expert_version_id": version_id, "other_expert_id": refs.agents[slug]}
                for slug in body.tensions
                if slug in refs.agents
            ],
        )
        settings = pg_insert(t.orch_expert_settings).values(
            expert_version_id=version_id, max_tool_calls=body.max_tool_calls
        )
        await self._session.execute(
            settings.on_conflict_do_update(
                index_elements=[t.orch_expert_settings.c.expert_version_id],
                set_={"max_tool_calls": settings.excluded.max_tool_calls},
            )
        )

    async def _agent_dossier_lines(
        self, body: AgentBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        lines = acervo.dossier_lines(body.dossiers)
        await self._insert(
            t.expert_dossier_line,
            [
                {
                    "expert_version_id": version_id,
                    "ordinal": line.ordinal,
                    "dossier_id": refs.dossiers[line.dossier_slug],
                    "purpose": line.purpose,
                }
                for line in lines
            ],
        )
        await self._insert(
            t.expert_dossier_line_slice,
            [
                {
                    "expert_version_id": version_id,
                    "line_ordinal": line.ordinal,
                    "dossier_slice_id": refs.slices[(line.dossier_slug, filename)],
                    "ordinal": position,
                }
                for line in lines
                for position, filename in enumerate(line.filenames)
            ],
        )

    async def _method_edges(
        self, body: MethodBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        if body.visual_artifact_path:
            await self._insert(
                t.method_visual_artifact,
                [
                    {
                        "method_version_id": version_id,
                        "visual_artifact_id": refs.visual_artifacts[body.visual_artifact_path],
                    }
                ],
            )
        settings = pg_insert(t.orch_method_settings).values(
            method_version_id=version_id, output_schema=body.output_schema
        )
        await self._session.execute(
            settings.on_conflict_do_update(
                index_elements=[t.orch_method_settings.c.method_version_id],
                set_={"output_schema": settings.excluded.output_schema},
            )
        )

    async def _squad_edges(
        self, body: SquadBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        await self._squad_v3_cast(body, version_id, refs)
        await self._insert(
            t.squad_phase,
            [
                {
                    "squad_version_id": version_id,
                    "phase_id": p.phase_id,
                    "name": p.name,
                    "primitive": p.primitive,
                    "participants": list(acervo.legacy_participants(p, body.seats)),
                    "tasks": dict(p.tasks),
                    "rounds": list(p.rounds),
                    "slots": dict(p.slots),
                    "artifact": p.artifact,
                    "variant": p.variant,
                    "gate": p.gate,
                    "hitl": p.hitl.value,
                    "ordinal": p.ordinal,
                    "task": p.task,
                    "budget": p.budget,
                    "consolidate": p.consolidate,
                    "writer": p.writer,
                    **acervo.phase_vault_columns(p),
                }
                for p in body.phases
            ],
        )
        await self._insert(
            t.orch_phase_settings,
            [
                {
                    "squad_version_id": version_id,
                    "phase_id": p.phase_id,
                    "completion_criteria": p.completion_criteria,
                    "inject_methods": p.inject_methods,
                }
                for p in body.phases
                if p.completion_criteria is not None or p.inject_methods is not None
            ],
        )
        await self._squad_seats(body, version_id, refs)
        if body.quality_gate_rubric:
            await self._insert(
                t.squad_method,
                [
                    {
                        "squad_version_id": version_id,
                        "method_id": refs.methods[body.quality_gate_rubric],
                        "link_kind": t.QUALITY_GATE_RUBRIC,
                    }
                ],
            )
        if body.readout_template:
            await self._insert(
                t.squad_visual_artifact,
                [
                    {
                        "squad_version_id": version_id,
                        "visual_artifact_id": refs.visual_artifacts[body.readout_template],
                        "link_kind": t.READOUT_TEMPLATE,
                    }
                ],
            )

    async def _squad_v3_cast(
        self, body: SquadBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        """``squad_role`` + ``squad_expert``, derived from the seats until wave C. The v3 table
        holds an agent once per version: a repeated agent keeps only its first seat there."""
        await self._insert(
            t.squad_role,
            [
                {
                    "squad_version_id": version_id,
                    "role_id": r.role_id,
                    "archetype": r.archetype.value if r.archetype else None,
                    "hint": r.hint,
                    "ordinal": r.ordinal,
                }
                for r in acervo.legacy_roles(body.seats)
            ],
        )
        first_seat = {m.agent_slug: m for m in reversed(acervo.legacy_members(body.seats))}
        await self._insert(
            t.squad_expert,
            [
                {
                    "squad_version_id": version_id,
                    "expert_id": refs.agents[m.agent_slug],
                    "role_id": m.role_id,
                    "dossier_id": refs.dossiers[m.dossier_slug] if m.dossier_slug else None,
                    "ordinal": m.ordinal,
                }
                for m in sorted(first_seat.values(), key=lambda m: m.ordinal)
            ],
        )

    async def _squad_seats(
        self, body: SquadBody, version_id: int, refs: ResolvedReferences
    ) -> None:
        await self._insert(
            t.squad_seat,
            [
                {
                    "squad_version_id": version_id,
                    "ordinal": seat.ordinal,
                    "expert_id": refs.agents[seat.agent_slug] if seat.agent_slug else None,
                    "archetype": seat.archetype.value if seat.archetype else None,
                    "focus": seat.focus,
                    "dossier_id": refs.dossiers[seat.dossier_slug] if seat.dossier_slug else None,
                    "legacy_role_id": acervo.role_key(seat),
                }
                for seat in body.seats
            ],
        )
        await self._insert(
            t.squad_phase_seat,
            [
                {"squad_version_id": version_id, "phase_id": p.phase_id, "seat_ordinal": ordinal}
                for p in body.phases
                for ordinal in sorted(set(p.seat_ordinals))
            ],
        )

    # ── slices ───────────────────────────────────────────────────────────────
    async def _new_slice(self, dossier_id: int, filename: str) -> int:
        ds = t.dossier_slice
        return _returned_id(
            await self._session.scalar(
                insert(ds).values(dossier_id=dossier_id, filename=filename).returning(ds.c.id)
            )
        )

    async def remove_slice(self, slice_id: int) -> None:
        ds = t.dossier_slice
        await self._session.execute(
            update(ds).where(ds.c.id == slice_id).values(removed_at=func.now())
        )

    async def move_slice(self, slice_id: int, dossier_id: int) -> None:
        ds = t.dossier_slice
        async with savepoint(self._session):
            await self._session.execute(
                update(ds).where(ds.c.id == slice_id).values(dossier_id=dossier_id)
            )

    async def save_slices(
        self, dossier_id: int, slices: Sequence[DossierSlice]
    ) -> tuple[SliceChange, ...]:
        ds, dsv = t.dossier_slice, t.dossier_slice_version
        changes: list[SliceChange] = []
        for data in slices:
            existing = (
                await self._session.execute(
                    select(
                        ds.c.id,
                        dsv.c.status,
                        dsv.c.slice,
                        dsv.c.sources,
                        dsv.c.body,
                        dsv.c.ordinal,
                        dsv.c.description,
                    )
                    .select_from(ds.outerjoin(dsv, dsv.c.dossier_slice_id == ds.c.id))
                    .where(
                        ds.c.dossier_id == dossier_id,
                        ds.c.filename == data.filename,
                        ds.c.removed_at.is_(None),
                    )
                    .order_by((dsv.c.id == ds.c.published_version_id).desc(), dsv.c.version.desc())
                    .limit(1)
                    .with_for_update(of=ds)
                )
            ).first()
            if existing is None:
                slice_id = await self._new_slice(dossier_id, data.filename)
            else:
                slice_id = existing.id
                current = (
                    DossierSlice(
                        filename=data.filename,
                        slice=existing.slice,
                        ordinal=int(existing.ordinal),
                        sources=tuple(existing.sources or ()),
                        body=existing.body,
                        description=existing.description,
                    )
                    if existing.status is not None
                    else None
                )
                if (
                    current is not None
                    and existing.status == VersionStatus.PUBLISHED.value
                    and not current.content_differs(data)
                ):
                    continue
            async with savepoint(self._session):
                row = (
                    await self._session.execute(
                        insert(dsv)
                        .values(
                            dossier_slice_id=slice_id,
                            version=next_version_number(dsv, "dossier_slice_id", int(slice_id)),
                            status=VersionStatus.PUBLISHED.value,
                            published_at=func.now(),
                            content_hash=slice_hash(data),
                            slice=data.slice,
                            sources=list(data.sources),
                            sources_v2=acervo.fontes(data.sources),
                            body=data.body,
                            ordinal=data.ordinal,
                            description=data.description,
                        )
                        .returning(dsv.c.id, dsv.c.version)
                    )
                ).one()
            await self._session.execute(
                update(ds).where(ds.c.id == slice_id).values(published_version_id=row[0])
            )
            changes.append(SliceChange(int(slice_id), int(row[1]), data))
        return tuple(changes)


def _returned_id(value: object) -> int:
    if value is None:
        raise RuntimeError("INSERT … RETURNING returned no row")
    return int(str(value))


def slice_hash(data: DossierSlice) -> str:
    """SHA-256 of the slice as JSON, in the v3 ``hash_de`` format.

    ``description`` (v4_0018) only enters when set, so a slice without one keeps the v3 hash."""
    payload: dict[str, object] = {
        "filename": data.filename,
        "slice": data.slice,
        "sources": list(data.sources),
        "body": data.body,
        "ordinal": data.ordinal,
    }
    if data.description is not None:
        payload["description"] = data.description
    raw = json.dumps(
        payload,
        sort_keys=True,
        ensure_ascii=False,
        separators=(",", ":"),
        default=str,
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
