# Tasks: isolar Crew Engine flat no schema `crew`

> **STATUS (2026-07-23): CONCLUÍDO.** O usuário decidiu por (a) **schema `crew`
> isolado**. T1 (código), T2 (`alembic upgrade head` no RDS dev) e T3 (verificar boot)
> foram executados e verificados:
> - **CA-1** `crew.alembic_version = a1b2c3d4e5f6`; `crew.sessions` tem `error`;
>   índices `ix_crew_*`.
> - **CA-2** `ai_squad` inalterado (`alembic_version = d4e5f6a7b8c9`, mesmas 10 tabelas
>   do legacy, incluindo `checkpoint_*` do LangGraph e `catalog_*`).
> - **CA-3** `uvicorn main:app --app-dir src` sobe até `Application startup complete`,
>   sem `UndefinedColumnError`.
> - **CA-4** suíte hermética `138 passed` (22 falhas docs-skill pré-existentes).
>
> Nota: os nomes de índice da migration passaram a acompanhar o schema via f-string
> (`f"ix_{_SCHEMA}_..."`), pois o SQLAlchemy gera `ix_crew_*` para o schema `crew` —
> os literais `ix_ai_squad_*` divergiriam. Mudança ainda NÃO commitada.


Rodam em `apps/api-ai-squad/`. T1 é só código (reversível). T2 escreve no RDS dev
(additive) — **só após go explícito**. T3 verifica.

## T1 — Schema dinâmico na migration + default `crew`

- **What:** alinhar todas as fontes de schema para default `crew`, mantendo o
  override por `DB_SCHEMA`:
  - `alembic/versions/a1b2c3d4e5f6_sessions_artifacts_chat.py`: `import os` +
    `_SCHEMA = os.getenv("DB_SCHEMA", "crew")` (remove o literal `"ai_squad"`).
  - `src/config.py`: `db_schema: str = "crew"`.
  - `src/models.py`: `SCHEMA = os.getenv("DB_SCHEMA", "crew")`.
  - `conftest.py`: `SCHEMA = "crew"` (fixture `-m pg`).
  - `.env.example`: comentário `# DB_SCHEMA=crew`.
  - Ajustar docstrings que citam `ai_squad` como "o schema do serviço" (env.py,
    models.py, config.py) para refletir `crew` / "configurável".
- **Where:** os 5 arquivos acima.
- **Done when:** nenhum literal `"ai_squad"` sobra como schema de serviço no código
  (só como menção histórica ao legacy, se houver).
- **Depends on:** —
- **Tests:** CA-4 (suíte hermética não deve regredir).
- **Gate:** `.venv/bin/python -m pytest tests -q` → `138 passed` (mesmo baseline);
  `grep -rn '"ai_squad"' src/ alembic/ conftest.py` sem hits de schema de serviço.

## T2 — Aplicar a migration no RDS dev (schema `crew`)  ⚠ escrita em infra

- **What:** snapshot do `ai_squad` (antes), rodar `alembic upgrade head`, snapshot
  depois.
- **Whereः** `apps/api-ai-squad/` (usa a `DATABASE_URL` do secret).
- **Steps:**
  1. Snapshot pré: `ai_squad.alembic_version` + lista de tabelas de `ai_squad`.
  2. `.venv/bin/python -m alembic upgrade head` → cria `crew` + tabelas + version.
  3. Snapshot pós: confirmar `ai_squad` idêntico; `crew` criado.
- **Done when:** `crew.alembic_version = a1b2c3d4e5f6`; `crew.sessions` tem `error`.
- **Depends on:** T1
- **Tests:** CA-1, CA-2.
- **Gate:** introspecção confirma CA-1 e CA-2 (ai_squad inalterado).

## T3 — Verificar boot

- **What:** subir o serviço e confirmar startup completo.
- **Where:** `apps/api-ai-squad/`.
- **Steps:** `uvicorn main:app --app-dir src --port 5803` por alguns segundos;
  procurar `Application startup complete` e ausência de `UndefinedColumnError`.
- **Done when:** CA-3 verde.
- **Depends on:** T2
- **Tests:** CA-3.
- **Gate:** log de boot limpo.

## Ordem

T1 → **[pausa/go]** → T2 → T3.
