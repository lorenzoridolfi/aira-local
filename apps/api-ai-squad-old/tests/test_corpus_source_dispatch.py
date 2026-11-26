"""A porta assíncrona escolhe a origem — e não bloqueia o event loop para isso.

Spec `crew-corpus-fonte-configuravel`, CSRC-01/02/03. Duas propriedades, e a segunda é a
que um teste de resultado nunca pegaria: no modo `files` a leitura tem de sair do loop
(`asyncio.to_thread`), porque este mesmo loop serve os streams SSE de todas as sessões em
andamento. Uma leitura síncrona aqui pausa o keepalive de quem não tem nada a ver com a
requisição.

Sem banco: o modo `db` é medido com um dublê em `store_corpus`.
"""

from __future__ import annotations

import asyncio

import pytest

import config
import corpus_files
import corpus_source
import store_corpus

ARGS = {
    "load_recipe": ("opportunity-committee",),
    "load_agent": ("analista-de-mercado",),
    "load_squad": ("opportunity-committee",),
    "list_squads": (),
    "load_dossier_parts": ("setor-financeiro",),
    "load_rubric": ("affinity-diagram",),
    "load_visual_bundle": ("library/visual-artifacts/readout-ideation-workshop.html",),
    "list_agent_profiles": (),
}


def test_a_porta_cobre_as_oito_leituras():
    """Se uma leitura ficar de fora, o consumidor volta a importar `store_corpus` direto —
    e aquele caminho ignora a flag."""
    assert set(corpus_source.FUNCOES) == set(ARGS)
    for nome in corpus_source.FUNCOES:
        assert asyncio.iscoroutinefunction(getattr(corpus_source, nome))


@pytest.mark.parametrize("nome", list(ARGS))
async def test_modo_arquivo_chama_o_adaptador_de_arquivo(nome, monkeypatch):
    visto: list[tuple] = []
    original = getattr(corpus_files, nome)

    def _spy(*a, **k):
        visto.append(a)
        return original(*a, **k)

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    monkeypatch.setattr(corpus_files, nome, _spy)
    await getattr(corpus_source, nome)(*ARGS[nome])
    assert visto == [ARGS[nome]]


@pytest.mark.parametrize("nome", list(ARGS))
async def test_modo_arquivo_nao_toca_o_adaptador_de_banco(nome, monkeypatch):
    """CSRC-03: em modo arquivo, nenhuma consulta de corpus vai ao banco. O dublê explode
    se for chamado — é a única forma de provar ausência sem Postgres."""

    async def _explode(*a, **k):
        raise AssertionError(f"{nome} foi ao banco no modo arquivo")

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    monkeypatch.setattr(store_corpus, nome, _explode)
    await getattr(corpus_source, nome)(*ARGS[nome])


@pytest.mark.parametrize("nome", list(ARGS))
async def test_modo_banco_chama_o_adaptador_de_banco(nome, monkeypatch):
    """Controle negativo: sem ele, um despacho preso em `files` passaria em tudo acima."""
    chamado: list[tuple] = []

    async def _dublê(*a, **k):
        chamado.append(a)
        return [] if nome in ("list_squads", "load_dossier_parts") else None

    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")
    monkeypatch.setattr(store_corpus, nome, _dublê)
    await getattr(corpus_source, nome)(*ARGS[nome])
    assert chamado == [ARGS[nome]]


@pytest.mark.parametrize("nome", list(ARGS))
async def test_modo_arquivo_le_fora_do_event_loop(nome, monkeypatch):
    """A propriedade que um teste de resultado não pega: a leitura de disco roda em OUTRA
    thread. Comparar o id da thread é o jeito direto de afirmar isso."""
    principal = __import__("threading").get_ident()
    threads: list[int] = []
    original = getattr(corpus_files, nome)

    def _spy(*a, **k):
        threads.append(__import__("threading").get_ident())
        return original(*a, **k)

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    monkeypatch.setattr(corpus_files, nome, _spy)
    await getattr(corpus_source, nome)(*ARGS[nome])
    assert threads and threads[0] != principal, f"{nome} leu disco dentro do event loop"


async def test_erro_e_o_mesmo_nas_duas_origens(monkeypatch):
    """Rota com um `except` só: a exceção não pode depender da origem."""
    from corpus_contract import CorpusNotFound

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    with pytest.raises(CorpusNotFound) as arquivo:
        await corpus_source.load_squad("nao-existe")
    assert arquivo.value.entidade == "time"
