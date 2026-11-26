# api-personas: Schema `personas` + remover prefixo `ps_`

## Contexto

Atualmente todas as tabelas ficam no schema `public` com prefixo `ps_`. O objetivo é organizar o banco criando um schema dedicado `personas` e simplificar os nomes das tabelas removendo o prefixo. O ambiente é dev-only, banco recém-criado, sem dados a preservar — as migrations existentes foram atualizadas in-place e o banco recriado.

## Mapeamento de nomes

| Antes | Depois |
|-------|--------|
| `public.ps_settings` | `personas.settings` |
| `public.ps_personas` | `personas.personas` |
| `public.ps_entrevistas` | `personas.entrevistas` |
| `public.ps_respostas_entrevista` | `personas.respostas_entrevista` |
| `public.ps_sinteses_entrevista` | `personas.sinteses_entrevista` |
| `public.ps_sinteses_perguntas` | `personas.sinteses_perguntas` |
| `public.ps_preview_personas` | `personas.preview_personas` |
| `public.ps_entrevista_persona_status` | `personas.entrevista_persona_status` |
| `public.ps_users` | `personas.users` |

## Requisitos

| ID | Descrição | Status |
|----|-----------|--------|
| REQ-01 | `models.py`: todos os 9 modelos devem ter `__table_args__ = {"schema": "personas"}` | ✅ |
| REQ-02 | `models.py`: `__tablename__` sem prefixo `ps_` | ✅ |
| REQ-03 | `a81d87e05bca_initial_schema.py`: `upgrade()` cria schema `personas` primeiro; tabelas/índices com `schema="personas"` | ✅ |
| REQ-04 | `a81d87e05bca_initial_schema.py`: limpar import `MEDIUMTEXT` | ✅ |
| REQ-05 | `b2c3d4e5f6a7_add_user_id_to_data_entities.py`: nomes sem `ps_`; `schema="personas"` em todas as operações | ✅ |
| REQ-06 | `c3d4e5f6a7b8_add_entrevista_persona_status.py`: nome sem `ps_`; `schema="personas"` | ✅ |
| REQ-07 | `alembic/env.py`: `include_schemas=True` + `version_table_schema="personas"` | ✅ |
| REQ-08 | Banco deve ser dropado e recriado; `alembic upgrade head` sem erros | ✅ |
| REQ-09 | 9 tabelas em `personas.*` após as migrations | ✅ |

## Desvios de implementação

- **`alembic/env.py` precisa criar o schema antes de configurar o contexto**: o Alembic tenta criar `personas.alembic_version` antes da primeira migration rodar (que é onde o `CREATE SCHEMA` estava). Solução: adicionar `connection.execute(text("CREATE SCHEMA IF NOT EXISTS personas"))` + `connection.commit()` no `run_migrations_online()`, antes do `context.configure()`. Sem isso, o Alembic falha com `InvalidSchemaName: schema "personas" does not exist`.
- **Banco alvo**: a spec mencionava `aira_personas`. O banco final utilizado foi `aira` (banco compartilhado da plataforma) — `aira_personas` foi criado durante testes e removido posteriormente.
- **Testes com SQLite**: a spec dizia "sem alteração necessária". SQLite não suporta schemas nomeados, então os testes com SQLite foram quebrados por essa mudança e corrigidos na spec `api-personas-remove-sqlite`.

## Arquivos modificados

| Arquivo | Tipo de mudança |
|---------|----------------|
| `models.py` | 9× `__tablename__` sem `ps_`; `__table_args__ = {"schema": "personas"}` em 9 modelos |
| `alembic/versions/a81d87e05bca_initial_schema.py` | Schema + renomear tabelas/índices + limpar MEDIUMTEXT |
| `alembic/versions/b2c3d4e5f6a7_add_user_id_to_data_entities.py` | Schema + renomear tabelas/índices |
| `alembic/versions/c3d4e5f6a7b8_add_entrevista_persona_status.py` | Schema + renomear tabela |
| `alembic/env.py` | `include_schemas=True` + `version_table_schema="personas"` + `CREATE SCHEMA IF NOT EXISTS personas` antes do configure |

## Resultado

- `SELECT table_name FROM information_schema.tables WHERE table_schema = 'personas'` retorna 10 linhas (9 tabelas + `alembic_version`)
- `alembic upgrade head` roda limpo no banco `aira`
