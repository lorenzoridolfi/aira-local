"""As migrations de `sessions.tenant_id` (`e5f6a7b8c9d0` e `f6a7b8c9d0e1`) contra Postgres.

POR QUE ISTO NÃO CABE EM TESTE DE METADATA: o que se afirma aqui é o efeito de `ADD COLUMN
NOT NULL DEFAULT` sobre LINHAS QUE JÁ EXISTIAM. A metadata descreve a coluna; só o banco
responde se a sessão gravada antes da migration ficou com o tenant de dev ou se o
`ADD COLUMN` falhou por violar o `NOT NULL`. É a prova da decisão C-2 — "o `server_default`
É o backfill", sem `UPDATE` separado.

⚠ Este módulo NÃO usa `prepared_db`: aquela fixture já chega em `head`, com a coluna criada,
e um teste de migration que parte do estado final não tem o que provar. Aqui o schema é
levado a `d4e5f6a7b8c9` (a revisão ANTERIOR), a linha é inserida, e só então o `upgrade`
roda. Nunca paralelizar: faz `DROP SCHEMA CASCADE` como as outras.
"""

import os

import pytest
from sqlalchemy import create_engine, text

from config import _with_driver

pytestmark = pytest.mark.pg

REVISAO_ANTERIOR = "d4e5f6a7b8c9"
REVISAO = "e5f6a7b8c9d0"
# A 6ª: tira o `server_default` que a 5ª usou como backfill (SQTR-06). ⚠ Ela NÃO encadeia na
# 5ª: entre as duas entraram `707c3224e148` e `8b1e4c9a2d70` (schema `ai_crew`), e é essa a
# revisão anterior real — encadear na 5ª criaria uma segunda cabeça.
REVISAO_SEM_DEFAULT = "f6a7b8c9d0e1"
REVISAO_ANTES_DA_6A = "8b1e4c9a2d70"
TENANT_DE_DEV = "00000000-0000-0000-0000-000000000000"
SCHEMA = os.environ["CREW_DB_SCHEMA"]
AI_CREW_SCHEMA = os.environ["AI_CREW_DB_SCHEMA"]


@pytest.fixture
def schema_na_revisao_anterior():
    """Schema `crew` recriado e levado até a revisão ANTERIOR à desta feature.

    Devolve `(url, alembic_cfg)` — o teste conduz o `upgrade`/`downgrade` por conta própria,
    que é justamente o que está sob teste.
    """
    from conftest import ENV_VAR, guard_not_rds

    url = os.getenv(ENV_VAR)
    if not url:
        pytest.skip(f"defina {ENV_VAR} (banco descartável) para os testes de PostgreSQL")
    guard_not_rds(url)

    import logging

    from alembic import command
    from alembic.config import Config

    # ⚠ Os DOIS schemas, como faz `conftest.prepared_db`. Só o `crew` bastava enquanto estes
    # casos paravam na `e5f6a7b8c9d0`; a partir da 6ª o caminho passa por `707c3224e148`, que
    # CRIA o `ai_crew` — e o segundo caso do arquivo morria com `relation "dossier" already
    # exists`, deixado de pé pelo primeiro.
    eng = create_engine(_with_driver(url, ""))
    with eng.begin() as conn:
        conn.execute(text(f'DROP SCHEMA IF EXISTS "{SCHEMA}" CASCADE'))
        conn.execute(text(f'DROP SCHEMA IF EXISTS "{AI_CREW_SCHEMA}" CASCADE'))
    eng.dispose()

    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    cfg = Config(os.path.join(raiz, "alembic.ini"))

    # Mesmo cuidado de `conftest.prepared_db`: `Config` roda `fileConfig`, que desliga todo
    # logger existente. Sem reabilitar, um caso que afirme log passaria a falhar por nada.
    desligados = [
        lg
        for lg in logging.root.manager.loggerDict.values()
        if isinstance(lg, logging.Logger) and not lg.disabled
    ]
    command.upgrade(cfg, REVISAO_ANTERIOR)
    for lg in desligados:
        lg.disabled = False

    return url, cfg


def _colunas_de_sessions(url: str) -> set[str]:
    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.connect() as conn:
            linhas = conn.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_schema = :schema AND table_name = 'sessions'"
                ),
                {"schema": SCHEMA},
            ).fetchall()
    finally:
        eng.dispose()
    return {r[0] for r in linhas}


def test_o_server_default_backfilla_a_sessao_que_ja_existia(schema_na_revisao_anterior):
    """⚠ O caso central da decisão C-2.

    Uma sessão é gravada ANTES do `upgrade`, sem `tenant_id` (a coluna não existe ainda).
    Depois do `upgrade`, ela tem de estar no tenant de dev — sem nenhum `UPDATE` na
    migration. Se o `server_default` fosse removido, este `ADD COLUMN NOT NULL` falharia
    aqui, e não em produção com a tabela cheia.
    """
    from alembic import command

    url, cfg = schema_na_revisao_anterior

    assert "tenant_id" not in _colunas_de_sessions(url), "a revisão anterior não tem a coluna"

    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.begin() as conn:
            conn.execute(
                text(
                    f'INSERT INTO "{SCHEMA}".sessions (id, squad, challenge, status, created) '
                    "VALUES (:id, :squad, :challenge, 'done', '2026-08-01T10:00:00')"
                ),
                {"id": "sessao-antiga", "squad": "time-x", "challenge": "desafio antigo"},
            )

        command.upgrade(cfg, REVISAO)

        with eng.connect() as conn:
            tenant_id = conn.execute(
                text(f'SELECT tenant_id FROM "{SCHEMA}".sessions WHERE id = :id'),
                {"id": "sessao-antiga"},
            ).scalar_one()
    finally:
        eng.dispose()

    assert tenant_id == TENANT_DE_DEV


def test_upgrade_cria_a_coluna_not_null_e_o_indice(schema_na_revisao_anterior):
    from alembic import command

    url, cfg = schema_na_revisao_anterior
    command.upgrade(cfg, REVISAO)

    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.connect() as conn:
            nullable = conn.execute(
                text(
                    "SELECT is_nullable FROM information_schema.columns "
                    "WHERE table_schema = :schema AND table_name = 'sessions' "
                    "AND column_name = 'tenant_id'"
                ),
                {"schema": SCHEMA},
            ).scalar_one()
            indices = {
                r[0]
                for r in conn.execute(
                    text(
                        "SELECT indexname FROM pg_indexes "
                        "WHERE schemaname = :schema AND tablename = 'sessions'"
                    ),
                    {"schema": SCHEMA},
                ).fetchall()
            }
    finally:
        eng.dispose()

    assert nullable == "NO"
    assert f"ix_{SCHEMA}_sessions_tenant_id" in indices


def test_downgrade_remove_coluna_e_indice_sem_tocar_nas_demais(schema_na_revisao_anterior):
    """A reversão devolve `sessions` ao estado anterior — inclusive os índices das OUTRAS
    colunas, que um `drop_index` descuidado levaria junto."""
    from alembic import command

    url, cfg = schema_na_revisao_anterior
    antes = _colunas_de_sessions(url)

    command.upgrade(cfg, REVISAO)
    command.downgrade(cfg, REVISAO_ANTERIOR)

    depois = _colunas_de_sessions(url)
    assert depois == antes, "o downgrade tem de devolver exatamente as colunas anteriores"

    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.connect() as conn:
            indices = {
                r[0]
                for r in conn.execute(
                    text(
                        "SELECT indexname FROM pg_indexes "
                        "WHERE schemaname = :schema AND tablename = 'sessions'"
                    ),
                    {"schema": SCHEMA},
                ).fetchall()
            }
    finally:
        eng.dispose()

    assert f"ix_{SCHEMA}_sessions_tenant_id" not in indices
    # Os índices que a `a1b2c3d4e5f6` criou continuam de pé.
    for coluna in ("status", "created", "client_key"):
        assert f"ix_{SCHEMA}_sessions_{coluna}" in indices, f"o downgrade levou o índice de {coluna}"


# ── A 6ª migration: o default sai (SQTR-06) ─────────────────────────────────
# Os casos acima seguem cravados em `e5f6a7b8c9d0` de propósito: o que aquela revisão fez
# com as linhas que já existiam é HISTÓRIA, e não muda porque a revisão seguinte tirou o
# default. O que muda é o estado da coluna daqui para a frente, e é o que estes dois medem.


def _default_de_tenant_id(url: str):
    eng = create_engine(_with_driver(url, ""))
    try:
        with eng.connect() as conn:
            return conn.execute(
                text(
                    "SELECT column_default FROM information_schema.columns "
                    "WHERE table_schema = :schema AND table_name = 'sessions' "
                    "AND column_name = 'tenant_id'"
                ),
                {"schema": SCHEMA},
            ).scalar_one()
    finally:
        eng.dispose()


def test_o_upgrade_tira_o_default_e_insert_sem_tenant_passa_a_falhar(
    schema_na_revisao_anterior,
):
    """⚠ O caso que dá sentido à migration: SEM o default, esquecer o tenant vira erro.

    Com ele, um caminho de escrita que omitisse `tenant_id` gravava calado no balde
    `00000000-…` — visível para quem também caísse lá, invisível para o dono. É o defeito
    que a api-personas carregou por meses. Aqui o mesmo INSERT levanta `NotNullViolation`.
    """
    from alembic import command
    from sqlalchemy.exc import IntegrityError

    url, cfg = schema_na_revisao_anterior
    command.upgrade(cfg, REVISAO)
    assert TENANT_DE_DEV in (_default_de_tenant_id(url) or ""), "a 5ª deixou o default posto"

    command.upgrade(cfg, REVISAO_SEM_DEFAULT)
    assert _default_de_tenant_id(url) is None, "a 6ª tem de remover o default"

    eng = create_engine(_with_driver(url, ""))
    try:
        with pytest.raises(IntegrityError):
            with eng.begin() as conn:
                conn.execute(
                    text(
                        f'INSERT INTO "{SCHEMA}".sessions (id, squad, challenge, status, created) '
                        "VALUES (:id, :squad, :challenge, 'done', '2026-09-02T10:00:00')"
                    ),
                    {"id": "sem-tenant", "squad": "time-x", "challenge": "desafio sem dono"},
                )
    finally:
        eng.dispose()


def test_o_downgrade_da_6a_recoloca_o_default(schema_na_revisao_anterior):
    """A reversão devolve o default histórico — é o que mantém a `e5f6a7b8c9d0` reversível a
    partir daqui, e o que permite rodar `downgrade` até a revisão anterior sem passo manual."""
    from alembic import command

    url, cfg = schema_na_revisao_anterior
    command.upgrade(cfg, REVISAO_SEM_DEFAULT)
    command.downgrade(cfg, REVISAO_ANTES_DA_6A)

    assert TENANT_DE_DEV in (_default_de_tenant_id(url) or "")
