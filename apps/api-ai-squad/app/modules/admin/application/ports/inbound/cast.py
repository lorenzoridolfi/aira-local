"""Inbound port of the Studio's cast suggestion (spec SSE-01..09, decision AD-22)."""

from dataclasses import dataclass
from typing import Protocol

from app.modules.admin.domain.cast import CastGap, CastSuggestion
from app.modules.admin.domain.scope import LibraryScope
from app.shared.application.principal import Principal


@dataclass(frozen=True, slots=True)
class CastProposal:
    suggestions: tuple[CastSuggestion, ...]
    gaps: tuple[CastGap, ...]


class SuggestCast(Protocol):
    async def execute(self, slug: str, principal: Principal, scope: LibraryScope) -> CastProposal:
        """Who sits in each role of the squad, chosen by the LLM among the library's agents.

        404 squad missing/archived in the scope · 422 squad without roles · 502 no agent in
        the library, LLM failure, or neither a valid seat nor a gap."""
        ...
