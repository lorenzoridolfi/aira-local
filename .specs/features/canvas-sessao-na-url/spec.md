# Spec — Sessão do canvas na URL (`/canvas/<sessionId>/<aba>`)

**Escopo:** Grande · **Status:** implementada (UAT pendente) · **Data:** 2026-07-26
**App:** `apps/web` · **Feature:** `src/features/aira-squad/`

## Problema

No `CanvasView` atual (`src/features/aira-squad/CanvasView.tsx`) a sessão é
identificada **fora da URL**:

- o id chega por `location.state.squadSessionId` (biblioteca › Sessões, ou
  handoff da triagem);
- para sobreviver ao F5, a sessão é persistida em **`sessionStorage`** na chave
  `aira-squad:session` (`CanvasView.tsx:163-184`);
- a aba **Entregável | Arquivos** vive só em estado React (`hubTab`).

Consequências:

1. A URL de uma sessão é sempre `/canvas` — **não é compartilhável** nem
   endereçável. Colar um link não abre a sessão.
2. O que a tela mostra depende de storage do navegador. Uma sessão antiga no
   `sessionStorage` "vaza" para uma nova aba/refresh e vence o que o usuário
   pediu.
3. As rotas `canvas/library/sessions/:sessionId` e
   `canvas/library/sessions/:sessionId/:tab` **já existem** em `App.tsx:128,131`
   e apontam para o `CanvasView` — mas ele **nunca chama `useParams`**: o
   segmento é lido por ninguém. São rotas mortas.

O `aira-squad-legacy/CanvasView.tsx` já resolveu isso (specs
`library-session-route` e `session-tab-routes`) — há código de referência
(`SESSION_TAB_SLUG`, `sessionTabPath`, aba derivada da URL). Esta spec traz o
padrão para a feature viva, **com a URL curta pedida pelo usuário**, e remove a
persistência em storage.

### Nota de terminologia

O pedido diz "localStorage"; o código usa **`sessionStorage`**. É a mesma
persistência (chave `aira-squad:session`) e é ela que sai. Não há uso de
`localStorage` na feature `aira-squad`.

## Dados disponíveis (o que sustenta a mudança)

`GET /squad/sessions/{id}` existe e já é consumido:
`squadSessionPath()` + `mapSquadSessionDetail()` (`lib/squad-engine.ts:833,837`),
via `useFetch` em `CanvasView.tsx:771`. O detail traz `challenge`, `status`,
`artifacts[]` (as fases → aba Arquivos), `readout`/`deliverable` (→ aba
Entregável) e `paused_gate`. **Com o id na URL, o backend reidrata a sessão
inteira** — é isso que torna a remoção do storage segura em vez de regressão.

## Decisões

- **D1 — URL da sessão:** `/canvas/<sessionId>/<aba>`, abas em PT-BR
  (`entregavel` | `arquivos`). Confirmada com o usuário.
- **D2 — Rotas antigas redirecionam:** `/canvas/library/sessions/:sessionId` e
  `/canvas/library/sessions/:sessionId/:tab` passam a redirecionar (replace)
  para o formato novo, preservando a aba quando o slug é válido. Links já
  colados não quebram.
- **D3 — Sessão nova ganha URL:** ao criar a sessão no motor, o canvas navega
  (replace) para `/canvas/<sid>/arquivos`. Sem isto, remover o storage seria
  regressão pura — um F5 no meio da execução perderia a sessão sem forma de
  recuperá-la. Confirmada com o usuário.
- **D4 — Fluxo mock de entrega segue em router state:** a aba "Entregáveis" da
  biblioteca (`library/LibrarySessions.tsx:197`) abre uma entrega **mock**, que
  não tem id no backend. Continua por `navigate("/canvas", { state: { delivery } })`
  — estado em memória, sem storage, some no F5. Confirmada com o usuário.
- **D5 — Escopo da remoção de storage:** sai o `HUB_SESSION_KEY`
  (`aira-squad:session`) e o par `loadHubSession`/`saveHubSession`. **Fica** o
  `LAST_CREATE_KEY` de `lib/squad-engine.ts:561` — é o dedupe que impede o
  StrictMode criar 2 sessões no motor por envio (gasto de LLM). Confirmada com o
  usuário.
- **D6 — Segmentos reservados:** `/canvas/<algo>` passa a casar como sessão.
  `triage` e `library` já têm rota estática (que vence a dinâmica no ranking do
  react-router), mas `squads` **não tem rota nenhuma** hoje — `library/library-nav.ts`
  aponta `/canvas/squads*` e esses links caem no catch-all `path="*"` →
  `Navigate to="/"` (`App.tsx:168`). Sem guarda, `/canvas/squads` viraria uma
  sessão de id `"squads"` e dispararia um `GET /squad/sessions/squads`. Guarda
  explícita de segmentos reservados (`triage`, `library`, `squads`) reproduz o
  comportamento de hoje. Os links mortos de `library-nav.ts` **não** são
  consertados aqui (dívida pré-existente, fora do escopo).
- **D7 — Uma rota, params opcionais:** `<Route path="canvas/:sessionId?/:tab?">`
  em vez de três `<Route>` distintas. Motivo medido, não estético: rotas
  distintas fazem o react-router **desmontar e remontar** o elemento ao navegar
  de `/canvas` para `/canvas/<sid>/arquivos` — o que mata o stream SSE vivo, o
  buffer de tokens e a timeline do chat no exato instante da criação da sessão
  (D3). Com uma rota só, a navegação é troca de params: re-render, sem remount.
  Verificado: `react-router@7.14.1` suporta segmento opcional (`isOptional` no
  dist).
- **D8 — Id da sessão vem SÓ da URL:** `HubSession.squadSessionId` deixa de
  existir. Quem abre uma sessão navega para a URL dela
  (`library/SquadSessionsActivity.tsx:356,490`; `TriageView.tsx:167`). O router
  state fica só com o efêmero e não-endereçável: `prompt`, `triage`,
  `handoffMessages`, `attachments`, `delivery`. Duas fontes para o mesmo id é
  exatamente o bug de precedência que esta spec fecha.

## Requisitos

### Rotas e navegação

- **CSU-1** — `/canvas/<sid>/arquivos` abre a sessão `<sid>` com a aba
  **Arquivos** ativa; `/canvas/<sid>/entregavel`, com **Entregável**. Vale em
  link colado, aba nova e F5 — sem depender de storage ou router state.
- **CSU-2** — `/canvas/<sid>` (sem aba) redireciona com `replace` para
  `/canvas/<sid>/entregavel`. Slug de aba inválido cai no mesmo lugar. A URL sem
  aba não fica no histórico do navegador.
- **CSU-3** — Clicar nas abas do `CanvasHeader` numa sessão **navega** (push):
  Arquivos → `/canvas/<sid>/arquivos`, Entregável → `/canvas/<sid>/entregavel`.
  O botão voltar do navegador desfaz a troca de aba.
- **CSU-4** — Trocas de aba **automáticas** (o motor consolidou → Entregável; um
  gate pausou → Arquivos) navegam com `replace`, para não poluir o histórico.
- **CSU-5** — `/canvas` sem id continua funcionando: canvas idle, aba em estado
  React, sem navegação.
- **CSU-6** — `/canvas/library/sessions/<sid>` e
  `/canvas/library/sessions/<sid>/<aba>` redirecionam (replace) para
  `/canvas/<sid>/<aba>`, com `entregavel` quando a aba está ausente ou é
  inválida.
- **CSU-7** — Segmento reservado (`triage`, `library`, `squads`) **nunca** é
  tratado como id de sessão: nenhum `GET /squad/sessions/<reservado>` sai, e o
  destino é o mesmo de hoje (`/` pelo catch-all, no caso de `squads`).

### Reidratação e remoção do storage

- **CSU-8** — Nenhuma leitura ou escrita em `sessionStorage`/`localStorage`
  sobrevive no `CanvasView`. A chave `aira-squad:session` desaparece do código.
- **CSU-9** — Uma sessão já no `sessionStorage` de um usuário (deploy anterior)
  **não** influencia mais nada: a chave não é lida. Não há migração — a URL é a
  única fonte.
- **CSU-10** — Abrir uma sessão pela biblioteca (› Sessões) navega para
  `/canvas/<sid>/entregavel` e o detail é buscado **uma vez** sob StrictMode
  (não regride o SQSD-1 de `CanvasView.session.test.tsx`).
- **CSU-11** — Sessão `running`/`awaiting` reaberta por URL reatacha
  **exatamente um** stream SSE; `awaiting` com `paused_gate` reapresenta o card
  do gate e foca a aba Arquivos.
- **CSU-12** — Falha no `GET` do detail mostra o erro no canvas e não trava em
  "processando" (comportamento atual preservado).

### Criação de sessão

- **CSU-13** — Sessão criada no `CanvasView` (composer com time escolhido pelo
  `/`, ou `prompt` + `triage` vindos da triagem): assim que o motor devolve o
  `session_id`, a URL passa a `/canvas/<sid>/arquivos` com `replace`.
- **CSU-14** — Essa navegação **não** dispara um `GET /squad/sessions/<sid>`
  nem um segundo `streamSquadSession` para a sessão que já está sendo streamada
  nesta montagem. O canvas não remonta: chat, fases e buffer de tokens
  permanecem.
- **CSU-15** — Um F5 em `/canvas/<sid>/arquivos` durante a execução reabre a
  sessão pelo backend e reatacha o stream (é o caso que o storage cobria antes).
- **CSU-16** — A triagem (`TriageView.tsx:167`) navega direto para
  `/canvas/<sid>/arquivos`, levando `handoffMessages` e `attachments` no router
  state. `squadSessionId` sai do state.
- **CSU-17** — O dedupe de criação (`LAST_CREATE_KEY`, `squad-engine.ts:561`) e
  o guard `startKeyRef` continuam impedindo criação duplicada de sessão sob
  StrictMode.

### Não-regressão

- **CSU-18** — Fluxo mock (`CREW_ENGINE_ENABLED` off, `initialTriage` sem motor,
  `initialDelivery`) continua idêntico, sem URL de sessão.
- **CSU-19** — Gate HITL (aprovar pelo card ou por texto no composer),
  follow-up (`askSquadSession`), rename pelo título curado, download (md/PDF) e
  o toggle de modo ao vivo (`patchSquadMode`) seguem funcionando.
- **CSU-20** — `pnpm test` de `apps/web` sem novas falhas além das
  pré-existentes, e `tsc` sem erro novo.

## Arquitetura da mudança

### 1. `src/App.tsx` — rotas

```tsx
{/* Sessão do squad endereçável: /canvas/<sid>/<aba>. UMA rota com params
    opcionais (não três) — rotas distintas remontariam o CanvasView ao ganhar
    o id e matariam o stream SSE vivo. Ver D7 da spec. */}
<Route path="canvas/:sessionId?/:tab?" element={<CanvasView />} />
<Route path="canvas/triage" element={<TriageView />} />
{/* ...rotas de canvas/library/* inalteradas... */}
{/* Formato antigo → novo (D2). */}
<Route path="canvas/library/sessions/:sessionId" element={<LegacySessionRedirect />} />
<Route path="canvas/library/sessions/:sessionId/:tab" element={<LegacySessionRedirect />} />
```

Ranking do react-router: segmento estático vence o dinâmico, então
`canvas/triage` e `canvas/library/...` continuam ganhando de
`canvas/:sessionId?`. `canvas/squads` não tem estática — cai na guarda D6.

### 2. `src/features/aira-squad/lib/session-route.ts` (novo)

Fonte única do contrato de URL — o `CanvasView`, o redirect legado e os testes
leem daqui:

```ts
export const SESSION_TAB_SLUG: Record<HubTab, string>;   // deliverable→entregavel
export const HUB_TAB_BY_SLUG: Record<string, HubTab>;    // arquivos→files
export function sessionTabPath(sessionId: string, tab: HubTab): string;
export function hubTabFromSlug(slug: string | undefined): HubTab; // fallback deliverable
export const RESERVED_CANVAS_SEGMENTS: ReadonlySet<string>; // triage, library, squads
export function isSessionId(segment: string | undefined): segment is string;
```

### 3. `CanvasView.tsx`

- Sai: `interface HubSession.squadSessionId`, `HUB_SESSION_KEY`,
  `loadHubSession`, `saveHubSession`, `hasSessionData`, o efeito de persistir
  (`:228-230`) e o `?? loadHubSession()` do initializer (`:193-195`).
- Entra: `useParams()` → `routeSessionId` (só se `isSessionId`), `routeTabSlug`.
- `selfCreatedId` (state): id criado nesta montagem. O `useFetch` do detail é
  desligado para ele (CSU-14):
  ```ts
  const hydrateId = routeSessionId && routeSessionId !== selfCreatedId ? routeSessionId : null;
  ```
  `hydrateId` substitui `initialSquadSessionId` como chave dos efeitos [A]/[B] e
  do `useFetch`.
- Aba derivada da URL quando há sessão; estado quando não há:
  ```ts
  const activeHubTab = routeSessionId ? hubTabFromSlug(routeTabSlug) : hubTab;
  ```
  Os consumidores (`CanvasHeader`, `SquadSessionCanvas`, `ProcessFilesView`)
  passam a receber `activeHubTab`.
- `showTab(tab)` substitui os `setHubTab` internos: navega com `replace` quando
  há sessão na URL, senão só troca o estado. Lê o id de um **ref** espelho
  (`routeSessionIdRef`), para a callback ficar estável e não re-disparar os
  efeitos de entrada a cada navegação.
- `handleTabChange(tab)` (clique no header): navega com push (CSU-3).
- Efeito de URL canônica (CSU-2): id presente + slug ausente/inválido →
  `navigate(sessionTabPath(id, "deliverable"), { replace: true })`.
- Em `startSquadSession`, após `createSquadSession`: `setSelfCreatedId(sid)` +
  `navigate(sessionTabPath(sid, "files"), { replace: true })`.

### 4. Chamadores

| Arquivo | Antes | Depois |
|---|---|---|
| `library/SquadSessionsActivity.tsx:356,490` | `navigate("/canvas", { state: { squadSessionId: sid } })` | `navigate(sessionTabPath(sid, "deliverable"))` |
| `TriageView.tsx:167` | `navigate("/canvas", { state: { squadSessionId, handoffMessages, attachments }, replace: true })` | `navigate(sessionTabPath(sid, "files"), { state: { handoffMessages, attachments }, replace: true })` |
| `library/LibrarySessions.tsx:197` | `navigate("/canvas", { state: { delivery } })` | inalterado (D4) |
| `TriageView.tsx:204` (`handoffPlan`) | `navigate("/canvas", { state: { prompt, triage, attachments } })` | inalterado (fluxo sem motor, D4/CSU-18) |

## Riscos

- **RK-1 — Remount na criação da sessão.** Mitigado por D7 (params opcionais em
  uma rota). É o risco central: se errado, o stream SSE cai no instante da
  criação. Coberto por CSU-14 com teste.
- **RK-2 — Efeito de entrada re-disparado por navegação. CONFIRMADO na
  execução, com causa diferente da prevista.** A suspeita era o `showTab`
  dependendo de `routeSessionId`; o culpado real é o **`navigate` do
  react-router, que TROCA DE IDENTIDADE quando o pathname muda** (o pathname é
  dependência do memo do `useNavigate`). Ele estava nas deps do efeito de
  `initialPrompt` — então a primeira navegação da sessão re-rodava o efeito, o
  cleanup fazia `setItems([])` e a timeline (incluindo o card do gate) sumia no
  meio da execução. Sintoma no teste: "gate: card na timeline" falhou com o card
  ausente, e `createSquadSession` seguia em 1 (o `startKeyRef` segurou a
  duplicação — o estado é que se perdia). Mitigação aplicada: `navigateRef`
  (espelho em ref, no mesmo padrão do `autoRef` que já existia no arquivo), e
  `navigate` fora das deps de tudo que é efeito/callback de entrada. Coberto pelo
  teste "a navegação NÃO remonta o canvas nem duplica sessão/stream", que afirma
  que as mensagens semeadas na criação sobrevivem à navegação.
- **RK-3 — Duplo GET / duplo stream** ao a URL passar a apontar para a sessão
  recém-criada. Mitigado por `selfCreatedId`. Coberto por CSU-14.
- **RK-4 — `apps/web` não tem `strictNullChecks`** (ver
  `.specs/codebase/CONCERNS.md` e memória do projeto): o `tsc` **não** vai
  apontar `routeSessionId` possivelmente `undefined`. Todo caminho de id ausente
  precisa de teste, não de confiança no compilador.
- **RK-5 — `renderHook` não reproduz o StrictMode.** Os testes de contagem de
  requisição/stream têm de usar `render()` sob `<StrictMode>`, como já faz
  `CanvasView.session.test.tsx`. Caso contrário passam contra o código bugado.
- **RK-6 (novo, encontrado na implementação) — ranking de rota.**
  `/canvas/:sessionId?/:tab?` casa 1, 2 e 3 segmentos, colidindo em forma com
  `/canvas/triage` e `/canvas/library/<aba>`. O react-router resolve por
  especificidade (estático vence dinâmico) e isso foi **verificado**, não
  assumido: `canvas-routes.test.tsx` fixa as 11 combinações. Se esse
  comportamento mudar, `/canvas/library/squads` viraria "sessão de id library".

## Desvio de decisão registrado na implementação

**D9 (nova) — a aba inicial de uma sessão é escolhida por quem a abre.** A spec
original tinha, no efeito [B], `setHubTab("files")` para sessão
`running`/`awaiting` (comportamento herdado). Isso contradiz CSU-1: um link
colado em `/entregavel` seria desviado para `/arquivos`. Resolvido movendo a
decisão para quem tem o status na mão — `initialSessionTab(status)` em
`lib/session-route.ts`, usado pela biblioteca. Dentro do canvas a URL manda, com
**uma exceção deliberada**: gate pendente (`awaiting` + `paused_gate`) troca para
Arquivos, porque há um documento esperando decisão do usuário (CSU-11).
