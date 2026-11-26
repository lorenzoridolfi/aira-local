"""Regressão: a triagem v1 e as duas rotas GET que também consomem
`store_catalog.list_squads`/`corpus_source.list_squads` continuam respondendo como
antes da v2 (TRIAGE2-15, TRIAGE2-18) — a v2 é só leitura nova, nenhum shape de store
existente mudou.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import routes.catalog as catalog_route
import routes.squads as squads_route
import routes.triage as triage_route

_HUB_SQUAD = {
    "id": "squad-innovation-v3",
    "name": "Sprint de conceito",
    "mission": "Gera e testa conceitos novos",
    "status": "live",
    "leadId": "expert-1",
    "leadTitle": "Líder",
    "keywords": ["ideação"],
    "members": [{"expertId": "expert-1", "skillIds": []}],
    "engineSlug": "innovation-crew-v3",
}

_CORPUS_SQUAD = {
    "slug": "innovation-crew-v3",
    "name": "Innovation Crew",
    "recipe": "innovation-v3",
    "description": "Ideação de conceitos",
}


@pytest.fixture
def client(identidade_de_teste):
    """⚠ `identidade_de_teste` é NOVO aqui: `POST /squad/triage/suggest` passou a exigir
    `x-user-sub` (coleta de consumo de LLM — o custo da triagem tem de ter dono). As duas
    rotas GET deste arquivo não exigem identidade; a fixture é inofensiva para elas.

    O que este arquivo afirma segue sendo o SHAPE das respostas, não o portão. O 401 tem
    cobertura própria em `test_llm_usage_triagem.py`, com o `Depends` real no caminho."""
    import main

    c = TestClient(main.app)
    c.tenant = identidade_de_teste
    return c


# ── v1 continua respondendo o shape de ranking ───────────────────────────────


class _FakeProviderV1:
    def __init__(self, choices):
        self._choices = choices

    def structured(self, system, user, response_model, **kwargs):
        return response_model.model_validate(
            {"choices": [{"squad_id": sid, "rationale": r} for sid, r in self._choices]}
        )


def test_v1_suggest_continua_respondendo_suggestions(client, monkeypatch):
    async def _list_squads(status="live"):
        return [_HUB_SQUAD]

    monkeypatch.setattr(triage_route.store_catalog, "list_squads", _list_squads)
    monkeypatch.setattr(
        triage_route, "get_llm_provider", lambda: _FakeProviderV1([("squad-innovation-v3", "ok")])
    )
    r = client.post("/squad/triage/suggest", json={"challenge": "reduzir churn"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body.keys()) == {"suggestions"}
    assert body["suggestions"][0] == {
        "squadId": "squad-innovation-v3",
        "engineSlug": "innovation-crew-v3",
        "name": "Sprint de conceito",
        "rationale": "ok",
    }


def test_v1_suggest_continua_aceitando_limit(client, monkeypatch):
    async def _list_squads(status="live"):
        return [_HUB_SQUAD]

    monkeypatch.setattr(triage_route.store_catalog, "list_squads", _list_squads)
    monkeypatch.setattr(
        triage_route, "get_llm_provider", lambda: _FakeProviderV1([("squad-innovation-v3", "ok")])
    )
    r = client.post("/squad/triage/suggest", json={"challenge": "x", "limit": 1})
    assert r.status_code == 200, r.text


# ── GETs que compartilham as mesmas funções de leitura ───────────────────────


def test_get_catalog_squads_continua_com_as_mesmas_chaves(client, monkeypatch):
    async def _list_squads(status="live"):
        return [_HUB_SQUAD]

    monkeypatch.setattr(catalog_route.store_catalog, "list_squads", _list_squads)
    r = client.get("/squad/catalog/squads")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body == [_HUB_SQUAD]


def test_get_squads_continua_com_as_mesmas_chaves(client, monkeypatch):
    async def _list_squads():
        return [_CORPUS_SQUAD]

    monkeypatch.setattr(squads_route.corpus_source, "list_squads", _list_squads)
    r = client.get("/squad/squads")
    assert r.status_code == 200, r.text
    assert r.json() == [_CORPUS_SQUAD]
