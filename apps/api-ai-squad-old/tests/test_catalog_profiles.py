"""Composição dos perfis da biblioteca (spec `library-perfis-do-crew-data`, T6).

`corpus_source` e `store_catalog` são monkeypatchados — este módulo testa a MISTURA,
não as duas fontes (já cobertas em `test_store_corpus_fetchers.py`, `test_corpus_files.py`
e `test_store_catalog.py`).
"""

from __future__ import annotations

import pytest
from sqlalchemy.exc import OperationalError

import catalog_profiles
import config
import corpus_source
import store_catalog
from corpus_contract import AgentProfile, AgentProfileMethod

DESIGN_THINKER = AgentProfile(
    slug="design-thinker",
    name="Design Thinker",
    archetype="expert",
    description="Reenquadramento empático.",
    methods=[
        AgentProfileMethod(slug="frame-challenge", name="frame-challenge", purpose="Reenquadrar."),
        AgentProfileMethod(slug="brainstorming", name="brainstorming", purpose="Gerar ideias."),
    ],
)
CLIENTE_USUARIO = AgentProfile(
    slug="cliente-usuario",
    name="Cliente/Usuário",
    archetype="stakeholder",
    description="Representa quem usa o produto.",
    methods=[],
)

VITRINE_DESIGN_THINKER = {
    "id": "design-thinker",
    "name": "Design Thinker",
    "role": "Reenquadramento empático e conceitos centrados no humano",
    "description": "descrição do seed (não usada — o corpus manda aqui)",
    "traits": ["Empatia", "Reenquadre", "Conceitos"],
    "sexo": "Feminino",
    "idade": 34,
    "tone": "violet",
    "avatarUrl": "/assets/experts-aira-squad/webp/avatars/design-thinker-avatar.webp",
    "skills": [],
}


@pytest.fixture(autouse=True)
def _corpus_source_stub(monkeypatch):
    async def _profiles():
        return [DESIGN_THINKER, CLIENTE_USUARIO]

    monkeypatch.setattr(corpus_source, "list_agent_profiles", _profiles)


def _stub_vitrine(monkeypatch, experts):
    async def _list_experts():
        return experts

    monkeypatch.setattr(store_catalog, "list_experts", _list_experts)


async def test_agente_com_vitrine_usa_campos_de_apresentacao_dela(monkeypatch):
    _stub_vitrine(monkeypatch, [VITRINE_DESIGN_THINKER])
    perfis = await catalog_profiles.list_profiles()
    dt = next(p for p in perfis if p["id"] == "design-thinker")

    assert dt["name"] == "Design Thinker"
    assert dt["description"] == "Reenquadramento empático.", "descrição vem do CORPUS, não do seed"
    assert dt["role"] == "Reenquadramento empático e conceitos centrados no humano"
    assert dt["traits"] == ["Empatia", "Reenquadre", "Conceitos"]
    assert dt["avatarUrl"].endswith("design-thinker-avatar.webp")
    assert dt["sexo"] == "Feminino"
    assert dt["tone"] == "violet"
    assert dt["kind"] == "expert"
    assert dt["archetype"] == "expert"
    assert [s["id"] for s in dt["skills"]] == ["frame-challenge", "brainstorming"]
    assert dt["skills"][0]["icon"] == "reframe"


async def test_agente_sem_vitrine_cai_no_fallback_e_nao_quebra(monkeypatch):
    """`cliente-usuario` não existe no seed — o pior caso: sem vitrine, sem método."""
    _stub_vitrine(monkeypatch, [VITRINE_DESIGN_THINKER])  # vitrine existe, mas não tem este slug
    perfis = await catalog_profiles.list_profiles()
    cliente = next(p for p in perfis if p["id"] == "cliente-usuario")

    assert "avatarUrl" not in cliente
    assert "group" not in cliente
    assert cliente["role"] == "Stakeholder", "sem vitrine, role cai no rótulo do arquétipo"
    assert cliente["role"] != "", "SkillView faz .toLowerCase() nisso — nunca pode ser vazio"
    assert cliente["traits"] == []
    assert cliente["kind"] == "stakeholder"
    assert cliente["skills"] == []
    assert cliente["sexo"] in ("Feminino", "Masculino")
    assert isinstance(cliente["idade"], int)
    assert cliente["tone"] in ("blue", "violet", "teal", "amber", "indigo", "rose")


async def test_fallback_e_deterministico_por_slug(monkeypatch):
    """O hash de sexo/tone não pode variar entre chamadas — senão o avatar de
    fallback trocaria de cara a cada refresh da página."""
    _stub_vitrine(monkeypatch, [])
    primeira = await catalog_profiles.list_profiles()
    segunda = await catalog_profiles.list_profiles()
    a = next(p for p in primeira if p["id"] == "cliente-usuario")
    b = next(p for p in segunda if p["id"] == "cliente-usuario")
    assert (a["sexo"], a["tone"]) == (b["sexo"], b["tone"])


@pytest.mark.parametrize(
    "archetype, kind_esperado",
    [
        ("expert", "expert"),
        ("thinking-lens", "expert"),
        ("stakeholder", "stakeholder"),
        ("evaluator", "expert"),
        ("synthesizer", "expert"),
    ],
)
async def test_kind_deriva_do_archetype(monkeypatch, archetype, kind_esperado):
    perfil = AgentProfile(slug="x", name="X", archetype=archetype, description="")

    async def _profiles():
        return [perfil]

    monkeypatch.setattr(corpus_source, "list_agent_profiles", _profiles)
    _stub_vitrine(monkeypatch, [])
    perfis = await catalog_profiles.list_profiles()
    assert perfis[0]["kind"] == kind_esperado
    assert perfis[0]["archetype"] == archetype


async def test_archetype_desconhecido_vira_expert_e_nao_quebra(monkeypatch, caplog):
    perfil = AgentProfile.model_construct(
        slug="x", name="X", archetype="arquetipo-novo", description="", methods=[]
    )

    async def _profiles():
        return [perfil]

    monkeypatch.setattr(corpus_source, "list_agent_profiles", _profiles)
    _stub_vitrine(monkeypatch, [])
    with caplog.at_level("WARNING"):
        perfis = await catalog_profiles.list_profiles()
    assert perfis[0]["kind"] == "expert"
    assert perfis[0]["archetype"] == "expert"
    assert any("arquetipo-novo" in r.message for r in caplog.records)


async def test_modo_files_nao_consulta_a_vitrine(monkeypatch):
    """Em `files` a vitrine não é consultada — nem para tentar.

    O dublê LEVANTA se chamado: a versão anterior deste teste derrubava a conexão e
    verificava que a rota sobrevivia, o que passava igual com o serviço tentando o banco a
    cada request. O que se prova aqui é que a chamada não acontece.

    Sem vitrine, `role` cai no rótulo do arquétipo (nunca vazio — o front monta prosa com
    ele) e o avatar no DiceBear determinístico."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")

    async def _nao_deveria_ser_chamada():
        raise AssertionError("a vitrine foi consultada em CREW_CORPUS_SOURCE=files")

    monkeypatch.setattr(store_catalog, "list_experts", _nao_deveria_ser_chamada)
    perfis = await catalog_profiles.list_profiles()

    assert len(perfis) == 2
    for p in perfis:
        assert "avatarUrl" not in p
        assert p["traits"] == []
        assert p["role"], "role nunca pode sair vazio"
    assert next(p for p in perfis if p["id"] == "design-thinker")["role"] == "Especialista"


async def test_vitrine_fora_do_ar_em_modo_db_propaga(monkeypatch):
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")

    async def _explode():
        raise OperationalError("select 1", {}, Exception("conexão recusada"))

    monkeypatch.setattr(store_catalog, "list_experts", _explode)
    with pytest.raises(OperationalError):
        await catalog_profiles.list_profiles()


async def test_nenhum_perfil_carrega_campo_sensivel(monkeypatch):
    _stub_vitrine(monkeypatch, [])
    perfis = await catalog_profiles.list_profiles()
    for p in perfis:
        for campo in ("persona", "model", "sourcePath", "contentHash"):
            assert campo not in p
