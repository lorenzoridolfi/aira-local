# Spec — Requisições /squad autenticadas via apiFetch (feature aira-squad)

## Problema

Ao abrir `/canvas/library`, todas as requisições `/squad/*` retornam **401**. A rota monta
o `LibraryView` dentro do `SquadCatalogProvider`, que dispara as leituras do catálogo no
mount. Os clientes da feature ativa `aira-squad` (`lib/squad-catalog.ts` e `lib/squad-engine.ts`)
falam com o gateway por `fetch` cru via `CREW_ENGINE_URL`, **sem anexar `Authorization: Bearer`**.
O gateway exige Bearer em `/squad/*` → 401.

A feature `aira-squad-legacy` já resolve isso threadando `useAuth().accessToken` para os
clientes. A `aira-squad` copiou o transporte cru sem auth — é a regressão a corrigir.

## Objetivo

Rotear as requisições `/squad` da feature `aira-squad` pela lib `apiFetch` (`src/lib/api.ts`),
que anexa o Bearer, faz retry single-flight no 401 e trata JSON/204. O `accessToken` vem do
`useAuth()` e é threaded pelos componentes/provider (padrão do legacy).

## Requisitos

- **R1** — `squad-catalog.ts`: todas as leituras (`listExperts`, `getExpert`, `listSquads`,
  `getSquad`, `getSuggestion`, `getTriageScript`, `getSquadEditCapability`) usam `apiFetch`
  com `token`, path `/squad/...`.
- **R2** — `squad-engine.ts`: todas as chamadas HTTP não-SSE (`sessionAlive`, `createSquadSession`,
  `approveSquadGate`, `patchSquadMode`, `askSquadSession`, `renameSquadSession`,
  `deleteSquadSession`, `listSquadSessions`, `getSquadSession`) usam `apiFetch` com `token`.
- **R3** — `SquadCatalogProvider` (`use-squad-catalog.tsx`) obtém `accessToken` do `useAuth()`
  e o passa aos clientes de catálogo; recarrega quando o token muda.
- **R4** — Componentes chamadores (`CanvasView`, `TriageView`, `SquadSessionsActivity`)
  obtêm `accessToken` do `useAuth()` e o passam aos clientes de engine.
- **R5** — Comportamento preservado:
  - `isEngineBusy` detecta 429 via `ApiError.status` (apiFetch lança `ApiError`, não `Error("respondeu 429")`).
  - `getSuggestion`/`getSquadEditCapability` continuam retornando `null`/`false` em 204.
- **R6** — Testes (`squad-catalog.test.ts`, `squad-engine.test.ts`, `squad-engine.create.test.ts`)
  atualizados e verdes; `tsc` sem novos erros.

## Fora de escopo

- **SSE `streamSquadSession`** (`EventSource`): não aceita header `Authorization` e não
  dispara em `/canvas/library`. Fica como pendência separada (token na query ou ticket),
  registrada na STATE.md.
- Feature `aira-squad-legacy` (já autenticada).
