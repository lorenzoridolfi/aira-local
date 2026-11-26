"""Allocate isolated schemas in explicitly configured PostgreSQL for CLI tests."""

import hashlib
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.conninfo import make_conninfo

from infrastructure.configuration import CrewConfiguration
from infrastructure.migrations import migrate
from infrastructure.postgres_repository import PostgresRepository

_connection_info: str | None = None
_configuration: CrewConfiguration | None = None
_run_id = str(uuid4())


def configure_postgres(connection_info: str) -> None:
    """Receive explicit test configuration without discovering database settings."""
    global _connection_info
    _connection_info = connection_info


def configure_services(configuration: CrewConfiguration) -> None:
    """Retain the official Hydra composition for PostgreSQL and embedding tests."""
    global _configuration
    _configuration = configuration


def service_configuration() -> CrewConfiguration:
    """Reject service tests without an explicitly selected Hydra composition."""
    if _configuration is None:
        raise RuntimeError("Service tests require --test-config-name and overrides.")
    return _configuration


def database_url() -> str:
    """Return the service database without allocating a CLI isolation schema."""
    configuration = service_configuration()
    if configuration.postgres is None:
        raise ValueError("Service tests require the Hydra PostgreSQL group.")
    return configuration.postgres.url


def postgres_database(identity: Path, *, initialize: bool = True) -> str:
    """Use a test's temporary identity to reopen the same isolated PostgreSQL schema.

    The path is only an isolation key, never a database file. Schemas and records
    are retained for inspection; this helper does not delete user or test data.
    Set initialize=False to exercise reads against a schema without business tables.
    """
    if _connection_info is None:
        raise RuntimeError(
            "CLI integration tests require --test-config-name with PostgreSQL settings."
        )
    digest = hashlib.sha256(f"{_run_id}:{identity}".encode()).hexdigest()[:32]
    schema = f"crew_test_{digest}"
    with psycopg.connect(_connection_info, autocommit=True) as connection:
        connection.execute(
            sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(sql.Identifier(schema))
        )
    connection_info = make_conninfo(
        _connection_info,
        options=f"-csearch_path={schema}",
    )
    if initialize:
        migrate(connection_info)
    return connection_info


@contextmanager
def owned_postgres_repository(
    connection_info: str, session_id: str,
) -> Iterator[PostgresRepository]:
    """Yield a real repository under a claimed lease, then close its pool."""
    with closing(PostgresRepository(connection_info)) as repository:
        request_id = str(uuid4())
        owner_id = str(uuid4())
        claim = repository.claim_request(
            request_id=request_id,
            session_id=session_id,
            payload_hash="a" * 64,
            owner_id=owner_id,
            lease_seconds=60,
        )
        assert claim.acquired
        with repository.execution_scope(request_id, session_id, owner_id):
            yield repository
