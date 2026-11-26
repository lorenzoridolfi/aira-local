# Iniciar Pesquisa (frontend) v2 — Tasks

**Spec**: `.specs/features/iniciar-pesquisa-frontend-v2/spec.md`
**Design**: `.specs/features/iniciar-pesquisa-frontend-v2/design.md`
**Status**: ✅ Done — 5/5 tasks (branch `feature/iniciar-pesquisa-frontend-v2`). P3 deferida.
**Testes da feature**: 20 passando (blocks-to-roteiro 4 · entrevistas-v2-sse 4 · ReviewContext 2 · use-iniciar-pesquisa 4 · QualiFormsView 6) · typecheck verde.
**Nota**: lint do web não executável neste ambiente (apps/web sem `eslint.config` próprio + bin ausente — pré-existente em `develop`). 2 testes falham na suíte web (`use-internal-members`, `CreateTenantModal`) — **pré-existentes**, sem relação com esta feature.
**Gate commands (web)**: `cd apps/web && pnpm test` (Vitest) · `pnpm typecheck` · `pnpm lint`
**Branch**: criar a partir de `develop` (não commitar em `develop` direto)

---

## Mapa de dependências / paralelismo

```
Phase 1 (Paralelo — arquivos + test files independentes):
  T1 [P]: blocks-to-roteiro.ts (+ test) ─────────┐
  T2 [P]: entrevistas-v2-sse.ts (+ test) ────────┤
  T3 [P]: ReviewContext entrevistaId/setter (+test)
                                                  ↓
Phase 2 (Sequencial — depende de T1,T2,T3):
  T4: use-iniciar-pesquisa.ts (+ test) ──────────►
                                                  ↓
Phase 3 (Sequencial — depende de T4):
  T5: wiring QualiFormsView (+ ajuste de teste)
```

T1, T2, T3 tocam arquivos distintos (e T3 edita `ReviewContext.tsx`, isolado) → paralelizáveis.
T4 importa os três. T5 consome o hook (T4).

---

## T1 — Mapper `blocks-to-roteiro.ts` [P]

**What**: Funções puras `blocksToRoteiro(blocks, scope)` e `roteiroToFile(roteiro)`.
**Where**: `apps/web/src/features/forms/lib/blocks-to-roteiro.ts` (novo) + `blocks-to-roteiro.test.ts` (novo)
**Depends on**: None
**Reuses**: tipo `QuestionnaireBlock` (`@/mocks`), `RoteiroEstruturado`/`RoteiroBloco` (`questionario-api.ts`); inverso de `roteiroToBlocks` (`entrevistas-api.ts:176-195`)
**Requirement**: IPF-01, IPF-02

**Done when**:
- [ ] `blocksToRoteiro` filtra por `scope`, mapeia `label`→`titulo_bloco`, `questions`→`perguntas`, preserva ordem
- [ ] `roteiroToFile` retorna `File` nome `roteiro.json`, type `application/json`, conteúdo = `JSON.stringify(roteiro)`
- [ ] Testes: filtra por scope (descarta outros grupos); ordem preservada; grupo sem blocos → `{blocos:[]}`; `roteiroToFile` produz nome/type corretos e JSON parseável com `{blocos:[...]}`
- [ ] Gate verde (typecheck + test)

**Tests**: unit (puro). **Gate**: quick → `cd apps/web && pnpm test src/features/forms/lib/blocks-to-roteiro.test.ts`
**Commit**: `feat(forms): add blocks-to-roteiro mapper for structured interview payload`

---

## T2 — Service SSE multipart `entrevistas-v2-sse.ts` [P]

**What**: `iniciarEntrevistaV2(form, {token, signal})` — async generator que faz POST multipart e emite eventos SSE tipados.
**Where**: `apps/web/src/features/research/services/entrevistas-v2-sse.ts` (novo) + `entrevistas-v2-sse.test.ts` (novo)
**Depends on**: None
**Reuses**: parser SSE de `personas-sse.ts:37-100` (**copiar** getReader/TextDecoder/buffer); `ApiError` de `@/lib/api`
**Requirement**: IPF-03, IPF-08

**Done when**:
- [ ] `fetch` para `/personas/entrevistas/v2/iniciar` com `method POST`, `body: form`, **sem** `Content-Type` no header
- [ ] Inclui `Authorization: Bearer <token>` quando `token` presente; passa `signal`
- [ ] `!res.ok` → `throw new ApiError(res.status, body)` (cobre 422 antes do stream)
- [ ] Parser linha-a-linha `data:` → `yield` eventos `EntrevistaV2Event` (`iniciada`/`progress`/`done`/`error`)
- [ ] Tipos `EntrevistaV2Event` e `IniciarEntrevistaV2Opts` exportados
- [ ] Testes (mock `fetch` via `vi.stubGlobal`, body `ReadableStream`):
  - stream com `iniciada`→`progress`×2→`done` → generator emite os 4 na ordem
  - chunk fragmentado entre `read()`s → ainda parseia corretamente
  - `res.ok=false` status 422 → `ApiError` com `status===422`
  - **não** envia header `Content-Type` (assert nas options do fetch)
- [ ] Gate verde

**Tests**: unit. **Gate**: quick → `cd apps/web && pnpm test src/features/research/services/entrevistas-v2-sse.test.ts`
**Commit**: `feat(research): add multipart SSE client for entrevistas v2/iniciar`

---

## T3 — `ReviewContext`: `entrevistaId` + `setEntrevistaId` [P]

**What**: Adicionar campo `entrevistaId?: string` a `ReviewState` e expor `setEntrevistaId(id)` no contexto (updater funcional, sem closure stale).
**Where**: `apps/web/src/providers/ReviewContext.tsx` (editar) + cobrir no teste existente do provider (ou novo `ReviewContext.test.tsx` se não houver)
**Depends on**: None
**Reuses**: padrão `setReviewInternal(prev => ...)` já no arquivo
**Requirement**: IPF-05

**Done when**:
- [ ] `ReviewState.entrevistaId?: string` documentado (distinto de `editingEntrevistaId`)
- [ ] `setEntrevistaId(id: string)` em `ReviewContextValue`, implementado com `setReviewInternal(prev => prev ? {...prev, entrevistaId:id} : prev)`
- [ ] Adicionado ao `value` do provider
- [ ] Teste: chamar `setEntrevistaId("x")` atualiza `review.entrevistaId` sem apagar outros campos; no-op se `review` é null
- [ ] Gate verde (typecheck — nenhum consumidor existente quebra)

**Tests**: unit. **Gate**: quick → `cd apps/web && pnpm test src/providers && pnpm typecheck`
**Commit**: `feat(review): add entrevistaId state + setEntrevistaId setter`

---

## T4 — Hook `use-iniciar-pesquisa.ts`

**What**: Hook que monta o FormData, chama o service, dirige o processing por evento, captura `entrevista_id`, navega no `done` e trata erros/abort/duplo-disparo.
**Where**: `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts` (novo) + `use-iniciar-pesquisa.test.tsx` (novo)
**Depends on**: T1, T2, T3
**Reuses**: `useAuth` (token), `useReview` (`beginProcessing`/`updateProcessing`/`endProcessing`/`setEntrevistaId`), `useNavigate`, `toast` (sonner), `AbortController`
**Requirement**: IPF-04, IPF-05, IPF-06, IPF-07, IPF-09, IPF-10, IPF-11, IPF-12

**Done when**:
- [ ] `iniciar({blocks, scope, nome, personaIds})` monta `FormData` (`arquivo`=roteiroToFile, `nome`, `persona_ids`=CSV)
- [ ] `beginProcessing("interviews")` no início (IPF-04)
- [ ] `iniciada` → `setEntrevistaId(ev.entrevista_id)` (IPF-05)
- [ ] `progress` → `updateProcessing(ev.pct, {personaAtual, totalPersonas, personaNome})` (IPF-06)
- [ ] `done` → `endProcessing()` + `navigate("/quali/research")` (IPF-07)
- [ ] `error` → `endProcessing()` + `toast.error(detail)` (IPF-10)
- [ ] catch (422/rede): se `signal.aborted` → silencioso; senão `endProcessing()` + `toast.error(...)` (IPF-09)
- [ ] guard `runningRef` impede disparo concorrente (IPF-11); cleanup `useEffect` aborta no unmount (IPF-12)
- [ ] Testes (mock do service como async generator; mock `useNavigate`/`toast`/`useReview`/`useAuth`):
  - fluxo feliz: begin→update(s)→setEntrevistaId→end→navigate
  - `error` event → toast + sem navigate
  - service throw `ApiError(422)` → toast + end + sem navigate
  - duplo `iniciar()` → segundo é no-op
- [ ] Gate verde

**Tests**: unit/integration leve (renderHook). **Gate**: full → `cd apps/web && pnpm test src/features/forms/hooks/use-iniciar-pesquisa.test.tsx && pnpm typecheck`
**Commit**: `feat(forms): add useIniciarPesquisa hook (SSE-driven start + error handling)`

---

## T5 — Wiring no `QualiFormsView`

**What**: Trocar `handleStartResearch` para chamar `iniciar(...)` do hook em vez do timer simulado; manter o bump de `phase`.
**Where**: `apps/web/src/features/forms/QualiFormsView.tsx` (editar) + ajustar `QualiFormsView.test.tsx` se existir/depender do comportamento antigo
**Depends on**: T4
**Reuses**: hook `useIniciarPesquisa`; `selectedParticipants`, `questionnaireBlocks`, `group`, `review` já no componente
**Requirement**: IPF-01, IPF-03

**Done when**:
- [ ] `handleStartResearch` chama `iniciar({blocks: questionnaireBlocks, scope: group.id, nome: review?.name ?? group.label, personaIds: [...selectedParticipants]})`
- [ ] Mantém `setReview({...review, phase:"interviews"})` (libera tab Resultado)
- [ ] `startProcessing` removido **deste** handler (não usar mais o timer simulado aqui)
- [ ] Botão segue desabilitado por `!validation.ok`; sem regressão no estado de loading/disable
- [ ] Teste do componente: clique com validação ok dispara `iniciar` com o payload correto (mock do hook); clique com validação inválida não dispara
- [ ] Gate verde (build/lint/test do web)

**Tests**: component (Vitest jsdom). **Gate**: build → `cd apps/web && pnpm test && pnpm typecheck && pnpm lint`
**Commit**: `feat(forms): wire Iniciar pesquisa button to entrevistas v2 endpoint`

---

## Requirement Traceability

| Req | Descrição | Task(s) |
|---|---|---|
| IPF-01 | Monta multipart (roteiro/nome/persona_ids) | T1, T4, T5 |
| IPF-02 | Mapeia blocks do grupo → `{blocos}` | T1 |
| IPF-03 | Service SSE-multipart | T2, T5 |
| IPF-04 | `beginProcessing` substitui timer | T4 |
| IPF-05 | Captura+armazena `entrevista_id` | T3, T4 |
| IPF-06 | `updateProcessing` por `progress` | T4 |
| IPF-07 | `endProcessing`+navegar no `done` | T4 |
| IPF-08 | Auth Bearer, sem Content-Type forçado | T2 |
| IPF-09 | Erro 422/rede → toast + sem navegação | T4 |
| IPF-10 | Evento `error` → encerra + toast | T4 |
| IPF-11 | Guard contra disparo duplicado | T4 |
| IPF-12 | `AbortController` no unmount | T4 |

**Coverage**: 12/12 requisitos (P1+P2) mapeados ✅. IPF-13 (P3) deferido — fora destas tasks.

---

## Notas de execução

- **Sub-agentes**: T1, T2, T3 podem rodar em paralelo (um cada). T4 e T5 sequenciais.
- **Commits atômicos**: um por task (mensagens acima). Branch a partir de `develop`.
- **Gate final (T5)**: `cd apps/web && pnpm test && pnpm typecheck && pnpm lint` verde, sem regressão (baseline 37 testes web + novos).
- **node 24** (nvm) no PATH para rodar pnpm/vitest.
- **Não tocar** backend api-personas nem o fluxo de personas (`personas-sse.ts` permanece intacto — parser é copiado, não movido).
</content>
