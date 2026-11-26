"""``UsageQuery``: who still references an item (v3 §3, "em uso").

Only the **current version** of an identity that is **not archived** counts, whatever its
library (a customer squad that uses a shared agent blocks archiving that agent). Older
versions never count. A squad is never in use.

agent ← ``squad_seat.expert_id``, ``squad_version.synthesizer_fallback_expert_id``
(and, for the purge only, ``expert_tension.other_expert_id``) ·
method ← ``expert_method``, ``squad_method`` · dossier ← ``expert_dossier``,
``expert_dossier_slice`` (through ``dossier_slice``), ``squad_seat.dossier_id``.

``who_pins`` (the purge, PFS-04) uses the same edges over **every** version of **every**
identity, archived ones included: those are the ``RESTRICT`` rows a delete would hit.
``has_runs``: an ``orch_run`` of the squad.
"""

from sqlalchemy import ColumnElement, exists, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.results import Reference
from app.modules.admin.infrastructure.persistence import tables as t
from app.modules.admin.infrastructure.persistence.common import current_version_id


class SqlAlchemyUsageQuery:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def who_uses(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        found: set[Reference] = set()
        for referrer, condition in _referrers(kind, identity_id):
            kt = t.KIND_TABLES[referrer]
            rows = (
                await self._session.execute(
                    select(kt.identity.c.slug, kt.version.c.name)
                    .select_from(
                        kt.identity.join(kt.version, kt.version.c.id == current_version_id(kt))
                    )
                    .where(kt.identity.c.archived_at.is_(None), condition)
                )
            ).all()
            found.update(Reference(referrer, slug, name) for slug, name in rows)
        return tuple(sorted(found))

    async def who_uses_slice(self, slice_id: int) -> tuple[Reference, ...]:
        ev, eds, i = t.expert_version, t.expert_dossier_slice, t.expert
        kt = t.KIND_TABLES[EntityKind.AGENT]
        rows = (
            await self._session.execute(
                select(i.c.slug, ev.c.name)
                .select_from(i.join(ev, ev.c.id == current_version_id(kt)))
                .where(
                    i.c.archived_at.is_(None),
                    exists().where(
                        eds.c.expert_version_id == ev.c.id, eds.c.dossier_slice_id == slice_id
                    ),
                )
            )
        ).all()
        return tuple(sorted({Reference(EntityKind.AGENT, slug, name) for slug, name in rows}))

    async def who_pins(self, kind: EntityKind, identity_id: int) -> tuple[Reference, ...]:
        found: set[Reference] = set()
        for referrer, condition in _referrers(kind, identity_id, pinning=True):
            kt = t.KIND_TABLES[referrer]
            i, v = kt.identity, kt.version
            any_version = select(v.c.id).where(v.c[kt.fk] == i.c.id, condition).exists()
            current = kt.version.alias("current")
            rows = (
                await self._session.execute(
                    select(i.c.slug, current.c.name)
                    .select_from(i.join(current, current.c.id == current_version_id(kt)))
                    .where(any_version)
                )
            ).all()
            found.update(Reference(referrer, slug, name) for slug, name in rows)
        return tuple(sorted(found))

    async def has_runs(self, squad_id: int) -> bool:
        run = t.orch_run
        found = await self._session.scalar(select(exists().where(run.c.squad_id == squad_id)))
        return bool(found)


def _referrers(
    kind: EntityKind, target: int, *, pinning: bool = False
) -> list[tuple[EntityKind, ColumnElement[bool]]]:
    """``(referring kind, condition on its current version row)`` for each edge to ``kind``.
    A tension only pins (its ``RESTRICT`` blocks the purge); it does not make an agent "in
    use" — it is card metadata, never part of a run."""
    ev, sv = t.expert_version, t.squad_version
    se, em, sm, et = t.squad_seat, t.expert_method, t.squad_method, t.expert_tension
    ed, eds, ds = t.expert_dossier, t.expert_dossier_slice, t.dossier_slice
    match kind:
        case EntityKind.AGENT:
            tension = exists().where(
                et.c.expert_version_id == ev.c.id, et.c.other_expert_id == target
            )
            return [
                *([(EntityKind.AGENT, tension)] if pinning else []),
                (
                    EntityKind.SQUAD,
                    or_(
                        exists().where(se.c.squad_version_id == sv.c.id, se.c.expert_id == target),
                        sv.c.synthesizer_fallback_expert_id == target,
                    ),
                ),
            ]
        case EntityKind.METHOD:
            return [
                (
                    EntityKind.AGENT,
                    exists().where(em.c.expert_version_id == ev.c.id, em.c.method_id == target),
                ),
                (
                    EntityKind.SQUAD,
                    exists().where(sm.c.squad_version_id == sv.c.id, sm.c.method_id == target),
                ),
            ]
        case EntityKind.DOSSIER:
            return [
                (
                    EntityKind.AGENT,
                    or_(
                        exists().where(
                            ed.c.expert_version_id == ev.c.id, ed.c.dossier_id == target
                        ),
                        exists().where(
                            eds.c.expert_version_id == ev.c.id,
                            ds.c.id == eds.c.dossier_slice_id,
                            ds.c.dossier_id == target,
                        ),
                    ),
                ),
                (
                    EntityKind.SQUAD,
                    exists().where(se.c.squad_version_id == sv.c.id, se.c.dossier_id == target),
                ),
            ]
        case EntityKind.SQUAD:
            return []
