# Estante do Squad Studio lida da v3 (`GET /squad/v3/squads`)

**Status:** Implementado (branch `feat/studio-estante-via-v3`, não pushada) — UAT manual pendente · **Data:** 25/09/2026 · **Tamanho:** Medium (design inline, tarefas implícitas)

## Pedido

> na página `http://localhost:5173/canvas/studio/squads`, quando requisitar
> `http://localhost:3000/squad/catalog/squads?status=all`, utilize o endpoint que está na v3.

Escopo escolhido pelo usuário (25/09): **a estante do Studio passa a listar de `GET /squad/v3/squads`**
(acervo `ai_crew`, MR !487). Canvas, Triagem e Biblioteca continuam no catálogo atual.

## O que o código faz hoje (verificado)

| Fato | Onde |
|---|---|
| Quem pede `/squad/catalog/squads?status=all` é o `SquadCatalogProvider`, montado como layout sobre **todas** as rotas do squad (Canvas, Triagem, Biblioteca **e** Studio) | `lib/use-squad-catalog.tsx:35,103`, `App.tsx:150-156` |
| Nenhum componente do Studio consome `squads` do provider — a chamada, ali, não tem nenhum consumidor | `grep useSquadCatalog studio/` = 0 |
| A estante do Studio (`AuthoredSquadShelf`) lista `state.squads` do `StudioStore`, semeado da **fixture estática** `mocks/studio-corpus.json` (7 squads, todos `origin: git`) | `studio/lib/use-studio-squads.ts:71`, `studio-store.tsx:88` |
| A MESMA estante é usada pela Biblioteca (`/canvas/library/squads`) para quem autora | `LibraryView.tsx`, `ComposeView.tsx:1370` |
| `GET /squad/v3/squads` devolve `SquadResumo`: `slug, name, description, version, status, updated_at, origin, members_count`. Sem elenco, sem receita. `status` = `draft`/`published` (a versão vigente) | `api-ai-squad/src/v3/schemas.py`, `ai_crew/leitura.py:77` |
| `useFetch(null, …)` não dispara e fica em `loading=false` | `hooks/use-fetch.ts:20,40` |

## Requisitos

| ID | Requisito |
|---|---|
| **EV3-01** | Em `/canvas/studio/squads` (e nas abas do Studio que mostram a estante), a lista de squads vem de `GET /squad/v3/squads`, e não da fixture. |
| **EV3-02** | Nas rotas `/canvas/studio/*`, o `SquadCatalogProvider` **não** requisita `/squad/catalog/squads?status=all`. As outras três leituras dele (experts, suggestion, triage-script) não mudam. |
| **EV3-03** | Mapeamento do resumo da v3 → card: `slug`→id, `name`, `description`→missão, `status`→situação (`published`→Ativas, `draft`→Rascunhos). As abas Todas · Ativas · Rascunhos, a busca do cabeçalho e o recorte pelo cliente escolhido seguem valendo sobre a lista da v3. |
| **EV3-04** | Elenco e processo do card (avatares, fases, entregável) vêm do `StudioStore` **quando o slug existe lá**; o squad que só existe na v3 aparece com os dados do resumo (nome, descrição, situação), sem avatares. *(D-1)* |
| **EV3-05** | Squads criados ou duplicados **nesta sessão** (estão no store e não estão na fixture) continuam aparecendo na estante do Studio, junto com os da v3. Sem isso, "Criar squad" sumiria da estante. *(D-2)* |
| **EV3-06** | Estados: enquanto a v3 carrega, a estante mostra o carregamento (sem piscar "Nenhum squad"); em erro, mostra a mensagem de erro, **sem cair na fixture** (mesma regra D3 do provider: sem fallback para mock). |
| **EV3-07** | A Biblioteca (`/canvas/library/squads`), o Canvas e a Triagem não mudam de fonte nem de comportamento. |

## Decisões propostas (confirme ou ajuste)

- **D-1 — Enriquecer pelo store, e não com N chamadas `GET /squad/v3/squads/{slug}`.** O resumo não traz o
  elenco. Buscar a ficha de cada squad seriam ~N requisições por abertura da estante só para os avatares.
  Enquanto o compor ainda lê o store (ver *Fora de escopo*), o store é a fonte do detalhe.
- **D-2 — "Local" = slug no store e fora da fixture.** Não depende de `origin: panel`, que a cópia pode herdar.
- **D-3 — A troca é por prop na estante (`fonte="v3"`), passada só pelo `ComposeView`.** A Biblioteca não
  passa nada e continua idêntica (EV3-07).
- **D-4 — O pulo da chamada no provider é pelo pathname (`/canvas/studio`)**: URL `null` no `useFetch` das squads.

## Fora de escopo (limitação conhecida)

- **O compor (`/canvas/studio/squads/:slug`) continua lendo o store.** Um squad que exista **só** na v3
  aparece na estante, mas abri-lo cai no `StudioNotFound`. Ler/gravar o compor pela v3 é a spec
  `studio-persistir-squad-autorado` (nada implementado ainda).
- Trocar a fonte da Biblioteca, do Canvas e da Triagem.
- Backend: a v3 já existe (MR !487); nenhuma mudança no `api-ai-squad`.

## Verificação

- Testes (vitest) nomeados:
  - `use-studio-squads-v3.test.ts`: o mapeamento resumo→`StudioSquad`/card (EV3-03), o enriquecimento pelo
    store (EV3-04) e a união com os locais (EV3-05).
  - `AuthoredSquadShelf` com `fonte="v3"`: carregando, erro sem fixture e lista (EV3-06); sem a prop,
    continua lendo o store (EV3-07).
  - `use-squad-catalog`: em `/canvas/studio/squads`, `apiFetch` **não** recebe `/squad/catalog/squads?status=all`;
    em `/canvas/library/squads` recebe (EV3-02, EV3-07).
- Gates: `pnpm test` do web e `tsc -b` (é o que o pipeline roda), comparados com a baseline de develop.
- Manual: `http://localhost:5173/canvas/studio/squads` com o `api-ai-squad` rodando (hoje **não está** de pé
  localmente; só o personas está na :8000). Na aba Network: `/squad/v3/squads` presente e
  `/squad/catalog/squads?status=all` ausente.

## Resultado (25/09)

- D-1…D-4 aprovadas como propostas ("siga").
- Testes novos: `use-studio-squads-v3.test.ts` (8), `use-squad-catalog.test.tsx` EV3-02/EV3-07/`isStudioPath`
  (+3, suíte agora dentro de `MemoryRouter`), `ComposeView.test.tsx` EV3-01/EV3-06 (+3, com o hook da v3
  mockado sobre a loja — a suíte não monta o AuthProvider).
- `tsc -b --force`: 0 erros (baseline 0). `vitest` em `features/aira-squad` + `App.routes`: só as 2 falhas
  PRÉ-EXISTENTES de `SquadSessionCard` (conferidas num worktree de develop 7ab4dbc1). `PlanContent`,
  `SQSD-6` e "adicionar fase" oscilam por timeout sob carga e passam isolados, na branch e em develop.
- ⚠ O contador "N squads" do seletor do header do Studio segue contando a LOJA (`squadsOrdenados`), não a v3 —
  fora do escopo pedido; pode divergir da estante quando o banco tiver squads que a fixture não tem.
- UAT manual NÃO executada: o `api-ai-squad` não estava de pé localmente.
