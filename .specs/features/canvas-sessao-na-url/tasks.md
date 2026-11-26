# Tasks — Sessão do canvas na URL (`/canvas/<sessionId>/<aba>`)

**Spec:** [spec.md](spec.md) · **App:** `apps/web`
**Gate global:** `cd apps/web && pnpm test` e `pnpm typecheck` (turbo, na raiz)

**Status:** T0–T7 (parte automatizada) ✅ · UAT manual de T7 pendente · T8 pendente
**Gate final:** `tsc` 0 erros; suíte completa com **as mesmas 14 falhas do
baseline, comparadas por ID** (0 novas, 0 sumiram). `aira-squad`: 39 arquivos,
262 testes, todos verdes (eram 37/246).

> `apps/web` **não tem `strictNullChecks`** (RK-4): o `tsc` não aponta id
> ausente. Todo caminho de sessão sem id precisa de teste.
> `pnpm lint` do web está quebrado por ambiente (eslint faltando) — não é gate.

## T0 — Baseline da suíte  `[bloqueia o gate de todas as tasks]`

- **O que:** rodar `cd apps/web && pnpm test` no HEAD atual e **registrar os IDs
  dos testes que falham**, não só a contagem.
- **Por que:** a suíte do web tem falhas pré-existentes (memória do projeto: 8, do
  port do PromptBar). Comparar por contagem engana — uma falha nova pode entrar
  junto com uma antiga que sumiu.
- **Done when:** lista de nomes de teste falhando salva neste arquivo (seção
  "Baseline" no fim).
- **Gate:** —

## T1 — Contrato de URL da sessão (módulo novo)

- **O que:** criar `src/features/aira-squad/lib/session-route.ts` com
  `SESSION_TAB_SLUG`, `HUB_TAB_BY_SLUG`, `sessionTabPath()`, `hubTabFromSlug()`,
  `RESERVED_CANVAS_SEGMENTS` (`triage`, `library`, `squads`) e `isSessionId()`.
- **Onde:** `apps/web/src/features/aira-squad/lib/session-route.ts` (novo)
- **Depends on:** —
- **Reuses:** `SESSION_TAB_SLUG`/`HUB_TAB_BY_SLUG`/`sessionTabPath` de
  `src/features/aira-squad-legacy/CanvasView.tsx:101-113` (copiar o padrão, com
  o path novo `/canvas/<id>/<aba>`); tipo `HubTab` de `../types`.
- **Done when:** `sessionTabPath("a b", "files") === "/canvas/a%20b/arquivos"`
  (encode do id); `hubTabFromSlug(undefined) === "deliverable"`;
  `isSessionId("library") === false`.
- **Tests:** `lib/session-route.test.ts` — slugs nos dois sentidos, encode do id,
  fallback de slug inválido, cada segmento reservado.
- **Gate:** `cd apps/web && pnpm vitest run src/features/aira-squad/lib/session-route.test.ts`

## T2 — Rotas em `App.tsx` + redirect do formato antigo

- **O que:** trocar `<Route path="canvas">` por
  `<Route path="canvas/:sessionId?/:tab?" element={<CanvasView />} />`; manter
  `canvas/triage` e `canvas/library/*` (estáticas vencem no ranking); trocar as
  duas rotas `canvas/library/sessions/:sessionId(/:tab)` pelo componente de
  redirect novo.
- **Onde:** `apps/web/src/App.tsx:116-131`;
  `src/features/aira-squad/LegacySessionRedirect.tsx` (novo)
- **Depends on:** T1
- **Reuses:** `sessionTabPath`/`hubTabFromSlug` (T1); `<Navigate replace>` do
  react-router (já usado em `App.tsx:168`).
- **Done when:** CSU-6 vale — `/canvas/library/sessions/x/arquivos` →
  `/canvas/x/arquivos`; sem aba ou com slug inválido → `/canvas/x/entregavel`.
  Comentário no `App.tsx` explicando D7 (rota única por causa do remount).
- **Tests:** `LegacySessionRedirect.test.tsx` — 3 casos (aba válida, ausente,
  inválida), afirmando o pathname final.
- **Gate:** `pnpm vitest run src/features/aira-squad/LegacySessionRedirect.test.tsx`

## T3 — `CanvasView`: URL como fonte da verdade do id + fim do storage

- **O que:** no `src/features/aira-squad/CanvasView.tsx`:
  1. remover `HUB_SESSION_KEY`, `loadHubSession`, `saveHubSession`,
     `hasSessionData`, o efeito de persistir (`:228-230`) e o
     `?? loadHubSession()` do initializer (`:193-195`);
  2. remover `squadSessionId` de `interface HubSession` (D8);
  3. `useParams()` → `routeSessionId` (validado por `isSessionId`), `routeTabSlug`;
  4. `selfCreatedId` (state) e
     `hydrateId = routeSessionId && routeSessionId !== selfCreatedId ? routeSessionId : null`,
     substituindo `initialSquadSessionId` no `useFetch` (`:771`) e nos efeitos
     [A] (`:780`) e [B] (`:815`).
- **Onde:** `apps/web/src/features/aira-squad/CanvasView.tsx`
- **Depends on:** T1, T2
- **Reuses:** o `useFetch` já montado em `:771-774` (dedupe por URL — é o que
  garante 1 GET sob StrictMode); efeitos [A]/[B]/[C] já existentes.
- **Done when:** CSU-1, CSU-8, CSU-9, CSU-10, CSU-11, CSU-12. `grep -c
  "Storage" src/features/aira-squad/CanvasView.tsx` → 0.
- **Tests:** adaptar `CanvasView.session.test.tsx` (SQSD-1..5) para montar por
  URL (`/canvas/<id>/entregavel`) em vez de `state: { squadSessionId }`, **sob
  `<StrictMode>` com `render()`** (RK-5). Novos: sessão no storage não é lida
  (semear `sessionStorage` e afirmar que nenhum GET sai em `/canvas`); segmento
  reservado não gera GET (CSU-7).
- **Gate:** `pnpm vitest run src/features/aira-squad/CanvasView.session.test.tsx`
  — SQSD-1 (1 GET) e SQSD-3 (1 stream) verdes.

## T4 — `CanvasView`: aba derivada da URL

- **O que:** `activeHubTab = routeSessionId ? hubTabFromSlug(routeTabSlug) : hubTab`;
  passar `activeHubTab` a `CanvasHeader` (`:1056`), `SquadSessionCanvas` (`:1127`)
  e `ProcessFilesView` (`:1143`). Trocar os `setHubTab` internos por `showTab()`
  (navega com `replace` quando há sessão; lê o id de `routeSessionIdRef` para a
  callback ficar estável — RK-2). `handleTabChange` (clique no header) navega com
  push. Efeito de URL canônica: id sem aba válida → `replace` para `/entregavel`.
- **Onde:** `apps/web/src/features/aira-squad/CanvasView.tsx`
- **Depends on:** T3
- **Reuses:** `handleTabChange`/efeito canônico de
  `aira-squad-legacy/CanvasView.tsx:177-194` (padrão pronto).
- **Done when:** CSU-2, CSU-3, CSU-4, CSU-5.
- **Tests:** `CanvasView.session-route.test.tsx` (novo) — deep-link em
  `/arquivos` mantém Arquivos ativa mesmo com o detail chegando depois do 1º
  render; `/canvas/<id>` redireciona para `/entregavel` (replace, sem entrada no
  histórico); clique no header navega; `onEnded` com `status: done` leva a URL a
  `/entregavel`; em `/canvas` a aba segue em estado.
- **Gate:** `pnpm vitest run src/features/aira-squad/CanvasView.session-route.test.tsx`

## T5 — Sessão nova ganha URL sem remontar o canvas

- **O que:** em `startSquadSession`, depois de `createSquadSession` (`:466`):
  `setSelfCreatedId(sid)` + `navigate(sessionTabPath(sid, "files"), { replace: true })`.
- **Onde:** `apps/web/src/features/aira-squad/CanvasView.tsx:429-559`
- **Depends on:** T3, T4
- **Reuses:** `startKeyRef` (`:285`) e o `LAST_CREATE_KEY` de
  `lib/squad-engine.ts:561` — ambos ficam (D5/CSU-17).
- **Done when:** CSU-13, CSU-14, CSU-15, CSU-17. É a task de maior risco (RK-1 e
  RK-3): a navegação **não** pode disparar `GET /squad/sessions/<sid>` nem um 2º
  `streamSquadSession`, e o `CanvasView` não pode remontar.
- **Tests:** teste novo sob `<StrictMode>`: envio em `/canvas` com time escolhido
  → afirma (a) pathname vira `/canvas/<sid>/arquivos`, (b)
  `createSquadSession` chamado 1×, (c) `streamSquadSession` chamado 1×, (d)
  **zero** GETs em `/squad/sessions/<sid>`, (e) as mensagens do chat semeadas na
  criação continuam na tela depois da navegação (prova de que não remontou).
- **Gate:** `pnpm vitest run src/features/aira-squad/CanvasView.test.tsx src/features/aira-squad/CanvasView.session.test.tsx`

## T6 — Chamadores navegam para a URL da sessão  `[P]`

- **O que:**
  - `library/SquadSessionsActivity.tsx:356` e `:490` →
    `navigate(sessionTabPath(sid, "deliverable"))`;
  - `TriageView.tsx:167` (`handoffToHub`) →
    `navigate(sessionTabPath(sid, "files"), { state: { handoffMessages, attachments }, replace: true })`,
    sem `squadSessionId` no state.
  - `library/LibrarySessions.tsx:197` e `TriageView.tsx:204` (`handoffPlan`):
    **inalterados** (D4, fluxo mock).
- **Onde:** os 2 arquivos acima
- **Depends on:** T1
- **Reuses:** `sessionTabPath` (T1)
- **Done when:** CSU-16; `grep -rn "squadSessionId" src/features/aira-squad/`
  não acha mais nenhum uso em router state.
- **Tests:** ajustar `TriageView.test.tsx` (afirma o pathname do handoff, hoje
  `/canvas`); teste de `SquadSessionsActivity` afirmando o pathname ao abrir.
- **Gate:** `pnpm vitest run src/features/aira-squad/TriageView.test.tsx`

## T7 — Verificação integrada + UAT

- **O que:** `pnpm typecheck` na raiz; `cd apps/web && pnpm test` completo,
  comparando os **IDs** de falha com o baseline de T0. Depois, UAT manual no
  `pnpm dev` (porta 5173):
  1. Home → triagem → executar → URL vira `/canvas/<sid>/arquivos` e a execução
     continua sem piscar;
  2. F5 nessa URL durante a execução → sessão volta, stream reatacha;
  3. abrir `/canvas/<sid>/entregavel` em aba nova → entregável carrega;
  4. clicar Arquivos/Entregável → URL acompanha; botão voltar desfaz;
  5. `/canvas/<sid>` → redireciona para `/entregavel`;
  6. `/canvas/library/sessions/<sid>/arquivos` → redireciona para
     `/canvas/<sid>/arquivos`;
  7. DevTools › Application › Session Storage: **sem** `aira-squad:session`;
  8. `/canvas/squads` → vai para `/` e **nenhum** GET `/squad/sessions/squads`
     na aba Network.
- **Depends on:** T2, T3, T4, T5, T6
- **Done when:** CSU-20 e os 8 passos acima confirmados pelo usuário.
- **Gate:** `pnpm typecheck` (raiz) + `cd apps/web && pnpm test` == baseline T0

## T8 — Commits atômicos

- **O que:** um commit por task na branch atual (`feat/crew-corpus-runtime-db`)
  ou numa branch nova, conforme o usuário decidir na hora.
- **Depends on:** T7
- **Atenção:** a branch atual tem trabalho **não commitado** de outras features
  (corpus do banco, `crew_data` → 14 tabelas). Revisar `git diff` por arquivo
  antes de qualquer `git add` — não misturar as mudanças.

## Rastreabilidade

| Requisito | Task |
|---|---|
| CSU-1, CSU-8..CSU-12 | T3 |
| CSU-2..CSU-5 | T4 |
| CSU-6 | T2 |
| CSU-7 | T1, T3 |
| CSU-13..CSU-15, CSU-17 | T5 |
| CSU-16 | T6 |
| CSU-18, CSU-19 | T7 (não-regressão) |
| CSU-20 | T7 |

## Baseline

`cd apps/web && npx vitest run` no HEAD de `feat/crew-corpus-runtime-db`
(2026-07-26): **14 testes falhando em 8 arquivos** (941 passando, 155 arquivos).
Nenhuma falha em `src/features/aira-squad/` — as 2 de `aira-squad-legacy` são de
código que esta feature não toca.

```
src/features/admin/hooks/use-internal-members.test.ts :: useInternalMembers mapeia o envelope.data para Member[] com last_access_at vindo de lastAccessAt (inclui null)
src/features/aira-squad-legacy/LibraryView.test.tsx :: LibraryView — CRUD de time grava na API (SQCP-19/22) editar chama a API com o slug do time
src/features/aira-squad-legacy/LibraryView.test.tsx :: LibraryView — CRUD de time grava na API (SQCP-19/22) editar que falha não fecha o diálogo
src/features/forms/hooks/use-iniciar-pesquisa.test.tsx :: useIniciarPesquisa evento error → toast tolerante, fluxo continua e navega
src/features/forms/hooks/use-iniciar-pesquisa.test.tsx :: useIniciarPesquisa fluxo feliz: captura entrevista_id, salva resultado e navega
src/features/home-legacy/HomeView.test.tsx :: HomeView — lista indisponível é silenciosa (SQTR-16) falha do catálogo → menu vazio, sem erro em tela e sem toast
src/features/home-legacy/HomeView.test.tsx :: HomeView — lista indisponível é silenciosa (SQTR-16) sem a lista, o envio do desafio segue funcionando (sem time pré-escolhido)
src/features/home-legacy/HomeView.test.tsx :: HomeView — menu "/" com os times reais (SQTR-15) busca os times do backend e monta a barra rica (SQTR-15, smoke)
src/features/home-legacy/HomeView.test.tsx :: HomeView — menu "/" com os times reais (SQTR-15) com times reais, o editor rico monta e não navega sozinho (SQTR-17, smoke)
src/features/quali-research/QualiResearchView.test.tsx :: QualiResearchView — persona select delay highlights the selected persona immediately and advances to the template step after 300ms
src/features/research/components/QualiCard.test.tsx :: QualiCard (grid) — onOpen sem onOpen: clicar navega para /quali/research (comportamento legado)
src/features/research/components/QualiCard.test.tsx :: QualiListItem — onOpen sem onOpen: clicar navega para /quali/research (comportamento legado)
src/features/synthetic-users/components/HomeQualiView.test.tsx :: HomeQualiView abrir resultado (handleOpenResearch) navega para /quali/research após sucesso
src/providers/useCanUseFeature.test.tsx :: useCanUseFeature — resolve pelo mapa plano user.features mjv SEM cliente → workspaces é false
```
