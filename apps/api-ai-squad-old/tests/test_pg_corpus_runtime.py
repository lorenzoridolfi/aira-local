"""As provas da migração: nenhuma leitura de arquivo, e paridade com a fonte antiga.

CORE-07 (paridade), CORE-09 (ausência de leitura), FAIL-02 (404), SEC-01/02 (payload).

⚠ POR QUE A PROVA É DE AUSÊNCIA DE LEITURA, E NÃO DE RESULTADO CORRETO

`crew_data/` e `crew_data/squads/` continuam na imagem (decisão D-4). Um teste que apenas
verificasse "o entregável saiu certo" passaria identicamente se o código ainda estivesse
lendo arquivo — a migração inteira poderia estar por fazer e o gate ficaria verde. Por
isso os testes daqui instrumentam `builtins.open` E `os.listdir`: `load_dossier` e
`list_squads` varriam DIRETÓRIO, sem `open`, e uma instrumentação só de `open` os
deixaria passar despercebidos.

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA CASCADE`.
"""

from __future__ import annotations

import builtins
import os

import pytest

import config
import db
import store_corpus
from engine import loader

pytestmark = pytest.mark.pg

# Os 2 manifestos do corpus. Provar com um só time é provar contra amostra de 1, e os
# dois exercitam combinações diferentes: `opportunity-committee` tem synthesizer e 6
# papéis distintos; `simulacao-de-impactos` não tem synthesizer e repete `panelist` ×6.
MANIFESTOS = [
    "opportunity-committee",
    "simulacao-de-impactos",
]


@pytest.fixture
def espiao_de_arquivos(monkeypatch):
    """Registra toda leitura de arquivo sob as pastas do corpus.

    Devolve a lista de acessos. Não bloqueia nada: bloquear mascararia o ponto — o que
    interessa é PROVAR que o caminho não é percorrido, não impedi-lo à força.
    """
    acessos: list[str] = []
    raizes = (
        os.path.abspath(config.CREW_SKILL_DIR),
        os.path.abspath(config.SQUADS_DIR),
    )

    def _sob_o_corpus(caminho) -> bool:
        try:
            p = os.path.abspath(os.fspath(caminho))
        except TypeError:  # descritor de arquivo, não caminho
            return False
        return any(p.startswith(raiz) for raiz in raizes)

    open_real = builtins.open
    listdir_real = os.listdir
    isdir_real = os.path.isdir

    def open_espiao(file, *a, **kw):
        if _sob_o_corpus(file):
            acessos.append(f"open:{file}")
        return open_real(file, *a, **kw)

    def listdir_espiao(path="."):
        if _sob_o_corpus(path):
            acessos.append(f"listdir:{path}")
        return listdir_real(path)

    def isdir_espiao(path):
        if _sob_o_corpus(path):
            acessos.append(f"isdir:{path}")
        return isdir_real(path)

    monkeypatch.setattr(builtins, "open", open_espiao)
    monkeypatch.setattr(os, "listdir", listdir_espiao)
    monkeypatch.setattr(os.path, "isdir", isdir_espiao)
    return acessos


def test_o_espiao_pegaria_uma_leitura_se_ela_acontecesse(espiao_de_arquivos):
    """Controle NEGATIVO. Sem ele, uma lista de acessos vazia poderia significar
    'o espião não funciona' — e o teste principal seria um carimbo."""
    with open(os.path.join(config.SQUADS_DIR, "opportunity-committee.yaml"), encoding="utf-8"):
        pass
    os.listdir(config.SQUADS_DIR)
    assert len(espiao_de_arquivos) == 2


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_carregar_um_time_inteiro_nao_toca_o_disco(slug, corpus_ingerido, espiao_de_arquivos):
    """CORE-09: manifesto + receita + todos os agentes + todos os dossiês + rubrica."""
    squad = await store_corpus.load_squad(slug)
    await store_corpus.load_recipe(squad.recipe)
    for m in squad.members:
        await store_corpus.load_agent(m.agent)
        if m.dossier:
            await store_corpus.load_dossier_parts(m.dossier)
    if squad.synthesizer:
        await store_corpus.load_agent(squad.synthesizer)
    if squad.quality_gate and squad.quality_gate.rubric:
        await store_corpus.load_rubric(squad.quality_gate.rubric)

    assert espiao_de_arquivos == [], f"o corpus de '{slug}' ainda vem de arquivo: {espiao_de_arquivos}"


async def test_catalogo_e_entregavel_nao_tocam_o_disco(corpus_ingerido, espiao_de_arquivos):
    """`list_squads` varria diretório (sem `open`) e o entregável lia o template + o
    `.context.json` irmão. São os dois caminhos que uma instrumentação ingênua perde."""
    await store_corpus.list_squads()
    receita = await store_corpus.load_recipe("ideation-workshop-v2")
    assert receita.readout_template
    bundle = await store_corpus.load_visual_bundle(receita.readout_template)
    assert bundle is not None and bundle.context_schema
    assert espiao_de_arquivos == []



# ── A ausência é propriedade do MODO, nos dois sentidos (CSRC-03/04) ─────────
# Os casos acima chamam `store_corpus.*` direto, então provam que o ADAPTADOR de banco
# não lê disco — o que é quase tautológico. O que o produto precisa provar é sobre o
# PREFETCH, que é quem o motor chama e quem agora carrega a flag: cada modo tem de
# ignorar completamente a fonte do outro.


@pytest.fixture
def espiao_de_leituras_no_banco(monkeypatch):
    """Conta as leituras de banco de `db.read`. Não bloqueia: o ponto é provar que o
    caminho não é percorrido, não impedi-lo."""
    leituras: list[str] = []
    original = db.read

    async def _espiao(op):
        leituras.append(getattr(op, "__qualname__", repr(op)))
        return await original(op)

    monkeypatch.setattr(db, "read", _espiao)
    return leituras


@pytest.mark.parametrize("slug", MANIFESTOS)
def test_prefetch_no_modo_banco_nao_toca_o_disco(
    slug, corpus_ingerido, espiao_de_arquivos, loop_do_app, monkeypatch
):
    """CORE-09 no nível do produto: a run inteira (manifesto, receita, agentes, dossiês,
    rubrica e template) sai do banco sem abrir um arquivo do corpus."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")
    bundle = loop_do_app(
        lambda x: loader.load_run_bundle(x, sid="t-modo-db", resume=False), slug
    )
    assert bundle.squad and bundle.agents
    assert espiao_de_arquivos == [], f"o modo banco leu arquivo em '{slug}': {espiao_de_arquivos}"


@pytest.mark.parametrize("slug", MANIFESTOS)
def test_prefetch_no_modo_arquivo_nao_toca_o_banco(
    slug, corpus_ingerido, espiao_de_leituras_no_banco, loop_do_app, monkeypatch
):
    """O ESPELHO, e é ele que a flag torna necessário.

    Com o corpus ingerido e o banco disponível, um despacho quebrado continuaria
    funcionando — só que lendo do banco. O resultado seria idêntico e nada denunciaria.
    Por isso a asserção é sobre a AUSÊNCIA de leitura, não sobre o conteúdo do bundle.

    `resume=False`: a retomada lê a SESSÃO do banco de propósito (estado de sessão não é
    corpus, a flag não o alcança) e faria a contagem subir para 1 — legitimamente.
    """
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    bundle = loop_do_app(
        lambda x: loader.load_run_bundle(x, sid="t-modo-files", resume=False), slug
    )
    assert bundle.squad and bundle.agents
    assert espiao_de_leituras_no_banco == [], (
        f"o modo arquivo consultou o banco em '{slug}': {espiao_de_leituras_no_banco}"
    )


def test_a_retomada_em_modo_arquivo_ainda_le_a_sessao(
    corpus_ingerido, espiao_de_leituras_no_banco, loop_do_app, monkeypatch
):
    """Contraponto do teste acima: `done_artifacts` e `adjustments` continuam vindo do
    banco em modo arquivo. Sem este caso, alguém "consertaria" o anterior desviando a
    retomada para o disco — e a sessão retomada perderia os artefatos já feitos."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    loop_do_app(
        lambda x: loader.load_run_bundle(x, sid="t-retomada", resume=True),
        "opportunity-committee",
    )
    assert len(espiao_de_leituras_no_banco) == 1, (
        "a retomada em modo arquivo deveria ler a SESSÃO (e só ela) do banco"
    )


# ── Paridade com a fonte antiga (CORE-07) ───────────────────────────────────


def _do_disco():
    """O adaptador de arquivo (`src/corpus_files.py`), para a comparação de paridade."""
    import corpus_files

    return corpus_files


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_manifesto_do_banco_e_igual_ao_do_arquivo(slug, corpus_ingerido):
    """CORE-07: `Squad` campo a campo, incluindo a ORDEM dos membros."""
    do_banco = await store_corpus.load_squad(slug)
    do_arquivo = _do_disco().load_squad(slug)
    assert do_banco.model_dump() == do_arquivo.model_dump()


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_receita_do_banco_e_igual_a_do_arquivo(slug, corpus_ingerido):
    """`Recipe` campo a campo: ordem de `phases`, ordem de `roles`, tasks e gates."""
    squad = await store_corpus.load_squad(slug)
    do_banco = await store_corpus.load_recipe(squad.recipe)
    do_arquivo = _do_disco().load_recipe(squad.recipe)
    assert do_banco.model_dump() == do_arquivo.model_dump()


@pytest.mark.parametrize("slug", MANIFESTOS)
async def test_agentes_do_banco_sao_iguais_aos_do_arquivo(slug, corpus_ingerido):
    cf = _do_disco()
    squad = await store_corpus.load_squad(slug)
    for m in squad.members:
        do_banco = await store_corpus.load_agent(m.agent)
        assert do_banco.model_dump() == cf.load_agent(m.agent).model_dump(), m.agent


async def test_catalogo_do_banco_e_igual_ao_do_arquivo(corpus_ingerido):
    do_banco = sorted(await store_corpus.list_squads(), key=lambda t: t["slug"])
    do_arquivo = sorted(_do_disco().list_squads(), key=lambda t: t["slug"])
    assert do_banco == do_arquivo


async def test_readout_renderiza_identico_pelas_duas_fontes(corpus_ingerido):
    """TPL-05: o HTML sai byte a byte igual. É o que prova que o `DictLoader` resolveu os
    partials da mesma forma que o `FileSystemLoader` resolvia por vizinhança."""
    # O env do MOTOR, não uma cópia: uma cópia divergiria em silêncio do que roda em
    # produção (foi o caso do `autoescape`, ligado por causa do XSS do readout).
    from engine.deliverable import _jinja_env

    cf = _do_disco()

    def _render(bundle):
        return _jinja_env(bundle).get_template(bundle.entry).render(**bundle.context_schema)

    receitas = await store_corpus.list_squads()
    vistos: set[str] = set()
    for t in receitas:
        r = await store_corpus.load_recipe(t["recipe"])
        if not r.readout_template or r.readout_template in vistos:
            continue
        vistos.add(r.readout_template)
        do_banco = await store_corpus.load_visual_bundle(r.readout_template)
        do_arquivo = cf.bundle_from_files(r.readout_template)
        assert do_banco is not None and do_arquivo is not None
        assert _render(do_banco) == _render(do_arquivo), r.readout_template
    assert vistos, "nenhuma receita do corpus declara readout — a prova ficaria vazia"


# ── Rotas: 404 e payload público (FAIL-02, SEC-01/02) ───────────────────────


@pytest.fixture
def client(corpus_ingerido, identidade_de_teste):
    """`identidade_de_teste`: o `POST /sessions` deste arquivo afirma o 404 do time
    inexistente. Sem identidade a resposta seria 401 (a dependency resolve antes do corpo),
    e o caso deixaria de cobrir o 404 que ele existe para cobrir."""
    from fastapi.testclient import TestClient

    import main

    with TestClient(main.app) as c:  # com lifespan: registra o APP_LOOP
        yield c


def test_squad_inexistente_devolve_404_e_nao_500(client):
    """FAIL-02: o `except FileNotFoundError` das rotas deixou de casar com o erro real.
    Se algum tivesse ficado para trás, a resposta aqui seria 500."""
    r = client.get("/squad/squads/time-que-nao-existe-999")
    assert r.status_code == 404
    r = client.post(
        "/squad/sessions", json={"challenge": "x", "squad": "time-que-nao-existe-999"}
    )
    assert r.status_code == 404


def test_payload_publico_do_catalogo_nao_ganhou_chave(client):
    """SEC-01: as chaves são exatamente as de antes da migração."""
    r = client.get("/squad/squads")
    assert r.status_code == 200
    for t in r.json():
        assert set(t) == {"slug", "name", "recipe", "description"}

    r = client.get("/squad/squads/opportunity-committee")
    assert r.status_code == 200
    assert set(r.json()) == {"slug", "name", "recipe", "phases"}


def test_rotas_publicas_nao_vazam_campo_sensivel_do_corpus(client):
    """SEC-02: `/squad/*` está publicado sem autenticação e o corpus agora carrega
    `model` (identificador de LLM), `persona` (system prompt) e metadados de ingestão."""
    corpos = [
        client.get("/squad/squads").text,
        client.get("/squad/squads/opportunity-committee").text,
    ]
    for corpo in corpos:
        for proibido in ('"model"', '"persona"', '"source_path"', '"content_hash"'):
            assert proibido not in corpo, proibido
