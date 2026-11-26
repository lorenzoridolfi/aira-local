"""Nenhuma rota pode revelar ao cliente qual LLM roda no backend.

Regra do produto, não preferência de estilo: `/squad/*` é publicado pelo ALB **sem auth**
(regra de prioridade 10 desvia do gateway), então "qual fornecedor e qual modelo" seria
reconhecimento entregue de graça — que provider atacar, que modelo tentar manipular por
prompt, e quando a config muda.

Onde o dado vazava antes destes testes existirem:
  · `GET /health` (e `/squad/health`) devolvia `{"provider": "...", "model": "..."}`
  · `GET /squad/sessions/{id}` devolvia `models_effective`
  · `POST /squad/triage/suggest` devolvia `model` (coberto em test_routes_triage.py)
  · o 422 de `models` inválido ecoava a exceção de `build_provider`

Sem banco: usa `TestClient` sem lifespan e substitui o store onde precisa.
"""

import pytest
from fastapi.testclient import TestClient

import config
import routes.sessions as sessions_route
import routes.triage_v2 as triage_v2_route
import store_catalog
import store_corpus
from corpus_contract import AgentProfile
from engine.models import QualityGate, Squad, SquadMemberBinding
from triage_catalog import TriageTeam

# Marcas que denunciam a config de LLM num corpo de resposta.
PISTAS = ("provider", "stub", "azure", "openai", "groq", "ollama", "anthropic", "gpt-")

_CATALOGO_V2 = [
    TriageTeam(
        squad_id="squad-innovation-v3",
        engine_slug="opportunity-committee",
        name="Sprint de conceito",
        mission="Gera e testa conceitos novos",
        recipe="opportunity-committee",
    ),
    TriageTeam(
        squad_id="squad-crisis-risk",
        engine_slug="simulacao-de-impactos",
        name="Cenários de risco",
        mission="Antecipa cenários de risco",
        recipe="simulacao-de-impactos",
    ),
]


class _FakeProviderV2:
    def __init__(self, choices=(), *, raise_exc: Exception | None = None):
        self._choices = choices
        self._raise = raise_exc

    def structured(self, system, user, response_model, **kwargs):
        if self._raise is not None:
            raise self._raise
        return response_model.model_validate(
            {"candidates": [{"team": t, "reason": r} for t, r in self._choices]}
        )


@pytest.fixture(params=["db", "files"], ids=["corpus-db", "corpus-files"])
def client(request, monkeypatch, identidade_de_teste):
    """Cada teste roda nas DUAS origens do corpus.

    A regra "nunca expor a LLM ao cliente" é do produto, não de um caminho de código: a
    origem do corpus mudou de onde vêm `Agent`/`Squad`, e `crew_agents.model` está a um
    `.model_dump()` de distância em qualquer uma delas. Cobrir só a origem ativa na suíte
    deixaria a outra sem rede — e é a outra que alguém liga num ambiente às pressas,
    quando a ingestão falhou.

    `identidade_de_teste`: as rotas de sessão passaram a exigir identidade, e o que estes
    casos afirmam é o PAYLOAD (nada de provider/modelo no corpo), não o portão. Sem a
    fixture eles mediriam 401 e a regra de vazamento ficaria sem rede — que é exatamente o
    contrário do propósito deste arquivo.
    """
    monkeypatch.setattr(config, "CORPUS_SOURCE", request.param)
    import main

    return TestClient(main.app)


def test_health_nao_expoe_provider_nem_modelo(client):
    for path in ("/health", "/squad/health"):
        r = client.get(path)
        assert r.status_code == 200, path
        assert r.json() == {"status": "ok"}, f"{path} voltou a expor config de LLM"


def test_get_session_nao_expoe_models_effective(client, monkeypatch):
    """O campo continua PERSISTIDO (auditoria), mas não sai na resposta."""
    from engine.models import SessionResult

    sessao = SessionResult(
        session_id="sess-1",
        squad="opportunity-committee",
        recipe="opportunity-committee",
        challenge="reduzir churn",
        status="done",
        models_effective={"geral": "azure:gpt-5.4", "synth": "azure:gpt-5.4"},
    )

    async def _get_session(_sid, _tenant):
        return sessao

    monkeypatch.setattr(sessions_route.store, "get_session", _get_session)

    r = client.get("/squad/sessions/sess-1")
    assert r.status_code == 200, r.text
    assert "models_effective" not in r.json()
    corpo = r.text.lower()
    assert "azure" not in corpo
    assert "gpt-5.4" not in corpo
    # O que a sessão É continua saindo — a exclusão é cirúrgica.
    assert r.json()["squad"] == "opportunity-committee"


def test_escolher_modelo_e_rejeitado_sem_revelar_a_config(client):
    """O campo `models` saiu do contrato: o cliente não escolhe mais a LLM.

    `extra="forbid"` garante 422 em vez de descarte em silêncio, e a resposta ecoa
    apenas o que o PRÓPRIO cliente mandou — nada da config do serviço. Sem isso, a
    validação antiga (`build_provider` na admissão) era um oráculo: bastava comparar
    200 × 422 para mapear qual provider está configurado atrás."""
    r = client.post(
        "/squad/sessions",
        json={
            "challenge": "um desafio real",
            "squad": "opportunity-committee",
            "models": {"geral": "provider-que-nao-existe:modelo-x"},
        },
    )
    assert r.status_code == 422, r.text
    corpo = r.text
    assert "models" in corpo  # o campo foi recusado por nome
    assert "CREW_" not in corpo
    assert "API_KEY" not in corpo
    for pista in ("azure", "groq", "ollama", "anthropic", "gpt-"):
        assert pista not in corpo.lower(), f"422 de contrato vaza {pista!r}"


def test_rota_de_catalogo_de_modelos_nao_existe(client):
    """`GET /squad/models` publicava providers e modelos configurados."""
    assert client.get("/squad/models").status_code == 404


# ── Perfis da biblioteca (spec library-perfis-do-crew-data) ─────────────────
#
# Diferente das pistas por substring do resto do arquivo (`PISTAS`): "haiku" não
# aparece na lista de pistas e não seria pego por ela. A defesa aqui é ESTRUTURAL —
# nenhuma chave sensível pode existir em NENHUM nível do JSON, venha o corpus de
# qual origem vier.

_CAMPOS_SENSIVEIS = {"model", "persona", "sourcePath", "contentHash"}


# O manifesto de time carrega, além do que já está acima, o TEXTO que vira prompt do
# orquestrador (`context`, `posture`) e a configuração do verificador. Nenhum deles pode
# sair na rota da biblioteca — ver `catalog_squads.py`.
_CAMPOS_SENSIVEIS_MANIFESTO = _CAMPOS_SENSIVEIS | {
    "context", "posture", "qualityGate", "quality_gate", "language", "synthesizer", "dossier",
}


def _achar_campo_sensivel(obj, caminho: str = "$", campos=_CAMPOS_SENSIVEIS) -> str | None:
    """Varre recursivamente dicts/listas por qualquer chave sensível. Devolve o
    caminho da primeira ocorrência, ou None se o payload está limpo."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in campos:
                return f"{caminho}.{k}"
            achado = _achar_campo_sensivel(v, f"{caminho}.{k}", campos)
            if achado:
                return achado
    elif isinstance(obj, list):
        for i, item in enumerate(obj):
            achado = _achar_campo_sensivel(item, f"{caminho}[{i}]", campos)
            if achado:
                return achado
    return None


def test_checker_estrutural_pega_vazamento_deliberado():
    """Prova que `_achar_campo_sensivel` REALMENTE falha diante de um vazamento —
    sem isto, o teste abaixo passar poderia significar checker fraco, não payload
    limpo. `model` injetado dentro de `skills[0]`, não só no topo: o vazamento real
    seria por aí (`crew_agents.model` não tem relação com o nível do agente)."""
    vazando = [{"id": "x", "skills": [{"id": "y", "purpose": "ok", "model": "anthropic:claude-5"}]}]
    assert _achar_campo_sensivel(vazando) == "$[0].skills[0].model"

    limpo = [{"id": "x", "skills": [{"id": "y", "purpose": "ok"}]}]
    assert _achar_campo_sensivel(limpo) is None


def test_perfis_da_biblioteca_nao_vazam_llm(client, monkeypatch):
    """Roda nas DUAS origens (fixture `client`, parametrizada `db`/`files`). A vitrine
    (`store_catalog`, banco-only independente da flag) é sempre stubada para não exigir
    Postgres real; em modo `db` o corpus também é — em `files`, lê o `crew_data/` real
    do disco, exercitando o caminho de verdade."""

    async def _vitrine_vazia():
        return []

    monkeypatch.setattr(store_catalog, "list_experts", _vitrine_vazia)

    async def _corpus_stub():
        return [
            AgentProfile(
                slug="agente-teste", name="Agente Teste", archetype="expert",
                description="descrição segura",
            )
        ]

    monkeypatch.setattr(store_corpus, "list_agent_profiles", _corpus_stub)

    r = client.get("/squad/catalog/profiles")
    assert r.status_code == 200, r.text
    achado = _achar_campo_sensivel(r.json())
    assert achado is None, f"vazamento estrutural em {achado}: {r.text}"


def test_squads_da_biblioteca_nao_vazam_llm_nem_prompt(client, monkeypatch):
    """Roda nas DUAS origens. Em `files` o corpus REAL do disco atravessa a composição —
    e os manifestos de verdade têm `context` e `posture` preenchidos, que é exatamente o
    material que não pode sair. Em `db`, o stub abaixo cumpre o mesmo papel.

    Duas asserções, porque uma só não basta: a estrutural pega a CHAVE vazada; a de texto
    pega o mesmo conteúdo republicado sob outro nome (`mission`, por exemplo)."""

    async def _vitrine_vazia(_status="live"):
        return []

    async def _sem_doador(_id):
        return None

    monkeypatch.setattr(store_catalog, "list_squads", _vitrine_vazia)
    monkeypatch.setattr(store_catalog, "get_expert", _sem_doador)

    async def _catalogo_stub():
        return [{"slug": "time-teste", "name": "Time Teste", "recipe": "receita-teste",
                 "description": "missão segura"}]

    async def _manifesto_stub(_slug):
        return Squad(
            name="Time Teste",
            recipe="receita-teste",
            description="missão segura",
            orchestrator_title="Facilitador",
            members=[SquadMemberBinding(role="critic", agent="agente-teste")],
            synthesizer="agente-teste",
            quality_gate=QualityGate(enabled=True, rubric="readout-workshop"),
            context="MARCADOR-DE-CONTEXTO-DO-STUB",
            posture=["MARCADOR-DE-POSTURA-DO-STUB"],
        )

    async def _perfis_stub():
        return [AgentProfile(slug="agente-teste", name="Agente Teste", archetype="expert",
                             description="descrição segura")]

    monkeypatch.setattr(store_corpus, "list_squads", _catalogo_stub)
    monkeypatch.setattr(store_corpus, "load_squad", _manifesto_stub)
    monkeypatch.setattr(store_corpus, "list_agent_profiles", _perfis_stub)

    r = client.get("/squad/catalog/library-squads")
    assert r.status_code == 200, r.text

    achado = _achar_campo_sensivel(r.json(), campos=_CAMPOS_SENSIVEIS_MANIFESTO)
    assert achado is None, f"vazamento estrutural em {achado}: {r.text}"

    # Marcadores de conteúdo: o do stub cobre a origem `db`; a frase abaixo é a `posture`
    # real de `crew_data/squads/opportunity-committee.yaml` e cobre a origem `files`.
    for marcador in ("MARCADOR-DE-CONTEXTO-DO-STUB", "MARCADOR-DE-POSTURA-DO-STUB",
                     "anuncie o modo no início de cada fase"):
        assert marcador not in r.text, f"texto de prompt vazou na resposta: {marcador}"


def test_checker_do_manifesto_pega_vazamento_deliberado():
    """Mesma prova de mutação do checker de cima, para o conjunto ampliado: sem ela, o
    teste acima passar poderia significar checker fraco, não payload limpo."""
    vazando = {"squads": [{"id": "x", "context": "vira system prompt"}]}
    assert _achar_campo_sensivel(vazando, campos=_CAMPOS_SENSIVEIS_MANIFESTO) == "$.squads[0].context"
    assert _achar_campo_sensivel(vazando) is None  # o conjunto ANTIGO não pegaria


# ── Triagem v2 — os três shapes do guardrail + os dois 502 ──────────────────


def _wire_v2(monkeypatch, choices=(), *, raise_exc=None):
    async def _build_catalog():
        return list(_CATALOGO_V2)

    monkeypatch.setattr(triage_v2_route.triage_catalog, "build_catalog", _build_catalog)
    monkeypatch.setattr(
        triage_v2_route, "get_llm_provider", lambda: _FakeProviderV2(choices, raise_exc=raise_exc)
    )


def _assert_corpo_limpo(r):
    corpo = r.text.lower()
    for pista in PISTAS:
        assert pista not in corpo, f"triagem v2 vaza {pista!r}: {r.text}"


def test_triagem_v2_selected_nao_vaza_llm(client, monkeypatch):
    _wire_v2(monkeypatch, [("opportunity-committee", "ok")])
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn"})
    assert r.status_code == 200, r.text
    _assert_corpo_limpo(r)


def test_triagem_v2_options_ambiguo_nao_vaza_llm(client, monkeypatch):
    _wire_v2(monkeypatch, [("opportunity-committee", "a"), ("simulacao-de-impactos", "b")])
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn"})
    assert r.status_code == 200, r.text
    _assert_corpo_limpo(r)


def test_triagem_v2_catalogo_inteiro_nao_vaza_llm(client, monkeypatch):
    _wire_v2(monkeypatch, [])
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn"})
    assert r.status_code == 200, r.text
    _assert_corpo_limpo(r)


def test_triagem_v2_502_de_llm_nao_vaza_causa(client, monkeypatch):
    _wire_v2(
        monkeypatch,
        raise_exc=RuntimeError("azure endpoint https://aira.openai.azure.com deployment gpt-5.4"),
    )
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn"})
    assert r.status_code == 502
    corpo = r.text.lower()
    assert "azure" not in corpo
    assert "gpt-5.4" not in corpo
    assert "openai.azure.com" not in corpo


def test_triagem_v2_502_catalogo_vazio_nao_vaza_llm(client, monkeypatch):
    async def _catalogo_vazio():
        return []

    monkeypatch.setattr(triage_v2_route.triage_catalog, "build_catalog", _catalogo_vazio)
    monkeypatch.setattr(triage_v2_route, "get_llm_provider", lambda: _FakeProviderV2())
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn"})
    assert r.status_code == 502
    _assert_corpo_limpo(r)


# ── Progresso da sessão (plan/progress) ─────────────────────────────────────
# Superfície NOVA: o roteiro e as transições de fase passaram a viajar pelo SSE no lugar
# dos fragmentos de texto. É o tipo de payload que ganha campo "útil" sem ninguém pensar
# duas vezes — e ele sai pela mesma rota sem auth de todo o resto.


def _plano_e_progresso():
    """Roda o motor com corpus de arquivo e stub, capturando o que sairia no stream."""
    from corpus_files import run_bundle_from_files
    from engine.runner import CrewRunner
    from llm.provider import StubProvider

    planos, progressos = [], []
    CrewRunner(provider=StubProvider(), synth_provider=StubProvider(), max_workers=2).run(
        bundle=run_bundle_from_files("opportunity-committee"),
        challenge="Reduzir desperdício",
        session_id="vaza-1",
        on_plan=planos.append,
        on_progress=progressos.append,
    )
    return planos, progressos


def test_plan_e_progress_nao_vazam_identidade_de_llm(corpus_do_disco):
    planos, progressos = _plano_e_progresso()
    assert planos and progressos, "o motor tem de ter narrado alguma coisa"

    corpo = repr(planos + progressos).lower()
    for pista in PISTAS:
        assert pista not in corpo, f"o progresso da sessão vaza {pista!r}"


def test_o_progresso_so_carrega_os_campos_do_contrato(corpus_do_disco):
    """Lista fechada em vez de lista de proibidos: campo novo com nome inocente
    ('engine', 'backend', 'deployment') passaria na varredura de pistas acima."""
    planos, progressos = _plano_e_progresso()

    assert set(planos[0]) == {"session_id", "total", "phases"}
    assert set(planos[0]["phases"][0]) == {"phase_id", "name", "index", "status"}
    for p in progressos:
        assert set(p) <= {"phase_id", "name", "index", "total", "status", "elapsed_s", "activity"}, (
            f"campo fora do contrato no progresso: {set(p)}"
        )


# ── v3: CRUD do acervo `ai_crew` ─────────────────────────────────────────────
#
# O SQL de `ai_crew/leitura.py` não seleciona `model` nem `quality_gate_judge_model`. Este
# teste pina a SEGUNDA barreira: mesmo que alguém acrescente a coluna ao SELECT, o modelo
# de resposta da ficha não a devolve (o contrato da v3 não tem esses campos).

_V3_ADMIN = {"x-user-sub": "9c3f0b2e-0000-4000-8000-0000000000a1", "x-app-roles": "mjv-admin"}

_FICHAS_V3 = {
    "agents": {
        "slug": "analista", "name": "Analista", "archetype": "expert",
        "model": "gpt-4o-secreto", "methods": [], "dossiers": [],
    },
    "squads": {
        "slug": "comite", "name": "Comitê", "quality_gate_judge_model": "claude-juiz-secreto",
        "roles": [], "phases": [], "members": [],
    },
}


@pytest.mark.parametrize("rota", sorted(_FICHAS_V3))
def test_ficha_da_v3_nao_devolve_modelo_mesmo_se_o_select_o_trouxer(rota, monkeypatch):
    from datetime import datetime, timezone

    import main
    import v3.routes._crud as crud
    from ai_crew import leitura

    ficha = {**_FICHAS_V3[rota], "version": 1, "status": "published",
             "updated_at": datetime(2026, 9, 25, tzinfo=timezone.utc), "published_at": None}

    async def _ler(fn):
        return fn(None)

    monkeypatch.setattr(crud, "_ler", _ler)
    monkeypatch.setattr(leitura, "ficha", lambda _s, _e, _slug: dict(ficha))

    r = TestClient(main.app).get(f"/squad/v3/{rota}/{ficha['slug']}", headers=_V3_ADMIN)

    assert r.status_code == 200, r.text
    assert "secreto" not in r.text
    assert "model" not in r.json() and "quality_gate_judge_model" not in r.json()
