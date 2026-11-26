"""Conformance of the session fakes with the SQL adapters: the same contract runs against
``tests/fakes/session_catalog.py`` (``[fake]``) and ``ai_crew`` written by the admin (``[sql]``).
"""

from dataclasses import dataclass, field
from typing import Protocol

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.admin.domain.entities import SquadBody, SquadPhase, SquadSeat
from app.modules.admin.domain.scope import LibraryScope
from app.modules.orchestration.application.ports.outbound.session_catalog import (
    SessionCatalog,
    SessionMaterial,
)
from app.modules.orchestration.domain.session_plan import PhaseSpec, Seat, SessionPlan
from app.modules.orchestration.infrastructure.persistence.session_catalog import (
    SqlAlchemySessionCatalog,
    SqlAlchemySessionMaterial,
)
from tests.fakes.session_catalog import InMemorySessionCatalog, InMemorySessionMaterial
from tests.integration.catalog.admin_seed import AdminSeeder, agent, dossier, method
from tests.integration.catalog.conftest import OTHER_TENANT, TENANT


class SessionHarness(Protocol):
    @property
    def catalog(self) -> SessionCatalog: ...

    @property
    def material(self) -> SessionMaterial: ...

    async def squad(self, slug: str, *, tenant: str | None = None) -> int:
        """A one-phase squad with one seat; returns its workflow id."""
        ...

    async def slice(
        self, dossier: str, filename: str, body: str, *, tenant: str | None
    ) -> None: ...

    async def method(self, slug: str, body: str, *, tenant: str | None) -> None: ...


def _scope(tenant: str | None) -> LibraryScope:
    return LibraryScope.of_customer(tenant) if tenant else LibraryScope.shared()


@dataclass
class FakeHarness:
    catalog: InMemorySessionCatalog = field(default_factory=InMemorySessionCatalog)
    material: InMemorySessionMaterial = field(default_factory=InMemorySessionMaterial)
    next_id: int = 100

    async def squad(self, slug: str, *, tenant: str | None = None) -> int:
        self.next_id += 1
        seat = Seat(expert_key=f"{slug}-agente", version=1, name="Agente", role_id="r", persona="p")
        plan = SessionPlan(
            squad_name=slug,
            orchestrator_title="Facilitador",
            language="pt-BR",
            phases=(
                PhaseSpec(key="unica", name="unica", ordinal=0, primitive="", members=(seat,)),
            ),
        )
        self.catalog.add(self.next_id, plan, tenant_id=tenant)
        return self.next_id

    async def slice(self, dossier: str, filename: str, body: str, *, tenant: str | None) -> None:
        self.material.add_slice(dossier, filename, body, tenant_id=tenant)

    async def method(self, slug: str, body: str, *, tenant: str | None) -> None:
        self.material.add_method(slug, body, tenant_id=tenant)


@dataclass
class SqlHarness:
    admin: AdminSeeder
    catalog: SqlAlchemySessionCatalog
    material: SqlAlchemySessionMaterial

    async def squad(self, slug: str, *, tenant: str | None = None) -> int:
        scope = _scope(tenant)
        # D-9: the agent lives in the shared library; ``tenant`` only associates the squad
        await self.admin.create(agent(f"{slug}-agente", "Agente", persona="p"))
        await self.admin.create(
            SquadBody(
                slug=slug,
                name=slug,
                seats=(SquadSeat(0, f"{slug}-agente", legacy_role_id="r"),),
                phases=(SquadPhase("unica", 0, name="unica", seat_ordinals=(0,)),),
            ),
            scope=scope,
        )
        return await self.admin.published_squad_version(slug)

    async def slice(
        self, dossier_slug: str, filename: str, body: str, *, tenant: str | None
    ) -> None:
        await self.admin.create(dossier(dossier_slug, (filename, body)), scope=_scope(tenant))

    async def method(self, slug: str, body: str, *, tenant: str | None) -> None:
        await self.admin.create(method(slug, body), scope=_scope(tenant))


@pytest.fixture(params=["fake", "sql"])
def harness(request: pytest.FixtureRequest) -> SessionHarness:
    if request.param == "fake":
        return FakeHarness()
    engine: AsyncEngine = request.getfixturevalue("engine")
    sessions: async_sessionmaker[AsyncSession] = request.getfixturevalue("sessions")
    return SqlHarness(
        AdminSeeder(engine, sessions),
        SqlAlchemySessionCatalog(sessions),
        SqlAlchemySessionMaterial(sessions),
    )


async def test_load_plan_visibility(harness: SessionHarness) -> None:
    shared = await harness.squad("comite")
    own = await harness.squad("comite-proprio", tenant=TENANT)

    plan = await harness.catalog.load_plan(shared, tenant_id=OTHER_TENANT)
    assert plan is not None
    assert [(p.key, [s.expert_key for s in p.members]) for p in plan.phases] == [
        ("unica", ["comite-agente"])
    ]
    assert plan.orchestrator_title == "Facilitador"
    assert await harness.catalog.load_plan(own, tenant_id=TENANT) is not None
    # AUD-11: the run already exists — the squad's audience is not re-checked
    assert await harness.catalog.load_plan(own, tenant_id=OTHER_TENANT) is not None
    assert await harness.catalog.load_plan(987_654, tenant_id=TENANT) is None


async def test_open_slice_contract(harness: SessionHarness) -> None:
    await harness.slice("setor", "a.md", "# A compartilhada", tenant=None)
    await harness.slice("setor", "b.md", "# B do cliente", tenant=TENANT)

    assert await harness.material.open_slice("setor/a.md", tenant_id=OTHER_TENANT) == (
        "# A compartilhada"
    )
    assert await harness.material.open_slice("setor/b.md", tenant_id=TENANT) == "# B do cliente"
    # The tenant's dossier wins as a whole.
    assert await harness.material.open_slice("setor/a.md", tenant_id=TENANT) is None
    assert await harness.material.open_slice("setor/b.md", tenant_id=OTHER_TENANT) is None
    assert await harness.material.open_slice("a.md", tenant_id=OTHER_TENANT) is None
    assert await harness.material.open_slice("outro/a.md", tenant_id=OTHER_TENANT) is None


async def test_open_method_contract(harness: SessionHarness) -> None:
    await harness.method("swot", "# SWOT", tenant=None)
    await harness.method("swot", "# SWOT do cliente", tenant=TENANT)

    assert await harness.material.open_method("swot", tenant_id=TENANT) == "# SWOT do cliente"
    assert await harness.material.open_method("swot", tenant_id=OTHER_TENANT) == "# SWOT"
    assert await harness.material.open_method("nada", tenant_id=TENANT) is None
