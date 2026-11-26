"""PostgreSQL checkpoint connection lifecycle for LangGraph."""

from collections.abc import Iterator
from contextlib import contextmanager

from langgraph.checkpoint.postgres import PostgresSaver
from psycopg import Connection
from psycopg.rows import dict_row


@contextmanager
def open_checkpointer(connection_info: str) -> Iterator[PostgresSaver]:
    """Yield a PostgreSQL saver over one explicitly managed connection.

    Args:
        connection_info: PostgreSQL connection string.

    Yields:
        Checkpoint saver bound to the managed connection.

    Raises:
        ValueError: If the connection string is blank.
    """
    if not connection_info.strip():
        raise ValueError("Checkpoint PostgreSQL connection information is required.")
    with Connection.connect(
        connection_info,
        autocommit=True,
        prepare_threshold=0,
        row_factory=dict_row,
    ) as connection:
        yield PostgresSaver(connection)


def setup_checkpointer(connection_info: str) -> None:
    """Create or migrate LangGraph checkpoint tables during provisioning.

    Args:
        connection_info: PostgreSQL connection string.
    """
    with open_checkpointer(connection_info) as checkpointer:
        checkpointer.setup()
