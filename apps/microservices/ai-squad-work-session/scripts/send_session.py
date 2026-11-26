"""Send one strictly validated Crew session request to SQS."""

import argparse
import json
import os
from collections.abc import Mapping, Sequence
from pathlib import Path
from typing import TypedDict
from uuid import UUID, uuid4

import boto3
from dotenv import load_dotenv

PROJECT_ROOT = Path(__file__).resolve().parents[1]


class SessionMessage(TypedDict):
    """Describe the serialized SQS request contract.

    Attributes:
        schema_version: Version of the request contract.
        request_id: Stable idempotency identifier.
        session_id: Business session identifier.
        thread_id: LangGraph checkpoint thread identifier.
        squad_id: Configured squad identifier.
        challenge: Problem submitted to the Crew.
        information: Facts supplied with the challenge.
        constraints: Restrictions supplied with the challenge.
        step_limit: Maximum recursion depth per agent invocation.
    """

    schema_version: int
    request_id: str
    session_id: str
    thread_id: str
    squad_id: str
    challenge: str
    information: list[str]
    constraints: list[str]
    step_limit: int


def strict_uuid(value: str) -> str:
    """Return a canonical UUID or reject malformed identifiers.

    Args:
        value: UUID text supplied by the caller.

    Returns:
        Canonical hyphenated UUID text.

    Raises:
        ValueError: If the value is not already a canonical UUID.
    """
    parsed = UUID(value)
    canonical = str(parsed)
    if value != canonical:
        raise ValueError(f"UUID must use canonical lowercase form: {value}")
    return canonical


def build_message(
    *,
    squad_id: str,
    challenge: str,
    information: Sequence[str],
    constraints: Sequence[str],
    step_limit: int,
    request_id: str | None = None,
    session_id: str | None = None,
    thread_id: str | None = None,
) -> SessionMessage:
    """Build one strict message without performing network I/O.

    Args:
        squad_id: Configured squad identifier.
        challenge: Problem submitted to the Crew.
        information: Facts supplied with the challenge.
        constraints: Restrictions supplied with the challenge.
        step_limit: Maximum recursion depth per agent invocation.
        request_id: Optional canonical request UUID.
        session_id: Optional canonical session UUID.
        thread_id: Optional canonical checkpoint thread UUID.

    Returns:
        Validated serializable request message.

    Raises:
        ValueError: If text, limits, or supplied UUIDs are invalid.
    """
    if not squad_id.strip() or not challenge.strip():
        raise ValueError("Squad ID and challenge must not be blank.")
    if step_limit < 1:
        raise ValueError("Step limit must be positive.")
    identifiers = (request_id, session_id, thread_id)
    resolved_ids = [
        str(uuid4()) if value is None else strict_uuid(value) for value in identifiers
    ]
    return {
        "schema_version": 1,
        "request_id": resolved_ids[0],
        "session_id": resolved_ids[1],
        "thread_id": resolved_ids[2],
        "squad_id": squad_id,
        "challenge": challenge,
        "information": list(information),
        "constraints": list(constraints),
        "step_limit": step_limit,
    }


def required_environment(environ: Mapping[str, str], name: str) -> str:
    """Read one required non-empty environment variable.

    Args:
        environ: Environment mapping.
        name: Required variable name.

    Returns:
        Non-empty environment value.

    Raises:
        ValueError: If the variable is absent or blank.
    """
    value = environ.get(name, "").strip()
    if not value:
        raise ValueError(f"Missing required environment variable: {name}")
    return value


def parse_args() -> argparse.Namespace:
    """Parse command-line fields for one session request.

    Returns:
        Parsed command-line namespace.
    """
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--squad-id", required=True)
    parser.add_argument("--challenge", required=True)
    parser.add_argument("--information", action="append", default=[])
    parser.add_argument("--constraint", action="append", default=[])
    parser.add_argument("--step-limit", type=int, required=True)
    parser.add_argument("--request-id")
    parser.add_argument("--session-id")
    parser.add_argument("--thread-id")
    return parser.parse_args()


def main() -> None:
    """Validate, send, and print identifiers for one SQS message."""
    load_dotenv(PROJECT_ROOT / ".env")
    args = parse_args()
    queue_url = required_environment(os.environ, "CREW_QUEUE_URL")
    endpoint_url = required_environment(os.environ, "AWS_ENDPOINT_URL")
    region = required_environment(os.environ, "AWS_DEFAULT_REGION")
    message = build_message(
        squad_id=args.squad_id,
        challenge=args.challenge,
        information=args.information,
        constraints=args.constraint,
        step_limit=args.step_limit,
        request_id=args.request_id,
        session_id=args.session_id,
        thread_id=args.thread_id,
    )
    sqs = boto3.client("sqs", endpoint_url=endpoint_url, region_name=region)
    response = sqs.send_message(
        QueueUrl=queue_url,
        MessageBody=json.dumps(message, ensure_ascii=False, separators=(",", ":")),
    )
    print(
        json.dumps(
            {
                "message_id": response["MessageId"],
                "request_id": message["request_id"],
                "session_id": message["session_id"],
                "thread_id": message["thread_id"],
            },
            sort_keys=True,
        )
    )


if __name__ == "__main__":
    main()
