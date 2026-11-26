# Tasks — analyze-triage-frontend-integration

**Feature:** analyze-triage-frontend-integration · **Escopo:** Large
**Gate global:** `pnpm --filter web test` + `pnpm --filter web build` (tsc) verdes após cada task de código.
`[P]` = paralelizável (sem dependência com outras `[P]` do mesmo grupo).

---

## T1 — env: flag + URL + `.env.example`  ·  (AISQ-01)
- **What:** Em `src/lib/env.ts`, adicionar `AI_SQUAD_URL` (`import.meta.env.VITE_AI_SQUAD_URL ?? 'http://localhost:5803'`) e `AI_SQUAD_ENABLED` (`IS_DEV && import.meta.env.VITE_AI_SQUAD === '1'`), espelhando `CREW_ENGINE_*`. Documentar `VITE_AI_SQUAD` e `VITE_AI_SQUAD_URL` no `apps/web/.env.example`.
- **Where:** `src/lib/env.ts`, `apps/web/.env.example`
- **Depends on:** —
- **Reuses:** padrão `CREW_ENGINE_URL`/`CREW_ENGINE_ENABLED`
- **Done when:** ambas as constantes exportadas e tipadas; `.env.example` atualizado.
- **Tests:** tsc verde (sem teste dedicado — config).
- **Gate:** `tsc`.

## T2 — cliente `ai-squad-engine.ts` (parser SSE + analyze/plan/resume/select/deliverable)  ·  (AISQ-02)
- **What:** Novo módulo com o parser `sseFrames` (event-aware) e as funções `analyzeSquad`, `planSquad`, `resumeSquad`, `selectSquad`, `getSquadDeliverable` + tipos (seção 3 do design). Sem `Authorization`; base `AI_SQUAD_URL`; `AbortSignal` opcional; Promise resolve no fim do stream.
- **Where:** `src/features/aira-squad/lib/ai-squad-engine.ts`
- **Depends on:** T1
- **Reuses:** loop de leitura de `personas-sse.ts` (adaptado para `event:`+`data:`)
- **Done when:** todas as funções implementadas conforme assinaturas do design; nenhum acesso a mocks.
- **Tests:** T3 cobre.
- **Gate:** `tsc`.

## T3 — testes do cliente  ·  (AISQ-02)
- **What:** `ai-squad-engine.test.ts` (vitest, `vi.fn()`): mock de `fetch` devolvendo `Response` com `ReadableStream`. Casos: parse multi-linha e frame partido entre chunks; `analyzeSquad` ordem `meta→stage*→result` para `selected` e `options`; `planSquad` `update*→interrupt` e `update*→complete`; frame `error`→`onError`; `res.ok=false`→rejeita.
- **Where:** `src/features/aira-squad/lib/ai-squad-engine.test.ts`
- **Depends on:** T2
- **Done when:** todos os casos passam.
- **Gate:** `pnpm --filter web test` (arquivo verde).

## T4 — tipo do handoff no router state  ·  (AISQ-08)
- **What:** Em `types.ts`, adicionar `AiSquadHandoff { sessionId: string; team: string; challenge: string }` e incluir `aiSquad?: AiSquadHandoff` no tipo de state consumido por TriageView/CanvasView (ou tipar localmente nas views se preferir manter `types.ts` enxuto).
- **Where:** `src/features/aira-squad/types.ts`
- **Depends on:** —
- **Done when:** tipo disponível para import nas duas views.
- **Gate:** `tsc`.

## T5 — `AiSquadGateConfirm` (card de gate real)  ·  (AISQ-10)
- **What:** Novo componente para `SquadInterrupt`: `kind:"confirm"` → Aprovar/Ajustar; `choices` → 1 botão por escolha; orçamento (`reason`/`spent`) → confirmar/abortar. Toda interação vira `answer:string` via `onAnswer`.
- **Where:** `src/features/aira-squad/components/AiSquadGateConfirm.tsx`
- **Depends on:** T2 (tipo `SquadInterrupt`)
- **Reuses:** `Card`/`Button`/`Textarea` do `@aira/ui` (padrão do `SquadGateConfirm`)
- **Done when:** renderiza os 3 formatos e chama `onAnswer`.
- **Gate:** `tsc`.

## T6 — TriageView: ramo real (analyze + decisão + handoff)  ·  (AISQ-04, 05, 06, 07)
- **What:** Sob `AI_SQUAD_ENABLED`, substituir o disparo mock por `analyzeSquad(prompt)`: timeline de `stage`, render de `selected` (nome + Acionar) e `options` (prompt + seletor + Acionar), erro→retry, `handleSend`→re-analyze. Acionar → `navigate("/canvas", { state:{ aiSquad:{sessionId,team,challenge} }, replace:true })`. Guard StrictMode (abort do analyze anterior). Flag off = caminho mock intacto.
- **Where:** `src/features/aira-squad/TriageView.tsx`
- **Depends on:** T2, T4
- **Done when:** os dois caminhos de decisão funcionam e fazem o handoff correto; mock inalterado com flag off.
- **Tests:** UAT com `:5803` (T9); tsc/render.
- **Gate:** `tsc` + `pnpm --filter web test` (sem regressão).

## T7 — CanvasView: idle→triage no modo real  ·  (AISQ-03, 13)
- **What:** Em `handleSend` (idle), adicionar o ramo `AI_SQUAD_ENABLED` (precedência sobre `CREW_ENGINE_ENABLED`) que navega para `/canvas/triage` com `{prompt}` (seção 6 do design). Documentar a precedência em comentário.
- **Where:** `src/features/aira-squad/CanvasView.tsx`
- **Depends on:** T1
- **Done when:** com a flag on, enviar em idle leva à TriageView real; flags off = comportamento atual.
- **Gate:** `tsc` + `pnpm --filter web test`.

## T8 — CanvasView: execução real (plan/resume/deliverable + gate)  ·  (AISQ-09, 10, 11, 12, 13)
- **What:** Novo `useEffect` guardado por `AI_SQUAD_ENABLED && state.aiSquad`: chama `planSquad`, acumula `update{node}` como passos, exibe `AiSquadGateConfirm` no `interrupt` e chama `resumeSquad` na resposta, no `complete` busca `getSquadDeliverable` e mostra a lista de artefatos; trata `error`/queda sem travar; guard StrictMode por `sessionId`; cleanup aborta. Render do canvas real (passos + lista de artefatos) e `gateSlot` com o card novo.
- **Where:** `src/features/aira-squad/CanvasView.tsx`
- **Depends on:** T2, T4, T5, T7
- **Done when:** ciclo plan→(gate→resume)*→complete→deliverable renderiza; erros tratados; mock/protótipo intactos com flag off.
- **Tests:** UAT com `:5803` (T9).
- **Gate:** `tsc` + `pnpm --filter web test`.

## T9 — UAT ponta-a-ponta com o serviço real  ·  (todos)
- **What:** Subir `api-ai-squad` (`uvicorn main:app --app-dir src --port 5803`) e o web com `VITE_AI_SQUAD=1`. Validar: (a) enviar desafio no CanvasView → TriageView real; (b) caso `selected` e caso `options`; (c) acionar → plan streama nós; (d) gate → resume → segue; (e) complete → lista de artefatos; (f) erros (serviço fora, deliverable 404). Registrar evidências.
- **Where:** runtime
- **Depends on:** T6, T8
- **Done when:** todos os critérios de aceite da spec observados em runtime.
- **Gate:** checklist de aceite ✓.

## T10 — commit atômico + atualização de traceability
- **What:** Commit(s) por bloco lógico (env+cliente+testes; TriageView; CanvasView+gate). Atualizar Status na tabela de traceability da spec. Mensagem em PT-BR seguindo o padrão do repo.
- **Depends on:** T9
- **Gate:** `git status` limpo; spec atualizada.

---

## Grafo de dependências
```
T1 ─┬─ T2 ─┬─ T3
    │       ├─ T5 ─┐
    │       ├─ T6 ─┼─ T9 ─ T10
    ├─ T7 ─ T8 ────┘
T4 ─┴────────┘
```
Paralelizável após T2: **T3**, **T5**, **T6** `[P]` (arquivos distintos). T7 depende só de T1.
T8 fecha em CanvasView (depende de T2,T4,T5,T7). UAT (T9) por último.

## Ordem sugerida
T1 → T2 → [T3, T5, T6, T7 em paralelo] → T8 → T9 → T10

---

## Status da execução (2026-07-17)

| Task | Status | Nota |
|---|---|---|
| T1 env | ✅ Done | env.ts + .env.example |
| T2 cliente | ✅ Done | ai-squad-engine.ts |
| T3 testes | ✅ Done | 9 testes verdes |
| T4 tipo handoff | ✅ Done | AiSquadHandoff em types.ts |
| T5 gate card | ✅ Done | AiSquadGateConfirm.tsx |
| T6 TriageView | ✅ Done | dispatcher + AiSquadTriageView.tsx (mock intacto) |
| T7 CanvasView idle | ✅ Done | precedência de flag no handleSend |
| T8 CanvasView run | ✅ Done | plan/resume/deliverable + AiSquadRunCanvas |
| T9 UAT real | ⛔ Bloqueada | api-ai-squad não sobe no ambiente (corpus CREW_CONTENT externo ausente + LLM Azure sem VPN) |
| T10 commit | ⏸ Aguardando | segurar commit até o usuário confirmar |

**Gates de código:** `tsc --noEmit` ✓ · `vite build` ✓ · `aira-squad` 116/116 (inclui 9 novos) ✓ ·
8 falhas do monorepo confirmadas pré-existentes (via stash, idênticas sem as mudanças).

### Checklist de UAT manual (T9 — rodar quando o backend estiver no ar)
Pré: `api-ai-squad` em `:5803` (com CREW_CONFIG/CREW_CONTENT) e web com `VITE_AI_SQUAD=1`.
1. Enviar desafio no CanvasView (idle) → vai para /canvas/triage no modo real.
2. Ver a timeline de `stage` e a decisão: caso `selected` (Acionar direto) e caso `options` (escolher).
3. Acionar → CanvasView chama `plan`; nós (`update`) aparecem no canvas.
4. Gate (`interrupt`) → card AiSquadGateConfirm → responder → `resume` segue.
5. `complete` → lista de artefatos (deliverable).
6. Erros: serviço fora (`:5803` down), deliverable 404, gate de orçamento — UI não trava.
7. Flag off → comportamento mock/protótipo idêntico ao atual.
