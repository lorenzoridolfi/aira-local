"""`GET /squad/v3/participants` de ponta a ponta: headers reais → escopo → view → resposta.

Um caso por linha da tabela D-3 (`.specs/features/squad-studio-participants/context.md`),
SEM `dependency_overrides` no escopo: a resolução de tenant roda de verdade, contra os dublês
de `public.*` (`public_doubles`) e de `personas.*` (`personas_doubles`). Mais a paridade com
`/squad/v3/agents` (R-6), o 422 do `kind` e o "nada sensível sai".

A máquina de decisão em si é de `test_tenant_escopo_de_leitura.py`, sem banco; aqui se prova
que a rota a usa, e que o recorte chega até a resposta.
"""

from __future__ import annotations

import logging

import pytest
from sqlalchemy import text

from _participantes_apoio import (  # noqa: F401 — fixtures entram pelo nome
    conn,
    semear_agente,
    semear_grupo,
    semear_persona,
)
from _v3_apoio import ADMIN, acervo, client, engine  # noqa: F401

pytestmark = pytest.mark.pg

URL = "/squad/v3/participants"
SUB = ADMIN["x-user-sub"]
# UUIDs de verdade: `mjv_customer_assignments.customer_id` é `uuid` e o adapter faz o CAST.
T1 = "11111111-1111-4111-8111-111111111111"
T2 = "22222222-2222-4222-8222-222222222222"
SENSIVEIS = {"model", "persona", "dados", "prompt_simulacao"}


def _h(roles: str, *, customer: str | None = None, tenant_do_token: str | None = None):
    h = {"x-user-sub": SUB, "x-app-roles": roles}
    if customer is not None:
        h["x-customer-id"] = customer
    if tenant_do_token is not None:
        h["x-tenant-id"] = tenant_do_token
    return h


@pytest.fixture
def cenario(client, conn, public_doubles):
    """Agentes: compartilhado, de T1, de T2. Personas: uma em T1, uma em T2."""
    refs = {
        "comp": f"agent:{semear_agente(conn, 'rp-comp', nome='Comp')}",
        "t1": f"agent:{semear_agente(conn, 'rp-t1', T1, nome='DeT1')}",
        "t2": f"agent:{semear_agente(conn, 'rp-t2', T2, nome='DeT2')}",
        "p1": f"persona:{semear_persona(conn, semear_grupo(conn, T1, 'G1'), nome='P1')}",
        "p2": f"persona:{semear_persona(conn, semear_grupo(conn, T2, 'G2'), nome='P2')}",
    }
    return refs


def _atribuir(conn, customer: str):
    conn.execute(
        text(
            "INSERT INTO public.mjv_customer_assignments (mjv_user_id, customer_id) "
            "VALUES (CAST(:u AS uuid), CAST(:c AS uuid))"
        ),
        {"u": SUB, "c": customer},
    )


def _refs(r) -> set[str]:
    assert r.status_code == 200, r.text
    return {i["ref"] for i in r.json()["items"]}


def _so_de(cenario, *chaves) -> set[str]:
    return {cenario[k] for k in chaves}


# ── Tabela D-3 ───────────────────────────────────────────────────────────────


def test_mjv_admin_sem_cliente_ve_tudo(client, cenario):
    refs = _refs(client.get(URL, headers=_h("mjv-admin")))
    assert _so_de(cenario, "comp", "t1", "t2", "p1", "p2") <= refs


def test_mjv_admin_com_cliente_ve_o_cliente(client, cenario):
    refs = _refs(client.get(URL, headers=_h("mjv-admin", customer=T1)))
    assert _so_de(cenario, "comp", "t1", "p1") <= refs
    assert not _so_de(cenario, "t2", "p2") & refs


def test_mjv_member_atribuido_ve_o_cliente(client, conn, cenario):
    _atribuir(conn, T2)
    refs = _refs(client.get(URL, headers=_h("mjv-member", customer=T2)))
    assert _so_de(cenario, "comp", "t2", "p2") <= refs
    assert not _so_de(cenario, "t1", "p1") & refs


def test_mjv_member_nao_atribuido_e_403(client, cenario):
    assert client.get(URL, headers=_h("mjv-member", customer=T1)).status_code == 403


def test_mjv_member_sem_cliente_cai_no_customer_padrao(client, conn, cenario):
    _atribuir(conn, T1)
    refs = _refs(client.get(URL, headers=_h("mjv-member")))
    assert _so_de(cenario, "comp", "t1", "p1") <= refs
    assert not _so_de(cenario, "t2", "p2") & refs


def test_usuario_de_cliente_ve_o_tenant_do_token_e_ignora_o_header(client, cenario):
    headers = _h("customer-admin", customer=T2, tenant_do_token=T1)
    refs = _refs(client.get(URL, headers=headers))
    assert _so_de(cenario, "comp", "t1", "p1") <= refs
    assert not _so_de(cenario, "t2", "p2") & refs


def test_sem_x_user_sub_e_401(client, cenario):
    assert client.get(URL, headers={"x-app-roles": "mjv-admin"}).status_code == 401


# ── Forma da resposta ────────────────────────────────────────────────────────


def test_kind_filtra_e_valor_invalido_e_422(client, cenario):
    so_personas = client.get(URL, params={"kind": "persona"}, headers=_h("mjv-admin"))
    assert {i["kind"] for i in so_personas.json()["items"]} == {"persona"}
    assert client.get(URL, params={"kind": "expert"}, headers=_h("mjv-admin")).status_code == 422


@pytest.mark.parametrize("customer", [None, T1])
def test_nenhum_campo_sensivel_em_nenhum_escopo(client, cenario, customer):
    r = client.get(URL, headers=_h("mjv-admin", customer=customer))
    for item in r.json()["items"]:
        assert not SENSIVEIS & set(item)
        assert "gpt-secreto" not in str(item) and "prompt secreto" not in str(item)


def test_log_nao_traz_nome_de_persona(client, cenario, caplog):
    with caplog.at_level(logging.INFO, logger="v3.routes.participants"):
        client.get(URL, headers=_h("mjv-admin"))
    linhas = [r.getMessage() for r in caplog.records if r.name == "v3.routes.participants"]
    assert linhas and all("P1" not in m and "P2" not in m for m in linhas)


def test_escopo_sem_nada_devolve_lista_de_agentes_compartilhados(client, cenario):
    r = client.get(URL, headers=_h("mjv-admin", customer="33333333-3333-4333-8333-333333333333"))
    assert r.status_code == 200
    assert {i["tenant_id"] for i in r.json()["items"]} == {None}


# ── Paridade com /squad/v3/agents (R-6) ──────────────────────────────────────


def test_paridade_com_a_lista_de_agentes(client, acervo, cenario):
    """Mesmos campos de card para o acervo compartilhado, pelas duas rotas.

    É o teste que pega divergência entre `leitura.vigente()` e o SQL literal da view.
    """
    agentes = {a["slug"]: a for a in client.get("/squad/v3/agents", headers=ADMIN).json()}
    participantes = {
        i["slug"]: i
        for i in client.get(URL, params={"kind": "agent"}, headers=_h("mjv-admin")).json()["items"]
        if i["tenant_id"] is None
    }
    assert agentes, "o acervo deveria ter ao menos um agente compartilhado"
    assert set(agentes) == set(participantes)
    for slug, a in agentes.items():
        p = participantes[slug]
        assert (p["name"], p["description"], p["avatar_url"], p["archetype"]) == (
            a["name"], a["description"], a["avatar_url"], a["archetype"],
        )
        assert p["tags"] == a["traits"]
        assert (p["group"] or {}).get("label") == a["group"]
