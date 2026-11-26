"""``GET /squad/v1/participants[/groups]`` over the in-memory reader: scope, query params,
paging, shape, auth."""

from collections.abc import AsyncIterator
from dataclasses import dataclass, replace
from typing import Any, cast

import httpx
import pytest

from app.modules.admin.application.use_cases.participants import (
    ListParticipantGroupsUseCase,
    ListParticipantsUseCase,
)
from app.modules.admin.domain.participants import AgentCardRow, PersonaCardRow, ReadScope
from tests.fakes.admin_participants import InMemoryParticipantReader
from tests.fakes.tokens import TokenIssuer

from .admin_http import make_app

PATH = "/squad/v1/participants"
GROUPS = f"{PATH}/groups"
AGENT = AgentCardRow(
    identity_id=7,
    slug="analista",
    name="Analista",
    archetype="expert",
    description="Lê números.",
    avatar_url="a.png",
    group_label="Pesquisa",
    traits=("curioso",),
    tenant_id=None,
)
PERSONA = PersonaCardRow(
    id="p-1",
    name="Maria",
    group_id="g-1",
    group_label="Varejo",
    group_description="grupo",
    tenant_id="tenant-a",
    idade="35",
    genero="F",
    profissao="Professora",
    cidade="Recife",
)


@dataclass(frozen=True)
class _Admin:
    list_participants: ListParticipantsUseCase
    list_participant_groups: ListParticipantGroupsUseCase


@dataclass
class _Env:
    http: httpx.AsyncClient
    issuer: TokenIssuer
    reader: InMemoryParticipantReader


@pytest.fixture
async def env(issuer: TokenIssuer) -> AsyncIterator[_Env]:
    reader = InMemoryParticipantReader(
        agent_rows=[AGENT, replace(AGENT, identity_id=8, slug="b2", tenant_id="tenant-b")],
        persona_rows=[PERSONA, replace(PERSONA, id="p-2", tenant_id="tenant-b")],
        group_rows=[("g-1", "Varejo", "grupo", "tenant-a"), ("g-9", "Outro", None, "tenant-b")],
    )
    admin = _Admin(
        ListParticipantsUseCase(reader=reader), ListParticipantGroupsUseCase(reader=reader)
    )
    app = make_app(issuer, cast(Any, admin))
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        yield _Env(http, issuer, reader)


def _scopes(env: _Env) -> set[ReadScope]:
    return {scope for _, scope in env.reader.calls}


async def test_shape_of_both_kinds(env: _Env) -> None:
    response = await env.http.get(PATH, headers=env.issuer.bearer(roles=("cliente",)))
    assert response.status_code == 200, response.text
    assert response.json() == {
        "items": [
            {
                "kind": "agent",
                "ref": "agent:7",
                "slug": "analista",
                "archetype": "expert",
                "name": "Analista",
                "description": "Lê números.",
                "avatar_url": "a.png",
                "group": {"id": None, "label": "Pesquisa", "description": None},
                "tags": ["curioso"],
                "tenant_id": None,
            },
            {
                "kind": "persona",
                "ref": "persona:p-1",
                "id": "p-1",
                "name": "Maria",
                "description": None,
                "avatar_url": None,
                "group": {"id": "g-1", "label": "Varejo", "description": "grupo"},
                "demographics": {
                    "idade": 35,
                    "genero": "F",
                    "profissao": "Professora",
                    "cidade": "Recife",
                },
                "tags": ["35 anos", "Professora", "Recife"],
                "tenant_id": "tenant-a",
            },
        ],
        "next_cursor": None,
    }


async def test_mjv_admin_without_customer_reads_every_tenant(env: _Env) -> None:
    response = await env.http.get(PATH, headers=env.issuer.bearer(roles=("mjv-admin",)))
    assert len(response.json()["items"]) == 4
    assert _scopes(env) == {ReadScope.all_tenants()}


async def test_mjv_admin_with_customer_reads_that_customer(env: _Env) -> None:
    headers = {**env.issuer.bearer(roles=("mjv-admin",)), "x-customer-id": "tenant-b"}
    response = await env.http.get(PATH, headers=headers)
    assert response.status_code == 200
    assert _scopes(env) == {ReadScope.of_tenant("tenant-b")}


async def test_other_roles_read_their_token_tenant_and_ignore_the_header(env: _Env) -> None:
    headers = {**env.issuer.bearer(roles=("cliente",)), "x-customer-id": "tenant-b"}
    await env.http.get(PATH, headers=headers)
    assert _scopes(env) == {ReadScope.of_tenant("tenant-a")}


async def test_kind_filters_and_an_unknown_kind_is_422(env: _Env) -> None:
    headers = env.issuer.bearer(roles=("mjv-admin",))
    agents = (await env.http.get(PATH, params={"kind": "agent"}, headers=headers)).json()
    assert {i["kind"] for i in agents["items"]} == {"agent"}
    bad = await env.http.get(PATH, params={"kind": "robot"}, headers=headers)
    assert bad.status_code == 422


async def test_without_token_is_401_and_reads_nothing(env: _Env) -> None:
    response = await env.http.get(PATH)
    assert response.status_code == 401
    assert env.reader.calls == []


async def test_limit_and_cursor_walk_the_list(env: _Env) -> None:
    headers = env.issuer.bearer(roles=("mjv-admin",))
    first = (await env.http.get(PATH, params={"limit": 3}, headers=headers)).json()
    assert [i["ref"] for i in first["items"]] == ["agent:7", "agent:8", "persona:p-1"]
    assert first["next_cursor"]
    params = {"limit": 3, "cursor": first["next_cursor"]}
    second = (await env.http.get(PATH, params=params, headers=headers)).json()
    assert ([i["ref"] for i in second["items"]], second["next_cursor"]) == (["persona:p-2"], None)


@pytest.mark.parametrize(
    "params",
    [
        {"limit": 0},
        {"limit": 101},
        {"cursor": "%%%"},
        {"agent_class": "boss"},
        {"kind": "persona", "agent_class": "expert"},
        {"kind": "agent", "group_id": "g-1"},
        {"agent_class": "stakeholder", "group_id": "g-1"},
        {"q": "x" * 201},
    ],
)
async def test_invalid_or_contradictory_params_are_422(env: _Env, params: dict[str, Any]) -> None:
    response = await env.http.get(
        PATH, params=params, headers=env.issuer.bearer(roles=("mjv-admin",))
    )
    assert response.status_code == 422, response.text


async def test_filters_reach_the_reader(env: _Env) -> None:
    headers = env.issuer.bearer(roles=("mjv-admin",))
    grouped = await env.http.get(PATH, params={"group_id": "g-1", "q": " "}, headers=headers)
    assert [i["ref"] for i in grouped.json()["items"]] == ["persona:p-1", "persona:p-2"]
    assert [c for c, _ in env.reader.calls] == ["page"]
    experts = await env.http.get(PATH, params={"agent_class": "expert"}, headers=headers)
    assert {i["kind"] for i in experts.json()["items"]} == {"agent"}


async def test_groups_follow_the_scope(env: _Env) -> None:
    mine = await env.http.get(GROUPS, headers=env.issuer.bearer(roles=("cliente",)))
    assert mine.status_code == 200, mine.text
    assert mine.json() == {
        "items": [{"id": "g-1", "label": "Varejo", "description": "grupo", "count": 1}]
    }
    everyone = await env.http.get(GROUPS, headers=env.issuer.bearer(roles=("mjv-admin",)))
    assert [g["id"] for g in everyone.json()["items"]] == ["g-9", "g-1"]
    assert _scopes(env) == {ReadScope.of_tenant("tenant-a"), ReadScope.all_tenants()}


async def test_groups_without_token_is_401(env: _Env) -> None:
    assert (await env.http.get(GROUPS)).status_code == 401
    assert env.reader.calls == []
