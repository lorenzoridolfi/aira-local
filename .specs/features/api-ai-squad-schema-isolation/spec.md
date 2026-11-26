# Feature: api-ai-squad — isolar o Crew Engine flat em schema próprio (`crew`)

## Problema

No boot, `store.reconcile_interrupted()` faz
`UPDATE ai_squad.sessions SET status=…, error=…` e o Postgres responde
`column "error" of relation "sessions" does not exist` → `Application startup failed`.

**Causa raiz (não é o refactor de `src/`):** o Crew Engine flat resolve a
`DATABASE_URL` (do AWS Secret) para `aira-postgres-dev…/airadb`, schema **`ai_squad`**,
que **já pertence ao `api-ai-squad-legacy`** (LangGraph, rodando em dev). A tabela
`sessions` de lá é a do legacy (`title, team_slug, tenant_id, user_sub…`), sem `error`;
`alembic_version` está em `d4e5f6a7b8c9` (head do legacy), então a migration do flat
(`a1b2c3d4e5f6`, `down_revision=None`) nunca rodou ali.

## Decisão (confirmada com o usuário)

**Schema próprio no mesmo RDS dev.** O flat passa a usar o schema **`crew`** em
`airadb`, coexistindo com o `ai_squad` do legacy (que fica **intacto**). Sem Postgres
local; sem tocar/dropar nada do legacy. `ALTER TABLE ai_squad.sessions` está descartado.

## Requisitos

- **RF-1** O schema de serviço do flat passa a ser **`crew`** por padrão (não mais
  `ai_squad`), consistente em: `config.Settings.db_schema`, `models.SCHEMA`, e a
  **migration** (hoje `_SCHEMA="ai_squad"` literal — passa a ler `DB_SCHEMA` com
  default `crew`).
- **RF-2** A migration `a1b2c3d4e5f6` cria `sessions`/`artifacts`/`chat` (com a coluna
  `error`) no schema `crew`; `crew.alembic_version` fica isolado do legacy.
- **RF-3** O schema/tabelas/`alembic_version` do legacy em `ai_squad` **não são
  alterados**.
- **RF-4** `DB_SCHEMA` continua overridável por env (para a suíte `-m pg` e futuros
  ambientes); `conftest.SCHEMA` acompanha o novo default `crew`.
- **RF-5** O boot completa (`reconcile_interrupted` roda sem erro) após a migration.

## Critérios de aceite

- **CA-1** `crew.sessions` existe com a coluna `error`; `crew.alembic_version =
  a1b2c3d4e5f6`.
- **CA-2** `ai_squad` permanece inalterado: `ai_squad.alembic_version = d4e5f6a7b8c9`
  e as tabelas do legacy seguem lá (verificação antes/depois).
- **CA-3** `uvicorn main:app --app-dir src` sobe até `Application startup complete`
  (sem o `UndefinedColumnError`).
- **CA-4** Suíte default sem regressão: `138 passed` (baseline; 22 falhas
  pré-existentes de docs-skill permanecem, não relacionadas).

## Fora de escopo

- Postgres local / mudar a fonte da `DATABASE_URL` (segue vindo do secret).
- Descontinuar o legacy ou migrar dados entre schemas.
- Alterar o comportamento de negócio, rotas ou LLM.

## Riscos

- **R-1 (escrita em RDS dev compartilhado):** a migration cria o schema `crew` no
  `airadb` de dev. Additive (não toca `ai_squad`), mas é infra compartilhada —
  requer go explícito antes de `alembic upgrade head`. Mitigado por CA-2 (snapshot
  do `ai_squad` antes/depois).
- **R-2 (default de schema alterado):** trocar o default `ai_squad`→`crew` afeta
  qualquer ambiente que dependia do default. Como só este app usa esses models e ele
  estava colidindo, é o comportamento desejado. `conftest.SCHEMA` alinhado (RF-4).
