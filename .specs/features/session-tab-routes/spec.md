# Spec — Abas da sessão na URL (/entregavel e /arquivos)

**Escopo:** Médio · **Status:** implementada (não commitada) · **Data:** 2026-07-22

## Problema

Na sessão aberta (`/canvas/library/sessions/<id>`) as abas **Entregável | Arquivos**
vivem só em estado React (`hubTab`). Queremos elas na URL:

- `/canvas/library/sessions/<id>` → `/canvas/library/sessions/<id>/entregavel`
- clicar em Arquivos → `/canvas/library/sessions/<id>/arquivos`

Slugs em PT-BR, então há um mapa para o tipo interno
(`HubTab = "deliverable" | "files"`).

## Achado que motivou o escopo maior

`hubTab` **só** era passado ao `CanvasHeader`. O conteúdo do canvas ramificava
por `reopen`/`aiActive`/`stage` — **nunca pela aba**: clicar em "Arquivos"
mudava apenas o realce. Gap pré-existente, e o usuário optou por fechá-lo junto
com a URL.

Dado disponível (`GET /squad/sessions/{id}/deliverable` → `steps[]`): cada step
é um artefato com `id` (stem, ex. `03-convergence-map`), `title`, `status` e
`content` (markdown íntegro). Hoje a aba Entregável renderiza **todos** inline.

Hipótese descartada: usar Arquivos para os *anexos* da sessão não se sustenta —
`attachments` só existe no fluxo ao vivo (router state), então numa sessão
reaberta por link a aba ficaria sempre vazia.

## Decisões

- **D1 — Slugs:** `entregavel` ↔ `deliverable`, `arquivos` ↔ `files`.
- **D2 — URL canônica:** a sessão sem aba redireciona (replace) para
  `/entregavel`. Slug inválido cai no mesmo lugar.
- **D3 — Escopo da URL:** só a rota da sessão. Em `/canvas` (fluxo ao vivo) a
  aba segue em estado, sem URL — mexeria no fluxo de execução.
- **D4 — Conteúdo (do usuário):** segue a intenção já escrita no cabeçalho do
  `CanvasView`. **Entregável** = o artefato **final** (último step) com o
  markdown íntegro. **Arquivos** = a lista de todos os artefatos do processo;
  abrir um mostra o markdown dele.
- **D5 — Fluxo ao vivo intacto:** a divisão por aba vale só para a sessão
  **reaberta**. O `AiSquadRunCanvas` (execução ao vivo em `/canvas`) **não** é
  alterado — ele segue mostrando todos os steps.

## Requisitos

- **R1** — `/canvas/library/sessions/<id>` redireciona (replace) para
  `.../<id>/entregavel`.
- **R2** — Clicar em Arquivos navega para `.../<id>/arquivos`; clicar em
  Entregável volta para `.../<id>/entregavel`.
- **R3** — Abrir `.../arquivos` direto (link colado/F5) mantém **Arquivos**
  ativa — inclusive no caminho de busca por id, em que o efeito de reabertura
  chama `setHubTab("deliverable")`.
- **R4** — `/canvas` (sem id) segue idêntico: aba em estado, sem navegação.
- **R5** — Nenhuma regressão na busca por id (spec `library-session-route`) nem
  no fluxo ao vivo.
- **R6** — Em `/entregavel`, a sessão concluída mostra **só o artefato final**
  (markdown íntegro). Sem artefatos → estado vazio, nunca tela em branco.
- **R7** — Em `/arquivos`, a lista traz **um item por artefato** (rótulo +
  status); abrir um exibe o markdown dele. Artefato sem texto diz isso.
- **R8** — Carga/erro/`em andamento`/`erro da sessão` continuam antes da
  ramificação por aba: uma sessão que falhou não vira lista de arquivos vazia.

## Arquitetura da mudança

1. **`App.tsx`** — rota com a aba:
   ```tsx
   <Route path="canvas/library/sessions/:sessionId/:tab" element={<CanvasView />} />
   ```
   (a rota sem aba continua, para o redirect de R1.)

2. **`CanvasView.tsx`**:
   - mapa `HubTab ↔ slug` (os dois sentidos);
   - `const { sessionId, tab: routeTabSlug } = useParams()`;
   - a aba renderizada é **derivada** da URL na rota da sessão:
     ```tsx
     const activeHubTab = routeSessionId
       ? (HUB_TAB_BY_SLUG[routeTabSlug ?? ""] ?? "deliverable")
       : hubTab;
     ```
   - `onTabChange`: na rota da sessão navega para o slug; fora dela, `setHubTab`;
   - efeito de redirect para `/entregavel` quando falta slug (ou é inválido).

   **Por que derivar em vez de sincronizar estado:** o efeito de reabertura faz
   `setHubTab("deliverable")` sempre que a `session` muda. Num deep-link para
   `/arquivos`, a sessão chega pela busca por id **depois** do primeiro render —
   um `useEffect` de sincronia não re-rodaria (o slug não mudou) e a tela
   mostraria Entregável com a URL dizendo `/arquivos`. Derivar da URL elimina a
   corrida: os `setHubTab` internos passam a ser inócuos nessa rota. R3 é
   exatamente o teste desse risco.

3. **Testes** (`CanvasView.session-route.test.tsx`): R1 (redirect), R2 (clique
   navega), R3 (deep-link em `/arquivos` sobrevive à busca por id).

## Verificação

- `tsc --noEmit` limpo.
- Suíte `features/aira-squad` verde.
- Manual: abrir uma sessão cai em `/entregavel`; clicar em Arquivos muda a URL;
  colar `.../arquivos` abre com Arquivos ativa; `/canvas` intacto.
