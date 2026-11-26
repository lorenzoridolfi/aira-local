"""Diff do ingestor como função pura — T9 (sem banco).

O plano é o que decide INSERT/UPDATE/DELETE. Testá-lo isolado do banco é o que permite
cobrir os quatro estados sem precisar de Postgres a cada asserção; o ciclo real contra o
banco está em `test_pg_corpus_ingest.py`.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from ingest_crew_data import diff  # noqa: E402


CHAVE = ("slug",)


def test_tudo_novo_vira_insercao():
    p = diff({("a",): {"slug": "a", "content_hash": "h1"}}, {}, chave=CHAVE)
    assert [r["slug"] for r in p.inseridos] == ["a"]
    assert p.atualizados == [] and p.removidos == [] and p.inalterados == 0


def test_linha_identica_fica_inalterada():
    linha = {"slug": "a", "content_hash": "h1"}
    p = diff({("a",): linha}, {("a",): dict(linha)}, chave=CHAVE)
    assert p.inalterados == 1
    assert p.inseridos == [] and p.atualizados == [] and p.removidos == []


def test_hash_diferente_vira_atualizacao():
    p = diff(
        {("a",): {"slug": "a", "content_hash": "h2"}},
        {("a",): {"slug": "a", "content_hash": "h1"}},
        chave=CHAVE,
    )
    assert [r["content_hash"] for r in p.atualizados] == ["h2"]
    assert p.inalterados == 0


def test_linha_que_sumiu_da_fonte_vira_remocao():
    """O banco é espelho, não acumulador."""
    p = diff({}, {("a",): {"slug": "a", "content_hash": "h1"}}, chave=CHAVE)
    assert p.removidos == [("a",)]


def test_sem_content_hash_compara_a_linha_inteira():
    """Junções (instrumentos, membros, tensões) não têm arquivo próprio: a fonte da
    verdade é o conteúdo da linha."""
    chave = ("agent_slug", "method_slug")
    antes = {("ag", "m"): {"agent_slug": "ag", "method_slug": "m", "purpose": "antes", "ordinal": 0}}
    depois = {("ag", "m"): {"agent_slug": "ag", "method_slug": "m", "purpose": "depois", "ordinal": 0}}
    p = diff(depois, antes, chave=chave)
    assert [r["purpose"] for r in p.atualizados] == ["depois"]

    p = diff(antes, dict(antes), chave=chave)
    assert p.inalterados == 1 and p.atualizados == []


def test_hash_igual_ignora_diferenca_nas_demais_colunas():
    """Nas raízes o hash resume o arquivo: se ele bate, a linha veio do mesmo conteúdo.
    Comparar o `persona` e o `html` inteiros a cada execução seria caro e redundante."""
    p = diff(
        {("a",): {"slug": "a", "content_hash": "h1", "persona": "X"}},
        {("a",): {"slug": "a", "content_hash": "h1", "persona": "Y"}},
        chave=CHAVE,
    )
    assert p.inalterados == 1 and p.atualizados == []


def test_plano_misto():
    desejado = {
        ("a",): {"slug": "a", "content_hash": "h1"},   # inalterado
        ("b",): {"slug": "b", "content_hash": "h2b"},  # atualizado
        ("c",): {"slug": "c", "content_hash": "h3"},   # inserido
    }
    atual = {
        ("a",): {"slug": "a", "content_hash": "h1"},
        ("b",): {"slug": "b", "content_hash": "h2"},
        ("d",): {"slug": "d", "content_hash": "h4"},   # removido
    }
    p = diff(desejado, atual, chave=CHAVE)
    assert [r["slug"] for r in p.inseridos] == ["c"]
    assert [r["slug"] for r in p.atualizados] == ["b"]
    assert p.removidos == [("d",)]
    assert p.inalterados == 1


def test_plano_sabe_se_mudou_algo():
    inalterado = diff({("a",): {"slug": "a", "content_hash": "h"}},
                      {("a",): {"slug": "a", "content_hash": "h"}}, chave=CHAVE)
    assert inalterado.mudou is False
    assert diff({("a",): {"slug": "a", "content_hash": "h"}}, {}, chave=CHAVE).mudou is True


def test_ordem_de_insercao_e_deterministica():
    """Ordem estável mantém o log do relatório comparável entre execuções."""
    desejado = {(s,): {"slug": s, "content_hash": "h"} for s in ("c", "a", "b")}
    p = diff(desejado, {}, chave=CHAVE)
    assert [r["slug"] for r in p.inseridos] == ["a", "b", "c"]
