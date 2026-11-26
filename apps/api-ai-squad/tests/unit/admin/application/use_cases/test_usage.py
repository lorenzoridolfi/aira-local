"""``GetUsage``: who references an item, the warning the Studio shows before archiving it."""

import pytest

from app.modules.admin.domain.entities import AgentMethodLink, EntityKind
from app.modules.admin.domain.results import Reference
from app.shared.domain.errors import ForbiddenError, NotFoundError

from .conftest import ACME, ADMIN, MEMBER, SHARED, Admin, agent, method, squad


async def test_usage_lists_the_current_referrers_of_any_library(admin: Admin) -> None:
    admin.store.seed(method())
    admin.store.seed(agent(methods=(AgentMethodLink("swot", 0),)))
    admin.store.seed(squad("cliente", members=()), scope=ACME)
    found = await admin.usage.execute(EntityKind.METHOD, "swot", ADMIN, SHARED)
    assert found == (Reference(EntityKind.AGENT, "analista", "Analista"),)


async def test_usage_of_an_item_nobody_references_is_empty(admin: Admin) -> None:
    admin.store.seed(method())
    assert await admin.usage.execute(EntityKind.METHOD, "swot", ADMIN, SHARED) == ()


async def test_usage_matches_the_archive_refusal(admin: Admin) -> None:
    """The same rule as the 409 of the archive: a squad of a customer uses a shared agent."""
    admin.store.seed(agent())
    admin.store.seed(squad("cliente"), scope=ACME)
    found = await admin.usage.execute(EntityKind.AGENT, "analista", ADMIN, SHARED)
    assert found == (Reference(EntityKind.SQUAD, "cliente", "Cliente"),)


async def test_usage_is_read_in_the_scope_library(admin: Admin) -> None:
    admin.store.seed(method("own"), scope=ACME)
    assert await admin.usage.execute(EntityKind.METHOD, "own", ADMIN, ACME) == ()
    with pytest.raises(NotFoundError):
        await admin.usage.execute(EntityKind.METHOD, "own", ADMIN, SHARED)


async def test_usage_of_missing_or_archived_is_not_found(admin: Admin) -> None:
    admin.store.seed(method("gone"), archived=True)
    for slug in ("gone", "never"):
        with pytest.raises(NotFoundError):
            await admin.usage.execute(EntityKind.METHOD, slug, ADMIN, SHARED)


async def test_usage_requires_the_mjv_admin_role(admin: Admin) -> None:
    admin.store.seed(method())
    with pytest.raises(ForbiddenError):
        await admin.usage.execute(EntityKind.METHOD, "swot", MEMBER, SHARED)
    assert admin.store.commits == 0
