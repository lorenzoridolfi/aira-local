"""Unit de `adapters.persistence.models` — shape da metadata (sem PG).

Garante que o ORM espelha o schema `personas` do serviço original: tabelas,
schema, índices, server_default do tenant e o tipo ARRAY de `tags`. O drift-check
real (metadata vs schema gerado pelo Alembic) é feito na integração PG (T05).
"""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from personas_sinteticas_quali.adapters.persistence import models
from personas_sinteticas_quali.adapters.persistence.models import DEV_TENANT_ID, ORMBase

_EXPECTED_TABLES = {
    "grupos_persona",
    "settings",
    "personas",
    "entrevistas",
    "respostas_entrevista",
    "sinteses_entrevista",
    "sinteses_perguntas",
    "sinteses_gerais_entrevista",
    "preview_personas",
    "entrevista_persona_status",
    "llm_call",
}

# Colunas indexadas esperadas por tabela (index=True no original).
_EXPECTED_INDEXED = {
    "grupos_persona": {"user_id", "tenant_id"},
    "personas": {"grupo_id", "user_id", "tenant_id"},
    "entrevistas": {"user_id", "tenant_id", "deletado_em"},
    "respostas_entrevista": {"entrevista_id", "persona_id"},
    "sinteses_entrevista": {"entrevista_id"},
    "sinteses_perguntas": {"entrevista_id"},
    "sinteses_gerais_entrevista": {"entrevista_id"},
    "preview_personas": {"user_id", "tenant_id"},
    "entrevista_persona_status": {"entrevista_id"},
    "llm_call": {
        "grupo_id", "created_at", "persona_id", "tenant_id", "user_id", "operation",
        "entrevista_id",
    },
}

_TABLES = {t.name: t for t in ORMBase.metadata.tables.values()}


def test_dev_tenant_id_constant():
    assert DEV_TENANT_ID == "00000000-0000-0000-0000-000000000000"


def test_all_tables_present():
    assert set(_TABLES) == _EXPECTED_TABLES


def test_all_tables_in_personas_schema():
    for t in _TABLES.values():
        assert t.schema == "personas", t.name


def test_expected_indexes():
    for table_name, cols in _EXPECTED_INDEXED.items():
        table = _TABLES[table_name]
        indexed = {c.name for idx in table.indexes for c in idx.columns}
        assert cols.issubset(indexed), (table_name, cols - indexed)


def test_tenant_id_server_default():
    for table_name in ("grupos_persona", "personas", "preview_personas"):
        col = _TABLES[table_name].c["tenant_id"]
        assert col.nullable is False
        assert col.server_default is not None
        assert DEV_TENANT_ID in str(col.server_default.arg)


def test_tags_is_array():
    tags = _TABLES["grupos_persona"].c["tags"]
    assert isinstance(tags.type, sa.ARRAY)


def test_entrevistas_tags_is_array_nullable():
    # Mesma forma do grupo: a tela trata as duas listas de tags igual.
    tags = _TABLES["entrevistas"].c["tags"]
    assert isinstance(tags.type, sa.ARRAY)
    assert tags.nullable


def test_entrevistas_questionario_jsonb_e_grupo_id_nullable():
    # O rascunho nasce sem questionário; as pesquisas antigas não têm nenhum dos dois.
    t = _TABLES["entrevistas"]
    assert isinstance(t.c["questionario"].type, JSONB)
    assert t.c["questionario"].nullable
    assert t.c["grupo_id"].type.length == 36
    assert t.c["grupo_id"].nullable


def test_primary_keys_are_string36():
    # Todas as PKs de negócio são String(36) exceto settings (key String(255)).
    # `llm_call` é log (não entidade de negócio): PK uuid nativo, testada abaixo.
    for name, table in _TABLES.items():
        if name == "llm_call":
            continue
        pk_cols = list(table.primary_key.columns)
        assert len(pk_cols) == 1, name
        length = getattr(pk_cols[0].type, "length", None)
        assert length == (255 if name == "settings" else 36), name


def test_llm_call_pk_uuid_sem_fk_e_status_restrito():
    """O log sobrevive a deletes (sem FK) e só aceita status ok/error (PRL-01/02)."""
    table = _TABLES["llm_call"]
    (pk,) = list(table.primary_key.columns)
    assert isinstance(pk.type, sa.Uuid)
    assert not table.foreign_keys
    checks = [c for c in table.constraints if isinstance(c, sa.CheckConstraint)]
    assert any("'ok', 'error'" in str(c.sqltext) for c in checks)
    for coluna in ("input", "request_meta", "output"):
        assert isinstance(table.c[coluna].type, JSONB), coluna
    assert table.c["output"].nullable
    assert not table.c["input"].nullable
    assert table.c["created_at"].type.timezone is True


def test_llm_call_entrevista_id_texto_nullable_com_indice_por_data():
    """Relatório por pesquisa (PRP-01): `(entrevista_id, created_at)`, sem FK."""
    table = _TABLES["llm_call"]
    col = table.c["entrevista_id"]
    assert isinstance(col.type, sa.Text) and col.nullable
    (idx,) = [i for i in table.indexes if i.name == "ix_llm_call_entrevista_created"]
    assert [c.name for c in idx.columns] == ["entrevista_id", "created_at"]


def test_models_export_all_entities():
    for cls in (
        "GrupoPersona", "Setting", "Persona", "Entrevista", "RespostaEntrevista",
        "SinteseEntrevista", "SintesePergunta", "SinteseGeralEntrevista",
        "PreviewPersona", "EntrevistaPersonaStatus",
    ):
        assert hasattr(models, cls)
