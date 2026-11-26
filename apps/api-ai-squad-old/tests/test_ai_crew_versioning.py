"""A tabela de decisão do `plan()` — uma asserção por linha.

`plan()` é puro de propósito: se dependesse de conexão, estas seis linhas só seriam
exercitadas por um teste `-m pg`, e a regra que decide se o corpus versiona ou não
ficaria coberta apenas de forma indireta.
"""

from __future__ import annotations

from ai_crew.versioning import Alvo, EstadoIdentidade, plan


def _alvo(h: str = "hash-a", status: str = "published") -> Alvo:
    return Alvo(entidade="expert", chave="pesquisador", content_hash=h, status_inicial=status)


def _decisao(alvo, estado=None):
    chaves = {} if estado is None else {("expert", "pesquisador"): estado}
    return plan([alvo], chaves).decisoes[0]


def test_identidade_nova_cria_v1_com_o_status_da_regra():
    d = _decisao(_alvo())
    assert (d.acao, d.version, d.status) == ("criar_identidade", 1, "published")


def test_identidade_nova_de_rascunho_nasce_draft():
    """Squad de `squads-inprogress/` e template de receita órfã entram como rascunho."""
    d = _decisao(_alvo(status="draft"))
    assert (d.acao, d.status) == ("criar_identidade", "draft")


def test_publicada_com_hash_igual_nao_versiona():
    """INV-12 — é o que faz rodar o ingestor duas vezes não inflar o histórico."""
    estado = EstadoIdentidade(identidade_id=1, max_version=1, published_hash="hash-a")
    assert _decisao(_alvo("hash-a"), estado).acao == "inalterado"


def test_publicada_com_hash_diferente_cria_rascunho_na_proxima_versao():
    estado = EstadoIdentidade(identidade_id=1, max_version=3, published_hash="hash-a")
    d = _decisao(_alvo("hash-b"), estado)
    assert (d.acao, d.version, d.status) == ("criar_rascunho", 4, "draft")


def test_rascunho_com_hash_igual_nao_faz_nada():
    estado = EstadoIdentidade(
        identidade_id=1, max_version=2, published_hash="hash-a",
        draft_version_id=99, draft_hash="hash-b",
    )
    assert _decisao(_alvo("hash-b"), estado).acao == "inalterado"


def test_rascunho_com_hash_diferente_e_reescrito_no_lugar():
    """INV-08 proíbe um segundo rascunho — a mudança atualiza o que já existe."""
    estado = EstadoIdentidade(
        identidade_id=1, max_version=2, published_hash="hash-a",
        draft_version_id=99, draft_hash="hash-b",
    )
    d = _decisao(_alvo("hash-c"), estado)
    assert (d.acao, d.version_id, d.status) == ("atualizar_rascunho", 99, "draft")


def test_arquivo_que_sumiu_nao_gera_decisao_nenhuma():
    """Premissa 7: `published` é imutável, então a identidade sobrevive ao arquivo.

    É a diferença de fundo para o ingestor do schema `crew`, que é ESPELHO e apagaria.
    """
    estado = {("expert", "sumido"): EstadoIdentidade(identidade_id=7, max_version=1)}
    assert plan([], estado).decisoes == []


def test_o_resumo_conta_por_acao():
    alvos = [
        Alvo("expert", "a", "h1"),
        Alvo("expert", "b", "h2"),
        Alvo("method", "c", "h3"),
    ]
    estado = {("expert", "b"): EstadoIdentidade(identidade_id=1, max_version=1, published_hash="h2")}
    assert plan(alvos, estado).resumo() == {"criar_identidade": 2, "inalterado": 1}
