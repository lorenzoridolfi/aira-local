"""Metadata do schema `ai_crew` — sem banco.

O que estes testes protegem é a decisão de isolamento: as tabelas do corpus versionado
nascem num schema PRÓPRIO, e o serviço se recusa a subir sem saber qual é. Criar tabela
no schema errado é silencioso e destrutivo, então a guarda vale um teste.
"""

from __future__ import annotations

import pytest

from ai_crew.models import SCHEMA, AiCrewBase, VersionMixin, _required_schema


def test_o_schema_vem_da_env_sem_default():
    assert _required_schema({"AI_CREW_DB_SCHEMA": "outro_schema"}) == "outro_schema"


@pytest.mark.parametrize("valor", [None, "", "   "])
def test_env_ausente_ou_vazia_levanta_nomeando_o_risco(valor):
    env = {} if valor is None else {"AI_CREW_DB_SCHEMA": valor}
    with pytest.raises(RuntimeError, match="AI_CREW_DB_SCHEMA"):
        _required_schema(env)


def test_a_metadata_e_propria_e_nao_a_do_orm_base():
    """`AiCrewBase` não pode compartilhar metadata com o `ORMBase` do serviço.

    Se compartilhasse, as tabelas do `ai_crew` nasceriam no schema `crew` — o modo de
    falhar mais caro desta feature, porque só apareceria no deploy.
    """
    from models import ORMBase

    assert AiCrewBase.metadata is not ORMBase.metadata
    assert AiCrewBase.metadata.schema == SCHEMA
    assert SCHEMA == "ai_crew"  # valor do `_TEST_ENV` do conftest


def test_o_mixin_de_versao_traz_o_cabecalho_completo():
    assert {"id", "version", "status", "content_hash", "created_at", "published_at"} <= set(
        vars(VersionMixin)
    )
