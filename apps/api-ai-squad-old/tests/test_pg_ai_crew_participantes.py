"""`ai_crew.participantes.listar` contra o banco: o recorte por escopo e a precedência de slug.

Cada caso semeia agentes compartilhados, agentes de T1 e T2 e personas em grupos de T1 e T2, e
olha só o que semeou (pelo `ref`). Spec: `.specs/features/squad-studio-participants/`
(SSP-04, 06, 08, 09, 19).
"""

from __future__ import annotations

import pytest
from sqlalchemy import text

from _participantes_apoio import (  # noqa: F401 — a fixture `conn` entra pelo nome
    S,
    conn,
    semear_agente,
    semear_grupo,
    semear_persona,
)
from ai_crew import participantes
from tenant import EscopoDeLeitura

pytestmark = pytest.mark.pg

T1, T2 = "tenant-1", "tenant-2"
TODOS = EscopoDeLeitura.todos_os_tenants()


@pytest.fixture
def acervo(conn):
    """Três agentes e três personas; devolve o `ref` de cada um, por nome curto."""
    refs = {
        "compartilhado": f"agent:{semear_agente(conn, 'sp-comp', nome='Comp')}",
        "de_t1": f"agent:{semear_agente(conn, 'sp-t1', T1, nome='DeT1')}",
        "de_t2": f"agent:{semear_agente(conn, 'sp-t2', T2, nome='DeT2')}",
    }
    g1, g2 = semear_grupo(conn, T1, "G1"), semear_grupo(conn, T2, "G2")
    refs["persona_t1"] = f"persona:{semear_persona(conn, g1, nome='Pt1')}"
    refs["persona_t2"] = f"persona:{semear_persona(conn, g2, nome='Pt2')}"
    refs["sem_grupo"] = f"persona:{semear_persona(conn, None, nome='Solta')}"
    return refs


def _refs(conn, escopo, kind=None):
    return [i["ref"] for i in participantes.listar(conn, escopo, kind)]


def test_escopo_todos_traz_todos_os_tenants(conn, acervo):
    refs = _refs(conn, TODOS)
    esperados = {acervo[k] for k in ("compartilhado", "de_t1", "de_t2", "persona_t1", "persona_t2")}
    assert esperados <= set(refs)
    assert acervo["sem_grupo"] not in refs


def test_escopo_t1_traz_compartilhado_o_de_t1_e_as_personas_de_t1(conn, acervo):
    refs = set(_refs(conn, EscopoDeLeitura(T1)))
    assert {acervo["compartilhado"], acervo["de_t1"], acervo["persona_t1"]} <= refs
    assert not {acervo["de_t2"], acervo["persona_t2"], acervo["sem_grupo"]} & refs


def test_escopo_t1_nao_ve_nada_de_t2_em_nenhum_campo(conn, acervo):
    itens = participantes.listar(conn, EscopoDeLeitura(T1))
    assert {i["tenant_id"] for i in itens} <= {None, T1}


def test_escopo_de_tenant_sem_nada_ve_so_o_compartilhado(conn, acervo):
    itens = participantes.listar(conn, EscopoDeLeitura("tenant-vazio"))
    assert acervo["compartilhado"] in {i["ref"] for i in itens}
    assert all(i["kind"] == "agent" and i["tenant_id"] is None for i in itens)


def test_slug_do_tenant_vence_o_compartilhado_no_escopo_do_tenant(conn):
    comp = semear_agente(conn, "sp-mesmo", nome="Compartilhado")
    do_t1 = semear_agente(conn, "sp-mesmo", T1, nome="DoCliente")

    refs = _refs(conn, EscopoDeLeitura(T1), "agent")
    assert f"agent:{do_t1}" in refs
    assert f"agent:{comp}" not in refs

    # Quem não é T1 continua vendo o compartilhado.
    assert f"agent:{comp}" in _refs(conn, EscopoDeLeitura(T2), "agent")

    # No "tudo" não há precedência: os dois aparecem, com `ref` diferentes.
    assert {f"agent:{comp}", f"agent:{do_t1}"} <= set(_refs(conn, TODOS, "agent"))


def test_kind_restringe_nos_dois_escopos(conn, acervo):
    for escopo in (TODOS, EscopoDeLeitura(T1)):
        assert {i["kind"] for i in participantes.listar(conn, escopo, "persona")} == {"persona"}
        assert {i["kind"] for i in participantes.listar(conn, escopo, "agent")} == {"agent"}


def test_a_ordem_e_agentes_antes_das_personas(conn, acervo):
    kinds = [i["kind"] for i in participantes.listar(conn, EscopoDeLeitura(T1))]
    assert kinds == sorted(kinds, key=lambda k: k != "agent")


def test_nenhum_item_carrega_campo_sensivel(conn, acervo):
    for item in participantes.listar(conn, TODOS):
        assert not {"model", "persona", "dados", "prompt_simulacao"} & set(item)


def test_arquivado_some_tambem_da_lista(conn, acervo):
    conn.execute(text(f"UPDATE {S}.expert SET archived_at = now() WHERE slug = 'sp-comp'"))
    assert acervo["compartilhado"] not in _refs(conn, TODOS)
