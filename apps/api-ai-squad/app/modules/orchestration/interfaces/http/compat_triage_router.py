"""``/squad/v1/session/triage`` and ``/squad/v1/session/suggestions``: the web front's triage.

- ``GET`` (TRI-01): the narration templates, the body of the legacy
  ``GET /squad/catalog/triage-script`` of ``apps/api-ai-squad``: ``{analysis, match, finalize,
  checkpoint}``, with ``{prompt}``/``{squad}`` placeholders the front fills in. A domain constant
  (no source in ``ai_crew``); any caller with ``runs:read`` reads them.
- ``POST /squad/v1/session/suggestions`` (TSG-01..08): the squads that best fit a challenge,
  chosen by the LLM — the contract of the legacy ``POST /squad/triage/suggest``:
  ``{challenge, limit, attachment_ids?}`` in, ``{suggestions: [{squadId, engineSlug, name,
  rationale}]}`` out, best first. Requires ``runs:write``. ``attachment_ids`` (up to 20, of the
  caller's tenant) put the attachments' summaries into the prompt (ANX-12).

  ⚠ Do NOT add a field naming the provider or the model: which LLM runs is operation detail,
  and exposing it hands the client a map of what to attack. It lives in the server log.

Mounted at the root like the rest of the compat layer, kept out of the OpenAPI document.
"""

from uuid import UUID

from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

from app.modules.orchestration.domain.triage import TriageScript
from app.modules.orchestration.domain.triage_suggestion import (
    DEFAULT_LIMIT,
    MAX_LIMIT,
    MIN_LIMIT,
    SquadSuggestion,
)
from app.modules.orchestration.interfaces.http.dependencies import Orchestration
from app.shared.interfaces.http.auth import ReadPrincipal, WritePrincipal

PATH = "/squad/v1/session/triage"
SUGGEST_PATH = "/squad/v1/session/suggestions"

router = APIRouter(tags=["compat-library"])


class TriageScriptOut(BaseModel):
    analysis: list[str]
    match: list[str]
    finalize: list[str]
    checkpoint: str

    @classmethod
    def from_domain(cls, script: TriageScript) -> "TriageScriptOut":
        return cls(
            analysis=list(script.analysis),
            match=list(script.match),
            finalize=list(script.finalize),
            checkpoint=script.checkpoint,
        )


class TriageSuggestIn(BaseModel):
    challenge: str
    #: Contract default: it sets the SIZE of the list, never WHICH squad runs.
    limit: int = Field(default=DEFAULT_LIMIT, ge=MIN_LIMIT, le=MAX_LIMIT)
    attachment_ids: list[UUID] = Field(default_factory=list, max_length=20)


class SquadSuggestionOut(BaseModel):
    """camelCase on the wire (the front's ``SquadSuggestion``)."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)

    squad_id: str
    engine_slug: str
    name: str
    rationale: str

    @classmethod
    def from_domain(cls, suggestion: SquadSuggestion) -> "SquadSuggestionOut":
        return cls(
            squad_id=suggestion.squad_id,
            engine_slug=suggestion.engine_slug,
            name=suggestion.name,
            rationale=suggestion.rationale,
        )


class TriageSuggestOut(BaseModel):
    #: Best first: the ORDER is the ranking.
    suggestions: list[SquadSuggestionOut]


@router.get(PATH, summary="Sessão: templates de narração da triagem")
async def get_session_triage(
    principal: ReadPrincipal, orchestration: Orchestration
) -> TriageScriptOut:
    return TriageScriptOut.from_domain(await orchestration.get_triage_script.execute(principal))


@router.post(SUGGEST_PATH, summary="Sessão: a LLM sugere os squads do catálogo para o desafio")
async def suggest_session_triage(
    body: TriageSuggestIn, principal: WritePrincipal, orchestration: Orchestration
) -> TriageSuggestOut:
    suggestions = await orchestration.suggest_squads.execute(
        body.challenge, body.limit, principal, attachment_ids=body.attachment_ids
    )
    return TriageSuggestOut(suggestions=[SquadSuggestionOut.from_domain(s) for s in suggestions])
