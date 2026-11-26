"""Construct the PostgreSQL repository used by the local Lambda project."""

from infrastructure.configuration import PostgresConfiguration
from infrastructure.postgres_repository import PostgresRepository
from infrastructure.repository import BusinessRepository


def create_repository(configuration: PostgresConfiguration) -> BusinessRepository:
    """Construct the explicitly selected repository without fallback.

    Args:
        configuration: Explicit PostgreSQL configuration.

    Returns:
        Configured PostgreSQL business repository.

    Raises:
        ValueError: If required settings are absent or the backend is unsupported.
    """
    backend = configuration.backend
    if backend != "postgres":
        raise ValueError(f"Unsupported repository backend: {backend}")
    return PostgresRepository(
        configuration.url,
        pool_size=configuration.pool_size,
    )
