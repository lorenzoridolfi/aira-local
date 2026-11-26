# Biblioteca do Aira Squad: componentes do `web-mock` no `web`

## Problem Statement

Os componentes de `library/` da feature `aira-squad` divergiram entre o protótipo
`apps/web-mock` (referência de design) e o app real `apps/web`. O `web` recebeu uma
adaptação `@totem-only` que apagou a home da biblioteca, trocou o modelo de
navegação e acrescentou capacidades que o design não previa — e deixou a navegação
**quebrada**: os caminhos de `library-nav.ts` apontam para `/canvas/squads*`, rotas
que não existem, então as seções Perfis e Sessões caem no catch-all e devolvem o
usuário à raiz do app.

A biblioteca do `web` precisa voltar a ser a do design (`web-mock`), **sem perder o
consumo real da API**: catálogo do `useSquadCatalog` (`/squad/catalog/*`) e sessões
do `squad-engine` autenticado. Os mocks que o `web-mock` usa no lugar desses dados
são descartados.

## Goals

- [ ] Os componentes de `apps/web/src/features/aira-squad/library/` e o container
      `LibraryView.tsx` passam a ter a estrutura, o layout e a copy do `web-mock`.
- [ ] Nenhuma chamada de API do `web` é perdida: catálogo, listagem/rename/exclusão/
      re-execução de sessão continuam batendo nos mesmos endpoints, com `Bearer`.
- [ ] Nenhum `MOCK_*` novo entra em `library/` ou em `LibraryView.tsx`.
- [ ] A navegação da biblioteca deixa de ter link morto: as três seções resolvem
      para rotas registradas no `App.tsx`.
- [ ] Gate verde: suíte do `apps/web` sem regressão e `vite build` limpo.

## Out of Scope

| Item | Motivo |
| --- | --- |
| `components/` do `aira-squad` (`SquadsExplorer`, `ExpertsExplorer`, `ExpertCard`, `SquadCard`, `SquadDetail`, `SkillView`, `ExpertsExplorerPanel`) | Decisão D3: escopo é `library/` + `LibraryView`. São o **conteúdo** das seções, não a biblioteca. |
| `CanvasView`, `TriageView`, readouts, `lib/`, `types.ts` | Fora de `library/`. O `CanvasView` sozinho diverge em ~1089 linhas e mexe no SSE. |
| Excluir `features/knowledge/` | `KnowledgePickerDialog` segue em uso por `workspaces/.../AttachmentMenu.tsx` (R2). Só `KnowledgeExplorer` e `KnowledgeLinkField` ficam sem referência. |
| Excluir `creation/SquadCreationChat.tsx` e `lib/squad-zip-parser.ts` | Ficam órfãos, mas vivem fora de `library/`. Limpeza é follow-up (P3). |
| Trocar o modelo de navegação por `?tab=` | Decisão D2: fica a navegação por segmento de rota. |
| Substituir `MOCK_PERSONA_GROUPS` por API | Não existe endpoint de grupos de persona no catálogo do squad. Já é mock no `web` hoje. |
| Reativar o ramo `MockDeliveriesGallery` | `CREW_ENGINE_ENABLED` é `true` fixo (R4): é código morto nos dois apps. |

---

## User Stories

### P1: A biblioteca volta a abrir numa home ⭐ MVP

**User Story**: Como usuário do Aira Squad, quero que `/canvas/library` abra numa
página de apresentação com os caminhos do catálogo, para entender o que a
biblioteca oferece antes de mergulhar numa seção.

**Why P1**: É a diferença estrutural mais visível entre os dois apps — o `web`
apagou a home e cai direto na vitrine de Squads. Sem ela, "a library do web virou a
do web-mock" é falso na primeira tela.

**Acceptance Criteria**:

1. WHEN o usuário abre `/canvas/library` THEN o sistema SHALL renderizar
   `LibraryOverview` (título, subtítulo, três cards de navegação e a ilustração
   `design-room-square.webp`), sem o header de seção.
2. WHEN o usuário clica no card "Squads", "Perfis" ou "Sessões" THEN o sistema
   SHALL navegar para `/canvas/library/squads`, `/canvas/library/profiles` ou
   `/canvas/library/sessions`, respectivamente.
3. WHEN o `LibraryOverview` é renderizado THEN o sistema SHALL usar
   `GLOSSARY.AGENTS_SQUADS` como título (assunção A1), não a string literal do
   web-mock.
4. WHEN o usuário está numa seção e aciona o rótulo de grupo do `LibraryAside`
   THEN o sistema SHALL voltar para `/canvas/library` e limpar a seleção corrente.

**Independent Test**: renderizar `LibraryView` em `/canvas/library` e asserir a
presença do `<img>` da ilustração e dos três cards; clicar em cada card e asserir o
`pathname` resultante.

---

### P1: A navegação da biblioteca deixa de ter link morto ⭐ MVP

**User Story**: Como usuário, quero que os itens do painel lateral da biblioteca
levem à seção correspondente, e não à raiz do app.

**Why P1**: É defeito ativo hoje (`App.tsx:125`, `session-route.ts:55`). Trocar os
componentes sem consertar isso entrega uma tela nova igualmente quebrada.

**Acceptance Criteria**:

1. WHEN `LIBRARY_TABS` é lido THEN o sistema SHALL expor exatamente três seções —
   `squads` → `/canvas/library/squads`, `profiles` → `/canvas/library/profiles`,
   `activity` (rótulo "Sessões") → `/canvas/library/sessions`.
2. WHEN `libraryTabFromPathname` recebe `/canvas/library/sessions` THEN o sistema
   SHALL devolver `"activity"` (hoje devolve `"squads"`, porque procura o sufixo
   `/activity`).
3. WHEN `libraryTabFromPathname` recebe `/canvas/library` THEN o sistema SHALL
   devolver `null` — a rota-base é a **home**, não a seção Squads. Squads tem
   segmento próprio (`/canvas/library/squads`). Hoje a função devolve `"squads"`
   para a base, o que é incompatível com a home de SQLIB-01.
4. WHEN o usuário clica em qualquer item do `LibraryAside` THEN o sistema SHALL
   permanecer sob `/canvas/library/*` — nenhuma navegação SHALL resolver para `/`.
5. WHEN a seção `knowledge` é procurada em `LIBRARY_TABS` THEN o sistema SHALL não
   encontrá-la (aba removida por D1).
6. WHEN `library-nav.ts` é lido THEN o sistema SHALL continuar exportando
   `SQUAD_CATEGORIES`, `squadCategoryOf` e `squadCategoryLabel` (restrição R1 —
   `components/SquadCard.tsx` depende deles).

**Independent Test**: `library-nav.test.ts` reescrito — asserir os três paths e o
mapeamento de cada `pathname`; e um teste de integração que clica nos três itens do
aside e confere que o `pathname` nunca vira `/`.

---

### P1: `LibraryView` com a estrutura do web-mock e o catálogo real ⭐ MVP

**User Story**: Como usuário, quero a biblioteca com o header, as abas e as ações
do design, alimentada pelo catálogo real de squads e experts.

**Why P1**: É o núcleo do pedido.

**Acceptance Criteria**:

1. WHEN `LibraryView` monta THEN o sistema SHALL semear `experts` e `squads` a
   partir de `useSquadCatalog()` (endpoints `/squad/catalog/experts` e
   `/squad/catalog/squads?status=all`), e SHALL não importar `MOCK_EXPERTS` nem
   `MOCK_SQUADS`.
2. WHEN a seção ativa é Squads THEN o sistema SHALL renderizar o header do
   web-mock — título à esquerda (`w-[260px]`), ação "+ Criar squad" à direita — e
   SHALL não renderizar tabs de categoria.
3. WHEN o usuário aciona "+ Criar squad" THEN o sistema SHALL abrir o
   `SquadFormDialog` diretamente, sem dropdown ("Criar com Aira" / "Upload da
   squad" saem por D1; o link `/canvas/squads/create` é morto — R3).
4. WHEN a seção ativa é Perfis THEN o sistema SHALL renderizar as tabs
   Experts / Stakeholders / Personas Sintéticas e o "+ Criar" contextual à tab,
   **sem** gate por papel — `useCanManageSquad` e `useIsMjvAdmin` SHALL sair do
   componente (D1).
5. WHEN `LibraryView` é renderizado THEN o sistema SHALL não expor a ação
   "Permissões" e SHALL não montar `SquadPermissionsDialog` nem
   `SquadUploadDialog` (arquivos excluídos).
6. WHEN o catálogo ainda está carregando THEN o sistema SHALL manter o
   comportamento atual de seed (`seededRef`), sem semear listas vazias.

**Independent Test**: `LibraryView.test.tsx` com o provider de catálogo stubado —
asserir que a vitrine mostra os squads vindos do stub, que não há botão
"Permissões", e que "+ Criar squad" abre o form em um clique.

---

### P1: Sessões com a apresentação do web-mock e a camada de dados intacta ⭐ MVP

**User Story**: Como usuário, quero os cards de sessão no layout do design, sem
perder autenticação, deep link da sessão nem o "rodar de novo" correto.

**Why P1**: É o arquivo de maior divergência (262 linhas) e o ponto onde "troca
literal" colide com "manter fiel o uso de dados da API". A regra de corte precisa
ser explícita, ou a troca derruba o `Bearer` e o esquema de URL da sessão.

**Acceptance Criteria — apresentação (vem do web-mock)**:

1. WHEN um card de sessão é renderizado THEN o sistema SHALL exibir o subtítulo
   `prettyRecipe(s.recipe)` sob o título.
2. WHEN um card de sessão é renderizado THEN o sistema SHALL usar o rodapé do
   web-mock — badge do time e metadados na mesma linha, status (`erro`,
   `interrompido`, `em andamento`) inline com a data.
3. WHEN a data de criação é formatada THEN o sistema SHALL usar o formato absoluto
   do web-mock (`toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })`),
   substituindo o formato relativo ("hoje às…", "ontem às…", "há N dias").

**Acceptance Criteria — dados (permanecem os do `web`)**:

4. WHEN a lista de sessões é carregada, renomeada ou excluída THEN o sistema SHALL
   passar o `accessToken` do `useAuth()` para `listSquadSessions`,
   `renameSquadSession` e `deleteSquadSession`.
5. WHEN o usuário abre uma sessão THEN o sistema SHALL navegar para
   `sessionTabPath(s.id, initialSessionTab(s.status))` — a URL própria da sessão —
   e SHALL não usar `navigate("/canvas", { state: { squadSessionId } })`.
6. WHEN o usuário aciona "rodar de novo" THEN o sistema SHALL reexecutar com
   `s.squad` (o time da própria sessão) e SHALL avisar, sem executar, quando a
   sessão não registrou time — o `DEFAULT_ENGINE_SQUAD` do web-mock SHALL não
   voltar.
7. WHEN o motor está indisponível THEN o sistema SHALL manter os estados de
   carregando / offline / vazio / filtro-sem-resultado existentes.

**Independent Test**: `SquadSessionsActivity.open.test.tsx` e `.rerun.test.tsx`
seguem passando sem alteração de asserção de comportamento; um teste novo assere o
subtítulo da receita e o formato absoluto da data.

---

### P1: Forms de expert e squad voltam ao do web-mock ⭐ MVP

**User Story**: Como usuário, quero os formulários de expert e squad com os campos
e a copy do design.

**Why P1**: São dois dos seis componentes de `library/`; sem eles a troca fica
parcial.

**Acceptance Criteria**:

1. WHEN `ExpertFormDialog` é aberto THEN o sistema SHALL exibir os campos Nome,
   Papel, Descrição, Traços e Squads — e SHALL não exibir "Arquétipo" nem
   `KnowledgeLinkField` (D1).
2. WHEN `ExpertFormDialog` é aberto THEN o sistema SHALL usar a copy do web-mock:
   rótulo `"Papel"` (hoje `"Foco"`) e descrição com `"habilidades"` (hoje
   `"instrumentos"`).
3. WHEN `ExpertFormValues` é emitido THEN o sistema SHALL conter
   `{ name, role, description, traits, squadIds }` — sem `archetype` e sem
   `knowledgeIds`.
4. WHEN `SquadFormDialog` é aberto THEN o sistema SHALL não exibir
   `KnowledgeLinkField`, e `SquadFormValues` SHALL não conter `knowledgeIds`.
5. WHEN um expert é salvo THEN o sistema SHALL manter a sincronização de
   participação em times já existente (entrada habilita todas as habilidades;
   saída de time onde era lead promove o primeiro remanescente).

**Independent Test**: `ExpertFormDialog.test.tsx` e `SquadFormDialog.test.tsx` —
asserir a ausência dos campos removidos, o rótulo "Papel" e o shape do payload de
`onSave`.

---

### P2: Card de entregável recupera o subtítulo do modelo

**User Story**: Como usuário, quero ver a descrição do modelo de entregável sob o
nome no card.

**Why P2**: É a única melhoria real que o web-mock tem em `LibrarySessions` (15
linhas), mas vive no ramo `MockDeliveriesGallery`, que é **código morto**
(`CREW_ENGINE_ENABLED = true` fixo — R4). Valor de produto hoje: nenhum.

**Acceptance Criteria**:

1. WHEN um `DeliverableCard` é renderizado e o `skill` resolvido tem `description`
   THEN o sistema SHALL exibi-la em `line-clamp-2` sob o título.

**Independent Test**: `DeliverableCard.test.tsx` já existe nos dois apps — alinhar
a asserção do subtítulo.

---

### P3: Limpeza do que ficou órfão

**User Story**: Como mantenedor, quero o código que perdeu referência removido ou
marcado, para o gate de duplicação/dead code do Sonar não degradar.

**Why P3**: Não bloqueia a entrega e mora fora de `library/` (fora do escopo D3).

**Acceptance Criteria**:

1. WHEN a troca é concluída THEN o sistema SHALL ter registrado como dívida:
   `features/knowledge/KnowledgeExplorer.tsx`, `features/knowledge/KnowledgeLinkField.tsx`,
   `features/aira-squad/creation/SquadCreationChat.tsx`,
   `features/aira-squad/lib/squad-zip-parser.ts` e o hook `useCanManageSquad`
   em `providers/app-role.ts`.

---

## Edge Cases

- WHEN o usuário acessa `/canvas/library/knowledge` (aba removida) THEN o sistema
  SHALL manter o comportamento de hoje — cai no catch-all. Esse path **nunca** teve
  rota registrada no `App.tsx`: a aba Conhecimento também era um link morto, então
  removê-la não introduz regressão.
- WHEN um bookmark antigo aponta para `/canvas/library?tab=profiles` THEN o
  sistema SHALL redirecionar para `/canvas/library/profiles` (o redirect legado do
  `LibraryView` permanece).
- WHEN um bookmark aponta para `/canvas/squads*` (path morto do `library-nav`
  atual) THEN o sistema SHALL continuar caindo no catch-all — **não** é regressão
  nova; nunca houve rota. Fora do escopo criar redirect.
- WHEN `useSquadCatalog` falha THEN o sistema SHALL manter o comportamento atual
  (sem fallback para mock — decisão D3 da spec `squad-catalog-usefetch`).
- WHEN o catálogo volta vazio THEN o sistema SHALL renderizar a vitrine vazia sem
  quebrar (`visibleSquadCategoryFilters` deixa de ser chamado pelo `LibraryView`,
  mas segue exportado para o `SquadCard`).
- WHEN uma sessão não tem `squad` registrado THEN "rodar de novo" SHALL exibir
  toast de erro e não criar sessão.

---

## Requirement Traceability

| ID | Story | Fase | Status |
| --- | --- | --- | --- |
| SQLIB-01 | P1: Home da biblioteca | Design | Pending |
| SQLIB-02 | P1: Home — cards navegam para as três seções | Design | Pending |
| SQLIB-03 | P1: `LIBRARY_TABS` com os três paths corretos | Design | Pending |
| SQLIB-04 | P1: `libraryTabFromPathname` reconhece `/sessions` | Design | Pending |
| SQLIB-05 | P1: aba `knowledge` removida; categorias preservadas no módulo (R1) | Design | Pending |
| SQLIB-06 | P1: `LibraryView` semeado do `useSquadCatalog`, sem `MOCK_*` de catálogo | Design | Pending |
| SQLIB-07 | P1: header/ações do web-mock; sem dropdown, sem tabs de categoria | Design | Pending |
| SQLIB-08 | P1: gate por papel, Permissões e Upload removidos | Design | Pending |
| SQLIB-09 | P1: `ExpertFormDialog` sem arquétipo/knowledge, copy do web-mock | Design | Pending |
| SQLIB-10 | P1: `SquadFormDialog` sem `knowledgeIds` | Design | Pending |
| SQLIB-11 | P1: Sessões — apresentação do web-mock (subtítulo, rodapé, data) | Design | Pending |
| SQLIB-12 | P1: Sessões — `accessToken` preservado nas 4 chamadas | Design | Pending |
| SQLIB-13 | P1: Sessões — `sessionTabPath` e rerun com `s.squad` preservados | Design | Pending |
| SQLIB-14 | P2: subtítulo do `DeliverableCard` | — | Pending |
| SQLIB-15 | P1: idiomas Sonar reaplicados sobre o código portado (A2) | Design | Pending |
| SQLIB-16 | P1: suíte e `vite build` sem regressão | Design | Pending |
| SQLIB-17 | P3: dívida de órfãos registrada | — | Pending |

**Cobertura:** 17 requisitos, **17 mapeados** para tasks (ver
`tasks.md` → *Rastreabilidade requisito → task*), 0 órfãos.

---

## Success Criteria

- [ ] Nenhum import de `@/mocks` **novo** em `library/` ou `LibraryView.tsx`; os
      pré-existentes fora de escopo (`MOCK_PERSONA_GROUPS`, `MOCK_DELIVERIES`)
      permanecem como estão.
- [ ] `grep` por `accessToken` em `SquadSessionsActivity.tsx` devolve as quatro
      chamadas (`list`, `rename`, `delete`, `create`).
- [ ] `grep` por `/canvas/squads` em `library/` devolve zero ocorrências de path
      de navegação.
- [ ] Nenhum clique no `LibraryAside` resolve para `/`.
- [ ] `pnpm --filter web test` — mesmas falhas do baseline de `develop`, medidas
      por diff de IDs de teste (não por contagem). Ver
      `project_api_ai_squad_suite_22_falhas_ambientais` para o método.
- [ ] `npx vite build` no `apps/web` conclui sem módulo irresolúvel (o `tsc` **não**
      cobre import de asset, e o app não tem `strictNullChecks` — R5).
- [ ] Análise local do Sonar (`pnpm sonar:scan`) sem **novas** issues HIGH nos
      arquivos tocados.
- [ ] UAT visual: `/canvas/library`, `/canvas/library/squads`,
      `/canvas/library/profiles` e `/canvas/library/sessions` renderizam e navegam.

---

## Riscos

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| A troca literal remove funcionalidade mergeada (Conhecimento, Permissões, Upload, gate por papel) | Usuário com o papel `mjv-admin` perde afordâncias que já usava | Decisão explícita do usuário (D1), registrada em `context.md`; descrever a remoção no corpo do MR |
| `LibraryView.test.tsx` (795 linhas) cobre em peso o que está sendo removido — 5 dos 8 `describe` | Reescrita grande de teste; risco de perder cobertura de regressão junto | Reescrever por seção, não apagar em bloco; manter os `describe` de seed, CRUD de expert e seleção |
| Copiar o web-mock verbatim reintroduz issues de Sonar já fechadas | Gate de qualidade trava o deploy do `apps/web` | Assunção A2 — reaplicar os idiomas; rodar `pnpm sonar:scan` antes do MR |
| Regressão do formato de data (relativo → absoluto) | Perda de legibilidade percebida em Sessões | Consequência direta de D1; explicitada em SQLIB-11.3 para revisão no UAT |
| `apps/web-mock` está em CRLF | Arquivos portados entram com CRLF e poluem o diff inteiro | Normalizar para LF na cópia; conferir com `diff --strip-trailing-cr` |
