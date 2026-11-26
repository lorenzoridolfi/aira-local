"""``GET /squad/v1/catalog/{agents,profiles,squads,suggestion}`` end to end (LIB-01/02/04/05).

The real app over the migrated ``ai_crew``: shared library plus tenants ``t-1``/``t-2``,
tenant precedence by slug, archived identities and methods, current versions, squads published
only (filtered before the precedence; a ``status`` query is ignored), the exact legacy body
(camelCase, optional fields omitted), no prompt text (``model``/``persona``/``context``/
``posture``), auth (401/403), and the regression of spec
§4.0: for ``mjv-admin`` without a customer the agents of ``/squad/v1/agents`` and of
``/squad/v1/catalog/agents`` are the same set of slugs.

The ``db`` fixture also seeds ``analyst``/``critic``/``committee`` for ``tenant-a``; the
tenants here are ``t-1``/``t-2`` (and ``mjv`` for the admin) so the scopes are exact.
"""

from dataclasses import dataclass
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from app.modules.admin.domain.catalog import fallback_sexo, fallback_tone
from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.admin.sql_seed import Sql

PREFIX = "/squad/v1/catalog"
AGENTS = f"{PREFIX}/agents"
PROFILES = f"{PREFIX}/profiles"
SQUADS = f"{PREFIX}/squads"
SUGGESTION = f"{PREFIX}/suggestion"

EXPERT_KEYS = {
    "id",
    "name",
    "role",
    "description",
    "traits",
    "kind",
    "archetype",
    "sexo",
    "idade",
    "tone",
    "skills",
}
BADGE_KEYS = {"group", "avatarUrl"}
SKILL_KEYS = {"id", "name", "description", "icon", "files", "folders"}
SQUAD_KEYS = {
    "id",
    "name",
    "mission",
    "status",
    "leadId",
    "leadTitle",
    "keywords",
    "members",
    "engineSlug",
}
SECRETS = ("gpt-secreto", "Você é cético", "CONTEXTO-SECRETO", "postura-secreta")


@dataclass
class Library:
    api: Api
    sql: Sql

    def headers(
        self, *, tenant: str = "t-1", roles: tuple[str, ...] = ("cliente",), **token: Any
    ) -> dict[str, str]:
        return self.api.headers(tenant_id=tenant, roles=roles, **token)

    async def get(self, path: str, **headers: Any) -> Any:
        response = await self.api.client.get(path, headers=self.headers(**headers))
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
async def library(
    start_api: ApiFactory, db: AsyncEngine, migrated_database: str, issuer: TokenIssuer
) -> Library:
    sql = Sql(db)
    swot, _ = await sql.method("swot-analysis", name="SWOT", description="Forças")
    sizing, _ = await sql.method("market-sizing", name="Market sizing", description="TAM")
    old, _ = await sql.method("velho-metodo", archived=True)

    analista, analista_v = await sql.expert(
        "analista",
        name="Analista",
        description="Lê números.",
        persona="Você é cético.",
        model="gpt-secreto",
    )
    await sql.insert(
        "expert_method", expert_version_id=analista_v, method_id=sizing, ordinal=0, purpose="Medir"
    )
    await sql.insert("expert_method", expert_version_id=analista_v, method_id=swot, ordinal=1)
    await sql.insert("expert_method", expert_version_id=analista_v, method_id=old, ordinal=2)
    await sql.expert("analista", tenant="t-1", name="Analista do T1", description="do T1")
    await sql.expert("critico", tenant="t-2", name="Crítico do T2")
    await sql.expert("velho", name="Velho", archived=True)
    cliente, _ = await sql.expert("cliente", name="Bia Cliente", archetype="stakeholder")
    revisor, _ = await sql.expert("revisor", name="Revisor")
    await sql.version(
        "expert", revisor, version=2, published=False, name="Revisor v2", archetype="expert"
    )

    _, comite_v = await sql.squad(
        "comite",
        name="Comitê",
        description="Qualifica oportunidades.",
        orchestrator_title="Facilitador",
        context="CONTEXTO-SECRETO",
        posture=["postura-secreta"],
        all_clients=True,
    )
    await sql.insert("squad_role", squad_version_id=comite_v, role_id="r", ordinal=0)
    for ordinal, expert_id in enumerate([analista, cliente]):
        await sql.insert(
            "squad_expert",
            squad_version_id=comite_v,
            expert_id=expert_id,
            role_id="r",
            ordinal=ordinal,
        )
        await sql.insert(
            "squad_seat",
            squad_version_id=comite_v,
            expert_id=expert_id,
            legacy_role_id="r",
            ordinal=ordinal,
        )
    # squad audience (D-10): "comite" is Geral, "sprint" serves t-1 and t-2, "painel" only
    # t-1, "interno" no customer; drafts and archived never listed
    await sql.squad("rascunho", name="Rascunho", published=False, all_clients=True)
    sprint, _ = await sql.squad("sprint", tenant="t-1", name="Sprint")
    await sql.insert("squad_tenant", squad_id=sprint, tenant_id="t-2")
    await sql.squad("painel", tenant="t-1", name="Painel do T1")
    await sql.squad("interno", name="Interno")
    await sql.squad("ideia", tenant="t-1", name="Ideia do T1", published=False)
    await sql.squad("arquivado", name="Arquivado", archived=True, all_clients=True)

    api = await start_api(api_settings(migrated_database, issuer, redis=None, app_mode="api"))
    return Library(api=api, sql=sql)


async def test_agents_have_the_exact_legacy_shape(library: Library) -> None:
    agents = await library.get(AGENTS)

    assert [a["id"] for a in agents] == ["analista", "cliente", "revisor"]
    for agent in agents:
        assert set(agent) == EXPERT_KEYS  # the dumped schema has no badge columns (MAP-5)
        for skill in agent["skills"]:
            assert set(skill) == SKILL_KEYS
    analista, cliente, revisor = agents
    assert analista == {
        "id": "analista",
        "name": "Analista do T1",
        "role": "Especialista",
        "description": "do T1",
        "traits": [],
        "kind": "expert",
        "archetype": "expert",
        "sexo": fallback_sexo("analista"),
        "idade": 35,
        "tone": fallback_tone("analista"),
        "skills": [],  # the tenant's copy has no methods
    }
    assert (cliente["kind"], cliente["role"], cliente["description"]) == (
        "stakeholder",
        "Stakeholder",
        "",
    )
    assert revisor["name"] == "Revisor"  # published version, not the newer draft


async def test_shared_agent_carries_its_active_methods_as_skills(library: Library) -> None:
    agents = await library.get(AGENTS, tenant="t-2")

    assert [a["id"] for a in agents] == ["analista", "cliente", "critico", "revisor"]
    assert agents[0]["skills"] == [
        {
            "id": "market-sizing",
            "name": "Market sizing",
            "description": "Medir",
            "icon": "market",
            "files": [],
            "folders": [],
        },
        {
            "id": "swot-analysis",
            "name": "SWOT",
            "description": "Forças",
            "icon": "analysis",
            "files": [],
            "folders": [],
        },
    ]


async def test_badge_columns_are_served_when_the_database_has_them(
    library: Library, start_api: ApiFactory, migrated_database: str, issuer: TokenIssuer
) -> None:
    await library.sql.execute(
        "ALTER TABLE ai_crew.expert_version ADD COLUMN avatar_url text,"
        " ADD COLUMN group_label text, ADD COLUMN traits text[] NOT NULL DEFAULT '{}'"
    )
    await library.sql.expert(
        "badge", tenant="t-1", name="Com Badge", avatar_url="a.png", group_label="G", traits=["x"]
    )
    # a new app: the badge columns are detected once per process (MAP-5)
    api = await start_api(api_settings(migrated_database, issuer, redis=None, app_mode="api"))
    response = await api.client.get(AGENTS, headers=library.headers())
    agents = {a["id"]: a for a in response.json()}

    assert set(agents["badge"]) == EXPERT_KEYS | BADGE_KEYS
    assert (agents["badge"]["avatarUrl"], agents["badge"]["group"]) == ("a.png", "G")
    assert agents["badge"]["traits"] == ["x"]
    assert set(agents["analista"]) == EXPERT_KEYS  # null badges are omitted, never null
    assert agents["analista"]["traits"] == []


async def test_profiles_and_agents_are_the_same_body(library: Library) -> None:
    for tenant in ("t-1", "t-2"):
        assert await library.get(PROFILES, tenant=tenant) == await library.get(
            AGENTS, tenant=tenant
        )


async def test_squads_only_published_and_shape(library: Library) -> None:
    squads = await library.get(SQUADS)

    # AUD-08: published squads in t-1's audience; drafts, Interno and archived are out
    assert [(s["id"], s["name"]) for s in squads] == [
        ("comite", "Comitê"),
        ("painel", "Painel do T1"),
        ("sprint", "Sprint"),
    ]
    for squad in squads:
        assert set(squad) == SQUAD_KEYS
        assert squad["status"] == "live"
    assert squads[0] == {
        "id": "comite",
        "name": "Comitê",
        "mission": "Qualifica oportunidades.",
        "status": "live",
        "leadId": "",
        "leadTitle": "Facilitador",
        "keywords": [],
        "members": [
            {"expertId": "analista", "skillIds": ["market-sizing", "swot-analysis"]},
            {"expertId": "cliente", "skillIds": []},
        ],
        "engineSlug": "comite",
    }
    t2 = await library.get(SQUADS, tenant="t-2")
    assert [(s["id"], s["name"]) for s in t2] == [("comite", "Comitê"), ("sprint", "Sprint")]


async def test_squads_of_mjv_with_and_without_a_customer(library: Library) -> None:
    # D-10: "MJV sem cliente" sees every published squad, Interno included; with
    # x-customer-id it sees that customer's audience only
    headers = library.headers(tenant="mjv", roles=("mjv-admin",))
    alone = (await library.api.client.get(SQUADS, headers=headers)).json()
    assert [s["id"] for s in alone] == ["comite", "committee", "interno", "painel", "sprint"]
    headers["x-customer-id"] = "t-2"
    picked = (await library.api.client.get(SQUADS, headers=headers)).json()
    assert [s["id"] for s in picked] == ["comite", "sprint"]


@pytest.mark.parametrize("status", ["preview", "all", "live", "x"])
async def test_status_query_is_ignored(library: Library, status: str) -> None:
    assert await library.get(f"{SQUADS}?status={status}") == await library.get(SQUADS)


async def test_no_prompt_text_in_any_body(library: Library) -> None:
    for path in (AGENTS, PROFILES, SQUADS):
        response = await library.api.client.get(path, headers=library.headers(tenant="t-2"))
        text = response.text
        for secret in SECRETS:
            assert secret not in text, (path, secret)
        for key in ('"model"', '"persona"', '"context"', '"posture"', '"tenant_id"'):
            assert key not in text, (path, key)


async def test_suggestion_is_always_204(library: Library) -> None:
    response = await library.api.client.get(SUGGESTION, headers=library.headers())
    assert response.status_code == 204
    assert response.content == b""


async def test_regression_agents_and_catalog_agents_have_the_same_slugs(
    library: Library,
) -> None:
    """Spec §4.0: ``mjv-admin`` without a customer, in a tenant with no own agents."""
    admin = {"tenant": "mjv", "roles": ("mjv-admin",)}
    v3 = await library.get("/squad/v1/agents", **admin)
    catalog = await library.get(AGENTS, **admin)
    assert {a["slug"] for a in v3} == {a["id"] for a in catalog}
    assert {a["id"] for a in catalog} == {"analista", "cliente", "revisor"}


async def test_mjv_admin_with_customer_reads_that_customers_catalog(library: Library) -> None:
    headers = library.headers(tenant="mjv", roles=("mjv-admin",))
    headers["x-customer-id"] = "t-2"
    response = await library.api.client.get(AGENTS, headers=headers)
    assert "critico" in {a["id"] for a in response.json()}


@pytest.mark.parametrize("path", [AGENTS, PROFILES, SQUADS, SUGGESTION])
async def test_without_token_is_401(library: Library, path: str) -> None:
    assert (await library.api.client.get(path)).status_code == 401


@pytest.mark.parametrize("path", [AGENTS, PROFILES, SQUADS, SUGGESTION])
async def test_without_runs_read_is_403(library: Library, path: str) -> None:
    headers = library.headers(scope="runs:write")
    assert (await library.api.client.get(path, headers=headers)).status_code == 403


@pytest.mark.parametrize(
    "path",
    [
        "/squad/catalog/experts",
        "/squad/catalog/profiles",
        "/squad/catalog/squads",
        "/squad/catalog/suggestion",
    ],
)
async def test_legacy_paths_are_not_served(library: Library, path: str) -> None:
    assert (await library.api.client.get(path, headers=library.headers())).status_code == 404
