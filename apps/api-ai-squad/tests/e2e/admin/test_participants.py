"""``GET /squad/v1/participants[/groups]`` end to end (spec ``api-ai-squad-v4-participants``,
PART-01..05, and its paging contract ``pagination.md``, decisions AD-13 and AD-14: agents and
personas interleaved by ``lower(name)`` under the explicit ICU collation ``und-x-icu`` — the
order of the front's ``Intl.Collator``, whatever the database default — ``ref`` breaks ties).

The real app over the migrated ``ai_crew`` plus test doubles of the two ``personas`` tables
the adapter reads (``personas.personas``, ``personas.grupos_persona``: only the columns of
the coupling listed in AD-12). The badge columns of ``expert_version`` (MAP-5) are added
before the app starts, as a database that has them would.

The ``db`` fixture also seeds ``analyst``/``critic`` for ``tenant-a``; the tenants here are
``t-1``/``t-2`` so the tenant scopes are exact.
"""

import json
from dataclasses import dataclass
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.e2e.conftest import Api, ApiFactory, api_settings
from tests.fakes.tokens import TokenIssuer
from tests.integration.admin.sql_seed import Sql

PATH = "/squad/v1/participants"
GROUPS = f"{PATH}/groups"

PERSONAS_DDL = (
    "CREATE SCHEMA personas",
    "CREATE TABLE personas.grupos_persona ("
    " id uuid PRIMARY KEY, label text, description text, tenant_id text)",
    "CREATE TABLE personas.personas ("
    " id uuid PRIMARY KEY, nome text, dados text,"
    " grupo_id uuid REFERENCES personas.grupos_persona(id),"
    " prompt_simulacao text)",
)
BADGE_DDL = (
    "ALTER TABLE ai_crew.expert_version ADD COLUMN avatar_url text,"
    " ADD COLUMN group_label text, ADD COLUMN traits text[] NOT NULL DEFAULT '{}'"
)

AGENT_KEYS = {
    "kind",
    "ref",
    "slug",
    "archetype",
    "name",
    "description",
    "avatar_url",
    "group",
    "tags",
    "tenant_id",
}
PERSONA_KEYS = {
    "kind",
    "ref",
    "id",
    "name",
    "description",
    "avatar_url",
    "group",
    "demographics",
    "tags",
    "tenant_id",
}


@dataclass
class Library:
    api: Api
    sql: Sql
    agents: dict[str, int]
    personas: dict[str, UUID]
    groups: dict[str, UUID]

    def headers(self, *, roles: tuple[str, ...], tenant: str = "t-1", customer: str = "") -> Any:
        headers = self.api.headers(roles=roles, tenant_id=tenant)
        if customer:
            headers["x-customer-id"] = customer
        return headers

    async def items(self, **headers: Any) -> list[dict[str, Any]]:
        response = await self.api.client.get(PATH, headers=self.headers(**headers))
        assert response.status_code == 200, response.text
        items: list[dict[str, Any]] = response.json()["items"]
        return items

    async def page(self, params: dict[str, Any], **headers: Any) -> dict[str, Any]:
        response = await self.api.client.get(PATH, params=params, headers=self.headers(**headers))
        assert response.status_code == 200, response.text
        body: dict[str, Any] = response.json()
        assert set(body) == {"items", "next_cursor"}
        return body

    async def walk(self, params: dict[str, Any], **headers: Any) -> list[list[str]]:
        """Every page of ``params`` following ``next_cursor``: the refs of each page."""
        pages: list[list[str]] = []
        cursor: str | None = None
        while True:
            body = await self.page({**params, **({"cursor": cursor} if cursor else {})}, **headers)
            pages.append(_refs(body["items"]))
            cursor = body["next_cursor"]
            if cursor is None:
                return pages
            assert len(pages) < 100, "paging does not end"


async def _group(sql: Sql, tenant: str, label: str) -> UUID:
    gid = uuid4()
    await sql.execute(
        "INSERT INTO personas.grupos_persona (id, label, description, tenant_id)"
        " VALUES (:id, :label, :d, :t)",
        id=gid,
        label=label,
        d=f"grupo {label}",
        t=tenant,
    )
    return gid


async def _persona(sql: Sql, group: UUID | None, name: str, dados: str | None) -> UUID:
    pid = uuid4()
    await sql.execute(
        "INSERT INTO personas.personas (id, nome, dados, grupo_id, prompt_simulacao)"
        " VALUES (:id, :n, :d, :g, 'segredo')",
        id=pid,
        n=name,
        d=dados,
        g=group,
    )
    return pid


@pytest.fixture
async def library(
    start_api: ApiFactory, db: AsyncEngine, migrated_database: str, issuer: TokenIssuer
) -> Library:
    sql = Sql(db)
    for ddl in PERSONAS_DDL:
        await sql.execute(ddl)
    await sql.execute(BADGE_DDL)

    agents: dict[str, int] = {}
    agents["shared"], _ = await sql.expert(
        "analista",
        name="Analista",
        description="Lê números.",
        persona="Você é cético.",
        model="gpt-secreto",
        avatar_url="a.png",
        group_label="Pesquisa",
        traits=["curioso", "frio"],
    )
    agents["t1"], _ = await sql.expert("analista", tenant="t-1", name="Analista do T1")
    agents["t2"], _ = await sql.expert("critico", tenant="t-2", name="Crítico")
    agents["archived"], _ = await sql.expert("velho", archived=True, name="Velho")
    agents["draft"], _ = await sql.expert("revisor", name="Revisor")
    await sql.version(
        "expert",
        agents["draft"],
        version=2,
        published=False,
        name="Revisor rascunho",
        archetype="expert",
    )

    g1 = await _group(sql, "t-1", "Varejo")
    g2 = await _group(sql, "t-2", "Atacado")
    personas = {
        "maria": await _persona(
            sql,
            g1,
            "Maria",
            json.dumps(
                {
                    "perfil_basico": {
                        "idade": 35,
                        "genero": "F",
                        "profissao": "Professora",
                        "cidade": "Recife",
                    }
                }
            ),
        ),
        "ana": await _persona(sql, g1, "ana", "{"),
        "bia": await _persona(sql, g1, "Bia", json.dumps({"demografia": {"idade": "35 anos"}})),
        "joao": await _persona(
            sql,
            g2,
            "João",
            json.dumps(
                {
                    "identidade_completa": {
                        "identity_core": {
                            "demographics": {
                                "idade": 29,
                                "genero": "M",
                                "socioeconomico": {"ocupacao": "Pedreiro"},
                                "localizacao": {"cidade": "Natal"},
                            }
                        }
                    }
                }
            ),
        ),
        "orphan": await _persona(sql, None, "Órfã", None),
    }
    api = await start_api(api_settings(migrated_database, issuer, redis=None, app_mode="api"))
    return Library(
        api=api, sql=sql, agents=agents, personas=personas, groups={"t-1": g1, "t-2": g2}
    )


def _refs(items: list[dict[str, Any]]) -> list[str]:
    return [i["ref"] for i in items]


async def test_tenant_scope_has_the_exact_v3_shape(library: Library) -> None:
    items = await library.items(roles=("mjv-admin",), customer="t-1")
    a, p = library.agents, library.personas
    varejo = {"id": str(library.groups["t-1"]), "label": "Varejo", "description": "grupo Varejo"}
    assert items == [
        {
            "kind": "persona",
            "ref": f"persona:{p['ana']}",
            "id": str(p["ana"]),
            "name": "ana",
            "description": None,
            "avatar_url": None,
            "group": varejo,
            "demographics": {"idade": None, "genero": None, "profissao": None, "cidade": None},
            "tags": [],
            "tenant_id": "t-1",
        },
        {
            "kind": "agent",
            "ref": f"agent:{a['t1']}",
            "slug": "analista",
            "archetype": "expert",
            "name": "Analista do T1",
            "description": None,
            "avatar_url": None,
            "group": None,
            "tags": [],
            "tenant_id": "t-1",
        },
        {
            "kind": "persona",
            "ref": f"persona:{p['bia']}",
            "id": str(p["bia"]),
            "name": "Bia",
            "description": None,
            "avatar_url": None,
            "group": varejo,
            "demographics": {"idade": None, "genero": None, "profissao": None, "cidade": None},
            "tags": [],
            "tenant_id": "t-1",
        },
        {
            "kind": "persona",
            "ref": f"persona:{p['maria']}",
            "id": str(p["maria"]),
            "name": "Maria",
            "description": None,
            "avatar_url": None,
            "group": varejo,
            "demographics": {
                "idade": 35,
                "genero": "F",
                "profissao": "Professora",
                "cidade": "Recife",
            },
            "tags": ["35 anos", "Professora", "Recife"],
            "tenant_id": "t-1",
        },
        {
            "kind": "agent",
            "ref": f"agent:{a['draft']}",
            "slug": "revisor",
            "archetype": "expert",
            "name": "Revisor",
            "description": None,
            "avatar_url": None,
            "group": None,
            "tags": [],
            "tenant_id": None,
        },
    ]


async def test_every_tenant_scope_for_mjv_admin_without_customer(library: Library) -> None:
    items = await library.items(roles=("mjv-admin",))
    a, p = library.agents, library.personas
    refs = _refs(items)
    shared = next(i for i in items if i["ref"] == f"agent:{a['shared']}")
    assert shared["group"] == {"id": None, "label": "Pesquisa", "description": None}
    assert (shared["avatar_url"], shared["tags"]) == ("a.png", ["curioso", "frio"])
    for ref in (f"agent:{a['shared']}", f"agent:{a['t1']}", f"agent:{a['t2']}"):
        assert ref in refs
    assert f"agent:{a['archived']}" not in refs
    assert f"persona:{p['orphan']}" not in refs
    personas = [i for i in items if i["kind"] == "persona"]
    assert [i["name"] for i in personas] == ["ana", "Bia", "João", "Maria"]
    joao = next(i for i in personas if i["name"] == "João")
    assert joao["demographics"] == {
        "idade": 29,
        "genero": "M",
        "profissao": "Pedreiro",
        "cidade": "Natal",
    }
    assert joao["tenant_id"] == "t-2"
    assert refs == await _db_order(library, items)  # both kinds, one alphabetical order


async def test_other_roles_read_the_token_tenant_and_ignore_the_header(library: Library) -> None:
    items = await library.items(roles=("cliente",), tenant="t-2", customer="t-1")
    a, p = library.agents, library.personas
    assert _refs(items) == [
        f"agent:{a['shared']}",  # Analista
        f"agent:{a['t2']}",  # Crítico
        f"persona:{p['joao']}",  # João
        f"agent:{a['draft']}",  # Revisor
    ]


async def test_no_sensitive_field_in_any_scope(library: Library) -> None:
    for headers in ({"roles": ("mjv-admin",)}, {"roles": ("cliente",)}):
        response = await library.api.client.get(PATH, headers=library.headers(**headers))
        text = response.text
        assert "Você é cético" not in text
        assert "gpt-secreto" not in text
        assert "segredo" not in text
        assert "perfil_basico" not in text
        for item in response.json()["items"]:
            assert set(item) == (AGENT_KEYS if item["kind"] == "agent" else PERSONA_KEYS)


async def test_kind_filters_and_an_unknown_kind_is_422(library: Library) -> None:
    headers = library.headers(roles=("mjv-admin",))
    agents = await library.api.client.get(PATH, params={"kind": "agent"}, headers=headers)
    personas = await library.api.client.get(PATH, params={"kind": "persona"}, headers=headers)
    assert {i["kind"] for i in agents.json()["items"]} == {"agent"}
    assert {i["kind"] for i in personas.json()["items"]} == {"persona"}
    assert len(personas.json()["items"]) == 4
    bad = await library.api.client.get(PATH, params={"kind": "squad"}, headers=headers)
    assert bad.status_code == 422


async def test_without_token_is_401(library: Library) -> None:
    response = await library.api.client.get(PATH)
    assert response.status_code == 401


async def test_without_the_personas_schema_only_agent_only_queries_answer(
    api_without_redis: Api,
) -> None:
    headers = api_without_redis.headers(roles=("mjv-admin",))
    agents = await api_without_redis.client.get(PATH, params={"kind": "agent"}, headers=headers)
    assert agents.status_code == 200
    assert {i["slug"] for i in agents.json()["items"]} == {"analyst", "critic"}
    stakeholders = await api_without_redis.client.get(
        PATH, params={"agent_class": "stakeholder"}, headers=headers
    )
    assert stakeholders.status_code == 200
    # AD-14: the unfiltered list merges both kinds in one query, so it needs the personas
    everything = await api_without_redis.client.get(PATH, headers=headers)
    assert everything.status_code == 503
    grouped = await api_without_redis.client.get(PATH, params={"group_id": "g"}, headers=headers)
    assert grouped.status_code == 503
    personas = await api_without_redis.client.get(PATH, params={"kind": "persona"}, headers=headers)
    assert personas.status_code == 503
    groups = await api_without_redis.client.get(GROUPS, headers=headers)
    assert groups.status_code == 503


# ── paging, filters and groups (pagination.md, AD-13) ──────────────────────────────────


async def _crowd(library: Library, count: int = 35) -> UUID:
    """``count`` personas in a group of tenant ``t-3``: more than one default page."""
    group = await _group(library.sql, "t-3", "Multidão")
    for n in range(count):
        await _persona(library.sql, group, f"Pessoa {n:02d}", None)
    return group


async def _db_order(library: Library, items: list[dict[str, Any]]) -> list[str]:
    """The refs of ``items`` as POSTGRES orders them: ``lower(name)`` under the ICU collation
    ``und-x-icu``, then ``ref`` — the order the list must have (a Python sort is not it)."""
    rows = await library.sql.rows(
        "SELECT x.r FROM unnest(CAST(:names AS text[]), CAST(:refs AS text[])) AS x(n, r)"
        " ORDER BY lower(coalesce(x.n, '')) COLLATE \"und-x-icu\", x.r",
        names=[i["name"] for i in items],
        refs=_refs(items),
    )
    return [r for (r,) in rows]


async def test_default_page_has_30_items_and_a_cursor(library: Library) -> None:
    await _crowd(library)
    body = await library.page({}, roles=("mjv-admin",))
    assert len(body["items"]) == 30
    assert body["next_cursor"]


async def test_walking_the_pages_yields_the_full_ordered_list_once(library: Library) -> None:
    await _crowd(library)
    everything = await library.page({"limit": 100}, roles=("mjv-admin",))
    assert everything["next_cursor"] is None
    full = everything["items"]
    # 4 agents here + analyst/critic of the ``db`` fixture; 4 + 35 personas
    assert len(full) == 6 + 4 + 35
    assert _refs(full) == await _db_order(library, full)
    pages = await library.walk({}, roles=("mjv-admin",))
    assert [len(p) for p in pages] == [30, 15]
    flat = [ref for page in pages for ref in page]
    assert flat == _refs(full)
    assert len(set(flat)) == len(flat)
    seven = await library.walk({"limit": 7}, roles=("mjv-admin",))
    assert [ref for page in seven for ref in page] == flat
    assert [len(p) for p in seven] == [7] * 6 + [3]


async def test_last_full_page_still_ends_with_a_null_cursor(library: Library) -> None:
    pages = await library.walk({"limit": 4}, roles=("mjv-admin",), customer="t-1")
    assert [len(p) for p in pages] == [4, 1]
    pages = await library.walk({"limit": 5}, roles=("mjv-admin",), customer="t-1")
    assert [len(p) for p in pages] == [5]


async def test_invalid_cursor_and_limit_are_422(library: Library) -> None:
    headers = library.headers(roles=("mjv-admin",))
    for params in (
        {"cursor": "nao-e-um-cursor"},
        {"cursor": "eyJrIjozfQ"},  # {"k":3}
        {"cursor": "eyJrIjowLCJuIjoieCIsInIiOiJhZ2VudDoxIn0"},  # old {k:0,n:"x",r:"agent:1"}
        {"cursor": "eyJuIjoieCIsInIiOiJzcXVhZDoxIn0"},  # {n:"x",r:"squad:1"}
        {"limit": 0},
        {"limit": 101},
    ):
        response = await library.api.client.get(PATH, params=params, headers=headers)
        assert response.status_code == 422, (params, response.text)


async def test_contradictory_filters_are_422(library: Library) -> None:
    headers = library.headers(roles=("mjv-admin",))
    group = str(library.groups["t-1"])
    for params in (
        {"kind": "persona", "agent_class": "expert"},
        {"kind": "agent", "group_id": group},
        {"agent_class": "stakeholder", "group_id": group},
        {"agent_class": "chefe"},
        {"q": "x" * 201},
    ):
        response = await library.api.client.get(PATH, params=params, headers=headers)
        assert response.status_code == 422, (params, response.text)


async def test_agent_class_splits_experts_and_stakeholders(library: Library) -> None:
    client, _ = await library.sql.expert(
        "cliente-final", name="Cliente Final", archetype="stakeholder"
    )
    a = library.agents
    stakeholders = await library.page({"agent_class": "stakeholder"}, roles=("mjv-admin",))
    assert _refs(stakeholders["items"]) == [f"agent:{client}"]
    experts = await library.page(
        {"agent_class": "expert", "kind": "agent"}, roles=("mjv-admin",), customer="t-1"
    )
    assert _refs(experts["items"]) == [f"agent:{a['t1']}", f"agent:{a['draft']}"]


async def test_group_id_lists_only_that_group(library: Library) -> None:
    p = library.personas
    group = str(library.groups["t-1"])
    body = await library.page({"group_id": group}, roles=("mjv-admin",))
    assert _refs(body["items"]) == [
        f"persona:{p['ana']}",
        f"persona:{p['bia']}",
        f"persona:{p['maria']}",
    ]
    other_tenant = await library.page(
        {"kind": "persona", "group_id": group}, roles=("cliente",), tenant="t-2"
    )
    assert other_tenant["items"] == []


async def test_q_searches_both_kinds_case_insensitively(library: Library) -> None:
    a, p = library.agents, library.personas
    by_group_label = await library.page({"q": "  varejo "}, roles=("mjv-admin",))
    assert _refs(by_group_label["items"]) == [
        f"persona:{p['ana']}",
        f"persona:{p['bia']}",
        f"persona:{p['maria']}",
    ]
    by_description = await library.page({"q": "MEROS"}, roles=("mjv-admin",))
    assert _refs(by_description["items"]) == [f"agent:{a['shared']}"]
    by_agent_label = await library.page({"q": "pesquisa"}, roles=("mjv-admin",))
    assert _refs(by_agent_label["items"]) == [f"agent:{a['shared']}"]
    by_name = await library.page({"q": "joã"}, roles=("mjv-admin",))
    assert _refs(by_name["items"]) == [f"persona:{p['joao']}"]
    blank = await library.page({"q": "   "}, roles=("mjv-admin",))
    assert len(blank["items"]) == 6 + 4


async def test_q_is_literal_like_metacharacters_are_escaped(library: Library) -> None:
    pct, _ = await library.sql.expert("promo", name="Promo 50% off")
    under = await _persona(library.sql, library.groups["t-1"], "nome_com_sublinhado", None)
    slash = await _persona(library.sql, library.groups["t-1"], "barra \\ invertida", None)
    for q, expected in (
        ("%", [f"agent:{pct}"]),
        ("50%", [f"agent:{pct}"]),
        ("_", [f"persona:{under}"]),
        ("\\", [f"persona:{slash}"]),
    ):
        body = await library.page({"q": q}, roles=("mjv-admin",))
        assert _refs(body["items"]) == expected, q


async def test_tenant_precedence_holds_across_page_boundaries(library: Library) -> None:
    a = library.agents
    single = await library.page({"kind": "agent"}, roles=("cliente",), tenant="t-1")
    assert _refs(single["items"]) == [f"agent:{a['t1']}", f"agent:{a['draft']}"]
    pages = await library.walk({"kind": "agent", "limit": 1}, roles=("cliente",), tenant="t-1")
    assert pages == [[f"agent:{a['t1']}"], [f"agent:{a['draft']}"]]
    # the shared "analista" sorts before the tenant copy but must never surface
    searched = await library.walk({"q": "analista", "limit": 1}, roles=("cliente",), tenant="t-1")
    assert searched == [[f"agent:{a['t1']}"]]


async def test_groups_have_counts_and_follow_the_scope(library: Library) -> None:
    empty = await _group(library.sql, "t-1", "agro")
    crowd = await _crowd(library, count=3)
    g1, g2 = str(library.groups["t-1"]), str(library.groups["t-2"])
    response = await library.api.client.get(GROUPS, headers=library.headers(roles=("cliente",)))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {"id": str(empty), "label": "agro", "description": "grupo agro", "count": 0},
            {"id": g1, "label": "Varejo", "description": "grupo Varejo", "count": 3},
        ]
    }
    customer = await library.api.client.get(
        GROUPS, headers=library.headers(roles=("mjv-admin",), customer="t-2")
    )
    assert [g["id"] for g in customer.json()["items"]] == [g2]
    everyone = await library.api.client.get(GROUPS, headers=library.headers(roles=("mjv-admin",)))
    items = everyone.json()["items"]
    assert [(g["label"], g["count"]) for g in items] == [
        ("agro", 0),
        ("Atacado", 1),
        ("Multidão", 3),
        ("Varejo", 3),
    ]
    assert str(crowd) in {g["id"] for g in items}
    assert (await library.api.client.get(GROUPS)).status_code == 401


# ── alphabetical order, both kinds interleaved (AD-14) ─────────────────────────────────


@dataclass
class Alphabet:
    """Tenant ``t-9``: agents and personas whose names alternate, with accents and case."""

    refs: dict[str, str]
    group: UUID


async def _alphabet(library: Library) -> Alphabet:
    group = await _group(library.sql, "t-9", "Alfabeto")
    refs: dict[str, str] = {}
    for key, name in (("agata", "agata"), ("alvaro", "álvaro"), ("eduardo", "eduardo")):
        identity, _ = await library.sql.expert(f"a-{key}", tenant="t-9", name=name)
        refs[key] = f"agent:{identity}"
    for key, name in (("padroes", "Analisador de Padrões"), ("mercado", "Analista de Mercado")):
        identity, _ = await library.sql.expert(f"a-{key}", tenant="t-9", name=name)
        refs[key] = f"agent:{identity}"
    zelia, _ = await library.sql.expert("a-zelia", tenant="t-9", name="Zélia")
    refs["zelia"] = f"agent:{zelia}"
    bruno_agent, _ = await library.sql.expert("a-bruno", tenant="t-9", name="bruno")
    refs["bruno_agent"] = f"agent:{bruno_agent}"
    for key, name in (
        ("Agata", "Ágata"),
        ("Ana", "Ana Oliveira"),
        ("Bruno", "Bruno"),
        ("Erico", "Érico"),
        ("Erico2", "Érico"),
    ):
        refs[key] = f"persona:{await _persona(library.sql, group, name, None)}"
    return Alphabet(refs, group)


async def test_the_icu_collation_exists_in_the_test_database(library: Library) -> None:
    """``und-x-icu`` ships with every Postgres built with ICU (the pg18 image and RDS)."""
    assert (
        await library.sql.scalar(
            "SELECT count(*) FROM pg_collation WHERE collname = 'und-x-icu' AND collprovider = 'i'"
        )
        == 1
    )


async def test_kinds_interleave_alphabetically_under_the_icu_collation(
    library: Library,
) -> None:
    alphabet = await _alphabet(library)
    r = alphabet.refs
    body = await library.page({"limit": 100}, roles=("cliente",), tenant="t-9")
    items = body["items"]
    erico = sorted([r["Erico"], r["Erico2"]])  # same name: ref (text) breaks the tie
    # shared agents "Analista" and "Revisor" are visible to every tenant
    assert [(i["kind"], i["name"]) for i in items] == [
        ("agent", "agata"),
        ("persona", "Ágata"),
        ("agent", "álvaro"),
        # ICU counts the space ("ana oliveira" < "analisador"); libc en_US.utf8 nearly ignores
        # it and would put both "Anal…" first — the front's Intl.Collator agrees with ICU
        ("persona", "Ana Oliveira"),
        ("agent", "Analisador de Padrões"),
        ("agent", "Analista"),
        ("agent", "Analista de Mercado"),
        ("agent", "bruno"),  # same lower(name) as the persona "Bruno": "agent:" < "persona:"
        ("persona", "Bruno"),
        ("agent", "eduardo"),
        ("persona", "Érico"),
        ("persona", "Érico"),
        ("agent", "Revisor"),
        ("agent", "Zélia"),
    ]
    refs = _refs(items)
    assert refs[:5] == [r["agata"], r["Agata"], r["alvaro"], r["Ana"], r["padroes"]]
    assert refs[6:9] == [r["mercado"], r["bruno_agent"], r["Bruno"]]
    assert refs[10:12] == erico
    assert refs == await _db_order(library, items)
    assert body["next_cursor"] is None


@pytest.mark.parametrize("limit", [1, 2, 3, 4, 5])
async def test_walking_small_pages_matches_one_big_page(library: Library, limit: int) -> None:
    await _alphabet(library)
    full = await library.page({"limit": 100}, roles=("cliente",), tenant="t-9")
    pages = await library.walk({"limit": limit}, roles=("cliente",), tenant="t-9")
    flat = [ref for page in pages for ref in page]
    assert flat == _refs(full["items"])
    assert len(set(flat)) == len(flat)
    assert all(len(page) == limit for page in pages[:-1])
    assert pages[-1]


async def test_filters_keep_the_alphabetical_order(library: Library) -> None:
    alphabet = await _alphabet(library)
    r = alphabet.refs
    personas = await library.walk({"kind": "persona", "limit": 2}, roles=("cliente",), tenant="t-9")
    assert [ref for page in personas for ref in page] == [
        r["Agata"],
        r["Ana"],
        r["Bruno"],
        *sorted([r["Erico"], r["Erico2"]]),
    ]
    grouped = await library.page(
        {"group_id": str(alphabet.group)}, roles=("cliente",), tenant="t-9"
    )
    assert _refs(grouped["items"]) == [ref for page in personas for ref in page]
    agents = await library.walk(
        {"agent_class": "expert", "limit": 3}, roles=("cliente",), tenant="t-9"
    )
    flat_agents = [ref for page in agents for ref in page]
    assert flat_agents[:4] == [
        r["agata"],
        r["alvaro"],
        r["padroes"],
        f"agent:{library.agents['shared']}",
    ]
    assert flat_agents[-1] == r["zelia"]
    searched = await library.walk({"q": "BRUNO", "limit": 1}, roles=("cliente",), tenant="t-9")
    assert searched == [[r["bruno_agent"]], [r["Bruno"]]]
    mixed = (await library.page({"q": "o"}, roles=("cliente",), tenant="t-9"))["items"]
    assert {i["kind"] for i in mixed} == {"agent", "persona"}
    assert _refs(mixed) == await _db_order(library, mixed)
    assert [i["name"] for i in mixed][:3] == ["Ágata", "álvaro", "Ana Oliveira"]


async def test_a_cursor_in_the_middle_of_a_tie_continues_with_the_next_ref(
    library: Library,
) -> None:
    alphabet = await _alphabet(library)
    r = alphabet.refs
    first = await library.page({"q": "bruno", "limit": 1}, roles=("cliente",), tenant="t-9")
    assert _refs(first["items"]) == [r["bruno_agent"]]
    rest = await library.page(
        {"limit": 100, "cursor": first["next_cursor"]}, roles=("cliente",), tenant="t-9"
    )
    assert _refs(rest["items"])[0] == r["Bruno"]  # the persona of the same name, not skipped
