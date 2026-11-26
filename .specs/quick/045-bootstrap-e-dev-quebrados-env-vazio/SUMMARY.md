# 045 — Resumo

Quatro causas encadeadas, uma escondida atrás da outra:

| # | Onde | Causa | Correção |
|---|------|-------|----------|
| 1 | `scripts/dev/provision-aws.mjs` | merge dos `.env` por spread: `AZURE_OPENAI_API_KEY=` vazio no `apps/api-ai-squad/.env` (último da fila) apagava o valor da raiz | `mergeEnvNonEmpty`: vazio nunca sobrescreve valor preenchido |
| 2 | `apps/api-ai-squad/scripts/venv-utils.mjs` | `.venv` criado por `uv venv` não tem pip; script chamava `.venv/bin/pip` | `ensurePip()` via `ensurepip` + sempre `python -m pip` |
| 3 | `scripts/dev/provision-aws.mjs` | `.env` do squad (v4, Python) entrava no secret COMPARTILHADO com precedência máxima: `LOG_LEVEL=INFO`, `LLM_PROVIDER=azure_openai`, `JWT_*`, `REDIS_URL`… → zod do api-app/api-auth/api-gateway recusava no boot | do `.env` do squad entram só `CREW_*`/`AI_CREW_*` |
| 4 | `apps/api-ai-squad/src/config.py` | `load_dotenv` grava `''` para chaves vazias e o `setdefault` do secret não preenchia → `AZURE_OPENAI_*: obrigatória` | `_apply_secret_to_env` trata env vazia como ausente (+ teste) |

**Verificação:** `pnpm infra:bootstrap` conclui; `pnpm dev` sobe os 7 serviços (squad `Application startup complete`, gateway listening, api-app/api-auth `Nest application successfully started`, personas, web, docs). `tests/test_config_secret_env.py`: 5 passed.

**Fora do escopo (pré-existente):** aviso do pip `langchain-openai 1.7.0 requires openai>=2.45.0` (requirements do squad); fila `aira-orchestration-local` não provisionada pelo bootstrap da main (`pnpm infra:provision-orchestration`).
