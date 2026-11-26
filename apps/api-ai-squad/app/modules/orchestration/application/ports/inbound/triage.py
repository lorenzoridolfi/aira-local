"""Inbound ports of the triage: the narration script (``GET /squad/v1/session/triage``) and the
squad suggestion (``POST /squad/v1/session/suggestions``)."""

from collections.abc import Sequence
from typing import Protocol
from uuid import UUID

from app.modules.orchestration.domain.triage import TriageScript
from app.modules.orchestration.domain.triage_suggestion import SquadSuggestion
from app.shared.application.principal import Principal


class GetTriageScript(Protocol):
    async def execute(self, principal: Principal) -> TriageScript:
        """The triage narration templates (requires ``runs:read``)."""
        ...


class SuggestSquads(Protocol):
    async def execute(
        self,
        challenge: str,
        limit: int,
        principal: Principal,
        *,
        attachment_ids: Sequence[UUID] = (),
    ) -> tuple[SquadSuggestion, ...]:
        """The catalog's squads that best fit ``challenge``, best first, chosen by the LLM
        (requires ``runs:write``); with ``attachment_ids``, their summaries go into the prompt.

        404 an attachment not the tenant's · 409 one not ``READY`` · 422 empty challenge,
        ``limit`` outside 1..5 or attachments without a knowledge base · 502 no runnable
        squad, LLM failure or no valid choice."""
        ...
