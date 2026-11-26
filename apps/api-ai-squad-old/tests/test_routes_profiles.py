"""`GET /squad/catalog/profiles` (spec `library-perfis-do-crew-data`, T7).

Sem banco: `CORPUS_SOURCE=files` lê o `crew_data/` real do checkout (22 agentes) e
`store_catalog.list_experts` (a vitrine, sempre banco-only, independente da flag) é
stubado — como `test_nao_vaza_llm.py` já faz para as demais rotas desta suíte.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import OperationalError

import config
import store_catalog


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")

    async def _vitrine_vazia():
        return []

    monkeypatch.setattr(store_catalog, "list_experts", _vitrine_vazia)

    import main
    return TestClient(main.app)


def test_lista_os_23_perfis_do_corpus_real(client):
    """Eram 22 até a troca da pasta pelo corpus do demo (T3): o 23º é o
    `especialista-de-setor-telecom`."""
    r = client.get("/squad/catalog/profiles")
    assert r.status_code == 200, r.text
    body = r.json()
    assert len(body) == 23
    ids = {p["id"] for p in body}
    assert "cliente-usuario" in ids
    assert "especialista-de-governanca-de-portfolio" not in ids, (
        "esse expert só existe no seed do mock — não pode aparecer na aba Perfis"
    )


def test_design_thinker_tem_onze_habilidades(client):
    body = client.get("/squad/catalog/profiles").json()
    dt = next(p for p in body if p["id"] == "design-thinker")
    assert len(dt["skills"]) == 11


def test_stakeholders_tem_sete_perfis(client):
    """Eram 6 até a troca da pasta (T3): o `especialista-de-setor-telecom` voltou e é
    stakeholder, como o de setor financeiro — os dois CONVIVEM, não se substituem."""
    body = client.get("/squad/catalog/profiles").json()
    stakeholders = {p["id"] for p in body if p["kind"] == "stakeholder"}
    assert stakeholders == {
        "cliente-usuario", "diretor-financeiro", "especialista-de-setor-financeiro",
        "especialista-de-setor-telecom",
        "lider-de-operacoes", "parceiro-comercial", "regulador-compliance",
    }


def test_corpus_indisponivel_devolve_503_sem_cair_no_seed(client, monkeypatch):
    """Fail-loud: banco fora não pode virar a lista de 48 experts do seed em silêncio."""
    import corpus_files

    def _explode():
        raise OperationalError("select 1", {}, Exception("conexão recusada"))

    monkeypatch.setattr(corpus_files, "list_agent_profiles", _explode)
    r = client.get("/squad/catalog/profiles")
    assert r.status_code == 503, r.text
    assert "especialista-de-governanca-de-portfolio" not in r.text
