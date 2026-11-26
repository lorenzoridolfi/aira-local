"""Studio participant list (PART-01..05) and its persona groups, paged by keyset (AD-13).

The scope is decided by the HTTP edge from the caller (``ReadScope.for_caller``); these use
cases only read what the scope allows. Agents and personas come interleaved in alphabetical
order (AD-14): the reader merges both kinds in ONE query under an explicit ICU collation, and
this use case asks it for ``limit + 1`` rows after the cursor — the extra row says whether
there is a next page. The cursor is opaque: base64url JSON of the last item's position
``{n: lower(name) as the database computed it, r: ref}``.
Logs carry counts, never names: a persona's name is customer data.
"""

import logging

from app.modules.admin.application.ports.participants import ParticipantReader
from app.modules.admin.domain.participants import (
    AgentCardRow,
    Participant,
    ParticipantFilter,
    ParticipantKind,
    ParticipantPosition,
    PersonaGroupCount,
    ReadScope,
    agent_participant,
    persona_participant,
    position_of,
)
from app.shared.application.pagination import Page, PageRequest, decode_cursor, encode_cursor
from app.shared.domain.errors import ValidationError

logger = logging.getLogger(__name__)


def encode_position(position: ParticipantPosition) -> str:
    return encode_cursor({"n": position.name_key, "r": position.ref})


def decode_position(cursor: str) -> ParticipantPosition:
    """The position of a cursor; a malformed one — or one of the old ``{k, n, r}`` shape of
    the agents-first order — is a :class:`ValidationError` (422)."""
    data = decode_cursor(cursor)
    name_key, ref = data.get("n"), data.get("r")
    if set(data) != {"n", "r"} or not isinstance(name_key, str) or not isinstance(ref, str):
        raise ValidationError("invalid cursor")
    try:
        return ParticipantPosition(name_key, ref)
    except ValidationError as exc:
        raise ValidationError("invalid cursor") from exc


class ListParticipantsUseCase:
    def __init__(self, *, reader: ParticipantReader) -> None:
        self._reader = reader

    async def execute(
        self, scope: ReadScope, filters: ParticipantFilter, page: PageRequest
    ) -> Page[Participant]:
        after = decode_position(page.cursor) if page.cursor else None
        rows = await self._reader.page(scope, filters, after, page.limit + 1)
        found: list[tuple[ParticipantPosition, Participant]] = []
        for keyed in rows:
            row = keyed.row
            item: Participant = (
                agent_participant(row)
                if isinstance(row, AgentCardRow)
                else persona_participant(row)
            )
            found.append((position_of(item, keyed.name_key), item))
        shown = found[: page.limit]
        next_cursor = encode_position(shown[-1][0]) if len(found) > page.limit else None
        items = tuple(item for _, item in shown)
        logger.info(
            "participants listed",
            extra={
                "scope": "all" if scope.every_tenant else "tenant",
                "tenant_id": scope.tenant_id,
                "kind": filters.kind.value if filters.kind is not None else "*",
                "agent_class": filters.agent_class.value if filters.agent_class else None,
                "grouped": filters.group_id is not None,
                "searched": filters.q is not None,
                "paged": after is not None,
                "agents": sum(1 for i in items if i.kind is ParticipantKind.AGENT),
                "personas": sum(1 for i in items if i.kind is ParticipantKind.PERSONA),
                "more": next_cursor is not None,
            },
        )
        return Page(items, next_cursor)


class ListParticipantGroupsUseCase:
    def __init__(self, *, reader: ParticipantReader) -> None:
        self._reader = reader

    async def execute(self, scope: ReadScope) -> list[PersonaGroupCount]:
        groups = list(await self._reader.persona_groups(scope))
        logger.info(
            "participant groups listed",
            extra={
                "scope": "all" if scope.every_tenant else "tenant",
                "tenant_id": scope.tenant_id,
                "groups": len(groups),
            },
        )
        return groups
