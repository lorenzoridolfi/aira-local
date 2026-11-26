"""Fetchers de corpus que recebem a sessão — PREF-01, PREF-06.

Por que este teste existe sem banco: o ganho do prefetch (`engine/loader.load_run_bundle`)
depende de TODAS as leituras caberem numa sessão só. Se algum `fetch_*` abrir a sua
própria sessão por dentro, o bundle volta a ser N travessias e ninguém percebe — o
resultado continua correto, só lento. Aqui a sessão é falsa justamente para provar a
propriedade estrutural: quem abre sessão é o público, nunca o fetcher.

A tradução ORM→domínio contra o corpus REAL continua em `tests/test_pg_store_corpus.py`
(`-m pg`). Este arquivo não a duplica: usa linhas mínimas, só o suficiente para o
fetcher ter o que traduzir.
"""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

import db
import store_corpus
from models import (
    CrewAgentMethodORM,
    CrewAgentORM,
    CrewDossierORM,
    CrewDossierSliceORM,
    CrewMethodORM,
    CrewRecipeORM,
    CrewRecipePhaseORM,
    CrewRecipeRoleORM,
    CrewSquadManifestMemberORM,
    CrewSquadManifestORM,
    CrewVisualArtifactORM,
)


class FakeSession:
    """Sessão de mentira: `get` por (ORM, pk) e `execute` roteado pela entidade do
    SELECT. Conta os acessos para o teste afirmar que UMA sessão serviu a todos."""

    def __init__(self, *, rows: dict, listas: dict) -> None:
        self._rows = rows          # (ORM, pk) -> objeto
        self._listas = listas      # ORM -> [objetos]
        self.acessos = 0

    async def get(self, orm, pk):
        self.acessos += 1
        return self._rows.get((orm, pk))

    async def execute(self, stmt):
        self.acessos += 1
        entidade = stmt.column_descriptions[0]["entity"]
        linhas = self._listas.get(entidade, [])
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: list(linhas)))


@pytest.fixture
def sessao():
    """Uma sessão com um corpus mínimo: receita, agente, time, dossiê, método e
    artefato visual — os seis fetchers do bundle."""
    receita = SimpleNamespace(
        name="Workshop", backbone="diverge-converge",
        readout_template="library/visual-artifacts/readout.html",
    )
    fase = SimpleNamespace(
        phase_id="1", name="Enquadramento", primitive="frame-challenge",
        participants=json.dumps(["all"]), tasks=json.dumps({"orchestrator": "enquadre"}),
        rounds=None, artifact="00-briefing", variant=None, gate="framing",
    )
    papel = SimpleNamespace(role_id="strategist", archetype="expert", hint="lente de negócio")
    agente = SimpleNamespace(
        slug="estrategista", name="Estrategista", archetype="expert",
        description="lente de negócio", persona="Você é o estrategista.",
    )
    manifesto = SimpleNamespace(
        name="Time de Inovação", recipe_slug="ideation-workshop-v2", description="",
        language="pt-BR", orchestrator_title="Facilitador", synthesizer_agent="sintetizador",
        quality_gate_enabled=True, quality_gate_rubric="rubrica-inovacao",
        context=" contexto do domínio ", posture=json.dumps(["ser específico", " "]),
    )
    membro = SimpleNamespace(role="strategist", agent_slug="estrategista", dossier_slug="dossie-x")
    dossie = SimpleNamespace(index_body="  índice do dossiê  ")
    slice_ = SimpleNamespace(
        filename="mercado.md", body=" corpo da fatia ",
        sources=json.dumps(["IBGE", " "]),
    )
    metodo = SimpleNamespace(body="corpo da rubrica")
    artefato = SimpleNamespace(
        path="library/visual-artifacts/readout.html", html="<html>{{ titulo }}</html>",
        context_schema=json.dumps({"titulo": "exemplo"}), category="readout",
    )
    return FakeSession(
        rows={
            (CrewRecipeORM, "ideation-workshop-v2"): receita,
            (CrewAgentORM, "estrategista"): agente,
            (CrewSquadManifestORM, "time-inovacao"): manifesto,
            (CrewDossierORM, "dossie-x"): dossie,
            (CrewMethodORM, "rubrica-inovacao"): metodo,
            (CrewVisualArtifactORM, "library/visual-artifacts/readout.html"): artefato,
        },
        listas={
            CrewRecipePhaseORM: [fase],
            CrewRecipeRoleORM: [papel],
            CrewSquadManifestMemberORM: [membro],
            CrewDossierSliceORM: [slice_],
            CrewVisualArtifactORM: [artefato],
        },
    )


@pytest.fixture
def db_read_proibido(monkeypatch):
    """Qualquer `db.read` durante o teste é falha: o fetcher não pode abrir sessão."""

    async def _explode(_fn):
        raise AssertionError("um fetch_* abriu a própria sessão (db.read) — o bundle perde o ganho")

    monkeypatch.setattr(db, "read", _explode)


async def test_os_seis_fetchers_compartilham_uma_sessao(sessao, db_read_proibido):
    """A propriedade que o prefetch precisa: todos os fetchers numa sessão só."""
    receita = await store_corpus.fetch_recipe(sessao, "ideation-workshop-v2")
    agente = await store_corpus.fetch_agent(sessao, "estrategista")
    time = await store_corpus.fetch_squad(sessao, "time-inovacao")
    partes = await store_corpus.fetch_dossier_parts(sessao, "dossie-x")
    rubrica = await store_corpus.fetch_rubric(sessao, "rubrica-inovacao")
    visual = await store_corpus.fetch_visual_bundle(sessao, "library/visual-artifacts/readout.html")

    assert receita.name == "Workshop"
    assert agente.slug == "estrategista"
    assert time.name == "Time de Inovação"
    assert partes and partes[0].startswith("### INDEX.md")
    assert rubrica == "corpo da rubrica"
    assert visual is not None and visual.entry == "readout.html"
    assert sessao.acessos >= 6, "cada fetcher tem de ter usado a MESMA sessão recebida"


async def test_fetch_traduz_o_dominio_igual_ao_publico(sessao, db_read_proibido):
    """O fetcher devolve o modelo de domínio pronto (não a linha ORM): é isso que
    permite ao bundle guardar `Recipe`/`Squad` e ao runner não tocar em banco."""
    receita = await store_corpus.fetch_recipe(sessao, "ideation-workshop-v2")
    fase = receita.phases[0]
    assert isinstance(fase.participants, list) and fase.participants == ["all"]
    assert isinstance(fase.tasks, dict) and fase.tasks["orchestrator"] == "enquadre"
    assert fase.gate == "framing"
    assert receita.roles[0].id == "strategist"

    time = await store_corpus.fetch_squad(sessao, "time-inovacao")
    assert time.members[0].agent == "estrategista"
    assert time.members[0].dossier == "dossie-x"
    assert time.quality_gate is not None and time.quality_gate.rubric == "rubrica-inovacao"
    assert time.context == "contexto do domínio", "o strip do contexto tem de sobreviver"
    assert time.posture == ["ser específico"], "posture em branco é descartada"


async def test_slug_morto_levanta_no_fetcher(sessao, db_read_proibido):
    """Fail-loud continua sendo do fetcher — mudar de lugar não pode virar fail-soft."""
    for fn, entidade, slug in (
        (store_corpus.fetch_recipe, "receita", "receita-fantasma"),
        (store_corpus.fetch_agent, "agente", "agente-fantasma"),
        (store_corpus.fetch_squad, "time", "time-fantasma"),
        (store_corpus.fetch_dossier_parts, "dossiê", "dossie-fantasma"),
        (store_corpus.fetch_rubric, "método", "metodo-fantasma"),
    ):
        with pytest.raises(store_corpus.CorpusNotFound) as exc:
            await fn(sessao, slug)
        assert entidade in str(exc.value) and slug in str(exc.value)


async def test_rubrica_sem_slug_nao_toca_a_sessao(sessao, db_read_proibido):
    """Manifesto sem rubrica: None sem consulta (o verificador cai nas canônicas)."""
    antes = sessao.acessos
    assert await store_corpus.fetch_rubric(sessao, None) is None
    assert sessao.acessos == antes


async def test_template_ausente_devolve_none_e_nao_levanta(sessao, db_read_proibido):
    """Única degradação silenciosa da camada — preservada."""
    assert await store_corpus.fetch_visual_bundle(sessao, "library/nao-existe.html") is None


async def test_publico_abre_exatamente_uma_sessao(sessao, monkeypatch):
    """O `load_*` continua sendo quem abre sessão — uma por chamada, via `db.read`
    (que é onde mora o `asyncio.shield` que protege o pool)."""
    chamadas = []

    async def _read(fn):
        chamadas.append(fn)
        return await fn(sessao)

    monkeypatch.setattr(db, "read", _read)

    receita = await store_corpus.load_recipe("ideation-workshop-v2")
    assert receita.name == "Workshop"
    assert len(chamadas) == 1

    agente = await store_corpus.load_agent("estrategista")
    assert agente.name == "Estrategista"
    assert len(chamadas) == 2


async def test_load_rubric_sem_slug_nao_abre_sessao(monkeypatch):
    """`load_rubric(None)` não pode custar uma conexão do pool."""

    async def _explode(_fn):
        raise AssertionError("load_rubric(None) abriu sessão à toa")

    monkeypatch.setattr(db, "read", _explode)
    assert await store_corpus.load_rubric(None) is None


# ── Perfis da biblioteca (spec library-perfis-do-crew-data) ────────────────


@pytest.fixture
def sessao_perfis():
    """Três agentes e dois métodos vinculados a um deles.

    `FakeSession.execute` NÃO simula `ORDER BY` (devolve `_listas` na ordem de
    inserção) — é a mesma limitação que todo teste deste arquivo já contorna
    fornecendo listas de um item só. Aqui os dados entram JÁ na ordem que o
    `ORDER BY` do fetcher pediria (slug do agente; ordinal do vínculo), e o teste
    prova a TRADUÇÃO e o AGRUPAMENTO por agente — não o `ORDER BY` em si, que é SQL
    padrão e já usado identicamente em `fetch_recipe`/`fetch_squad`.
    """
    avaliador = SimpleNamespace(
        slug="avaliador-critico", name="Avaliador Crítico", archetype="evaluator",
        description="",
    )
    cliente_usuario = SimpleNamespace(
        slug="cliente-usuario", name="Cliente/Usuário", archetype="stakeholder",
        description="Representa quem usa o produto.",
    )
    design_thinker = SimpleNamespace(
        slug="design-thinker", name="Design Thinker", archetype="expert",
        description="Reenquadramento empático.",
    )
    vinculo_0 = SimpleNamespace(
        agent_slug="design-thinker", method_slug="frame-challenge",
        purpose="Reenquadrar o desafio.", modes=json.dumps(["opening"]), ordinal=0,
    )
    vinculo_1 = SimpleNamespace(
        agent_slug="design-thinker", method_slug="brainstorming",
        purpose="Gerar volume de ideias.", modes=json.dumps(["divergence"]), ordinal=1,
    )
    metodo_frame = SimpleNamespace(slug="frame-challenge", name="Reenquadrar o desafio")
    metodo_brainstorm = SimpleNamespace(slug="brainstorming", name="Brainstorming")

    return FakeSession(
        rows={},
        listas={
            CrewAgentORM: [avaliador, cliente_usuario, design_thinker],
            CrewAgentMethodORM: [vinculo_0, vinculo_1],
            CrewMethodORM: [metodo_frame, metodo_brainstorm],
        },
    )


async def test_fetch_agent_profiles_traduz_e_agrupa_por_agente(sessao_perfis, db_read_proibido):
    perfis = await store_corpus.fetch_agent_profiles(sessao_perfis)

    assert [p.slug for p in perfis] == ["avaliador-critico", "cliente-usuario", "design-thinker"]
    dt = next(p for p in perfis if p.slug == "design-thinker")
    assert [m.slug for m in dt.methods] == ["frame-challenge", "brainstorming"]
    assert dt.methods[0].name == "Reenquadrar o desafio"
    assert dt.methods[0].purpose == "Reenquadrar o desafio."
    assert dt.methods[0].modes == ["opening"]


async def test_fetch_agent_profiles_agente_sem_metodo_fica_vazio(sessao_perfis, db_read_proibido):
    perfis = await store_corpus.fetch_agent_profiles(sessao_perfis)
    cliente = next(p for p in perfis if p.slug == "cliente-usuario")
    assert cliente.methods == []


async def test_fetch_agent_profiles_nao_carrega_campo_sensivel(sessao_perfis, db_read_proibido):
    """`AgentProfile` não TEM `persona`/`model` — a prova aqui é que a tradução nem
    tenta ler esses atributos da linha ORM (que no banco real os teria)."""
    perfis = await store_corpus.fetch_agent_profiles(sessao_perfis)
    for p in perfis:
        assert not hasattr(p, "persona")
        assert not hasattr(p, "model")


async def test_vinculo_com_metodo_inexistente_e_omitido(db_read_proibido, caplog):
    orfao = SimpleNamespace(
        agent_slug="design-thinker", method_slug="metodo-fantasma",
        purpose="", modes="[]", ordinal=0,
    )
    agente = SimpleNamespace(
        slug="design-thinker", name="Design Thinker", archetype="expert", description="",
    )
    sessao = FakeSession(
        rows={},
        listas={CrewAgentORM: [agente], CrewAgentMethodORM: [orfao], CrewMethodORM: []},
    )
    perfis = await store_corpus.fetch_agent_profiles(sessao)
    assert perfis[0].methods == []


async def test_list_agent_profiles_abre_exatamente_uma_sessao(sessao_perfis, monkeypatch):
    chamadas = []

    async def _read(fn):
        chamadas.append(fn)
        return await fn(sessao_perfis)

    monkeypatch.setattr(db, "read", _read)
    perfis = await store_corpus.list_agent_profiles()
    assert len(perfis) == 3
    assert len(chamadas) == 1
