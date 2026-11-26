"""Mapa de ícone por método (spec `library-perfis-do-crew-data`, T5).

O mapa é EXPLÍCITO (não derivado de `catalog_seed.py` em runtime) — este teste é a rede
que garante que ele acompanha o corpus real: se `crew_data/` ganhar um método vinculado
sem entrada aqui, o teste falha alto em vez de a biblioteca renderizar um ícone genérico
sem ninguém perceber.
"""

from __future__ import annotations

import corpus_files
import catalog_profiles


def test_todo_metodo_vinculado_no_corpus_real_tem_entrada_no_mapa():
    perfis = corpus_files.list_agent_profiles()
    vinculados = {m.slug for p in perfis for m in p.methods}
    sem_entrada = vinculados - set(catalog_profiles.METHOD_ICONS)
    assert not sem_entrada, (
        f"método(s) vinculado(s) sem ícone mapeado: {sorted(sem_entrada)} — "
        "adicione a entrada em catalog_profiles.METHOD_ICONS"
    )


def test_mapa_tem_as_43_entradas_conhecidas():
    assert len(catalog_profiles.METHOD_ICONS) == 43


def test_slug_desconhecido_cai_no_icone_padrao(caplog):
    with caplog.at_level("WARNING"):
        assert catalog_profiles.method_icon("metodo-que-nao-existe") == "analysis"
    assert any("metodo-que-nao-existe" in r.message for r in caplog.records)


def test_slug_conhecido_devolve_o_icone_do_mapa():
    assert catalog_profiles.method_icon("brainstorming") == "brainstorm"
