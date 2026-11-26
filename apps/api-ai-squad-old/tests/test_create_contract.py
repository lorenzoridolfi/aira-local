"""
Contrato de admissão do POST /squad/sessions, sem banco.

Estes casos são justamente os que a rota recusa ANTES de tocar o Postgres e o semáforo
de concorrência — testá-los sem `prepared_db` não é atalho, é a própria afirmação: um
pedido malformado não custa uma das (poucas) vagas simultâneas do serviço.
"""

import pytest
from fastapi.testclient import TestClient

import routes.sessions as sessions_route


@pytest.fixture(autouse=True)
def _corpus_offline(corpus_rotas_do_disco):
    """A existência de um time virou fato de BANCO. Este módulo afirma que um pedido
    malformado é recusado ANTES de custar uma vaga — para continuar provando isso sem
    Postgres, o corpus da rota vem do disco. O 404 pelo caminho real (tabela vazia,
    slug ausente) é provado em `test_pg_corpus_runtime.py`."""


@pytest.fixture
def client(identidade_de_teste):
    """TestClient SEM lifespan: nada de banco. Se algum destes casos passasse do
    portão de admissão, o teste falharia por erro de conexão — que é o sinal.

    ⚠ `identidade_de_teste` é o que mantém este arquivo medindo o que ele sempre mediu.
    MEDIDO (design §M-1, reconfirmado em `fastapi 0.140.2`): quando a dependency de tenant
    levanta 401, o FastAPI a resolve ANTES de validar o corpo — então os casos de 422 abaixo
    virariam 401 sem ela, e o contrato de admissão deixaria de ter cobertura.

    Nenhuma URL e nenhum corpo mudaram: o que mudou é o chamador ter identidade. O portão
    novo tem cobertura própria logo abaixo (`test_sem_identidade_*`) e em
    `test_routes_sessions_tenant.py`."""
    import main

    return TestClient(main.app)


@pytest.fixture
def client_sem_identidade():
    """O MESMO app, sem o override — para afirmar o portão que a fixture acima desliga."""
    import main

    return TestClient(main.app)


def _vagas() -> int:
    """Vagas livres no semáforo global de sessões simultâneas."""
    return sessions_route._session_gate._sem._value


# ── R1: `squad` obrigatório ──────────────────────────────────────────────────

def test_sem_squad_e_422(client):
    """Sem default, um POST sem `squad` não roda mais um time que ninguém escolheu —
    nem, por consequência, a receita daquele time."""
    r = client.post("/squad/sessions", json={"challenge": "um desafio real"})
    assert r.status_code == 422
    assert "squad" in r.text


def test_squad_inexistente_e_404(client):
    r = client.post(
        "/squad/sessions", json={"challenge": "x", "squad": "time-que-nao-existe-999"}
    )
    assert r.status_code == 404


def test_challenge_vazio_e_422(client):
    r = client.post(
        "/squad/sessions", json={"challenge": "   ", "squad": "innovation-crew-v3"}
    )
    assert r.status_code == 422


# ── DV-1: `hitl` continua opcional (exceção consciente) ──────────────────────

def test_hitl_ausente_nao_e_erro_de_contrato(client):
    """DV-1: manter o default de `hitl` foi decisão, para não quebrar a criação de
    sessões autônomas pela UI (que só envia o campo quando ligado). O pedido passa da
    validação de contrato — o que vem depois já depende de banco e não é o objeto
    deste teste."""
    r = client.post(
        "/squad/sessions", json={"challenge": "x", "squad": "nao-existe"}
    )
    # 404 (squad), não 422 (contrato): `hitl` ausente não invalidou o corpo.
    assert r.status_code == 404


# ── R4.1: o cliente NÃO escolhe modelo ───────────────────────────────────────
#
# Havia aqui a validação de `models` na admissão (422 por spec inválido, sem consumir
# vaga). O campo inteiro foi REMOVIDO do contrato: além de revelar a config, dava ao
# cliente o poder de escolher qual LLM rodaria — e o próprio 200 × 422 daquela validação
# era um oráculo da config, mesmo sem nenhum campo de resposta citar provider ou modelo.

def test_models_no_corpo_e_rejeitado(client):
    """`extra="forbid"`: um cliente que ainda mande `models` recebe 422, em vez de ter o
    override descartado em silêncio — e ninguém reintroduz a escolha por acidente."""
    r = client.post(
        "/squad/sessions",
        json={
            "challenge": "x",
            "squad": "innovation-crew-v3",
            "models": {"geral": "gemini:pro"},
        },
    )
    assert r.status_code == 422
    assert "models" in r.text


def test_models_rejeitado_nao_consome_vaga(client):
    """A rejeição acontece na validação do corpo, antes do `try_acquire()` — o teto de
    sessões simultâneas é global e não pode ser queimado por pedido malformado."""
    antes = _vagas()
    for _ in range(3):
        client.post(
            "/squad/sessions",
            json={
                "challenge": "x",
                "squad": "innovation-crew-v3",
                "models": {"synth": "provider-inexistente:m"},
            },
        )
    assert _vagas() == antes


def test_erros_de_contrato_nao_consomem_vaga(client):
    antes = _vagas()
    client.post("/squad/sessions", json={"challenge": "x"})                      # sem squad
    client.post("/squad/sessions", json={"challenge": " ", "squad": "innovation-crew-v3"})
    client.post("/squad/sessions", json={"challenge": "x", "squad": "nao-existe"})
    assert _vagas() == antes


# ── O portão de identidade vem ANTES do contrato ─────────────────────────────
# Caso NOVO, e ele existe por causa de uma medição: com a dependency de tenant, os três
# pedidos abaixo — que este arquivo afirma como 422/422/404 — respondem 401 quando não há
# identidade. É a razão de todos os casos acima precisarem da fixture, e a prova de que o
# portão realmente cobre o `POST /sessions`.

@pytest.mark.parametrize(
    "corpo",
    [
        {"challenge": "um desafio real"},                                   # seria 422
        {"challenge": "   ", "squad": "innovation-crew-v3"},                # seria 422
        {"challenge": "x", "squad": "time-que-nao-existe-999"},             # seria 404
    ],
    ids=["sem-squad", "challenge-vazio", "squad-inexistente"],
)
def test_sem_identidade_o_401_vence_o_contrato(client_sem_identidade, corpo):
    r = client_sem_identidade.post("/squad/sessions", json=corpo)

    assert r.status_code == 401
    assert "x-user-sub" in r.json()["detail"]


def test_sem_identidade_tambem_nao_consome_vaga(client_sem_identidade):
    """O 401 sai antes do semáforo, como o 422 e o 404 já saíam. Sem isto, a porta aberta do
    ALB viraria um jeito de esgotar as vagas do motor sem nem estar autenticado."""
    antes = _vagas()
    client_sem_identidade.post("/squad/sessions", json={"challenge": "x", "squad": "innovation-crew-v3"})
    assert _vagas() == antes


# ── R4.3: o par efetivo é resolvido na admissão ──────────────────────────────

def test_modelo_efetivo_e_sempre_o_configurado_pelo_operador():
    """Registro de auditoria da sessão. Sem override no contrato, só existe uma fonte:
    a config. (Este dado NÃO sai na resposta de `GET /sessions/{id}` — ver
    `test_nao_vaza_llm.py`.)"""
    import config

    efetivo = sessions_route._effective_models()
    assert efetivo["geral"] == f"{config.LLM_PROVIDER}:{config.active_model()}"
    assert efetivo["synth"] == f"{config.SYNTH_PROVIDER}:{config.SYNTH_MODEL}"
