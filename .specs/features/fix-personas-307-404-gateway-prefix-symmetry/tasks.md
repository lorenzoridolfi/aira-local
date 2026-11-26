# Tasks — Fix 307/404 personas (simetria de prefixo)

Ordem: T1–T4 são a correção (independentes entre si, mas T1 e T2/T3 são acopladas no deploy).
T5–T6 realinham testes. T7 é o gate final.

## T1 — Gateway: manter prefixo /personas (R1)
- **Where:** `apps/api-gateway/src/app.ts:177`
- **What:** `rewritePrefix: ''` → `rewritePrefix: '/personas'` no proxy de personas (linhas 174-183).
  Atualizar o comentário se houver, alinhando ao padrão do proxy `/auth` (linha 147).
- **Reuses:** padrão do proxy `auth` (`rewritePrefix:'/auth'`).
- **Done when:** proxy de personas mantém o prefixo no upstream.
- **Tests:** spec do gateway (T6).
- **Gate:** `pnpm --filter @aira/api-gateway test` verde.

## T2 — Backend: montar routers de negócio sob /personas (R2, R4)
- **Where:** `apps/api-personas-sinteticas-quali/main.py:49-54`
- **What:** adicionar `prefix="/personas"` aos 6 includes protegidos (settings, perguntas,
  processar, entrevistas, questionarios, personas), **mantendo a ordem** (personas por último
  por causa do curinga `/{persona_id}`). NÃO mexer nos 2 includes de `health` (raiz + `/personas`).
  Atualizar o comentário do bloco (hoje diz "montadas na raiz... gateway remove").
- **Done when:** `/personas/grupos`, `/personas/entrevistas`, `/personas/settings`,
  `/personas/{persona_id}` resolvem; `/grupos` (raiz) deixa de existir.
- **Tests:** pytest (T5).
- **Gate:** `pytest` verde (T7).

## T3 — Backend: listagem sem 307 (R3)
- **Where:** `apps/api-personas-sinteticas-quali/routes/personas.py:56,61`
- **What:** `@router.get("/")` → `@router.get("")` e `@router.post("/")` → `@router.post("")`.
  Com o prefixo de T2, a lista passa a responder exatamente em `GET/POST /personas` (sem redirect).
- **Done when:** `GET /personas` (sem barra) → 200, sem 307.
- **Tests:** pytest (T5).
- **Gate:** incluído no T7.

## T4 — Backend: uvicorn --proxy-headers (R5)
- **Where:** `apps/api-personas-sinteticas-quali/entrypoint.sh`
- **What:** `exec uvicorn main:app --host 0.0.0.0 --port 5802` →
  `exec uvicorn main:app --host 0.0.0.0 --port 5802 --proxy-headers --forwarded-allow-ips='*'`.
- **Done when:** redirects atrás do ALB preservam `https://`.
- **Tests:** validação manual no probe pós-deploy (não há teste unit de entrypoint).
- **Gate:** revisão visual + probe pós-deploy.

## T5 — Realinhar testes do backend (R6)
- **Where:** `apps/api-personas-sinteticas-quali/tests/` (ex.: `test_auth.py`,
  `test_entrevista_iniciar_v2.py`, `test_entrevista_rotas_edicao.py`, `test_isolation.py`)
- **What:** prefixar os paths chamados via TestClient com `/personas` (`client.get("/entrevistas")`
  → `client.get("/personas/entrevistas")`, `client.get("/")` → `client.get("/personas")`,
  `post("/questionarios/gerar")` → `post("/personas/questionarios/gerar")`, etc.). Health na raiz
  permanece `/health`.
- **Done when:** todos os paths de negócio nos testes batem com o novo prefixo.
- **Gate:** `pytest` verde (T7).

## T6 — Verificar/realinhar specs do gateway (R6)
- **Where:** `apps/api-gateway/src/__tests__/` (`health.spec.ts`, `tenant-context.spec.ts`,
  `auth.helpers.spec.ts` — citam personas)
- **What:** se algum asserta `rewritePrefix:''`/path encaminhado de personas, atualizar para
  `/personas`. Se só usam personas como nome de upstream/readiness, nenhuma mudança.
- **Done when:** specs refletem o novo comportamento.
- **Gate:** `pnpm --filter @aira/api-gateway test` verde.

## T7 — Gate final (R6) + plano de deploy (R7)
- **What:**
  - Backend: `cd apps/api-personas-sinteticas-quali && pytest`
  - Gateway: `pnpm --filter @aira/api-gateway test && pnpm --filter @aira/api-gateway build`
  - Documentar no MR: deployar imagens **api-gateway + api-personas juntas** (pipeline). Entre os
    deploys o estado é transitoriamente quebrado — prod já está quebrado, sem regressão.
- **Done when:** ambos os gates verdes; MR com nota de deploy coordenado.
- **Pós-deploy (validação):** probes autenticados em `/api/personas`, `/api/personas/grupos`,
  `/api/personas/entrevistas` → 200; `/personas` direto no ALB sem 307→http.

## Rastreabilidade
| Req | Tasks |
|-----|-------|
| R1  | T1, T6 |
| R2  | T2, T5 |
| R3  | T3, T5 |
| R4  | T2 |
| R5  | T4 |
| R6  | T5, T6, T7 |
| R7  | T7 |
