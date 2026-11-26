"""Construct the PostgreSQL repository used by the local Lambda project."""

from collections.abc import Mapping

from infrastructure.postgres_repository import PostgresRepository
from infrastructure.repository import BusinessRepository


def create_repository(environment: Mapping[str, str]) -> BusinessRepository:
    """Construct the explicitly selected repository without fallback.

    Args:
        environment: Runtime configuration mapping.

    Returns:
        Configured PostgreSQL business repository.

    Raises:
        ValueError: If required settings are absent or the backend is unsupported.
    """
    backend = _required(environment, "CREW_REPOSITORY_BACKEND")
    if backend != "postgres":
        raise ValueError(f"Unsupported CREW_REPOSITORY_BACKEND: {backend}")
    pool_size = int(environment.get("CREW_POSTGRES_POOL_SIZE", "4"))
    return PostgresRepository(
        _required(environment, "CREW_DATABASE_URL"),
        pool_size=pool_size,
    )


def _required(environment: Mapping[str, str], name: str) -> str:
    """Return one non-empty required environment setting."""
    value = environment.get(name, "").strip()
    if not value:
        raise ValueError(f"Missing required environment variable: {name}")
    return value
