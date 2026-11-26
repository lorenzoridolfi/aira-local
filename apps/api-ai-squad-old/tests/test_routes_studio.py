"""A BORDA do `PUT /squad/studio/squads/{slug}`: o que é recusado antes do banco.

Sem Postgres de propósito. Todo caso aqui tem de ser rejeitado ANTES de qualquer acesso
ao banco — se algum passasse do portão, o teste falharia por erro de conexão, que é
exatamente o sinal desejado.

O dublê entra por `dependency_overrides[tenant.get_user_directory]`, e não por um override
de `get_resolved_tenant_id`: assim a dependency REAL roda, e o que se troca é só a fonte
de `public.*`. Trocar a dependency desligaria justamente o portão que este arquivo mede.

⚠ `x-tenant-id` é obrigatório desde `squad-sessoes-tenant-real-do-token`: o tenant do
chamador vem do CLAIM propagado pelo gateway, não de um SELECT em `public.users`. Um
request só com `x-user-sub` é 401 — e é essa exigência que derruba os 15 testes de
`test_llm_usage_triagem.py` na develop, que ainda mandam só o sub.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import tenant

SUB, TENANT = "sub-do-autor", "cliente-a"
H = {"x-user-sub": SUB, "x-tenant-id": TENANT}

CAMINHO = "/squad/studio/squads/squad-novo"

CORPO_VALIDO = {
    "name": "Comitê de precificação",
    "recipe_slug": "squad-novo-receita",
    "objective_decision": "Entrar ou não no mercado B2B?",
}


class _DiretorioFalso:
    """O caminho MJV do `UserDirectory`, sem banco."""

    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


@pytest.fixture
def client():
    import main

    main.app.dependency_overrides[tenant.get_user_directory] = lambda: _DiretorioFalso()
    try:
        yield TestClient(main.app)
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)


def test_sem_identidade_e_401(client):
    """É este 401 que fecha a entrada direta pelo ALB, que publica /squad/* sem auth."""
    r = client.put(CAMINHO, json=CORPO_VALIDO)

    assert r.status_code == 401, r.text


def test_sem_tenant_e_401(client):
    r = client.put(CAMINHO, json=CORPO_VALIDO, headers={"x-user-sub": SUB})

    assert r.status_code == 401, r.text


def test_corpo_invalido_sem_identidade_ainda_e_401(client):
    """O portão vem ANTES da forma — a dependency resolve antes da validação do corpo.

    Não é regressão nem descuido: é o mesmo comportamento medido nas rotas de sessão.
    Um corpo vazio SEM header responde 401, não 422.
    """
    r = client.put(CAMINHO, json={})

    assert r.status_code == 401, r.text


def test_nome_vazio_e_422(client):
    """O squad em branco do Estúdio nasce com `name: ""` — gravá-lo produziria uma linha
    que nenhuma lista consegue mostrar."""
    r = client.put(CAMINHO, json={**CORPO_VALIDO, "name": "   "}, headers=H)

    assert r.status_code == 422, r.text
    assert "nome" in r.text


def test_sem_receita_e_422(client):
    corpo = {k: v for k, v in CORPO_VALIDO.items() if k != "recipe_slug"}

    r = client.put(CAMINHO, json=corpo, headers=H)

    assert r.status_code == 422, r.text


@pytest.mark.parametrize("campo", ["tenant_id", "created_by", "origin", "source_path"])
def test_o_cliente_nao_escolhe_o_proprio_dono(client, campo):
    """Estes quatro são carimbados pelo SERVIDOR.

    Aceitá-los do corpo é o defeito que fez persona nascer no tenant `0000` e levou 11
    dias para aparecer. `extra="forbid"` transforma a tentativa em 422 em vez de deixá-la
    passar despercebida.
    """
    r = client.put(CAMINHO, json={**CORPO_VALIDO, campo: "invadido"}, headers=H)

    assert r.status_code == 422, r.text


@pytest.mark.parametrize(
    "campo",
    ["orchestratorRights", "briefing", "rationale", "deliverableTabs", "validationState"],
)
def test_campo_de_rascunho_local_do_estudio_e_recusado(client, campo):
    """O Estúdio tem uma dúzia de campos que ele mesmo chama de "rascunho local" e que não
    têm coluna. Recusar alto é melhor do que gravar metade em silêncio — e é este teste
    que obriga o cliente a filtrá-los antes de mandar.
    """
    r = client.put(CAMINHO, json={**CORPO_VALIDO, campo: "qualquer coisa"}, headers=H)

    assert r.status_code == 422, r.text


def test_a_rota_esta_registrada_sob_o_prefixo_do_servico():
    """O ALB e o gateway preservam `/squad` íntegro; a rota tem de existir COM o prefixo.

    Uma porta registrada fora do prefixo responderia 404 em produção e 200 no teste — foi
    assim que o Estúdio foi ao ar sem as rotas do `/canvas/studio/*` em setembro.
    """
    import main

    # Pelo OpenAPI, e não por `app.routes`: desde o FastAPI 0.140 o `include_router`
    # guarda um `_IncludedRouter` que não achata as sub-rotas. O OpenAPI é, além disso, a
    # superfície que o cliente de fato enxerga.
    caminhos = main.app.openapi()["paths"]

    assert "/squad/studio/squads/{slug}" in caminhos
    assert "put" in caminhos["/squad/studio/squads/{slug}"]
