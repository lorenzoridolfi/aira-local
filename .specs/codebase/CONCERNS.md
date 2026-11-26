# Concerns & Technical Debt

## High Priority

### 1. Limited E2E Test Coverage
- **Risk**: Regressions in cross-service flows go undetected
- **Affected**: Document upload → indexing → search flow; Auth SSO flow
- **Impact**: Production bugs from integration failures
- **Recommendation**: Add E2E suite for critical user journeys

### 2. No Test Coverage Thresholds
- **Risk**: Coverage can silently degrade
- **Affected**: All apps
- **Impact**: New features may ship undertested
- **Recommendation**: Set minimum thresholds (80% domain/application, 60% infrastructure)

### 3. api-app com 4 Configurações de Teste Simultâneas
- **Risk**: Jest (unit legado) + Vitest unit + Vitest integration + Vitest E2E em paralelo aumentam complexidade de manutenção e podem gerar comportamentos inconsistentes entre runners
- **Affected**: `apps/api-app` — `jest.config.ts`, `vitest.config.ts`, `vitest.integration.config.ts`, `vitest.e2e.config.ts`
- **Impact**: Desenvolvedor não sabe qual runner usar para novos testes; CI precisa rodar múltiplos comandos; decorator support via SWC só ativo no Vitest
- **Recommendation**: Completar migração dos unit tests para Vitest e remover `jest.config.ts`; manter apenas 3 configs Vitest (unit, integration, e2e)

## Medium Priority

### 4. Hardcoded Polling in Document Indexing Worker
- **Risk**: SQS polling at 1s interval + single worker → scalability bottleneck
- **Affected**: `apps/api-app` — `DocumentIndexingWorker`
- **Impact**: Backlog accumulation under load
- **Recommendation**: Move to Lambda-triggered SQS consumer or increase concurrency

### 5. Multiple Embedding Providers Without Unified Interface
- **Risk**: Model output dimension mismatch between providers can corrupt vector store
- **Affected**: pgvector store, RAG search quality
- **Impact**: Mixing providers on same index produces garbage similarity scores
- **Recommendation**: Lock embedding dimension per index; enforce at adapter level

### 6. Encrypted Vault Secrets in Repo
- **Risk**: Key leak exposes all secrets; .env.bak files with timestamps suggest manual process
- **Affected**: `scripts/dev/envs.enc`, multiple `.env.bak.*` files
- **Impact**: Security incident if vault key leaks
- **Recommendation**: Migrate to AWS Secrets Manager for all environments; clean up bak files

### 7. Frontend Test Coverage Ainda Incompleto
- **Risk**: Regressões de UI não detectadas em flows críticos
- **Affected**: `apps/web` — 37 arquivos de teste para uma SPA completa (melhora de 12, mas ainda baixo); features como research, workspaces, synthetic-users e upload chunked sem cobertura
- **Impact**: Features complexas sem testes unitários; mocks extensos (30+ arquivos) mascaram ausência de integração real
- **Recommendation**: Priorizar testes para flows críticos (upload chunked, workspace knowledge, research synthesis); considerar testes de integração com MSW para substituir mocks manuais

### 11. ~~api-personas-sinteticas-quali é MVP Scaffold Sem Features~~ (DESATUALIZADO 2026-06-29)
- **Atualização (2026-06-29):** não é mais scaffold. O serviço tem pipeline completo de geração de personas (rotas `personas/`, `entrevistas/`, `questionarios/`, `processar/`), provider OpenAI/Azure via `infra/llm_client`, structured output (`CamadaPsicografica`) e geração v3 (`PersonaSchemaV3`). Provider/modelo governados pelo Secret Manager (ver D-LMC-01). O risco original ("só /health") está obsoleto.
- **Resíduo**: ver Concerns #13 (pin do `openai`) e #14 (drift do Postgres de teste).

### 12. pgvector Refactor com Plano de Migração em Aberto
- **Risk**: `docs/PLAN_pgvector_refactor.md` no rag-pipeline-aws indica que a refatoração S3 Vectors → pgvector pode estar em progresso ou parcialmente completa
- **Affected**: `apps/rag-pipeline-aws` — tabela `rag_vectors`, lambda `embed_and_store`
- **Impact**: Se a migração não estiver completa, documentos indexados antes da refatoração podem estar em storage diferente dos indexados depois; busca semântica pode retornar resultados incompletos
- **Recommendation**: Verificar se a tabela `rag_vectors` está criada e populada no ambiente de prod/staging; confirmar que migrações Prisma incluem `rag_vectors` com RLS; arquivar `PLAN_pgvector_refactor.md` após validação

### 13. api-personas presa ao `openai==1.58.1` (Responses API ausente + bug de schema strict)
- **Risk**: O SDK pinado não tem a Responses API (necessária p/ `gpt-5+`) e seu `to_strict_json_schema` inlina `$ref` aninhado **sem** `additionalProperties:false` → Azure strict structured outputs rejeita (400)
- **Affected**: `apps/api-personas-sinteticas-quali` — `camada_psicografica._llm_structured`, scripts `metodologia_testes/generate_*`, `requirements.txt`
- **Impact**: Contornado em runtime por `_strict_response_format` (patch do schema) + guard `hasattr(client,"responses")`; sem o workaround a geração degradava para fallback JSON manual com 3 retries por chamada
- **Recommendation**: Avaliar upgrade `openai` ≥1.66 (corrige o bug na origem + habilita Responses API); remover o workaround quando feito (ver STATE.md L-LMC)

### 14. ~~Suíte pytest da api-personas depende de Postgres com schema migrado~~ ✅ RESOLVIDO (verificado 2026-08-20)
- **Risk (histórico)**: 26 testes (`test_db`/`test_isolation`/`test_entrevista_edicao`) falhavam com `column "grupo_id" of relation "personas" does not exist` — drift entre o schema esperado e o Postgres de teste
- **Resolução**: a própria recomendação foi implementada — `tests/integration/conftest.py:41-43` pula os testes de DB quando `PERSONAS_QUALI_TEST_DB` não está definida, e recria o schema `personas` por teste quando está (com guarda que **recusa** host RDS). Os arquivos citados foram reorganizados sob `tests/integration/`
- **Medição 2026-08-20**: `.venv/bin/pytest -q` → **330 passed, 82 skipped, 0 failed** (412 coletados). O gate default é **verde**; não há mais ruído de baseline mascarando regressão
- **O que sobra**: os 82 skips são cobertura de integração que só roda com banco. Não é risco de mascaramento — é cobertura condicional, e o CI a executa. Para rodar localmente: `docker compose up -d` no serviço + `PERSONAS_QUALI_TEST_DB=postgresql://aira:aira@localhost:5432/aira_personas`

### 15. `z.coerce.boolean()` em env/DTO inverte a semântica de flags (2 ocorrências vivas)
- **Risk**: `z.coerce.boolean()` é `Boolean(string)` — toda string não-vazia vira `true`, **incluindo `"false"` e `"0"`**. A flag fica presa ligada e a única forma de desligar é a string vazia. Falha em silêncio, e o comentário ao lado normalmente documenta o comportamento pretendido, não o real
- **Affected**:
  - `apps/api-auth/src/config/env.ts` — `COOKIE_SECURE` (marcado com `TODO` no arquivo): `COOKIE_SECURE=false` viraria `true` e o cookie ganharia `Secure` sobre http local. Hoje não morde porque a chave não está no `.env`
  - `apps/api-app/src/presentation/admin/customers/dto/list-tenant-usage.dto.ts:10` — `onlyIssues`: `?onlyIssues=false` vira `true` no filtro de admin
- **Impact**: já causou incidente — `RECAPTCHA_ENABLED=false` (valor que o próprio `.env.example` distribui para dev local) não desligava o captcha, e todo login local reprovava com `422 CAPTCHA_FAILED` sem pista. Corrigido só para essa chave em `fbdaab6d` (D-CAPTCHA-02)
- **Recommendation**: migrar as duas para o helper `envBoolean(default)` já existente em `apps/api-auth/src/config/env.ts` (respeita `false/0/no/off`, com fail-safe no default). Antes de trocar `COOKIE_SECURE`, revisar quem depende do comportamento atual em dev/homolog. Ver `L-ZODBOOL` no STATE.md

## Low Priority

### 8. Python Service Package Management
- **Risk**: `uv` is newer tool; team familiarity may vary
- **Affected**: `apps/api-personas-sinteticas-quali`, `apps/rag-pipeline-aws`
- **Impact**: Onboarding friction
- **Recommendation**: Document Python dev setup clearly

### 9. WebSocket Infrastructure Partially Wired
- **Risk**: DynamoDB + Lambda handlers exist but dispatch queue appears unused in main app
- **Affected**: `SQS_WEBSOCKET_DISPATCH_URL`, infra/lambdas/websocket-*
- **Impact**: Dead code / incomplete feature
- **Recommendation**: Complete integration or remove dead infrastructure

### 10. No Database Seeding for Integration Tests
- **Risk**: Tests may depend on manual data setup
- **Affected**: Integration test suite
- **Impact**: Flaky tests, hard to run locally
- **Recommendation**: Add test fixtures/seeding scripts

## Architecture Risks

| Area | Risk | Severity |
|------|------|----------|
| Multi-tenant RLS | Session variable bypass se middleware for pulado no api-app | High |
| pgvector em prod | Tabela `rag_vectors` com RLS exige `SET app.current_tenant_id` antes de cada query; falha silenciosa expõe dados cross-tenant | High |
| Step Functions timeout | Lambda de embedding pode exceder 15min em documentos grandes (muitos chunks) | Medium |
| Keycloak single point | Outage de auth bloqueia todos os serviços | Medium |
| api-personas sem autenticação própria | Serviço depende do gateway para validar JWT; se chamado diretamente, não há proteção | Medium |
