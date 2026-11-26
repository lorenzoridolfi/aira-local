"""Library catalog use cases over the in-memory reader (LIB-01/02/04)."""

import logging
from dataclasses import replace

import pytest

from app.modules.admin.application.use_cases.catalog import (
    ListCatalogExpertsUseCase,
    ListCatalogSquadsUseCase,
)
from app.modules.admin.domain.catalog import (
    ExpertRow,
    MethodRow,
    SquadMemberRow,
    SquadRow,
    SquadStatus,
)
from app.shared.application.principal import Principal
from app.shared.domain.errors import ForbiddenError
from tests.fakes.catalog_cards import InMemoryCatalogCardReader, Stored

READER = Principal(sub="u-1", tenant_id="t-1", scopes=frozenset({"runs:read"}))
NO_SCOPE = Principal(sub="u-2", tenant_id="t-1", scopes=frozenset({"runs:write"}))


def _expert(slug: str, name: str, archetype: str = "expert") -> ExpertRow:
    return ExpertRow(
        slug=slug,
        name=name,
        archetype=archetype,
        description=None,
        avatar_url=None,
        group_label=None,
        traits=(),
        methods=(),
    )


def _squad(slug: str, name: str, published: int | None) -> SquadRow:
    return SquadRow(
        slug=slug,
        name=name,
        description=None,
        published_version_id=published,
        orchestrator_title=None,
        members=(),
    )


@pytest.fixture
def reader() -> InMemoryCatalogCardReader:
    return InMemoryCatalogCardReader(
        expert_rows=[
            Stored(_expert("analista", "Analista")),
            Stored(_expert("analista", "Analista do T1"), tenant_id="t-1"),
            Stored(_expert("critico", "Crítico"), tenant_id="t-2"),
            Stored(_expert("antigo", "Antigo"), archived=True),
            Stored(_expert("cliente", "Cliente", "stakeholder")),
        ],
        squad_rows=[
            # "Geral": every customer
            Stored(_squad("comite", "Comitê", 10), all_clients=True),
            # associated with t-1 (and another customer)
            Stored(_squad("sprint", "Sprint do T1", 21), tenant_ids=("t-1", "t-3")),
            # draft-only, even associated: never listed
            Stored(_squad("ideia", "Ideia do T1", None), tenant_ids=("t-1",)),
            # Interno (no customer): only "MJV sem cliente"
            Stored(_squad("interno", "Interno", 40)),
            # another customer's squad: out of the audience
            Stored(_squad("alheio", "Alheio", 30), tenant_ids=("t-2",)),
            # archived: never listed
            Stored(_squad("velho", "Velho", 50), all_clients=True, archived=True),
        ],
    )


async def test_experts_require_runs_read(reader: InMemoryCatalogCardReader) -> None:
    with pytest.raises(ForbiddenError):
        await ListCatalogExpertsUseCase(reader=reader).execute(NO_SCOPE)
    assert reader.calls == []


async def test_experts_of_the_callers_tenant(reader: InMemoryCatalogCardReader) -> None:
    cards = await ListCatalogExpertsUseCase(reader=reader).execute(READER)
    assert reader.calls == [("experts", "t-1")]
    assert [(c.id, c.name, c.kind.value) for c in cards] == [
        ("analista", "Analista do T1", "expert"),
        ("cliente", "Cliente", "stakeholder"),
    ]


async def test_squads_require_runs_read(reader: InMemoryCatalogCardReader) -> None:
    with pytest.raises(ForbiddenError):
        await ListCatalogSquadsUseCase(reader=reader).execute(NO_SCOPE)
    assert reader.calls == []


async def test_squads_only_published_of_the_callers_tenant(
    reader: InMemoryCatalogCardReader,
) -> None:
    cards = await ListCatalogSquadsUseCase(reader=reader).execute(READER)
    assert reader.calls == [("squads", "t-1")]
    # AUD-08: published squads in the tenant's audience ("Geral" or associated) only
    assert [(c.id, c.name, c.status) for c in cards] == [
        ("comite", "Comitê", SquadStatus.LIVE),
        ("sprint", "Sprint do T1", SquadStatus.LIVE),
    ]


async def test_mjv_without_customer_sees_every_published_squad(
    reader: InMemoryCatalogCardReader,
) -> None:
    mjv = replace(READER, roles=frozenset({"mjv-admin"}), unscoped=True)
    cards = await ListCatalogSquadsUseCase(reader=reader).execute(mjv)
    assert reader.calls == [("squads:unscoped", "t-1")]
    assert [c.id for c in cards] == ["alheio", "comite", "interno", "sprint"]


async def test_squads_logs_the_count(
    reader: InMemoryCatalogCardReader, caplog: pytest.LogCaptureFixture
) -> None:
    with caplog.at_level(logging.INFO):
        await ListCatalogSquadsUseCase(reader=reader).execute(READER)
    (record,) = [r for r in caplog.records if r.getMessage() == "catalog squads listed"]
    assert (getattr(record, "tenant_id", None), getattr(record, "squads", None)) == ("t-1", 2)
    assert not hasattr(record, "status")


async def test_fallbacks_are_logged_by_slug(caplog: pytest.LogCaptureFixture) -> None:
    odd = ExpertRow(
        slug="oraculo",
        name="Oráculo",
        archetype="oracle",
        description=None,
        avatar_url=None,
        group_label=None,
        traits=(),
        methods=(MethodRow("metodo-novo", "Novo", None),),
    )
    squad = SquadRow(
        slug="comite",
        name="Comitê",
        description=None,
        published_version_id=1,
        orchestrator_title=None,
        members=(SquadMemberRow("oraculo", True, ()), SquadMemberRow("sumido", False, ())),
    )
    reader = InMemoryCatalogCardReader(
        expert_rows=[Stored(odd)], squad_rows=[Stored(squad, all_clients=True)]
    )
    with caplog.at_level(logging.WARNING):
        experts = await ListCatalogExpertsUseCase(reader=reader).execute(READER)
        squads = await ListCatalogSquadsUseCase(reader=reader).execute(READER)
    assert experts[0].archetype == "expert"
    assert [m.expert_id for m in squads[0].members] == ["oraculo"]
    warned = {(r.getMessage(), getattr(r, "slug", None)) for r in caplog.records}
    assert ("catalog agent with unknown archetype, shown as expert", "oraculo") in warned
    assert ("catalog method without icon, using the default", "oraculo") in warned
    assert ("catalog squad members archived or out of scope, dropped", "comite") in warned
