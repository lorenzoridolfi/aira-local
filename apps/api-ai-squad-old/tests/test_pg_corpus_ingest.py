"""Ingestor contra PostgreSQL real — T9 (plano/dry-run).

Requer `AI_SQUAD_TEST_DB`. Nunca paralelizar: `prepared_db` faz `DROP SCHEMA crew CASCADE`.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

import ingest_crew_data as ingest  # noqa: E402

pytestmark = pytest.mark.pg

RAIZES = {
    "agents": 22, "recipes": 9, "methods": 42, "dossiers": 1,
    "dossier_slices": 7, "visual_artifacts": 40, "manifests": 6,
}
ARESTAS = {
    "agent_methods": 100, "agent_dossiers": 11, "agent_tensions": 39,
    "recipe_roles": 34, "recipe_phases": 53, "manifest_members": 24,
}


@pytest.fixture
def engine(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    yield eng
    eng.dispose()


@pytest.fixture
def grafo():
    import config

    return ingest.load_corpus(config.CREW_SKILL_DIR, config.SQUADS_DIR)


def test_familias_cobrem_as_13_colecoes_do_grafo(grafo):
    """A 14ª tabela (`crew_ingest_runs`) é auditoria, não vem do corpus."""
    assert {f.nome for f in ingest.FAMILIAS} == set(grafo.counts())


def test_plano_contra_banco_vazio_insere_o_corpus_inteiro(engine, grafo):
    with engine.connect() as conn:
        planos = ingest.planejar(grafo, conn)

    contagens = {nome: len(p.inseridos) for nome, p in planos.items()}
    assert {k: contagens[k] for k in RAIZES} == RAIZES
    assert {k: contagens[k] for k in ARESTAS} == ARESTAS
    assert all(p.atualizados == [] and p.removidos == [] for p in planos.values())
    assert all(p.inalterados == 0 for p in planos.values())


def test_plano_nao_escreve_nada(engine, grafo):
    """`planejar` é leitura pura — o banco continua vazio depois."""
    with engine.connect() as conn:
        ingest.planejar(grafo, conn)
    with engine.connect() as conn:
        for familia in ingest.FAMILIAS:
            n = conn.execute(
                text(f'SELECT count(*) FROM "{familia.orm.__table__.schema}".'
                     f"{familia.orm.__tablename__}")
            ).scalar()
            assert n == 0, f"{familia.nome} recebeu {n} linhas num plano de leitura"


def test_dry_run_pela_cli_nao_escreve(engine, grafo, prepared_db, monkeypatch):
    # `str(engine.url)` mascara a senha — usar a URL do fixture.
    from config import _with_driver

    monkeypatch.setattr(ingest, "build_engine", lambda: create_engine(_with_driver(prepared_db, "")))
    assert ingest.main(["--dry-run"]) == 0
    with engine.connect() as conn:
        n = conn.execute(text(
            f'SELECT count(*) FROM "{ingest.models.CrewAgentORM.__table__.schema}".crew_agents'
        )).scalar()
    assert n == 0


def test_cli_com_corpus_invalido_sai_com_erro_sem_tocar_o_banco(engine, monkeypatch):
    """Validação antes do banco: corpus quebrado não pode chegar perto da escrita."""
    def _explode():
        raise AssertionError("build_engine não deveria ser chamada com corpus inválido")

    monkeypatch.setattr(ingest, "build_engine", _explode)
    assert ingest.main(["--skill-dir", "pasta_que_nao_existe"]) == 2


def test_ordem_topologica_das_familias():
    """Se a ordem quebrar, o INSERT falha por FK — e é isso que se quer, mas o ingestor
    tem de nascer na ordem certa."""
    posicao = {f.nome: i for i, f in enumerate(ingest.FAMILIAS)}
    depende_de = {
        "methods": ["visual_artifacts"],
        "recipes": ["visual_artifacts"],
        "dossier_slices": ["dossiers"],
        "recipe_roles": ["recipes"],
        "recipe_phases": ["recipes"],
        "agent_tensions": ["agents"],
        "agent_methods": ["agents", "methods"],
        "agent_dossiers": ["agents", "dossiers"],
        "manifests": ["recipes", "agents", "methods"],
        "manifest_members": ["manifests", "recipe_roles", "agents", "dossiers"],
    }
    for filha, pais in depende_de.items():
        for pai in pais:
            assert posicao[pai] < posicao[filha], f"{pai} precisa vir antes de {filha}"


# ── T10: aplicação, idempotência e auditoria ────────────────────────────────


@pytest.fixture
def corpus_mutavel(tmp_path):
    """Cópia do corpus real que os testes podem editar sem sujar o repositório."""
    import shutil

    import config

    skill = tmp_path / "crew_data"
    squads = tmp_path / "data" / "squads"
    shutil.copytree(config.CREW_SKILL_DIR, skill)
    squads.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(config.SQUADS_DIR, squads)
    return str(skill), str(squads)


def _ingerir(engine, skill, squads):
    grafo = ingest.load_corpus(skill, squads)
    with engine.begin() as conn:
        planos = ingest.planejar(grafo, conn)
        ingest.aplicar(conn, planos)
        ingest.auditar(conn, grafo, planos, skill, squads, status="ok")
    return planos


def _contar(engine, familia_nome):
    familia = next(f for f in ingest.FAMILIAS if f.nome == familia_nome)
    with engine.connect() as conn:
        return conn.execute(text(
            f'SELECT count(*) FROM "{familia.orm.__table__.schema}".{familia.orm.__tablename__}'
        )).scalar()


def test_primeira_ingestao_popula_o_corpus_inteiro(engine, corpus_mutavel):
    _ingerir(engine, *corpus_mutavel)
    for nome, esperado in {**RAIZES, **ARESTAS}.items():
        assert _contar(engine, nome) == esperado, nome


def test_segunda_execucao_nao_altera_nada(engine, corpus_mutavel):
    """Idempotência: o critério central de CORPUS-09."""
    _ingerir(engine, *corpus_mutavel)
    planos = _ingerir(engine, *corpus_mutavel)
    for nome, p in planos.items():
        assert (p.inseridos, p.atualizados, p.removidos) == ([], [], []), nome
        assert p.mudou is False


def test_mudanca_em_um_arquivo_atualiza_so_aquela_linha(engine, corpus_mutavel):
    import os

    skill, squads = corpus_mutavel
    _ingerir(engine, skill, squads)

    alvo = os.path.join(skill, "library", "knowledge", "methods", "market-sizing.md")
    with open(alvo, "a", encoding="utf-8") as f:
        f.write("\n<!-- alteração de teste -->\n")

    planos = _ingerir(engine, skill, squads)
    assert [r["slug"] for r in planos["methods"].atualizados] == ["market-sizing"]
    assert planos["methods"].inalterados == 41
    for nome, p in planos.items():
        if nome != "methods":
            assert p.mudou is False, f"{nome} mudou sem motivo"


def test_arquivo_removido_da_fonte_some_do_banco(engine, corpus_mutavel):
    """O banco é espelho, não acumulador."""
    import os

    skill, squads = corpus_mutavel
    _ingerir(engine, skill, squads)
    assert _contar(engine, "manifests") == 6

    os.remove(os.path.join(squads, "comite-de-crise-risco.yaml"))
    planos = _ingerir(engine, skill, squads)

    assert planos["manifests"].removidos == [("comite-de-crise-risco",)]
    assert _contar(engine, "manifests") == 5
    assert _contar(engine, "manifest_members") == 21


def test_consulta_com_join_responde_o_que_hoje_exige_abrir_arquivo(engine, corpus_mutavel):
    """O critério de sucesso da spec: métodos de um agente e quais têm artefato visual."""
    import os

    _ingerir(engine, *corpus_mutavel)
    schema = os.environ["CREW_DB_SCHEMA"]
    with engine.connect() as conn:
        linhas = conn.execute(text(f"""
            SELECT am.method_slug, m.visual_artifact_path
            FROM "{schema}".crew_agent_methods am
            JOIN "{schema}".crew_methods m ON m.slug = am.method_slug
            WHERE am.agent_slug = 'pesquisador-de-design'
            ORDER BY am.ordinal
        """)).all()
    assert len(linhas) == 7
    assert any(path is not None for _, path in linhas)


def test_auditoria_registra_execucao_bem_sucedida(engine, corpus_mutavel):
    import json
    import os

    _ingerir(engine, *corpus_mutavel)
    schema = os.environ["CREW_DB_SCHEMA"]
    with engine.connect() as conn:
        linha = conn.execute(text(
            f'SELECT * FROM "{schema}".crew_ingest_runs ORDER BY id DESC LIMIT 1'
        )).mappings().one()
    assert linha["status"] == "ok"
    assert linha["error"] is None
    assert linha["started"] and linha["finished"]
    assert json.loads(linha["totals"])["agents"] == 22
    assert len(linha["corpus_hash"]) == 64


def test_auditoria_acumula_uma_linha_por_execucao(engine, corpus_mutavel):
    import os

    _ingerir(engine, *corpus_mutavel)
    _ingerir(engine, *corpus_mutavel)
    schema = os.environ["CREW_DB_SCHEMA"]
    with engine.connect() as conn:
        n = conn.execute(text(f'SELECT count(*) FROM "{schema}".crew_ingest_runs')).scalar()
    assert n == 2


def test_falha_no_meio_faz_rollback_total(engine, corpus_mutavel):
    """Tudo-ou-nada: uma família que explode não pode deixar as anteriores gravadas."""
    skill, squads = corpus_mutavel
    grafo = ingest.load_corpus(skill, squads)

    with pytest.raises(RuntimeError):
        with engine.begin() as conn:
            planos = ingest.planejar(grafo, conn)
            ingest.aplicar(conn, planos, _falhar_em="recipes")

    for nome in ("visual_artifacts", "agents", "dossiers", "recipes"):
        assert _contar(engine, nome) == 0, f"{nome} sobreviveu ao rollback"


def test_cli_grava_auditoria_de_erro_apos_rollback(engine, corpus_mutavel, prepared_db, monkeypatch):
    """A auditoria não pode registrar só os sucessos."""
    import os

    from config import _with_driver

    skill, squads = corpus_mutavel
    monkeypatch.setattr(ingest, "build_engine",
                        lambda: create_engine(_with_driver(prepared_db, "")))
    monkeypatch.setattr(ingest, "aplicar", _aplicar_que_explode)

    assert ingest.main(["--skill-dir", skill, "--squads-dir", squads]) == 1
    assert _contar(engine, "agents") == 0

    schema = os.environ["CREW_DB_SCHEMA"]
    with engine.connect() as conn:
        linha = conn.execute(text(
            f'SELECT * FROM "{schema}".crew_ingest_runs ORDER BY id DESC LIMIT 1'
        )).mappings().one()
    assert linha["status"] == "error"
    assert "boom" in linha["error"]


def _aplicar_que_explode(conn, planos, **kw):
    raise RuntimeError("boom")


def test_cli_completa_e_idempotente(engine, corpus_mutavel, prepared_db, monkeypatch):
    from config import _with_driver

    skill, squads = corpus_mutavel
    monkeypatch.setattr(ingest, "build_engine",
                        lambda: create_engine(_with_driver(prepared_db, "")))

    assert ingest.main(["--skill-dir", skill, "--squads-dir", squads]) == 0
    assert _contar(engine, "agents") == 22
    assert ingest.main(["--skill-dir", skill, "--squads-dir", squads]) == 0
    assert _contar(engine, "agents") == 22
