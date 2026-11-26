# Contexto & Decisões — Reescrita `api-personas-quali`

**Data:** 2026-07-04
**Origem:** `apps/api-personas-sinteticas-quali` (serviço em produção; ver `.specs/codebase/CODE_REFERENCE.md`)
**Esqueleto-alvo:** `apps/myapp` (FastAPI + arquitetura hexagonal ports & adapters)
**Novo projeto:** `apps/api-personas-quali`

## Decisões do usuário (gray areas resolvidas antes do plano)

| # | Decisão | Escolha | Implicação |
|---|---------|---------|------------|
| D1 | **Concorrência** | **Async completo (como myapp)** | `asyncpg` + SQLAlchemy async + UoW async; paralelismo de LLM/entrevistas via `asyncio.gather` + `httpx`/SDK async. Clientes OpenAI/Azure/Redis/SQS migram para variantes async. |
| D2 | **Escopo do plano** | **Incremental por fatias (P1→P3)** | P1 = personas+grupos CRUD + geração LLM (fatia vertical). P2 = entrevistas + síntese + PDF. P3 = orquestração assíncrona (SQS/lambda) + SSE tempo-real + settings/processar. Cada fase entregável e testável isolada. |
| D3 | **Banco / migrations** | **Drop-in: mesmo schema `personas` + Alembic existente** | Models espelham as tabelas atuais; reusa o histórico Alembic do serviço original. Nova API é substituta transparente (mesmo RDS/DB). Sem migração de dados. |
| D4 | **Motor psicográfico** (`camada_psicografica.py` + `gerador_personas.py`) | **Portar atrás de um port LLM, preservando prompts** | O motor vira um serviço de aplicação que depende do port `LLMClient`; prompts/corpora/etapas v3 preservados quase intactos para não regredir a qualidade das personas. |

## Princípios herdados do myapp (não negociáveis na reescrita)

- Dependências apontam sempre **para dentro**: `adapters → application → ports → domain`.
- `domain/` e `ports/` sem **nenhum** import de framework/SQLAlchemy/OpenAI.
- Um caso de uso = uma transação (Unit of Work).
- Nenhum objeto ORM vaza do adapter de persistência (mappers ORM ⇄ domínio na fronteira).
- Erros de domínio traduzidos para HTTP em um único `error_handlers`.
- `dependencies.py` como composition root; testes trocam implementações por fakes via `app.dependency_overrides`.
- Config via `pydantic-settings`.

## Restrições de compatibilidade (drop-in)

- Contrato HTTP **idêntico** ao atual: mesmos paths sob `/personas`, mesmos payloads/response models, mesmos status codes (incl. as duplicações `GET ""`/`GET "/"` anti-307 do hairpin do ALB).
- Mesma autenticação por *gateway trust* (headers `x-user-*`, `x-app-roles`, `x-customer-id`, `x-internal-token`).
- Mesmo schema Postgres `personas` e mesma `alembic_version` (schema `personas`).
- Mesmas variáveis de config/secret (`DATABASE_URL`, `OPENAI_*`, `AZURE_OPENAI_*`, `REDIS_*`, `SQS_*`, `SSE_*`, `INTERNAL_ORCHESTRATION_TOKEN`, etc.).

## Fora de escopo (ver spec.md)

- Frontend (`apps/web`) — inalterado; consome o mesmo contrato.
- Lambdas de orquestração (`aira-persona-generate`/`aira-orchestration`) — permanecem; a nova API só publica na SQS e lê do Redis.
- Caminhos legados mortos: CLI `generate_persona_flow.py`, `main()` de `camada_psicografica`, export/import SQLite (`settings/export-db`,`import-db`) — **não** reescrever (avaliar corte na P3).
