"""As fases do squad com os campos do painel — `e2b7d4c1a9f3` e a v3 (spec `studio-salvar-fases-v3`).

O `Continuar` do bloco Processo do Estúdio faz `GET → trocar phases → PUT`. O que só o
banco prova: que tarefa, teto, consolidação, escritor e as TRÊS pausas voltam na ficha
como foram; que a fase fora do corpo some da versão nova; e que a migration converte o
`hitl` booleano que já estava gravado.
"""

from __future__ import annotations

import pytest
from sqlalchemy.exc import IntegrityError

from _v3_apoio import (  # noqa: F401 — fixtures entram pelo nome
    ADMIN,
    LEITOR,
    SQUAD,
    S,
    acervo,
    client,
    corpo,
    engine,
    sql,
    versoes,
)

pytestmark = pytest.mark.pg

CAMINHO = "/squad/v3/squads/comite"
REVISAO = "e2b7d4c1a9f3"
ANTERIOR = "a7c3e9f1b2d4"

FASES = [
    {"phase_id": "abertura", "name": "Abertura", "primitive": "frame-challenge",
     "participants": [], "ordinal": 0, "task": "Enquadre a crise.", "hitl": "sempre",
     "budget": 400, "consolidate": None, "writer": "orchestrator"},
    {"phase_id": "leitura", "name": "Leitura do analista", "primitive": "parallel-inquiry",
     "participants": ["analista"], "tasks": {"analista": "com números"}, "ordinal": 1,
     "task": "Leia o comportamento do consumidor.", "hitl": "manual", "budget": 0,
     "consolidate": "none", "writer": "analista"},
    {"phase_id": "fecho", "name": "Fecho", "primitive": "synthesis", "ordinal": 2},
]


def _put_fases(client, fases):
    """O que o Estúdio faz: a ficha atual, com as `phases` trocadas, sem os metadados."""
    ficha = client.get(CAMINHO, headers=LEITOR).json()
    for chave in ("version", "status", "updated_at", "published_at", "origin"):
        ficha.pop(chave, None)
    return client.put(CAMINHO, json={**ficha, "phases": fases}, headers=ADMIN)


def test_os_campos_do_painel_voltam_na_ficha(acervo, engine):
    r = _put_fases(acervo, FASES)
    assert r.status_code == 200 and r.json()["acao"] == "nova_versao", r.text

    fases = acervo.get(CAMINHO, headers=LEITOR).json()["phases"]
    campos = ("phase_id", "name", "task", "participants", "hitl", "budget", "consolidate", "writer")
    assert [tuple(f[c] for c in campos) for f in fases] == [
        ("abertura", "Abertura", "Enquadre a crise.", [], "sempre", 400, None, "orchestrator"),
        ("leitura", "Leitura do analista", "Leia o comportamento do consumidor.", ["analista"],
         "manual", 0, "none", "analista"),
        ("fecho", "Fecho", None, [], "nunca", None, None, None),
    ]
    # O que a fase já guardava segue igual.
    assert fases[1]["tasks"] == {"analista": "com números"}


def test_o_resto_do_squad_nao_muda(acervo):
    antes = acervo.get(CAMINHO, headers=LEITOR).json()
    _put_fases(acervo, FASES)
    depois = acervo.get(CAMINHO, headers=LEITOR).json()
    for chave in ("roles", "members", "quality_gate_rubric", "readout_template",
                  "synthesizer_fallback_agent_slug", "objective_decision", "posture"):
        assert depois[chave] == antes[chave], chave


def test_regravar_as_mesmas_fases_e_inalterado(acervo, engine):
    _put_fases(acervo, FASES)
    r = _put_fases(acervo, FASES)
    assert r.json()["acao"] == "inalterado"
    assert versoes(engine, "squad", "comite") == [(1, "published"), (2, "published")]


def test_so_mudar_a_pausa_gera_versao_nova(acervo, engine):
    """`manual` → `sempre` é a diferença que o booleano não via."""
    _put_fases(acervo, FASES)
    outra = [dict(f) for f in FASES]
    outra[1]["hitl"] = "sempre"
    assert _put_fases(acervo, outra).json()["acao"] == "nova_versao"


def test_fase_fora_do_corpo_some_da_versao_nova(acervo, engine):
    _put_fases(acervo, FASES)
    _put_fases(acervo, FASES[:1])
    assert [f["phase_id"] for f in acervo.get(CAMINHO, headers=LEITOR).json()["phases"]] == [
        "abertura"
    ]
    # A versão anterior conserva as três.
    assert sql(
        engine,
        f"SELECT v.version, count(f.*) FROM {S}.squad_version v "
        f"JOIN {S}.squad_phase f ON f.squad_version_id = v.id GROUP BY 1 ORDER BY 1",
    ) == [(1, 1), (2, 3), (3, 1)]


def test_teto_negativo_422_nada_gravado(acervo, engine):
    ruim = [dict(FASES[0], budget=-5)]
    assert _put_fases(acervo, ruim).status_code == 422
    assert versoes(engine, "squad", "comite") == [(1, "published")]


def test_o_banco_recusa_pausa_fora_do_vocabulario(acervo, engine):
    """O CHECK vale para quem escreve por fora da v3 (o ingestor, um SQL à mão)."""
    with pytest.raises(IntegrityError):
        sql(engine, f"UPDATE {S}.squad_phase SET hitl = 'talvez'")


def test_o_banco_recusa_teto_negativo(acervo, engine):
    with pytest.raises(IntegrityError):
        sql(engine, f"UPDATE {S}.squad_phase SET budget = -1")


# ─────────────────────────── a migration ───────────────────────────


def _alembic_cfg():
    import os

    from alembic.config import Config

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    return Config(os.path.join(raiz, "alembic.ini"))


def _fases_com_hitl(engine, valores) -> None:
    """Um squad em RASCUNHO (o trigger de INV-10 não deixaria apagar publicada) com uma
    fase por valor de `hitl`, no formato da coluna da revisão corrente."""
    (ident,) = sql(engine, f"INSERT INTO {S}.squad (slug) VALUES ('legado') RETURNING id")[0]
    (vid,) = sql(
        engine,
        f"INSERT INTO {S}.squad_version (squad_id, version, status, content_hash, name, origin) "
        "VALUES (:i, 1, 'draft', 'h', 'Legado', 'squads') RETURNING id",
        i=ident,
    )[0]
    for n, valor in enumerate(valores):
        sql(
            engine,
            f"INSERT INTO {S}.squad_phase (squad_version_id, phase_id, hitl, ordinal) "
            "VALUES (:v, :p, :h, :o)",
            v=vid, p=f"f{n}", h=valor, o=n,
        )


def _hitl_por_fase(engine) -> list:
    return [tuple(r) for r in sql(engine, f"SELECT phase_id, hitl FROM {S}.squad_phase ORDER BY 1")]


def test_a_migration_converte_o_hitl_gravado(engine):
    from alembic import command

    cfg = _alembic_cfg()
    command.downgrade(cfg, ANTERIOR)
    _fases_com_hitl(engine, [True, False])

    command.upgrade(cfg, REVISAO)
    assert _hitl_por_fase(engine) == [("f0", "manual"), ("f1", "nunca")]

    # Descer volta ao booleano: `sempre` e `manual` viram `true` (a diferença se perde).
    sql(engine, f"UPDATE {S}.squad_phase SET hitl = 'sempre' WHERE phase_id = 'f0'")
    command.downgrade(cfg, ANTERIOR)
    assert _hitl_por_fase(engine) == [("f0", True), ("f1", False)]

    command.upgrade(cfg, "head")


def test_fase_nova_sem_hitl_nasce_nunca(engine):
    _fases_com_hitl(engine, [])
    (vid,) = sql(engine, f"SELECT id FROM {S}.squad_version")[0]
    sql(engine, f"INSERT INTO {S}.squad_phase (squad_version_id, phase_id, ordinal) "
                "VALUES (:v, 'x', 0)", v=vid)
    assert _hitl_por_fase(engine) == [("x", "nunca")]


# ─────────────────── o PUT não muda status (D-8) ───────────────────


def _so_rascunho(engine):
    """O squad `comite` como a carga de `squads-inprogress/` o deixaria: só um rascunho.

    Criado pela v3 (publicado) e rebaixado com o trigger de INV-10 desligado.
    """
    sql(engine, f"ALTER TABLE {S}.squad_version DISABLE TRIGGER USER")
    sql(engine, f"UPDATE {S}.squad_version SET status = 'draft', published_at = NULL")
    sql(engine, f"ALTER TABLE {S}.squad_version ENABLE TRIGGER USER")
    sql(engine, f"UPDATE {S}.squad SET published_version_id = NULL WHERE slug = 'comite'")


def test_rascunho_continua_rascunho(acervo, engine):
    _so_rascunho(engine)
    r = _put_fases(acervo, FASES)
    assert r.status_code == 200, r.text
    assert (r.json()["acao"], r.json()["status"], r.json()["version"]) == (
        "salvar_rascunho", "draft", 1
    )
    assert versoes(engine, "squad", "comite") == [(1, "draft")]
    assert sql(engine, f"SELECT published_version_id FROM {S}.squad WHERE slug = 'comite'") == [
        (None,)
    ]
    assert sql(engine, f"SELECT published_at FROM {S}.squad_version") == [(None,)]
    # E o que se gravou volta na ficha.
    ficha = acervo.get(CAMINHO, headers=LEITOR).json()
    assert ficha["status"] == "draft"
    assert [(f["phase_id"], f["hitl"], f["task"]) for f in ficha["phases"]] == [
        ("abertura", "sempre", "Enquadre a crise."),
        ("leitura", "manual", "Leia o comportamento do consumidor."),
        ("fecho", "nunca", None),
    ]


def test_rascunho_regravado_igual_e_inalterado(acervo, engine):
    _so_rascunho(engine)
    _put_fases(acervo, FASES)
    r = _put_fases(acervo, FASES)
    assert (r.json()["acao"], r.json()["status"]) == ("inalterado", "draft")
    assert versoes(engine, "squad", "comite") == [(1, "draft")]


def test_publicado_ganha_versao_publicada(acervo, engine):
    """Versão publicada não se reescreve (INV-10): a mudança vira vN+1, também publicada."""
    r = _put_fases(acervo, FASES)
    assert (r.json()["acao"], r.json()["status"]) == ("nova_versao", "published")
    assert versoes(engine, "squad", "comite") == [(1, "published"), (2, "published")]


def test_rascunho_ao_lado_da_publicada_fica_como_esta(acervo, engine):
    """A vigente é a publicada: ela ganha v3 publicada, e o rascunho v2 não é promovido."""
    (ident,) = sql(engine, f"SELECT id FROM {S}.squad WHERE slug = 'comite'")[0]
    sql(
        engine,
        f"INSERT INTO {S}.squad_version (squad_id, version, status, content_hash, name, origin) "
        "VALUES (:i, 2, 'draft', 'h', 'Rascunho paralelo', 'squads-inprogress')",
        i=ident,
    )
    r = _put_fases(acervo, FASES)
    assert (r.json()["acao"], r.json()["version"]) == ("nova_versao", 3)
    assert versoes(engine, "squad", "comite") == [
        (1, "published"), (2, "draft"), (3, "published")
    ]
