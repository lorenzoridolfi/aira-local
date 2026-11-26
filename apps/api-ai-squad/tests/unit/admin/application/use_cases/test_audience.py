"""Squad audience use cases (AUD-05..07) over the in-memory repository."""

import pytest

from app.modules.admin.application.use_cases.audience import (
    GetAudienceMapUseCase,
    ReplaceSquadAudienceUseCase,
    SetSquadPersonalizarUseCase,
)
from app.modules.admin.domain.audience import SquadAudience
from app.modules.admin.domain.entities import EntityKind
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal
from app.shared.domain.errors import ForbiddenError, NotFoundError, ValidationError
from tests.fakes.admin_audience import InMemorySquadAudienceRepository
from tests.fakes.admin_ports import RecordingCatalogChangeListener

ADMIN = Principal(sub="adm", tenant_id="mjv", roles=frozenset({"mjv-admin"}))
MEMBER = Principal(sub="mem", tenant_id="mjv", roles=frozenset({"mjv-member"}))
CUSTOMER = Principal(sub="cli", tenant_id="acme", roles=frozenset({"cliente"}))


@pytest.fixture
def repo() -> InMemorySquadAudienceRepository:
    repository = InMemorySquadAudienceRepository()
    repository.add("comite")
    repository.add("geral", SquadAudience(all_clients=True, personalizar=True))
    repository.add("velho", archived=True)
    return repository


@pytest.fixture
def listener() -> RecordingCatalogChangeListener:
    return RecordingCatalogChangeListener()


async def test_map_is_every_active_squad_for_any_mjv_role(
    repo: InMemorySquadAudienceRepository,
) -> None:
    use_case = GetAudienceMapUseCase(repository=repo)
    for principal in (ADMIN, MEMBER):
        found = await use_case.execute(principal)
        assert dict(found) == {
            "comite": SquadAudience(),
            "geral": SquadAudience(all_clients=True, personalizar=True),
        }


async def test_map_is_forbidden_to_a_customer(repo: InMemorySquadAudienceRepository) -> None:
    with pytest.raises(ForbiddenError):
        await GetAudienceMapUseCase(repository=repo).execute(CUSTOMER)


async def test_replace_trims_dedupes_keeps_personalizar_and_announces(
    repo: InMemorySquadAudienceRepository, listener: RecordingCatalogChangeListener
) -> None:
    use_case = ReplaceSquadAudienceUseCase(repository=repo, listener=listener)

    found = await use_case.execute("geral", [" acme ", "beta", "acme"], False, ADMIN)

    assert found == SquadAudience(frozenset({"acme", "beta"}), False, personalizar=True)
    assert found.sorted_tenant_ids == ["acme", "beta"]
    assert repo.writers == ["adm"]
    assert listener.calls == [(EntityKind.SQUAD, "geral", LibraryScope.shared())]


async def test_replace_with_nothing_makes_the_squad_internal(
    repo: InMemorySquadAudienceRepository, listener: RecordingCatalogChangeListener
) -> None:
    use_case = ReplaceSquadAudienceUseCase(repository=repo, listener=listener)
    found = await use_case.execute("geral", [], False, ADMIN)
    assert found.is_internal


async def test_replace_rejects_a_blank_customer(
    repo: InMemorySquadAudienceRepository, listener: RecordingCatalogChangeListener
) -> None:
    use_case = ReplaceSquadAudienceUseCase(repository=repo, listener=listener)
    with pytest.raises(ValidationError):
        await use_case.execute("comite", ["acme", "  "], False, ADMIN)
    assert repo.writers == []


@pytest.mark.parametrize("slug", ["velho", "nunca"])
async def test_missing_or_archived_squad_is_not_found(
    repo: InMemorySquadAudienceRepository, listener: RecordingCatalogChangeListener, slug: str
) -> None:
    with pytest.raises(NotFoundError):
        await ReplaceSquadAudienceUseCase(repository=repo, listener=listener).execute(
            slug, ["acme"], False, ADMIN
        )
    with pytest.raises(NotFoundError):
        await SetSquadPersonalizarUseCase(repository=repo, listener=listener).execute(
            slug, True, ADMIN
        )
    assert listener.calls == []


@pytest.mark.parametrize("principal", [MEMBER, CUSTOMER])
async def test_writes_are_mjv_admin_only(
    repo: InMemorySquadAudienceRepository,
    listener: RecordingCatalogChangeListener,
    principal: Principal,
) -> None:
    with pytest.raises(ForbiddenError):
        await ReplaceSquadAudienceUseCase(repository=repo, listener=listener).execute(
            "comite", ["acme"], True, principal
        )
    with pytest.raises(ForbiddenError):
        await SetSquadPersonalizarUseCase(repository=repo, listener=listener).execute(
            "comite", True, principal
        )


async def test_personalizar_keeps_the_audience(
    repo: InMemorySquadAudienceRepository, listener: RecordingCatalogChangeListener
) -> None:
    await ReplaceSquadAudienceUseCase(repository=repo, listener=listener).execute(
        "comite", ["acme"], False, ADMIN
    )
    found = await SetSquadPersonalizarUseCase(repository=repo, listener=listener).execute(
        "comite", True, ADMIN
    )
    assert found == SquadAudience(frozenset({"acme"}), False, personalizar=True)


async def test_a_failing_cache_does_not_fail_the_write(
    repo: InMemorySquadAudienceRepository,
) -> None:
    listener = RecordingCatalogChangeListener(fail=True)
    found = await SetSquadPersonalizarUseCase(repository=repo, listener=listener).execute(
        "comite", True, ADMIN
    )
    assert found.personalizar
