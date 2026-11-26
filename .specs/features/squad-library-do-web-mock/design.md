# Biblioteca do Aira Squad: componentes do `web-mock` — Design

**Spec**: `.specs/features/squad-library-do-web-mock/spec.md`
**Contexto**: `.specs/features/squad-library-do-web-mock/context.md`
**Status**: Draft

---

## Architecture Overview

Não é uma feature nova: é uma **substituição da camada de apresentação** de um
container e cinco componentes, com a camada de dados **fixada**. Toda a decisão de
design se resume a uma regra de corte aplicável hunk a hunk.

O que muda de forma (rota-base vira home; a aba Sessões volta para dentro do aside):

```mermaid
graph TD
    R0["/canvas/library"] --> LV[LibraryView]
    R1["/canvas/library/squads"] --> LV
    R2["/canvas/library/profiles"] --> LV
    R3["/canvas/library/sessions"] --> LV

    LV -->|"tab = null"| OV[LibraryOverview<br/>NOVO — home]
    LV -->|squads| SE[SquadsExplorer<br/>fora do escopo]
    LV -->|profiles| EE[ExpertsExplorer<br/>fora do escopo]
    LV -->|activity| LS[LibrarySessions] --> SSA[SquadSessionsActivity]

    LV --> AS[LibraryAside<br/>3 abas + home]
    LV --> EFD[ExpertFormDialog]
    LV --> SFD[SquadFormDialog]

    LV -.seed.-> CAT[["useSquadCatalog<br/>/squad/catalog/*"]]
    SSA -.CRUD.-> ENG[["squad-engine.ts<br/>/squad/sessions* + Bearer"]]

    style OV fill:#2d5016,color:#fff
    style CAT fill:#1a3a52,color:#fff
    style ENG fill:#1a3a52,color:#fff
```

Em azul, as duas fronteiras de dados que **não podem ser tocadas**. Em verde, o
único arquivo novo.

### A regra de corte (o design, em uma tabela)

Cada diferença entre `web-mock` e `web` cai em exatamente um dos três baldes:

| Balde | Conteúdo | Quem vence | Por quê |
| --- | --- | --- | --- |
| **Forma** | Markup, classes Tailwind, ordem e rótulo de campos, copy, ícone escolhido, estrutura do header/rodapé, estados de colapso | **web-mock** | É o que o usuário pediu |
| **Dados** | `useSquadCatalog`, `accessToken`, assinatura das funções de `squad-engine`, `sessionTabPath`/`initialSessionTab`, `s.squad` no rerun | **web** | Restrição explícita: "mantenha fiel o uso de dados requisitados à api" |
| **Conformidade** | Idiomas de Sonar, caminho de import de ícone, token de glossário, tipos do `types.ts` | **web** | Assunções A1/A2 do `context.md`; o gate trava o deploy |

Quando um hunk parece pertencer a dois baldes, **Dados e Conformidade vencem
Forma**. Exemplo canônico: o rodapé do card de sessão é Forma (vem do mock), mas o
`onOpen` dele é Dados (fica o `sessionTabPath` do web).

---

## Code Reuse Analysis

### O que se aproveita sem tocar

| Componente | Local | Como usar |
| --- | --- | --- |
| `useSquadCatalog` | `features/aira-squad/lib/use-squad-catalog.tsx` | Fonte do seed de `experts`/`squads`. Import e uso ficam idênticos aos de hoje |
| `squad-engine.ts` | `features/aira-squad/lib/squad-engine.ts` | `listSquadSessions`, `renameSquadSession`, `deleteSquadSession`, `createSquadSession` — assinaturas com `token` preservadas |
| `session-route.ts` | `features/aira-squad/lib/session-route.ts` | `sessionTabPath` e `initialSessionTab` continuam sendo a única forma de abrir sessão |
| `EntityCard` | `components/shared/EntityCard.tsx` | Base dos cards de sessão e de entregável nos dois apps — não muda |
| `PageSidebarLayout` + `useSidebarCollapse` | `layouts/PageSidebarLayout.tsx` | Shell do aside; o mock usa `collapsible`/`collapsed`/`onCollapsedChange`, todos já existentes |
| `GLOSSARY.AGENTS_SQUADS` | `lib/ui/glossary.ts` | Rótulo do grupo do aside e título da home (assunção A1) |
| `CirclePile` / `Astroid` | `components/icons/circle-pile.tsx`, `components/icons/astroid.tsx` | **Resolve um erro latente**: o mock importa `CirclePile` de `lucide-react`, onde ele **não existe** (0 ocorrências no `.d.ts`). O ícone é custom do `web` |
| `design-room-square.webp` | `apps/web/src/assets/aira-squad/` | Já está no `web` (copiado no port de 13/07). O `LibraryOverview` importa daqui, sem copiar asset |
| `squadCategoryLabel` | `library/library-nav.ts` | **Permanece exportado** — `components/SquadCard.tsx` depende (R1) |

### Pontos de integração

| Sistema | Integração |
| --- | --- |
| `/squad/catalog/experts`, `/squad/catalog/squads?status=all` | Via `SquadCatalogProvider` (layout route no `App.tsx`), consumido por `useSquadCatalog()`. Inalterado |
| `/squad/sessions*` | Via `squad-engine.ts` com `Bearer` do `useAuth()`. Inalterado |
| `App.tsx` | **Nenhuma rota nova.** As quatro rotas de que a feature precisa já estão registradas (linhas 132–135) |

### Concerns

`.specs/codebase/CONCERNS.md` não tem entrada para `aira-squad` nem para
`library/`. O risco real não está catalogado lá, e sim medido nesta feature: o
`LibraryView.test.tsx` (795 linhas) cobre em peso o que vai ser removido, e o gate
do Sonar do `apps/web` trava o deploy. Ambos tratados abaixo.

---

## Components

### `library-nav.ts` (modificar)

- **Propósito**: fonte única de id/rótulo/ícone/rota das seções da biblioteca.
- **Local**: `apps/web/src/features/aira-squad/library/library-nav.ts`
- **Interfaces**:
  - `type LibraryTab = "squads" | "profiles" | "activity"` — sai `"knowledge"`
  - `LIBRARY_TABS: Array<{ id; label; icon; path }>` — três entradas, paths
    `/canvas/library/squads`, `/canvas/library/profiles`, `/canvas/library/sessions`
  - `libraryTabFromPathname(pathname: string): LibraryTab | null` — **muda o tipo
    de retorno**: `null` para a rota-base (home)
  - `SQUAD_CATEGORIES`, `squadCategoryOf`, `squadCategoryLabel` — **permanecem**
  - `LIBRARY_ASIDE_TABS`, `SQUADS_TAB`, `SESSIONS_TAB` — **saem**: o aside volta a
    mostrar as três abas (Sessões inclusive), e nada mais consome os dois últimos
- **Dependências**: `@/components/icons/circle-pile`, `@/components/icons/astroid`, `lucide-react`
- **Reusa**: a própria estrutura atual; só a lista e o resolvedor mudam

> **Sinal de que a mudança de tipo está completa**: `apps/web` não tem
> `strictNullChecks` (R5), então trocar `LibraryTab` por `LibraryTab | null` **não**
> produz erro de compilação em quem consome. A verificação é por teste, nunca pelo `tsc`.

### `LibraryOverview.tsx` (criar — portado)

- **Propósito**: home da biblioteca — título, subtítulo, três cards de navegação e a ilustração.
- **Local**: `apps/web/src/features/aira-squad/library/LibraryOverview.tsx`
- **Interfaces**:
  - `LibraryOverview({ onSquads, onProfiles, onSessions }: LibraryOverviewProps)`
- **Dependências**: `@/assets/aira-squad/design-room-square.webp`, `GLOSSARY`
- **Reusa**: arquivo do `web-mock` quase verbatim. Dois ajustes: `CirclePile` passa
  a vir de `@/components/icons/circle-pile` (não existe no `lucide-react`), e o
  `<h2>` usa `GLOSSARY.AGENTS_SQUADS` (A1)

### `LibraryAside.tsx` (substituir)

- **Propósito**: painel lateral com o rótulo de grupo (que é o botão de home) e as três seções.
- **Local**: `apps/web/src/features/aira-squad/library/LibraryAside.tsx`
- **Interfaces**:
  - `LibraryAside({ activeTab: LibraryTab | null, onSelectTab, onHome? })`
- **Dependências**: `LIBRARY_TABS` de `library-nav`, `useSidebarCollapse`, `Tooltip`
- **Reusa**: estrutura do `web-mock` (botão de home, `w-[192px]`, `pt-[56px]`,
  `py-1.5`). Mantém do `web`: `LIBRARY_TABS` importado de `library-nav` (o mock
  declara a lista dentro do próprio arquivo — manter em `library-nav` evita ciclo
  com `SquadCard`) e `GLOSSARY.AGENTS_SQUADS` no rótulo

### `LibraryView.tsx` (substituir)

- **Propósito**: container — resolve a seção, monta header/aside/conteúdo, orquestra o CRUD em memória.
- **Local**: `apps/web/src/features/aira-squad/LibraryView.tsx`
- **Interfaces**: `LibraryView()` — sem props (é elemento de rota)
- **Dependências**: `useSquadCatalog`, `useNavigate`/`useLocation`, `useConfirm`, `PageSidebarLayout`
- **Reusa do `web` (Dados/Conformidade)**:
  - o effect de seed com `seededRef` + `catalog.loading`
  - o redirect do `?tab=` legado
  - `hashString` com iteração por ponto de código e `Math.imul`
  - `syncExpertSquadMembership` e `removeExpertFromSquads` extraídos fora do
    componente (foram extraídos por S2004 — reinliná-los reabre a issue)
  - `renderHeader()`/`renderSection()` como funções, não subcomponentes
- **Adota do `web-mock` (Forma)**:
  - `activeTab: LibraryTab | null` e o ramo de home
  - colapso do aside por estado local (`useState(activeTab !== null)` + effect), no
    lugar do `asideCollapsedMemo` de escopo de módulo
  - aside **sempre** renderizado (fim do `isActivity`), sem `mobileSidebar="hidden"`
  - header de Sessões via `PageHeader`; Squads/Perfis no split de dois zones
  - "+ Criar squad" como `Button` simples
- **Remove (D1)**: `useCanManageSquad`, `useIsMjvAdmin`, `KnowledgeExplorer`,
  `SquadPermissionsDialog`, `SquadUploadDialog`, `handleSquadCreated`, o estado
  `knowledgeQuery`/`knowledgeUploadRef`/`knowledgeUsedBy`, o filtro
  `squadCategory`/`visibleSquads` e o `DropdownMenu` de criação

### `ExpertFormDialog.tsx` / `SquadFormDialog.tsx` (substituir)

- **Propósito**: formulários de expert e de squad.
- **Local**: `apps/web/src/features/aira-squad/library/`
- **Interfaces**: ver *Data Models* abaixo
- **Reusa**: arquivos do `web-mock` verbatim — são os dois casos em que a troca é
  literal de ponta a ponta, porque a divergência inteira (47 e 7 linhas) é
  exatamente o que D1 manda remover

### `SquadSessionsActivity.tsx` (modificar — cirúrgico)

- **Propósito**: histórico real de sessões do motor.
- **Local**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx`
- **Este é o único arquivo que NÃO é substituído.** É onde os três baldes se
  cruzam. Alterações pontuais:

| Alvo | Balde | Ação |
| --- | --- | --- |
| `formatWhen` | Forma | Volta ao `toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })` |
| Subtítulo do card | Forma | Reintroduz `<p>{prettyRecipe(s.recipe)}</p>` |
| Rodapé do card | Forma | Volta ao `<>` com badge + metadados na mesma linha; status inline; sai o `footerClassName="pt-4"` |
| `prettyRecipe` | Conformidade | Mantém `replaceAll` (o mock usa `replace` com regex global — S7767) |
| `accessToken` nas 4 chamadas | Dados | **Preserva** |
| `onOpen` / `rerun` | Dados | **Preserva** `sessionTabPath`, `initialSessionTab`, `s.squad` + guarda |
| `renderBody()` | Conformidade | **Preserva** a cadeia de guardas (o mock tem ternário encadeado — S3358) |
| `role="presentation"` no wrapper do input | Conformidade | **Preserva** (S6819/S6847) |
| `load().catch(...)` e `failToast` | Conformidade | **Preserva** (o mock usa `void load()` — S6544) |
| `GLOSSARY.AGENTS_SQUADS` no empty state | Conformidade | **Preserva** (A1) |

### `LibrarySessions.tsx` (modificar — 1 hunk)

- **Propósito**: dispatcher entre a galeria mock de entregáveis e as sessões reais.
- **Alteração**: no `DeliverableCard`, voltar a resolver `skill` e exibir
  `skill.description` em `line-clamp-2` sob o título.
- **Nota**: vive no ramo `MockDeliveriesGallery`, inalcançável em runtime
  (`CREW_ENGINE_ENABLED = true` fixo — R4). É P2 justamente por isso.

### Arquivos excluídos

`library/SquadPermissionsDialog.tsx` e `library/SquadUploadDialog.tsx` — junto com
`SquadPermissionsDialog.test.tsx`, se existir, e os stubs correspondentes no
`LibraryView.test.tsx`.

---

## Data Models

```typescript
// library-nav.ts — sai "knowledge"; o retorno passa a admitir a home
type LibraryTab = "squads" | "profiles" | "activity"

function libraryTabFromPathname(pathname: string): LibraryTab | null
// "/canvas/library"           -> null        (home)
// "/canvas/library/squads"    -> "squads"
// "/canvas/library/profiles"  -> "profiles"
// "/canvas/library/sessions"  -> "activity"  (id "activity", segmento "sessions")
```

```typescript
// ExpertFormDialog.tsx — saem archetype e knowledgeIds (D1)
interface ExpertFormValues {
  name: string
  role: string
  description: string
  traits: string[]
  squadIds: string[]
}
```

```typescript
// SquadFormDialog.tsx — sai knowledgeIds (D1)
interface SquadFormValues {
  name: string
  mission: string // não `description` — corrigido contra o código na execução de T5
  leadId: string
  leadTitle: string
  members: SquadMember[]
}
```

**Relações**: `types.ts` (fora do escopo D3) continua declarando `archetype`,
`knowledgeIds`, `category` e `status` em `Expert`/`ExpertSquad`. Os campos deixam de
ser **escritos** pelos forms, mas seguem no tipo — `components/` os lê
(`SquadCard` usa `category`; `ExpertCard` pode ler `archetype`). Remover do
`types.ts` estouraria o escopo e quebraria arquivos fora dele.

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto no usuário |
| --- | --- | --- |
| `useSquadCatalog` em `loading` | `seededRef` segura o seed; listas ficam vazias | Vitrine vazia por instantes, sem flash de mock |
| `useSquadCatalog` em erro | Sem fallback para mock (decisão D3 de `squad-catalog-usefetch`) | Vitrine vazia — inalterado |
| Motor de squad offline | Card "Motor de squad offline" + "Tentar novamente" | Inalterado |
| Sessão sem `squad` no rerun | `toast.error` e aborta antes de criar | Inalterado — a guarda **não** volta ao `DEFAULT_ENGINE_SQUAD` |
| Rename/delete recusado pelo motor | Otimista com reversão (`load()` / snapshot) | Inalterado |
| Rota `/canvas/library/knowledge` | Catch-all → `/` | Inalterado: nunca houve rota |
| `?tab=knowledge` em bookmark antigo | Não acha em `LIBRARY_TABS` → cai na rota-base | Vai para a home |

---

## Tech Decisions

| Decisão | Escolha | Racional |
| --- | --- | --- |
| Onde mora `LIBRARY_TABS` | Fica em `library-nav.ts` (o mock declara dentro do `LibraryAside`) | `components/SquadCard.tsx` importa `squadCategoryLabel` do mesmo módulo (R1). Mover a lista para o aside criaria um import de componente → componente sem ganho nenhum |
| Como representar a home | `libraryTabFromPathname` devolve `null` | É a assinatura que o `LibraryAside` do mock já espera (`activeTab: LibraryTab \| null`). Inventar um id `"home"` exigiria divergir do componente portado |
| `SquadSessionsActivity`: substituir ou editar | **Editar** | É o único arquivo em que os três baldes se cruzam em quase todo hunk. Substituir e "reconsertar" perderia o `accessToken` e o `sessionTabPath` no caminho — o risco exato que a restrição do usuário existe para evitar |
| Ícone da seção Squads | `CirclePile` (escolha do mock), importado de `@/components/icons/circle-pile` | Forma vem do mock; o caminho de import vem do web porque `lucide-react` não tem esse ícone |
| Normalização de fim de linha | Converter para LF ao portar | `web-mock` está em CRLF; sem isso o diff do MR fica ilegível (100% de linhas alteradas) |
| Tratamento do `types.ts` | Não tocar | Fora do escopo D3 e consumido por `components/` |

---

## Riscos de execução herdados do spec.md

1. **`LibraryView.test.tsx`** — 5 dos 8 `describe` (gate de autoria, vitrine por
   categoria, upload, e parte da navegação por rota) testam o que está saindo. A
   reescrita é o maior bloco de trabalho e precisa **preservar** os `describe` de
   seed do catálogo, CRUD de expert e seleção por seção.
2. **Sonar** — copiar verbatim reintroduz issues de 8 commits. A coluna
   "Conformidade" das tabelas acima é a lista de defesa.
3. **Sem `strictNullChecks`** — a mudança de `LibraryTab` para `LibraryTab | null`
   não será apontada pelo `tsc`. Verificação é por teste e por `vite build`.
