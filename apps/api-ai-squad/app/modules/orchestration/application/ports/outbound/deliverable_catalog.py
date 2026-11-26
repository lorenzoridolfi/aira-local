"""Ports of the template deliverable over what the v4 admin writes (DLV-02, QG-04, QG-05).

Visibility follows the catalog rule (decision D-4): the squad, the rubric method and the
dossiers are visible when shared (``tenant_id IS NULL``) or the tenant's own, the tenant's
winning on a slug clash; archived entries are never visible. Visual artifacts (templates and
partials) have no owner in ``ai_crew`` and are shared by every tenant.
"""

from collections.abc import Mapping
from typing import Any, Protocol

from app.modules.orchestration.domain.readout_bundle import (
    AcervoSlice,
    AmbiguousTemplateError,
    GateConfig,
    ReadoutBundle,
)


class DeliverableCatalog(Protocol):
    async def load(self, workflow_id: int, *, tenant_id: str) -> ReadoutBundle | None:
        """The readout bundle of squad version ``workflow_id`` (the ``Workflow.id``).

        ``None`` when the version is not visible to the tenant or has no published
        ``readout_template`` (DLV-08: the run ends with the markdown readout). Raises
        ``AmbiguousTemplateError`` when two templates share a basename with different bodies.
        """
        ...


class SourceCatalog(Protocol):
    async def acervo(self, *, tenant_id: str) -> tuple[AcervoSlice, ...]:
        """Every published slice of every dossier visible to the tenant, ordered by
        ``(dossier_slug, filename)``; the tenant's dossier wins as a whole over the shared one
        with the same slug. Feeds ``fontes_do_acervo`` and ``titulos_por_arquivo``."""
        ...


class TemplateRenderer(Protocol):
    def render(self, bundle: ReadoutBundle, context: Mapping[str, Any]) -> str:
        """Renders ``bundle.entry`` with ``context`` as the template variables.

        Raises on any template error; the deliverable service degrades (DLV-07)."""
        ...


__all__ = [
    "AcervoSlice",
    "AmbiguousTemplateError",
    "DeliverableCatalog",
    "GateConfig",
    "ReadoutBundle",
    "SourceCatalog",
    "TemplateRenderer",
]
