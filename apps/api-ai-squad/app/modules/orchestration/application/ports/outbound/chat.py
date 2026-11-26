"""Persistence port of the session chat (RT-01, ``orch_chat``)."""

from collections.abc import Sequence
from typing import Protocol

from app.modules.orchestration.domain.chat import ChatMessage
from app.shared.domain.ids import EntityId


class ChatRepository(Protocol):
    async def list_for_run(self, run_id: EntityId) -> list[ChatMessage]:
        """The messages of ``run_id``, in ``ordinal`` order (oldest first)."""
        ...

    async def append(self, run_id: EntityId, messages: Sequence[ChatMessage]) -> None:
        """Insert ``messages`` right after the last stored ordinal, in order.

        Two writers may read the same last ordinal: the second insert breaks
        ``UNIQUE(run_id, ordinal)`` and raises ``ConflictError`` (checked again at commit by
        the fake). The caller retries in a fresh unit of work.
        """
        ...
