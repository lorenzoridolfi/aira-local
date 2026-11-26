"""SQS publisher for terminal Crew session events."""

from typing import Protocol

from domain.events import SessionOutputEvent


class SQSClient(Protocol):
    """Define the boto3 operation required by the output publisher."""

    def send_message(self, *, QueueUrl: str, MessageBody: str) -> object:
        """Send one message to an SQS queue.

        Args:
            QueueUrl: Destination SQS queue URL.
            MessageBody: Serialized message body.

        Returns:
            Provider response object.
        """
        ...


class SessionOutputPublisher(Protocol):
    """Publish one durable terminal session event."""

    def publish(self, event: SessionOutputEvent) -> None:
        """Publish an event or raise without hiding the delivery failure.

        Args:
            event: Versioned terminal session event.
        """
        ...


class SQSOutputPublisher:
    """Publish session events to one configured SQS output queue."""

    def __init__(self, client: SQSClient, queue_url: str) -> None:
        """Bind the publisher to one SQS client and queue.

        Args:
            client: SQS-compatible client.
            queue_url: Non-empty destination queue URL.

        Raises:
            ValueError: If the queue URL is blank.
        """
        if not queue_url.strip():
            raise ValueError("Output queue URL is required.")
        self.client = client
        self.queue_url = queue_url

    def publish(self, event: SessionOutputEvent) -> None:
        """Publish one canonical JSON event to SQS.

        Args:
            event: Versioned terminal session event.
        """
        self.client.send_message(
            QueueUrl=self.queue_url,
            MessageBody=event.model_dump_json(),
        )
