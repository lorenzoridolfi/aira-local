"""Ports of the ``graph`` session engine over what the v4 admin writes (LG-13, LG-31, LG-32).

Both follow the catalog visibility rule (decision D-4 of the v4): shared entries
(``tenant_id IS NULL``) plus the tenant's own, the tenant's winning on a slug clash; archived
entries are never visible.
"""

from typing import Protocol

from app.modules.orchestration.domain.session_plan import SessionPlan
from app.shared.domain.ids import EntityId


class SessionCatalog(Protocol):
    async def load_plan(
        self, workflow_id: int, *, tenant_id: str, run_id: EntityId | None = None
    ) -> SessionPlan | None:
        """The session plan of squad version ``workflow_id`` (the ``Workflow.id``).

        ``None`` when the version does not exist, is not visible to the tenant or has no
        executable phase.

        With ``run_id`` the plan is PINNED to that run (D-1 of ``acervo-modelo-de-dados-vault``):
        the first load records the agent, method and slice versions it used, and every later
        load of the same run (resume, rerun) uses them instead of the current published ones.
        """
        ...


class SessionMaterial(Protocol):
    async def open_slice(
        self, ref: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        """Published body of slice ``ref`` (``'<dossier_slug>/<filename>'``), cleaned of
        authoring noise. ``None`` when missing, invisible or empty. With ``run_id``, the
        version pinned by that run when it has one (D-1)."""
        ...

    async def open_method(
        self, slug: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        """Published body of method ``slug`` without frontmatter. ``None`` when missing,
        unpublished, invisible or empty. With ``run_id``, the version pinned by that run when
        it has one (D-1)."""
        ...
