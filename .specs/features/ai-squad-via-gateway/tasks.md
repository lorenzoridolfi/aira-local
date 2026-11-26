# Tasks — ai-squad-via-gateway

**Status: T1–T7 EXECUTADAS ✅ (2026-07-17).** Gates: tsc web limpo · engine 13/13 ·
gateway 119/119 (inclui squad-prefix) · aira-squad 17 arquivos/120 testes. NÃO commitado.
UAT ponta-a-ponta bloqueada por ambiente (corpus CREW_CONTENT + LLM Azure/VPN).

Ordem por dependência. `[P]` = paralelizável com o par marcado.

---

## T1 — Engine: base no gateway + token + reforço 401
**What:** Rotear `ai-squad-engine.ts` pelo gateway e autenticar.
**Where:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts`
**Depends on:** —
**Reuses:** `API_BASE` de `@/lib/env`; `requestSingleFlightRefresh` de `@/lib/auth-session`.
**Steps:**
- Trocar import `AI_SQUAD_URL` → `API_BASE`; todas as URLs `${API_BASE}/squad/...`.
- Adicionar `token: string | null` a `analyzeSquad`, `selectSquad`, `planSquad`,
  `resumeSquad`, `getSquadDeliverable` e a `drive`.
- `drive` injeta `Authorization: Bearer <token>` quando presente.
- `drive`: em `401` (1ª vez), `requestSingleFlightRefresh()` → retry único com novo token.
**Done when:** compila; nenhuma referência a `AI_SQUAD_URL` no arquivo.
**Tests:** unit (T5).
**Gate:** `tsc` do web limpo.

## T2 — Chamador triagem repassa token
**What:** `AiSquadTriageView` passa `accessToken` ao `analyzeSquad`.
**Where:** `apps/web/src/features/aira-squad/AiSquadTriageView.tsx`
**Depends on:** T1
**Reuses:** `useAuth()` (`accessToken`).
**Done when:** `analyzeSquad(text, accessToken, handlers, signal)`; deps do `useCallback` ok.
**Gate:** `tsc` limpo.

## T3 — Chamador canvas repassa token
**What:** `CanvasView` passa `accessToken` a `planSquad`/`resumeSquad`/`getSquadDeliverable`.
**Where:** `apps/web/src/features/aira-squad/CanvasView.tsx`
**Depends on:** T1
**Reuses:** `useAuth()`; ref de token se os handlers memoizados exigirem.
**Done when:** as 3 chamadas enviam token; sem recriações indevidas de handler.
**Gate:** `tsc` limpo.

## T4 — Limpeza de config direta [P com T6]
**What:** Remover `AI_SQUAD_URL`/`VITE_AI_SQUAD_URL` do front.
**Where:** `apps/web/src/lib/env.ts`, `apps/web/.env.example` (e `.env.local`/`.env` se citarem).
**Depends on:** T1 (para não quebrar import)
**Done when:** `grep -rn "AI_SQUAD_URL" apps/web/src` vazio; `.env.example` sem
`VITE_AI_SQUAD_URL`; `VITE_AI_SQUAD` mantido.
**Gate:** `tsc` limpo.

## T5 — Atualizar teste do engine
**What:** Ajustar `ai-squad-engine.test.ts` para base do gateway + header Authorization.
**Where:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.test.ts`
**Depends on:** T1
**Done when:** asserts batem em `API_BASE`/`/squad/...` + `Authorization: Bearer`; cobre o
retry em 401 (ao menos um caso).
**Gate:** `pnpm --filter web test` verde (suite do engine).

## T6 — Gateway: timeout de streaming do squad [P com T4]
**What:** Corrigir `TIMEOUTS.SQUAD` e comentário.
**Where:** `apps/api-gateway/src/config/constants.ts`
**Depends on:** —
**Done when:** `SQUAD: 120_000` (perfil streaming) + comentário coerente ("motor LangGraph
SSE").
**Gate:** `pnpm --filter api-gateway test` verde (inclui `squad-prefix.spec.ts`).

## T7 — Gate final + verificação
**What:** Rodar suites e tsc; validar critérios de aceite A1–A4.
**Where:** repo.
**Depends on:** T1–T6
**Done when:** gateway e web verdes; `tsc` web limpo; `grep` de A1 vazio.
**Gate:** todos verdes.

---

### Verificação manual (UAT — bloqueada por ambiente)
Ponta-a-ponta real exige gateway + api-ai-squad de pé (corpus `CREW_CONTENT` + LLM
Azure/VPN). Fora do gate de código. Registrar como pendência.

### Commits sugeridos (atômicos)
1. `refactor(web): rotear ai-squad-engine pelo gateway com Bearer token` (T1,T2,T3,T5)
2. `chore(web): remover config de serviço direto AI_SQUAD_URL` (T4)
3. `fix(api-gateway): timeout de streaming para o proxy /squad (LangGraph SSE)` (T6)
