"""`CREW_CORPUS_SOURCE=files` não pode tocar o banco. Nem uma vez.

Espelho de `test_pg_corpus_runtime.py`, que prova o inverso (modo `db` não lê arquivo), e
pela MESMA razão: um teste que só verificasse "a resposta saiu certa" passaria identicamente
com o serviço ainda abrindo conexão para completar o retrato — o Postgres está no ambiente,
a leitura funciona, e o modo declarado seria uma ficção. O que interessa provar é que o
CAMINHO não é percorrido.

Não exige Postgres: o espião substitui `db.read`/`db.write` antes de qualquer conexão.

⚠ Todo teste aqui vem em par com um CONTROLE em modo `db`, que exige o acesso acontecer. Sem
o controle, um espião mal instalado (ou uma rota que parou de ler por outro motivo) daria
verde por engano — foi assim que a prova de ausência do irmão foi construída.
"""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import config
import db

# As rotas que compõem dado do corpus e ainda DESPACHAM por `CREW_CORPUS_SOURCE`: em `files`
# leem o disco, em `db` leem as tabelas. As demais `/catalog/*` são vitrine pura (o hub), não
# `crew_data`, e seguem no banco em qualquer modo — ver o comentário de escopo no final.
ROTAS_DO_CORPUS = ["/squad/catalog/profiles"]

# Rotas que leem `crew_data/` em QUALQUER modo (spec `library-squads-somente-do-crew-data`).
# Saíram da lista acima porque falhariam no CONTROLE, não no teste: o controle exige que o
# modo `db` acesse o banco, e o ponto destas é justamente nunca acessar. Lista própria, com
# controle invertido (`test_rota_sempre_do_disco_*`), em vez de uma exceção dentro do
# parametrize — a diferença é de contrato, e some se virar `if`.
ROTAS_SEMPRE_DO_DISCO = ["/squad/catalog/library-squads"]


@pytest.fixture
def espiao_do_banco(monkeypatch):
    """Registra toda leitura/escrita que passar por `db`. Não bloqueia: o ponto é PROVAR
    que o caminho não é percorrido, não impedi-lo à força — bloquear trocaria a evidência
    (uma lista vazia) por uma exceção, que qualquer `except` no meio poderia engolir."""
    acessos: list[str] = []

    async def _read(_fn):
        acessos.append("read")
        return []

    async def _write(_fn):
        acessos.append("write")
        return None

    monkeypatch.setattr(db, "read", _read)
    monkeypatch.setattr(db, "write", _write)
    return acessos


@pytest.fixture
def client():
    import main

    return TestClient(main.app)


@pytest.mark.parametrize("rota", ROTAS_DO_CORPUS)
def test_modo_files_nao_toca_o_banco(rota, client, espiao_do_banco, monkeypatch):
    """A rota responde 200 lendo o corpus REAL do disco, com zero acesso ao banco."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")

    r = client.get(rota)

    assert r.status_code == 200, r.text
    assert espiao_do_banco == [], (
        f"{rota} acessou o banco {len(espiao_do_banco)}x em CREW_CORPUS_SOURCE=files: "
        f"{espiao_do_banco}"
    )


@pytest.mark.parametrize("rota", ROTAS_DO_CORPUS)
def test_controle_modo_db_acessa_o_banco(rota, client, espiao_do_banco, monkeypatch):
    """CONTROLE do teste acima: em `db` o acesso TEM de acontecer.

    Sem ele, "zero acessos" poderia significar espião mal instalado — e a prova de ausência
    viraria uma prova de nada."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")

    client.get(rota)

    assert espiao_do_banco, f"{rota} não acessou o banco em modo db — o espião não pegou"


@pytest.mark.parametrize("modo", ["files", "db"])
@pytest.mark.parametrize("rota", ROTAS_SEMPRE_DO_DISCO)
def test_rota_sempre_do_disco_nao_toca_o_banco_em_modo_nenhum(
    rota, modo, client, espiao_do_banco, monkeypatch
):
    """Estas rotas ignoram `CREW_CORPUS_SOURCE`: o banco fica de fora nos DOIS modos.

    O controle das outras (acima) não serve aqui — ele exige o acesso acontecer em `db`, e
    aqui o acesso é o defeito. O que substitui o controle é o próprio parametrize: se o
    espião estivesse mal instalado, `test_controle_modo_db_acessa_o_banco` cairia junto,
    porque compartilha a fixture."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", modo)

    r = client.get(rota)

    assert r.status_code == 200, r.text
    assert espiao_do_banco == [], (
        f"{rota} acessou o banco {len(espiao_do_banco)}x em CREW_CORPUS_SOURCE={modo}: "
        f"{espiao_do_banco}"
    )


@pytest.mark.parametrize("modo", ["files", "db"])
def test_a_rota_entrega_os_squads_do_disco(modo, client, espiao_do_banco, monkeypatch):
    """Sem banco, a rota ainda entrega o conteúdo — e sem os campos que só a vitrine tem.

    A ausência desses campos é o PREÇO declarado da decisão (D-2), não um efeito colateral:
    se um dia alguém devolver a leitura da vitrine, este teste cai junto com o de cima.

    Nos DOIS modos desde `library-squads-somente-do-crew-data`: em `db` a rota lê a mesma
    pasta, e é esse caso — o de homolog e produção — que a spec mudou."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", modo)

    body = client.get("/squad/catalog/library-squads").json()

    assert len(body["squads"]) == 2, "os 2 manifestos do disco (os outros 5 estão em squads-inprogress/)"
    assert espiao_do_banco == []
    for squad in body["squads"]:
        assert squad["members"], f"{squad['id']} sem membros"
        assert squad["keywords"] == [], "keywords só existem na vitrine"
        assert "category" not in squad, "category só existe na vitrine"
        assert "knowledgeIds" not in squad, "knowledgeIds só existem na vitrine"
    for orquestrador in body["orchestrators"]:
        assert "avatarUrl" not in orquestrador, "o avatar oficial vem da vitrine"
        # O fallback continua preenchido — o card não fica sem avatar, cai no DiceBear.
        assert orquestrador["tone"] and orquestrador["sexo"]


def test_modo_files_entrega_os_perfis_do_disco(client, espiao_do_banco, monkeypatch):
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")

    perfis = client.get("/squad/catalog/profiles").json()

    assert len(perfis) == 23, "os 23 agentes do disco"
    assert espiao_do_banco == []
    for perfil in perfis:
        # `role` cai no rótulo do arquétipo — nunca vazio, porque o front monta prosa com ele.
        assert perfil["role"], f"{perfil['id']} sem role"
        assert perfil["traits"] == [], "traits só existem na vitrine"


# ── Escopo ──────────────────────────────────────────────────────────────────
#
# `triage_catalog.build_catalog` continua lendo `crew.squads` em qualquer modo, e isso é
# deliberado: ali o banco não responde "o que é o corpus" e sim "quais times o hub publica"
# (`status=live`, ordem da vitrine). Tirar essa leitura em modo `files` não faria a triagem
# ler a mesma coisa de outro lugar — faria o serviço perder a noção de time publicado, que
# não existe no `crew_data/`. Mudança de produto, não de origem de dado.
