"""``/squad/catalog``: the squad audience the Studio reads and writes (AUD-05..07).

Contract of the legacy ``apps/api-ai-squad`` (the web's ``use-squad-audience``), camelCase:

- ``GET /squad/catalog/audience`` → ``{slug: {tenantIds, allClients, personalizar}}`` of every
  active squad; an Interno squad is ``{tenantIds: [], allClients: false}``. Any ``mjv-*`` role.
- ``PUT /squad/catalog/squads/{slug}/audience`` with ``{tenantIds, allClients}`` → the whole
  audience is replaced; ``personalizar`` is untouched. ``mjv-admin`` only.
- ``PUT /squad/catalog/squads/{slug}/personalizar`` with ``{ligado}``. ``mjv-admin`` only.

Both ``PUT`` answer 200 with the squad's whole audience. A missing or archived squad → 404; an
invalid body → 422. Extra body members (the front may echo ``personalizar``) are ignored.
"""

from collections.abc import Mapping
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, StrictBool, StrictStr
from pydantic.alias_generators import to_camel

from app.modules.admin.domain.audience import SquadAudience
from app.modules.admin.interfaces.http.dependencies import Admin, MjvAdmin
from app.modules.admin.interfaces.http.entity_router import Slug
from app.shared.application.principal import Principal
from app.shared.interfaces.http.auth import current_principal

PREFIX = "/squad/catalog"

router = APIRouter(prefix=PREFIX, tags=["compat-audience"])

Caller = Annotated[Principal, Depends(current_principal)]


class _Camel(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True, extra="ignore")


class AudienceIn(_Camel):
    tenant_ids: list[StrictStr]
    all_clients: StrictBool


class PersonalizarIn(_Camel):
    ligado: StrictBool


class AudienceOut(_Camel):
    tenant_ids: list[str]
    all_clients: bool
    personalizar: bool

    @classmethod
    def of(cls, audience: SquadAudience) -> "AudienceOut":
        return cls(
            tenant_ids=audience.sorted_tenant_ids,
            all_clients=audience.all_clients,
            personalizar=audience.personalizar,
        )


@router.get(
    "/audience",
    summary="Estúdio: audiência de todos os squads ativos (papel MJV)",
    response_model=dict[str, AudienceOut],
    response_model_by_alias=True,
)
async def get_audience_map(principal: Caller, admin: Admin) -> Mapping[str, AudienceOut]:
    found = await admin.get_audience_map.execute(principal)
    return {slug: AudienceOut.of(audience) for slug, audience in found.items()}


@router.put(
    "/squads/{slug}/audience",
    summary="Estúdio: troca a audiência do squad (mjv-admin)",
    response_model=AudienceOut,
    response_model_by_alias=True,
)
async def replace_audience(
    slug: Slug, body: AudienceIn, caller: MjvAdmin, admin: Admin
) -> AudienceOut:
    audience = await admin.replace_squad_audience.execute(
        slug, body.tenant_ids, body.all_clients, caller.principal
    )
    return AudienceOut.of(audience)


@router.put(
    "/squads/{slug}/personalizar",
    summary="Estúdio: liga/desliga a personalização do squad (mjv-admin)",
    response_model=AudienceOut,
    response_model_by_alias=True,
)
async def set_personalizar(
    slug: Slug, body: PersonalizarIn, caller: MjvAdmin, admin: Admin
) -> AudienceOut:
    audience = await admin.set_squad_personalizar.execute(slug, body.ligado, caller.principal)
    return AudienceOut.of(audience)
