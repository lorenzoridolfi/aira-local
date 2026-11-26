"""Deterministic time and id generation."""

from datetime import UTC, datetime, timedelta
from uuid import UUID

DEFAULT_START = datetime(2026, 10, 5, 12, 0, tzinfo=UTC)


class FakeClock:
    def __init__(self, start: datetime = DEFAULT_START) -> None:
        self._now = start

    def now(self) -> datetime:
        return self._now

    def advance(self, seconds: float) -> None:
        self._now += timedelta(seconds=seconds)

    def set(self, value: datetime) -> None:
        self._now = value


class SequentialIdGenerator:
    """UUIDs shaped like v7 and increasing, so ordering by id follows creation order."""

    def __init__(self, prefix: str = "01920000-0000-7000-8000") -> None:
        self._prefix = prefix
        self._counter = 0

    def new_id(self) -> UUID:
        self._counter += 1
        return UUID(f"{self._prefix}-{self._counter:012x}")
