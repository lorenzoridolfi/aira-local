# Personas Sintéticas (Front-end) — Design

**Spec**: `.specs/features/personas-sinteticas-frontend/spec.md`
**Status**: Draft

---

## Architecture Overview

A feature de personas sintéticas no front-end é uma jornada **majoritariamente mockada** composta por 4 rotas principais, governada por um contexto global (`ReviewContext`) e protegida por feature flag de tenant. A arquitetura atual prioriza demonstração da UX sobre integração real.

```mermaid
graph TD
    subgraph Routes
        A["/personas<br/>HomePersonasView"]
        B["/personas/briefing<br/>ReviewView → ReviewAttributesView"]
        C["/personas/selection<br/>UsersView"]
        D["/chat<br/>ChatView"]
    end

    subgraph State
        RC["ReviewContext<br/>(sessionStorage v2)"]
        MOCK["mocks/*<br/>(dados estáticos)"]
    end

    subgraph Shared
        PEM["PersonaExplorerModal"]
        PPS["PersonaProfileSections"]
        PE["PersonaEditModal<br/>PersonaSectionEditModal"]
        PDF["export-persona.ts"]
    end

    A -->|"Criar novo"| B
    B -->|"startProcessing(personas)"| C
    A -->|"Abrir card"| PEM
    C -->|"Inspecionar"| PEM
    PEM --> PPS
    PEM --> PDF
    C --> PE

    RC -.->|"setReview / read"| A
    RC -.->|"setReview / read"| B
    RC -.->|"setReview / read"| C
    MOCK -.->|"MOCK_PERSONA_GROUPS"| A
    MOCK -.->|"MOCK_USERS"| C
    MOCK -.->|"MOCK_REVIEW_STATE"| RC

    D -->|"artifact picker"| MOCK
```

---

## Component Architecture (Camadas)

```mermaid
graph LR
    subgraph Presentation
        Views["Views<br/>(HomePersonasView,<br/>ReviewAttributesView,<br/>UsersView, ChatView)"]
    end

    subgraph Feature Components
        Grid["SyntheticUsersGrid"]
        Card["PersonaCard / PersonaListItem"]
        Explorer["PersonaExplorerModal"]
        Wizard["BriefingStep / AttributesStep"]
        Toolbar["SelectionToolbar"]
    end

    subgraph Shared Components
        Profile["PersonaProfileSections"]
        Edit["PersonaEditModal"]
        SectionEdit["PersonaSectionEditModal"]
        Delete["PersonaDeleteDialogs"]
    end

    subgraph Hooks & State
        ReviewCtx["ReviewContext (Provider)"]
        PersonaEdit["use-persona-editing"]
        TenantFlag["useTenantToolEnabled"]
    end

    subgraph Data Layer
        Mocks["mocks/ (static JSON)"]
        Session["sessionStorage<br/>(aira:review-state-v2)"]
    end

    Views --> Grid
    Views --> Wizard
    Grid --> Card
    Grid --> Explorer
    Explorer --> Profile
    Views --> ReviewCtx
    Views --> TenantFlag
    UsersView --> PersonaEdit
    PersonaEdit --> Edit
    PersonaEdit --> SectionEdit
    PersonaEdit --> Delete
    ReviewCtx --> Session
    ReviewCtx --> Mocks
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | Papel |
|-----------|----------|-------|
| `@aira/ui` (design system) | `packages/ui/` | Button, Badge, Avatar, ScrollArea, Skeleton, Dialog, DropdownMenu, Slider, Tabs, Toggle, Popover, FilterToolbar, PageHeader, ViewModeToggle, ItemCard, IconButton |
| `ResponsiveDialog / ResponsiveAlertDialog` | `components/shared/responsive-modal` | Modais responsivos (mobile drawer / desktop dialog) |
| `PersonaProfileSections` | `components/shared/PersonaProfileSections.tsx` | Acordeões de perfil reutilizados no Explorer e no UsersView |
| `PersonaEditModal` | `components/shared/PersonaEditModal.tsx` | Edição global de persona |
| `PersonaSectionEditModal` | `components/shared/PersonaSectionEditModal.tsx` | Edição por seção (dot-notation) |
| `PersonaDeleteDialogs` | `components/shared/PersonaDeleteDialogs.tsx` | Diálogos de confirmação de exclusão |
| `PageSidebarLayout` | `layouts/PageSidebarLayout.tsx` | Layout sidebar + main (usado em ReviewAttributesView e UsersView) |
| `generateAvatar` | `lib/avatar.ts` | Geração determinística de avatares por seed |
| `exportPDF` | `lib/export-persona.ts` | Exportação de persona para PDF (HTML → print) |
| `useTokenCounter` | `hooks/use-token-counter.ts` | Contagem de caracteres/tokens com limite |
| `TagPicker` | `features/review/components/TagPicker.tsx` | Seleção de tags livres com catálogo persistido |

### Integration Points

| Sistema | Método de Integração |
|---------|---------------------|
| Feature Flag (backend real) | `useTenantToolEnabled("personas_sinteticas")` → consulta config do tenant via `TenantProvider` |
| SessionStorage | `ReviewContext` persiste em `aira:review-state-v2` — serialização JSON com debounce 300ms |
| localStorage | Chat (`aira_chat_messages`), catálogo de tags |
| Route Guard | `RequirePhase` wrapper verifica `review.phase` antes de liberar `/personas/selection` |

---

## Components

### ReviewContext (State Manager)

- **Purpose**: Estado global da jornada de criação (briefing → atributos → processing → seleção)
- **Location**: `providers/ReviewContext.tsx`
- **Interfaces**:
  - `useReview(): { review, setReview, isProcessing, processingProgress, processingKind, startProcessing, saveStatus }`
  - `getReachablePhases(phase): Set<string>` — determina tabs desbloqueadas
- **Persistência**: sessionStorage (`aira:review-state-v2`), debounce 300ms, fallback para `MOCK_REVIEW_STATE`
- **Dependências**: `MOCK_REVIEW_STATE` (seed inicial)
- **Concern**: Acoplamento forte aos mocks; em produção, `useState(null)` + fetch da API

### HomePersonasView (Listagem)

- **Purpose**: Home da jornada — grid/lista de grupos com busca, seleção e ações
- **Location**: `features/synthetic-users/components/HomePersonasView.tsx`
- **Interfaces**:
  - Rota: `/personas`
  - Props: nenhuma (standalone)
- **Dependências**: `MOCK_PERSONA_GROUPS`, `useTenantToolEnabled`, `SyntheticUsersGrid`, `SelectionToolbar`, `PageHeader`, `FilterToolbar`, `ViewModeToggle`
- **Feature Flag**: "Criar novo" desabilitado com tooltip quando `personas_sinteticas` = false

### SyntheticUsersGrid (Container de Cards)

- **Purpose**: Renderiza cards em grid ou lista, agrupa por `generated_at` (RunGroupHeader), gerencia modais
- **Location**: `features/synthetic-users/components/SyntheticUsersGrid.tsx`
- **Interfaces**:
  - `SyntheticUsersGridProps` — clusters, viewMode, selectedIds, callbacks (onDeleteRun, onToggleSelection, onItemClick, etc.)
  - Exporta `getSampleCount` via helper
- **Dependências**: `PersonaCard`, `PersonaListItem`, `PersonaExplorerModal`, `CreateNewCard`, `RunGroupHeader`, `ReviewContext`
- **Reuses**: `ResponsiveAlertDialog` (confirmação de exclusão de disparo)

### ReviewAttributesView (Wizard Briefing + Atributos)

- **Purpose**: Wizard de 2 steps: BriefingStep (nome, perfil, participantes, tags, audience) → AttributesStep (seleção/customização de atributos)
- **Location**: `features/review/ReviewAttributesView.tsx`
- **Interfaces**:
  - Props: `{ descricao, objetivos, startAt? }`
  - Rota: `/personas/briefing` (via `ReviewView` wrapper)
- **Dependências**: `ReviewContext`, `BriefingStep`, `AttributesStep`, `PersonasCreationSidebar`, `PageSidebarLayout`
- **Navegação**: Ao clicar "Gerar" → `startProcessing("personas")` → redirect para `/personas/selection`

### UsersView (Seleção/Revisão de Personas)

- **Purpose**: Visualização detalhada de personas geradas, alocação entre grupos, edição individual
- **Location**: `features/users/UsersView.tsx`
- **Interfaces**:
  - Rota: `/personas/selection`
  - Guard: `RequirePhase phase="personas"` — redireciona se jornada não avançou
- **Dependências**: `ReviewContext`, `use-persona-editing`, `PersonaExplorerModal`, `PersonaEditModal`, `PersonaSectionEditModal`, `PersonaDeleteDialogs`, `GroupHeader`, `PageSidebarLayout`, `MOCK_USERS`
- **Reuses**: `exportPersonasGroupPDF` para export em lote

### PersonaExplorerModal (Detalhe)

- **Purpose**: Modal fullscreen com sidebar navegável (personas) + painel principal (perfil completo)
- **Location**: `features/synthetic-users/components/PersonaExplorerModal.tsx`
- **Interfaces**:
  - `{ open, onOpenChange, cluster, users?, initialUserId? }`
- **Dependências**: `PersonaProfileSections`, `exportPDF`, `generateAvatar`, `ResponsiveDialog`
- **Comportamento**: Sidebar colapsável (desktop); seleção por clique alterna perfil

### ChatView (Chat com Personas)

- **Purpose**: Chat standalone com streaming mockado; personas anexáveis via artifact picker
- **Location**: `features/chat/ChatView.tsx`
- **Interfaces**:
  - Rota: `/chat`
- **Persistência**: `localStorage` (`aira_chat_messages`)
- **Dependências**: `PromptBar` (artifact picker inclui personas), `ChatMessage`, mock responses

---

## Data Models

### PersonaGroup (Grupo)

```typescript
interface PersonaGroup {
  id: string;
  label: string;
  description: string;
  participantes?: number;
  persona_ids?: number[];
  sample_count?: number;
  generated_at?: string;
  created_at?: string;
  updated_at?: string;
  briefing?: { name?, objetivos?, template?, contextFileNames? };
  attributes?: AttributeChip[];
  tags?: string[];
}
```

**Source**: `features/synthetic-users/types.ts`
**Relationships**: referencia `PersonaProfile.id` via `persona_ids`; alimenta `ReviewState.groups`

### PersonaProfile (Persona Individual)

```typescript
interface PersonaProfile {
  id: number;
  clusterId?: string;        // vincula ao PersonaGroup.id
  nome, idade, sexo, classe, escolaridade, estadoCivil, filhos: ...;
  profissao, cidade, resumo: string;
  // Extended
  bairro, cargo, rendaFamiliar, idadeFilhos: string;
  // Síntese
  identity?, fraseAxioma?, badges?, resumoDemografico?: string;
  // Seções (acordeão)
  narrativa: { resumo?, expressaoComunicacao?, ... };
  personalidade: { ocean: { O, C, E, A, N }, resumo?, ... };
  axiomas: { resumo?, visaoMundo?, valoresCentrais?, ... };
  conhecimento: { pontos: string[], ... };
  consumo?: { resumo };
  comportamento?: { resumo, ganhos?, dores?, necessidades? };
  psicologia?: { tensaoCentral?, vulnerabilidadesMedos?, ... };
  b2b?: { caracteristicasEmpresa?, ... };
}
```

**Source**: `features/users/types.ts`
**Relationships**: `clusterId` → `PersonaGroup.id`

### ReviewState (Estado da Jornada)

```typescript
interface ReviewState {
  name?, tags?, audience?: Audience;
  descricao, objetivos: string;
  contextoProduto?, template?: string;
  contextFileNames?, groupObjectives?: ...;
  participantes: number;
  groups: ReviewGroup[];
  questionnaireBlocks?: QuestionnaireBlock[];
  phase: ProjectPhase;  // "attributes" | "processing" | "personas" | "audience" | "interviews"
  returnTo?: string;
}
```

**Source**: `providers/ReviewContext.tsx`
**Persistência**: sessionStorage `aira:review-state-v2`

---

## State Flow (Jornada Principal)

```mermaid
sequenceDiagram
    participant User
    participant Home as /personas
    participant Briefing as /personas/briefing
    participant Selection as /personas/selection
    participant RC as ReviewContext

    User->>Home: Acessa listagem
    Home->>Home: Renderiza MOCK_PERSONA_GROUPS

    User->>Home: Clica "Criar novo"
    Home->>Briefing: navigate (startAt: "briefing")

    User->>Briefing: Preenche nome + perfil + participantes
    Briefing->>RC: setBriefing → setReview(phase: "attributes")

    User->>Briefing: Avança para AttributesStep
    User->>Briefing: Clica "Gerar"
    Briefing->>RC: startProcessing("personas")
    RC->>RC: Timer 3s (ease-out progress)
    RC->>Selection: onComplete → navigate

    User->>Selection: Visualiza personas geradas
    Selection->>RC: read groups + MOCK_USERS filtrado por clusterId
    User->>Selection: Drag-and-drop entre grupos
    Selection->>RC: setReview (personaIds atualizados)
```

---

## Mock → API Migration Map

| Funcionalidade | Fonte Atual | API Target | Endpoint Provável |
|----------------|-------------|------------|-------------------|
| Listar grupos | `MOCK_PERSONA_GROUPS` | `api-personas-sinteticas-quali` | `GET /personas/groups` |
| Listar personas de um grupo | `MOCK_USERS.filter(clusterId)` | `api-personas-sinteticas-quali` | `GET /personas/groups/:id/personas` |
| Criar grupo (disparo) | `startProcessing` (timer fake) | `api-personas-sinteticas-quali` | `POST /personas/groups` (async, polling/WS) |
| Editar persona | `use-persona-editing` (local state) | `api-personas-sinteticas-quali` | `PATCH /personas/:id` |
| Apagar persona/grupo | Estado local + toast | `api-personas-sinteticas-quali` | `DELETE /personas/:id`, `DELETE /personas/groups/:id` |
| Feature flag | `useTenantToolEnabled` (**real**) | `api-app` (tenant config) | Já integrado |
| Chat com personas | Mock streaming local | `api-app` ou serviço LLM | `POST /chat/completions` (streaming) |

---

## Error Handling Strategy

| Cenário | Handling Atual | Nota |
|---------|---------------|------|
| Busca sem resultados | `SyntheticUsersEmptyState` com "Limpar filtros" | OK, reuso do componente |
| Nenhum grupo | `SyntheticUsersEmptyState` ("Nenhum radar gerado ainda") | OK |
| sessionStorage corrupto | `catch` → fallback para `MOCK_REVIEW_STATE` | Resiliente |
| Rota protegida sem phase | `RequirePhase` redireciona com toast | OK |
| Feature flag desabilitada | Botão disabled com Tooltip | OK — feedback claro |

---

## Tech Decisions (Non-obvious)

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Estado em sessionStorage (não localStorage) | `aira:review-state-v2` | Jornada é efêmera — cada tab tem seu estado; reabrir o browser reseta |
| Mocks como seed default | `MOCK_REVIEW_STATE` no init | Permite demo funcional sem backend; `// @mock` marca remoção futura |
| Lazy-load apenas UsersView | `React.lazy(() => import(...))` | Chunk >50kB (grid + persona editing); outras rotas são leves |
| PersonaExplorerModal no SyntheticUsersGrid | Co-located, não global | Modal é dependente do cluster clicado; evita prop-drilling excessivo |
| RunGroupHeader com agrupamento por minuto | `truncateToMinute(generated_at)` | Múltiplos cards do mesmo disparo ficam sob um header; delete é em lote |
| Avatar determinístico por seed | `generateAvatar({ seed, sexo, idade })` | Consistência visual entre sessões sem persistir imagens |
| Export PDF via HTML print | `window.open` + `print()` | Zero dependência de libs PDF; trade-off: layout limitado |

---

## Concerns Addressed

| CONCERNS.md Item | Impacto nesta feature | Mitigação no design |
|------------------|----------------------|---------------------|
| #7 — Frontend test coverage incompleto | `synthetic-users` listada como sem cobertura | Spec documenta comportamento as-is; serve de checklist para testes |
| #11 — api-personas-sinteticas-quali é scaffold | Front-end mockado inteiro; API não existe | Migration Map acima orienta a contratação de endpoints |

---

## Summary for Tasks Phase

A feature está inteiramente implementada no front-end com dados mockados. O design documenta:

1. **Componentes existentes** — nenhum precisa ser criado; todos já existem e funcionam
2. **Fluxo de estado** — ReviewContext + sessionStorage governa toda a jornada
3. **Pontos de integração** — Migration Map identifica onde cada mock será substituído por API real
4. **Reuso** — Design system `@aira/ui` e shared components já cobrem toda a UI

**Próximo passo natural**: definir o contrato de API (`api-personas-sinteticas-quali`) baseado no Migration Map, ou criar tasks de integração quando o backend estiver pronto.
