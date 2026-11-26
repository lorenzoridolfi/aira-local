# Design — ai-squad-via-gateway

## Topologia (antes → depois)

```
ANTES:  Front ──POST/SSE──► :5803 (api-ai-squad direto, sem auth)   ✗ viola a regra
DEPOIS: Front ──POST/SSE (Bearer)──► gateway /squad ──proxy──► API_AI_SQUAD_URL (:5803)
```

Gateway já pronto (`app.ts:217`): proxy `/squad` mantém o prefixo, `proxyPayloads:false`
(stream de corpo/resposta preservado, igual ao SSE de `/personas`).

## Componentes tocados

### 1. `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts` (núcleo)

- **Base URL:** trocar `import { AI_SQUAD_URL }` por `API_BASE` (de `@/lib/env`, =
  `VITE_API_URL`). Todas as URLs viram `${API_BASE}/squad/...`.
  - Em dev: `API_BASE=http://localhost:3000` (gateway) + `/squad/...`.
  - Em prod: `API_BASE=https://…/api` (gateway atrás do base-path) — o `rewriteUrl` do
    gateway tira o `/api`, o proxy mantém `/squad`. Consistente com personas.
- **Auth:** as funções públicas ganham um parâmetro `token: string | null`:
  - `analyzeSquad(challenge, token, h, signal)`
  - `selectSquad(sessionId, team, token, h, signal)`
  - `planSquad(sessionId, body, token, h, signal)`
  - `resumeSquad(sessionId, answer, token, h, signal)`
  - `getSquadDeliverable(sessionId, token)`
  - `drive(url, body, token, onFrame, signal)` injeta `Authorization: Bearer <token>`
    quando `token` presente.
- **401 → refresh → retry (R5):** em `drive()`, se `res.status === 401` (e ainda não
  retentou), chamar `requestSingleFlightRefresh()` (de `@/lib/auth-session`); com novo
  token, refazer a request uma vez. Espelha `doFetch` de `lib/api.ts`.
- `Content-Type: application/json` já é setado nas POSTs.

**Por que `API_BASE` e não `apiFetch`:** `apiFetch` devolve JSON já parseado; o cliente SSE
precisa do `Response` cru (`res.body.getReader()`). Mantemos o `drive()`/parser próprios e
só herdamos base-url + token + reforço 401.

### 2. Chamadores (repassam o token do `useAuth`)

- `AiSquadTriageView.tsx`: `const { accessToken } = useAuth();` → passar em `analyzeSquad`.
  `runAnalyze` já é `useCallback`; adicionar `accessToken` como dep.
- `CanvasView.tsx`: idem para `planSquad`, `resumeSquad`, `getSquadDeliverable`.
  Guardar o token num ref (`tokenRef`) se as chamadas partem de handlers memoizados que não
  querem recriar a cada refresh — ou incluir nas deps. Escolha na execução conforme o
  formato dos handlers existentes.

### 3. `apps/web/src/lib/env.ts` (limpeza — R3)

- Remover `AI_SQUAD_URL` e a doc de `VITE_AI_SQUAD_URL`.
- Manter `AI_SQUAD_ENABLED` (agora o "real" = via gateway).

### 4. `apps/web/.env.example` (R3)

- Remover a linha `VITE_AI_SQUAD_URL=...`. Manter `VITE_AI_SQUAD=1`.
- Nota: o caminho real agora usa `VITE_API_URL` (gateway).

### 5. `apps/api-gateway/src/config/constants.ts` (R4)

- `SQUAD: 30_000` → perfil de streaming. **Recomendação:** `SQUAD: 120_000` (alinha a
  PERSONAS, que também é LLM/streaming) — evita `bodyTimeout=0` para não deixar streams
  pendurados indefinidamente. Atualizar o comentário: "motor LangGraph SSE (analyze/plan/
  resume); 120s cobre o time-to-first-frame do LLM".

## Impacto em testes

- `ai-squad-engine.test.ts`: as chamadas passam a exigir `token`; asserts de URL agora
  batem em `API_BASE` + `/squad/...` e no header `Authorization`. Atualizar o mock de fetch.
- `squad-prefix.spec.ts` (gateway): permanece válido (valida prefixo). Comentário cita
  paths CRUD antigos (`/squad/agents`) — cosmético; opcional atualizar exemplos para
  `/squad/sessions/analyze`.

## Riscos / notas

- **Login obrigatório:** via gateway, sem sessão válida → 401. Em dev é preciso estar
  logado (Google). Aceitável e correto (era anônimo antes, o que a regra proíbe).
- **CORS:** front→gateway já configurado; some a necessidade do CORS próprio do :5803.
- **tenant-context/block-internal:** rodam antes do proxy; `/squad` não é `/app/internal`,
  passa livre. api-ai-squad ignora headers extras.
