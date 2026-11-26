"""Paridade entre as DUAS origens do corpus, sobre o corpus real ingerido.

Spec `crew-corpus-fonte-configuravel`, CSRC-09/10/11/12. A promessa da flag é estreita e
precisa ser verificada como tal: `CREW_CORPUS_SOURCE` troca **de onde o byte vem** e nada
mais. Se o modo arquivo entregasse um `Squad` com a ordem dos membros diferente, um dossiê
com outro texto ou um erro de outra classe, ele deixaria de ser o "mesmo serviço lendo de
outro lugar" e passaria a ser um segundo sistema com bugs próprios — e a decisão D-1
(modo arquivo utilizável em produção) não se sustentaria.

O caso central é `test_o_bundle_inteiro_e_identico_nas_duas_origens`: é o `RunBundle` que o
motor consome, e comparar as leituras avulsas sem comparar a montagem deixaria de fora
justamente onde as duas divergiriam (dedup de agente repetido, cap do dossiê, fail-soft do
synthesizer).

`tests/test_pg_corpus_runtime.py` cobre a outra metade — que cada modo não toca a fonte do
outro. Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA CASCADE`.
"""

from __future__ import annotations

import pytest

import config
import corpus_files
import store_corpus
from corpus_contract import CorpusNotFound
from engine import loader

pytestmark = pytest.mark.pg

# Os 6 manifestos: cada um combina de um jeito (com/sem dossiê, com/sem quality-gate,
# com/sem synthesizer, papel repetido). Provar com um só é provar contra amostra de 1.
MANIFESTOS = [
    "innovation-crew-v3",
    "opportunity-committee",
    "comite-de-crise-risco",
    "comite-de-crise-pensadores",
    "comite-de-crise-comportamento-do-consumidor",
    "squad-inteligencia-estrategica-claro",
]


@pytest.fixture(autouse=True)
def _corpus(corpus_ingerido):
    """Corpus real, ingerido pelo próprio `scripts/ingest_crew_data.py` — se o ingestor
    quebrar, estes testes quebram junto, em vez de compararem contra um estado semeado à
    mão que a ingestão real não produz."""


def _bundle(loop_do_app, monkeypatch, slug: str, origem: str):
    monkeypatch.setattr(config, "CORPUS_SOURCE", origem)
    return loop_do_app(
        lambda x: loader.load_run_bundle(x, sid=f"t-par-{origem}", resume=False), slug
    )


# ── O bundle inteiro ────────────────────────────────────────────────────────


@pytest.mark.parametrize("slug", MANIFESTOS)
def test_o_bundle_inteiro_e_identico_nas_duas_origens(slug, loop_do_app, monkeypatch):
    do_banco = _bundle(loop_do_app, monkeypatch, slug, "db")
    do_arquivo = _bundle(loop_do_app, monkeypatch, slug, "files")

    assert do_banco.squad.model_dump() == do_arquivo.squad.model_dump()
    assert do_banco.recipe.model_dump() == do_arquivo.recipe.model_dump()

    # Chaves E conteúdo: a dedup de agente repetido (`panelist` ×3) acontece na montagem,
    # não na leitura — comparar só os agentes lidos não a cobriria.
    assert set(do_banco.agents) == set(do_arquivo.agents)
    for slug_agente, agente in do_banco.agents.items():
        assert agente.model_dump() == do_arquivo.agents[slug_agente].model_dump(), slug_agente

    # Dossiê já CAPADO pela política do motor: é o texto que entra no prompt.
    assert do_banco.dossiers == do_arquivo.dossiers
    assert do_banco.rubric == do_arquivo.rubric


@pytest.mark.parametrize("slug", MANIFESTOS)
def test_o_readout_do_bundle_e_identico_nas_duas_origens(slug, loop_do_app, monkeypatch):
    """`VisualBundle` não é pydantic (carrega HTML), então a comparação é campo a campo."""
    do_banco = _bundle(loop_do_app, monkeypatch, slug, "db")
    do_arquivo = _bundle(loop_do_app, monkeypatch, slug, "files")

    if do_banco.visual is None:
        assert do_arquivo.visual is None, f"{slug}: uma origem trouxe template e a outra não"
        return
    assert do_arquivo.visual is not None
    assert do_banco.visual.entry == do_arquivo.visual.entry
    assert do_banco.visual.context_schema == do_arquivo.visual.context_schema
    assert do_banco.visual.templates == do_arquivo.visual.templates


# ── As leituras avulsas (a porta do event loop) ─────────────────────────────


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_dossies_identicos_nas_duas_origens(slug):
    """CSRC-11. As partes cruas, antes do cap: é aqui que a separação de frontmatter e o
    `_Fontes:` apareceriam diferentes se cada origem formatasse por conta própria."""
    squad = await store_corpus.load_squad(slug)
    dossies = {m.dossier for m in squad.members if m.dossier}
    if not dossies:
        pytest.skip(f"{slug} não usa dossiê")
    for d in dossies:
        assert await store_corpus.load_dossier_parts(d) == corpus_files.load_dossier_parts(d), d


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_rubricas_identicas_nas_duas_origens(slug):
    squad = await store_corpus.load_squad(slug)
    rubrica = squad.quality_gate.rubric if squad.quality_gate else None
    assert await store_corpus.load_rubric(rubrica) == corpus_files.load_rubric(rubrica)


async def test_catalogo_tem_as_mesmas_chaves_e_nada_mais():
    """CSRC-09 + segurança: `GET /squad/squads` é público e sem auth. Uma chave a mais
    numa das origens seria um vazamento que só aparece com a flag ligada."""
    do_banco = sorted(await store_corpus.list_squads(), key=lambda t: t["slug"])
    do_arquivo = sorted(corpus_files.list_squads(), key=lambda t: t["slug"])
    assert do_banco == do_arquivo
    for t in do_banco:
        assert set(t) == {"slug", "name", "recipe", "description"}


# ── A política de erro ──────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "entidade, do_banco, do_arquivo",
    [
        ("receita", store_corpus.load_recipe, corpus_files.load_recipe),
        ("agente", store_corpus.load_agent, corpus_files.load_agent),
        ("time", store_corpus.load_squad, corpus_files.load_squad),
        ("dossiê", store_corpus.load_dossier_parts, corpus_files.load_dossier_parts),
        ("método", store_corpus.load_rubric, corpus_files.load_rubric),
    ],
)
async def test_slug_morto_levanta_o_mesmo_erro_nas_duas_origens(entidade, do_banco, do_arquivo):
    """CSRC-10. As rotas têm UM `except CorpusNotFound` e devolvem 404 a partir dele: se
    uma origem levantasse outra classe, o mesmo corpus quebrado daria 404 num ambiente e
    500 noutro."""
    with pytest.raises(CorpusNotFound) as banco:
        await do_banco("slug-que-nao-existe")
    with pytest.raises(CorpusNotFound) as arquivo:
        do_arquivo("slug-que-nao-existe")

    assert banco.value.entidade == arquivo.value.entidade == entidade
    assert banco.value.slug == arquivo.value.slug == "slug-que-nao-existe"


async def test_rubrica_none_e_template_ausente_degradam_igual():
    """As duas exceções ao fail-loud, que precisam existir nas DUAS origens: rubrica não
    pedida devolve None (o verificador cai nas dimensões canônicas) e template ausente
    devolve None (o entregável cai no markdown, em vez de perder a sessão inteira)."""
    assert await store_corpus.load_rubric(None) is None
    assert corpus_files.load_rubric(None) is None

    fantasma = "library/visual-artifacts/nao-existe.html"
    assert await store_corpus.load_visual_bundle(fantasma) is None
    assert corpus_files.load_visual_bundle(fantasma) is None


# ── Segurança ───────────────────────────────────────────────────────────────


@pytest.mark.parametrize("slug", MANIFESTOS)
def test_nenhuma_origem_carrega_identificador_de_llm(slug, loop_do_app, monkeypatch):
    """CSRC-12. `crew_agents` tem `model`; `engine.models.Agent` não — é esse truncamento
    que impede o identificador do provider de chegar a uma resposta HTTP. A origem do dado
    não pode reabrir a porta."""
    for origem in ("db", "files"):
        bundle = _bundle(loop_do_app, monkeypatch, slug, origem)
        for agente in bundle.agents.values():
            for campo in ("model", "source_path", "content_hash"):
                assert not hasattr(agente, campo), f"{origem}/{agente.slug}: {campo}"
