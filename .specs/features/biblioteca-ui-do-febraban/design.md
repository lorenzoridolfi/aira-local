# Biblioteca: UI do aira-demo-febraban — design

Referência: [spec.md](./spec.md). Regra que governa todo o documento: **D-02 —
visual do febraban, lógica do web**. Onde o febraban traz aparência, adotamos;
onde ele traz dados mockados, auth ausente ou rota antiga, mantemos o web.

## Arquitetura

```
                 ┌──────────────────────────────────────────┐
   AppLayout ───▶│ useIsDemoFebraban()  (providers/          │
                 │                       demo-profile.ts)   │
                 └───────────────┬──────────────────────────┘
                                 │ mesma fonte única da onda anterior
                                 ▼
  /canvas/library[/squads|/profiles|/knowledge|/sessions]
                 ┌──────────────────────────────────────────┐
                 │ LibraryView                              │
                 │  ├─ libraryAsideProps()  ◀── NOVO        │
                 │  ├─ renderHeader()   +ramo knowledge     │
                 │  └─ renderSection()  +ramo knowledge     │
                 └───┬──────────────────────┬───────────────┘
                     ▼                      ▼
      ┌────────────────────────┐  ┌────────────────────────────┐
      │ LibraryAside           │  │ KnowledgeExplorer  (PORTE) │
      │  anatomia do febraban  │  │  MOCK_KNOWLEDGE_DOCS       │
      │  itens variam c/ perfil│  │  ArtifactTree + useFileDrop│
      └────────────────────────┘  └────────────────────────────┘

      ┌──────────────────────────────────────────────────────┐
      │ SquadSessionsActivity   formatWhen + bloco de status │
      │                         + item de auditoria (env)    │
      └──────────────────────────────────────────────────────┘

      ┌──────────────────────────────────────────────────────┐
      │ lib/expert-avatar.ts    NAME_ALIASES → AVATAR_BY_NAME│
      │ public/assets/...       +2 arquivos, −32 órfãos      │
      └──────────────────────────────────────────────────────┘
```

## Componentes

### 1. `LibraryAside` — anatomia nova, itens por perfil

O componente é **um só** para os dois perfis. O que varia é o que ele recebe,
não quem ele é: forkar em `LibraryAsideDemoFebraban` duplicaria a anatomia que
a D-03 tornou comum aos dois.

Contrato novo:

```ts
interface LibraryAsideProps {
  activeTab: LibraryTab | null;
  onSelectTab: (tab: LibraryTab) => void;
  /** Seções listadas. Sem ela, todas — o demo passa a lista sem "activity". */
  tabs?: LibraryTabDef[];
  /** Ausente ⇒ o rótulo do grupo é texto inerte (perfil demo). */
  onHome?: () => void;
}
```

Anatomia (R-01), com o `LibraryAside` do febraban como referência exata:
`h-10` no item, `size-5` no ícone, `w-[200px]` na largura interna (o `<aside>`
segue `overflow-hidden`, então colapsar recorta em vez de refluir — a posição x/y
do ícone é idêntica nos dois estados), e ativo por `text-accent-foreground`
**sem** `font-medium`.

Quem decide a lista é o `LibraryView`, e é lá que mora o único `if` de perfil:

```ts
const isDemo = useIsDemoFebraban();
// Sessões some do aside SÓ no demo, onde ela é item da sidebar primária.
// No perfil padrão a AppSidebarMVP aponta apenas para /canvas/library
// (AppSidebarMVP.tsx:405) — tirar Sessões daqui a deixaria sem nenhum caminho
// de navegação. Ver R-02 e a nota de risco da spec.
const asideTabs = isDemo ? LIBRARY_TABS.filter((t) => t.id !== "activity") : LIBRARY_TABS;
```

E, no `PageSidebarLayout`, a omissão do aside em Sessões vale só para o demo
(a origem roda Sessões fora da biblioteca):

```ts
const hideAside = isDemo && activeTab === "activity";
<PageSidebarLayout sidebar={hideAside ? null : <LibraryAside … />} collapsible={!hideAside} …>
```

`collapsible` cai junto porque o chevron do `PageSidebarLayout` é renderizado
mesmo sem sidebar e ficaria órfão.

### 2. Seção Conhecimento

Porte quase literal — é a única parte em que o febraban está sozinho, e as
dependências já existem todas no web:

| Dependência | Estado no `apps/web` |
| --- | --- |
| `knowledge-nav.ts` | Existe, equivalente (só o alias `KnowledgeCategory` difere — R-07 mantém `string`) |
| `KnowledgeDocCard` / `KnowledgeDocPanel` | Existem |
| `MOCK_KNOWLEDGE_DOCS` | Existe (`mocks/knowledge-mock-data.ts`) |
| `useFileDropZone` | Existe (`features/workspaces/components/attachments/`) |
| `ArtifactTree`, `ArtifactRowAction` | Existem no `@aira/ui` |
| `KnowledgeExplorer` (973 linhas) | **Ausente — portar** |
| `KnowledgeLinkField` (63 linhas) | **Ausente — portar** |

`LibraryView` ganha três estados locais (`knowledgeQuery`, `knowledgeUploadRef`)
e o derivado `knowledgeUsedBy(docId)`, que varre `knowledgeIds` de squads e
experts — o campo **já existe** em `types.ts:149,192` nas duas bases, então o
vínculo reverso funciona assim que o `KnowledgeLinkField` gravar nele.

⚠️ O `knowledgeUsedBy` do febraban lê `squads` + `experts`. No web há **duas**
coleções de squads (`squads` do mock e `librarySquads` do backend, ver
`LibraryView`); o derivado precisa varrer ambas, senão um doc vinculado a um
squad do corpus não aparece em "Usado por".

### 3. `SquadSessionsActivity`

Três enxertos cirúrgicos num arquivo em que o web está à frente. **Nada** do
diff de auth/rota/a11y do web é tocado.

- **`formatWhen`** (R-07): substitui o corpo por hoje/ontem/há-N-dias/data. O
  `Number.isNaN` → ISO original é preservado.
- **Bloco de status** (R-08): o rodapé volta ao `<div className="flex w-full
  flex-col gap-1.5">` da origem, com o status em bloco próprio acima do
  badge+data. A linha `prettyRecipe` do web (subtítulo do card) **fica**.
- **Item de auditoria** (R-09): `getSessionLog(sessionId, token)` novo em
  `squad-engine.ts`, no padrão do `listSquadSessions` (`apiFetch` + `token`),
  não o `engineFetch` sem auth da origem. `AUDIT_EXPORT` novo em `lib/env.ts`.
  `triggerDownload` é copiado do febraban (a origem também mantém cópia local em
  vez de acoplar ao `CanvasView`).

⚠️ A rota `/squad/sessions/{id}/logs.md` **não existe** no `api-ai-squad`
(spec, bloqueio parcial). O código entra desligado e assim permanece.

### 4. Avatares

- **R-11**: copiar 2 `.webp` do febraban. Verificado byte a byte que os outros
  96 já são idênticos — nenhum outro arquivo é tocado.
- **R-12**: portar `NAME_ALIASES` + `AVATAR_BY_ID` para `expert-avatar.ts`,
  logo abaixo do `AVATAR_BY_NAME` existente. É aditivo: nada do que já resolve
  passa a resolver diferente.
- **R-13**: `git rm` dos 32 `e08-*`…`e23-*`. Verificado: zero ocorrências em
  `src/`, zero nas 48 entradas `avatarUrl` do mock, zero no corpus.

## Fluxos

**Aside, perfil padrão** → 4 itens; rótulo clicável volta ao `LibraryOverview`;
Sessões navega para `/canvas/library/sessions` **com o aside montado**.

**Aside, perfil demo** → 3 itens; rótulo inerte; Sessões chega pela sidebar
primária e a página monta **sem** aside.

**Conhecimento** → item do aside → `/canvas/library/knowledge` → header troca as
tabs por busca + "Enviar arquivo" → `KnowledgeExplorer` (árvore + grid/detalhe).

## Riscos

| Risco | Mitigação |
| --- | --- |
| Tirar Sessões do aside para todos deixaria a página órfã | R-02 + teste dedicado; a lista de itens é derivada do perfil, nunca literal |
| `KnowledgeExplorer` de 973 linhas pode arrastar divergências do febraban | Porte isolado numa task própria, com typecheck antes de ligar a rota |
| Item de auditoria ligado sem a rota do motor → 404 no usuário | Default-off travado por teste; anotação no código apontando a dependência de backend |
| Purga de assets remover algo referenciado em runtime pelo corpus | Grep já feito em `src/`, mock e corpus; a task refaz a verificação antes do `git rm` |
| Regressão silenciosa em Perfis por "atualizar do febraban" | P3 é verificação, não porte; o Out of Scope nomeia os 4 arquivos que **não** se copia |
