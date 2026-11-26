"""Apply the canonical PostgreSQL schema and checkpoint migrations."""

import hashlib
from pathlib import Path

import psycopg

from infrastructure.postgres_checkpoints import setup_checkpointer

MIGRATIONS_PATH = Path(__file__).resolve().parents[2] / "migrations"


def migrate(connection_info: str) -> None:
    """Apply each immutable business migration exactly once.

    Args:
        connection_info: PostgreSQL connection URL.

    Raises:
        FileNotFoundError: If no migration files exist.
        ValueError: If an already applied migration changed on disk.
    """
    migrations = sorted(MIGRATIONS_PATH.glob("*.sql"))
    if not migrations:
        raise FileNotFoundError(f"No SQL migrations found in {MIGRATIONS_PATH}.")
    with psycopg.connect(connection_info) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
                applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
            )
            """
        )
        connection.commit()
        for migration in migrations:
            statement = migration.read_text(encoding="utf-8")
            digest = hashlib.sha256(statement.encode("utf-8")).hexdigest()
            with connection.transaction():
                row = connection.execute(
                    "SELECT sha256 FROM schema_migrations WHERE version = %s",
                    (migration.name,),
                ).fetchone()
                if row is not None:
                    if row[0] != digest:
                        raise ValueError(
                            f"Applied migration changed on disk: {migration.name}"
                        )
                    continue
                connection.execute(statement)
                connection.execute(
                    "INSERT INTO schema_migrations (version, sha256) VALUES (%s, %s)",
                    (migration.name, digest),
                )
    setup_checkpointer(connection_info)
