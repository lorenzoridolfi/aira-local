"""Composição dos squads da biblioteca (spec `library-squads-somente-do-crew-data`).

`corpus_files` é monkeypatchado na maior parte dos testes — este módulo testa a COMPOSIÇÃO
(manifesto + perfis → payload do front), não a leitura do YAML (coberta em
`test_corpus_files.py`).

⚠ `store_catalog` só aparece na guarda de escopo do fim do arquivo (a rota VIZINHA,
`/catalog/squads`, que segue no banco). Como dublê de `library-squads` ele sumiu, e a
ausência é o ponto: desde
`library-squads-somente-do-crew-data` a rota não lê o banco em modo nenhum — nem o corpus,
nem a vitrine. O que antes eram testes de MERGE viraram testes de AUSÊNCIA de merge, e a
prova de que o banco não é tocado está em `test_nenhum_modo_consulta_o_banco` e no
`test_modo_db_ainda_le_do_disco_sem_tocar_o_banco`, que espionam `db.read`/`db.write` — o
choke point por onde qualquer consulta passa. Verificar só "a resposta saiu certa" passaria
identicamente com a rota ainda abrindo conexão.

Três exceções deliberadas, que rodam contra o corpus REAL do disco:
`test_corpus_de_verdade_*` (o retrato que a spec promete, agora nos DOIS modos) e
`test_ids_do_corpus_nao_colidem_com_o_seed` (a premissa que sustenta a lista concatenada
do front). Stub que descreve o corpus é o jeito clássico de um contrato passar no teste e
falhar na tela.
"""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

import catalog_squads
import config
import corpus_files
import db
import store_catalog
from corpus_contract import AgentProfile, AgentProfileMethod
from engine.models import Squad, SquadMemberBinding

# ── Corpus de teste ─────────────────────────────────────────────────────────

PESQUISADOR = AgentProfile(
    slug="pesquisador-de-design",
    name="Pesquisador de Design",
    archetype="expert",
    description="Empatia e jornada.",
    methods=[
        AgentProfileMethod(slug="target-group", name="target-group", purpose="Grupos-alvo."),
        AgentProfileMethod(slug="empathy-map", name="empathy-map", purpose="Mapa de empatia."),
    ],
)
CRITICO = AgentProfile(
    slug="avaliador-critico",
    name="Avaliador Crítico",
    archetype="evaluator",
    description="Falhas fatais.",
    methods=[AgentProfileMethod(slug="risk-matrix", name="risk-matrix", purpose="Riscos.")],
)
SINTETIZADOR = AgentProfile(
    slug="analisador-de-padroes",
    name="Analisador de Padrões",
    archetype="synthesizer",
    description="Síntese temática.",
    methods=[AgentProfileMethod(slug="affinity-diagram", name="affinity-diagram", purpose="Agrupa.")],
)

MANIFESTO = Squad(
    name="Inovação v3",
    recipe="ideation-workshop-v3",
    description="Ideação com verificação independente.",
    orchestrator_title="Facilitador",
    members=[
        SquadMemberBinding(role="researcher", agent="pesquisador-de-design"),
        SquadMemberBinding(role="critic", agent="avaliador-critico"),
    ],
    synthesizer="analisador-de-padroes",
    # Campos que NÃO podem sair na resposta — presentes de propósito.
    context="Contexto de domínio que vira prompt do orquestrador.",
    posture=["Proteja a divergência da crítica prematura."],
)

def _stub_corpus(monkeypatch, *, manifesto=MANIFESTO, perfis=None, slug="innovation-crew-v3"):
    """Dublê do adaptador de ARQUIVO. Síncrono: `list_library_squads` leva a leitura inteira
    para `asyncio.to_thread` de uma vez, e não função a função."""
    def _list_squads():
        return [{"slug": slug, "name": manifesto.name, "recipe": manifesto.recipe,
                 "description": manifesto.description}]

    def _load_squad(_slug):
        return manifesto

    def _list_agent_profiles():
        return list(perfis if perfis is not None else [PESQUISADOR, CRITICO, SINTETIZADOR])

    monkeypatch.setattr(corpus_files, "list_squads", _list_squads)
    monkeypatch.setattr(corpus_files, "load_squad", _load_squad)
    monkeypatch.setattr(corpus_files, "list_agent_profiles", _list_agent_profiles)


@pytest.fixture
def espiao_do_banco(monkeypatch):
    """Registra toda leitura/escrita que passar por `db` — o choke point de qualquer consulta.

    Não bloqueia, registra: o ponto é PROVAR que o caminho não é percorrido, e uma exceção
    poderia ser engolida por um `except` no meio do caminho, trocando a evidência (lista
    vazia) por um verde acidental. Espelha o espião de `test_corpus_files_sem_banco.py`."""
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
def corpus(monkeypatch):
    _stub_corpus(monkeypatch)
    return monkeypatch


# ── Shape ───────────────────────────────────────────────────────────────────


async def test_squad_do_corpus_sai_no_shape_do_front(corpus):
    body = await catalog_squads.list_library_squads()
    (squad,) = body["squads"]
    assert squad["id"] == "innovation-crew-v3"
    assert squad["engineSlug"] == "innovation-crew-v3"
    assert squad["name"] == "Inovação v3"                          # do manifesto, sempre
    assert squad["mission"] == "Ideação com verificação independente."
    assert squad["recipe"] == "ideation-workshop-v3"
    assert squad["status"] == "live"
    assert squad["leadId"] == "orch:innovation-crew-v3"
    assert squad["leadTitle"] == "Facilitador"


async def test_ordem_dos_membros_preservada_e_skills_do_corpus(corpus):
    body = await catalog_squads.list_library_squads()
    membros = body["squads"][0]["members"]
    assert [m["expertId"] for m in membros[:2]] == ["pesquisador-de-design", "avaliador-critico"]
    assert membros[0]["skillIds"] == ["target-group", "empathy-map"]
    assert membros[1]["skillIds"] == ["risk-matrix"]


async def test_synthesizer_entra_como_ultimo_membro(corpus):
    body = await catalog_squads.list_library_squads()
    membros = body["squads"][0]["members"]
    assert membros[-1]["expertId"] == "analisador-de-padroes"
    assert len(membros) == 3


async def test_synthesizer_ja_declarado_em_members_nao_duplica(monkeypatch):
    manifesto = MANIFESTO.model_copy(update={
        "members": [
            SquadMemberBinding(role="researcher", agent="pesquisador-de-design"),
            SquadMemberBinding(role="synthesizer", agent="analisador-de-padroes"),
        ],
    })
    _stub_corpus(monkeypatch, manifesto=manifesto)
    body = await catalog_squads.list_library_squads()
    ids = [m["expertId"] for m in body["squads"][0]["members"]]
    assert ids == ["pesquisador-de-design", "analisador-de-padroes"]


# ── Membros excluídos ───────────────────────────────────────────────────────


async def test_agente_repetido_no_manifesto_e_descartado_com_warning(monkeypatch, caplog):
    """`SquadMember` e o id do nó da árvore do front são chaveados por `expertId`:
    repetir duplicaria a CHAVE de render, não o membro."""
    manifesto = MANIFESTO.model_copy(update={
        "members": [
            SquadMemberBinding(role="panelist", agent="avaliador-critico"),
            SquadMemberBinding(role="critic", agent="avaliador-critico"),
        ],
        "synthesizer": None,
    })
    _stub_corpus(monkeypatch, manifesto=manifesto)
    with caplog.at_level("WARNING"):
        body = await catalog_squads.list_library_squads()
    assert [m["expertId"] for m in body["squads"][0]["members"]] == ["avaliador-critico"]
    assert "repete o agente 'avaliador-critico'" in caplog.text


async def test_membro_fora_do_corpus_e_descartado_com_warning(monkeypatch, caplog):
    """Sem o descarte, o front resolveria o membro com `experts.find` → `undefined` e o
    card sumiria SEM erro. O log nomeia squad e agente."""
    _stub_corpus(monkeypatch, perfis=[PESQUISADOR, SINTETIZADOR])  # sem o avaliador-critico
    with caplog.at_level("WARNING"):
        body = await catalog_squads.list_library_squads()
    ids = [m["expertId"] for m in body["squads"][0]["members"]]
    assert "avaliador-critico" not in ids
    assert "cita o agente 'avaliador-critico'" in caplog.text
    assert "innovation-crew-v3" in caplog.text


# ── Sem vitrine: a pasta é a fonte inteira ──────────────────────────────────


async def test_campos_de_vitrine_nunca_aparecem(corpus):
    """D-2: `category`, `knowledgeIds` e `keywords` só existem em `crew.squads`, que esta
    rota não lê mais. Ausentes/vazios em QUALQUER ambiente — não é degradação, é o contrato."""
    (squad,) = (await catalog_squads.list_library_squads())["squads"]
    assert squad["keywords"] == []
    assert "category" not in squad
    assert "knowledgeIds" not in squad
    assert squad["name"] == "Inovação v3"


async def test_manifesto_sem_descricao_sai_com_missao_vazia(monkeypatch):
    """A última concessão à vitrine ("missão vazia cai na comercial") caiu com ela: o corpus
    é a fonte inteira, inclusive quando o que ele tem é nada."""
    sem_descricao = MANIFESTO.model_copy(update={"description": None})
    _stub_corpus(monkeypatch, manifesto=sem_descricao)
    (squad,) = (await catalog_squads.list_library_squads())["squads"]
    assert squad["mission"] == ""


@pytest.mark.parametrize("modo", ["files", "db"])
async def test_nenhum_modo_consulta_o_banco(modo, monkeypatch, espiao_do_banco):
    """O CORAÇÃO da spec: a rota não abre conexão, e `CREW_CORPUS_SOURCE` não a faz abrir.

    Parametrizado nos dois modos de propósito. Dev roda `files`, então um `if` de
    conveniência que voltasse a completar o retrato pelo banco passaria despercebido lá e só
    apareceria em homolog — que é exatamente o defeito que esta spec fecha."""
    _stub_corpus(monkeypatch)
    monkeypatch.setattr(config, "CORPUS_SOURCE", modo)

    body = await catalog_squads.list_library_squads()

    assert espiao_do_banco == [], f"a rota acessou o banco em modo {modo}: {espiao_do_banco}"
    (squad,) = body["squads"]
    assert squad["members"], "o corpus continua inteiro — só o banco sai"
    assert "avatarUrl" not in body["orchestrators"][0]


async def test_a_flag_de_origem_nao_muda_a_resposta(monkeypatch):
    """`CREW_CORPUS_SOURCE` perdeu alcance sobre esta rota: o payload é IDÊNTICO nos dois
    modos, campo a campo.

    Substitui `test_mesma_resposta_nas_duas_origens_do_corpus`, que comparava só a parte
    vinda do corpus porque a vitrine legitimamente diferia entre os modos. Não há mais o que
    descontar — e é essa igualdade total que prova que a flag não é lida aqui."""
    _stub_corpus(monkeypatch)

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    com_files = await catalog_squads.list_library_squads()
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")
    com_db = await catalog_squads.list_library_squads()

    assert com_files == com_db


# ── Orquestrador sintético ──────────────────────────────────────────────────


async def test_orquestrador_usa_titulo_do_manifesto_e_sai_sem_avatar(corpus):
    """O `avatarUrl` era emprestado do expert `facilitador` da vitrine (D-2). Sem ele, o
    front cai no DiceBear determinístico — card com rosto, só não o de design."""
    (orq,) = (await catalog_squads.list_library_squads())["orchestrators"]
    assert orq["id"] == "orch:innovation-crew-v3"
    assert orq["name"] == "Facilitador"
    assert orq["role"] == "Orquestrador da sessão"
    assert "avatarUrl" not in orq
    assert orq["skills"] == []


async def test_apresentacao_do_orquestrador_e_determinista(corpus):
    """`sexo`/`idade`/`tone` derivam do hash do slug: duas chamadas dão o mesmo rosto. Sem
    isso o avatar do DiceBear trocaria a cada request."""
    primeiro = (await catalog_squads.list_library_squads())["orchestrators"][0]
    segundo = (await catalog_squads.list_library_squads())["orchestrators"][0]
    assert (primeiro["sexo"], primeiro["idade"], primeiro["tone"]) == (
        segundo["sexo"], segundo["idade"], segundo["tone"]
    )


async def test_titulo_do_orquestrador_varia_por_manifesto(monkeypatch):
    """Um lead por manifesto, e não um compartilhado: o título muda entre receitas."""
    comite = MANIFESTO.model_copy(update={"orchestrator_title": "Coordenador do Comitê"})
    _stub_corpus(monkeypatch, manifesto=comite, slug="comite-de-crise-risco")
    body = await catalog_squads.list_library_squads()
    assert body["orchestrators"][0]["name"] == "Coordenador do Comitê"
    assert body["squads"][0]["leadTitle"] == "Coordenador do Comitê"
    assert body["squads"][0]["leadId"] == "orch:comite-de-crise-risco"


# ── Corpus real do disco ────────────────────────────────────────────────────


@pytest.fixture(params=["files", "db"])
def corpus_real(request, monkeypatch):
    """Corpus de verdade (`crew_data/squads/` + `crew_data/`), sem dublê nenhum.

    Parametrizada nos DOIS modos: o retrato prometido pela spec tem de sair do disco também
    em `db`, que é como homolog e produção rodam. Sem o parâmetro, a suíte inteira exercitaria
    só o modo de dev — e a mudança desta spec só tem efeito no outro."""
    monkeypatch.setattr(config, "CORPUS_SOURCE", request.param)


async def test_corpus_de_verdade_entrega_todos_os_manifestos(corpus_real, caplog, espiao_do_banco):
    """SC1/CA-4 — contra o disco, não contra stub: 1 squad por YAML, com membros resolvidos.

    Roda nos dois modos (ver a fixture) e cobra zero acesso ao banco nos dois: é a prova
    ponta a ponta de que `crew_data/` é a fonte inteira."""
    esperados = sorted(
        fn.rsplit(".", 1)[0]
        for fn in os.listdir(config.SQUADS_DIR)
        if fn.endswith((".yaml", ".yml"))
    )
    with caplog.at_level("WARNING"):
        body = await catalog_squads.list_library_squads()

    assert sorted(s["id"] for s in body["squads"]) == esperados
    assert len(body["orchestrators"]) == len(esperados)
    for squad in body["squads"]:
        assert squad["members"], f"{squad['id']} sem membros"
        assert squad["recipe"], f"{squad['id']} sem receita"
        assert squad["leadTitle"], f"{squad['id']} sem título de orquestrador"
    # Nenhum membro descartado: os agentes citados existem todos no corpus.
    assert "membro descartado" not in caplog.text
    assert espiao_do_banco == [], f"a rota acessou o banco: {espiao_do_banco}"


async def test_ids_do_corpus_nao_colidem_com_os_ids_do_seed(corpus_real):
    """A aba concatena squads do corpus com os `preview` do seed. Id repetido faria a
    seleção abrir o registro errado — a premissa é medida, não suposta."""
    import catalog_seed

    do_corpus = {s["id"] for s in (await catalog_squads.list_library_squads())["squads"]}
    do_seed = {s["id"] for s in catalog_seed.SQUADS}
    assert do_corpus & do_seed == set()


# ── A flag não alcança esta rota ────────────────────────────────────────────


async def test_modo_db_ainda_le_do_disco_sem_tocar_o_banco(monkeypatch, espiao_do_banco):
    """CA-1 — o cenário que a spec existe para garantir: homolog/prod rodam
    `CREW_CORPUS_SOURCE=db`, e mesmo assim o conteúdo sai de `crew_data/`.

    Substitui `test_mesma_resposta_nas_duas_origens_do_corpus`: não há mais duas origens a
    conciliar. O dublê de ARQUIVO devolve um manifesto que NÃO existe no corpus real
    (`so-no-disco`) para que a evidência seja positiva — a resposta carrega o que só a pasta
    tinha, em vez de apenas "não quebrou".

    ⚠ `store_corpus` não é stubado de propósito. Se um dia a leitura voltar à porta
    `corpus_source`, o dublê de arquivo não será chamado e o slug não aparecerá — o teste
    falha por ausência do dado, e não por exceção que um `except` pudesse engolir."""
    manifesto = MANIFESTO.model_copy(update={"name": "Time que só existe no disco"})
    _stub_corpus(monkeypatch, manifesto=manifesto, slug="so-no-disco")
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")

    body = await catalog_squads.list_library_squads()

    assert [s["id"] for s in body["squads"]] == ["so-no-disco"]
    assert body["squads"][0]["name"] == "Time que só existe no disco"
    assert body["squads"][0]["members"], "os perfis também vieram do disco (D-1)"
    assert espiao_do_banco == [], f"a rota acessou o banco em modo db: {espiao_do_banco}"


# ── Rota ────────────────────────────────────────────────────────────────────


@pytest.fixture
def client():
    """`TestClient` sem lifespan — nenhum teste desta rota precisa de Postgres."""
    import main

    return TestClient(main.app)


def test_rota_200_com_squads_e_orquestradores(client, corpus):
    r = client.get("/squad/catalog/library-squads")
    assert r.status_code == 200, r.text
    body = r.json()
    assert [s["id"] for s in body["squads"]] == ["innovation-crew-v3"]
    assert [o["id"] for o in body["orchestrators"]] == ["orch:innovation-crew-v3"]


def test_rota_responde_200_com_o_banco_fora(client, monkeypatch, espiao_do_banco):
    """R3.1 — o inverso do que esta rota fazia: era 503 quando o banco caía, agora responde.

    O 503 era correto enquanto ela dependia da vitrine; hoje a dependência não existe, e
    devolver indisponibilidade por causa de um banco que não é lido seria mentir sobre o que
    a rota precisa. As demais `/catalog/*` seguem no `_guard` — ver
    `test_rota_de_catalogo_de_squads_do_seed_continua_intocada`."""
    _stub_corpus(monkeypatch)
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")

    r = client.get("/squad/catalog/library-squads")

    assert r.status_code == 200, r.text
    assert [s["id"] for s in r.json()["squads"]] == ["innovation-crew-v3"]
    assert espiao_do_banco == []


def test_rota_de_catalogo_de_squads_do_seed_continua_intocada(client, monkeypatch):
    """Guarda de escopo (D-4): a rota nova não pode ter mudado a antiga."""
    async def _list_squads(status="live"):
        return [{"id": "squad-innovation-v3", "name": "Sprint de conceito", "status": status}]

    monkeypatch.setattr(store_catalog, "list_squads", _list_squads)
    r = client.get("/squad/catalog/squads?status=all")
    assert r.status_code == 200, r.text
    assert r.json()[0]["name"] == "Sprint de conceito"
