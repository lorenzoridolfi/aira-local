"""Ambiente Alembic — migrations do schema dedicado do serviço (default `crew`).

Adaptado do `api-ai-squad-legacy` ao layout flat deste protótipo:

- o schema vem de `settings.db_schema` (não é literal);
- a URL vem de `settings.sync_database_url` (psycopg2) — o app roda asyncpg, mas o
  Alembic usa engine SÍNCRONA;
- `get_settings()` valida a `DATABASE_URL` (fail-loud) — o Alembic lê a MESMA fonte
  que o app (AWS Secret Manager, ou `AI_SQUAD_TEST_DB` para a suíte `-m pg`).

`version_table_schema` aponta para o schema do serviço: o `alembic_version` mora em
`crew` (isolado do `ai_squad` do legacy), nunca no `public`. Uma cabeça só, mesmo com os
dois schemas — duas histórias exigiriam `upgrade heads` no entrypoint, no CI e no
`migrate.mjs`.
"""

from logging.config import fileConfig

import sqlalchemy as sa
from alembic import context
from sqlalchemy import create_engine

# ⚠ ORDEM IMPORTA, e o ordenador automático a quebra. `config` é quem injeta o secret da
# plataforma em `os.environ`; `models` e `ai_crew.models` leem env NO IMPORT e falham alto
# se faltar. Importar qualquer um deles ANTES de `config` quebra o Alembic em todo
# ambiente que dependa do secret — nenhuma migration sobe, nem as que não os tocam.
#
# `models` sobrevivia por sorte alfabética (`config` < `models`). `ai_crew` ordena ANTES
# de `config`, e foi exatamente assim que quebrou: medido em 2026-09-01, com a chave já
# presente no secret de dev e o import estourando mesmo assim. Daí o bloco fixo.
# isort: off
from config import get_settings

from ai_crew.models import SCHEMA as _AI_CREW_SCHEMA
from ai_crew.models import AiCrewBase  # registra a 2ª metadata
from models import ORMBase  # registra a metadata

# isort: on

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# DUAS metadatas: o serviço tem dois schemas no mesmo banco. `ORMBase` está preso a
# `MetaData(schema=CREW_DB_SCHEMA)` e não comporta o corpus versionado, que mora em
# `AI_CREW_DB_SCHEMA` — daí a segunda base declarativa, não um `__table_args__`.
target_metadata = [ORMBase.metadata, AiCrewBase.metadata]

settings = get_settings()
_SCHEMA = settings.db_schema
_SCHEMAS = (_SCHEMA, _AI_CREW_SCHEMA)


def include_object(obj, name, type_, reflected, compare_to):  # noqa: ARG001
    """Só os schemas DESTE serviço entram no autogenerate.

    A assinatura é a que o Alembic chama; os três argumentos não usados ficam pelo
    contrato, não por descuido — daí o `noqa`.

    `include_schemas=True` faz o Alembic refletir o banco inteiro, e o banco é
    compartilhado: `ai_squad` (motor legado), `personas` e `public` também moram nele.
    Sem este filtro, todo `--autogenerate` proporia `DROP TABLE` para as tabelas dos
    outros apps — um diff destrutivo que passaria por "limpeza".
    """
    if type_ == "table":
        return obj.schema in _SCHEMAS
    return True

# Engine síncrona (psycopg2) — Alembic não roda sobre asyncpg.
engine = create_engine(settings.sync_database_url)


def run_migrations_offline() -> None:
    context.configure(
        url=str(engine.url),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        include_schemas=True,
        include_object=include_object,
        version_table_schema=_SCHEMA,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    with engine.connect() as connection:
        # O `alembic_version` mora no schema do serviço, logo o schema tem de existir
        # ANTES de o Alembic tentar lê-lo — não dá para deixar só a migration criá-lo.
        for _s in _SCHEMAS:
            connection.execute(sa.text(f'CREATE SCHEMA IF NOT EXISTS "{_s}"'))
        connection.commit()
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            include_schemas=True,
            include_object=include_object,
            version_table_schema=_SCHEMA,
        )
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
