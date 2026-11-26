"""O `PUT /squad/studio/squads/{slug}` chegando ao banco.

A borda (401/422) está em `test_routes_studio.py`, sem Postgres. Aqui é o que só o banco
prova: que a linha aparece em `ai_crew`, com o dono certo, e que salvar de novo não
empilha versão.

⚠ O `TestClient` NÃO roda o lifespan (é instanciado fora do `with`), então o engine do
`db.py` não é o do lifespan — ele é criado sob demanda a partir da URL resolvida. É por
isso que a fixture aponta a `AI_SQUAD_TEST_DB` antes de importar `main`.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text

import tenant
from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

S = AI_CREW_SCHEMA
SUB, TENANT = "sub-do-autor", "cliente-a"
OUTRO_SUB = "sub-de-outro-autor"
H = {"x-user-sub": SUB, "x-tenant-id": TENANT}
H_OUTRO = {"x-user-sub": OUTRO_SUB, "x-tenant-id": TENANT}

CAMINHO = "/squad/studio/squads/squad-novo"

CORPO = {
    "name": "Comitê de precificação",
    "recipe_slug": "squad-novo-receita",
    "objective_decision": "Entrar ou não no mercado B2B?",
    "objective_goal": "Crescer 20% em receita recorrente",
    "context_strategic": "A concorrência entrou no segmento há dois trimestres.",
    "roles": [{"role_id": "analista", "archetype": "expert", "hint": "", "ordinal": 0}],
    "phases": [
        {"phase_id": "abertura", "name": "Abertura", "primitive": "frame-challenge", "ordinal": 0}
    ],
}


class _DiretorioFalso:
    async def mjv_atribuido(self, _user_id, _customer_id):
        return False

    async def customer_default_mjv(self, _user_id):
        return None


@pytest.fixture
def client(prepared_db):
    """`TestClient` com o LIFESPAN ATIVO e o diretório dublê.

    O `with` (aqui, `__enter__`) não é detalhe: sem ele o `TestClient` abre e fecha um
    event loop POR REQUEST, e o engine asyncpg fica cacheado entre eles. A segunda
    chamada da mesma sessão de teste morre com *"got Future attached to a different
    loop"* — medido, e é o mesmo motivo pelo qual `test_api_flow.py` entra no lifespan à
    mão. Todo teste daqui que salva duas vezes depende disto.

    Apontar o `db` ao banco de teste é trabalho do `prepared_db`, que já zera os caches de
    `get_engine`/`get_sessionmaker` no setup e no teardown. Refazer por `monkeypatch`
    substituiria as funções por lambdas sem `cache_clear` e quebraria o teardown dela.
    """
    import main

    assert prepared_db  # a fixture é pré-requisito, não parâmetro decorativo
    main.app.dependency_overrides[tenant.get_user_directory] = lambda: _DiretorioFalso()
    c = TestClient(main.app)
    c.__enter__()
    try:
        yield c
    finally:
        main.app.dependency_overrides.pop(tenant.get_user_directory, None)
        c.__exit__(None, None, None)  # sai do lifespan → dispose do pool asyncpg


@pytest.fixture
def espia(prepared_db):
    """Conexão SÍNCRONA à parte, só para olhar o que a rota gravou."""
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.connect() as c:
        yield c
    eng.dispose()


def test_grava_o_squad_com_o_dono_do_token(client, espia):
    r = client.put(CAMINHO, json=CORPO, headers=H)

    assert r.status_code == 200, r.text
    assert r.json() == {"slug": "squad-novo", "version": 1, "status": "draft",
                        "acao": "criar_identidade"}

    linha = espia.execute(
        text(
            f"SELECT s.tenant_id, s.created_by, v.origin, v.objective_decision, "
            f"       v.context_strategic, v.source_path "
            f"FROM {S}.squad s JOIN {S}.squad_version v ON v.squad_id = s.id "
            f"WHERE s.slug = 'squad-novo'"
        )
    ).one()
    assert linha.tenant_id == TENANT
    assert linha.created_by == SUB
    assert linha.origin == "panel"
    assert linha.objective_decision == "Entrar ou não no mercado B2B?"
    assert linha.context_strategic.startswith("A concorrência")
    assert linha.source_path is None


def test_papeis_e_fases_chegam_ao_banco(client, espia):
    client.put(CAMINHO, json=CORPO, headers=H)

    contagens = espia.execute(
        text(
            f"SELECT (SELECT count(*) FROM {S}.squad_role r WHERE r.squad_version_id = v.id) AS papeis,"
            f"       (SELECT count(*) FROM {S}.squad_phase f WHERE f.squad_version_id = v.id) AS fases "
            f"FROM {S}.squad_version v JOIN {S}.squad s ON s.id = v.squad_id "
            f"WHERE s.slug = 'squad-novo'"
        )
    ).one()
    assert (contagens.papeis, contagens.fases) == (1, 1)


def test_salvar_de_novo_sem_editar_nao_empilha_versao(client, espia):
    """É o clique repetido em "Sugerir" — o caso mais comum do fluxo."""
    client.put(CAMINHO, json=CORPO, headers=H)
    r = client.put(CAMINHO, json=CORPO, headers=H)

    assert r.status_code == 200, r.text
    assert r.json()["acao"] == "inalterado"
    assert espia.execute(
        text(
            f"SELECT count(*) FROM {S}.squad_version v JOIN {S}.squad s ON s.id = v.squad_id "
            f"WHERE s.slug = 'squad-novo'"
        )
    ).scalar() == 1


def test_salvar_editado_reescreve_o_mesmo_rascunho(client, espia):
    client.put(CAMINHO, json=CORPO, headers=H)
    r = client.put(CAMINHO, json={**CORPO, "name": "Outro nome"}, headers=H)

    assert r.json()["acao"] == "atualizar_rascunho"
    assert r.json()["version"] == 1
    assert espia.execute(
        text(
            f"SELECT v.name FROM {S}.squad_version v JOIN {S}.squad s ON s.id = v.squad_id "
            f"WHERE s.slug = 'squad-novo'"
        )
    ).scalar() == "Outro nome"


def test_slug_do_mesmo_cliente_por_outro_autor_e_409(client):
    """O slug nasce no navegador sem coordenação entre autores.

    Sobrescrever destruiria trabalho alheio em silêncio; renomear no servidor faria a URL
    aberta apontar para outra coisa, também em silêncio.
    """
    client.put(CAMINHO, json=CORPO, headers=H)

    r = client.put(CAMINHO, json={**CORPO, "name": "Do outro"}, headers=H_OUTRO)

    assert r.status_code == 409, r.text
    assert "squad-novo" in r.text


def test_agente_inexistente_e_422(client, espia):
    """E não sobra identidade órfã: a transação inteira volta atrás."""
    corpo = {**CORPO, "members": [{"role": "analista", "agent": "nao-existe", "ordinal": 0}]}

    r = client.put(CAMINHO, json=corpo, headers=H)

    assert r.status_code == 422, r.text
    assert espia.execute(
        text(f"SELECT count(*) FROM {S}.squad WHERE slug = 'squad-novo'")
    ).scalar() == 0


def test_dois_clientes_gravam_o_mesmo_slug(client, espia):
    client.put(CAMINHO, json=CORPO, headers=H)
    r = client.put(
        CAMINHO, json=CORPO, headers={"x-user-sub": "sub-do-b", "x-tenant-id": "cliente-b"}
    )

    assert r.status_code == 200, r.text
    donos = espia.execute(
        text(f"SELECT tenant_id FROM {S}.squad WHERE slug = 'squad-novo' ORDER BY tenant_id")
    ).scalars().all()
    assert donos == ["cliente-a", "cliente-b"]
