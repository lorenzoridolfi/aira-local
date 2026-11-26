# Tasks — Front usa SOMENTE o team id do `/sessions/analyze` (zero mock)

Feature: `web-squad-slug-alignment` · Base: `spec.md` (decisões DR-1a + DR-2a) · Branch: `feat/api-ai-squad`

**Decisões travadas:** DR-1a (entregas de dados reais do backend) · DR-2a (crew-engine incluído).

Convenções: `[P]` = paralelizável (arquivos disjuntos). Cada task tem *Where / Reuses / Done when / Tests / Gate*.
Gate global de cada fase: `npx vitest run src/features/aira-squad` + `npx tsc --noEmit` (sem erro novo além do pré-existente em `AiSquadRunCanvas.test.tsx`).

---

## Fase 0 — Investigação (bloqueia T2/T3)

### T0.1 — Fonte real da aba Entregáveis
- **What:** Confirmar o dado real que substitui `MOCK_DELIVERIES`: `listSquadSessions` (api-ai-squad, `ai-squad-engine.ts:556`, `SquadSessionSummary{id,title,team,status,createdAt}`) e como a reidratação por `squadSessionId` (`CanvasView` `initialSquadSessionId`) renderiza o entregável (`getSquadDeliverable`). Verificar se a aba Atividades (`SquadSessionsActivity`, crew-engine) já cobre isso ou se Entregáveis é uma superfície distinta.
- **Done when:** Decidido: (a) qual `listSquadSessions` alimenta a aba (api-ai-squad vs crew-engine), (b) se "abrir entrega" passa a usar `squadSessionId` (reuso do fluxo real) em vez de `state.delivery`.
- **Saída:** nota curta em `context.md` (2-3 linhas) fixando a fonte. Sem código.

### T0.2 — Compatibilidade de slug crew-engine ↔ analyze → **RESOLVIDA por DR-2**
`context.md` DR-2: crew-engine e api-ai-squad são **o mesmo motor**. Não há incompatibilidade de slug (**R-B eliminado**). `DEFAULT_ENGINE_SQUAD` é default mock errado → eliminado. Consequência para T3.2: o start direto do crew-engine é **desligado** (rota vai à triagem real), pois `DEFAULT_ENGINE_SQUAD` é proibido e não há outra fonte de slug fora do analyze.

### T0.3 — Fonte do NAME de exibição → **RESOLVIDA por DR-2**
Sendo um motor só, o `name` vem do catálogo real do api-ai-squad (`analysis.selected.name`, `TeamSummary.name`, `SquadPayload.squad.name`). Onde a superfície só tem slug (`SquadSessionSummary.squad`, `meta.squad` dos readouts): resolver o `name` por slug via catálogo real; se indisponível, exibir o slug cru — nunca o rewrite `displaySquadName`. Ver `context.md`. Resta só T0.1 como investigação viva.

---

## Fase 1 — Remoção do código morto do mock  [pode começar já]

### T1.1 [P] — CanvasView: remover branch `initialTriage` + `startSquad` + `MOCK_SESSION_NAMES`
- **Where:** `features/aira-squad/CanvasView.tsx`
- **Reuses:** confirmado morto pelo mapeamento (ninguém seta `state.triage`).
- **Done when:** `startSquad`, `MOCK_SESSION_NAMES`, o branch `if (initialTriage)` (linhas ~736-742) e `session.triage`/`initialTriage` removidos; imports órfãos (`engineSquadFor`, `TriagePlan` se não usado) limpos.
- **Tests:** `CanvasView.test.tsx` (ajustar se algum caso dependia de triage mock).
- **Gate:** vitest CanvasView + tsc.

### T1.2 [P] — Remover `selectSquad` sem uso
- **Where:** `features/aira-squad/lib/ai-squad-engine.ts` (+ tipos `SelectHandlers`/`AnalyzeSelected` se órfãos).
- **Done when:** `selectSquad` e handlers exclusivos removidos; nenhum import quebrado.
- **Gate:** vitest aira-squad + tsc.

### T1.3 [P] — Remover `MOCK_SQUADS`
- **Where:** `mocks/aira-squad-mock-data.ts`, `mocks/index.ts`, comentário histórico em `CanvasView.tsx:964`.
- **Done when:** `MOCK_SQUADS` não existe mais; `MOCK_EXPERTS` permanece.
- **Gate:** tsc.

---

## Fase 2 — Entregáveis de dados reais (DR-1a) — depende de T0.1, T1.1

### T2.1 — Aba Entregáveis lista sessões reais
- **Where:** `features/aira-squad/library/LibrarySessions.tsx`
- **Reuses:** `listSquadSessions`, `getSquadDeliverable`, reidratação `squadSessionId` (fonte fixada em T0.1).
- **Done when:** `deliveries` deixa de vir de `MOCK_DELIVERIES`; a lista vem do backend; "abrir" navega com `squadSessionId` (fluxo real), não `state.delivery`.
- **Tests:** teste do `LibrarySessions` cobrindo lista real + open por sessionId (mockando `listSquadSessions`).
- **Gate:** vitest + tsc.

### T2.2 — Remover o path mock `initialDelivery` do CanvasView
- **Where:** `CanvasView.tsx` (branch `initialDelivery`, ~768-789) — se T2.1 passar a abrir por `squadSessionId`.
- **Done when:** `initialDelivery`/`session.delivery` e o `fetchTeam(delivery.squadId)` mock removidos; `HubDelivery`/`MOCK_DELIVERIES` sem consumidores.
- **Tests:** `CanvasView.test.tsx` — o caso "abre a entrega com cabeçalho do time" migra para o fluxo `squadSessionId`.
- **Gate:** vitest + tsc.

### T2.3 — Remover `MOCK_DELIVERIES` + tipo `HubDelivery` órfão
- **Where:** `mocks/aira-squad-mock-data.ts`, `mocks/index.ts`, `types.ts`.
- **Done when:** símbolos removidos; sem refs de runtime.
- **Gate:** tsc.

---

## Fase 3 — crew-engine (DR-2a) — depende de T0.2

### T3.1 — `rerun` usa slug persistido
- **Where:** `features/aira-squad/library/SquadSessionsActivity.tsx:332`
- **Done when:** `createSquadSession(s.challenge, s.squad)` (era `DEFAULT_ENGINE_SQUAD`); tratar `s.squad` nulo (não iniciar / mensagem) em vez de cair no default.
- **Tests:** teste do `rerun` cobrindo `s.squad` usado e o caso nulo.
- **Gate:** vitest + tsc.

### T3.2 — Desligar o start direto do crew-engine (SEM `DEFAULT_ENGINE_SQUAD`)
- **Where:** `CanvasView.tsx` (`handleSend` idle CREW `:677`; default `startSquadSession` `:435`).
- **Constraint (usuário 2026-07-21):** **PROIBIDO** usar `DEFAULT_ENGINE_SQUAD`. Como o path direto não tem slug de analyze, ele é **desligado**: no idle, o CREW passa a rotear para a triagem real (`/canvas/triage`), igual ao ramo `AI_SQUAD_ENABLED`.
- **Done when:** nenhuma referência a `DEFAULT_ENGINE_SQUAD` neste path; o parâmetro default de `startSquadSession` deixa de existir (quem chama passa o slug explícito vindo do fluxo real, ou o path é removido).
- **Tests:** cobrir o novo comportamento do path CREW idle (vai para triagem).
- **Gate:** vitest + tsc.

### T3.3 — Deletar `engine-squads.ts`: SEM `DEFAULT_ENGINE_SQUAD`, name vem do backend
- **Where:** `features/aira-squad/lib/engine-squads.ts` + `engine-squads.test.ts` + consumidores de `displaySquadName` (`SquadSessionsActivity.tsx` ×3, `readout-blocks.tsx:97`, `readout-markdown.ts:53,219`).
- **Constraint (usuário 2026-07-21):** **PROIBIDO** `DEFAULT_ENGINE_SQUAD` (eliminação incondicional). O nome de exibição do squad usa o **NAME retornado pelo backend** (fonte definida em T0.3), **não** o rewrite hardcoded `displaySquadName`.
- **Done when:** `engineSquadFor`, `ENGINE_SQUAD_BY_HUB`, `DEFAULT_ENGINE_SQUAD` e `displaySquadName` removidos → `engine-squads.ts` **deletado por inteiro**. Cada consumidor de `displaySquadName` passa a exibir o name do backend (T0.3) ou o slug cru (fallback honesto). `engine-squads.test.ts` removido.
- **Tests:** ajustar testes de `SquadSessionsActivity` e dos readouts que dependiam do rewrite "Innovation squad"→"Inovação".
- **Gate:** vitest + tsc.

---

## Fase 4 — Verificação final
- **T4.1** — Gate completo: `npx vitest run src/features/aira-squad` (esperado 230+ verdes) + `npx tsc --noEmit`.
- **T4.2** — `grep` de aceite (AC-1/AC-2): nenhum `squad-innovation-v3`, `MOCK_DELIVERIES`, `MOCK_SQUADS`, `engineSquadFor`, `startSquad`, `MOCK_SESSION_NAMES`, `selectSquad`, `DEFAULT_ENGINE_SQUAD`, `displaySquadName` em runtime. (`DEFAULT_ENGINE_SQUAD` e `displaySquadName` são eliminação **incondicional** — decisão do usuário.)

---

## Ordem e paralelismo
```
T0.1, T0.2, T0.3  (investigação — serial, rápido)
   └─> Fase 1 (T1.1‖T1.2‖T1.3)  [independe de T0, pode iniciar já]
         └─> Fase 2 (T2.1 → T2.2 → T2.3)   [após T0.1]
         └─> Fase 3 (T3.1‖T3.2 → T3.3)      [T3.2 após T0.2 · T3.3 após T0.3]
               └─> Fase 4
```

## Riscos herdados da spec
- **R-A** (T0.1) — se não houver superfície real de "entregável" pronta, T2 vira maior (ou cai no DR-1b como fallback — reabrir com você).
- ~~**R-B** (T0.2)~~ — **ELIMINADO** por DR-2 (crew-engine ≡ api-ai-squad, um motor só).
