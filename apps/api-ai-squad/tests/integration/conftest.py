"""Integration fixtures: a real PostgreSQL 18 + pgvector container with the ``ai_crew`` DDL.

The container is started once per session. ``tests/fixtures/ai_crew_schema.sql`` (the real
``pg_dump`` of ``ai_crew``) is loaded into a *template* database, and every test that needs
a database gets a fresh copy (``CREATE DATABASE ... TEMPLATE``), so tests never share state.
"""

import os
import tempfile
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from uuid import uuid4

import docker  # type: ignore[import-untyped]
import pytest
from testcontainers.community.postgres import PostgresContainer
from testcontainers.core.config import testcontainers_config


def _configure_docker_sdk() -> None:
    """Make the Docker SDK used by testcontainers work on a developer Mac.

    - Docker Desktop exposes its socket under ``~/.docker/run``. The CLI finds it through the
      active context, but the Python SDK only reads ``DOCKER_HOST`` (default
      ``/var/run/docker.sock``). Ryuk runs inside the VM, where the default path is right.
    - ``~/.docker/config.json`` usually sets ``credsStore`` (``desktop``/``osxkeychain``).
      testcontainers always pulls the Ryuk image, the SDK asks the credential helper for
      auth, and the helper blocks waiting for the keychain in a non-interactive shell.
      Every image used here is public, so tests run with an empty Docker config.
    """
    if not os.environ.get("DOCKER_HOST") and not Path("/var/run/docker.sock").exists():
        desktop_socket = Path.home() / ".docker" / "run" / "docker.sock"
        if desktop_socket.exists():
            os.environ["DOCKER_HOST"] = f"unix://{desktop_socket}"
            os.environ.setdefault("TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE", "/var/run/docker.sock")
    if "DOCKER_CONFIG" not in os.environ:
        config_dir = Path(tempfile.mkdtemp(prefix="v4-docker-config-"))
        (config_dir / "config.json").write_text("{}")
        os.environ["DOCKER_CONFIG"] = str(config_dir)
    _disable_ryuk_when_its_image_is_missing()


def _disable_ryuk_when_its_image_is_missing() -> None:
    """Ryuk (the reaper) is pulled on first use; without Docker Hub that pull never ends.

    Fixtures here stop their own containers, so Ryuk is a safety net, not a requirement.
    """
    if "TESTCONTAINERS_RYUK_DISABLED" in os.environ:
        return
    client = docker.from_env()
    try:
        client.images.get(testcontainers_config.ryuk_image)
    except docker.errors.ImageNotFound:
        os.environ["TESTCONTAINERS_RYUK_DISABLED"] = "true"
    finally:
        client.close()


_configure_docker_sdk()

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "fixtures"
PG_IMAGE = "pgvector/pgvector:pg18"
PG_USER = "postgres"
PG_PASSWORD = "postgres"  # throwaway test container
TEMPLATE_DB = "ai_crew_template"


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    for item in items:
        if "tests/integration/" in item.nodeid:
            item.add_marker(pytest.mark.integration)


@dataclass(frozen=True)
class PostgresServer:
    container: PostgresContainer
    host: str
    port: int

    def url(self, database: str, *, driver: str = "postgresql+asyncpg") -> str:
        return f"{driver}://{PG_USER}:{PG_PASSWORD}@{self.host}:{self.port}/{database}"

    def psql(self, database: str, sql: str) -> str:
        result = self.container.exec(
            ["psql", "-v", "ON_ERROR_STOP=1", "-U", PG_USER, "-d", database, "-Atc", sql]
        )
        if result.exit_code != 0:
            raise RuntimeError(result.output.decode())
        return str(result.output.decode())

    def dump_schema(
        self, database: str, schema: str = "ai_crew", *, exclude_tables: tuple[str, ...] = ()
    ) -> str:
        command = ["pg_dump", "-U", PG_USER, "-d", database, "--schema-only", f"--schema={schema}"]
        command += [f"--exclude-table={schema}.{table}" for table in exclude_tables]
        result = self.container.exec(command)
        if result.exit_code != 0:
            raise RuntimeError(result.output.decode())
        # pg_dump 18 emits a random \restrict key per run; it is not part of the schema.
        lines = result.output.decode().splitlines()
        return "\n".join(
            line for line in lines if not line.startswith(("\\restrict", "\\unrestrict"))
        )


@pytest.fixture(scope="session")
def postgres_server() -> Iterator[PostgresServer]:
    container = PostgresContainer(
        PG_IMAGE, username=PG_USER, password=PG_PASSWORD, dbname=TEMPLATE_DB
    ).with_volume_mapping(str(FIXTURES_DIR), "/fixtures", mode="ro")
    with container:
        server = PostgresServer(
            container=container,
            host=container.get_container_host_ip(),
            port=int(container.get_exposed_port(5432)),
        )
        result = container.exec(
            [
                "psql",
                "-q",
                "-v",
                "ON_ERROR_STOP=1",
                "-U",
                PG_USER,
                "-d",
                TEMPLATE_DB,
                "-f",
                "/fixtures/ai_crew_schema.sql",
            ]
        )
        if result.exit_code != 0:
            raise RuntimeError(f"failed to load ai_crew DDL: {result.output.decode()}")
        yield server


@pytest.fixture
def fresh_database(postgres_server: PostgresServer) -> Iterator[str]:
    """Name of a brand-new database cloned from the ``ai_crew`` template."""
    name = f"t_{uuid4().hex[:12]}"
    postgres_server.psql("postgres", f"CREATE DATABASE {name} TEMPLATE {TEMPLATE_DB}")
    try:
        yield name
    finally:
        postgres_server.psql("postgres", f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
