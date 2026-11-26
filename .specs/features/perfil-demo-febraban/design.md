# Perfil demo-febraban — design

**Spec**: `.specs/features/perfil-demo-febraban/spec.md`
**Context**: `.specs/features/perfil-demo-febraban/context.md`
**Status**: Draft

---

## Architecture Overview

O perfil é **uma flag e dois pontos de decisão**. Nada de provider novo, nada de
rota nova, nada de estado global: o backend já devolve o mapa `featureFlags` no
`/me`, o `useCanUseFeature` já o resolve, e só dois componentes perguntam se o
perfil está ativo — o `AppLayout` (qual sidebar montar) e a `HomeView` (montar ou
não o bloco de desafios).

```mermaid
graph TD
    BE["api-app<br/>resolveUserFeatureFlags()"] -->|"featureFlags: { demo_febraban: true }"| AP["AuthProvider<br/>user.featureFlags"]
    AP --> UCF["useCanUseFeature('demo_febraban')<br/>ausente ⇒ false"]
    UCF --> HOOK["useIsDemoFebraban()<br/>providers/demo-profile.ts<br/>FONTE ÚNICA"]

    HOOK --> LAY["AppLayout"]
    HOOK --> HOME["HomeView"]

    LAY -->|"perfil ON"| SB2["AppSidebarDemoFebraban (novo)"]
    LAY -->|"perfil OFF"| SB1["AppSidebarMVP (intocado)"]

    HOME -->|"perfil ON"| CS["ChallengeSuggestions (portado)"]
    HOME -->|"perfil OFF"| NADA["nada no DOM"]

    CS --> PTG["PillToggleGroup (portado)"]
    CS --> CT["CHALLENGE_THEMES<br/>challenge-suggestions.ts (portado)"]
    CS -->|"setText(prompt)"| PB["PromptBar (existente, via ref)"]

    SB2 --> TT["ThemeToggle (portado)"]
    SB2 --> UM["UserMenu (existente)"]
    SB2 --> LN["LIBRARY_TABS + GLOSSARY (existentes)"]
```

**Princípio de contenção**: nenhum arquivo existente ganha lógica de perfil além
de duas linhas condicionais (`AppLayout`, `HomeView`) e uma chave no union de
`FeatureKey`. Isso é o que torna DFEB-03 ("flag off ⇒ shell atual intacto")
verificável em vez de esperançoso.

> Nota de ferramenta: a skill `mermaid-studio` não está instalada neste ambiente
> — o diagrama acima é bloco mermaid inline. Instalá-la daria render SVG/PNG e
> validação.

---

## Code Reuse Analysis

### Existentes a aproveitar

| Componente | Local | Como usar |
| --- | --- | --- |
| `useCanUseFeature` | `src/providers/AuthProvider.tsx:429` | Base do `useIsDemoFebraban` — já trata usuário nulo e default-off por ausência |
| `UserMenu` | `src/components/shared/UserMenu.tsx` | Rodapé da sidebar do perfil (`collapsed={false}`), mesmo uso do `AppSidebarMVP.tsx:422` |
| `LIBRARY_TABS` | `src/features/aira-squad/library/library-nav.ts` | Rótulo, ícone e **rota** das seções Squads/Sessões — evita hardcode e o catch-all |
| `GLOSSARY.AGENTS_SQUADS` | `src/lib/ui/glossary.ts` | Rótulo do item de Squads |
| `Sidebar*` (`@aira/ui`) | `packages/aira-ui/src/components/sidebar.tsx` | `Sidebar`, `SidebarHeader/Content/Footer/Group/GroupLabel/Menu/MenuItem/MenuButton`, `useSidebar` |
| `accordion`, `toggle-icon`, `badge` (`@aira/ui`) | `packages/aira-ui/src/components/` | Dependências diretas do `ChallengeSuggestions`, `ThemeToggle` e `PillToggleGroup` — **verificado que existem** |
| `AiraLogo` | `@aira/ui/components/aira-logo` | Cabeçalho da sidebar (variantes `icon`/`full`) |
| `toast` (sonner) + `<Toaster/>` | `src/App.tsx:192` | Toast "Em breve" dos links externos |
| `useTheme` | `src/providers/ThemeProvider.tsx` | `isDarkMode` / `toggleTheme` — assinatura idêntica à do febraban |
| `cn` | `src/lib/utils.ts` | `PillToggleGroup` |
| `PromptBar` + `PromptBarHandle` | `src/features/workspaces/components/PromptBar` | `HomeView` já usa o ref; o desafio só chama `setText` |

### Pontos de integração

| Sistema | Integração |
| --- | --- |
| `api-app` (`resolveUserFeatureFlags`) | Sem alteração de código: o modelo `FeatureFlag = { name, enable }[]` é livre. Ligar o perfil = gravar `{ name: 'demo_febraban', enable: true }` no usuário (ou no `mjv-assignment`). **Sem migração.** |
| `DEFAULT_ON` do backend (`domain/shared/feature-flags.ts`) | **Não** recebe a chave — hoje só tem `workspaces` |
| `DEFAULT_ON` do front (`AuthProvider.tsx:422`) | **Não** recebe a chave — é exatamente o que garante o default-off (DFEB-02) |

---

## Components

### 1. `useIsDemoFebraban` — fonte única do perfil

- **Propósito**: responder "o perfil demo-febraban está ativo?" num único lugar.
- **Local**: `src/providers/demo-profile.ts` (novo)
- **Interfaces**:
  - `export const DEMO_FEBRABAN_FLAG = 'demo_febraban'`
  - `export function useIsDemoFebraban(): boolean`
- **Dependências**: `useCanUseFeature` do `AuthProvider`
- **Reusa**: precedente de `src/providers/app-role.ts` — helpers de perfil vivem
  em arquivo próprio, não dentro do `AuthProvider.tsx`
- **Requisitos**: DFEB-05, DFEB-04 (a reatividade vem de graça: o `AuthProvider`
  recarrega `featureFlags` ao trocar de cliente e o hook re-renderiza)

### 2. `FeatureKey` — extensão do union

- **Propósito**: tornar `demo_febraban` uma chave tipada.
- **Local**: `src/providers/AuthProvider.tsx` (modificar linha 17)
- **Mudança**: `export type FeatureKey = 'workspaces' | 'generate_personas' | 'run_quali' | 'create_workspace' | 'demo_febraban'`
- **Não mudar**: `DEFAULT_ON` (linha 422). Adicionar a chave ali ligaria o perfil
  para todos os usuários — é o modo de falha mais provável desta feature.
- **Requisitos**: DFEB-01, DFEB-02

### 3. `PillToggleGroup` — porte literal

- **Propósito**: grupo de pills usado pelos chips de tema.
- **Local**: `src/components/shared/PillToggleGroup.tsx` (novo)
- **Interfaces**: `PillToggleGroupProps { items, value, onValueChange, shape?: "rounded" | "pill", className?, ariaLabel?, countBadgeVariant? }`
- **Dependências**: `cn`, `Badge` (`size="2xs"` — existe no alvo)
- **Porte**: cópia literal do febraban. O `ChallengeSuggestions` só usa
  `shape="pill"`; o ramo `"rounded"` vem junto por ser o mesmo arquivo da origem
  e ter call-sites futuros previstos no próprio cabeçalho do componente.
- **Requisitos**: DFEB-16

### 4. `ThemeToggle` — porte literal

- **Propósito**: alternar claro/escuro num toque, no rodapé da sidebar.
- **Local**: `src/components/shared/ThemeToggle.tsx` (novo)
- **Dependências**: `ToggleIcon` (`@aira/ui/components/toggle-icon`), `useTheme`
- **Porte**: literal, incluindo o bloco de `className` que neutraliza o `bg` do
  estado `on` (o comentário da origem explica por que os pares
  `data-[state=on]:hover:` e `dark:` são explícitos — não simplificar).
- **Requisitos**: DFEB-12

### 5. `CHALLENGE_THEMES` — porte de dados

- **Propósito**: 2 temas × 3 desafios do catálogo Febraban.
- **Local**: `src/features/home/challenge-suggestions.ts` (novo)
- **Interfaces**: `ChallengeSuggestion { title, prompt, expectedSquadId }`,
  `ChallengeTheme { id, label, suggestions }`, `CHALLENGE_THEMES: ChallengeTheme[]`
- **Adaptação obrigatória**: o cabeçalho do arquivo original manda "mexeu no
  texto, rode o teste" e cita `select-squad.ts` — que **não existe** no alvo. O
  comentário precisa ser reescrito no porte para dizer a verdade aqui: a triagem
  é do backend, `expectedSquadId` é documentação, e
  `squad-impact-simulation` **não existe** em `aira-squad-mock-data.ts`. Copiar o
  cabeçalho intacto planta uma instrução falsa no repo.
- **Requisitos**: DFEB-18

### 6. `ChallengeSuggestions` — porte literal

- **Propósito**: accordion "Me sugira um desafio" com chips de tema e 3 cards.
- **Local**: `src/features/home/ChallengeSuggestions.tsx` (novo)
- **Interfaces**: `ChallengeSuggestionsProps { onPick: (prompt: string) => void }`
- **Dependências**: `Accordion*` (`@aira/ui`), `PillToggleGroup` (C3),
  `CHALLENGE_THEMES` (C5)
- **Requisitos**: DFEB-15, DFEB-16, DFEB-17

### 7. `HomeView` — ponto de decisão 1

- **Propósito**: montar o bloco de desafios só no perfil.
- **Local**: `src/features/home/HomeView.tsx` (modificar)
- **Mudança**: `const isDemoFebraban = useIsDemoFebraban()` +
  `{isDemoFebraban && <ChallengeSuggestions onPick={(p) => promptRef.current?.setText(p)} />}`
  dentro do `div` que já envolve o `PromptBar`. O `promptRef` **já existe** no
  arquivo (declarado e hoje sem consumidor).
- **Impacto em teste existente**: `HomeView.test.tsx` renderiza sem
  `AuthProvider`/`TenantProvider`, e ambos os hooks (`useAuth`, `useTenant`)
  **lançam** fora do provider. Sem mock, o teste atual quebra. Ver Tech Decision
  TD-02.
- **Requisitos**: DFEB-14, DFEB-17

### 8. `AppSidebarDemoFebraban` — porte com adaptação

- **Propósito**: navegação enxuta do demo.
- **Local**: `src/components/shared/AppSidebarDemoFebraban.tsx` (novo)
- **Interfaces**: `AppSidebarDemoFebrabanProps { collapsible?: "icon" | "offcanvas" }`
- **Estrutura** (espelha a origem):
  - Header: colapsado = item de menu com logo `icon` → hover vira `PanelLeftOpen`,
    reabre; expandido = `AiraLogo variant="full"` (→ `/`) + botão fechar.
  - Content (só quando expandido): grupo 1 = **Novo chat** (`Plus`, → `/`);
    grupo 2 = **Agents Squads** + **Sessões**; grupo 3 = `SidebarGroupLabel`
    "Personas Sintéticas" com **Minhas Personas** (`Users`) e **Pesquisas Quali**
    (`ClipboardPen`), ambos externos.
  - Footer: `ThemeToggle` + `UserMenu collapsed={false}` (D-05), só quando expandido.
- **Adaptações sobre o original** (o que impede o porte literal):
  | Origem (febraban) | Alvo (Plataform) |
  | --- | --- |
  | `import { SQUADS_TAB, SESSIONS_TAB } from ".../library-nav"` | `LIBRARY_TABS.find(t => t.id === "squads" \| "activity")` |
  | rotas `/canvas/squads`, `/canvas/squads/activity` | vêm do `path` das tabs: `/canvas/library/squads`, `/canvas/library/sessions` |
  | `GLOSSARY.AI_SQUADS` | `GLOSSARY.AGENTS_SQUADS` |
  | ativo: `pathname.startsWith("/canvas/squads")` | `pathname.startsWith("/canvas/library")`, com Sessões avaliada **antes** (é rota irmã, não subpath — mas a ordem preserva a intenção da origem e sobrevive a um futuro aninhamento) |
  | rodapé só com `ThemeToggle` | `ThemeToggle` + `UserMenu` |
- **Manter da origem**: `TOUCH_BUTTON_CLASS` (`h-10 px-3 [&>svg]:size-5`),
  `TOTEM_EXTERNAL_LINKS` (`{ personas: null, quali: null }`), `openExternalLink`
  (`window.open(url, "_blank", "noopener")` / `toast.info("Em breve")`),
  `handleSidebarClick` (clique no rail colapsado reabre), fechar após navegar.
- **Não portar**: o `useEffect` que força `setOpen(false)` em `/` (é do
  `AppSidebarMVP` do alvo, não da origem) e qualquer referência a Espaços,
  Clientes, `useWorkspaces`, `useTenants` ou feature gates.
- **Requisitos**: DFEB-07 a DFEB-13

### 9. `AppLayout` — ponto de decisão 2

- **Propósito**: escolher a sidebar pelo perfil.
- **Local**: `src/layouts/AppLayout.tsx` (modificar linha 219)
- **Mudança**:
  ```tsx
  const isDemoFebraban = useIsDemoFebraban();
  const collapsible = isAgentHub ? "offcanvas" : "icon";
  ...
  {isDemoFebraban
    ? <AppSidebarDemoFebraban collapsible={collapsible} />
    : <AppSidebarMVP collapsible={collapsible} />}
  ```
  Nada mais do layout muda — header, `TenantSwitcher`, banner de processing e
  `Outlet` seguem idênticos para os dois perfis.
- **Requisitos**: DFEB-06

---

## Data Models

Nenhum modelo novo. Os dois relevantes já existem:

```typescript
// apps/api-app/src/domain/shared/feature-flag.types.ts — INALTERADO
interface FeatureFlag { name: string; enable: boolean }
// ligar o perfil = { name: 'demo_febraban', enable: true } no array do usuário
```

```typescript
// apps/web/src/features/home/challenge-suggestions.ts — PORTADO
interface ChallengeSuggestion { title: string; prompt: string; expectedSquadId: string }
interface ChallengeTheme { id: string; label: string; suggestions: ChallengeSuggestion[] }
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário |
| --- | --- | --- |
| `featureFlags` sem a chave (ambiente antigo) | `useCanUseFeature` cai no `DEFAULT_ON.has()` ⇒ `false` | Shell padrão, sem erro nem log |
| Usuário não autenticado | `useCanUseFeature` retorna `false` antes de tocar em flags | Não aplicável (`AuthGuard` já barra) |
| URL externa `null` (Personas/Quali) | `openExternalLink` mostra `toast.info("Em breve")` e não navega | Feedback imediato, permanece na página |
| `LIBRARY_TABS` sem a tab esperada (refactor futuro) | O item não renderiza (`find` ⇒ `undefined`), em vez de navegar para uma rota inventada | Item some — falha visível, não navegação quebrada |
| Tema com menos de 3 sugestões | Grid renderiza o que houver | Layout com 1–2 cards, sem quebra |

---

## Tech Decisions

| Decisão | Escolha | Racional |
| --- | --- | --- |
| **TD-01** Onde vive o helper do perfil | Arquivo próprio `providers/demo-profile.ts` | Precedente explícito de `app-role.ts`. Também mantém o diff do `AuthProvider.tsx` em **uma linha** (o union), o que é o que torna DFEB-03 auditável. |
| **TD-02** Como os testes existentes lidam com o novo hook | `vi.mock("@/providers/demo-profile")` nos testes de `HomeView` e `AppLayout` | `useAuth` (AuthProvider.tsx:394) e `useTenant` (TenantProvider.tsx:88) **lançam** fora do provider, e nenhum dos dois testes monta esses providers. Montá-los arrastaria boot/fetch do `AuthProvider` para dentro de testes de layout. Mockar o módulo do perfil é 1 linha e casa com o padrão `vi.hoisted` + `ctrl` já usado nos dois arquivos. |
| **TD-03** Como provar que o card preenche o prompt | Mock do `PromptBar` com `forwardRef` + `useImperativeHandle({ setText })` | O mock atual do `HomeView.test.tsx` é uma função simples que **descarta o ref** — com ele, `promptRef.current` é `null` e o teste passaria sem provar nada. |
| **TD-04** Item ativo da sidebar | Derivar `path` de `LIBRARY_TABS` por `id` | Hardcodar `/canvas/squads` (rota da origem) cairia no catch-all `→ /` **em silêncio** — sem erro de tipo, sem exceção, sem log. |
| **TD-05** Rodapé com `UserMenu` | Manter (D-05) | O Plataform tem `AuthGuard`; a origem é totem sem login. Sem o menu não há logout. |
| **TD-06** Sidebar nova em vez de ramificar | `AppSidebarDemoFebraban.tsx` separado (D-03) | O `AppSidebarMVP` tem 443 linhas, 4 feature gates, 2 modais e 2 hooks de fetch. Ramificar ali arrisca todos os perfis para servir um. |
| **TD-07** Gate de verificação do web | `pnpm test && pnpm typecheck && pnpm build` | `pnpm lint` sai com `eslint: command not found` no `apps/web` (TESTING.md) — vermelho permanente, indistinguível de regressão. |

---

## Armadilhas verificadas (não são hipóteses)

1. **Rotas divergentes**: `/canvas/squads/*` (origem) não existe no alvo; o alvo
   registra `/canvas/library/*` (`App.tsx:132-135`). Erro aqui é silencioso.
2. **`DEFAULT_ON`**: incluir `demo_febraban` liga o perfil para 100% dos usuários.
3. **Providers que lançam**: `useAuth` e `useTenant` derrubam qualquer teste que
   monte `HomeView`/`AppLayout` sem mock (TD-02).
4. **Mock do `PromptBar` sem ref** (TD-03) — teste verde que não prova nada.
5. **Timeout de 5 s**: `pnpm test` é `vitest run` puro; `pnpm test:coverage` usa
   30 s. Um teste lento passa num e estoura no outro (TESTING.md).
6. **`coverage.thresholds` global** (linhas 82 / ramos 75): rodar `--coverage`
   sobre um arquivo isolado sai com código 1. Medir arquivo exige
   `--coverage.thresholds.lines=0 --coverage.thresholds.branches=0`.
7. **`apps/web` não tem `strictNullChecks`**: afrouxar tipo aqui não é verificado
   pelo `tsc` — não confiar no typecheck como prova de null-safety.
8. **`AppSidebarMVP.test.tsx` é permissivo por padrão** (chave desconhecida ⇒
   `true`). Não é problema para a sidebar nova (arquivo separado), mas o
   `AppLayout.test.tsx` precisa do perfil explicitamente **desligado** para que os
   asserts existentes continuem falando do `AppSidebarMVP`.
