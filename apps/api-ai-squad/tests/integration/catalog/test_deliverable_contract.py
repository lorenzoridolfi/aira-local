"""Conformance of the deliverable fakes with the SQL adapters (DLV-02, QG-04, QG-05): the same
contract runs against ``tests/fakes/deliverable_catalog.py`` (``[fake]``) and ``ai_crew``
written by the admin (``[sql]``).

The admin has no write path for ``visual_artifact`` rows (it only links a readout by path), so
the templates and partials are seeded by SQL (``AdminSeeder.visual_artifact``); the squad, its
``readout_template`` link, the rubric method and the dossiers go through the admin.
"""

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from app.modules.admin.domain.scope import LibraryScope
from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
    SourceCatalog,
)
from app.modules.orchestration.domain.readout_bundle import AmbiguousTemplateError, GateConfig
from app.modules.orchestration.infrastructure.persistence.deliverable_catalog import (
    SqlAlchemyDeliverableCatalog,
    SqlAlchemySourceCatalog,
)
from app.modules.orchestration.infrastructure.render.jinja_renderer import JinjaTemplateRenderer
from tests.fakes.deliverable_catalog import InMemoryDeliverableCatalog, InMemorySourceCatalog
from tests.integration.catalog.admin_seed import AdminSeeder, dossier, readout_squad
from tests.integration.catalog.conftest import OTHER_TENANT, TENANT

GOLDENS = (
    Path(__file__).resolve().parents[2]
    / "unit"
    / "orchestration"
    / "infrastructure"
    / "render"
    / "goldens"
)
READOUT = "library/visual-artifacts/readout-x.html"
RUBRIC = "| Dimensão | Severidade se violada |\n|---|---|\n| Clareza | alta |"
CONTEXT = '{"titulo": "Exemplo", "_opcionais": ["riscos"]}'


class DeliverableHarness(Protocol):
    @property
    def catalog(self) -> DeliverableCatalog: ...

    @property
    def sources(self) -> SourceCatalog: ...

    async def artifact(
        self, path: str, html: str, *, category: str, context_schema: str | None = None
    ) -> None: ...

    async def squad(
        self,
        slug: str,
        *,
        readout: str | None,
        rubric: tuple[str, str] | None = None,
        recipe: str | None = None,
        gate: bool = False,
        tenant: str | None = None,
    ) -> int: ...

    async def slice(
        self, dossier: str, filename: str, body: str, *, tenant: str | None
    ) -> None: ...


def _scope(tenant: str | None) -> LibraryScope:
    return LibraryScope.of_customer(tenant) if tenant else LibraryScope.shared()


@dataclass
class FakeHarness:
    catalog: InMemoryDeliverableCatalog = field(default_factory=InMemoryDeliverableCatalog)
    sources: InMemorySourceCatalog = field(default_factory=InMemorySourceCatalog)
    next_id: int = 100

    async def artifact(
        self, path: str, html: str, *, category: str, context_schema: str | None = None
    ) -> None:
        self.catalog.add_artifact(path, html, category=category, context_schema=context_schema)

    async def squad(
        self,
        slug: str,
        *,
        readout: str | None,
        rubric: tuple[str, str] | None = None,
        recipe: str | None = None,
        gate: bool = False,
        tenant: str | None = None,
    ) -> int:
        self.next_id += 1
        if rubric is not None:
            self.catalog.add_method(rubric[0], rubric[1])  # D-9: shared, as the SQL seeds it
        self.catalog.add_squad(
            self.next_id,
            readout_path=readout,
            tenant_id=tenant,
            recipe=recipe,
            gate=GateConfig(enabled=gate),
            rubric_method=rubric[0] if rubric is not None else None,
        )
        return self.next_id

    async def slice(self, dossier: str, filename: str, body: str, *, tenant: str | None) -> None:
        self.sources.add_slice(dossier, filename, body, tenant_id=tenant)


@dataclass
class SqlHarness:
    admin: AdminSeeder
    catalog: SqlAlchemyDeliverableCatalog
    sources: SqlAlchemySourceCatalog

    async def artifact(
        self, path: str, html: str, *, category: str, context_schema: str | None = None
    ) -> None:
        await self.admin.visual_artifact(
            path, html, category=category, context_schema=context_schema
        )

    async def squad(
        self,
        slug: str,
        *,
        readout: str | None,
        rubric: tuple[str, str] | None = None,
        recipe: str | None = None,
        gate: bool = False,
        tenant: str | None = None,
    ) -> int:
        return await readout_squad(
            self.admin,
            slug,
            readout_template=readout,
            rubric=rubric,
            recipe_origin=recipe,
            quality_gate_enabled=gate,
            scope=_scope(tenant),
        )

    async def slice(
        self, dossier_slug: str, filename: str, body: str, *, tenant: str | None
    ) -> None:
        await self.admin.create(dossier(dossier_slug, (filename, body)), scope=_scope(tenant))


def _sql(engine: AsyncEngine, sessions: async_sessionmaker[AsyncSession]) -> SqlHarness:
    return SqlHarness(
        AdminSeeder(engine, sessions),
        SqlAlchemyDeliverableCatalog(sessions),
        SqlAlchemySourceCatalog(sessions),
    )


@pytest.fixture(params=["fake", "sql"])
def harness(request: pytest.FixtureRequest) -> DeliverableHarness:
    if request.param == "fake":
        return FakeHarness()
    return _sql(request.getfixturevalue("engine"), request.getfixturevalue("sessions"))


async def _partials(harness: DeliverableHarness) -> None:
    await harness.artifact("library/visual-artifacts/_readout.html", "M", category="partial")
    await harness.artifact("library/visual-artifacts/_readout-base.css", "C", category="partial")


async def test_load_bundle(harness: DeliverableHarness) -> None:
    await _partials(harness)
    await harness.artifact(READOUT, "R", category="readout", context_schema=CONTEXT)
    workflow = await harness.squad(
        "comite", readout=READOUT, rubric=("rubrica", RUBRIC), recipe="opportunity", gate=True
    )

    bundle = await harness.catalog.load(workflow, tenant_id=OTHER_TENANT)

    assert bundle is not None
    assert bundle.entry == "readout-x.html"
    assert dict(bundle.templates) == {
        READOUT: "R",
        "readout-x.html": "R",
        "library/visual-artifacts/_readout.html": "M",
        "_readout.html": "M",
        "library/visual-artifacts/_readout-base.css": "C",
        "_readout-base.css": "C",
    }
    assert bundle.context_example == {"titulo": "Exemplo", "_opcionais": ["riscos"]}
    assert bundle.recipe == "opportunity"
    assert bundle.rubric == RUBRIC
    assert bundle.gate == GateConfig(enabled=True, judge_model=None)


async def test_bundle_without_rubric_or_gate(harness: DeliverableHarness) -> None:
    await harness.artifact(READOUT, "R", category="readout")
    workflow = await harness.squad("comite", readout=READOUT)

    bundle = await harness.catalog.load(workflow, tenant_id=TENANT)

    assert bundle is not None
    assert (bundle.rubric, bundle.recipe, bundle.gate) == (None, None, GateConfig())
    assert bundle.context_example == {}


async def test_load_visibility_and_misses(harness: DeliverableHarness) -> None:
    await harness.artifact(READOUT, "R", category="readout")
    own = await harness.squad("proprio", readout=READOUT, tenant=TENANT)
    plain = await harness.squad("sem-template", readout=None)

    assert await harness.catalog.load(own, tenant_id=TENANT) is not None
    # AUD-11: the run already exists — the squad's audience is not re-checked
    assert await harness.catalog.load(own, tenant_id=OTHER_TENANT) is not None
    assert await harness.catalog.load(plain, tenant_id=TENANT) is None
    assert await harness.catalog.load(987_654, tenant_id=TENANT) is None


async def test_ambiguous_partial_basename_is_refused(harness: DeliverableHarness) -> None:
    await harness.artifact("a/_readout.html", "M1", category="partial")
    await harness.artifact("b/_readout.html", "M2", category="partial")
    await harness.artifact(READOUT, "R", category="readout")
    workflow = await harness.squad("comite", readout=READOUT)

    with pytest.raises(AmbiguousTemplateError, match=r"_readout\.html"):
        await harness.catalog.load(workflow, tenant_id=TENANT)


async def test_acervo_contract(harness: DeliverableHarness) -> None:
    await harness.slice("setor", "b.md", "# B compartilhada", tenant=None)
    await harness.slice("mercado", "m.md", "# M", tenant=None)
    await harness.slice("setor", "c.md", "# C do cliente", tenant=TENANT)

    shared = await harness.sources.acervo(tenant_id=OTHER_TENANT)
    own = await harness.sources.acervo(tenant_id=TENANT)

    assert [(s.dossier_slug, s.filename, s.body) for s in shared] == [
        ("mercado", "m.md", "# M"),
        ("setor", "b.md", "# B compartilhada"),
    ]
    # The tenant's dossier wins as a whole.
    assert [(s.dossier_slug, s.filename, s.body) for s in own] == [
        ("mercado", "m.md", "# M"),
        ("setor", "c.md", "# C do cliente"),
    ]


async def test_the_seven_readouts_render_from_postgres_like_the_legacy(
    engine: AsyncEngine, sessions: async_sessionmaker[AsyncSession]
) -> None:
    """``ai_crew`` rows (templates by SQL, squads and links by the admin) → SQL adapter →
    Jinja adapter, against the legacy v2 goldens."""
    harness = _sql(engine, sessions)
    artifacts: list[dict[str, Any]] = json.loads(
        (GOLDENS / "artifacts.json").read_text(encoding="utf-8")
    )
    for row in artifacts:
        await harness.artifact(
            row["path"], row["html"], category=row["category"], context_schema=row["context_schema"]
        )
    readouts = sorted(a["path"] for a in artifacts if a["category"] == "readout")
    assert len(readouts) == 7

    renderer = JinjaTemplateRenderer()
    for i, path in enumerate(readouts):
        name = path.rsplit("/", 1)[-1].removesuffix(".html")
        workflow = await harness.squad(f"squad-{i}", readout=path, recipe=name)
        bundle = await harness.catalog.load(workflow, tenant_id=TENANT)
        assert bundle is not None
        html = renderer.render(bundle, bundle.context_example)
        assert html == (GOLDENS / f"{name}.expected.html").read_text(encoding="utf-8"), name
