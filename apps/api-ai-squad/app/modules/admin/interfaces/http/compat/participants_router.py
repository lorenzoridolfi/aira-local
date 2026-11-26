"""``GET /squad/v1/participants[/groups]``: the Studio's card list, paged (PART-01..05, AD-13).

Items of ``apps/api-ai-squad/src/v3/routes/participants.py`` (``v3/schemas.py``), discriminated
by ``kind``; the v4 pages them: ``{items, next_cursor}`` (keyset, 30 by default) with the
filters ``kind``, ``agent_class``, ``group_id`` and ``q`` (contract in
``.specs/features/api-ai-squad-v4-participants/pagination.md``). ``/groups`` lists the persona
groups of the same scope with their counts. Unlike the rest of the compat layer this is not
``mjv-admin`` only — any caller with ``runs:read`` lists what its scope allows:

    mjv-admin without x-customer-id   → every tenant: all agents + all personas
    otherwise                         → tenant T of the token (mjv-admin: the header):
                                        shared agents + T's (T's wins on slug) + T's personas
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.modules.admin.domain.participants import (
    AgentClass,
    AgentParticipant,
    Participant,
    ParticipantFilter,
    ParticipantGroup,
    ParticipantKind,
    PersonaParticipant,
    ReadScope,
)
from app.modules.admin.interfaces.http.dependencies import Admin
from app.shared.application.pagination import MAX_PAGE_SIZE, PageRequest
from app.shared.application.principal import Principal
from app.shared.application.roles import MJV_ADMIN_ROLE
from app.shared.interfaces.http.auth import CUSTOMER_HEADER, ReadPrincipal

PATH = "/squad/v1/participants"
GROUPS_PATH = f"{PATH}/groups"

#: Page size of the Studio gallery when the client does not ask for one.
DEFAULT_LIMIT = 30

router = APIRouter(tags=["compat-studio"])


class ParticipantGroupOut(BaseModel):
    #: ``None`` for an agent: it only has a group LABEL, with no identity.
    id: str | None
    label: str
    description: str | None = None

    @classmethod
    def from_domain(cls, group: ParticipantGroup | None) -> "ParticipantGroupOut | None":
        if group is None:
            return None
        return cls(id=group.id, label=group.label, description=group.description)


class AgentOut(BaseModel):
    kind: Literal["agent"] = "agent"
    ref: str
    slug: str
    archetype: str
    name: str
    description: str | None
    avatar_url: str | None
    group: ParticipantGroupOut | None
    tags: list[str]
    tenant_id: str | None


class DemographicsOut(BaseModel):
    idade: int | None = None
    genero: str | None = None
    profissao: str | None = None
    cidade: str | None = None


class PersonaOut(BaseModel):
    kind: Literal["persona"] = "persona"
    ref: str
    id: str
    name: str
    description: None = None
    avatar_url: None = None
    group: ParticipantGroupOut
    demographics: DemographicsOut
    tags: list[str]
    tenant_id: str


ParticipantOut = Annotated[AgentOut | PersonaOut, Field(discriminator="kind")]


class ParticipantsOut(BaseModel):
    items: list[ParticipantOut]
    next_cursor: str | None


class PersonaGroupOut(BaseModel):
    id: str
    label: str
    description: str | None
    count: int


class PersonaGroupsOut(BaseModel):
    items: list[PersonaGroupOut]


def _out(item: Participant) -> AgentOut | PersonaOut:
    if isinstance(item, AgentParticipant):
        return AgentOut(
            ref=item.ref,
            slug=item.slug,
            archetype=item.archetype,
            name=item.name,
            description=item.description,
            avatar_url=item.avatar_url,
            group=ParticipantGroupOut.from_domain(item.group),
            tags=list(item.tags),
            tenant_id=item.tenant_id,
        )
    persona: PersonaParticipant = item
    group = ParticipantGroupOut.from_domain(persona.group)
    assert group is not None  # noqa: S101 - a persona always has its group
    d = persona.demographics
    return PersonaOut(
        ref=persona.ref,
        id=persona.id,
        name=persona.name,
        group=group,
        demographics=DemographicsOut(
            idade=d.idade, genero=d.genero, profissao=d.profissao, cidade=d.cidade
        ),
        tags=list(persona.tags),
        tenant_id=persona.tenant_id,
    )


def _scope(request: Request, principal: Principal) -> ReadScope:
    return ReadScope.for_caller(
        cross_tenant=MJV_ADMIN_ROLE in principal.roles,
        customer_id=request.headers.get(CUSTOMER_HEADER),
        tenant_id=principal.tenant_id,
    )


@router.get(PATH, summary="Estúdio: agentes e personas numa lista só, paginada")
async def list_participants(
    request: Request,
    principal: ReadPrincipal,
    admin: Admin,
    *,
    kind: Annotated[Literal["agent", "persona"] | None, Query()] = None,
    agent_class: Annotated[Literal["expert", "stakeholder"] | None, Query()] = None,
    group_id: Annotated[str | None, Query()] = None,
    q: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=MAX_PAGE_SIZE)] = DEFAULT_LIMIT,
    cursor: Annotated[str | None, Query(description="next_cursor da página anterior")] = None,
) -> JSONResponse:
    filters = ParticipantFilter(
        kind=ParticipantKind(kind) if kind is not None else None,
        agent_class=AgentClass(agent_class) if agent_class is not None else None,
        group_id=group_id,
        q=q,
    )
    page = await admin.list_participants.execute(
        _scope(request, principal), filters, PageRequest(cursor=cursor or None, limit=limit)
    )
    body = ParticipantsOut(items=[_out(item) for item in page.items], next_cursor=page.next_cursor)
    return JSONResponse(content=body.model_dump(mode="json"))


@router.get(GROUPS_PATH, summary="Estúdio: grupos de persona do escopo, com contagem")
async def list_participant_groups(
    request: Request, principal: ReadPrincipal, admin: Admin
) -> JSONResponse:
    groups = await admin.list_participant_groups.execute(_scope(request, principal))
    body = PersonaGroupsOut(
        items=[
            PersonaGroupOut(id=g.id, label=g.label, description=g.description, count=g.count)
            for g in groups
        ]
    )
    return JSONResponse(content=body.model_dump(mode="json"))
