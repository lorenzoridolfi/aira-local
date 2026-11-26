"""O prefetch da run escolhe a ORIGEM — sem perder a travessia única.

Spec `crew-corpus-fonte-configuravel`, CSRC-01/03/04/05, sobre o `load_run_bundle` da
spec `squad-progresso-fase-e-prefetch`. As duas propriedades se cruzam aqui, e é o
cruzamento que precisa de teste:

  · modo `db`: EXATAMENTE uma travessia por run (o invariante do prefetch);
  · modo `files`: ZERO travessias numa run nova — o corpus vem do disco e a thread do
    worker não tem por que marshalar nada para o event loop;
  · modo `files` com `resume=True`: UMA travessia, e só para ler a SESSÃO.
    `done_artifacts`/`adjustments` são estado de sessão, não corpus: a flag não os
    alcança, e um teste que os esquecesse deixaria a retomada quebrada em modo arquivo.

Sem banco: `db.db_call` é substituído por um espião.
"""

from __future__ import annotations

import pytest

import config
import corpus_files
import db
from engine import loader

SLUG = "opportunity-committee"


@pytest.fixture
def espiao_db_call(monkeypatch):
    """Conta as travessias pelo event loop, sem executar a corrotina."""
    chamadas: list[str] = []

    def _fake(coro):
        chamadas.append(getattr(coro, "__qualname__", repr(coro)))
        coro.close()
        # A retomada desempacota uma tupla; devolver isto mantém o teste medindo a
        # travessia em vez de morrer de TypeError no caminho de resume.
        return ([], {})

    monkeypatch.setattr(db, "db_call", _fake)
    return chamadas


def test_modo_arquivo_nao_abre_o_banco_numa_run_nova(monkeypatch, espiao_db_call):
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    bundle = loader.load_run_bundle(SLUG, sid="t-1", resume=False)
    assert espiao_db_call == [], "o modo arquivo atravessou o loop numa run nova"
    assert bundle.squad.name and bundle.recipe.phases and bundle.agents


def test_modo_arquivo_ainda_le_a_SESSAO_do_banco_na_retomada(monkeypatch, espiao_db_call):
    """A flag troca a origem do CORPUS. Artefatos já feitos e ajustes de HITL são estado
    da sessão e continuam no banco — em modo arquivo também."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    loader.load_run_bundle(SLUG, sid="t-2", resume=True)
    assert len(espiao_db_call) == 1, "a retomada em modo arquivo não leu a sessão"


def test_modo_banco_mantem_a_travessia_unica(monkeypatch, espiao_db_call):
    """Controle negativo e, ao mesmo tempo, o invariante da spec do prefetch: uma run =
    uma travessia. Se o despacho tivesse quebrado o `_op` em várias leituras, o número
    subiria aqui."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")
    loader.load_run_bundle(SLUG, sid="t-3", resume=False)
    assert len(espiao_db_call) == 1


def test_modo_arquivo_monta_o_bundle_pelo_construtor_unico(monkeypatch, espiao_db_call):
    """Produção e teste percorrem a MESMA montagem. Antes havia duas — a do banco, em
    `load_run_bundle`, e a de arquivo, escrita à mão em `tests/corpus_files.py` com o
    aviso de que divergir deixaria o teste verde e a produção quebrada."""
    visto: list[str] = []
    original = corpus_files.run_bundle_from_files

    def _spy(slug, **kwargs):
        visto.append(slug)
        return original(slug, **kwargs)

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    monkeypatch.setattr(corpus_files, "run_bundle_from_files", _spy)
    loader.load_run_bundle(SLUG, sid="t-4", resume=False)
    assert visto == [SLUG]


def test_o_cap_do_dossie_e_do_motor_nas_duas_origens(monkeypatch):
    """O corte vive em `engine.loader.cap_dossier` e é passado ao construtor de arquivo,
    em vez de duplicado lá: uma segunda cópia faria o mesmo dossiê caber diferente
    conforme a origem — e o prompt do agente mudaria com a flag."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    monkeypatch.setattr(config, "DOSSIER_FILE_MAX_CHARS", 120)
    monkeypatch.setattr(config, "DOSSIER_MAX_CHARS", 300)

    bundle = loader.load_run_bundle(SLUG, sid="t-5", resume=False)

    assert bundle.dossiers, "nenhum membro deste time tem dossiê — o teste ficaria vazio"
    for texto in bundle.dossiers.values():
        assert "dossiê truncado" in texto
        assert len(texto) <= 300 + 80


def test_bundle_de_arquivo_nao_carrega_identificador_de_llm(monkeypatch):
    """CSRC-12: `/squad/*` é público. A origem do dado não pode reabrir a porta que o
    truncamento ORM→domínio fechou."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    bundle = loader.load_run_bundle(SLUG, sid="t-6", resume=False)
    for agente in bundle.agents.values():
        for campo in ("model", "source_path", "content_hash"):
            assert not hasattr(agente, campo)
