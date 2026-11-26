"""``/squad/v1/rag/*`` over HTTP (RAG-01, RAG-07..RAG-11, ANX-01, 21, 22): the real router,
problem handlers, body limit and token authenticator on a bare app, with the use cases over the
in-memory store. The upload is the raw file (``application/octet-stream`` or its own type) with
``?filename=`` (design §3.1)."""

from collections.abc import AsyncIterator
from dataclasses import replace
from types import SimpleNamespace
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI

from app.modules.dossiers.application.hybrid_search import HybridSearch
from app.modules.dossiers.application.use_cases.attachment_events import (
    AttachmentEventsUseCase,
    IssueAttachmentTicket,
)
from app.modules.dossiers.application.use_cases.attachments import StreamAttachment
from app.modules.dossiers.application.use_cases.ingest_document import IngestDocument
from app.modules.dossiers.application.use_cases.knowledge import (
    DeleteKnowledgeDocument,
    GetKnowledgeDocument,
    IndexDeliverable,
    ListKnowledgeDocuments,
    SearchKnowledge,
    SessionDeliverableKnowledge,
)
from app.modules.dossiers.interfaces.http.rag_router import BODY_LIMIT_EXEMPT, router
from app.shared.application.auth import AuthPolicy, TokenAuthenticator
from app.shared.infrastructure.auth.verifiers import JwtExpectations, PemTokenVerifier
from app.shared.interfaces.http.body_limit import BodySizeLimitMiddleware
from app.shared.interfaces.http.problems import install_problem_handlers
from tests.fakes.attachment_tickets import InMemoryAttachmentTicketStore
from tests.fakes.dossiers_providers import (
    FakeDocumentSummarizer,
    FakeTextExtractor,
    InMemoryObjectStorage,
)
from tests.fakes.tokens import AUDIENCE, ISSUER, TokenIssuer
from tests.unit.dossiers.conftest import Env

POLICY = AuthPolicy(role_scopes={}, default_role_scopes=frozenset({"runs:read", "runs:write"}))
FILE = ("contrato.md", b"# Contrato\n\nPrazo de entrega de 90 dias.", "text/markdown")
MIB = 1024 * 1024
REQUEST_LIMIT = 6 * MIB  # ``MAX_REQUEST_BODY_BYTES``, the limit of every other route
ATTACHMENT_LIMIT = 8 * MIB  # ``ATTACHMENT_MAX_BYTES`` of this app (the default is 50 MiB)
ATTACHMENTS = "/squad/v1/rag/attachments"
SEARCH = "/squad/v1/rag/search"


@pytest.fixture(scope="module")
def issuer() -> TokenIssuer:
    return TokenIssuer()


@pytest.fixture
def storage() -> InMemoryObjectStorage:
    return InMemoryObjectStorage()


async def _app(env: Env, issuer: TokenIssuer, storage: InMemoryObjectStorage | None) -> FastAPI:
    app = FastAPI()
    install_problem_handlers(app)
    app.add_middleware(BodySizeLimitMiddleware, max_bytes=REQUEST_LIMIT, exempt=BODY_LIMIT_EXEMPT)
    app.state.authenticator = TokenAuthenticator(
        PemTokenVerifier(
            issuer.public_pem,
            JwtExpectations(issuer=ISSUER, audience=AUDIENCE, algorithms=("RS256",)),
        ),
        POLICY,
    )
    search = HybridSearch(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        reranker=env.reranker,
        settings=env.settings,
    )
    tickets = InMemoryAttachmentTicketStore()
    app.state.dossiers = SimpleNamespace(
        issue_attachment_ticket=IssueAttachmentTicket(uow_factory=env.store.uow, tickets=tickets),
        attachment_events=AttachmentEventsUseCase(
            uow_factory=env.store.uow, tickets=tickets, poll_seconds=0.01, max_seconds=1.0
        ),
        stream_attachment=StreamAttachment(
            uow_factory=env.store.uow,
            ids=env.ids,
            clock=env.clock,
            scheduler=env.scheduler,
            storage=storage,
            settings=replace(env.settings, attachment_max_bytes=ATTACHMENT_LIMIT),
        ),
        list_knowledge_documents=ListKnowledgeDocuments(env.store.uow),
        get_knowledge_document=GetKnowledgeDocument(
            uow_factory=env.store.uow, storage=storage, settings=env.settings
        ),
        delete_knowledge_document=DeleteKnowledgeDocument(
            uow_factory=env.store.uow, storage=storage
        ),
        search_knowledge=SearchKnowledge(
            uow_factory=env.store.uow,
            search=search,
            session_knowledge=SessionDeliverableKnowledge(
                uow_factory=env.store.uow,
                search=search,
                scheduler=env.scheduler,
                settings=env.settings,
            ),
            settings=env.settings,
        ),
    )
    app.include_router(router, include_in_schema=False)
    return app


@pytest.fixture
async def http(
    env: Env, issuer: TokenIssuer, storage: InMemoryObjectStorage
) -> AsyncIterator[httpx.AsyncClient]:
    app = await _app(env, issuer, storage)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client


def _user(issuer: TokenIssuer, tenant: str = "t1") -> dict[str, str]:
    return issuer.bearer(tenant_id=tenant)


async def _post(
    http: httpx.AsyncClient,
    file: tuple[str, bytes, str] = FILE,
    headers: dict[str, str] | None = None,
) -> httpx.Response:
    """A raw upload of ``file`` (name, bytes, type): the bytes are the body (design §3.1)."""
    name, data, media_type = file
    return await http.post(
        ATTACHMENTS,
        params={"filename": name},
        content=data,
        headers={**(headers or {}), "Content-Type": media_type},
    )


async def _ingest_all(env: Env, storage: InMemoryObjectStorage) -> None:
    ingest = IngestDocument(
        uow_factory=env.store.uow,
        embeddings=env.embeddings,
        ids=env.ids,
        settings=env.settings,
        storage=storage,
        extractor=FakeTextExtractor(),
        summarizer=FakeDocumentSummarizer(),
    )
    for document_id in list(env.scheduler.scheduled):
        await ingest.execute(document_id)


async def test_upload_list_search_get_and_delete_for_the_tenant(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env, storage: InMemoryObjectStorage
) -> None:
    created = await _post(http, headers=_user(issuer))
    assert created.status_code == 202, created.text
    body = created.json()
    assert body["kind"] == "attachment" and body["status"] == "PENDING"
    assert body["stage"] == "stored"
    assert body["source_type"] == "text/markdown"
    assert body["size_bytes"] == len(FILE[1])
    await _ingest_all(env, storage)

    listed = (await http.get("/squad/v1/rag/documents", headers=_user(issuer))).json()
    assert [(d["id"], d["status"]) for d in listed] == [(body["id"], "READY")]
    hits = (
        await http.post(
            SEARCH,
            json={
                "space": "attachments",
                "query": "prazo de entrega",
                "attachment_ids": [body["id"]],
            },
            headers=_user(issuer),
        )
    ).json()
    assert hits and hits[0]["title"] == "contrato.md" and "90 dias" in hits[0]["content"]

    detail = (await http.get(f"/squad/v1/rag/documents/{body['id']}", headers=_user(issuer))).json()
    assert detail["download_url"].startswith("https://storage.test/tenants/t1/squad/attachments/")
    assert (detail["stage"], detail["summary_status"], detail["failure_code"]) == (
        None,
        "READY",
        None,
    )
    assert "summary" not in detail and "summary" not in listed[0]  # never exposed (D-3)
    assert len(storage.objects) == 3  # original, extracted.md and summary.md

    deleted = await http.delete(f"/squad/v1/rag/documents/{body['id']}", headers=_user(issuer))
    assert deleted.status_code == 204
    assert storage.objects == {}  # the three objects go with it (ANX-32)


async def test_another_tenant_sees_nothing_and_gets_404(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env, storage: InMemoryObjectStorage
) -> None:
    created = (await _post(http, headers=_user(issuer))).json()
    await _ingest_all(env, storage)
    other = _user(issuer, "t2")

    assert (await http.get("/squad/v1/rag/documents", headers=other)).json() == []
    assert (
        await http.get(f"/squad/v1/rag/documents/{created['id']}", headers=other)
    ).status_code == 404
    assert (
        await http.delete(f"/squad/v1/rag/documents/{created['id']}", headers=other)
    ).status_code == 404
    hits = await http.post(
        SEARCH,
        json={"space": "attachments", "query": "prazo", "attachment_ids": [created["id"]]},
        headers=other,
    )
    assert hits.status_code == 404


async def test_mjv_admin_acts_for_the_picked_customer_and_unscoped_is_400(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    admin = issuer.bearer(roles=("mjv-admin",), tenant_id="tenant-mjv")
    unscoped = await http.get("/squad/v1/rag/documents", headers=admin)
    assert unscoped.status_code == 400
    assert unscoped.json()["code"] == "bad_request"

    created = await _post(http, headers={**admin, "x-customer-id": "t1"})
    assert created.status_code == 202
    mine = (await http.get("/squad/v1/rag/documents", headers=_user(issuer))).json()
    assert [d["id"] for d in mine] == [created.json()["id"]]


async def test_bad_files_map_to_their_statuses(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    headers = _user(issuer)
    xlsx = await _post(http, ("a.xlsx", b"x", "application/zip"), headers)
    empty = await _post(http, ("a.md", b"", "text/markdown"), headers)
    big = await _post(http, ("a.md", b"x" * (ATTACHMENT_LIMIT + 1), "text/markdown"), headers)
    renamed = await _post(http, ("a.pdf", b"PK\x03\x04not a pdf", "application/pdf"), headers)
    assert (xlsx.status_code, empty.status_code, big.status_code) == (415, 422, 413)
    assert renamed.status_code == 415  # the head must match the type (ANX-22)
    assert (await _post(http)).status_code == 401


async def test_without_storage_the_upload_is_503(env: Env, issuer: TokenIssuer) -> None:
    app = await _app(env, issuer, None)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        response = await _post(client, headers=_user(issuer))
    assert response.status_code == 503


async def test_a_file_above_the_request_limit_passes_the_upload_route(
    http: httpx.AsyncClient, issuer: TokenIssuer, storage: InMemoryObjectStorage
) -> None:
    """7 MiB: above the 6 MiB of the middleware, below the limit of the use case (ANX-21)."""
    data = b"# Grande\n\n" + b"x" * (7 * MIB)
    response = await _post(http, ("grande.md", data, "application/octet-stream"), _user(issuer))
    assert response.status_code == 202, response.text
    assert response.json()["size_bytes"] == len(data)
    [writer] = storage.writers
    assert writer.completed and sum(len(p) for p in writer.parts) == len(data)


async def test_every_other_route_keeps_the_request_limit(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    response = await http.post(
        SEARCH,
        content=b'{"query": "' + b"x" * (7 * MIB) + b'"}',
        headers={**_user(issuer), "Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["code"] == "payload_too_large"


async def test_a_declared_length_above_the_limit_is_413_without_reading_the_body(
    http: httpx.AsyncClient, issuer: TokenIssuer, storage: InMemoryObjectStorage
) -> None:
    read: list[bytes] = []

    async def body() -> AsyncIterator[bytes]:
        read.append(b"")  # the app pulled the body
        yield b"%PDF-"

    response = await http.post(
        ATTACHMENTS,
        params={"filename": "a.pdf"},
        content=body(),
        headers={
            **_user(issuer),
            "Content-Type": "application/pdf",
            "Content-Length": str(60 * MIB),
        },
    )
    assert response.status_code == 413
    assert response.json()["code"] == "payload_too_large"
    assert read == [] and storage.writers == []


async def test_without_filename_the_upload_is_422(
    http: httpx.AsyncClient, issuer: TokenIssuer, storage: InMemoryObjectStorage
) -> None:
    response = await http.post(
        ATTACHMENTS,
        content=FILE[1],
        headers={**_user(issuer), "Content-Type": "text/markdown"},
    )
    assert response.status_code == 422
    assert storage.writers == []


async def _deliver(env: Env, tenant: str, run_id: UUID, content: str) -> None:
    await IndexDeliverable(
        uow_factory=env.store.uow,
        ids=env.ids,
        clock=env.clock,
        scheduler=env.scheduler,
        settings=env.settings,
    ).execute(tenant_id=tenant, run_id=run_id, title=f"Entregável {run_id}", content=content)


async def test_search_without_space_is_422(http: httpx.AsyncClient, issuer: TokenIssuer) -> None:
    """ANX-51: the space is required, there is no search over the whole corpus."""
    response = await http.post(SEARCH, json={"query": "prazo"}, headers=_user(issuer))
    unknown = await http.post(
        SEARCH, json={"space": "dossiers", "query": "prazo"}, headers=_user(issuer)
    )
    no_ids = await http.post(
        SEARCH,
        json={"space": "attachments", "query": "prazo", "attachment_ids": []},
        headers=_user(issuer),
    )
    assert (response.status_code, unknown.status_code, no_ids.status_code) == (422, 422, 422)


async def test_attachments_space_reads_only_the_given_attachments(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env, storage: InMemoryObjectStorage
) -> None:
    first = (await _post(http, headers=_user(issuer))).json()
    other = ("outro.md", b"# Outro\n\nPrazo de entrega de 30 dias.", "text/markdown")
    await _post(http, other, _user(issuer))
    await _deliver(env, "t1", uuid4(), "Prazo de entrega de 60 dias.")
    await _ingest_all(env, storage)

    hits = await http.post(
        SEARCH,
        json={"space": "attachments", "query": "prazo de entrega", "attachment_ids": [first["id"]]},
        headers=_user(issuer),
    )
    assert hits.status_code == 200, hits.text
    assert {h["document_id"] for h in hits.json()} == {first["id"]}


async def test_deliverable_space_reads_only_the_sessions_deliverable(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env, storage: InMemoryObjectStorage
) -> None:
    run, other_run = uuid4(), uuid4()
    await _post(http, headers=_user(issuer))  # an attachment with the same words
    await _deliver(env, "t1", run, "Prazo de entrega de 90 dias, na fase 1.")
    await _deliver(env, "t1", other_run, "Prazo de entrega de 90 dias, de outra sessão.")
    await _ingest_all(env, storage)

    def body(session: UUID) -> dict[str, object]:
        return {"space": "deliverable", "query": "prazo de entrega", "session_id": str(session)}

    mine = await http.post(SEARCH, json=body(run), headers=_user(issuer))
    assert mine.status_code == 200, mine.text
    assert [(h["kind"], h["title"]) for h in mine.json()] == [("deliverable", f"Entregável {run}")]
    foreign = await http.post(SEARCH, json=body(run), headers=_user(issuer, "t2"))
    assert foreign.status_code == 404  # the run's deliverable is not the tenant's


async def test_deliverable_space_before_it_is_ready_is_empty(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env
) -> None:
    run = uuid4()
    await _deliver(env, "t1", run, "Prazo de entrega de 90 dias.")  # still PENDING
    response = await http.post(
        SEARCH,
        json={"space": "deliverable", "query": "prazo", "session_id": str(run)},
        headers=_user(issuer),
    )
    assert (response.status_code, response.json()) == (200, [])


# ── attachment events (ANX-02, 25-30, design §3.7) ──────────────────────────


async def _ticket(http: httpx.AsyncClient, document_id: str, headers: dict[str, str]) -> str:
    response = await http.post(f"{ATTACHMENTS}/{document_id}/events/ticket", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["expires_in"] == 60
    return str(response.json()["ticket"])


async def _read_events(
    http: httpx.AsyncClient, document_id: str, ticket: str
) -> list[tuple[str, str]]:
    frames: list[tuple[str, str]] = []
    event = ""
    async with http.stream(
        "GET", f"{ATTACHMENTS}/{document_id}/events", params={"ticket": ticket}
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        async for line in response.aiter_lines():
            if line.startswith("event:"):
                event = line.removeprefix("event:").strip()
            elif line.startswith("data:"):
                frames.append((event, line.removeprefix("data:").strip()))
    return frames


async def test_attachment_events_follow_the_document_to_ready(
    http: httpx.AsyncClient, issuer: TokenIssuer, env: Env, storage: InMemoryObjectStorage
) -> None:
    created = (await _post(http, headers=_user(issuer))).json()
    pending = await _read_events(
        http, created["id"], await _ticket(http, created["id"], _user(issuer))
    )
    assert pending[0] == ("stage", '{"stage": "stored"}')
    assert pending[-1] == ("failed", '{"code": "timeout"}')  # nobody ingested it (1 s ceiling)

    await _ingest_all(env, storage)
    ticket = await _ticket(http, created["id"], _user(issuer))
    assert await _read_events(http, created["id"], ticket) == [("ready", "{}")]
    reused = await http.get(f"{ATTACHMENTS}/{created['id']}/events", params={"ticket": ticket})
    assert reused.status_code == 401  # single use


async def test_a_ticket_of_attachment_a_on_b_is_401_and_another_tenant_404(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    first = (await _post(http, headers=_user(issuer))).json()["id"]
    second = (await _post(http, headers=_user(issuer))).json()["id"]
    ticket = await _ticket(http, first, _user(issuer))
    wrong = await http.get(f"{ATTACHMENTS}/{second}/events", params={"ticket": ticket})
    assert wrong.status_code == 401
    missing = await http.get(f"{ATTACHMENTS}/{second}/events")
    assert missing.status_code == 401

    foreign = await http.post(f"{ATTACHMENTS}/{first}/events/ticket", headers=_user(issuer, "t2"))
    assert foreign.status_code == 404
    assert (await http.post(f"{ATTACHMENTS}/{first}/events/ticket")).status_code == 401


async def test_the_mjv_ticket_freezes_the_picked_customer(
    http: httpx.AsyncClient, issuer: TokenIssuer
) -> None:
    created = (await _post(http, headers=_user(issuer))).json()["id"]
    admin = issuer.bearer(roles=("mjv-admin",), tenant_id="tenant-mjv")
    ticket = await _ticket(http, created, {**admin, "x-customer-id": "t1"})
    frames = await _read_events(http, created, ticket)
    assert frames[0] == ("stage", '{"stage": "stored"}')  # read as t1, the frozen tenant
