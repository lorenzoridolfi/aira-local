"""``ChatRepository`` over ``orch_chat`` (RT-01).

Ordinals are allocated as ``max(ordinal) + 1`` inside the unit of work. Two concurrent
appends may read the same maximum: the second ``INSERT`` waits on the first one's unique
index entry and, once it commits, breaks ``UNIQUE(run_id, ordinal)``, which surfaces as
``ConflictError`` (the caller retries in a fresh unit of work). Behaviour mirrors
``tests/fakes/orchestration_store.py``.
"""

from collections.abc import Sequence
from typing import cast

from sqlalchemy import Table, func, insert, null, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.orchestration.domain.chat import ChatIntent, ChatMessage, ChatRole
from app.shared.domain.ids import EntityId
from app.shared.infrastructure.db.unit_of_work import conflict_on_duplicate

from .own_models import ChatModel

CHATS = cast(Table, ChatModel.__table__)


class SqlAlchemyChatRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def list_for_run(self, run_id: EntityId) -> list[ChatMessage]:
        statement = (
            select(CHATS.c.role, CHATS.c.text, CHATS.c.intent, CHATS.c.effect)
            .where(CHATS.c.run_id == run_id)
            .order_by(CHATS.c.ordinal)
        )
        rows = (await self._session.execute(statement)).all()
        return [
            ChatMessage(
                role=ChatRole(row.role),
                text=row.text,
                intent=ChatIntent(row.intent) if row.intent is not None else None,
                effect=row.effect,
            )
            for row in rows
        ]

    async def append(self, run_id: EntityId, messages: Sequence[ChatMessage]) -> None:
        if not messages:
            return
        last = (
            await self._session.execute(
                select(func.max(CHATS.c.ordinal)).where(CHATS.c.run_id == run_id)
            )
        ).scalar_one_or_none()
        first = 0 if last is None else int(last) + 1
        rows = [
            {
                "run_id": run_id,
                "ordinal": first + offset,
                "role": m.role.value,
                "text": m.text,
                "intent": m.intent.value if m.intent is not None else None,
                # SQL NULL, not the JSON ``null`` a plain ``None`` becomes in JSONB.
                "effect": m.effect if m.effect is not None else null(),
            }
            for offset, m in enumerate(messages)
        ]
        async with conflict_on_duplicate(self._session, f"chat of run {run_id} changed"):
            await self._session.execute(insert(CHATS).values(rows))
