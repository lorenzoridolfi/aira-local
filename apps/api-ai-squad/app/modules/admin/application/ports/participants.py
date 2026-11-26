"""Outbound port of the participant list: keyset pages of card rows for a scope.

Agents: the current version (published pointer, else the highest version) of every active
agent visible in the scope — shared plus the tenant's for a tenant scope (the tenant's copy
wins on slug), every one for the every-tenant scope. Personas: those whose GROUP belongs to
the tenant (every grouped persona for the every-tenant scope). Never the agent's
``persona``/``model`` nor the persona's ``dados``/``prompt_simulacao`` (PART-03).

:meth:`ParticipantReader.page` answers at most ``limit`` rows of the kinds ``filters`` asks
for, agents and personas INTERLEAVED in ``(lower(name), ref)`` order under the store's explicit
ICU collation (AD-14), strictly after ``after``, each row keyed by the ``lower(name)`` the
store sorted it by. Merge, precedence, filters and order are the store's job: a page cannot be
fixed afterwards in Python, whose string order is not the database's.
"""

from collections.abc import Sequence
from typing import Protocol

from app.modules.admin.domain.participants import (
    Keyed,
    ParticipantFilter,
    ParticipantPosition,
    ParticipantRow,
    PersonaGroupCount,
    ReadScope,
)


class ParticipantReader(Protocol):
    async def page(
        self,
        scope: ReadScope,
        filters: ParticipantFilter,
        after: ParticipantPosition | None,
        limit: int,
    ) -> Sequence[Keyed[ParticipantRow]]: ...

    async def persona_groups(self, scope: ReadScope) -> Sequence[PersonaGroupCount]:
        """Groups of the scope ordered by ``lower(label)``, ``id``, with their persona count."""
        ...
