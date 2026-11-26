# Perfil demo-febraban — tasks

**Design**: `.specs/features/perfil-demo-febraban/design.md`
**Status**: In Progress — T1–T9 ✅ concluídas; T10 (P3) pendente de decisão

**Baseline da suíte (medido em 2026-08-12):**
`cd apps/web && pnpm test` → **250 arquivos / 2851 testes**, verde.
⚠️ TESTING.md registra 136/788 — está desatualizado.
Estado após T1–T8: **256 arquivos / 2886 testes** (+6 arquivos, +35 testes).

⚠️ **O gate de 5 s é instável nesta máquina sob carga.** `pnpm test` produz 4–6
falhas por `Test timed out in 5000ms` em CreateTenantModal, CreateWorkspaceModal
e CreateScenarioDialog — arquivos que nada têm a ver com esta feature.
Reproduzido com as mudanças em stash, ou seja, **precede este trabalho**. O gate
confiável é `npx vitest run --testTimeout=30000` (o mesmo timeout que o
`test:coverage` já usa), que fecha verde em 256/2886.

**Gate quick (web)**: `cd apps/web && pnpm test`
**Gate build (web)**: `cd apps/web && pnpm test && pnpm typecheck && pnpm build`
⚠️ `pnpm lint` **não** entra: sai com `eslint: command not found` no `apps/web`
(TESTING.md) — vermelho permanente, indistinguível de regressão.

---

## Execution Plan

### Fase 1 — Gate do perfil (sequencial)

```
T1
```

### Fase 2 — Portes independentes (paralelo)

```
      ┌→ T2 [P]
T1 ───┼→ T3 [P]
      └→ T4 [P]
```

(T2/T3/T4 não dependem de T1 no código; a ordem existe só para o gate do perfil
entrar antes. Podem ser disparadas junto com T1 se preferir.)

### Fase 3 — Composição (paralelo)

```
T2, T4 ──→ T5 [P]
T3     ──→ T6 [P]
```

### Fase 4 — Pontos de decisão (paralelo)

```
T1, T5 ──→ T7 [P]
T1, T6 ──→ T8 [P]
```

### Fase 5 — Backend e admin

```
T9        (P2 — independente do front, pode rodar a qualquer momento após T1)
T10       (P3 — só depois de T9)
```

---

## Task Breakdown

### T1 ✅: Gate do perfil — `useIsDemoFebraban` + `FeatureKey`

**What**: criar a fonte única do perfil e registrar a chave no union de features.
**Where**: `src/providers/demo-profile.ts` (novo), `src/providers/demo-profile.test.tsx` (novo), `src/providers/AuthProvider.tsx` (1 linha)
**Depends on**: nenhuma
**Reuses**: `useCanUseFeature` (`AuthProvider.tsx:429`); padrão de arquivo-helper de `src/providers/app-role.ts`
**Requirement**: DFEB-01, DFEB-02, DFEB-04, DFEB-05

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] `demo-profile.ts` exporta `DEMO_FEBRABAN_FLAG = 'demo_febraban'` e `useIsDemoFebraban(): boolean`
- [ ] `AuthProvider.tsx:17` inclui `'demo_febraban'` no union `FeatureKey`
- [ ] `AuthProvider.tsx:422` (`DEFAULT_ON`) **permanece com 4 chaves** — a nova NÃO entra
- [ ] Testes nomeados em `demo-profile.test.tsx`:
      `"retorna false quando a chave está ausente do mapa"`,
      `"retorna true quando featureFlags.demo_febraban = true"`,
      `"retorna false quando featureFlags.demo_febraban = false"`,
      `"retorna false sem usuário autenticado"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`
- [ ] Contagem da suíte ≥ baseline + 4

**Verify**:
```bash
cd apps/web && pnpm test src/providers/demo-profile.test.tsx
grep -n "DEFAULT_ON = new Set" src/providers/AuthProvider.tsx   # 4 chaves, sem demo_febraban
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): adiciona o gate do perfil demo-febraban`

---

### T2 ✅: Portar `PillToggleGroup` [P]

**What**: portar o componente de pills do febraban, literal.
**Where**: `src/components/shared/PillToggleGroup.tsx` (novo), `src/components/shared/PillToggleGroup.test.tsx` (novo)
**Origem**: `aira-demo-febraban/frontend/src/components/shared/PillToggleGroup.tsx`
**Depends on**: nenhuma
**Reuses**: `cn` (`src/lib/utils.ts`), `Badge size="2xs"` (`@aira/ui/components/badge`) — **verificado que existem no alvo**
**Requirement**: DFEB-16

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Arquivo portado com os dois `shape` (`"pill"` e `"rounded"`) e o cabeçalho de documentação
- [ ] Testes nomeados: `"shape=pill renderiza role=tablist com aria-selected no item ativo"`, `"clicar num item chama onValueChange com o value"`, `"item disabled não dispara onValueChange"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**: `cd apps/web && pnpm test src/components/shared/PillToggleGroup.test.tsx`

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): porta o PillToggleGroup do demo febraban`

---

### T3 ✅: Portar `ThemeToggle` [P]

**What**: portar o toggle claro/escuro do rodapé da sidebar.
**Where**: `src/components/shared/ThemeToggle.tsx` (novo), `src/components/shared/ThemeToggle.test.tsx` (novo)
**Origem**: `aira-demo-febraban/frontend/src/components/shared/ThemeToggle.tsx`
**Depends on**: nenhuma
**Reuses**: `ToggleIcon` (`@aira/ui/components/toggle-icon`), `useTheme` (`ThemeProvider` — expõe `isDarkMode`/`toggleTheme`, assinatura idêntica à origem)
**Requirement**: DFEB-12

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Porte literal, **incluindo** o bloco de `className` que neutraliza o `bg` do estado `on` e o comentário que explica os pares `data-[state=on]:hover:` / `dark:` (não simplificar — a origem documenta o empate de especificidade)
- [ ] Testes nomeados: `"clicar chama toggleTheme"`, `"pressed reflete isDarkMode"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**: `cd apps/web && pnpm test src/components/shared/ThemeToggle.test.tsx`

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): porta o ThemeToggle do demo febraban`

---

### T4 ✅: Portar `challenge-suggestions.ts` (dados) [P]

**What**: portar os 2 temas × 3 desafios, com o cabeçalho corrigido para a realidade do alvo.
**Where**: `src/features/home/challenge-suggestions.ts` (novo), `src/features/home/challenge-suggestions.test.ts` (novo)
**Origem**: `aira-demo-febraban/frontend/src/features/home/challenge-suggestions.ts` (88 linhas)
**Depends on**: nenhuma
**Reuses**: nada (dado estático)
**Requirement**: DFEB-18

**Tools**: MCP: NONE · Skill: `aira-ux-writing` (revisar sentence case dos `title`)

**Done when**:
- [ ] `CHALLENGE_THEMES` com os temas `innovation` ("Inovação") e `risk` ("Risco & compliance"), 3 sugestões cada, textos idênticos à origem
- [ ] **Cabeçalho reescrito**: a origem manda "mexeu no texto, rode o teste" e cita `select-squad.ts`, que **não existe** neste repo (a triagem é do backend). O comentário portado deve registrar que `expectedSquadId` é documentação e que `squad-impact-simulation` **não existe** em `src/mocks/aira-squad-mock-data.ts`. Copiar o cabeçalho intacto planta instrução falsa.
- [ ] **NÃO** portar `challenge-suggestions.test.ts` da origem (trava a heurística de `select-squad.ts`)
- [ ] Testes nomeados: `"cada tema tem exatamente 3 sugestões"`, `"nenhum prompt é vazio"`, `"os ids dos temas são únicos"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**: `cd apps/web && pnpm test src/features/home/challenge-suggestions.test.ts`

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): porta os desafios sugeridos do demo febraban`

---

### T5 ✅: Portar `ChallengeSuggestions` [P]

**What**: portar o accordion de sugestões de desafio.
**Where**: `src/features/home/ChallengeSuggestions.tsx` (novo), `src/features/home/ChallengeSuggestions.test.tsx` (novo)
**Origem**: `aira-demo-febraban/frontend/src/features/home/ChallengeSuggestions.tsx`
**Depends on**: T2, T4
**Reuses**: `Accordion/AccordionItem/AccordionTrigger/AccordionContent` (`@aira/ui/components/accordion` — existe), `PillToggleGroup` (T2), `CHALLENGE_THEMES` (T4)
**Requirement**: DFEB-15, DFEB-16, DFEB-17

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Porte literal (props: `{ onPick: (prompt: string) => void }`)
- [ ] Testes nomeados: `"o accordion nasce fechado (só o gatilho 'Me sugira um desafio')"`, `"abrir revela os chips de tema e 3 cards do primeiro tema"`, `"trocar de tema troca o trio de cards"`, `"clicar num card chama onPick com o prompt do desafio"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**: `cd apps/web && pnpm test src/features/home/ChallengeSuggestions.test.tsx`

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): porta o componente de desafios sugeridos`

---

### T6 ✅: Criar `AppSidebarDemoFebraban` [P]

**What**: portar a sidebar do demo, adaptada às rotas e ao glossário do Plataform.
**Where**: `src/components/shared/AppSidebarDemoFebraban.tsx` (novo), `src/components/shared/AppSidebarDemoFebraban.test.tsx` (novo)
**Origem**: `aira-demo-febraban/frontend/src/components/shared/AppSidebarMVP.tsx` (227 linhas)
**Depends on**: T3
**Reuses**: `Sidebar*` + `useSidebar` (`@aira/ui/components/sidebar`), `AiraLogo`, `UserMenu`, `ThemeToggle` (T3), `LIBRARY_TABS` (`features/aira-squad/library/library-nav.ts`), `GLOSSARY.AGENTS_SQUADS`, `toast` (sonner)
**Requirement**: DFEB-07 a DFEB-13

**Tools**: MCP: NONE · Skills: `coding-guidelines`, `react-composition-patterns`

**Done when**:
- [ ] Rotas derivadas de `LIBRARY_TABS` por `id` (`"squads"` e `"activity"`) — **nenhum path hardcoded**. Um `/canvas/squads` copiado da origem cai no catch-all `→ /` em silêncio (`App.tsx:181`).
- [ ] `GLOSSARY.AGENTS_SQUADS` no rótulo do item de Squads (a origem usa `GLOSSARY.AI_SQUADS`, inexistente aqui)
- [ ] Rodapé com `ThemeToggle` **e** `UserMenu collapsed={false}` (decisão D-05)
- [ ] `TOUCH_BUTTON_CLASS`, `TOTEM_EXTERNAL_LINKS`, `openExternalLink` e `handleSidebarClick` mantidos da origem
- [ ] **Nada** de Espaços, Clientes, `useWorkspaces`, `useTenants` ou feature gates
- [ ] `AppSidebarMVP.tsx` **não é tocado** (`git diff --stat` não o lista)
- [ ] Testes nomeados (padrão `vi.hoisted` + `ctrl` de `AppSidebarMVP.test.tsx`):
      `"expandida renderiza Novo chat, Agents Squads, Sessões, Minhas Personas e Pesquisas Quali"`,
      `"não renderiza Espaços nem Clientes"`,
      `"o item de Squads navega para o path de LIBRARY_TABS['squads']"`,
      `"em /canvas/library/squads só o item de Squads fica ativo"`,
      `"em /canvas/library/sessions só o item de Sessões fica ativo"`,
      `"Pesquisas Quali sem URL mostra o toast 'Em breve' e não chama window.open"`,
      `"colapsada esconde os grupos e mostra só o rail"`,
      `"navegar com a sidebar expandida a fecha"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**:
```bash
cd apps/web && pnpm test src/components/shared/AppSidebarDemoFebraban.test.tsx
git diff --stat -- src/components/shared/AppSidebarMVP.tsx   # vazio
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): cria a sidebar do perfil demo-febraban`

---

### T7 ✅: Ligar o desafio na `HomeView` [P]

**What**: montar o `ChallengeSuggestions` na home só quando o perfil está ativo.
**Where**: `src/features/home/HomeView.tsx` (modificar), `src/features/home/HomeView.test.tsx` (modificar)
**Depends on**: T1, T5
**Reuses**: `promptRef` (`PromptBarHandle`) já declarado no arquivo e hoje sem consumidor
**Requirement**: DFEB-14, DFEB-17, DFEB-03

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Diff do `HomeView.tsx` = `useIsDemoFebraban()` + **um** bloco condicional dentro do `div` que já envolve o `PromptBar`
- [ ] `HomeView.test.tsx` mocka `@/providers/demo-profile` (TD-02) — sem isso o teste **quebra**: `useAuth` (`AuthProvider.tsx:394`) e `useTenant` (`TenantProvider.tsx:88`) lançam fora dos providers, e o teste atual não os monta
- [ ] O mock do `PromptBar` vira `forwardRef` + `useImperativeHandle({ setText })` (TD-03) — o mock atual descarta o ref, então `promptRef.current` seria `null` e o teste passaria sem provar nada
- [ ] Testes nomeados: `"com o perfil desligado, 'Me sugira um desafio' não está no documento"`, `"com o perfil ligado, o gatilho de desafios aparece abaixo do PromptBar"`, `"clicar num card de desafio chama setText do PromptBar com o prompt"`
- [ ] Os testes pré-existentes de `HomeView.test.tsx` seguem verdes **sem alteração de asserção** (só o wrapper/mocks mudam)
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Verify**:
```bash
cd apps/web && pnpm test src/features/home/HomeView.test.tsx
git diff -- src/features/home/HomeView.tsx    # 1 hook + 1 bloco condicional
```

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): exibe os desafios sugeridos no perfil demo-febraban`

---

### T8 ✅: Escolher a sidebar no `AppLayout` [P]

**What**: montar `AppSidebarDemoFebraban` quando o perfil está ativo, preservando `collapsible`.
**Where**: `src/layouts/AppLayout.tsx` (modificar linha 219), `src/layouts/AppLayout.test.tsx` (modificar)
**Depends on**: T1, T6
**Reuses**: `isAgentHub` já calculado (`AppLayout.tsx:204`)
**Requirement**: DFEB-06, DFEB-03

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] O valor de `collapsible` (`"offcanvas"` em `/canvas` e `/canvas/triage`, `"icon"` no resto) é o **mesmo** para as duas sidebars — extraído para uma const única
- [ ] `AppLayout.test.tsx` ganha o perfil no `ctrl` (`vi.hoisted`) com **default `false`**, para que os asserts existentes sigam falando do `AppSidebarMVP`
- [ ] Testes nomeados: `"perfil desligado monta o AppSidebarMVP"`, `"perfil ligado monta o AppSidebarDemoFebraban"`, `"em /canvas o perfil ligado recebe collapsible='offcanvas'"`
- [ ] Header, `TenantSwitcher`, banner de processing e `Outlet` inalterados
- [ ] Gate build passa: `cd apps/web && pnpm test && pnpm typecheck && pnpm build`
- [ ] Contagem da suíte ≥ baseline + todos os testes novos (T1–T8)

**Verify**:
```bash
cd apps/web && pnpm test && pnpm typecheck && pnpm build
```

**Tests**: unit · **Gate**: build
**Commit**: `feat(web): monta a sidebar do perfil demo-febraban no AppLayout`

---

### T9 ✅: Guarda de default-off no backend (P2)

**What**: travar por teste que uma chave de perfil não ligada NÃO aparece ligada no `/me`, e documentar como gravar a flag.
**Where**: `apps/api-app/src/application/use-cases/resolve-user-feature-flags.spec.ts` (modificar), `.specs/features/perfil-demo-febraban/README-operacao.md` (novo)
**Depends on**: nenhuma (independente do front)
**Reuses**: `toEffectiveFeatureFlags` (`domain/shared/feature-flags.ts`), specs existentes do use case
**Requirement**: DFEB-19, DFEB-02 (lado backend)

**Tools**: MCP: NONE · Skill: `coding-guidelines`

**Done when**:
- [ ] Testes nomeados: `"toEffectiveFeatureFlags(null) não inclui demo_febraban"`, `"demo_febraban gravada no usuário volta no mapa efetivo"`
- [ ] `DEFAULT_ON` do backend segue com **uma** chave (`workspaces`)
- [ ] Nenhuma migração de schema (o modelo `{ name, enable }[]` já é livre) — registrado no doc
- [ ] Doc de operação com o comando/caminho para gravar `{ name: 'demo_febraban', enable: true }` na conta do demo e como reverter
- [ ] Gate quick passa: `cd apps/api-app && pnpm test:vitest`

**Verify**: `cd apps/api-app && pnpm test:vitest resolve-user-feature-flags`

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-app): trava o default-off do perfil demo-febraban`

---

### T10: Toggle do perfil na UI de admin (P3 — adiável)

**What**: expor `demo-febraban` como item revogável no painel de features do membro.
**Where**: `src/features/settings/components/member-accordion/FeatureToggleMatrix.tsx` (modificar) + seu teste
**Depends on**: T9
**Reuses**: array `FEATURES` do próprio arquivo; padrão dos itens `generate_personas`/`run_quali`
**Requirement**: DFEB-20

**Tools**: MCP: NONE · Skills: `coding-guidelines`, `aira-ux-writing`

**Done when**:
- [ ] Entrada nova em `FEATURES` com `key: 'demo_febraban'`, rótulo em sentence case e ícone
- [ ] Decidir o `toolKey` correspondente ou justificar por que o item não mapeia para `TenantToolsEnabled` (o tipo hoje exige `toolKey` — **isto é uma pergunta em aberto**, ver Riscos)
- [ ] Teste nomeado: `"o toggle de demo-febraban reflete e edita a flag individual do membro"`
- [ ] Gate quick passa: `cd apps/web && pnpm test`

**Tests**: unit · **Gate**: quick
**Commit**: `feat(web): permite ligar o perfil demo-febraban pela UI de features`

---

## Parallel Execution Map

```
Fase 1:  T1
Fase 2:  ├── T2 [P]
         ├── T3 [P]
         └── T4 [P]
Fase 3:  ├── T5 [P]   (← T2, T4)
         └── T6 [P]   (← T3)
Fase 4:  ├── T7 [P]   (← T1, T5)
         └── T8 [P]   (← T1, T6)
Fase 5:  T9 → T10     (P2/P3 — independentes do front)
```

Todas as tasks são `web`/`api-app` unit (Vitest), **parallel-safe: Sim**
(TESTING.md — jsdom isolado por arquivo; api-app unit sem I/O). Nenhum par `[P]`
da mesma fase toca o mesmo arquivo.

---

## Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 helper + 1 linha de union (coeso: é o gate) | ✅ |
| T2 | 1 componente | ✅ |
| T3 | 1 componente | ✅ |
| T4 | 1 arquivo de dados | ✅ |
| T5 | 1 componente | ✅ |
| T6 | 1 componente | ✅ |
| T7 | 1 arquivo modificado | ✅ |
| T8 | 1 arquivo modificado | ✅ |
| T9 | 1 spec + 1 doc | ✅ |
| T10 | 1 arquivo modificado | ✅ |

---

## Check 2 — Diagrama × definição

| Task | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | nenhuma | Fase 1, sem seta de entrada | ✅ |
| T2 | nenhuma | Fase 2, `[P]` | ✅ |
| T3 | nenhuma | Fase 2, `[P]` | ✅ |
| T4 | nenhuma | Fase 2, `[P]` | ✅ |
| T5 | T2, T4 | `T2, T4 → T5` | ✅ |
| T6 | T3 | `T3 → T6` | ✅ |
| T7 | T1, T5 | `T1, T5 → T7` | ✅ |
| T8 | T1, T6 | `T1, T6 → T8` | ✅ |
| T9 | nenhuma | Fase 5, sem seta de entrada | ✅ |
| T10 | T9 | `T9 → T10` | ✅ |

Nenhum par `[P]` da mesma fase depende do outro. ✅

---

## Check 3 — Co-locação de testes

| Task | Camada criada/modificada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | web hooks (`src/**/*.test.ts(x)`) | unit | unit | ✅ |
| T2 | web components | unit | unit | ✅ |
| T3 | web components | unit | unit | ✅ |
| T4 | web (módulo de dados) | unit | unit | ✅ |
| T5 | web components | unit | unit | ✅ |
| T6 | web components | unit | unit | ✅ |
| T7 | web components | unit | unit | ✅ |
| T8 | web components | unit | unit | ✅ |
| T9 | api-app application | unit (Vitest) | unit | ✅ |
| T10 | web components | unit | unit | ✅ |

Nenhuma task produz código sem verificação. ✅

---

## Riscos / perguntas em aberto

1. **T10 — `toolKey` obrigatório**: `FeatureDef` no `FeatureToggleMatrix` exige
   `toolKey: keyof TenantToolsEnabled`, e o perfil demo não é uma "ferramenta do
   cliente". Ou o tipo ganha `toolKey?`, ou o perfil não entra nessa matriz e vira
   um controle próprio. Como é P3, a decisão pode esperar — **não bloqueia T1–T9**.
2. **T9 — onde gravar a flag**: no `User.featureFlags` (vale para o próprio
   tenant) ou no `mjv-assignment` (vale por cliente). Depende de qual conta fará o
   demo; o doc de operação deve registrar a escolha feita.
3. **Baseline da suíte**: TESTING.md registra 136 arquivos / 788 testes, medido em
   agosto. Se o número real divergir na medição inicial, use o real — a regra é
   "não reduzir", não "bater 788".
