# api-personas: Remover SQLite — PostgreSQL exclusivo

## Contexto

SQLite foi o backend original de dev. Após a migração para PostgreSQL e a introdução do schema `personas`, o SQLite já não funciona nos testes (SQLite não suporta schemas nomeados — `Base.metadata.create_all` falha com `schema="personas"`). O objetivo é remover qualquer vestígio de SQLite do código de produção e adaptar os testes para usar PostgreSQL.

## Requisitos

| ID | Arquivo | Descrição | Status |
|----|---------|-----------|--------|
| REQ-01 | `config.py` | Remover `DB_PATH`; remover branch `if sqlite`; `DATABASE_URL` sem fallback SQLite — se não for `postgresql*` levanta `ValueError` | ✅ |
| REQ-02 | `config.py` | Atualizar mensagem de erro para mencionar apenas `postgresql://` | ✅ |
| REQ-03 | `database.py` | Remover branch `if url.startswith("sqlite")`; `_build_engine` usa sempre `pool_size`/`max_overflow` | ✅ |
| REQ-04 | `main.py` | Remover `Base.metadata.create_all(engine)` do startup — Alembic é a única fonte de verdade | ✅ |
| REQ-05 | `tests/conftest.py` | Substituir engine SQLite in-memory por conexão PostgreSQL com isolamento por transação (rollback ao fim de cada teste) | ✅ |
| REQ-06 | `tests/conftest.py` | Criar schema `personas` antes de `create_all` na fixture | ✅ |
| REQ-07 | `tests/test_database.py` | Remover testes `sqlite_*` | ✅ |
| REQ-08 | `tests/test_config.py` | Substituir `sqlite:///:memory:` por `postgresql://aira:aira@localhost:5432/aira`; remover `test_sqlite_log_contem_sqlite` | ✅ |
| REQ-09 | `.env.example` | Remover linha de exemplo SQLite | ✅ |

## Desvios de implementação

- **`DADOS_DIR` mantido**: a spec original previa remover `DADOS_DIR` junto com `DB_PATH`. `DADOS_DIR` **não foi removido** pois ainda é usado pelos services: `services/entrevista.py` (upload de arquivos) e `services/processar.py` (path do questionário JSON). Apenas `DB_PATH` (`settings.db`) foi removido.

- **`test_isolation.py` e `test_entrevista_iniciar_v2.py` também corrigidos**: esses arquivos têm suas próprias fixtures SQLite locais (não usam o `conftest.py`). Ambos foram migrados para PostgreSQL. A spec original não os incluía no escopo, mas eram necessários para a suite passar.

- **Testes com `TestClient` usam TRUNCATE, não rollback**: os testes `test_isolation.py` e `test_entrevista_iniciar_v2.py` usam `fastapi.testclient.TestClient`, que cria threads separados. O padrão "transaction rollback" do `conftest.py` não funciona para esses casos (dados em transação aberta não são visíveis em outras conexões/threads). Nesses testes, o `_get_session` faz `commit()` real e o teardown faz `TRUNCATE ... CASCADE` em todas as tabelas do schema `personas`.

## Arquivos modificados

| Arquivo | Mudança |
|---------|---------|
| `config.py` | Remove `DB_PATH`; mantém `DADOS_DIR`; remove branch SQLite; ValueError se não PostgreSQL |
| `database.py` | Remove branch SQLite; `_build_engine` simplificado |
| `main.py` | Remove `Base.metadata.create_all` do startup |
| `.env.example` | Remove exemplo SQLite |
| `tests/conftest.py` | PostgreSQL com rollback por transação |
| `tests/test_database.py` | Remove 3 testes `sqlite_*` |
| `tests/test_config.py` | URLs `sqlite:///:memory:` → PostgreSQL; remove `test_sqlite_log_contem_sqlite` |
| `tests/test_isolation.py` | PostgreSQL com commit real + TRUNCATE no teardown |
| `tests/test_entrevista_iniciar_v2.py` | PostgreSQL com commit real + TRUNCATE no teardown |

## Resultado

- `AWS_SECRET_NAME="" DATABASE_URL="postgresql://aira:aira@localhost:5432/aira" pytest tests/` → **178/179 passando** (1 falha pré-existente: `test_chama_boto3_com_regiao_correta`)
- `config.py` levanta `ValueError` se `DATABASE_URL` não for PostgreSQL
- SQLite removido de toda a camada de produção e testes
