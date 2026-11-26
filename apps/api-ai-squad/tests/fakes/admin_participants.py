"""In-memory ``ParticipantReader``: what the SQL adapter does, over plain lists.

Scope, tenant precedence by slug (resolved before the filters), ``agent_class``,
``group_id``, a literal case-insensitive ``q``, both kinds merged in ONE ``(lower(name), ref)``
order (AD-14), the keyset and the limit.

⚠ ``name_key`` is Python's ``lower()`` and the comparison is Python's code-point order, so
here ``"álvaro"`` sorts after ``"zélia"``. The real order is the database's ICU collation
``und-x-icu`` (``agata``, ``Ágata``, ``álvaro``, ``Ana Oliveira``, ``Analisador``…), which only
the e2e tests exercise; unit tests use unaccented names, where both orders agree.
"""

from collections.abc import Sequence
from dataclasses import dataclass, field

from app.modules.admin.domain.participants import (
    STAKEHOLDER_ARCHETYPE,
    AgentCardRow,
    AgentClass,
    Keyed,
    ParticipantFilter,
    ParticipantPosition,
    ParticipantRow,
    PersonaCardRow,
    PersonaGroupCount,
    ReadScope,
    agent_ref,
    persona_ref,
)


def _contains(q: str | None, *values: str | None) -> bool:
    return q is None or any(q.lower() in (v or "").lower() for v in values)


@dataclass
class InMemoryParticipantReader:
    """``agents`` are active current versions; ``personas`` already carry their group's tenant.
    ``groups`` are the persona groups that exist (``(id, label, description, tenant_id)``)."""

    agent_rows: list[AgentCardRow] = field(default_factory=list)
    persona_rows: list[PersonaCardRow] = field(default_factory=list)
    group_rows: list[tuple[str, str | None, str | None, str]] = field(default_factory=list)
    calls: list[tuple[str, ReadScope]] = field(default_factory=list)

    def _visible_agents(self, scope: ReadScope) -> list[AgentCardRow]:
        if scope.every_tenant:
            return list(self.agent_rows)
        by_slug: dict[str, AgentCardRow] = {}
        for row in self.agent_rows:
            if row.tenant_id not in (None, scope.tenant_id):
                continue
            current = by_slug.get(row.slug)
            if current is None or (current.tenant_id is None and row.tenant_id is not None):
                by_slug[row.slug] = row
        return list(by_slug.values())

    def _visible_personas(self, scope: ReadScope) -> list[PersonaCardRow]:
        if scope.every_tenant:
            return list(self.persona_rows)
        return [r for r in self.persona_rows if r.tenant_id == scope.tenant_id]

    async def page(
        self,
        scope: ReadScope,
        filters: ParticipantFilter,
        after: ParticipantPosition | None,
        limit: int,
    ) -> Sequence[Keyed[ParticipantRow]]:
        self.calls.append(("page", scope))
        rows: list[tuple[str, str, ParticipantRow]] = []
        if filters.wants_agents:
            rows += [
                (r.name.lower(), agent_ref(r.identity_id), r)
                for r in self._visible_agents(scope)
                if (
                    filters.agent_class is None
                    or (filters.agent_class is AgentClass.STAKEHOLDER)
                    == (r.archetype == STAKEHOLDER_ARCHETYPE)
                )
                and _contains(filters.q, r.name, r.description, r.group_label, r.archetype)
            ]
        if filters.wants_personas:
            rows += [
                ((r.name or "").lower(), persona_ref(r.id), r)
                for r in self._visible_personas(scope)
                if (filters.group_id is None or r.group_id == filters.group_id)
                and _contains(filters.q, r.name, r.group_label, r.group_description)
            ]
        ordered = sorted(rows, key=lambda r: (r[0], r[1]))
        if after is not None:
            ordered = [r for r in ordered if (r[0], r[1]) > (after.name_key, after.ref)]
        return [Keyed(name_key, row) for name_key, _, row in ordered[:limit]]

    async def persona_groups(self, scope: ReadScope) -> Sequence[PersonaGroupCount]:
        self.calls.append(("groups", scope))
        personas = self._visible_personas(scope)
        groups = [
            PersonaGroupCount(
                id=gid,
                label=label or "",
                description=description,
                count=sum(1 for p in personas if p.group_id == gid),
            )
            for gid, label, description, tenant in self.group_rows
            if scope.every_tenant or tenant == scope.tenant_id
        ]
        return sorted(groups, key=lambda g: (g.label.lower(), g.id))
