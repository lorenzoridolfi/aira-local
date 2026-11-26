"""POST /squad/triage/suggest — sugestão de times pela LLM, sem banco e sem rede.

O catálogo (`store_catalog.list_squads`) e o provider (`get_llm_provider`) são
substituídos: o objeto do teste é a REGRA da rota, não a persistência nem o modelo.
`TestClient` sem lifespan — se algum caminho tocasse o Postgres, o teste falharia por
conexão, que é o sinal.

O caso central é o da alucinação: a rota confia no CATÁLOGO, não no texto do modelo.
"""

import pytest
from fastapi.testclient import TestClient

import routes.triage as triage_route

_SQUADS = [
    {
        "id": "squad-innovation-v3",
        "name": "Sprint de conceito",
        "mission": "Gera e testa conceitos novos",
        "keywords": ["ideação", "conceito"],
        "status": "live",
        "engineSlug": "innovation-crew-v3",
    },
    {
        "id": "squad-opportunity-committee",
        "name": "Ranking de oportunidades",
        "mission": "Prioriza oportunidades de negócio",
        "keywords": ["oportunidade", "priorização"],
        "status": "live",
        "engineSlug": "opportunity-committee",
    },
    {
        "id": "squad-crisis-risk",
        "name": "Cenários de risco",
        "mission": "Antecipa cenários de risco",
        "keywords": ["risco", "crise"],
        "status": "live",
        "engineSlug": "comite-de-crise-risco",
    },
    # Sem engineSlug: está no catálogo mas NÃO roda no motor — fora do universo.
    {
        "id": "squad-sem-motor",
        "name": "Time de vitrine",
        "mission": "Só aparece na feira",
        "keywords": ["vitrine"],
        "status": "live",
        "engineSlug": None,
    },
]


class _FakeProvider:
    """Devolve escolhas fixas e guarda os prompts recebidos."""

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
            {"choices": [{"squad_id": sid, "rationale": r} for sid, r in self._choices]}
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

    def _wire(choices=(), squads=_SQUADS, raise_exc=None, catalog_exc=None):
        async def _list_squads(status="live"):
            if catalog_exc is not None:
                raise catalog_exc
            return [q for q in squads if status == "all" or q["status"] == status]

        provider = _FakeProvider(list(choices), raise_exc=raise_exc)
        monkeypatch.setattr(triage_route.store_catalog, "list_squads", _list_squads)
        monkeypatch.setattr(triage_route, "get_llm_provider", lambda: provider)
        return provider

    return _wire


def _post(client, **body):
    return client.post("/squad/triage/suggest", json={"challenge": "reduzir churn", **body})


# ── Caminho feliz ────────────────────────────────────────────────────────────


def test_200_ordem_preservada_e_dados_do_catalogo(client, wire):
    wire(
        [
            ("squad-crisis-risk", "o desafio é de exposição a risco"),
            ("squad-innovation-v3", "cabe uma rodada de conceitos"),
        ]
    )
    r = _post(client)
    assert r.status_code == 200, r.text
    body = r.json()
    assert [s["squadId"] for s in body["suggestions"]] == [
        "squad-crisis-risk",
        "squad-innovation-v3",
    ]
    # engineSlug e name vêm do catálogo, não do texto do modelo.
    assert body["suggestions"][0]["engineSlug"] == "comite-de-crise-risco"
    assert body["suggestions"][0]["name"] == "Cenários de risco"
    assert body["suggestions"][0]["rationale"] == "o desafio é de exposição a risco"


def test_limit_corta_a_lista(client, wire):
    wire(
        [
            ("squad-crisis-risk", "a"),
            ("squad-innovation-v3", "b"),
            ("squad-opportunity-committee", "c"),
        ]
    )
    r = _post(client, limit=2)
    assert r.status_code == 200, r.text
    assert len(r.json()["suggestions"]) == 2


def test_menos_itens_que_o_limite_nao_completa(client, wire):
    """A rota NÃO preenche a lista com times que a LLM não escolheu."""
    wire([("squad-innovation-v3", "só este serve")])
    r = _post(client, limit=3)
    assert r.status_code == 200, r.text
    assert len(r.json()["suggestions"]) == 1


# ── Alucinação e ruído do modelo ─────────────────────────────────────────────


def test_id_inexistente_e_descartado_mantendo_os_validos(client, wire):
    wire([("time-que-nao-existe", "inventado"), ("squad-innovation-v3", "válido")])
    r = _post(client)
    assert r.status_code == 200, r.text
    assert [s["squadId"] for s in r.json()["suggestions"]] == ["squad-innovation-v3"]


def test_so_id_inexistente_e_502(client, wire):
    wire([("time-que-nao-existe", "inventado")])
    r = _post(client)
    assert r.status_code == 502
    assert "válido" in r.json()["detail"]


def test_id_repetido_e_deduplicado_na_primeira_posicao(client, wire):
    wire(
        [
            ("squad-innovation-v3", "primeira"),
            ("squad-innovation-v3", "segunda"),
            ("squad-crisis-risk", "outra"),
        ]
    )
    r = _post(client)
    assert r.status_code == 200, r.text
    s = r.json()["suggestions"]
    assert [x["squadId"] for x in s] == ["squad-innovation-v3", "squad-crisis-risk"]
    assert s[0]["rationale"] == "primeira"


def test_time_sem_engine_slug_nao_e_candidato(client, wire):
    """Sugerir um time sem receita no motor produziria um card que o Executar não
    consegue acionar."""
    provider = wire([("squad-innovation-v3", "ok")])
    r = _post(client)
    assert r.status_code == 200, r.text
    assert "squad-sem-motor" not in provider.user


# ── Fail-loud ────────────────────────────────────────────────────────────────


def test_catalogo_sem_time_executavel_e_502_sem_chamar_a_llm(client, wire):
    provider = wire([("squad-innovation-v3", "ok")], squads=[_SQUADS[3]])
    r = _post(client)
    assert r.status_code == 502
    assert "executável" in r.json()["detail"]
    assert provider.calls == 0  # não gasta LLM num problema de catálogo


def test_banco_fora_e_503(client, wire):
    from sqlalchemy.exc import OperationalError

    wire(catalog_exc=OperationalError("select 1", {}, Exception("conn")))
    r = _post(client)
    assert r.status_code == 503


def test_llm_fora_e_502(client, wire):
    wire(raise_exc=RuntimeError("provider indisponível"))
    r = _post(client)
    assert r.status_code == 502
    assert "sugerir times" in r.json()["detail"]


# ── Não vazar a LLM do backend ───────────────────────────────────────────────


def test_resposta_nao_revela_provider_nem_modelo(client, wire):
    """REGRA PRIMORDIAL: o cliente não pode descobrir qual LLM roda atrás. `/squad/*` é
    publicado pelo ALB sem auth, então "qual fornecedor" seria informação de ataque."""
    wire([("squad-innovation-v3", "ok")])
    r = _post(client)
    assert r.status_code == 200, r.text
    corpo = r.text.lower()
    for pista in ("model", "provider", "stub", "azure", "openai", "groq", "ollama", "anthropic"):
        assert pista not in corpo, f"resposta da triagem vaza {pista!r}"


def test_erro_de_llm_nao_vaza_a_causa_para_o_cliente(client, wire):
    """Exceção de provider costuma trazer endpoint/deployment/modelo no texto. O detalhe
    do 502 é fixo; a causa vai para o log do servidor."""
    wire(raise_exc=RuntimeError("azure endpoint https://aira.openai.azure.com deployment gpt-5.4"))
    r = _post(client)
    assert r.status_code == 502
    corpo = r.text.lower()
    assert "azure" not in corpo
    assert "gpt-5.4" not in corpo
    assert "openai.azure.com" not in corpo


# ── Contrato ─────────────────────────────────────────────────────────────────


def test_challenge_vazio_e_422(client, wire):
    wire([("squad-innovation-v3", "ok")])
    r = client.post("/squad/triage/suggest", json={"challenge": "   "})
    assert r.status_code == 422


@pytest.mark.parametrize("limit", [0, 9])
def test_limit_fora_do_intervalo_e_422(client, wire, limit):
    wire([("squad-innovation-v3", "ok")])
    r = _post(client, limit=limit)
    assert r.status_code == 422


# ── Prompt ───────────────────────────────────────────────────────────────────


def test_prompt_lista_todos_os_candidatos_e_nenhum_campo_de_membro(client, wire):
    provider = wire([("squad-innovation-v3", "ok")])
    assert _post(client).status_code == 200
    for q in _SQUADS[:3]:
        assert q["id"] in provider.user
        assert q["name"] in provider.user
        assert q["mission"] in provider.user
    assert "members" not in provider.user
    assert "knowledgeIds" not in provider.user
    # A regra dura contra id inventado tem de estar no system prompt.
    assert "Nunca invente um id" in provider.system
