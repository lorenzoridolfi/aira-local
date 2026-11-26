"""Client layer use cases over the in-memory repository and a scripted fetcher."""

from uuid import uuid4

import pytest

from app.modules.admin.application.use_cases.client_layer import ClientLayerService
from app.modules.admin.domain.client_layer import (
    MAX_GUIDELINES_CHARS,
    LayerDocKind,
    LayerDocOrigin,
    LayerKey,
    PageCaptureError,
)
from app.shared.application.principal import Principal
from app.shared.domain.errors import ForbiddenError, NotFoundError, ValidationError
from tests.fakes.client_layer import InMemoryClientLayerRepository, ScriptedPageFetcher
from tests.fakes.clock import FakeClock, SequentialIdGenerator

ADMIN = Principal(sub="adm", tenant_id="mjv", roles=frozenset({"mjv-admin"}))
MEMBER = Principal(sub="mem", tenant_id="mjv", roles=frozenset({"mjv-member"}))
ACME = LayerKey.of("acme")
ACME_COMITE = LayerKey.of("acme", "comite")
GLOBEX = LayerKey.of("globex")


@pytest.fixture
def repo() -> InMemoryClientLayerRepository:
    return InMemoryClientLayerRepository()


@pytest.fixture
def fetcher() -> ScriptedPageFetcher:
    return ScriptedPageFetcher()


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def service(
    repo: InMemoryClientLayerRepository, fetcher: ScriptedPageFetcher, clock: FakeClock
) -> ClientLayerService:
    return ClientLayerService(
        repository=repo, fetcher=fetcher, clock=clock, ids=SequentialIdGenerator()
    )


async def test_only_mjv_admin(service: ClientLayerService) -> None:
    with pytest.raises(ForbiddenError):
        await service.get_layer(ACME, MEMBER)
    with pytest.raises(ForbiddenError):
        await service.save_guidelines(ACME, "x", MEMBER)


def test_layer_key_normalizes_and_refuses_blank_tenant() -> None:
    assert LayerKey.of("  acme ", "  ") == LayerKey("acme", None)
    assert LayerKey.of("acme", " comite ") == LayerKey("acme", "comite")
    with pytest.raises(ValidationError):
        LayerKey.of("   ")


async def test_guidelines_upsert_keeps_id_and_blank_deletes(
    service: ClientLayerService, clock: FakeClock
) -> None:
    first = await service.save_guidelines(ACME, "  Tom formal.  ", ADMIN)
    assert first is not None
    assert first.body_md == "Tom formal."
    assert first.kind is LayerDocKind.GUIDELINES
    clock.advance(60)

    second = await service.save_guidelines(ACME, "Tom informal.", ADMIN)

    assert second is not None
    assert second.id == first.id
    assert second.body_md == "Tom informal."
    assert second.updated_at > first.updated_at
    assert await service.save_guidelines(ACME, "   ", ADMIN) is None
    assert (await service.get_layer(ACME, ADMIN)).guidelines is None


async def test_guidelines_over_the_limit_is_a_readable_422(service: ClientLayerService) -> None:
    with pytest.raises(ValidationError) as caught:
        await service.save_guidelines(ACME, "a" * (MAX_GUIDELINES_CHARS + 1), ADMIN)
    assert "20.000 caracteres" in caught.value.message


async def test_layers_are_isolated_by_customer_and_squad(service: ClientLayerService) -> None:
    await service.save_guidelines(ACME, "do cliente", ADMIN)
    await service.save_guidelines(ACME_COMITE, "do squad", ADMIN)
    doc = await service.create_document(
        ACME, name="Glossário", description=None, body_md="termos", from_file=None, principal=ADMIN
    )

    assert (await service.get_layer(ACME_COMITE, ADMIN)).documents == ()
    assert (await service.get_layer(GLOBEX, ADMIN)).is_empty
    for other in (GLOBEX, ACME_COMITE):
        with pytest.raises(NotFoundError):
            await service.update_document(
                other, doc.id, name="x", description=None, body_md=None, principal=ADMIN
            )
        with pytest.raises(NotFoundError):
            await service.delete_document(other, doc.id, ADMIN)
    assert (await service.get_layer(ACME, ADMIN)).documents == (doc,)


async def test_create_document_from_text_and_from_file(service: ClientLayerService) -> None:
    typed = await service.create_document(
        ACME,
        name="  Contexto   do cliente ",
        description=" breve ",
        body_md="# Título",
        from_file=None,
        principal=ADMIN,
    )
    uploaded = await service.create_document(
        ACME, name="Ata", description=None, body_md="texto", from_file="ata.pdf", principal=ADMIN
    )

    assert (typed.name, typed.description, typed.origin, typed.source) == (
        "Contexto do cliente",
        "breve",
        LayerDocOrigin.TEXT,
        None,
    )
    assert uploaded.origin is LayerDocOrigin.FILE
    assert uploaded.source is not None
    assert (uploaded.source.locator, uploaded.source.type) == ("ata.pdf", "arquivo")


@pytest.mark.parametrize(("name", "body"), [("", "corpo"), ("nome", "   "), ("n" * 201, "corpo")])
async def test_create_document_validation(
    service: ClientLayerService, name: str, body: str
) -> None:
    with pytest.raises(ValidationError):
        await service.create_document(
            ACME, name=name, description=None, body_md=body, from_file=None, principal=ADMIN
        )


async def test_update_is_partial(service: ClientLayerService, clock: FakeClock) -> None:
    doc = await service.create_document(
        ACME, name="A", description="d", body_md="corpo", from_file=None, principal=ADMIN
    )
    clock.advance(5)

    updated = await service.update_document(
        ACME, doc.id, name=None, description=None, body_md="novo", principal=ADMIN
    )

    assert (updated.name, updated.description, updated.body_md) == ("A", "d", "novo")
    assert updated.updated_at > doc.updated_at


async def test_guidelines_are_not_reachable_by_document_routes(
    service: ClientLayerService,
) -> None:
    guidelines = await service.save_guidelines(ACME, "regras", ADMIN)
    assert guidelines is not None
    with pytest.raises(NotFoundError):
        await service.delete_document(ACME, guidelines.id, ADMIN)


async def test_capture_link_creates_a_link_document(
    service: ClientLayerService, fetcher: ScriptedPageFetcher, clock: FakeClock
) -> None:
    fetcher.add("https://acme.com/sobre", "Somos a Acme.", title="Sobre a Acme")

    doc = await service.capture_link(ACME, " https://acme.com/sobre ", ADMIN)

    assert doc.origin is LayerDocOrigin.LINK
    assert doc.name == "Sobre a Acme"
    assert doc.body_md == "Somos a Acme."
    assert doc.source is not None
    assert (doc.source.locator, doc.source.type, doc.source.captured_at) == (
        "https://acme.com/sobre",
        "url",
        clock.now(),
    )


async def test_capture_link_uses_the_host_when_the_page_has_no_title(
    service: ClientLayerService, fetcher: ScriptedPageFetcher
) -> None:
    fetcher.add("https://acme.com/", "texto")
    assert (await service.capture_link(ACME, "https://acme.com/", ADMIN)).name == "acme.com"


@pytest.mark.parametrize(
    "url", ["ftp://acme.com/x", "file:///etc/passwd", "acme.com", "https://u:p@acme.com/", ""]
)
async def test_capture_link_refuses_bad_urls_before_fetching(
    service: ClientLayerService, fetcher: ScriptedPageFetcher, url: str
) -> None:
    with pytest.raises(PageCaptureError):
        await service.capture_link(ACME, url, ADMIN)
    assert fetcher.fetched == []


async def test_capture_link_with_no_text_is_refused(
    service: ClientLayerService, fetcher: ScriptedPageFetcher
) -> None:
    fetcher.add("https://acme.com/", "   ")
    with pytest.raises(PageCaptureError):
        await service.capture_link(ACME, "https://acme.com/", ADMIN)


async def test_refresh_link_recaptures_and_only_for_links(
    service: ClientLayerService, fetcher: ScriptedPageFetcher, clock: FakeClock
) -> None:
    fetcher.add("https://acme.com/", "v1", title="Acme")
    doc = await service.capture_link(ACME, "https://acme.com/", ADMIN)
    fetcher.add("https://acme.com/", "v2", title="Outro título")
    clock.advance(30)

    refreshed = await service.refresh_link(ACME, doc.id, ADMIN)

    assert refreshed.id == doc.id
    assert refreshed.body_md == "v2"
    assert refreshed.name == "Acme"  # an edited name survives a refresh
    assert refreshed.source is not None
    assert refreshed.source.captured_at == clock.now()

    typed = await service.create_document(
        ACME, name="T", description=None, body_md="t", from_file=None, principal=ADMIN
    )
    with pytest.raises(ValidationError):
        await service.refresh_link(ACME, typed.id, ADMIN)
    with pytest.raises(NotFoundError):
        await service.refresh_link(ACME, uuid4(), ADMIN)
