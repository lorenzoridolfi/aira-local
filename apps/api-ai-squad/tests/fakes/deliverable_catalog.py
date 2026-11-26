"""In-memory ``DeliverableCatalog``, ``SourceCatalog`` and ``TemplateRenderer`` (DLV-02, QG-05).

Same rules as the SQL adapters: rubric methods and dossiers follow the visibility rule (D-4: no
owner is shared, an owned entry is only its tenant's, the tenant's dossier wins as a whole over
the shared one with the same slug); visual artifacts are global. A squad is served to any
tenant (squad audience AUD-11: the run already exists, its audience is not re-checked). The
bundle is indexed by the same ``index_templates`` (path and basename, ambiguity refused).
"""

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any

from app.modules.orchestration.application.ports.outbound.deliverable_catalog import (
    DeliverableCatalog,
    SourceCatalog,
    TemplateRenderer,
)
from app.modules.orchestration.domain.readout_bundle import (
    AcervoSlice,
    GateConfig,
    ReadoutBundle,
    index_templates,
    parse_context_schema,
)


@dataclass(frozen=True, slots=True)
class FakeVisualArtifact:
    path: str
    category: str
    html: str
    context_schema: str | None = None


@dataclass(frozen=True, slots=True)
class FakeReadoutSquad:
    owner: str | None
    readout_path: str | None
    recipe: str | None = None
    gate: GateConfig = field(default_factory=GateConfig)
    rubric_method: str | None = None


class InMemoryDeliverableCatalog:
    def __init__(self) -> None:
        self.artifacts: dict[str, FakeVisualArtifact] = {}
        self.squads: dict[int, FakeReadoutSquad] = {}
        self.methods: dict[tuple[str | None, str], str] = {}
        self.loads: list[int] = []

    def add_artifact(
        self, path: str, html: str, *, category: str, context_schema: str | None = None
    ) -> None:
        self.artifacts[path] = FakeVisualArtifact(path, category, html, context_schema)

    def add_method(self, slug: str, body: str, *, tenant_id: str | None = None) -> None:
        self.methods[(tenant_id, slug)] = body

    def add_squad(
        self,
        workflow_id: int,
        *,
        readout_path: str | None,
        tenant_id: str | None = None,
        recipe: str | None = None,
        gate: GateConfig | None = None,
        rubric_method: str | None = None,
    ) -> None:
        self.squads[workflow_id] = FakeReadoutSquad(
            owner=tenant_id,
            readout_path=readout_path,
            recipe=recipe,
            gate=gate or GateConfig(),
            rubric_method=rubric_method,
        )

    async def load(self, workflow_id: int, *, tenant_id: str) -> ReadoutBundle | None:
        self.loads.append(workflow_id)
        squad = self.squads.get(workflow_id)
        if squad is None or squad.readout_path is None:
            return None
        readout = self.artifacts.get(squad.readout_path)
        if readout is None:
            return None
        partials = sorted(
            (a.path, a.html) for a in self.artifacts.values() if a.category == "partial"
        )
        rubric = None
        if squad.rubric_method is not None:
            rubric = self.methods.get((tenant_id, squad.rubric_method)) or self.methods.get(
                (None, squad.rubric_method)
            )
        return ReadoutBundle(
            entry=readout.path.rsplit("/", 1)[-1],
            templates=index_templates([(readout.path, readout.html), *partials]),
            context_example=parse_context_schema(readout.context_schema),
            recipe=squad.recipe,
            rubric=rubric or None,
            gate=squad.gate,
        )


class InMemorySourceCatalog:
    def __init__(self) -> None:
        self.slices: dict[tuple[str | None, str], dict[str, str]] = {}
        self.reads: list[str] = []

    def add_slice(
        self, dossier_slug: str, filename: str, body: str, *, tenant_id: str | None = None
    ) -> None:
        self.slices.setdefault((tenant_id, dossier_slug), {})[filename] = body

    async def acervo(self, *, tenant_id: str) -> tuple[AcervoSlice, ...]:
        self.reads.append(tenant_id)
        chosen: dict[str, dict[str, str]] = {}
        for (owner, slug), files in self.slices.items():
            if owner == tenant_id or (owner is None and slug not in chosen):
                chosen[slug] = files
        return tuple(
            AcervoSlice(dossier_slug=slug, filename=filename, body=body)
            for slug in sorted(chosen)
            for filename, body in sorted(chosen[slug].items())
        )


class RecordingTemplateRenderer:
    """Returns a fixed HTML (or raises ``error``) and records each render."""

    def __init__(self, html: str = "<html></html>", *, error: Exception | None = None) -> None:
        self.html = html
        self.error = error
        self.calls: list[tuple[ReadoutBundle, Mapping[str, Any]]] = []

    def render(self, bundle: ReadoutBundle, context: Mapping[str, Any]) -> str:
        self.calls.append((bundle, context))
        if self.error is not None:
            raise self.error
        return self.html


def bind_deliverable_ports() -> int:
    """Bind the fakes to their ports (checked by mypy)."""
    catalog: DeliverableCatalog = InMemoryDeliverableCatalog()
    sources: SourceCatalog = InMemorySourceCatalog()
    renderer: TemplateRenderer = RecordingTemplateRenderer()
    return len((catalog, sources, renderer))
