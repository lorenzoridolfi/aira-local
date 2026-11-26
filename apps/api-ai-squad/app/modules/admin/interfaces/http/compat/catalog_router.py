"""``GET /squad/v1/catalog/*``: the web library's catalog cards (LIB-01/02/04/05).

The bodies of the legacy ``/squad/catalog/{experts,profiles,squads,suggestion}`` of
``apps/api-ai-squad`` (``store_catalog._expert_dict``/``_squad_dict``), read from ``ai_crew``:
bare JSON lists, camelCase, optional fields OMITTED when empty (never ``null``). Only the path
changes (``experts`` → ``agents``, under ``/squad/v1``). Any caller with ``runs:read`` reads
the catalog of its effective tenant: the shared library plus the tenant's, the tenant's copy
winning on slug.

- ``/agents`` and ``/profiles``: the same use case, the same body.
- ``/squads``: only PUBLISHED squads (each in its published version, ``status`` always
  ``live``). There is no ``status`` query: one sent by an old client is ignored.
- ``/suggestion``: always 204 — the v4 has no suggestion source (the front reads 204 as
  "no suggestion").

Never serialized: an agent's ``model``/``persona``, a squad's ``context``/``posture``/
``quality_gate_*`` — the domain cards do not even carry them.
"""

from fastapi import APIRouter, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from app.modules.admin.domain.catalog import ExpertCard, SquadCard
from app.modules.admin.interfaces.http.dependencies import Admin
from app.shared.interfaces.http.auth import ReadPrincipal

PREFIX = "/squad/v1/catalog"

router = APIRouter(prefix=PREFIX, tags=["compat-library"])


class _CamelOut(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class SkillOut(_CamelOut):
    id: str
    name: str
    description: str
    icon: str
    files: list[str] = []
    folders: list[str] = []


class ExpertOut(_CamelOut):
    id: str
    name: str
    role: str
    description: str
    traits: list[str]
    kind: str
    archetype: str
    #: Optional: omitted when ``None``.
    group: str | None = None
    avatar_url: str | None = None
    sexo: str
    idade: int
    tone: str
    skills: list[SkillOut]

    @classmethod
    def from_card(cls, card: ExpertCard) -> "ExpertOut":
        return cls(
            id=card.id,
            name=card.name,
            role=card.role,
            description=card.description,
            traits=list(card.traits),
            kind=card.kind.value,
            archetype=card.archetype,
            group=card.group,
            avatar_url=card.avatar_url,
            sexo=card.sexo,
            idade=card.idade,
            tone=card.tone,
            skills=[
                SkillOut(id=s.id, name=s.name, description=s.description, icon=s.icon)
                for s in card.skills
            ],
        )


class SquadMemberOut(_CamelOut):
    expert_id: str
    skill_ids: list[str]


class SquadOut(_CamelOut):
    id: str
    name: str
    mission: str
    status: str
    lead_id: str
    lead_title: str
    keywords: list[str]
    members: list[SquadMemberOut]
    engine_slug: str

    @classmethod
    def from_card(cls, card: SquadCard) -> "SquadOut":
        return cls(
            id=card.id,
            name=card.name,
            mission=card.mission,
            status=card.status.value,
            lead_id=card.lead_id,
            lead_title=card.lead_title,
            keywords=list(card.keywords),
            members=[
                SquadMemberOut(expert_id=m.expert_id, skill_ids=list(m.skill_ids))
                for m in card.members
            ],
            engine_slug=card.engine_slug,
        )


def _list(items: list[ExpertOut] | list[SquadOut]) -> JSONResponse:
    # every required field is non-null, so exclude_none only drops the optional ones
    return JSONResponse(
        content=[i.model_dump(mode="json", by_alias=True, exclude_none=True) for i in items]
    )


async def _experts(principal: ReadPrincipal, admin: Admin) -> JSONResponse:
    cards = await admin.list_catalog_experts.execute(principal)
    return _list([ExpertOut.from_card(c) for c in cards])


@router.get("/agents", summary="Biblioteca: agentes do acervo e do tenant (shape Expert)")
async def list_catalog_agents(principal: ReadPrincipal, admin: Admin) -> JSONResponse:
    return await _experts(principal, admin)


@router.get("/profiles", summary="Biblioteca: perfis (mesmo corpo de /agents)")
async def list_catalog_profiles(principal: ReadPrincipal, admin: Admin) -> JSONResponse:
    return await _experts(principal, admin)


@router.get(
    "/squads", summary="Biblioteca: squads publicados do acervo e do tenant (shape ExpertSquad)"
)
async def list_catalog_squads(principal: ReadPrincipal, admin: Admin) -> JSONResponse:
    cards = await admin.list_catalog_squads.execute(principal)
    return _list([SquadOut.from_card(c) for c in cards])


@router.get("/suggestion", status_code=204, summary="Biblioteca: sugestão proativa (nenhuma)")
async def get_catalog_suggestion(principal: ReadPrincipal) -> Response:
    return Response(status_code=204)
