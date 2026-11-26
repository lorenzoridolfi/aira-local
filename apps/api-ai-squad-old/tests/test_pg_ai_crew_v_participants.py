"""A migration `c5e8a1f4d7b2`: a view `v_participants` (agentes + personas).

O que só o banco prova: que a view tem as colunas de card e NENHUMA sensível, que uma
persona com `dados` inválido não derruba a consulta, que persona sem grupo e agente arquivado
ficam de fora, que a versão vigente é a publicada, e que o ciclo `downgrade → upgrade` remove e
recria a view. Spec: `.specs/features/squad-studio-participants/` (SSP-05, 06, 11, 13).

O `ai_crew` do banco de teste nasce vazio (`_v3_apoio.py`), mas cada teste olha só as linhas
que ele mesmo semeou (pelo id), para não depender disso.
"""

from __future__ import annotations

import json
import os

import pytest
from sqlalchemy import text

from _participantes_apoio import (  # noqa: F401 — a fixture `conn` entra pelo nome
    conn,
    semear_agente,
    semear_grupo,
    semear_persona,
)
from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
REVISAO_ANTERIOR = "b4d7f2e6c318"

COLUNAS = {
    "kind", "ref_id", "slug", "name", "description", "avatar_url", "group_id",
    "group_label", "group_description", "traits", "archetype", "tenant_id",
    "idade", "genero", "profissao", "cidade",
}
SENSIVEIS = {"model", "persona", "dados", "prompt_simulacao"}


def _alembic_cfg():
    from alembic.config import Config

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return Config(os.path.join(raiz, "alembic.ini"))


def _linha(conn, ref_id):
    return conn.execute(
        text(f"SELECT * FROM {S}.v_participants WHERE ref_id = :r"), {"r": str(ref_id)}
    ).mappings().one_or_none()


def _existe_view(conn) -> bool:
    return bool(
        conn.execute(
            text(
                "SELECT 1 FROM information_schema.views "
                "WHERE table_schema = :s AND table_name = 'v_participants'"
            ),
            {"s": S},
        ).scalar()
    )


# ── Forma ────────────────────────────────────────────────────────────────────


def test_colunas_sao_as_de_card_e_nenhuma_sensivel(conn):
    colunas = set(
        conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = :s AND table_name = 'v_participants'"
            ),
            {"s": S},
        ).scalars()
    )
    assert colunas == COLUNAS
    assert not colunas & SENSIVEIS


# ── Agentes ──────────────────────────────────────────────────────────────────


def test_agente_publicado_aparece_com_o_cracha(conn):
    eid = semear_agente(conn, "vp-agente", nome="Analista")
    linha = _linha(conn, eid)
    assert linha["kind"] == "agent"
    assert linha["slug"] == "vp-agente"
    assert linha["name"] == "Analista v1"
    assert linha["traits"] == ["curioso"]
    assert linha["tenant_id"] is None


def test_a_versao_vigente_e_a_publicada_e_nao_o_rascunho(conn):
    eid = semear_agente(conn, "vp-com-rascunho", versoes=(("published", "pub"), ("draft", "rasc")))
    assert _linha(conn, eid)["name"] == "Agente pub"


def test_sem_publicada_vale_a_de_maior_versao(conn):
    eid = semear_agente(conn, "vp-so-rascunho", versoes=(("draft", "rasc"),))
    assert _linha(conn, eid)["name"] == "Agente rasc"


def test_agente_arquivado_fica_de_fora(conn):
    eid = semear_agente(conn, "vp-arquivado")
    conn.execute(text(f"UPDATE {S}.expert SET archived_at = now() WHERE id = :e"), {"e": eid})
    assert _linha(conn, eid) is None


def test_agente_de_tenant_leva_o_tenant(conn):
    eid = semear_agente(conn, "vp-do-cliente", tenant="tenant-a")
    assert _linha(conn, eid)["tenant_id"] == "tenant-a"


# ── Personas ─────────────────────────────────────────────────────────────────


def test_persona_leva_o_grupo_e_o_tenant_do_grupo(conn):
    gid = semear_grupo(conn, "tenant-a", label="Varejo B2C")
    pid = semear_persona(conn, gid, dados=json.dumps({"perfil_basico": {"idade": 35}}))
    linha = _linha(conn, pid)
    assert linha["kind"] == "persona"
    assert linha["name"] == "Maria"
    assert (linha["group_id"], linha["group_label"]) == (gid, "Varejo B2C")
    assert linha["group_description"] == "um grupo"
    assert linha["tenant_id"] == "tenant-a"
    assert linha["traits"] == []


@pytest.mark.parametrize(
    "dados, esperado",
    [
        (
            {"demografia": {"idade": 41, "genero": "F",
                            "socioeconomico": {"ocupacao": "Médica"},
                            "localizacao": {"cidade": "Recife"}}},
            ("41", "F", "Médica", "Recife"),
        ),
        (
            {"identidade_completa": {"identity_core": {"demographics": {
                "idade": 29, "genero": "M",
                "socioeconomico": {"ocupacao": "Pedreiro"},
                "localizacao": {"cidade": "Natal"}}}}},
            ("29", "M", "Pedreiro", "Natal"),
        ),
        (
            {"perfil_basico": {"idade": 50, "genero": "F", "profissao": "Professora",
                               "cidade": "Belém"}},
            ("50", "F", "Professora", "Belém"),
        ),
    ],
    ids=["demografia", "identity_core", "perfil_basico"],
)
def test_demografia_sai_de_cada_fonte(conn, dados, esperado):
    pid = semear_persona(conn, semear_grupo(conn, "tenant-a"), dados=json.dumps(dados))
    linha = _linha(conn, pid)
    assert (linha["idade"], linha["genero"], linha["profissao"], linha["cidade"]) == esperado


@pytest.mark.parametrize("dados", ["{", "não é json", "[1, 2]", None])
def test_dados_invalido_nao_derruba_a_consulta(conn, dados):
    """R-3: sem `pg_input_is_valid`, o `'{'` faria o SELECT inteiro falhar."""
    gid = semear_grupo(conn, "tenant-a")
    pid = semear_persona(conn, gid, dados=dados)
    boa = semear_persona(conn, gid, nome="Boa", dados=json.dumps({"perfil_basico": {"idade": 20}}))
    linha = _linha(conn, pid)
    assert linha is not None
    assert (linha["idade"], linha["genero"], linha["profissao"], linha["cidade"]) == (None,) * 4
    assert _linha(conn, boa)["idade"] == "20"


def test_persona_sem_grupo_fica_de_fora(conn):
    """D-4: sem grupo não há tenant, e persona com tenant nulo pareceria acervo compartilhado."""
    pid = semear_persona(conn, None)
    assert _linha(conn, pid) is None


# ── Ciclo de migration ───────────────────────────────────────────────────────


def test_downgrade_remove_a_view_e_upgrade_a_recria(conn):
    """Desce para a revisão NOMEADA, nunca `-1` (lição de `test_pg_ai_crew_arquivamento_schema`)."""
    from alembic import command

    cfg = _alembic_cfg()
    command.downgrade(cfg, REVISAO_ANTERIOR)
    try:
        assert not _existe_view(conn)
    finally:
        command.upgrade(cfg, "head")
    assert _existe_view(conn)


def test_a_view_trava_a_remocao_de_coluna_lida_do_personas(conn):
    """R-2 medido: é ISSO que uma migration do personas encontraria."""
    from sqlalchemy.exc import DBAPIError

    with pytest.raises(DBAPIError, match="depend"):
        conn.execute(text("ALTER TABLE personas.personas DROP COLUMN grupo_id"))
