# Biblioteca do Aira Squad: componentes do `web-mock` — Tasks

**Design**: `.specs/features/squad-library-do-web-mock/design.md`
**Status**: T1–T9 ✅ implementadas e commitadas · T10 ⚠ parcial (ver abaixo)

## Status por task

| Task | Estado | Commit |
| --- | --- | --- |
| T1 `library-nav` | ✅ | `c55498b4` |
| T2 `LibraryOverview` | ✅ | `7f8fb4ed` |
| T3 `LibraryAside` | ✅ | `6b9e550e` |
| T4 `ExpertFormDialog` | ✅ | `ea840ecd` |
| T5 `SquadFormDialog` | ✅ | `bd4b2a37` |
| T6 `SquadSessionsActivity` | ✅ | `4e468a66` |
| T7 `LibrarySessions` | ✅ | `dd855727` |
| T8 `LibraryView` | ✅ | `ac1e4db3` |
| T9 exclusão dos dialogs | ✅ | `ac1f5cd5` |
| T10 gate final | ⚠ parcial | — |

## Desvios registrados na execução

**DESVIO-1 — fronteira errada entre T1 e T8.** `LibraryView.test.tsx` codifica a
navegação, então a mudança de rotas da T1 o quebrou na hora e ele só voltou a
passar na T8. A suíte completa ficou vermelha entre os dois commits. As
fronteiras estavam erradas: pela regra de co-locação do próprio fluxo, o teste do
container deveria ter entrado junto com a task que muda a navegação. Cada task
manteve os **próprios** testes verdes; o que não se sustentou foi o gate
`quick` global entre T1 e T8.

**DESVIO-2 — `visibleSquadCategoryFilters` removido na T8, não na T1.** O design
listou só `SQUAD_CATEGORIES`/`squadCategoryOf`/`squadCategoryLabel` como
"permanecem". `SQUAD_CATEGORY_FILTERS`, `SquadCategoryFilter` e
`visibleSquadCategoryFilters` só ficaram órfãos quando a T8 tirou as tabs de
categoria — foram removidos ali, com os 5 testes correspondentes trocados por 2
sobre `squadCategoryLabel` (o que o `SquadCard` de fato usa).

**DESVIO-3 — comportamento novo de colapso do aside.** No web-mock o aside
auto-contrai ao abrir uma seção. Colapsado, o rótulo de home fica `aria-hidden` e
some da árvore de acessibilidade. Os testes de colapso foram reescritos (3 casos
no lugar de 1) e o de "voltar para a home" passou a expandir o aside antes —
é o caminho real do usuário.

**DESVIO-4 — `mission`, não `description`.** O `SquadFormValues` do design estava
errado; corrigido no `design.md` durante a T5.

## T10 — o que foi verificado e o que não foi

| Verificação | Resultado |
| --- | --- |
| Suíte do escopo (`src/features/aira-squad`) | ✅ **49 arquivos / 442 testes, 0 falhas** — medido 2× |
| `npx vite build` | ✅ built in 14.66s, 0 módulo irresolúvel |
| `grep "/canvas/squads"` em `library/` | ✅ zero paths de navegação |
| `accessToken` em `SquadSessionsActivity` | ✅ 9 ocorrências (4 chamadas) |
| `DEFAULT_ENGINE_SQUAD` | ✅ 0 |
| Suíte completa do `apps/web` | ⚠ **INAFERÍVEL** — ver abaixo |
| `pnpm sonar:scan` | ⛔ não executado |
| UAT visual nas 4 rotas | ⛔ não executado |

**Por que a suíte completa é inaferível:** o working tree está sendo usado por
uma **sessão concorrente** que roda a própria suíte. `uptime` marcou **load
average 283** durante a medição. A primeira execução deu 3 falhas; a segunda deu
80+, **todas** timeout de 5s+, incluindo em `tenants`, `settings`, `workspaces`,
`users` e `quali-research` — features que esta spec não toca. Os mesmos arquivos
passam quando rodados isoladamente. Não é regressão: é fome de CPU.

**O gate completo precisa ser refeito com a máquina ociosa** antes de abrir MR.

---

## Baseline medido (2026-07-30, `develop` limpo)

Gate verde = **este** conjunto, não "zero falhas":

| Métrica | Valor |
| --- | --- |
| Suíte `apps/web` completa | **176 arquivos / 1388 testes — 1 falha pré-existente** |
| A falha | `src/features/workspaces/components/CreateWorkspaceModal.test.tsx > seções colapsáveis > "com o picker de ícone aberto, a escolha do usuário vence o sorteio"` — timeout de 5s, sem relação com `aira-squad` |
| Arquivos do escopo | 9 arquivos / **64 testes, todos passando** |

Contagem por arquivo do escopo (ponto de partida de cada task):

| Arquivo | Testes hoje |
| --- | ---: |
| `LibraryView.test.tsx` | 29 |
| `canvas-routes.test.tsx` | 12 |
| `library/library-nav.test.ts` | 7 |
| `library/SquadSessionCard.test.tsx` | 5 |
| `library/DeliverableCard.test.tsx` | 4 |
| `library/SquadSessionsActivity.open.test.tsx` | 3 |
| `library/SquadSessionsActivity.rerun.test.tsx` | 2 |
| `library/ExpertFormDialog.test.tsx` | 1 |
| `library/SquadFormDialog.test.tsx` | 1 |

> `.specs/codebase/TESTING.md` diz "136 arquivos / 788 testes" para o `web` — está
> desatualizado. Números acima medidos nesta sessão.

---

## Execution Plan

### Fase 1 — Fundação (sequencial)

A navegação é a base: o aside e o container leem dela.

```
T1
```

### Fase 2 — Componentes folha (paralelo)

Seis arquivos independentes entre si. Testes do `web` são parallel-safe
(TESTING.md: jsdom isolado por arquivo).

```
        ┌→ T2 [P]
        ├→ T3 [P]   (depende de T1)
T1 ─────┼→ T4 [P]
        ├→ T5 [P]
        ├→ T6 [P]
        └→ T7 [P]
```

`T2`, `T4`, `T5`, `T6` e `T7` não dependem de `T1` — entram na fase 2 por
conveniência de agrupamento, e podem começar junto com `T1`.

### Fase 3 — Container e exclusões (sequencial)

```
T1, T2, T3, T4, T5 ──→ T8 ──→ T9
```

### Fase 4 — Gate final (sequencial)

```
T6, T7, T9 ──→ T10
```

---

## Task Breakdown

### T1: Corrigir a navegação da biblioteca em `library-nav.ts`

**What**: Reduzir `LIBRARY_TABS` a três seções com os paths que o `App.tsx` de fato
registra, e fazer `libraryTabFromPathname` devolver `null` na rota-base.
**Where**: `apps/web/src/features/aira-squad/library/library-nav.ts`,
`library/library-nav.test.ts`, comentário de `canvas-routes.test.tsx`
**Depends on**: None
**Reuses**: a própria estrutura do módulo; `@/components/icons/circle-pile`
**Requirement**: SQLIB-03, SQLIB-04, SQLIB-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `LibraryTab` = `"squads" | "profiles" | "activity"` (sai `"knowledge"`)
- [ ] `LIBRARY_TABS` tem 3 entradas com paths `/canvas/library/squads`,
      `/canvas/library/profiles`, `/canvas/library/sessions`
- [ ] Ícone de Squads é `CirclePile` de `@/components/icons/circle-pile`
- [ ] `libraryTabFromPathname` devolve `LibraryTab | null`: `null` para
      `/canvas/library`, e resolve `/squads`, `/profiles`, `/sessions`
- [ ] `SQUAD_CATEGORIES`, `squadCategoryOf` e `squadCategoryLabel` seguem
      exportados (R1 — `components/SquadCard.tsx` importa)
- [ ] `LIBRARY_ASIDE_TABS`, `SQUADS_TAB` e `SESSIONS_TAB` removidos, e nenhum
      arquivo os referencia
- [ ] `library-nav.test.ts` reescrito: os 3 paths, os 4 mapeamentos de pathname
      (incl. `null`), e os 5 casos de categoria preservados
- [ ] Comentário de `canvas-routes.test.tsx:64-67` atualizado — `library-nav` não
      aponta mais para `/canvas/squads`; o hazard que resta é bookmark antigo
- [ ] Gate: `cd apps/web && pnpm test` — arquivos do escopo com **64+ testes**,
      nenhuma regressão fora do baseline

**Tests**: unit · **Gate**: quick
**Verify**: `grep -rn "knowledge\|LIBRARY_ASIDE_TABS\|SQUADS_TAB\|SESSIONS_TAB" apps/web/src/features/aira-squad/library/` → sem ocorrência
**Commit**: `fix(web): biblioteca do squad aponta para as rotas que existem`

---

### T2: Portar `LibraryOverview` como home da biblioteca [P]

**What**: Criar o `LibraryOverview` do `web-mock` no `web`, com os três cards de
navegação e a ilustração.
**Where**: `apps/web/src/features/aira-squad/library/LibraryOverview.tsx` (novo),
`library/LibraryOverview.test.tsx` (novo)
**Depends on**: None
**Reuses**: `apps/web-mock/src/features/aira-squad/library/LibraryOverview.tsx`;
asset `@/assets/aira-squad/design-room-square.webp` (já presente no `web`);
`GLOSSARY.AGENTS_SQUADS`
**Requirement**: SQLIB-01, SQLIB-02

**Tools**: MCP: NONE · Skill: `aira-ux-writing` (revisar copy dos 3 cards)

**Done when**:
- [ ] Arquivo criado com **LF** (o original está em CRLF)
- [ ] `CirclePile` importado de `@/components/icons/circle-pile` — **não** de
      `lucide-react`, onde o ícone não existe
- [ ] `<h2>` usa `GLOSSARY.AGENTS_SQUADS` (assunção A1), não a string literal
- [ ] Props `onSquads` / `onProfiles` / `onSessions` disparadas por cada card
- [ ] `LibraryOverview.test.tsx` cobre: os 3 cards renderizam com título e
      descrição; cada clique chama o callback certo; a `<img>` está presente
- [ ] Gate: `cd apps/web && pnpm test` — **3+ testes novos** passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/library/LibraryOverview.test.tsx`
**Commit**: `feat(web): home da biblioteca do squad volta com os cards de navegação`

---

### T3: Substituir `LibraryAside` pelo do `web-mock` [P]

**What**: Trocar o aside pelo do `web-mock` — rótulo de grupo clicável (home) e as
três seções, incluindo Sessões.
**Where**: `apps/web/src/features/aira-squad/library/LibraryAside.tsx`,
`library/LibraryAside.test.tsx` (novo)
**Depends on**: T1
**Reuses**: `apps/web-mock/.../LibraryAside.tsx`; `LIBRARY_TABS` de `library-nav`
(o mock declara a lista inline — manter em `library-nav` evita o ciclo com
`SquadCard`); `useSidebarCollapse`; `Tooltip`
**Requirement**: SQLIB-01 (AC 4), SQLIB-03

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Assinatura `({ activeTab: LibraryTab | null, onSelectTab, onHome? })`
- [ ] Rótulo de grupo é `<button>` com `onHome` e
      `aria-label="Voltar para a home dos Squads de trabalho"`; o texto vem de
      `GLOSSARY.AGENTS_SQUADS` (A1)
- [ ] As **três** abas renderizam (Sessões volta para o aside)
- [ ] Anatomia do mock: `w-[192px]`, `pt-[56px]`, `py-1.5`, `self-start` no colapso
- [ ] Colapsado, cada aba vira `Tooltip` com o label à direita
- [ ] `LibraryAside.test.tsx` cobre: 3 abas renderizadas; clique chama
      `onSelectTab` com o id certo; clique no rótulo chama `onHome`;
      `activeTab=null` não marca aba nenhuma como ativa
- [ ] Gate: `cd apps/web && pnpm test` — **4+ testes novos** passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/library/LibraryAside.test.tsx`
**Commit**: `feat(web): aside da biblioteca volta ao desenho do web-mock`

---

### T4: Substituir `ExpertFormDialog` pelo do `web-mock` [P]

**What**: Trocar o form de expert pelo do `web-mock` — saem Arquétipo e
`KnowledgeLinkField`; volta a copy original.
**Where**: `apps/web/src/features/aira-squad/library/ExpertFormDialog.tsx`,
`library/ExpertFormDialog.test.tsx`
**Depends on**: None
**Reuses**: `apps/web-mock/.../ExpertFormDialog.tsx` (troca literal — a divergência
inteira de 47 linhas é exatamente o que D1 manda remover)
**Requirement**: SQLIB-09

**Tools**: MCP: NONE · Skill: `aira-ux-writing` (rótulos e descrição do dialog)

**Done when**:
- [ ] Arquivo em LF, sem import de `@/features/knowledge/KnowledgeLinkField`
- [ ] `ARCHETYPE_LABELS`, o estado `archetype` e o bloco de botões saíram
- [ ] `ExpertFormValues` = `{ name, role, description, traits, squadIds }`
- [ ] Rótulo `"Papel"` (era `"Foco"`); descrição fala em `"habilidades"` (era
      `"instrumentos"`)
- [ ] Teste atualizado: assere ausência de "Arquétipo" e do campo de conhecimento,
      presença de "Papel", e o shape do payload de `onSave`
- [ ] Gate: `cd apps/web && pnpm test` — **3+ testes** (era 1) passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/library/ExpertFormDialog.test.tsx`
**Commit**: `refactor(web): form de expert volta ao do web-mock`

---

### T5: Substituir `SquadFormDialog` pelo do `web-mock` [P]

**What**: Remover o `KnowledgeLinkField` e o campo `knowledgeIds` do form de squad.
**Where**: `apps/web/src/features/aira-squad/library/SquadFormDialog.tsx`,
`library/SquadFormDialog.test.tsx`
**Depends on**: None
**Reuses**: `apps/web-mock/.../SquadFormDialog.tsx` (troca literal — 7 linhas)
**Requirement**: SQLIB-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Arquivo em LF, sem import de `KnowledgeLinkField`
- [ ] `SquadFormValues` = `{ name, description, leadId, leadTitle, members }`
- [ ] Estado `knowledgeIds` e o `setKnowledgeIds` do `useEffect` removidos
- [ ] Teste atualizado: assere ausência do campo de conhecimento e o shape do
      payload de `onSave`
- [ ] Gate: `cd apps/web && pnpm test` — **2+ testes** (era 1) passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/library/SquadFormDialog.test.tsx`
**Commit**: `refactor(web): form de squad volta ao do web-mock`

---

### T6: Apresentação do `web-mock` no card de sessão, camada de dados intacta [P]

**What**: Editar `SquadSessionsActivity` — trocar **só** a forma do card (subtítulo,
rodapé, formato de data), preservando token, rota de sessão e rerun.
**Where**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx`,
`library/SquadSessionCard.test.tsx`, `library/SquadSessionsActivity.open.test.tsx`,
`library/SquadSessionsActivity.rerun.test.tsx`
**Depends on**: None
**Reuses**: `apps/web-mock/.../SquadSessionsActivity.tsx` **apenas como referência
visual** — o arquivo NÃO é substituído (decisão de design: é o único ponto onde os
três baldes se cruzam)
**Requirement**: SQLIB-11, SQLIB-12, SQLIB-13, SQLIB-15

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when** — *Forma (vem do mock)*:
- [ ] `formatWhen` volta a `toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })`;
      some o cálculo de "hoje/ontem/há N dias"
- [ ] Card exibe `<p>{prettyRecipe(s.recipe)}</p>` sob o título
- [ ] Rodapé volta ao layout do mock: badge do time + metadados na mesma linha,
      status inline; sai o `footerClassName="pt-4"`

**Done when** — *Dados (fica o do `web`) — verificação por mutação*:
- [ ] `accessToken` presente nas **4** chamadas (`listSquadSessions`,
      `renameSquadSession`, `deleteSquadSession`, `createSquadSession`)
- [ ] `onOpen` usa `sessionTabPath(s.id, initialSessionTab(s.status))`
- [ ] `rerun` usa `s.squad` com a guarda de sessão sem time;
      `DEFAULT_ENGINE_SQUAD` **não** volta ao arquivo

**Done when** — *Conformidade (Sonar)*:
- [ ] `prettyRecipe` mantém `replaceAll` (S7767)
- [ ] `renderBody()` mantém a cadeia de guardas (S3358 — o mock tem ternário encadeado)
- [ ] `role="presentation"` no wrapper do input de edição (S6819/S6847)
- [ ] `load().catch(...)` e `failToast` mantidos (nada de `void load()`)

**Done when** — *Gate*:
- [ ] `SquadSessionCard.test.tsx` cobre o subtítulo da receita e o formato absoluto
      da data
- [ ] `.open.test.tsx` (3) e `.rerun.test.tsx` (2) passam **sem alteração de
      asserção de comportamento** — se precisarem mudar, a camada de dados foi tocada
- [ ] Gate: `cd apps/web && pnpm test` — **12+ testes** (era 10) passando

**Tests**: unit · **Gate**: quick
**Verify**: `grep -c accessToken apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx` → ≥ 4 · `grep -c DEFAULT_ENGINE_SQUAD ...` → 0
**Commit**: `feat(web): cards de sessão voltam ao desenho do web-mock`

---

### T7: Subtítulo do modelo no card de entregável [P]

**What**: Reexibir `skill.description` sob o título no `DeliverableCard`.
**Where**: `apps/web/src/features/aira-squad/library/LibrarySessions.tsx`,
`library/DeliverableCard.test.tsx`
**Depends on**: None
**Reuses**: `apps/web-mock/.../LibrarySessions.tsx` (1 hunk, 15 linhas)
**Requirement**: SQLIB-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `resolveDelivery` volta a desestruturar `skill`
- [ ] `title` volta ao fragmento com `CardTitle` + `<p className="line-clamp-2">`
      condicionado a `skill?.description`
- [ ] Teste cobre o caso com e o caso sem `description`
- [ ] Comentário no arquivo registra que o ramo é inalcançável hoje
      (`CREW_ENGINE_ENABLED = true` fixo — R4)
- [ ] Gate: `cd apps/web && pnpm test` — **5+ testes** (era 4) passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/library/DeliverableCard.test.tsx`
**Commit**: `feat(web): card de entregável mostra a descrição do modelo`

---

### T8: Substituir `LibraryView` pelo container do `web-mock`

**What**: Trocar o container — home na rota-base, três seções, header e ações do
mock — mantendo o seed do catálogo real e removendo as capacidades de D1.
**Where**: `apps/web/src/features/aira-squad/LibraryView.tsx`,
`LibraryView.test.tsx`
**Depends on**: T1, T2, T3, T4, T5
**Reuses**: `apps/web-mock/.../LibraryView.tsx` para a **forma**; do `web` atual
preserva `seededRef`+`catalog.loading`, o redirect de `?tab=`, `hashString` com
`Math.imul`, e os helpers extraídos `syncExpertSquadMembership` /
`removeExpertFromSquads`
**Requirement**: SQLIB-01, SQLIB-02, SQLIB-06, SQLIB-07, SQLIB-08, SQLIB-15

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when** — *Dados*:
- [ ] `experts`/`squads` semeados de `useSquadCatalog()`; **zero** import de
      `MOCK_EXPERTS`/`MOCK_SQUADS`
- [ ] `seededRef` + guarda de `catalog.loading` preservados
- [ ] `MOCK_PERSONA_GROUPS` segue como está (sem endpoint — fora de escopo)

**Done when** — *Forma*:
- [ ] `activeTab: LibraryTab | null`; `null` renderiza `LibraryOverview` em
      `ScrollArea`, sem header de seção
- [ ] Aside **sempre** montado (fim de `isActivity` e de `mobileSidebar="hidden"`)
- [ ] Colapso por estado local (`useState(activeTab !== null)` + effect); o
      `asideCollapsedMemo` de escopo de módulo sai
- [ ] Sessões usa `PageHeader`; Squads/Perfis usam o split de dois zones
- [ ] "+ Criar squad" é `Button` simples (sai o `DropdownMenu`)

**Done when** — *Remoções (D1)*:
- [ ] Saem `useCanManageSquad`, `useIsMjvAdmin`, `KnowledgeExplorer`,
      `SquadPermissionsDialog`, `SquadUploadDialog`, `handleSquadCreated`,
      `knowledgeQuery`/`knowledgeUploadRef`/`knowledgeUsedBy`,
      `squadCategory`/`visibleSquads` e as tabs de categoria

**Done when** — *Teste*:
- [ ] `LibraryView.test.tsx` reescrito **preservando** os `describe` de seed do
      catálogo, CRUD de expert (salvar/excluir/sincronizar times) e seleção por
      seção — são o miolo e não mudam de comportamento
- [ ] Removidos os `describe` de gate de autoria, vitrine por categoria e upload,
      e os `vi.mock` de `app-role`, `AuthProvider`, `KnowledgeExplorer`,
      `SquadPermissionsDialog`, `SquadUploadDialog`
- [ ] Novos casos: rota-base renderiza a home; cada card da home navega;
      `onHome` do aside volta para a base e limpa a seleção
- [ ] Gate: `cd apps/web && pnpm test` — **20+ testes** neste arquivo passando

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm vitest run src/features/aira-squad/LibraryView.test.tsx`
**Commit**: `feat(web): biblioteca do squad volta ao container do web-mock`

---

### T9: Excluir os dialogs de Permissões e de Upload

**What**: Apagar os dois arquivos que perderam o único chamador em T8.
**Where**: `apps/web/src/features/aira-squad/library/SquadPermissionsDialog.tsx`,
`library/SquadUploadDialog.tsx`
**Depends on**: T8
**Reuses**: —
**Requirement**: SQLIB-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Os dois arquivos removidos do repositório
- [ ] `grep -rn "SquadPermissionsDialog\|SquadUploadDialog" apps/web/src` → zero
- [ ] Nenhum teste órfão referencia os módulos
- [ ] Gate: `cd apps/web && pnpm test` — sem módulo irresolúvel

**Tests**: unit · **Gate**: quick
**Verify**: `grep -rn "SquadPermissionsDialog\|SquadUploadDialog" apps/web/src ; echo "saída vazia = ok"`
**Commit**: `refactor(web): remove permissões e upload de squad da biblioteca`

---

### T10: Gate final — suíte, build e Sonar

**What**: Provar que a entrega fecha: suíte no baseline, `vite build` limpo, Sonar
sem HIGH novo, e a dívida de órfãos registrada.
**Where**: verificação — nenhum arquivo de produção alterado; registro em
`.specs/features/squad-library-do-web-mock/tasks.md`
**Depends on**: T6, T7, T9
**Reuses**: método de comparação de baseline de `.specs/codebase/TESTING.md`
**Requirement**: SQLIB-16, SQLIB-17

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `cd apps/web && pnpm test` — **1 falha, e é a do baseline**
      (`CreateWorkspaceModal` > "a escolha do usuário vence o sorteio"). Comparar
      por **ID de teste**, não por contagem
- [ ] `cd apps/web && npx vite build` conclui sem módulo irresolúvel — é o **único**
      verificador de import de asset; o `tsc` não cobre `*.webp`, e o app não tem
      `strictNullChecks` (R5)
- [ ] `grep -rn "/canvas/squads" apps/web/src/features/aira-squad/library/` → zero
      ocorrências de path de navegação
- [ ] `pnpm sonar:scan` sem **nova** issue HIGH nos arquivos tocados
- [ ] Órfãos registrados como dívida: `features/knowledge/KnowledgeExplorer.tsx`,
      `features/knowledge/KnowledgeLinkField.tsx`,
      `features/aira-squad/creation/SquadCreationChat.tsx`,
      `features/aira-squad/lib/squad-zip-parser.ts`, `useCanManageSquad` em
      `providers/app-role.ts`
- [ ] UAT visual nas 4 rotas: `/canvas/library`, `/canvas/library/squads`,
      `/canvas/library/profiles`, `/canvas/library/sessions`

**Tests**: none (task de verificação — não cria camada de código)
**Gate**: build
**Verify**: `cd apps/web && pnpm test && npx vite build`
**Commit**: `chore(web): registra dívida de órfãos da troca da biblioteca`

---

## Parallel Execution Map

```
Fase 1:
  T1

Fase 2 (paralelo — testes do web são parallel-safe):
    ├── T2 [P]  LibraryOverview      (indep.)
    ├── T3 [P]  LibraryAside         (← T1)
    ├── T4 [P]  ExpertFormDialog     (indep.)
    ├── T5 [P]  SquadFormDialog      (indep.)
    ├── T6 [P]  SquadSessionsActivity(indep.)
    └── T7 [P]  LibrarySessions      (indep.)

Fase 3 (sequencial):
  T1,T2,T3,T4,T5 ──→ T8 ──→ T9

Fase 4:
  T6,T7,T9 ──→ T10
```

Nenhum par `[P]` compartilha arquivo. `T6` e `T7` tocam módulos diferentes
(`SquadSessionsActivity.tsx` × `LibrarySessions.tsx`); `LibrarySessions` importa
`SquadSessionsActivity`, mas a interface não muda.

> ⚠️ Fase 2 em paralelo com `git` compartilhado: ver
> `feedback_parallel_agents_git_stash` — revisar `git diff` de **todos** os
> arquivos antes de commitar a fase.

---

## Task Granularity Check

| Task | Escopo | Status |
| --- | --- | --- |
| T1: `library-nav.ts` | 1 módulo + seu teste | ✅ Granular |
| T2: `LibraryOverview` | 1 componente novo + teste | ✅ Granular |
| T3: `LibraryAside` | 1 componente + teste | ✅ Granular |
| T4: `ExpertFormDialog` | 1 componente + teste | ✅ Granular |
| T5: `SquadFormDialog` | 1 componente + teste | ✅ Granular |
| T6: `SquadSessionsActivity` | 1 componente + 3 testes do mesmo componente | ⚠️ Coeso — os 3 testes cobrem o mesmo arquivo |
| T7: `LibrarySessions` | 1 hunk + teste | ✅ Granular |
| T8: `LibraryView` | 1 container + teste (o maior bloco) | ⚠️ Grande, mas **indivisível**: é um arquivo só, e separar o teste violaria a co-locação |
| T9: exclusão de 2 arquivos | 2 deleções coesas | ⚠️ OK — mesma remoção lógica (D1) |
| T10: gate | verificação, 0 arquivo de produção | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | `Depends on` (corpo) | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T1 | None | raiz da fase 1 | ✅ |
| T2 | None | `[P]` na fase 2, sem seta de entrada | ✅ |
| T3 | T1 | `T1 → T3` | ✅ |
| T4 | None | `[P]`, sem seta | ✅ |
| T5 | None | `[P]`, sem seta | ✅ |
| T6 | None | `[P]`, sem seta | ✅ |
| T7 | None | `[P]`, sem seta | ✅ |
| T8 | T1, T2, T3, T4, T5 | `T1,T2,T3,T4,T5 → T8` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T6, T7, T9 | `T6,T7,T9 → T10` | ✅ |

Nenhuma task marcada `[P]` depende de outra `[P]` da mesma fase. ✅

---

## Test Co-location Validation

| Task | Camada tocada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | `web hooks/services` (`src/**/*.test.ts`) | Unit (Vitest) | unit | ✅ |
| T2 | `web components` (`src/**/*.test.tsx`) | Unit (Vitest jsdom) | unit | ✅ |
| T3 | `web components` | Unit | unit | ✅ |
| T4 | `web components` | Unit | unit | ✅ |
| T5 | `web components` | Unit | unit | ✅ |
| T6 | `web components` | Unit | unit | ✅ |
| T7 | `web components` | Unit | unit | ✅ |
| T8 | `web components` | Unit | unit | ✅ |
| T9 | `web components` (remoção) | Unit | unit | ✅ |
| T10 | nenhuma — verificação | n/a | none | ✅ |

Nenhuma task difere teste para outra. ✅

---

## Rastreabilidade requisito → task

| Requisito | Task(s) |
| --- | --- |
| SQLIB-01 | T2, T3, T8 |
| SQLIB-02 | T2, T8 |
| SQLIB-03 | T1, T3 |
| SQLIB-04 | T1 |
| SQLIB-05 | T1 |
| SQLIB-06 | T8 |
| SQLIB-07 | T8 |
| SQLIB-08 | T8, T9 |
| SQLIB-09 | T4 |
| SQLIB-10 | T5 |
| SQLIB-11 | T6 |
| SQLIB-12 | T6 |
| SQLIB-13 | T6 |
| SQLIB-14 | T7 |
| SQLIB-15 | T6, T8 |
| SQLIB-16 | T10 |
| SQLIB-17 | T10 |

**Cobertura**: 17 requisitos, **17 mapeados**, 0 órfãos.
