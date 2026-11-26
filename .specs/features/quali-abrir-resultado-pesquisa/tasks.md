# Tasks — Abrir o resultado real ao clicar numa pesquisa existente em `/quali`

**Design:** `.specs/features/quali-abrir-resultado-pesquisa/design.md`
**Spec:** `.specs/features/quali-abrir-resultado-pesquisa/spec.md`
**Status:** Done ✅ (2026-06-23)
**App:** `apps/web` (React 19 + Vite · Vitest jsdom). Backend inalterado.

> **Ambiente:** rodar os gates com **node 24** via nvm (`nvm use 24`) — node default (v16) quebra o pnpm.

---

## Execution Plan

### Phase 1 — Unidades independentes (Parallel OK)

```
T1 [P]  hydrateReviewForResultados (service)          ✅ Done
T2 [P]  onOpen + isOpening nos cards (component)      ✅ Done
T3 [P]  empty state + isResultadoVazio (ResearchView) ✅ Done
```

### Phase 2 — Integração do clique (Sequential)

```
T1 ─┐
    ├─→ T4  (HomeQualiView handler + wiring no Grid)           ✅ Done
T2 ─┘
```

(T3 não tem dependentes — é o caminho de exibição "sem resultados", isolado do encadeamento do clique.)

---

## Parallel Execution Map

```
Phase 1 (paralelo — arquivos distintos, web tests parallel-safe):
  ├── T1 [P]  entrevistas-api.ts        (+ entrevistas-api.test.ts)
  ├── T2 [P]  QualiCard.tsx             (+ QualiCard.test.tsx)
  └── T3 [P]  ResearchView.tsx          (+ teste do helper)

Phase 2 (sequencial — integra o encadeamento):
  T1, T2 done → T4  HomeQualiView.tsx + SyntheticUsersGrid.tsx (+ HomeQualiView.test.tsx)
```

---

## Task Breakdown

### T1: Helper `hydrateReviewForResultados` [P]

**What:** Criar helper que monta um `ReviewState` de **leitura de resultado** a partir do
`EntrevistaDetalheDTO` (`phase:"interviews"` + `entrevistaId`), reusando `roteiroToBlocks`.
**Where:** `apps/web/src/features/research/services/entrevistas-api.ts` (+ `entrevistas-api.test.ts`)
**Depends on:** None
**Reuses:** `roteiroToBlocks`, estrutura de `hydrateReviewFromEntrevista`, tipos `EntrevistaDetalheDTO`/`ReviewState`
**Requirement:** QRES-01

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `export function hydrateReviewForResultados(dto: EntrevistaDetalheDTO): ReviewState` criado.
- [ ] Retorna `{ name: dto.nome, descricao:"", objetivos:"", participantes: dto.total_personas ?? 0, groups: grupo ? [{id:grupo,label:grupo}] : [], questionnaireBlocks: roteiroToBlocks(dto.roteiro, scope), phase:"interviews", entrevistaId: dto.id }`.
- [ ] Teste unit: `nome`/`participantes`/`entrevistaId` mapeados; `phase==="interviews"`; `groups` vazio quando `grupo` ausente; `questionnaireBlocks==[]` quando `roteiro` nulo/inválido.
- [ ] Gate check passa: `cd apps/web && pnpm test`
- [ ] Suite verde; nenhum teste pré-existente removido; novos casos passam.

**Tests:** unit · **Gate:** quick

**Verify:** `cd apps/web && pnpm test -- entrevistas-api` → casos do helper passam.

---

### T2: `onOpen` + `isOpening` em `QualiCard` e `QualiListItem` [P]

**What:** Adicionar prop `onOpen?: (id) => void|Promise<void>` e estado local `isOpening` (espelhando
`isDeleting`) aos dois componentes; `openResult` passa a awaitar `onOpen(research.id)` com guarda contra
cliques concorrentes; sem `onOpen`, mantém o fallback mock atual.
**Where:** `apps/web/src/features/research/components/QualiCard.tsx` (+ `QualiCard.test.tsx`)
**Depends on:** None
**Reuses:** padrão `isDeleting`/try-finally já no arquivo; `stopPropagation` dos botões de ação
**Requirement:** QRES-03, QRES-05

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `QualiCard` e `QualiListItem` aceitam `onOpen`; `openResult` async: `if (onOpen){ if(isOpening) return; setIsOpening(true); try{ await onOpen(research.id) } finally{ setIsOpening(false) } }` senão fallback mock.
- [ ] Feedback visual durante `isOpening` (ex.: `cursor-wait`/opacidade) e cliques concorrentes ignorados.
- [ ] Ações do menu ⋮ / Editar / Apagar continuam com `stopPropagation` (não abrem resultado).
- [ ] Teste atualizado: com `onOpen` mock → clique chama `onOpen(research.id)` (1x mesmo em clique duplo); sem `onOpen` → mantém comportamento legado (navega `/quali/research`).
- [ ] Gate check passa: `cd apps/web && pnpm test`
- [ ] Suite verde; nenhum teste pré-existente removido.

**Tests:** unit · **Gate:** quick

**Verify:** `cd apps/web && pnpm test -- QualiCard` → casos de `onOpen` passam.

---

### T3: Empty state em `ResearchView` + `isResultadoVazio` [P]

**What:** Exportar `isResultadoVazio(r: EntrevistaResultado): boolean` (`stats.respostas===0 || personas.length===0`)
e, após os guards de loading/erro existentes, renderizar empty state quando `review.entrevistaId &&
realData && isResultadoVazio(realData)`; manter `mockFallback` apenas quando **não há** `entrevistaId`.
**Where:** `apps/web/src/features/research/ResearchView.tsx` (+ teste do helper, ex.: `ResearchView.empty.test.ts`)
**Depends on:** None
**Reuses:** layout do bloco de erro já existente; `useEntrevistaResultados` (sem alteração)
**Requirement:** QRES-08, QRES-09

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `isResultadoVazio` exportada e usada; empty state ("Esta pesquisa ainda não tem resultados disponíveis.") renderiza no caso vazio com `entrevistaId`.
- [ ] Sem `entrevistaId`, o `mockFallback` continua (sem regressão — QRES-09).
- [ ] Caso com respostas e sem síntese **não** dispara empty state global (segue para abas).
- [ ] Teste unit do helper: vazio quando `respostas===0` ou `personas:[]`; não-vazio quando há respostas.
- [ ] Gate check passa: `cd apps/web && pnpm test`
- [ ] Suite verde; nenhum teste pré-existente removido.

**Tests:** unit · **Gate:** quick

**Verify:** `cd apps/web && pnpm test -- ResearchView` → casos do helper passam.

---

### T4: `handleOpenResearch` no `HomeQualiView` + wiring no `SyntheticUsersGrid`

**What:** Adicionar `handleOpenResearch(id)` (fetch detalhe → `hydrateReviewForResultados` → navega; erro
→ toast) e encaminhar como `onOpenResearch` ao Grid, que repassa como `onOpen` ao `QualiCard`/`QualiListItem`
(substituindo a hidratação mock `handleViewQuali`). Integra o encadeamento ponta-a-ponta.
**Where:** `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx` (handler + prop) e
`apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx` (prop `onOpenResearch` → `onOpen`)
(+ `HomeQualiView.test.tsx`)
**Depends on:** T1, T2
**Reuses:** `handleEditResearch` (modelo), `fetchEntrevista`, `setReview`, `navigate`, `toast`; padrão de
encaminhamento de `onEditResearch`/`onDeleteResearch` no Grid
**Requirement:** QRES-01, QRES-04, QRES-06 (e habilita QRES-02 com dados reais já cobertos pelo hook)

> **Co-location / 2 arquivos:** o handler (produtor) e o pass-through do Grid (conduíte) formam um único
> resultado verificável — "clicar abre o resultado real" — e só são testáveis juntos via
> `HomeQualiView.test.tsx`. Split criaria um pass-through não-testável (merge-forward, ver tasks.md ref).

**Tools:** MCP: NONE · Skill: `dev-guided` (opcional, para seguir convenções do projeto)

**Done when:**
- [ ] `handleOpenResearch(id)`: `try { dto = await fetchEntrevista(id, accessToken, currentTenantId); setReview(hydrateReviewForResultados(dto)); navigate("/quali/research") } catch { toast.error("Não foi possível abrir a pesquisa.") }`.
- [ ] `SyntheticUsersGrid` recebe `onOpenResearch?: (id)=>Promise<void>` e passa `onOpen={onOpenResearch}` ao `QualiCard` e `QualiListItem`; `handleViewQuali` mock removido do caminho real.
- [ ] `HomeQualiView` passa `onOpenResearch={handleOpenResearch}` ao Grid.
- [ ] Teste atualizado (`HomeQualiView.test.tsx`): clicar num card → `fetchEntrevista(id)` chamado, `setReview` recebe `{ entrevistaId:id, phase:"interviews" }`, navega `/quali/research`; em erro de `fetchEntrevista` → toast e **sem** navegação; header `x-customer-id` propagado quando `currentTenantId` presente.
- [ ] Gate check passa (Build): `cd apps/web && pnpm test && pnpm typecheck && pnpm lint`
- [ ] Suite web verde; nenhum teste pré-existente removido.

**Tests:** unit · **Gate:** build

**Commit:** `feat(quali): abre resultado real ao clicar em pesquisa existente`

**Verify (UAT manual):** `pnpm --filter web dev` → `/quali`, clicar numa pesquisa real → `/quali/research`
mostra síntese/respostas reais (network: `GET /entrevistas/{id}` + `/resultados`); clicar em outra abre
o resultado correto; pesquisa sem resultados → empty state.

---

## Validação pré-aprovação

### Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 função (helper) + teste | ✅ Granular |
| T2 | 1 arquivo (2 componentes irmãos, mesma mudança) + teste | ✅ Coeso |
| T3 | 1 função + guard de render + teste | ✅ Granular |
| T4 | handler + pass-through (produtor+conduíte, 1 outcome) + teste | ✅ Coeso (merge-forward justificado) |

### Check 2 — Diagram ↔ Definition Cross-Check

| Task | Depends on (corpo) | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T1 | None | sem seta de entrada | ✅ Match |
| T2 | None | sem seta de entrada | ✅ Match |
| T3 | None | sem seta de entrada (isolado) | ✅ Match |
| T4 | T1, T2 | T1→T4, T2→T4 | ✅ Match |

Tasks `[P]` (T1, T2, T3) não dependem entre si. ✅

### Check 3 — Test Co-location

| Task | Camada (TESTING.md) | Matrix exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | web services (`*.test.ts`) | unit | unit | ✅ OK |
| T2 | web components (`*.test.tsx`) | unit | unit | ✅ OK |
| T3 | web components / helper | unit | unit | ✅ OK |
| T4 | web components (`*.test.tsx`) | unit | unit | ✅ OK |

Parallel-safe: web = **Sim** (jsdom isolado por arquivo) → `[P]` permitido em T1/T2/T3. ✅

---

## Requirement Traceability (pós-tasks)

| Req | Task(s) | Status |
| --- | --- | --- |
| QRES-01 | T1, T4 | Verified ✅ |
| QRES-02 | T4 (habilita; render já coberto pelo hook) | Verified ✅ |
| QRES-03 | T2, T4 (`setReview` completo + `research.id`) | Verified ✅ |
| QRES-04 | T4 (`x-customer-id`) | Verified ✅ |
| QRES-05 | T2 (`isOpening` + guarda) | Verified ✅ |
| QRES-06 | T4 (catch + toast) | Verified ✅ |
| QRES-07 | — (já existe na `ResearchView`; verificar no UAT manual) | Reuso |
| QRES-08 | T3 | Verified ✅ |
| QRES-09 | T3 | Verified ✅ |

**Coverage:** 9 requisitos · 8 mapeados a tasks · QRES-07 já implementado (reuso, validar no UAT).
