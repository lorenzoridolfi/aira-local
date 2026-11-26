# Contexto — decisões do usuário (fase Discuss)

Registro das áreas cinzentas levantadas antes da spec e das decisões tomadas.
Data: 2026-07-30.

---

## Fato que motivou o Discuss

O pedido original — *"substitua os componentes de library de web pela web-mock"* —
pressupõe que `apps/web-mock` carrega um design **mais novo**. A medição diz o
contrário para a pasta `library/`.

Diffs feitos com `diff --strip-trailing-cr`: `apps/web-mock` está inteiro em
**CRLF** (cópia em bloco, todos os arquivos com mtime `2026-07-26 17:38`), o que
faz um `diff` cru reportar 100% de divergência falsa. Com o CR normalizado:

| Arquivo (`library/`) | Linhas divergentes | Quem está à frente |
| --- | ---: | --- |
| `SquadSessionsActivity.tsx` | 262 | **web** |
| `LibraryAside.tsx` | 101 | empate (modelos diferentes) |
| `ExpertFormDialog.tsx` | 47 | **web** |
| `LibrarySessions.tsx` | 15 | **web-mock** |
| `SquadFormDialog.tsx` | 7 | **web** |
| `LibraryOverview.tsx` | só existe no web-mock | **web-mock** |
| `LibraryView.tsx` (container) | 597 | **web** |

Prova de que o `web-mock` é um snapshot anterior do próprio `web`, e não um design
posterior: o `SquadSessionsActivity.tsx` do web-mock **não tem** o `accessToken`
introduzido em `f2b23141` (*"autentica /squad ponta-a-ponta"*) e ainda navega com
`navigate("/canvas", { state: { squadSessionId } })`, esquema substituído em
`53f750e1` (*"sessão do squad endereçável em /canvas/<id>/<aba>"*). Ambos são
commits já em `develop`.

Leitura adotada: `web-mock` é **protótipo de design**. A ausência de auth e de
rotas reais nele é consequência de ser mock — é exatamente o que o pedido manda
desconsiderar. O que ele carrega de legítimo é a **forma** (layout, navegação,
copy, home).

---

## Achado colateral (dívida pré-existente, entra no escopo)

O `library/library-nav.ts` do `web` aponta as quatro seções para `/canvas/squads*`.
**Essas rotas não existem.** O `App.tsx` registra `/canvas/library/*`. O próprio
código documenta a quebra:

- `App.tsx:125` — *"`squads` NÃO tem rota (links mortos de library-nav.ts, dívida pré-existente)"*
- `lib/session-route.ts:55` — *"apontam `/canvas/squads*` e hoje caem no catch-all (`Navigate to="/"`)"*

Efeito hoje: clicar em Perfis / Conhecimento / Sessões no `LibraryAside` joga o
usuário na raiz do app. Some-se a isso que `libraryTabFromPathname` procura o
sufixo `/activity` enquanto a rota registrada é `/sessions` — então
`/canvas/library/sessions` renderiza a seção **Squads**.

A decisão de navegação abaixo cobre esse conserto.

---

## Decisões

### D1 — Capacidades exclusivas do `web`: **troca literal, web-mock vence**

As capacidades que existem no `web` e não no `web-mock` **saem**:

| Capacidade | Onde vive | Destino |
| --- | --- | --- |
| Aba "Conhecimento" | `LibraryView` + `library-nav` | Removida |
| `KnowledgeLinkField` nos forms | `SquadFormDialog`, `ExpertFormDialog` | Removido |
| Campo "Arquétipo" do expert | `ExpertFormDialog` | Removido |
| Dialog de Permissões | `library/SquadPermissionsDialog.tsx` | Arquivo excluído |
| Upload de squad (.zip) | `library/SquadUploadDialog.tsx` | Arquivo excluído |
| Gate por papel (`useCanManageSquad` / `useIsMjvAdmin`) | `LibraryView` | Removido |
| Tabs de categoria da vitrine de Squads | `LibraryView` + `library-nav` | Removidas |
| Dropdown "Criar squad" (Criar com Aira / Upload) | `LibraryView` | Vira botão simples |

Consequência aceita: é **remoção deliberada de funcionalidade já mergeada em
`develop`**. Documentada aqui para que a revisão do MR não a leia como regressão
acidental.

### D2 — Navegação: **manter rotas por segmento, corrigir os paths, adotar a home**

Não se volta ao `?tab=` do web-mock. Fica a navegação por segmento de rota
(consistente com `/settings`, que faz igual), com três correções:

1. `LIBRARY_TABS` passa a apontar para `/canvas/library`, `/canvas/library/profiles`
   e `/canvas/library/sessions` — as rotas que o `App.tsx` de fato registra.
2. `libraryTabFromPathname` passa a reconhecer o sufixo `/sessions` (hoje procura
   `/activity`, que não existe como rota).
3. O `LibraryOverview` do web-mock entra como **rota-base** (`/canvas/library`), e
   Squads ganha o segmento próprio `/canvas/library/squads` (já registrado).

### D3 — Escopo: **`library/` + `LibraryView.tsx`**

Entram a pasta `apps/web/src/features/aira-squad/library/` e o container
`LibraryView.tsx` que a monta. Ficam de fora `components/` (explorers, cards),
`lib/`, `types.ts`, `CanvasView`, `TriageView` e os readouts.

---

## Assunções declaradas (vetáveis)

Duas exceções à troca literal, tomadas por serem contratos do app e não
capacidades do componente. Se o usuário discordar, são reversíveis em uma linha
cada:

- **A1** — o rótulo do grupo no `LibraryAside` e o título da home continuam vindo
  de `GLOSSARY.AGENTS_SQUADS`, não da string literal `"Squads de trabalho"` que o
  web-mock hardcoda. Glossário é contrato de copy do app inteiro.
- **A2** — as correções de Sonar já aplicadas no `web` (cadeia de guardas no lugar
  de ternários encadeados, `.catch()` no lugar de `void`, `replaceAll`,
  `role="presentation"`) são **reaplicadas** sobre o código vindo do web-mock. O
  gate do SonarQube trava o deploy do `apps/web`; copiar verbatim reintroduziria
  as issues fechadas em `cbbc3dda`, `9b350c35`, `b096a35c`, `dc0efab1`,
  `54338f8d`, `3b910205`, `7a9d2982` e `588001b7`.

---

## Restrições descobertas na medição

- **R1** — `components/SquadCard.tsx` (fora do escopo) importa `squadCategoryLabel`
  de `library/library-nav.ts`. As *tabs* de categoria saem, mas
  `SQUAD_CATEGORIES` / `squadCategoryOf` / `squadCategoryLabel` **permanecem** no
  módulo, ou o `SquadCard` quebra.
- **R2** — `KnowledgePickerDialog` do módulo `features/knowledge/` é usado por
  `features/workspaces/.../AttachmentMenu.tsx`. O módulo **não** fica órfão; só
  `KnowledgeExplorer.tsx` e `KnowledgeLinkField.tsx` ficam sem referência.
- **R3** — `creation/SquadCreationChat.tsx` já é inalcançável hoje: não tem rota no
  `App.tsx`, e o único link (`/canvas/squads/create`) é morto. Remover o dropdown
  não perde caminho vivo nenhum.
- **R4** — `CREW_ENGINE_ENABLED` é `true` fixo (`lib/env.ts:44`). O ramo
  `MockDeliveriesGallery` de `LibrarySessions` é **código morto**: a tab Sessões
  sempre renderiza `SquadSessionsActivity`.
- **R5** — `apps/web` **não tem `strictNullChecks`**. O `tsc` não vai apontar
  regressão de nulidade nas remoções; a verificação tem de ser por teste e por
  `vite build`.
