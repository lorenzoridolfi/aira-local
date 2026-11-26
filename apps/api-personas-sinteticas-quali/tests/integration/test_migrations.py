"""Integração (PG real): `alembic upgrade head` + drift-check do schema personas.

Executa o Gate do T04/T05 contra um banco DESCARTÁVEL (PERSONAS_QUALI_TEST_DB):
aplica todas as migrations, confirma que o banco chegou na head do repositório e
verifica que as tabelas do ORM existem em `personas`, as 12 FKs foram criadas e
`user_id` é uuid. Pulado sem banco (`-m "not pg"`).

Notas:
  - get_settings() é monkeypatchado para o banco de teste (com o .env presente,
    ele resolveria o DATABASE_URL do secret — o RDS dev — via AWS Secret Manager);
  - cria um dublê de public.users antes do upgrade (a migration j0e1f2a3b4c5 faz
    remap cross-schema referenciando public.users).
"""

import os
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text

from personas_sinteticas_quali import config
from personas_sinteticas_quali.adapters.persistence.models import ORMBase
from personas_sinteticas_quali.config import _with_driver

pytestmark = pytest.mark.pg

_PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _script() -> ScriptDirectory:
    return ScriptDirectory.from_config(Config(str(_PROJECT_ROOT / "alembic.ini")))


# ⚠️ DERIVADO, NÃO FIXADO. Este valor já esteve escrito como o literal "l2f3a4b5c6d7" e
# apodreceu: a migration `m3f4a5b6c7d8` (add_objetivo_to_entrevistas) entrou e o teste
# passou a falhar. Ninguém viu porque o CI rodava com `-m "not pg"` e nunca executou este
# arquivo. Derivando do próprio grafo do Alembic, uma migration nova não volta a quebrar o
# teste — e, se a head divergir do que o banco aplicou, é drift REAL, que é o que este
# teste existe para pegar.
_HEAD = _script().get_current_head()

# Este NÃO é "a revisão anterior à head" — é a anterior à migration que CRIA as 12 FKs e
# converte user_id para uuid. O teste de downgrade abaixo confirma que voltar para cá
# remove as FKs; usar a antecessora da head faria a asserção de FK falhar, porque as
# migrations posteriores não mexem em FK. Derivado do grafo pelo mesmo motivo do _HEAD:
# se alguém inserir uma migration antes da das FKs, o alvo continua correto.
_MIGRATION_DAS_FKS = "k1f2a3b4c5d6"
_PREV_HEAD = _script().get_revision(_MIGRATION_DAS_FKS).down_revision

# FKs esperadas (k1f2a3b4c5d6) — nome da constraint.
_EXPECTED_FKS = {
    "fk_personas_grupo_id",
    "fk_respostas_entrevista_entrevista_id",
    "fk_respostas_entrevista_persona_id",
    "fk_sinteses_entrevista_entrevista_id",
    "fk_sinteses_perguntas_entrevista_id",
    "fk_sinteses_gerais_entrevista_entrevista_id",
    "fk_entrevista_persona_status_entrevista_id",
    "fk_entrevista_persona_status_persona_id",
    "fk_personas_user_id",
    "fk_grupos_persona_user_id",
    "fk_entrevistas_user_id",
    "fk_preview_personas_user_id",
}
_UUID_USER_ID_TABLES = ["personas", "grupos_persona", "entrevistas", "preview_personas"]

# Tenant constante gravado por j0e1f2a3b4c5 e remapeado por n4g5b6c7d8e9.
DEV_TENANT_ID = "00000000-0000-0000-0000-000000000000"


def _require_db() -> str:
    url = os.getenv("PERSONAS_QUALI_TEST_DB") or os.getenv("DATABASE_URL")
    if not url:
        pytest.skip("defina PERSONAS_QUALI_TEST_DB (banco descartável) para o teste")
    if "rds.amazonaws.com" in url:
        pytest.fail("PERSONAS_QUALI_TEST_DB aponta para um RDS — recusado (destrutivo).")
    return url


def _prepara_banco_limpo(sync_engine):
    """Estado limpo + dublê de public.users (referenciado por j0e1f2a3b4c5)."""
    with sync_engine.begin() as conn:
        conn.execute(text("DROP SCHEMA IF EXISTS personas CASCADE"))
        conn.execute(text("CREATE SCHEMA IF NOT EXISTS public"))
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS public.users ("
                "id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "
                "email text, keycloak_id text, tenant_id text)"
            )
        )
        conn.execute(text("TRUNCATE public.users"))


def test_backfill_de_tenant_id_remapeia_pelo_dono(monkeypatch):
    """n4g5b6c7d8e9: linha no tenant constante recebe o tenant do dono.

    Sobe até a revisão ANTERIOR ao backfill, semeia as três situações que
    importam (dono conhecido, dono ausente, tenant já real) e só então aplica a
    head — é a única forma de exercitar o UPDATE com dado nele.
    """
    url = _require_db()
    sync_url = _with_driver(url, "psycopg2")
    test_settings = config.Settings(_env_file=None, database_url=sync_url)
    monkeypatch.setattr(config, "get_settings", lambda: test_settings)

    dono = "11111111-1111-1111-1111-111111111111"
    orfao = "22222222-2222-2222-2222-222222222222"
    tenant_real = "99999999-9999-9999-9999-999999999999"
    outro_tenant = "77777777-7777-7777-7777-777777777777"

    sync_engine = create_engine(sync_url)
    try:
        _prepara_banco_limpo(sync_engine)
        cfg = Config(str(_PROJECT_ROOT / "alembic.ini"))
        command.upgrade(cfg, "m3f4a5b6c7d8")  # revisão anterior ao backfill

        with sync_engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO public.users (id, email, tenant_id) "
                    "VALUES (CAST(:id AS uuid), 'dono@x.com', :t)"
                ),
                {"id": dono, "t": tenant_real},
            )
            # A FK `fk_grupos_persona_user_id` (k1f2a3b4c5d6) é NOT VALID: ela
            # NÃO validou as linhas antigas, mas barra inserções novas. Uma linha
            # órfã, portanto, só existe como legado — para reproduzi-la é preciso
            # soltar a constraint e recriá-la NOT VALID, exatamente como no banco
            # real. Sem isso o cenário "dono ausente" seria intestável.
            conn.execute(
                text(
                    "ALTER TABLE personas.grupos_persona "
                    "DROP CONSTRAINT fk_grupos_persona_user_id"
                )
            )
            for gid, uid, tenant in (
                ("g-dono", dono, DEV_TENANT_ID),          # remapeia
                ("g-orfao", orfao, DEV_TENANT_ID),        # dono ausente → fica
                ("g-ja-real", dono, outro_tenant),        # já real → intocado
            ):
                conn.execute(
                    text(
                        "INSERT INTO personas.grupos_persona "
                        "(id, label, tipo, user_id, tenant_id, criado_em) VALUES "
                        "(:id, 'L', 'b2c', CAST(:uid AS uuid), :t, '2026-01-01')"
                    ),
                    {"id": gid, "uid": uid, "t": tenant},
                )
            conn.execute(
                text(
                    "ALTER TABLE personas.grupos_persona "
                    "ADD CONSTRAINT fk_grupos_persona_user_id "
                    "FOREIGN KEY (user_id) REFERENCES public.users(id) "
                    "ON DELETE RESTRICT NOT VALID"
                )
            )

        command.upgrade(cfg, "head")

        with sync_engine.connect() as conn:
            tenants = dict(
                conn.execute(
                    text("SELECT id, tenant_id FROM personas.grupos_persona")
                ).all()
            )
        assert tenants["g-dono"] == tenant_real, "dono conhecido deveria ter sido remapeado"
        assert tenants["g-orfao"] == DEV_TENANT_ID, "órfã não pode ser inventada"
        assert tenants["g-ja-real"] == outro_tenant, "tenant real não pode ser sobrescrito"
    finally:
        sync_engine.dispose()


def test_rebackfill_remapeia_o_que_nasceu_depois_e_e_idempotente(monkeypatch):
    """q7j8e9f0a1b2: a persona que nasceu em 0000… DEPOIS do primeiro backfill.

    Entre a `n4g5b6c7d8e9` e a correção da escrita, todo caminho de criação de
    persona continuou gravando o tenant constante — o backfill de uma vez só não
    alcança essas linhas. Aqui a semeadura acontece depois daquele backfill (na
    revisão anterior a este) justamente para reproduzir essa janela.

    O segundo `upgrade` prova a idempotência: como o `downgrade` é no-op nos
    dados, ele reexecuta o mesmo UPDATE — e o estado final não pode mudar, nem
    para a linha já remapeada nem para a que tinha tenant real desde sempre.
    """
    url = _require_db()
    sync_url = _with_driver(url, "psycopg2")
    test_settings = config.Settings(_env_file=None, database_url=sync_url)
    monkeypatch.setattr(config, "get_settings", lambda: test_settings)

    dono = "11111111-1111-1111-1111-111111111111"
    orfao = "22222222-2222-2222-2222-222222222222"
    tenant_real = "99999999-9999-9999-9999-999999999999"
    outro_tenant = "77777777-7777-7777-7777-777777777777"

    sync_engine = create_engine(sync_url)
    try:
        _prepara_banco_limpo(sync_engine)
        cfg = Config(str(_PROJECT_ROOT / "alembic.ini"))
        command.upgrade(cfg, "p6i7d8e9f0a1")  # revisão anterior ao rebackfill

        with sync_engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO public.users (id, email, tenant_id) "
                    "VALUES (CAST(:id AS uuid), 'dono@x.com', :t)"
                ),
                {"id": dono, "t": tenant_real},
            )
            # Mesma manobra do teste do primeiro backfill: a FK é NOT VALID, então
            # a linha órfã só existe como legado e precisa ser recriada assim.
            conn.execute(
                text("ALTER TABLE personas.personas DROP CONSTRAINT fk_personas_user_id")
            )
            for pid, uid, tenant in (
                ("p-dono", dono, DEV_TENANT_ID),      # nasceu no balde errado
                ("p-orfao", orfao, DEV_TENANT_ID),    # dono ausente → fica
                ("p-ja-real", dono, outro_tenant),    # já real → intocado
            ):
                conn.execute(
                    text(
                        "INSERT INTO personas.personas "
                        "(id, nome, user_id, tenant_id, criado_em) VALUES "
                        "(:id, 'Ana', CAST(:uid AS uuid), :t, '2026-01-01')"
                    ),
                    {"id": pid, "uid": uid, "t": tenant},
                )
            conn.execute(
                text(
                    "ALTER TABLE personas.personas "
                    "ADD CONSTRAINT fk_personas_user_id "
                    "FOREIGN KEY (user_id) REFERENCES public.users(id) "
                    "ON DELETE RESTRICT NOT VALID"
                )
            )

        def _tenants() -> dict:
            with sync_engine.connect() as conn:
                return dict(
                    conn.execute(
                        text("SELECT id, tenant_id FROM personas.personas")
                    ).all()
                )

        command.upgrade(cfg, "head")
        depois_da_primeira = _tenants()
        assert depois_da_primeira["p-dono"] == tenant_real
        assert depois_da_primeira["p-orfao"] == DEV_TENANT_ID, "órfã não se inventa"
        assert depois_da_primeira["p-ja-real"] == outro_tenant

        command.downgrade(cfg, "p6i7d8e9f0a1")
        command.upgrade(cfg, "head")
        assert _tenants() == depois_da_primeira, "rebackfill não é idempotente"
    finally:
        sync_engine.dispose()


def test_upgrade_head_and_schema_matches_metadata(monkeypatch):
    url = _require_db()
    sync_url = _with_driver(url, "psycopg2")

    # env.py usa get_settings(); força o banco de teste (não o secret/RDS dev).
    test_settings = config.Settings(_env_file=None, database_url=sync_url)
    monkeypatch.setattr(config, "get_settings", lambda: test_settings)

    sync_engine = create_engine(sync_url)
    try:
        # Estado limpo + dublê de public.users (referenciado por j0e1f2a3b4c5).
        with sync_engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS personas CASCADE"))
            conn.execute(text("CREATE SCHEMA IF NOT EXISTS public"))
            conn.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS public.users ("
                    "id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "
                    "email text, keycloak_id text, tenant_id text)"
                )
            )

        cfg = Config(str(_PROJECT_ROOT / "alembic.ini"))
        command.upgrade(cfg, "head")

        insp = inspect(sync_engine)
        with sync_engine.connect() as conn:
            current = conn.exec_driver_sql(
                "SELECT version_num FROM personas.alembic_version"
            ).scalar()
        assert current == _HEAD

        db_tables = set(insp.get_table_names(schema="personas"))
        model_tables = {t.name for t in ORMBase.metadata.tables.values()}
        assert model_tables.issubset(db_tables), model_tables - db_tables

        # FKs criadas pela k1f2a3b4c5d6.
        with sync_engine.connect() as conn:
            fks = set(
                conn.execute(
                    text(
                        "SELECT constraint_name FROM information_schema.table_constraints "
                        "WHERE table_schema = 'personas' AND constraint_type = 'FOREIGN KEY'"
                    )
                ).scalars()
            )
        assert _EXPECTED_FKS.issubset(fks), _EXPECTED_FKS - fks

        # p6i7d8e9f0a1: a coluna-ponte saiu. O join entre o custo do roteiro e o
        # da pesquisa deixou de existir porque os dois passaram a compartilhar um
        # `correlation_id` — a coluna vazia so convidaria a reintroduzi-lo.
        with sync_engine.connect() as conn:
            colunas_entrevistas = set(
                conn.execute(
                    text(
                        "SELECT column_name FROM information_schema.columns "
                        "WHERE table_schema='personas' AND table_name='entrevistas'"
                    )
                ).scalars()
            )
        assert "setup_correlation_id" not in colunas_entrevistas
        # v2o3q4r5s6t7: o questionário do rascunho e o grupo do setup.
        assert {"questionario", "grupo_id"} <= colunas_entrevistas

        # w3p4q5r6s7t8: a biblioteca de questionários (u1n2i3d4e5f6) saiu; o
        # reaproveitamento vem de `entrevistas.questionario`.
        assert "questionarios_salvos" not in insp.get_table_names(schema="personas")

        # user_id alinhado para uuid nas 4 tabelas.
        with sync_engine.connect() as conn:
            for t in _UUID_USER_ID_TABLES:
                dtype = conn.execute(
                    text(
                        "SELECT data_type FROM information_schema.columns "
                        "WHERE table_schema='personas' AND table_name=:t AND column_name='user_id'"
                    ),
                    {"t": t},
                ).scalar()
                assert dtype == "uuid", (t, dtype)
    finally:
        sync_engine.dispose()


def test_downgrade_reverts_fks_and_user_id(monkeypatch):
    """downgrade da head remove as 12 FKs e reverte user_id para varchar."""
    url = _require_db()
    sync_url = _with_driver(url, "psycopg2")

    test_settings = config.Settings(_env_file=None, database_url=sync_url)
    monkeypatch.setattr(config, "get_settings", lambda: test_settings)

    sync_engine = create_engine(sync_url)
    try:
        with sync_engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS personas CASCADE"))
            conn.execute(text("CREATE SCHEMA IF NOT EXISTS public"))
            conn.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS public.users ("
                    "id uuid PRIMARY KEY DEFAULT gen_random_uuid(), "
                    "email text, keycloak_id text, tenant_id text)"
                )
            )

        cfg = Config(str(_PROJECT_ROOT / "alembic.ini"))
        command.upgrade(cfg, "head")
        command.downgrade(cfg, _PREV_HEAD)

        with sync_engine.connect() as conn:
            current = conn.exec_driver_sql(
                "SELECT version_num FROM personas.alembic_version"
            ).scalar()
            assert current == _PREV_HEAD

            fks = set(
                conn.execute(
                    text(
                        "SELECT constraint_name FROM information_schema.table_constraints "
                        "WHERE table_schema = 'personas' AND constraint_type = 'FOREIGN KEY'"
                    )
                ).scalars()
            )
            assert not (_EXPECTED_FKS & fks), _EXPECTED_FKS & fks

            dtype = conn.execute(
                text(
                    "SELECT data_type FROM information_schema.columns "
                    "WHERE table_schema='personas' AND table_name='personas' "
                    "AND column_name='user_id'"
                )
            ).scalar()
            assert dtype == "character varying", dtype
    finally:
        sync_engine.dispose()
