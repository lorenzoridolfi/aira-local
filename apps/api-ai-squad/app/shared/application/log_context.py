"""Structured log context that application code can bind without importing a log library.

The engine binds ``run_id``, ``step_sequence``, ``step_kind``... here; the observability
adapter merges the current context into every log record (stdlib or structlog).
"""

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from types import MappingProxyType
from typing import Any

_context: ContextVar[MappingProxyType[str, Any]] = ContextVar(
    "log_context", default=MappingProxyType({})
)


def current_log_context() -> MappingProxyType[str, Any]:
    return _context.get()


@contextmanager
def log_context(**values: Any) -> Iterator[None]:
    """Bind ``values`` for the duration of the block (nested blocks add to the outer one)."""
    token = _context.set(MappingProxyType({**_context.get(), **values}))
    try:
        yield
    finally:
        _context.reset(token)
