"""``/squad/studio/squads/{slug}``: the Studio's squad save (``PUT``, spec SSP-01..06), its
cast suggestion (``POST …/suggest-experts``, spec SSE-01..09, AD-22) and its publication
(``POST …/publish`` and ``…/unpublish``, spec PUB-01..02, DES-01..02).

Contract of ``apps/api-ai-squad/src/routes/studio.py`` (``SquadDoPainel`` →
``{slug, version, status, acao}``), called by the Studio's "propor do motor" — once with
``members: []``, again with the suggested cast. The version semantics are the draft-mode save
of the admin (``SaveEntity.save_draft``, decision AD-15): it never publishes; publishing is
``POST /api/v1/admin/workflows/{key}/versions/{v}/publish``, which the gateway does not
forward — hence ``…/publish`` here, which publishes the latest draft through the same use case.

The panel body lacks fields the v4 squad has, so a save of an existing squad reads its sheet
and keeps what the panel does not carry (``readout_template`` and the v4-only phase fields,
matched by ``phase_id``) — the read-merge-save of AD-10, here AD-16. Only ``mjv-admin``; the
library is the one of ``x-customer-id`` (A-6: absent = shared).

The suggestion is a separate route, not an effect of the save: a 502 of the model is an
expected failure, and in one route it would cost the author what they just typed. Saved first,
suggested next; if the suggestion does not come, the work is stored.
"""

from fastapi import APIRouter
from fastapi.responses import JSONResponse

from app.modules.admin.domain.entities import EntityKind, SquadBody, VersionStatus
from app.modules.admin.interfaces.http.compat.schemas import (
    CastSuggestionOut,
    PanelPublishOut,
    PanelSaveOut,
    PanelSquadIn,
)
from app.modules.admin.interfaces.http.dependencies import Admin, AdminCaller, MjvAdmin
from app.modules.admin.interfaces.http.entity_router import Slug
from app.shared.domain.errors import InvalidTransitionError, NotFoundError

PREFIX = "/squad/studio/squads"
KIND = EntityKind.SQUAD

router = APIRouter(prefix=PREFIX, tags=["compat-studio"])


async def _current(slug: str, caller: AdminCaller, admin: Admin) -> SquadBody | None:
    """The squad's current body in the caller's library; ``None`` when there is none to merge
    with (missing or archived — the save then creates it or answers 409)."""
    try:
        sheet = await admin.get_entity.execute(KIND, slug, caller.principal, caller.scope)
    except NotFoundError:
        return None
    body = sheet.sheet.body
    if not isinstance(body, SquadBody):
        raise TypeError(f"expected a squad sheet, got {type(body).__name__}")
    return body


@router.put("/{slug}", summary="Estúdio: grava o squad como rascunho (upsert)")
async def save_squad(
    slug: Slug, body: PanelSquadIn, caller: MjvAdmin, admin: Admin
) -> JSONResponse:
    current = await _current(slug, caller, admin)
    result = await admin.save_entity.save_draft(
        KIND, slug, body.merged_into(slug, current), caller.principal, caller.scope
    )
    return JSONResponse(content=PanelSaveOut.from_result(result).model_dump(mode="json"))


@router.post(
    "/{slug}/suggest-experts",
    summary="Estúdio: a LLM sugere quem senta em cada papel (entre os agentes do acervo)",
)
async def suggest_experts(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    proposal = await admin.suggest_cast.execute(slug, caller.principal, caller.scope)
    return JSONResponse(content=CastSuggestionOut.from_proposal(proposal).model_dump(mode="json"))


@router.post(
    "/{slug}/publish",
    summary="Estúdio: publica o rascunho mais recente do squad e o torna a versão ativa",
)
async def publish_squad(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    """The panel does not know version numbers: the draft is the latest one, if any. No draft
    is 409 (nothing to publish), as the admin route answers for a version already published."""
    details = await admin.get_workflow.execute(slug, caller.principal, caller.scope)
    drafts = [v for v in details.versions if v.status is VersionStatus.DRAFT]
    if not drafts:
        raise InvalidTransitionError(f"squad '{slug}' has no draft to publish")
    draft = max(drafts, key=lambda v: v.version)
    info = await admin.publish_workflow_version.execute(
        slug, draft.version, caller.principal, caller.scope
    )
    out = PanelPublishOut(slug=slug, version=info.version, status=info.status)
    return JSONResponse(content=out.model_dump(mode="json"))


@router.post(
    "/{slug}/unpublish",
    summary="Estúdio: despublica o squad (sem versão ativa; devolve o rascunho a republicar)",
)
async def unpublish_squad(slug: Slug, caller: MjvAdmin, admin: Admin) -> JSONResponse:
    info = await admin.unpublish_workflow.execute(slug, caller.principal, caller.scope)
    out = PanelPublishOut(slug=slug, version=info.version, status=info.status)
    return JSONResponse(content=out.model_dump(mode="json"))
