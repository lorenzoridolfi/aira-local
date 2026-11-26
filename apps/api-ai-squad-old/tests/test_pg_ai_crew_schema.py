"""O schema `ai_crew` no Postgres real — migration, chaves e as duas invariantes de banco.

O que estes testes protegem é a parte do modelo que NÃO cabe em validador: a FK composta
que impede um membro em papel inexistente (INV-05) e o índice parcial que impede dois
rascunhos da mesma identidade (INV-08). As duas são constraint justamente para não
dependerem de alguém lembrar de chamar o validador.
"""

from __future__ import annotations

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError

from conftest import AI_CREW_SCHEMA

pytestmark = pytest.mark.pg

TABELAS = {
    "expert", "expert_version",
    "method", "method_version",
    "dossier", "dossier_version",
    "dossier_slice", "dossier_slice_version",
    "visual_artifact", "visual_artifact_version",
    "squad", "squad_version",
    "squad_role", "squad_phase",
    "squad_expert", "expert_method", "expert_dossier", "expert_dossier_slice",
    "method_visual_artifact", "squad_method", "squad_visual_artifact",
}


@pytest.fixture
def conn(prepared_db):
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    with eng.begin() as c:
        yield c
    eng.dispose()


def test_a_migration_cria_as_21_tabelas_no_schema_proprio(conn):
    achadas = {
        r[0]
        for r in conn.execute(
            text(
                "SELECT table_name FROM information_schema.tables "
                "WHERE table_schema = :s"
            ),
            {"s": AI_CREW_SCHEMA},
        )
    }
    assert achadas == TABELAS
    assert len(achadas) == 21


def test_nenhuma_fk_do_ai_crew_atravessa_para_outro_schema(conn):
    """Os dois catálogos são independentes — uma FK cruzada acoplaria os deploys."""
    cruzadas = list(
        conn.execute(
            text(
                """
                SELECT tc.constraint_name, ccu.table_schema
                  FROM information_schema.table_constraints tc
                  JOIN information_schema.constraint_column_usage ccu
                    ON ccu.constraint_name = tc.constraint_name
                   AND ccu.constraint_schema = tc.constraint_schema
                 WHERE tc.constraint_type = 'FOREIGN KEY'
                   AND tc.table_schema = :s
                   AND ccu.table_schema <> :s
                """
            ),
            {"s": AI_CREW_SCHEMA},
        )
    )
    assert cruzadas == []


def test_o_ponteiro_da_publicada_e_fk_composta_com_a_identidade(conn):
    """`(published_version_id, id)` → `(id, <ent>_id)`: a versão apontada é da própria."""
    colunas = list(
        conn.execute(
            text(
                """
                SELECT kcu.column_name
                  FROM information_schema.key_column_usage kcu
                 WHERE kcu.constraint_schema = :s
                   AND kcu.constraint_name = 'fk_expert_published_version'
                 ORDER BY kcu.ordinal_position
                """
            ),
            {"s": AI_CREW_SCHEMA},
        )
    )
    assert [c[0] for c in colunas] == ["published_version_id", "id"]


def _expert(conn, slug: str) -> int:
    return conn.execute(
        text(f'INSERT INTO {AI_CREW_SCHEMA}.expert (slug) VALUES (:s) RETURNING id'),
        {"s": slug},
    ).scalar_one()


def _versao_expert(conn, expert_id: int, *, version: int, status: str) -> int:
    published_at = "now()" if status == "published" else "NULL"
    return conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.expert_version "
            "(expert_id, version, status, content_hash, published_at, name, archetype, source_path) "
            f"VALUES (:e, :v, :st, 'hash', {published_at}, 'Nome', 'expert', 'p.md') RETURNING id"
        ),
        {"e": expert_id, "v": version, "st": status},
    ).scalar_one()


def test_inv_08_uma_identidade_nao_aceita_dois_rascunhos(conn):
    eid = _expert(conn, "dois-rascunhos")
    _versao_expert(conn, eid, version=1, status="draft")
    with pytest.raises(IntegrityError):
        _versao_expert(conn, eid, version=2, status="draft")


def test_duas_publicadas_da_mesma_identidade_sao_o_historico(conn):
    """`published` é imutável e se acumula — o histórico é a pilha, não um status extra."""
    eid = _expert(conn, "duas-publicadas")
    v1 = _versao_expert(conn, eid, version=1, status="published")
    v2 = _versao_expert(conn, eid, version=2, status="published")
    assert v1 != v2


def test_published_at_tem_de_acompanhar_o_status(conn):
    eid = _expert(conn, "coerencia-published-at")
    with pytest.raises(IntegrityError):
        conn.execute(
            text(
                f"INSERT INTO {AI_CREW_SCHEMA}.expert_version "
                "(expert_id, version, status, content_hash, published_at, name, archetype, source_path) "
                "VALUES (:e, 1, 'draft', 'hash', now(), 'Nome', 'expert', 'p.md')"
            ),
            {"e": eid},
        )


def test_o_ponteiro_recusa_versao_de_outra_identidade(conn):
    a = _expert(conn, "identidade-a")
    b = _expert(conn, "identidade-b")
    versao_de_b = _versao_expert(conn, b, version=1, status="published")
    with pytest.raises(IntegrityError):
        conn.execute(
            text(f"UPDATE {AI_CREW_SCHEMA}.expert SET published_version_id = :v WHERE id = :e"),
            {"v": versao_de_b, "e": a},
        )


def test_inv_05_membro_em_papel_fora_do_elenco_e_recusado(conn):
    """A FK composta `(squad_version_id, role_id)` → `squad_role` é a guarda."""
    sid = conn.execute(
        text(f"INSERT INTO {AI_CREW_SCHEMA}.squad (slug) VALUES ('s') RETURNING id")
    ).scalar_one()
    sv = conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_version "
            "(squad_id, version, status, content_hash, name, origin, source_path) "
            "VALUES (:s, 1, 'draft', 'h', 'Squad', 'squads', 'm.yaml') RETURNING id"
        ),
        {"s": sid},
    ).scalar_one()
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_role "
            "(squad_version_id, role_id, ordinal) VALUES (:sv, 'panelist', 0)"
        ),
        {"sv": sv},
    )
    eid = _expert(conn, "membro")

    with pytest.raises(IntegrityError):
        conn.execute(
            text(
                f"INSERT INTO {AI_CREW_SCHEMA}.squad_expert "
                "(squad_version_id, expert_id, role_id, ordinal) "
                "VALUES (:sv, :e, 'papel-que-a-receita-nao-tem', 0)"
            ),
            {"sv": sv, "e": eid},
        )


def test_o_mesmo_papel_aceita_varios_membros(conn):
    """`crisis-committee` declara 1 papel e seus squads bindam de 3 a 6 membros nele."""
    sid = conn.execute(
        text(f"INSERT INTO {AI_CREW_SCHEMA}.squad (slug) VALUES ('crise') RETURNING id")
    ).scalar_one()
    sv = conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_version "
            "(squad_id, version, status, content_hash, name, origin, source_path) "
            "VALUES (:s, 1, 'draft', 'h', 'Crise', 'squads', 'm.yaml') RETURNING id"
        ),
        {"s": sid},
    ).scalar_one()
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_role "
            "(squad_version_id, role_id, ordinal) VALUES (:sv, 'panelist', 0)"
        ),
        {"sv": sv},
    )
    for i, slug in enumerate(["a", "b", "c"]):
        conn.execute(
            text(
                f"INSERT INTO {AI_CREW_SCHEMA}.squad_expert "
                "(squad_version_id, expert_id, role_id, ordinal) VALUES (:sv, :e, 'panelist', :o)"
            ),
            {"sv": sv, "e": _expert(conn, f"panelista-{slug}"), "o": i},
        )
    total = conn.execute(
        text(f"SELECT count(*) FROM {AI_CREW_SCHEMA}.squad_expert WHERE squad_version_id = :sv"),
        {"sv": sv},
    ).scalar_one()
    assert total == 3


# ═══════════════ ARQUIVAMENTO DO AGENTE (spec `studio-agentes-crud`) ═══════════════
#
# Excluir agente pelo Estúdio ARQUIVA. Não é preferência de desenho: `squad_expert`
# aponta para a identidade com RESTRICT, então apagar um agente escalado falha no banco —
# e é isto que o primeiro teste abaixo prova, para que a decisão não dependa de memória.


def test_o_arquivamento_alcanca_as_quatro_identidades_e_a_slice(conn):
    """O inventário de quem pode ser arquivado.

    ⚠ **Este teste mudou de resposta no merge de develop (`08aa9012`)**, não nesta
    entrega. A versão anterior afirmava `{"expert", "dossier", "dossier_slice"}` e o
    docstring dizia que `method` e `squad` NÃO tinham a coluna — "um assunto por entrega".
    O merge trouxe `a7c3e9f1b2d4`, do CRUD v3, que dá arquivamento às QUATRO identidades
    com posse de uma vez. Ninguém viu a falha porque os dois heads derrubavam a suíte
    `-m pg` inteira no setup; ela só apareceu quando a linearização
    (`studio-agentes-sem-mock`, T1) fez o `upgrade head` voltar a rodar.

    Hoje: `a7c3e9f1b2d4` cobre as quatro identidades com posse, e `e3c6d9a15b28` cobre a
    `dossier_slice` — que não é identidade com posse, é o documento dentro da pasta, e por
    isso precisou da própria migration.

    Continua sendo o inventário: se uma tabela nova ganhar `archived_at`, é aqui que a
    decisão tem de ser escrita em vez de acontecer.
    """
    com_coluna = {
        r[0]
        for r in conn.execute(
            text(
                "SELECT table_name FROM information_schema.columns "
                "WHERE table_schema = :s AND column_name = 'archived_at'"
            ),
            {"s": AI_CREW_SCHEMA},
        )
    }
    assert com_coluna == {"expert", "method", "dossier", "squad", "dossier_slice"}


def test_toda_linha_ja_existente_nasce_ativa(conn):
    """Sem backfill: `archived_at IS NULL` é o ativo, e é o default de quem já estava lá."""
    eid = _expert(conn, "nasce-ativo")
    estado = conn.execute(
        text(f"SELECT archived_at, archived_by FROM {AI_CREW_SCHEMA}.expert WHERE id = :i"),
        {"i": eid},
    ).one()
    assert estado.archived_at is None
    assert estado.archived_by is None


def test_apagar_agente_escalado_falha_no_banco(conn):
    """O RESTRICT de `squad_expert.expert_id` é o motivo de arquivar existir.

    Se este teste um dia passar a NÃO levantar, a justificativa do arquivamento mudou e a
    spec precisa ser relida — não é o teste que está errado.
    """
    eid = _expert(conn, "escalado")
    sid = conn.execute(
        text(f"INSERT INTO {AI_CREW_SCHEMA}.squad (slug) VALUES ('usa-o-agente') RETURNING id")
    ).scalar_one()
    sv = conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_version "
            "(squad_id, version, status, content_hash, name, origin, source_path) "
            "VALUES (:s, 1, 'draft', 'h', 'Usa', 'squads', 'm.yaml') RETURNING id"
        ),
        {"s": sid},
    ).scalar_one()
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_role "
            "(squad_version_id, role_id, ordinal) VALUES (:sv, 'panelist', 0)"
        ),
        {"sv": sv},
    )
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.squad_expert "
            "(squad_version_id, expert_id, role_id, ordinal) VALUES (:sv, :e, 'panelist', 0)"
        ),
        {"sv": sv, "e": eid},
    )

    with pytest.raises(IntegrityError):
        conn.execute(text(f"DELETE FROM {AI_CREW_SCHEMA}.expert WHERE id = :i"), {"i": eid})


def test_arquivar_e_update_na_identidade_e_nao_dispara_o_inv_10(conn):
    """O trigger de imutabilidade é nas tabelas `*_version`; `expert` é identidade.

    Um agente com versão PUBLICADA é arquivado sem que a versão seja tocada — que é o
    ponto: arquivar preserva o histórico inteiro.
    """
    eid = _expert(conn, "arquiva-com-publicada")
    vid = _versao_expert(conn, eid, version=1, status="published")
    conn.execute(
        text(f"UPDATE {AI_CREW_SCHEMA}.expert SET published_version_id = :v WHERE id = :e"),
        {"v": vid, "e": eid},
    )

    conn.execute(
        text(
            f"UPDATE {AI_CREW_SCHEMA}.expert "
            "SET archived_at = now(), archived_by = 'sub-do-admin' WHERE id = :i"
        ),
        {"i": eid},
    )

    estado = conn.execute(
        text(
            f"SELECT archived_at, archived_by, published_version_id "
            f"FROM {AI_CREW_SCHEMA}.expert WHERE id = :i"
        ),
        {"i": eid},
    ).one()
    assert estado.archived_at is not None
    assert estado.archived_by == "sub-do-admin"
    # A versão continua lá, publicada, e o ponteiro segue apontando para ela.
    assert estado.published_version_id == vid
    ainda_publicada = conn.execute(
        text(f"SELECT status FROM {AI_CREW_SCHEMA}.expert_version WHERE id = :v"), {"v": vid}
    ).scalar_one()
    assert ainda_publicada == "published"


def test_o_slug_do_arquivado_continua_reservado(conn):
    """Deliberado: reaproveitar o slug faria duas identidades responderem pelo mesmo nome
    no histórico dos squads. Criar sobre ele é 409 na rota; a saída é desarquivar."""
    eid = _expert(conn, "slug-disputado")
    conn.execute(
        text(f"UPDATE {AI_CREW_SCHEMA}.expert SET archived_at = now() WHERE id = :i"),
        {"i": eid},
    )

    with pytest.raises(IntegrityError):
        _expert(conn, "slug-disputado")


# ── Arquivamento de dossiê e slice (`studio-dossies-crud`, `e3c6d9a15b28`) ──────────────
#
# Mesma forma do `expert` acima, e pelo mesmo motivo de banco: as TRÊS arestas que
# alcançam a família são RESTRICT e apontam para IDENTIDADES. A diferença é que aqui são
# DUAS identidades arquiváveis — a pasta e o documento —, porque a tela oferece os dois
# gestos.


def _dossier(conn, slug: str) -> int:
    return conn.execute(
        text(f"INSERT INTO {AI_CREW_SCHEMA}.dossier (slug) VALUES (:s) RETURNING id"),
        {"s": slug},
    ).scalar_one()


def _slice(conn, dossier_id: int, filename: str) -> int:
    return conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.dossier_slice (dossier_id, filename) "
            "VALUES (:d, :f) RETURNING id"
        ),
        {"d": dossier_id, "f": filename},
    ).scalar_one()


def _versao_dossier(conn, dossier_id: int, *, version: int, status: str) -> int:
    published_at = "now()" if status == "published" else "NULL"
    return conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.dossier_version "
            "(dossier_id, version, status, content_hash, published_at, name, source_path) "
            f"VALUES (:d, :v, :st, 'hash', {published_at}, 'Nome', 'p.md') RETURNING id"
        ),
        {"d": dossier_id, "v": version, "st": status},
    ).scalar_one()


def test_dossie_e_slice_nascem_ativos(conn):
    """Sem backfill: `archived_at IS NULL` é o ativo, e é o default de quem já estava lá."""
    did = _dossier(conn, "nasce-ativo-dossie")
    sid = _slice(conn, did, "01-intro.md")

    for tabela, ident in (("dossier", did), ("dossier_slice", sid)):
        estado = conn.execute(
            text(f"SELECT archived_at, archived_by FROM {AI_CREW_SCHEMA}.{tabela} WHERE id = :i"),
            {"i": ident},
        ).one()
        assert estado.archived_at is None, tabela
        assert estado.archived_by is None, tabela


def test_apagar_dossie_que_um_agente_abre_falha_no_banco(conn):
    """O RESTRICT de `expert_dossier.dossier_id` é o motivo de arquivar existir.

    Se este teste um dia passar a NÃO levantar, a justificativa do arquivamento mudou e a
    decisão precisa ser reescrita — não silenciosamente aproveitada.
    """
    did = _dossier(conn, "dossie-em-uso")
    eid = _expert(conn, "agente-que-abre")
    ev = _versao_expert(conn, eid, version=1, status="published")
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.expert_dossier (expert_version_id, dossier_id) "
            "VALUES (:e, :d)"
        ),
        {"e": ev, "d": did},
    )

    with pytest.raises(IntegrityError):
        conn.execute(text(f"DELETE FROM {AI_CREW_SCHEMA}.dossier WHERE id = :i"), {"i": did})


def test_apagar_slice_que_um_agente_cita_falha_no_banco(conn):
    """Idem para `expert_dossier_slice.dossier_slice_id` — é por isso que a SLICE também
    precisa do próprio marcador de arquivamento, e não só a pasta."""
    did = _dossier(conn, "dossie-da-slice-em-uso")
    sid = _slice(conn, did, "02-pix.md")
    eid = _expert(conn, "agente-que-cita")
    ev = _versao_expert(conn, eid, version=1, status="published")
    conn.execute(
        text(
            f"INSERT INTO {AI_CREW_SCHEMA}.expert_dossier_slice "
            "(expert_version_id, dossier_slice_id) VALUES (:e, :s)"
        ),
        {"e": ev, "s": sid},
    )

    with pytest.raises(IntegrityError):
        conn.execute(
            text(f"DELETE FROM {AI_CREW_SCHEMA}.dossier_slice WHERE id = :i"), {"i": sid}
        )


def test_arquivar_dossie_nao_toca_a_versao_publicada(conn):
    """O trigger de imutabilidade (INV-10) é nas tabelas `*_version`; `dossier` é
    identidade. Arquivar preserva o histórico inteiro."""
    did = _dossier(conn, "arquiva-com-publicada-dossie")
    vid = _versao_dossier(conn, did, version=1, status="published")
    conn.execute(
        text(f"UPDATE {AI_CREW_SCHEMA}.dossier SET published_version_id = :v WHERE id = :d"),
        {"v": vid, "d": did},
    )

    conn.execute(
        text(
            f"UPDATE {AI_CREW_SCHEMA}.dossier "
            "SET archived_at = now(), archived_by = 'sub-do-admin' WHERE id = :i"
        ),
        {"i": did},
    )

    estado = conn.execute(
        text(
            f"SELECT archived_at, archived_by, published_version_id "
            f"FROM {AI_CREW_SCHEMA}.dossier WHERE id = :i"
        ),
        {"i": did},
    ).one()
    assert estado.archived_at is not None
    assert estado.archived_by == "sub-do-admin"
    assert estado.published_version_id == vid
    ainda_publicada = conn.execute(
        text(f"SELECT status FROM {AI_CREW_SCHEMA}.dossier_version WHERE id = :v"), {"v": vid}
    ).scalar_one()
    assert ainda_publicada == "published"


def test_o_slug_do_dossie_arquivado_continua_reservado(conn):
    """Mesma decisão do `expert`: reaproveitar o slug faria duas identidades responderem
    pelo mesmo nome no histórico dos agentes que as citam. Criar sobre ele é 409."""
    did = _dossier(conn, "slug-de-dossie-disputado")
    conn.execute(
        text(f"UPDATE {AI_CREW_SCHEMA}.dossier SET archived_at = now() WHERE id = :i"),
        {"i": did},
    )

    with pytest.raises(IntegrityError):
        _dossier(conn, "slug-de-dossie-disputado")


def test_o_filename_da_slice_arquivada_continua_ocupado_no_dossie(conn):
    """`uq_dossier_slice_arquivo` NÃO enxerga `archived_at`, de propósito: é o que faz
    `mover_slice` recusar com 409 em vez de colidir no meio da gravação."""
    did = _dossier(conn, "dossie-do-filename")
    sid = _slice(conn, did, "03-drex.md")
    conn.execute(
        text(f"UPDATE {AI_CREW_SCHEMA}.dossier_slice SET archived_at = now() WHERE id = :i"),
        {"i": sid},
    )

    with pytest.raises(IntegrityError):
        _slice(conn, did, "03-drex.md")


def test_o_mesmo_filename_em_dossies_diferentes_convive(conn):
    """A unicidade é POR dossiê — senão dois dossiês não poderiam ter um `INDEX.md` cada."""
    a = _dossier(conn, "dossie-a")
    b = _dossier(conn, "dossie-b")
    assert _slice(conn, a, "INDEX.md") != _slice(conn, b, "INDEX.md")


def _alembic_cfg():
    """O mesmo `Config` que o `prepared_db` monta — in-process, de propósito.

    ⚠ NÃO rodar o alembic por subprocesso aqui. `alembic/env.py` importa `config`, e
    `config._inject_secret_env()` só é no-op quando `pytest` está em `sys.modules` — o que
    não vale num processo filho. Contornar definindo `AWS_SECRET_ARN` faria o secret
    VENCER o `AI_SQUAD_TEST_DB` na precedência do `Settings`, e a migration seria aplicada
    no banco de DESENVOLVIMENTO. Já aconteceu uma vez (ver `studio-agentes-crud/baseline.md`).
    """
    import logging
    import os

    from alembic.config import Config

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    ligados = [
        lg
        for lg in logging.root.manager.loggerDict.values()
        if isinstance(lg, logging.Logger) and not lg.disabled
    ]
    cfg = Config(os.path.join(raiz, "alembic.ini"))
    # `Config` roda `fileConfig`, que desliga todo logger já existente. Mesma reparação
    # do `conftest.prepared_db`, e pelo mesmo motivo.
    for lg in ligados:
        lg.disabled = False
    return cfg


def test_o_downgrade_devolve_o_schema_e_preserva_o_dado(prepared_db):
    """`prepared_db` só cobre "banco vazio → upgrade head". Esta é a outra metade.

    Prova, sobre banco POPULADO: descer apaga as colunas e os índices e **preserva** a
    linha, a versão publicada e a slice; subir de volta devolve as colunas com o dado
    intacto. `archived_*` volta `NULL` — é perda de INFORMAÇÃO, não de dado, e está
    declarada no docstring de `downgrade()`.

    Cobre as DUAS migrations do arquivamento de uma vez: `a7c3e9f1b2d4` (as colunas nas
    quatro identidades com posse, mais `source_path` anulável) e `e3c6d9a15b28` (as
    colunas em `dossier_slice`).

    ⚠ Não usa a fixture `conn`: ela vive dentro de um `begin()`, e o alembic precisa de
    uma conexão FORA da transação do teste. Aqui cada bloco abre a sua.

    ⚠ **Desce para uma revisão NOMEADA, nunca `-1`.** A versão anterior deste teste usava
    `-1`, e ele testava "a última migration, seja qual for" — na primeira migration nova
    da entrega ele passou a exercitar outra coisa, calado. Dizer o alvo por extenso é o
    que faz o teste continuar sendo sobre o que ele diz ser.

    ⚠ **O alvo mudou de `d1a4b7e92c05` para `c9f2a7d31b04`** na linearização da cadeia
    (`studio-agentes-sem-mock`, T1): `d1a4b7e92c05` não existe mais, porque
    `a7c3e9f1b2d4` a substitui. `c9f2a7d31b04` é o que vem antes de `a7c3e9f1b2d4`, e
    descer até lá é o que preserva TODAS as asserções abaixo — parar em `a7c3e9f1b2d4`
    desfaria só a slice e deixaria as colunas de `dossier` de pé, testando metade.
    """
    from alembic import command
    from config import _with_driver

    eng = create_engine(_with_driver(prepared_db, ""))
    cfg = _alembic_cfg()

    def colunas(c, tabela: str) -> set[str]:
        return {
            r[0]
            for r in c.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_schema = :s AND table_name = :t "
                    "AND column_name IN ('archived_at','archived_by')"
                ),
                {"s": AI_CREW_SCHEMA, "t": tabela},
            )
        }

    def source_path_anulavel(c) -> bool:
        return c.execute(
            text(
                "SELECT is_nullable = 'YES' FROM information_schema.columns "
                "WHERE table_schema = :s AND table_name = 'dossier_version' "
                "AND column_name = 'source_path'"
            ),
            {"s": AI_CREW_SCHEMA},
        ).scalar_one()

    def indices(c) -> set[str]:
        return {
            r[0]
            for r in c.execute(
                text("SELECT indexname FROM pg_indexes WHERE schemaname = :s"),
                {"s": AI_CREW_SCHEMA},
            )
        }

    try:
        with eng.begin() as c:
            did = _dossier(c, "prova-do-downgrade")
            sid = _slice(c, did, "01-prova.md")
            vid = _versao_dossier(c, did, version=1, status="published")
            c.execute(
                text(f"UPDATE {AI_CREW_SCHEMA}.dossier SET published_version_id = :v, "
                     "archived_at = now(), archived_by = 'sub-admin' WHERE id = :d"),
                {"v": vid, "d": did},
            )
            c.execute(
                text(f"UPDATE {AI_CREW_SCHEMA}.dossier_slice "
                     "SET archived_at = now() WHERE id = :s"),
                {"s": sid},
            )
            assert source_path_anulavel(c), "a7c3e9f1b2d4 não foi aplicada"

        command.downgrade(cfg, "c9f2a7d31b04")

        with eng.begin() as c:
            assert colunas(c, "dossier") == set()
            assert colunas(c, "dossier_slice") == set()
            assert {"ix_dossier_ativo", "ix_dossier_slice_ativa"} & indices(c) == set()
            # `source_path` volta a NOT NULL. O ALTER só passa porque a versão gravada
            # acima tem caminho: fosse um dossiê do painel, com `NULL` ali, a descida
            # falharia — de propósito, como o docstring de `a7c3e9f1b2d4` declara.
            assert not source_path_anulavel(c)
            # O DADO continua: identidade, ponteiro, versão publicada e slice.
            assert c.execute(
                text(f"SELECT published_version_id FROM {AI_CREW_SCHEMA}.dossier WHERE id = :d"),
                {"d": did},
            ).scalar_one() == vid
            assert c.execute(
                text(f"SELECT status FROM {AI_CREW_SCHEMA}.dossier_version WHERE id = :v"),
                {"v": vid},
            ).scalar_one() == "published"
            assert c.execute(
                text(f"SELECT filename FROM {AI_CREW_SCHEMA}.dossier_slice WHERE id = :s"),
                {"s": sid},
            ).scalar_one() == "01-prova.md"

        command.upgrade(cfg, "head")

        with eng.begin() as c:
            assert colunas(c, "dossier") == {"archived_at", "archived_by"}
            assert colunas(c, "dossier_slice") == {"archived_at", "archived_by"}
            assert {"ix_dossier_ativo", "ix_dossier_slice_ativa"} <= indices(c)
            assert source_path_anulavel(c)
            estado = c.execute(
                text(f"SELECT archived_at, published_version_id "
                     f"FROM {AI_CREW_SCHEMA}.dossier WHERE id = :d"),
                {"d": did},
            ).one()
            assert estado.published_version_id == vid   # dado: preservado
            assert estado.archived_at is None           # informação: perdida, documentado
    finally:
        eng.dispose()
