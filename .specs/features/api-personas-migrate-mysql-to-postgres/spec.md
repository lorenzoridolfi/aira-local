# api-personas: Migrar MySQL → PostgreSQL

## Contexto

A `api-personas-sinteticas-quali` é um serviço Python (FastAPI + SQLAlchemy + Alembic) que usava MySQL como banco de dados. O restante da plataforma usa PostgreSQL (porta 5432, container `aira-postgres` no `docker-compose.yml` raiz). Esta spec cobre a troca do driver e das configurações para PostgreSQL.

## Requisitos

| ID | Descrição | Status |
|----|-----------|--------|
| REQ-01 | O driver MySQL (`PyMySQL`) deve ser substituído por `psycopg2-binary` | ✅ |
| REQ-02 | `config.py` deve aceitar URLs com prefixo `postgresql://` e `postgresql+psycopg2://` | ✅ |
| REQ-03 | `config.py` deve expor `DB_BACKEND = "postgresql"` e log correto para URLs PostgreSQL | ✅ |
| REQ-04 | URLs `mysql://` ou `mysql+pymysql://` devem continuar levantando `ValueError` | ✅ |
| REQ-05 | `models.py` deve remover o import da dialect MySQL; colunas `MediumText` viram `Text` nativo | ✅ |
| REQ-06 | `docker-compose.yml` da app deve trocar o serviço `mysql` por `postgres` na porta 5432 | ✅ |
| REQ-07 | `.env.example` deve substituir os exemplos MySQL por exemplos PostgreSQL | ✅ |
| REQ-08 | Os testes em `test_database.py` e `test_config.py` devem cobrir PostgreSQL no lugar de MySQL | ✅ |

## Desvios de implementação

- **Alembic migrations modificadas**: a spec previa que os arquivos `alembic/versions/` não precisariam de alteração (`with_variant(MEDIUMTEXT, "mysql")` recai em `TEXT`). Na prática foram modificados para remover os imports MySQL — especialmente necessário para o trabalho subsequente do schema `personas`.
- **`database.py` modificado**: a spec dizia "sem mudança necessária". Foi modificado na spec seguinte (remoção do SQLite) para simplificar `_build_engine`.
- **Banco alvo**: inicialmente testado contra `aira_personas`, depois movido para o banco `aira` (compartilhado da plataforma) após identificar que o usuário apontava para esse banco no GUI.

## Arquivos modificados

| Arquivo | Mudança |
|---------|---------|
| `requirements.txt` | `PyMySQL>=1.1.0` → `psycopg2-binary>=2.9.0` |
| `config.py` | `elif` para `postgresql`; `DB_BACKEND = "postgresql"`; porta 5432 no log |
| `models.py` | Import `MEDIUMTEXT` removido; `MediumText = sa.Text()` |
| `docker-compose.yml` | `mysql:8.0` → `postgres:16-alpine` (porta 5432) |
| `.env.example` | Exemplos `mysql+pymysql://` → `postgresql://aira:aira@localhost:5432/aira` |
| `tests/test_database.py` | Testes `mysql_*` → `postgres_*`; URLs PostgreSQL |
| `tests/test_config.py` | `TestMysqlConfig` → `TestPostgresConfig`; `test_prefixo_invalido` valida que `mysql+pymysql://` levanta `ValueError` |

## Resultado

- `psycopg2-binary 2.9.12` instalado
- Schema `personas` criado no banco `aira` via Alembic
- 27/28 testes passando (1 falha pré-existente: `test_chama_boto3_com_regiao_correta`)
