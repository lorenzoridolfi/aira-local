"""The home attachments end to end (spec ``home-anexos-resumo-no-desafio``, S21: ANX-01..12,
ANX-44..47).

The real app runs the worker (``APP_MODE=all``) on the ``graph`` engine with
``LLM_PROVIDER=fake`` and ``SEARCH_PROVIDER=fake``. Two seams are replaced, both at the edge:

- S3: ``boto3.client("s3")`` answers from memory (:class:`MemoryS3`), so the production
  ``S3ObjectStorage`` (multipart, download, text writes) runs as is;
- the LLM: the container's deterministic fake, wrapped to RECORD every request (and hold one),
  without changing a single answer.

The flow: an attachment uploaded as ``application/octet-stream`` is followed by its SSE until
``ready``; the triage and the session take its id; the run input carries the
``challenge_context``, the first phase prompt has it, and the lens search of the session (the
closure the engine hands the lens' ``buscar_conhecimento``) reads the session's attachment and
never the deliverable of another session, even one indexed and searchable for the tenant.

Out of reach of the fake LLM: it never calls tools, so the lens search is exercised through the
engine's own search closure, not through a model-issued ``buscar_conhecimento`` call.
"""

import asyncio
import io
import json
from collections.abc import Callable
from typing import Any
from uuid import UUID

import boto3
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine
from testcontainers.community.redis import RedisContainer

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmCallRole,
    LlmGateway,
    LlmRequest,
    LlmResult,
)
from app.modules.orchestration.domain.challenge_context import CONTEXT_HEADER
from app.modules.orchestration.infrastructure.llm.factory import build_llm_gateway
from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.e2e.test_graph_session import SQUAD, seed_committee
from tests.fakes.tokens import TokenIssuer
from tests.integration.redis.conftest import redis_url

RAG = "/squad/v1/rag"
SESSION = "/squad/v1/session"
FACT = "XPTO-42"
FILENAME = "briefing.md"
BRIEFING = f"# Briefing\n\nO código interno do projeto é {FACT}, lançado em março.\n".encode()
CHALLENGE = "Vale lançar o novo produto este ano?"
ANCHOR = f"### [anexo: {FILENAME}]"


# ── S3 in memory ─────────────────────────────────────────────────────────────


class MemoryS3:
    """The boto3 S3 calls ``S3ObjectStorage`` makes, over a dict."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self._uploads: dict[str, dict[int, bytes]] = {}

    def put_object(self, *, Key: str, Body: bytes, **_: Any) -> dict[str, Any]:  # noqa: N803
        self.objects[Key] = Body
        return {}

    def create_multipart_upload(self, *, Key: str, **_: Any) -> dict[str, Any]:  # noqa: N803
        upload_id = f"up-{len(self._uploads) + 1}"
        self._uploads[upload_id] = {}
        return {"UploadId": upload_id}

    def upload_part(
        self,
        *,
        UploadId: str,  # noqa: N803
        PartNumber: int,  # noqa: N803
        Body: bytes,  # noqa: N803
        **_: Any,
    ) -> dict[str, Any]:
        self._uploads[UploadId][PartNumber] = Body
        return {"ETag": f'"etag-{PartNumber}"'}

    def complete_multipart_upload(
        self,
        *,
        Key: str,  # noqa: N803
        UploadId: str,  # noqa: N803
        **_: Any,
    ) -> dict[str, Any]:
        parts = self._uploads.pop(UploadId)
        self.objects[Key] = b"".join(parts[n] for n in sorted(parts))
        return {}

    def abort_multipart_upload(self, *, UploadId: str, **_: Any) -> dict[str, Any]:  # noqa: N803
        self._uploads.pop(UploadId, None)
        return {}

    def download_fileobj(self, bucket: str, key: str, fileobj: io.BufferedWriter) -> None:
        fileobj.write(self.objects[key])

    def delete_object(self, *, Key: str, **_: Any) -> dict[str, Any]:  # noqa: N803
        self.objects.pop(Key, None)
        return {}

    def generate_presigned_url(self, _op: str, *, Params: dict[str, str], **_: Any) -> str:  # noqa: N803
        return f"https://s3.test/{Params['Key']}"


# ── the recording fake LLM ───────────────────────────────────────────────────


class RecordingLlm:
    """Wraps the container's fake gateway: records every request; holds the first one
    :attr:`hold` matches until :attr:`release` is set. Answers are the fake's own."""

    def __init__(self, inner: LlmGateway) -> None:
        self._inner = inner
        self.requests: list[LlmRequest] = []
        self.hold: Callable[[LlmRequest], bool] | None = None
        self.held = asyncio.Event()
        self.release = asyncio.Event()

    async def complete(self, request: LlmRequest) -> LlmResult:
        self.requests.append(request)
        if self.hold is not None and self.hold(request):
            self.hold = None
            self.held.set()
            await self.release.wait()
        return await self._inner.complete(request)


def prompt_of(request: LlmRequest) -> str:
    return "\n\n".join(message.content for message in request.messages)


@pytest.fixture
def s3(monkeypatch: pytest.MonkeyPatch) -> MemoryS3:
    memory = MemoryS3()
    real: Any = boto3.client

    def client(service: str, *args: Any, **kwargs: Any) -> Any:
        return memory if service == "s3" else real(service, *args, **kwargs)

    monkeypatch.setattr(boto3, "client", client)
    return memory


@pytest.fixture
def llm(monkeypatch: pytest.MonkeyPatch) -> RecordingLlm:
    recorder: RecordingLlm | None = None

    def recording(*args: Any, **kwargs: Any) -> LlmGateway:
        nonlocal recorder
        recorder = RecordingLlm(build_llm_gateway(*args, **kwargs))
        return recorder

    # The container imports the factory by name: the fake it builds is wrapped, not replaced.
    monkeypatch.setattr("app.bootstrap.container.build_llm_gateway", recording)

    class Late:
        """The recorder exists only once the app starts; this forwards to it."""

        def __getattr__(self, name: str) -> Any:
            assert recorder is not None, "the app has not built its LLM gateway yet"
            return getattr(recorder, name)

        def __setattr__(self, name: str, value: Any) -> None:
            assert recorder is not None, "the app has not built its LLM gateway yet"
            setattr(recorder, name, value)

    late: Any = Late()
    return late  # type: ignore[no-any-return]


@pytest.fixture
async def api(
    start_api: ApiFactory,
    *,
    db: AsyncEngine,  # seeds the ``committee`` squad of ``tenant-a``
    migrated_database: str,
    redis_container: RedisContainer,
    issuer: TokenIssuer,
    s3: MemoryS3,
    llm: RecordingLlm,
) -> Api:
    return await start_api(
        api_settings(
            migrated_database,
            issuer,
            redis=redis_url(redis_container),
            run_engine_default="graph",
            knowledge_bucket="e2e-knowledge",
            knowledge_bucket_region="us-east-1",
            attachment_events_poll_seconds=0.1,
        )
    )


# ── helpers ──────────────────────────────────────────────────────────────────


async def sse(api: Api, path: str, **params: str) -> list[tuple[str, Any]]:
    """Every frame of an SSE until it closes (``httpx.ASGITransport`` buffers the body)."""
    frames: list[tuple[str, Any]] = []
    event = ""
    async with asyncio.timeout(90), api.client.stream("GET", path, params=params) as response:
        assert response.status_code == 200, await response.aread()
        async for line in response.aiter_lines():
            if line.startswith("event:"):
                event = line.removeprefix("event:").strip()
            elif line.startswith("data:"):
                frames.append((event, json.loads(line.removeprefix("data:").strip())))
    return frames


async def follow_session(api: Api, session_id: str) -> list[tuple[str, Any]]:
    response = await api.client.post(f"{SESSION}/{session_id}/stream/ticket", headers=api.headers())
    assert response.status_code == 200, response.text
    return await sse(api, f"{SESSION}/{session_id}/stream", ticket=response.json()["ticket"])


async def create_session(api: Api, **extra: Any) -> str:
    body = {"challenge": CHALLENGE, "squad": SQUAD, **extra}
    response = await api.client.post(SESSION, json=body, headers=api.headers())
    assert response.status_code == 200, response.text
    session_id: str = response.json()["session_id"]
    return session_id


async def ready_deliverable(api: Api, session_id: str) -> dict[str, Any]:
    """The tenant's ``deliverable`` document of ``session_id`` once indexed (RAG-04)."""
    async with asyncio.timeout(30):
        while True:
            listed = await api.client.get(
                f"{RAG}/documents", params={"kind": "deliverable"}, headers=api.headers()
            )
            assert listed.status_code == 200, listed.text
            found = [d for d in listed.json() if d["run_id"] == session_id]
            if found and found[0]["status"] == "READY":
                document: dict[str, Any] = found[0]
                return document
            await asyncio.sleep(0.1)


async def run_input(db: AsyncEngine, run_id: str) -> dict[str, Any]:
    async with db.connect() as conn:
        row = (
            await conn.execute(
                text("SELECT input FROM ai_crew.orch_run WHERE id = :r"), {"r": UUID(run_id)}
            )
        ).one()
    value: dict[str, Any] = row[0] if isinstance(row[0], dict) else json.loads(row[0])
    return value


def first_participant(request: LlmRequest) -> bool:
    return request.call_role is LlmCallRole.PARTICIPANT


# ── the stages ───────────────────────────────────────────────────────────────


async def finished_deliverable(api: Api) -> str:
    """Another session of the tenant, finished: its outcome is indexed as a ``deliverable``
    the tenant can search, so the lens search later has something to leak. Its document id."""
    other = await create_session(api)
    frames = await follow_session(api, other)
    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done", frames[-1]
    document = await ready_deliverable(api, other)
    searched = await api.client.post(
        f"{RAG}/search",
        json={"space": "deliverable", "query": "Resumo", "session_id": other},
        headers=api.headers(),
    )
    assert searched.status_code == 200, searched.text
    assert searched.json(), "the other session's deliverable must be searchable"
    return str(document["id"])


async def upload_until_ready(api: Api, s3: MemoryS3) -> str:
    """Steps 1 and 2: the upload as octet-stream (ANX-01) and its SSE, opened by a single-use
    ticket, until ``ready`` (ANX-02, ANX-25..30). The attachment id."""
    headers = api.headers()
    upload = await api.client.post(
        f"{RAG}/attachments",
        params={"filename": FILENAME},
        content=BRIEFING,
        headers={**headers, "Content-Type": "application/octet-stream"},
    )
    assert upload.status_code == 202, upload.text
    attachment = upload.json()
    attachment_id: str = attachment["id"]
    assert (attachment["kind"], attachment["title"]) == ("attachment", FILENAME)

    ticket = await api.client.post(
        f"{RAG}/attachments/{attachment_id}/events/ticket", headers=headers
    )
    assert ticket.status_code == 200, ticket.text
    events_path = f"{RAG}/attachments/{attachment_id}/events"
    frames = await sse(api, events_path, ticket=ticket.json()["ticket"])
    assert frames, "the stream sent nothing"
    assert frames[-1] == ("ready", {}), frames
    assert all(name in {"stage", "ready"} for name, _ in frames), frames
    replay = await api.client.get(events_path, params={"ticket": ticket.json()["ticket"]})
    assert replay.status_code == 401  # single use

    detail = await api.client.get(f"{RAG}/documents/{attachment_id}", headers=headers)
    assert detail.status_code == 200, detail.text
    assert (detail.json()["status"], detail.json()["summary_status"]) == ("READY", "READY")
    # The original, the extracted text and the summary are in the bucket (ANX-21, ANX-23).
    keys = [key for key in s3.objects if attachment_id in key]
    assert len(keys) == 3, keys
    assert BRIEFING in s3.objects.values()
    return attachment_id


async def assert_triage_reads_the_summaries(
    api: Api, llm: RecordingLlm, attachment_id: str
) -> None:
    """Step 3: the triage prompt carries the attachments' summaries (ANX-12)."""
    mark = len(llm.requests)
    suggested = await api.client.post(
        f"{SESSION}/suggestions",
        json={"challenge": CHALLENGE, "attachment_ids": [attachment_id]},
        headers=api.headers(),
    )
    assert suggested.status_code == 200, suggested.text
    triage = [r for r in llm.requests[mark:] if r.call_role is LlmCallRole.TRIAGE]
    assert len(triage) == 1
    assert CONTEXT_HEADER in prompt_of(triage[0]) and ANCHOR in prompt_of(triage[0])


async def assert_the_lens_search_reads_only_the_attachment(
    api: Api, session_id: str, attachment_id: str, other_deliverable: str
) -> None:
    """Step 7: the lens search of the run (the closure the engine hands the lens'
    ``buscar_conhecimento``, built from the RUNNING run): the session's attachment in its own
    space, never a deliverable (ANX-44..47)."""
    service: Any = api.app.state.container.graph_engine._api
    lens_search = service._knowledge_search(await service._context(UUID(session_id), "e2e"))
    assert lens_search is not None
    found = await lens_search(f"{FACT} Resumo simulado")
    assert found.attachments, "the session's attachment must be found"
    assert {p.document_id for p in found.attachments} == {attachment_id}
    assert any(FACT in p.content for p in found.attachments)
    every = [*found.attachments, *found.dossiers]
    assert all(p.kind != "deliverable" for p in every), every
    assert other_deliverable not in {p.document_id for p in every}


# ── the flow ─────────────────────────────────────────────────────────────────


async def test_an_attachment_flows_from_the_upload_to_the_session_and_its_lens_search(
    api: Api, db: AsyncEngine, s3: MemoryS3, llm: RecordingLlm
) -> None:
    await seed_committee(api)
    other_deliverable = await finished_deliverable(api)
    attachment_id = await upload_until_ready(api, s3)
    await assert_triage_reads_the_summaries(api, llm, attachment_id)

    # 4. The session with the attachment; held at its first lens so the run stays RUNNING.
    llm.hold = first_participant
    mark = len(llm.requests)
    session_id = await create_session(api, attachment_ids=[attachment_id])
    async with asyncio.timeout(60):
        await llm.held.wait()

    # 5. The run input carries the challenge context, written once at start (ANX-07, ANX-10);
    # the typed challenge stays as typed (ANX-09).
    stored = await run_input(db, session_id)
    context = stored["challenge_context"]
    assert context.startswith(CONTEXT_HEADER) and ANCHOR in context
    assert CHALLENGE in json.dumps(stored, ensure_ascii=False)
    assert CONTEXT_HEADER not in str(stored.get("challenge", ""))

    # 6. The first phase prompt (the frame-challenge, before any lens) has the block (ANX-08).
    first_phase = llm.requests[mark]
    assert first_phase.call_role is LlmCallRole.ORCHESTRATOR, first_phase.call_role
    assert CHALLENGE in prompt_of(first_phase)
    assert CONTEXT_HEADER in prompt_of(first_phase) and ANCHOR in prompt_of(first_phase)

    await assert_the_lens_search_reads_only_the_attachment(
        api, session_id, attachment_id, other_deliverable
    )

    llm.release.set()
    frames = await follow_session(api, session_id)
    assert frames[-1][0] == "ended" and frames[-1][1]["status"] == "done", frames[-1]
    # The screens keep the typed challenge only (ANX-09).
    shown = await api.client.get(f"{SESSION}/{session_id}", headers=api.headers())
    assert shown.status_code == 200, shown.text
    assert shown.json()["challenge"] == CHALLENGE
    # The room shows the very copy the engine uses (SDC-01).
    assert shown.json()["challenge_context"] == context
