"""In-memory ``SessionCatalog`` and ``SessionMaterial`` (LG-13, LG-32).

Same visibility rule as the SQL adapters (D-4): an entry with no owner is shared, an owned one
is only seen by its tenant, and the tenant's own wins over the shared one with the same key.
A plan is the exception (squad audience AUD-11): it belongs to a run that already exists, so
it is served to any tenant — its ``tenant_id`` is only the squad's audience, never re-checked.
"""

from app.modules.orchestration.domain.session_material import split_slice_ref
from app.modules.orchestration.domain.session_plan import SessionPlan
from app.shared.domain.ids import EntityId


class InMemorySessionCatalog:
    def __init__(self) -> None:
        self.plans: dict[int, tuple[SessionPlan, str | None]] = {}
        self.loads: list[int] = []

    def add(self, workflow_id: int, plan: SessionPlan, *, tenant_id: str | None = None) -> None:
        self.plans[workflow_id] = (plan, tenant_id)

    async def load_plan(
        self, workflow_id: int, *, tenant_id: str, run_id: EntityId | None = None
    ) -> SessionPlan | None:
        # The pin (D-1) is the SQL adapter's: a stored plan never changes here.
        self.loads.append(workflow_id)
        found = self.plans.get(workflow_id)
        return None if found is None else found[0]


class InMemorySessionMaterial:
    """Bodies are stored already cleaned (what the SQL adapter returns)."""

    def __init__(self) -> None:
        self.slices: dict[tuple[str | None, str], dict[str, str]] = {}
        self.methods: dict[tuple[str | None, str], str] = {}
        self.opened: list[str] = []

    def add_slice(
        self, dossier_slug: str, filename: str, body: str, *, tenant_id: str | None = None
    ) -> None:
        self.slices.setdefault((tenant_id, dossier_slug), {})[filename] = body

    def add_method(self, slug: str, body: str, *, tenant_id: str | None = None) -> None:
        self.methods[(tenant_id, slug)] = body

    async def open_slice(
        self, ref: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        self.opened.append(ref)
        parts = split_slice_ref(ref)
        if parts is None:
            return None
        dossier, filename = parts
        # The tenant's own dossier wins as a whole, as the SQL adapter resolves it by slug.
        files = self.slices.get((tenant_id, dossier))
        if files is None:
            files = self.slices.get((None, dossier), {})
        return files.get(filename) or None

    async def open_method(
        self, slug: str, *, tenant_id: str, run_id: EntityId | None = None
    ) -> str | None:
        self.opened.append(slug)
        body = self.methods.get((tenant_id, slug))
        if body is None:
            body = self.methods.get((None, slug))
        return body or None
