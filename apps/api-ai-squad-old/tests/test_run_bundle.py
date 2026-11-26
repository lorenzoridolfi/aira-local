"""`loader.load_run_bundle` — a travessia única (PREF-01, PREF-02, PREF-06).

O que este arquivo prova é ORQUESTRAÇÃO, não SQL: que as leituras que o worker fazia
uma a uma cabem em **um** `db_call` sobre **uma** sessão, e que a semântica de erro de
cada uma sobreviveu à mudança de lugar. As consultas em si já têm dono
(`tests/test_store_corpus_fetchers.py` e os `-m pg`), então aqui os fetchers são
substituídos por espiões — é o único jeito de afirmar "todos receberam a MESMA sessão".

⚠ Dois comportamentos de hoje que a mudança NÃO pode inverter, e que têm teste próprio:
  · membro com agente/dossiê morto → LEVANTA (fail-loud, o time está fora de sincronia);
  · `synthesizer` morto → NÃO levanta (fail-soft: a fase cai no orquestrador). Eram
    caminhos diferentes no runner e continuam diferentes aqui.
"""

from __future__ import annotations

import asyncio

import pytest

import config
import db
import store
import store_corpus
from engine import loader
from engine.models import (
    Agent,
    PhaseArtifact,
    QualityGate,
    Recipe,
    RecipePhase,
    SessionResult,
    Squad,
    SquadMemberBinding,
    VisualBundle,
)
from store_corpus import CorpusNotFound

SESSAO = object()  # a "sessão de banco": identidade é tudo o que o teste precisa


def _squad(**over) -> Squad:
    base = dict(
        name="Time de Inovação",
        recipe="ideation-workshop-v2",
        members=[
            SquadMemberBinding(role="strategist", agent="estrategista", dossier="dossie-x"),
            SquadMemberBinding(role="critic", agent="critico", dossier=None),
        ],
        synthesizer="sintetizador",
        quality_gate=QualityGate(enabled=True, rubric="rubrica-inovacao"),
    )
    base.update(over)
    return Squad(**base)


def _recipe(**over) -> Recipe:
    base = dict(
        name="Workshop",
        phases=[RecipePhase(id="1", name="Enquadramento", primitive="frame-challenge")],
        readout_template="library/visual-artifacts/readout.html",
    )
    base.update(over)
    return Recipe(**base)


@pytest.fixture
def espioes(monkeypatch):
    """Substitui a ponte e os fetchers. Devolve o registro do que foi chamado."""
    reg = {
        "db_call": 0,
        "read": 0,
        "sessoes": [],          # a sessão que cada fetcher recebeu
        "chamados": [],         # nome de cada fetcher, na ordem
        "squad": _squad(),
        "recipe": _recipe(),
        "agentes_mortos": set(),
        "dossies_mortos": set(),
        "visual": VisualBundle(templates={"readout.html": "<p></p>"}, context_schema={}, entry="readout.html"),
        "sessao_previa": None,
        "ajustes": {},
    }

    async def _read(fn):
        reg["read"] += 1
        return await fn(SESSAO)

    def _db_call(coro):
        reg["db_call"] += 1
        return asyncio.run(coro)

    def _registra(nome, s):
        reg["chamados"].append(nome)
        reg["sessoes"].append(s)

    async def _fetch_squad(s, slug):
        _registra("squad", s)
        return reg["squad"]

    async def _fetch_recipe(s, slug):
        _registra("recipe", s)
        return reg["recipe"]

    async def _fetch_agent(s, slug):
        _registra(f"agent:{slug}", s)
        if slug in reg["agentes_mortos"]:
            raise CorpusNotFound("agente", slug)
        return Agent(slug=slug, name=slug.capitalize(), persona=f"persona de {slug}")

    async def _fetch_dossier_parts(s, slug):
        _registra(f"dossier:{slug}", s)
        if slug in reg["dossies_mortos"]:
            raise CorpusNotFound("dossiê", slug)
        return ["### INDEX.md\níndice", "### fatia.md\ncorpo da fatia"]

    async def _fetch_rubric(s, slug):
        _registra(f"rubric:{slug}", s)
        return "corpo da rubrica" if slug else None

    async def _fetch_visual_bundle(s, path):
        _registra(f"visual:{path}", s)
        return reg["visual"]

    async def _fetch_session(s, sid):
        _registra("session", s)
        return reg["sessao_previa"]

    async def _fetch_adjustments(s, sid):
        _registra("adjustments", s)
        return reg["ajustes"]

    monkeypatch.setattr(db, "read", _read)
    monkeypatch.setattr(db, "db_call", _db_call)
    monkeypatch.setattr(store_corpus, "fetch_squad", _fetch_squad)
    monkeypatch.setattr(store_corpus, "fetch_recipe", _fetch_recipe)
    monkeypatch.setattr(store_corpus, "fetch_agent", _fetch_agent)
    monkeypatch.setattr(store_corpus, "fetch_dossier_parts", _fetch_dossier_parts)
    monkeypatch.setattr(store_corpus, "fetch_rubric", _fetch_rubric)
    monkeypatch.setattr(store_corpus, "fetch_visual_bundle", _fetch_visual_bundle)
    monkeypatch.setattr(store, "fetch_session", _fetch_session)
    monkeypatch.setattr(store, "fetch_adjustments", _fetch_adjustments)
    return reg


# ── A propriedade central ───────────────────────────────────────────────────


def test_uma_travessia_e_uma_sessao_para_a_run_inteira(espioes):
    """O número que a spec promete: 1. Antes eram de 8 a 14, conforme o time."""
    loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)

    assert espioes["db_call"] == 1, "o worker atravessa a ponte UMA vez por run"
    assert espioes["read"] == 1, "e abre UMA sessão de banco"
    assert len(set(id(s) for s in espioes["sessoes"])) == 1, (
        "todos os fetchers têm de ter recebido a MESMA sessão"
    )
    assert espioes["sessoes"][0] is SESSAO


def test_carrega_tudo_que_a_run_consome(espioes):
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)

    assert b.squad.name == "Time de Inovação"
    assert b.recipe.name == "Workshop"
    # membros + synthesizer
    assert set(b.agents) == {"estrategista", "critico", "sintetizador"}
    # dossiê chaveado pelo AGENTE (é assim que o runner o procura), não pelo slug do dossiê
    assert set(b.dossiers) == {"estrategista"}
    assert "índice" in b.dossiers["estrategista"]
    assert b.rubric == "corpo da rubrica"
    assert b.visual is espioes["visual"]


def test_agente_repetido_no_manifesto_carrega_uma_vez_so(espioes):
    """O mesmo agente em dois papéis (`panelist` ×3 é comum) não pode virar N consultas."""
    espioes["squad"] = _squad(
        members=[
            SquadMemberBinding(role="a", agent="estrategista"),
            SquadMemberBinding(role="b", agent="estrategista"),
        ],
        synthesizer="estrategista",
    )
    loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)

    assert espioes["chamados"].count("agent:estrategista") == 1


# ── Retomada ────────────────────────────────────────────────────────────────


def test_run_nova_nao_consulta_sessao_nenhuma(espioes):
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)

    assert b.done_artifacts == []
    assert b.adjustments == {}
    assert "session" not in espioes["chamados"]
    assert "adjustments" not in espioes["chamados"]


def test_retomada_traz_artefatos_e_ajustes_no_mesmo_bundle(espioes):
    art = PhaseArtifact(phase_id="1", name="Enquadramento", primitive="frame-challenge", text="t")
    espioes["sessao_previa"] = SessionResult(
        session_id="ab12", squad="Time", recipe="r", challenge="d", artifacts=[art]
    )
    espioes["ajustes"] = {"1": "ajuste do facilitador"}

    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=True)

    assert [a.phase_id for a in b.done_artifacts] == ["1"]
    assert b.adjustments == {"1": "ajuste do facilitador"}
    assert espioes["db_call"] == 1, "a retomada continua sendo UMA travessia"


def test_retomada_de_sessao_sumida_nao_quebra(espioes):
    espioes["sessao_previa"] = None
    b = loader.load_run_bundle("time-inovacao", sid="fantasma", resume=True)
    assert b.done_artifacts == []


# ── Fail-loud × fail-soft ───────────────────────────────────────────────────


def test_agente_de_membro_morto_levanta(espioes):
    espioes["agentes_mortos"] = {"critico"}
    with pytest.raises(CorpusNotFound):
        loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)


def test_dossie_morto_levanta(espioes):
    espioes["dossies_mortos"] = {"dossie-x"}
    with pytest.raises(CorpusNotFound):
        loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)


def test_synthesizer_morto_NAO_levanta(espioes):
    """Fail-soft de hoje (`runner` engolia com warning e caía no orquestrador). Se isto
    virar fail-loud, um manifesto com synthesizer desatualizado deixa de rodar — e ele
    nem sempre é usado: só as fases que o bindam."""
    espioes["agentes_mortos"] = {"sintetizador"}
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)
    assert "sintetizador" not in b.agents
    assert set(b.agents) == {"estrategista", "critico"}


def test_manifesto_sem_quality_gate_nao_busca_rubrica(espioes):
    espioes["squad"] = _squad(quality_gate=None)
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)
    assert b.rubric is None


def test_receita_sem_template_nao_busca_artefato_visual(espioes):
    espioes["recipe"] = _recipe(readout_template=None)
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)
    assert b.visual is None
    assert not [c for c in espioes["chamados"] if c.startswith("visual:")]


def test_template_ausente_no_corpus_degrada_para_none(espioes):
    """Única degradação silenciosa da camada: o entregável cai no fallback markdown em
    vez de matar uma sessão que já gastou dezenas de chamadas de LLM."""
    espioes["visual"] = None
    b = loader.load_run_bundle("time-inovacao", sid="ab12", resume=False)
    assert b.visual is None


# ── Política de corte do dossiê (é do MOTOR, não do corpus) ─────────────────


def test_cap_dossier_corta_por_parte_e_no_total(monkeypatch):
    # ⚠ Não conte letras no texto inteiro: o marcador de truncamento é prosa em PT-BR e
    # contém quase todas elas ("…caber na janela do modelo"). Afirme sobre o TRECHO.
    monkeypatch.setattr(config, "DOSSIER_FILE_MAX_CHARS", 10)
    monkeypatch.setattr(config, "DOSSIER_MAX_CHARS", 10_000)
    texto = loader.cap_dossier(["a" * 50, "b" * 50])
    assert texto.startswith("a" * 10)
    assert "a" * 11 not in texto, "cada parte é capada em DOSSIER_FILE_MAX_CHARS"
    assert "b" * 11 not in texto, "a segunda parte também"
    assert "…dossiê truncado" in texto

    monkeypatch.setattr(config, "DOSSIER_FILE_MAX_CHARS", 10_000)
    monkeypatch.setattr(config, "DOSSIER_MAX_CHARS", 12)
    total = loader.cap_dossier(["c" * 50, "d" * 50])
    assert total.startswith("c" * 12)
    assert "c" * 13 not in total, "o total é capado em DOSSIER_MAX_CHARS"
    assert "dd" not in total, "com o total estourado, a segunda parte nem aparece"


def test_cap_dossier_preserva_texto_curto(monkeypatch):
    monkeypatch.setattr(config, "DOSSIER_FILE_MAX_CHARS", 10_000)
    monkeypatch.setattr(config, "DOSSIER_MAX_CHARS", 10_000)
    assert loader.cap_dossier(["parte A", "parte B"]) == "parte A\n\nparte B"
