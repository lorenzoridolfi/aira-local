"""Inbound ports for human requests (``REQUEST_HUMAN``)."""

from dataclasses import dataclass
from typing import Protocol

from app.modules.orchestration.domain.human import HumanRequest
from app.shared.application.principal import Principal
from app.shared.domain.ids import EntityId


class ListHumanRequests(Protocol):
    async def execute(self, run_id: EntityId, principal: Principal) -> list[HumanRequest]: ...


@dataclass(frozen=True, slots=True)
class AnswerHumanRequestCommand:
    run_id: EntityId
    request_id: EntityId
    answer: str


class AnswerHumanRequest(Protocol):
    async def execute(
        self, command: AnswerHumanRequestCommand, principal: Principal
    ) -> HumanRequest: ...
