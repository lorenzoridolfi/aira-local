"""`load_corpus` — T6: a varredura completa do corpus real, já validada.

Estes testes são a rede de segurança da feature inteira. Eles fixam as contagens do
corpus em 2026-07-26 e comparam com o que existe em disco: se um parser passar a
descartar um arquivo em silêncio, a contagem cai e o teste quebra.

O corpus está referencialmente limpo hoje — e é isso que torna `validate()` útil como
gate de regressão: qualquer edição que quebre um vínculo passa a falhar aqui.
"""

from __future__ import annotations

import os
import shutil

import pytest

import config
from corpus.entities import CorpusError
from corpus.parser import load_corpus

SKILL = "crew_data"
# Os manifestos passaram a viver DENTRO do corpus (2026-07-31). Derivado de `SKILL`, e
# não escrito à mão, para que mover o corpus de novo não exija caçar strings.
SQUADS = os.path.join(SKILL, "squads")

# Contagens do corpus do `aira-demo-febraban`, medidas na troca da pasta (2026-08-14, T3
# de `.specs/features/squad-endpoints-v2/`). Só SOBEM em relação ao corpus anterior — o
# corpus do demo é superconjunto do que estava aqui. As duas variações que merecem nome:
#
#   · `agents` 22→23: volta o `especialista-de-setor-telecom`, que convive com o de setor
#     financeiro em vez de substituí-lo. É ele quem puxa `agent_methods` +6,
#     `agent_tensions` +4 e 6 das linhas de `actors-map`/`swot-analysis` do SKILLS-MAP.
#   · `manifests` fica em 2, e NÃO em 7. O corpus do demo trouxe 5 manifestos a mais
#     (`innovation-crew-v3`, os três comitês de crise e o
#     `squad-inteligencia-estrategica-claro`), mas eles vivem em `crew_data/squads-inprogress/`
#     — fora do catálogo, porque ainda não estão prontos para execução. `load_corpus` varre
#     `squads/`, então eles não entram aqui nem em `manifest_members`.
#
# ⚠ `squads-inprogress/` não é lido por ninguém: é a gaveta versionada. Promover um
# manifesto é MOVER o arquivo para `squads/` **e** virar o `status` dele para `live` em
# `alembic/catalog_seed.py` — as duas coisas, na mesma mudança. Só a segunda faz o card
# aparecer na triagem e dar 404 na hora do uso (é o que
# `tests/v2/test_cobertura_do_catalogo.py` guarda), e só a primeira deixa o card fora da
# vitrine sem motivo.
#
# ⚠ Estas contagens são a rede de segurança contra parser que engole arquivo em silêncio.
# Ao mexer no corpus, atualize o número E diga aqui QUAL entidade o moveu — número sem
# causa nomeada não distingue "a mudança é a pedida" de "um parser regrediu".
RAIZES = {
    "agents": 23,
    "recipes": 9,
    "methods": 43,
    "dossiers": 1,
    "dossier_slices": 26,
    "visual_artifacts": 40,
    "manifests": 2,
}
ARESTAS = {
    "agent_methods": 105,
    "agent_dossiers": 45,
    "agent_tensions": 41,
    "recipe_roles": 35,
    "recipe_phases": 53,
    "manifest_members": 12,
}


@pytest.fixture(scope="module")
def grafo():
    return load_corpus(SKILL, SQUADS)


def test_corpus_real_valida_limpo(grafo):
    """Nenhuma referência quebrada hoje — o validador nasce verde, por isso serve de gate."""
    grafo.validate()


def test_contagem_das_raizes(grafo):
    c = grafo.counts()
    assert {k: c[k] for k in RAIZES} == RAIZES


def test_contagem_das_arestas(grafo):
    c = grafo.counts()
    assert {k: c[k] for k in ARESTAS} == ARESTAS


def test_nenhum_arquivo_do_corpus_e_descartado_em_silencio(grafo):
    """Compara com o que existe em disco: parser que engole arquivo derruba este teste."""
    def md(pasta):
        return [f for f in os.listdir(pasta) if f.endswith(".md") and f != "INDEX.md"]

    assert len(grafo.agents) == len(md(os.path.join(SKILL, "library", "agents")))
    assert len(grafo.methods) == len(md(os.path.join(SKILL, "library", "knowledge", "methods")))
    assert len(grafo.recipes) == len(md(os.path.join(SKILL, "engine", "session-recipes")))
    # `.css` conta junto com `.html`: `_readout-base.css` é template do Jinja (os 7
    # readouts fazem `{% include %}` dele), não asset. Enquanto este teste espelhava o
    # filtro do parser (`.html` apenas), ele não podia detectar o arquivo que o parser
    # ignorava — mediu a si mesmo e ficou verde com o corpus incompleto no banco.
    assert len(grafo.visual_artifacts) == len(
        [
            f
            for f in os.listdir(os.path.join(SKILL, "library", "visual-artifacts"))
            if f.endswith((".html", ".css"))
        ]
    )
    assert len(grafo.manifests) == len(
        [f for f in os.listdir(SQUADS) if f.endswith((".yaml", ".yml"))]
    )


def test_source_path_e_relativo_e_aponta_para_arquivo_existente(grafo):
    """`source_path` é a procedência — precisa resolver de volta para o arquivo real."""
    assert os.path.isfile(os.path.join(SKILL, grafo.agents[0].source_path))
    assert os.path.isfile(os.path.join(SKILL, grafo.methods[0].source_path))
    manifesto = grafo.manifests[0]
    assert manifesto.source_path.startswith(SQUADS + os.sep)
    assert os.path.isfile(manifesto.source_path)


def test_indice_de_metodos_carregado(grafo):
    assert len(grafo.method_index) == 43


def test_load_corpus_usa_as_mesmas_ancoras_do_motor():
    """Os defaults saem de `config`, não de caminho inventado — o corpus ingerido é o
    MESMO que o motor lê."""
    assert os.path.isdir(config.CREW_SKILL_DIR)
    assert os.path.isdir(config.SQUADS_DIR)
    g = load_corpus(config.CREW_SKILL_DIR, config.SQUADS_DIR)
    assert g.counts()["agents"] == RAIZES["agents"]


# ── Guardas contra apagar o banco por caminho errado ────────────────────────


def test_diretorio_inexistente_levanta():
    with pytest.raises(CorpusError) as exc:
        load_corpus("crew_data_que_nao_existe", SQUADS)
    assert "crew_data_que_nao_existe" in str(exc.value)


def test_squads_dir_inexistente_levanta():
    with pytest.raises(CorpusError):
        load_corpus(SKILL, os.path.join(SKILL, "squads_que_nao_existe"))


def test_corpus_vazio_levanta(tmp_path):
    """Um CREW_SKILL_DIR errado apontando para pasta vazia apagaria as 14 tabelas na
    ingestão. Falhar aqui é o que impede isso."""
    skill = tmp_path / "vazio"
    for sub in ("library/agents", "library/knowledge/methods", "library/knowledge/dossiers",
                "library/visual-artifacts", "engine/session-recipes"):
        (skill / sub).mkdir(parents=True)
    squads = tmp_path / "squads"
    squads.mkdir()
    with pytest.raises(CorpusError) as exc:
        load_corpus(str(skill), str(squads))
    assert "vazio" in str(exc.value).lower()


def test_corpus_parcial_levanta(tmp_path):
    """Só os agentes copiados: sem receitas nem métodos o grafo não fecha."""
    skill = tmp_path / "parcial"
    shutil.copytree(os.path.join(SKILL, "library", "agents"), skill / "library" / "agents")
    for sub in ("library/knowledge/methods", "library/knowledge/dossiers",
                "library/visual-artifacts", "engine/session-recipes"):
        (skill / sub).mkdir(parents=True)
    squads = tmp_path / "squads"
    squads.mkdir()
    with pytest.raises(CorpusError):
        load_corpus(str(skill), str(squads))
