"""Participant list and groups over the in-memory reader (PART-01..05, AD-13 paging, AD-14
alphabetical order with both kinds interleaved).

The fake orders by Python's ``lower()``; the names here are unaccented where order matters, so
it agrees with the database's ICU collation (accents/case are covered by the e2e tests)."""

import logging
from dataclasses import replace

import pytest

from app.modules.admin.application.use_cases.participants import (
    ListParticipantGroupsUseCase,
    ListParticipantsUseCase,
    decode_position,
    encode_position,
)
from app.modules.admin.domain.participants import (
    AgentCardRow,
    AgentClass,
    Participant,
    ParticipantFilter,
    ParticipantKind,
    ParticipantPosition,
    PersonaCardRow,
    PersonaGroupCount,
    ReadScope,
)
from app.shared.application.pagination import PageRequest, encode_cursor
from app.shared.domain.errors import ValidationError
from tests.fakes.admin_participants import InMemoryParticipantReader

ALL = ParticipantFilter()
SHARED = AgentCardRow(
    identity_id=1,
    slug="analista",
    name="Analista",
    archetype="expert",
    description=None,
    avatar_url=None,
    group_label=None,
    traits=(),
    tenant_id=None,
)
T1_COPY = replace(SHARED, identity_id=2, tenant_id="t-1", name="Analista T1")
T2_ONLY = replace(SHARED, identity_id=3, slug="critico", tenant_id="t-2", name="Crítico")
CLIENT = replace(SHARED, identity_id=4, slug="cliente", name="Cliente", archetype="stakeholder")
PERSONA_T1 = PersonaCardRow(
    id="p-1",
    name="Maria Sigilosa",
    group_id="g-1",
    group_label="Varejo",
    group_description=None,
    tenant_id="t-1",
    idade="40",
    genero=None,
    profissao=None,
    cidade=None,
)
PERSONA_T2 = replace(
    PERSONA_T1, id="p-2", name="João", group_id="g-2", group_label="Atacado", tenant_id="t-2"
)
#: Between "Analista T1" and "Cliente": the kinds interleave.
BEATRIZ_T1 = replace(PERSONA_T1, id="p-3", name="Beatriz")
#: Same ``lower(name)`` as the agent "Cliente": ``ref`` breaks the tie (``agent:`` first).
CLIENTE_T2 = replace(PERSONA_T2, id="p-4", name="cliente")


@pytest.fixture
def reader() -> InMemoryParticipantReader:
    return InMemoryParticipantReader(
        agent_rows=[SHARED, T1_COPY, T2_ONLY, CLIENT],
        persona_rows=[PERSONA_T1, PERSONA_T2, BEATRIZ_T1, CLIENTE_T2],
        group_rows=[
            ("g-1", "Varejo", "lojas", "t-1"),
            ("g-2", "Atacado", None, "t-2"),
            ("g-3", "agro", None, "t-1"),
        ],
    )


async def _list(
    reader: InMemoryParticipantReader,
    scope: ReadScope,
    filters: ParticipantFilter = ALL,
    *,
    limit: int = 30,
    cursor: str | None = None,
) -> tuple[list[Participant], str | None]:
    page = await ListParticipantsUseCase(reader=reader).execute(
        scope, filters, PageRequest(cursor=cursor, limit=limit)
    )
    return list(page.items), page.next_cursor


async def _walk(
    reader: InMemoryParticipantReader, scope: ReadScope, filters: ParticipantFilter, limit: int
) -> list[list[str]]:
    pages: list[list[str]] = []
    cursor: str | None = None
    while True:
        items, cursor = await _list(reader, scope, filters, limit=limit, cursor=cursor)
        pages.append([i.ref for i in items])
        if cursor is None:
            return pages


def test_position_round_trips_through_the_cursor() -> None:
    position = ParticipantPosition("joão", "persona:p-2")
    assert decode_position(encode_position(position)) == position


@pytest.mark.parametrize(
    "cursor",
    [
        "not base64 !",
        encode_cursor({"k": 0, "n": "x", "r": "agent:1"}),  # the old agents-first cursor
        encode_cursor({"n": 1, "r": "agent:1"}),
        encode_cursor({"n": "x"}),
        encode_cursor({"n": "x", "r": "squad:1"}),
        encode_cursor({"n": "x", "r": 1}),
        encode_cursor({"n": "x", "r": "agent:1", "extra": 1}),
    ],
)
async def test_invalid_cursor_is_a_validation_error(
    reader: InMemoryParticipantReader, cursor: str
) -> None:
    with pytest.raises(ValidationError):
        await _list(reader, ReadScope.all_tenants(), cursor=cursor)
    assert reader.calls == []


async def test_every_tenant_scope_interleaves_both_kinds_by_name(
    reader: InMemoryParticipantReader,
) -> None:
    items, cursor = await _list(reader, ReadScope.all_tenants())
    assert [(i.ref, i.name) for i in items] == [
        ("agent:1", "Analista"),
        ("agent:2", "Analista T1"),
        ("persona:p-3", "Beatriz"),
        ("agent:4", "Cliente"),
        ("persona:p-4", "cliente"),  # same lower(name): ref breaks the tie
        ("agent:3", "Crítico"),
        ("persona:p-2", "João"),
        ("persona:p-1", "Maria Sigilosa"),
    ]
    assert cursor is None
    assert [c for c, _ in reader.calls] == ["page"]  # one read for both kinds


async def test_tenant_scope_sees_shared_plus_its_own_and_its_copy_wins(
    reader: InMemoryParticipantReader,
) -> None:
    items, _ = await _list(reader, ReadScope.of_tenant("t-1"))
    assert [(i.ref, i.name) for i in items] == [
        ("agent:2", "Analista T1"),
        ("persona:p-3", "Beatriz"),
        ("agent:4", "Cliente"),
        ("persona:p-1", "Maria Sigilosa"),
    ]


@pytest.mark.parametrize("limit", [1, 2, 3, 4, 7, 8, 9])
async def test_walking_the_pages_yields_the_whole_list_once(
    reader: InMemoryParticipantReader, limit: int
) -> None:
    full, _ = await _list(reader, ReadScope.all_tenants(), limit=100)
    pages = await _walk(reader, ReadScope.all_tenants(), ALL, limit)
    assert [ref for page in pages for ref in page] == [i.ref for i in full]
    assert all(len(page) == limit for page in pages[:-1])
    assert pages[-1]  # an exact multiple still ends on a full page, never an empty one


async def test_a_cursor_continues_after_its_position_whatever_the_kind(
    reader: InMemoryParticipantReader,
) -> None:
    after = ParticipantPosition("cliente", "agent:4")
    items, cursor = await _list(reader, ReadScope.all_tenants(), cursor=encode_position(after))
    assert [i.ref for i in items] == ["persona:p-4", "agent:3", "persona:p-2", "persona:p-1"]
    assert cursor is None


async def test_each_page_asks_one_extra_row(reader: InMemoryParticipantReader) -> None:
    items, cursor = await _list(reader, ReadScope.all_tenants(), limit=3)
    assert [i.ref for i in items] == ["agent:1", "agent:2", "persona:p-3"]
    assert cursor is not None
    assert decode_position(cursor) == ParticipantPosition("beatriz", "persona:p-3")


async def test_kind_reads_only_that_kind(reader: InMemoryParticipantReader) -> None:
    agents, _ = await _list(
        reader, ReadScope.all_tenants(), ParticipantFilter(kind=ParticipantKind.AGENT)
    )
    assert [i.ref for i in agents] == ["agent:1", "agent:2", "agent:4", "agent:3"]
    personas, _ = await _list(
        reader, ReadScope.all_tenants(), ParticipantFilter(kind=ParticipantKind.PERSONA)
    )
    assert [i.ref for i in personas] == ["persona:p-3", "persona:p-4", "persona:p-2", "persona:p-1"]


async def test_agent_class_and_group_filters(reader: InMemoryParticipantReader) -> None:
    scope = ReadScope.all_tenants()
    stakeholders, _ = await _list(
        reader, scope, ParticipantFilter(agent_class=AgentClass.STAKEHOLDER)
    )
    experts, _ = await _list(reader, scope, ParticipantFilter(agent_class=AgentClass.EXPERT))
    grouped, _ = await _list(reader, scope, ParticipantFilter(group_id="g-2"))
    assert [i.ref for i in stakeholders] == ["agent:4"]
    assert [i.ref for i in experts] == ["agent:1", "agent:2", "agent:3"]
    assert [i.ref for i in grouped] == ["persona:p-4", "persona:p-2"]


async def test_q_searches_both_kinds_in_one_order(reader: InMemoryParticipantReader) -> None:
    items, _ = await _list(reader, ReadScope.all_tenants(), ParticipantFilter(q="  VAREJO "))
    assert [i.ref for i in items] == ["persona:p-3", "persona:p-1"]
    items, _ = await _list(reader, ReadScope.all_tenants(), ParticipantFilter(q="analista"))
    assert [i.ref for i in items] == ["agent:1", "agent:2"]
    items, _ = await _list(reader, ReadScope.all_tenants(), ParticipantFilter(q="cliente"))
    assert [i.ref for i in items] == ["agent:4", "persona:p-4"]


async def test_groups_of_the_scope_with_counts(reader: InMemoryParticipantReader) -> None:
    use_case = ListParticipantGroupsUseCase(reader=reader)
    assert await use_case.execute(ReadScope.of_tenant("t-1")) == [
        PersonaGroupCount("g-3", "agro", None, 0),
        PersonaGroupCount("g-1", "Varejo", "lojas", 2),
    ]
    assert [g.id for g in await use_case.execute(ReadScope.all_tenants())] == ["g-3", "g-2", "g-1"]


async def test_log_has_counts_and_no_persona_name(
    reader: InMemoryParticipantReader, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO):
        await _list(reader, ReadScope.of_tenant("t-1"), ParticipantFilter(q="Maria"))
    record = next(r for r in caplog.records if r.getMessage() == "participants listed")
    assert (record.__dict__["agents"], record.__dict__["personas"]) == (0, 1)
    assert record.__dict__["searched"] is True
    assert "Maria" not in caplog.text
    assert all("Maria" not in str(v) for r in caplog.records for v in r.__dict__.values())
