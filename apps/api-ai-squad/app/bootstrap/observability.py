"""Process-wide logging and tracing setup (FONTE §13).

Called once per process by both entrypoints (FastAPI lifespan and ``python -m app.worker``).
The tracer provider and the Redis instrumentation are global, so repeated calls (tests that
build several apps in one process) are no-ops.
"""

from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.redis import RedisInstrumentor
from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor
from sqlalchemy.ext.asyncio import AsyncEngine
from starlette.types import ASGIApp

from app.bootstrap.settings import Settings
from app.shared.infrastructure.observability.logging import configure_logging
from app.shared.infrastructure.observability.tracing import configure_tracing

_tracing_configured = False


def setup_observability(settings: Settings) -> None:
    global _tracing_configured  # noqa: PLW0603 - the tracer provider is process-global
    configure_logging(settings.log_level)
    if _tracing_configured:
        return
    configure_tracing(
        settings.app_name, settings.env, otlp_endpoint=settings.otel_exporter_otlp_endpoint
    )
    RedisInstrumentor().instrument()
    _tracing_configured = True


def instrument_engine(engine: AsyncEngine) -> None:
    # The instrumentation declares ``sqlalchemy < 2.1`` and refuses 2.1 without trying; it
    # only hooks the stable engine events (``before/after_cursor_execute``), which 2.1 keeps.
    SQLAlchemyInstrumentor().instrument(engine=engine.sync_engine, skip_dep_check=True)


def instrument_app(app: ASGIApp) -> None:
    FastAPIInstrumentor.instrument_app(app)  # type: ignore[arg-type]
