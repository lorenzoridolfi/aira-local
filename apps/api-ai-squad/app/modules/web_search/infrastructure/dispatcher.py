"""SQS adapter for Web Search dispatch."""

import asyncio
import json
from typing import Protocol
from uuid import UUID


class SqsClient(Protocol):
    """Operations used on the real boto3 SQS client."""

    def send_message(self, **kwargs: str) -> object: ...

    def close(self) -> None: ...


class SqsDispatcher:
    """Send a committed request ID to the configured queue."""

    def __init__(self, client: SqsClient, queue_url: str) -> None:
        self._client = client
        self._queue_url = queue_url

    async def send(self, request_id: UUID) -> None:
        """Execute the synchronous SDK operation outside the event loop."""
        await asyncio.to_thread(
            self._client.send_message,
            QueueUrl=self._queue_url,
            MessageBody=json.dumps({"request_id": str(request_id)}),
        )

    async def aclose(self) -> None:
        """Close the SDK client outside the event loop."""
        await asyncio.to_thread(self._client.close)
