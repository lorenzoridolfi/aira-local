"""Single-use SSE tickets in Redis: the session key stays as it was, and the attachment
events tickets (namespace ``rag-attachment``, design §3.7) never open the other stream."""

from datetime import timedelta
from uuid import uuid4

from app.bootstrap.attachment_tickets_bridge import NAMESPACE, AttachmentTicketsBridge
from app.modules.dossiers.application.ports.providers import AttachmentGrant
from app.modules.orchestration.domain.session_stream import StreamGrant
from app.modules.orchestration.infrastructure.cache.stream_tickets import RedisStreamTicketStore
from app.shared.infrastructure.cache.breaker import CircuitBreaker
from app.shared.infrastructure.cache.keys import KeyBuilder

from .conftest import RecordingClient

TTL = timedelta(seconds=60)


async def test_session_and_attachment_tickets_live_apart(
    client: RecordingClient, keys: KeyBuilder, breaker: CircuitBreaker
) -> None:
    session = RedisStreamTicketStore(client, keys, breaker)
    attachments = AttachmentTicketsBridge(
        RedisStreamTicketStore(client, keys, breaker, namespace=NAMESPACE)
    )
    run = StreamGrant(run_id=uuid4(), tenant_id="t1")
    document = AttachmentGrant(document_id=uuid4(), tenant_id="t1")

    session_ticket = await session.issue(run, ttl=TTL)
    attachment_ticket = await attachments.issue(document, ttl=TTL)

    # The session key is the original one; the attachment's carries its namespace.
    assert await client.get(keys.stream_ticket(session_ticket)) is not None
    assert await client.get(keys.stream_ticket(attachment_ticket, NAMESPACE)) is not None
    assert await client.get(keys.stream_ticket(attachment_ticket)) is None

    # A ticket of one stream does not open the other, and is not consumed by trying.
    assert await attachments.redeem(session_ticket) is None
    assert await session.redeem(attachment_ticket) is None
    assert await attachments.redeem(attachment_ticket) == document
    assert await session.redeem(session_ticket) == run
    assert await attachments.redeem(attachment_ticket) is None  # single use
