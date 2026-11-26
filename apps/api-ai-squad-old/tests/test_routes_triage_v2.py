"""POST /squad/triage/suggest/v2 — o processo do Dispatcher (guardrail), sem banco e
sem rede.

`TestClient` sem lifespan; catálogo (`triage_catalog.build_catalog`) e provider
(`get_llm_provider`) são dublados — se algum caminho tocasse o Postgres, o teste
falharia por conexão. Espelha `tests/test_routes_triage.py`, mas para os TRÊS shapes
do guardrail em vez do ranking.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import routes.triage_v2 as triage_v2_route
from triage_catalog import TriageTeam

_CATALOGO = [
    TriageTeam(
        squad_id="squad-innovation-v3",
        engine_slug="innovation-crew-v3",
        name="Sprint de conceito",
        mission="Gera e testa conceitos novos",
        recipe="innovation-v3",
    ),
    TriageTeam(
        squad_id="squad-crisis-risk",
        engine_slug="comite-de-crise-risco",
        name="Cenários de risco",
        mission="Antecipa cenários de risco",
        recipe="comite-de-crise-risco",
    ),
]


class _FakeProvider:
    def __init__(self, choices, *, raise_exc: Exception | None = None):
        self._choices = choices
        self._raise = raise_exc
        self.system = None
        self.user = None
        self.calls = 0

    def structured(self, system, user, response_model, **kwargs):
        self.calls += 1
        self.system, self.user = system, user
        if self._raise is not None:
            raise self._raise
        return response_model.model_validate(
            {"candidates": [{"team": t, "reason": r} for t, r in self._choices]}
        )


@pytest.fixture
def client(identidade_de_teste):
    """⚠ `identidade_de_teste` é NOVO aqui: a rota passou a exigir `x-user-sub`
    (coleta de consumo de LLM — o custo da triagem tem de ter dono). A fixture troca a
    dependency por uma constante, o que adequa este arquivo sem editar uma única URL ou
    corpo: o que mudou foi o chamador ter identidade, não o que estes testes afirmam.

    O 401 sem identidade tem cobertura própria em `test_llm_usage_triagem.py`, com o
    `Depends` REAL no caminho."""
    import main

    c = TestClient(main.app)
    c.tenant = identidade_de_teste  # o tenant que a rota vai enxergar
    return c


@pytest.fixture
def wire(monkeypatch):
    """Instala catálogo + provider. Devolve o provider para inspeção."""

    def _wire(choices=(), catalog=_CATALOGO, catalog_exc=None):
        async def _build_catalog():
            if catalog_exc is not None:
                raise catalog_exc
            return list(catalog)

        provider = _FakeProvider(list(choices))
        monkeypatch.setattr(triage_v2_route.triage_catalog, "build_catalog", _build_catalog)
        monkeypatch.setattr(triage_v2_route, "get_llm_provider", lambda: provider)
        return provider

    return _wire


@pytest.fixture
def wire_llm_falha(monkeypatch):
    def _wire(exc, catalog=_CATALOGO):
        async def _build_catalog():
            return list(catalog)

        provider = _FakeProvider((), raise_exc=exc)
        monkeypatch.setattr(triage_v2_route.triage_catalog, "build_catalog", _build_catalog)
        monkeypatch.setattr(triage_v2_route, "get_llm_provider", lambda: provider)
        return provider

    return _wire


def _post(client, **body):
    return client.post("/squad/triage/suggest/v2", json={"challenge": "reduzir churn", **body})


# ── Os três shapes do guardrail ──────────────────────────────────────────────


def test_um_candidato_devolve_selected(client, wire):
    wire([("innovation-crew-v3", "cabe uma rodada de conceitos")])
    r = _post(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == {
        "selected": {
            "squadId": "squad-innovation-v3",
            "engineSlug": "innovation-crew-v3",
            "name": "Sprint de conceito",
        }
    }


def test_dois_candidatos_devolvem_options_sem_selected(client, wire):
    wire(
        [
            ("innovation-crew-v3", "razão 1"),
            ("comite-de-crise-risco", "razão 2"),
        ]
    )
    r = _post(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert "selected" not in body
    assert len(body["options"]) == 2
    assert body["prompt"].startswith("O desafio proposto combina com mais de um time")


def test_zero_candidatos_devolve_catalogo_inteiro(client, wire):
    wire([])
    r = _post(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert "selected" not in body
    assert len(body["options"]) == len(_CATALOGO)
    assert body["prompt"].startswith("Nenhum time parece combinar")


def test_somente_ids_alucinados_cai_no_catalogo_inteiro_nao_em_erro(client, wire):
    wire([("time-inventado", "alucinado")])
    r = _post(client)
    assert r.status_code == 200, r.text
    assert len(r.json()["options"]) == len(_CATALOGO)


# ── Contrato ─────────────────────────────────────────────────────────────────


def test_challenge_vazio_e_422(client, wire):
    wire([("innovation-crew-v3", "ok")])
    r = client.post("/squad/triage/suggest/v2", json={"challenge": "   "})
    assert r.status_code == 422


def test_limit_e_rejeitado(client, wire):
    """A v2 não aceita `limit`: truncar candidatos reintroduz o servidor elegendo
    vencedor — o guardrail decide quantos candidatos há, não um parâmetro do cliente."""
    wire([("innovation-crew-v3", "ok")])
    r = _post(client, limit=2)
    assert r.status_code == 422


# ── Fail-loud ────────────────────────────────────────────────────────────────


def test_catalogo_vazio_e_502_sem_chamar_a_llm(client, wire):
    provider = wire([("innovation-crew-v3", "ok")], catalog=[])
    r = _post(client)
    assert r.status_code == 502
    assert "executável" in r.json()["detail"]
    assert provider.calls == 0


def test_banco_fora_e_503(client, wire):
    from sqlalchemy.exc import OperationalError

    wire(catalog_exc=OperationalError("select 1", {}, Exception("conn")))
    r = _post(client)
    assert r.status_code == 503


def test_llm_fora_e_502(client, wire_llm_falha):
    wire_llm_falha(RuntimeError("provider indisponível"))
    r = _post(client)
    assert r.status_code == 502
    assert "sugerir times" in r.json()["detail"]


# ── Não vazar a LLM do backend ───────────────────────────────────────────────


def test_resposta_nao_revela_provider_nem_modelo_nos_tres_shapes(client, wire):
    for choices in ([("innovation-crew-v3", "ok")], [], [("time-inventado", "x")]):
        wire(choices)
        r = _post(client)
        assert r.status_code == 200, r.text
        corpo = r.text.lower()
        for pista in ("model", "provider", "stub", "azure", "openai", "groq", "ollama", "anthropic"):
            assert pista not in corpo, f"resposta da triagem v2 vaza {pista!r}"


def test_erro_de_llm_nao_vaza_a_causa_para_o_cliente(client, wire_llm_falha):
    wire_llm_falha(
        RuntimeError("azure endpoint https://aira.openai.azure.com deployment gpt-5.4")
    )
    r = _post(client)
    assert r.status_code == 502
    corpo = r.text.lower()
    assert "azure" not in corpo
    assert "gpt-5.4" not in corpo
    assert "openai.azure.com" not in corpo


# ── Prompt ───────────────────────────────────────────────────────────────────


def test_prompt_lista_o_catalogo_e_o_guardrail_esta_no_system(client, wire):
    provider = wire([("innovation-crew-v3", "ok")])
    assert _post(client).status_code == 200
    for team in _CATALOGO:
        assert team.engine_slug in provider.user
        assert team.mission in provider.user
    assert "nunca escolha um vencedor sozinho" in provider.user


# ── Log distingue lista vazia de ids descartados ─────────────────────────────


def test_log_distingue_lista_vazia_de_ids_descartados(client, wire, caplog):
    with caplog.at_level("WARNING"):
        wire([])
        assert _post(client).status_code == 200
    assert any("nenhum time" in r.message.lower() for r in caplog.records)

    caplog.clear()
    with caplog.at_level("WARNING"):
        wire([("time-inventado-1", "a"), ("time-inventado-2", "b")])
        assert _post(client).status_code == 200
    assert any("descartad" in r.message.lower() for r in caplog.records)
