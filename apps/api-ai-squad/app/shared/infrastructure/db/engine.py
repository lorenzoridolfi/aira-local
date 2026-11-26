"""Async SQLAlchemy engine and session factory (one engine per process).

Compatible with RDS Proxy: no session-level ``SET`` and no session advisory locks. TLS is
configured through ``ssl`` on asyncpg, either with the AWS CA bundle (``DB_SSL_ROOT_CERT``)
or with the ``sslmode`` found in the URL.
"""

import logging
import ssl
from dataclasses import dataclass

from sqlalchemy.engine import URL, make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker
from sqlalchemy.ext.asyncio import create_async_engine as _create_async_engine

ASYNC_DRIVER = "postgresql+asyncpg"
_SSL_QUERY_KEYS = ("sslmode", "ssl")
_ASYNCPG_SSL_MODES = frozenset(
    {"disable", "allow", "prefer", "require", "verify-ca", "verify-full"}
)

logger = logging.getLogger(__name__)


class DatabaseConfigError(ValueError):
    """The database URL or TLS configuration is unusable."""


@dataclass(frozen=True, slots=True)
class DatabaseConfig:
    url: str
    pool_size: int = 10
    max_overflow: int = 5
    pool_recycle_seconds: int = 1800
    ssl_root_cert: str | None = None
    echo: bool = False

    def __repr__(self) -> str:
        return f"DatabaseConfig(url=***, pool_size={self.pool_size})"


def to_async_url(raw_url: str) -> tuple[URL, str | None]:
    """Normalize ``raw_url`` to the asyncpg driver and pull out the TLS mode.

    asyncpg rejects ``sslmode`` as a query parameter, so it is removed from the URL and
    returned separately to be passed as ``connect_args["ssl"]``.
    """
    try:
        url = make_url(raw_url)
    except Exception as exc:
        raise DatabaseConfigError("DATABASE_URL is not a valid database URL") from exc
    if not url.drivername.startswith("postgresql"):
        raise DatabaseConfigError("DATABASE_URL must point to PostgreSQL")
    ssl_mode: str | None = None
    for key in _SSL_QUERY_KEYS:
        value = url.query.get(key)
        if isinstance(value, str):
            ssl_mode = value
    if ssl_mode is not None and ssl_mode not in _ASYNCPG_SSL_MODES:
        raise DatabaseConfigError(f"unsupported sslmode: {ssl_mode}")
    url = url.set(drivername=ASYNC_DRIVER).difference_update_query(_SSL_QUERY_KEYS)
    return url, ssl_mode


def build_connect_args(ssl_mode: str | None, ssl_root_cert: str | None) -> dict[str, object]:
    if ssl_root_cert:
        context = ssl.create_default_context(cafile=ssl_root_cert)
        context.check_hostname = ssl_mode != "verify-ca"
        return {"ssl": context}
    if ssl_mode is not None:
        return {"ssl": ssl_mode}
    return {}


def describe_database(
    url: URL, ssl_mode: str | None, ssl_root_cert: str | None
) -> dict[str, object]:
    """Which database the process talks to, safe to log (never the password)."""
    return {
        "db_host": url.host,
        "db_port": url.port,
        "db_name": url.database,
        "db_user": url.username,
        "db_ssl_mode": ssl_mode,
        "db_ssl_root_cert": bool(ssl_root_cert),
    }


def create_engine(config: DatabaseConfig) -> AsyncEngine:
    url, ssl_mode = to_async_url(config.url)
    logger.info(
        "database_engine_created",
        extra={
            **describe_database(url, ssl_mode, config.ssl_root_cert),
            "db_pool_size": config.pool_size,
            "db_max_overflow": config.max_overflow,
        },
    )
    return _create_async_engine(
        url,
        pool_size=config.pool_size,
        max_overflow=config.max_overflow,
        pool_pre_ping=True,
        pool_recycle=config.pool_recycle_seconds,
        echo=config.echo,
        connect_args=build_connect_args(ssl_mode, config.ssl_root_cert),
    )


def create_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, expire_on_commit=False)
