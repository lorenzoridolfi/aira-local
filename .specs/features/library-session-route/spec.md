# Spec — Sessão endereçável por URL (/canvas/library/sessions/:id)

**Escopo:** Médio-Grande · **Status:** implementada (não commitada) · **Data:** 2026-07-22

## Problema

Na aba Sessões (`/canvas/library/sessions`), clicar num card hoje chama
`navigate("/canvas", { state })`: a sessão abre no `CanvasView`, mas **só via
router state**. Consequências:

- a URL não identifica a sessão (não dá para compartilhar nem favoritar);
- F5 só sobrevive pelo `sessionStorage` (mesma aba); numa aba nova, ou colando
  a URL, o canvas cai no `CanvasEmpty` — como se não houvesse sessão.

Queremos que o clique leve para `/canvas/library/sessions/<id>` e que essa URL
seja a fonte de verdade da sessão aberta.

## Decisões (do usuário)

- **D1 — O que renderiza:** a rota carrega o **`CanvasView`** da sessão (a tela
  de reabertura de hoje — `ReopenedSessionCanvas`), em tela cheia. Não é um
  detalhe dentro do shell da biblioteca.
- **D2 — URL é fonte de verdade:** entrar direto/atualizar em
  `/canvas/library/sessions/<id>` **carrega a sessão pelo id**. Como não existe
  `GET /squad/sessions/{id}`, os metadados saem de `GET /squad/sessions`
  (lista) achando o id; o entregável segue por
  `GET /squad/sessions/{id}/deliverable` (fluxo atual).

## Requisitos

- **R1** — Clicar num card em `/canvas/library/sessions` navega para
  `/canvas/library/sessions/<id>` (teclado inclusive: Enter/Espaço).
- **R2** — Essa rota renderiza o `CanvasView` com a sessão reaberta — mesma tela
  de hoje, ramificada por status (concluída / em andamento / erro).
- **R3** — O clique continua levando os metadados no router state: com estado
  válido para aquele id, **não há busca extra** (mesma latência de hoje).
- **R4** — Sem estado (link colado, aba nova, F5): busca a sessão pelo id via
  `listSquadSessions` e monta a tela. A URL vence o `sessionStorage` — se o
  armazenado for de outra sessão, o id da URL prevalece.
- **R5** — Id inexistente na lista → estado de "sessão não encontrada" com ação
  de voltar para as sessões. **Nunca** cai no canvas vazio silencioso.
- **R6** — Falha de rede na busca → estado de erro com "Tentar novamente"
  (mesma regra dura da aba: erro nunca vira "não existe").
- **R7** — `/canvas` (sem id) segue idêntico: triagem, handoff e fluxo ao vivo
  intactos. O fluxo novo (prompt/handoff) continua tendo precedência.

## Arquitetura da mudança

1. **`App.tsx`** — rota nova, mesmo `CanvasView`:
   ```tsx
   <Route path="canvas/library/sessions/:sessionId" element={<CanvasView />} />
   ```
   Declarada **depois** de `canvas/library/sessions` (a lista), que segue no
   `LibraryView`.

2. **`library/AiSquadSessions.tsx`** — `openSession` troca o destino:
   `navigate('/canvas/library/sessions/${id}', { state })`. O `state`
   (`HubSessionOpen`) permanece — é ele que satisfaz R3.

3. **`CanvasView.tsx`** — a URL entra como fonte de verdade:
   - `const { sessionId: routeSessionId } = useParams()`.
   - `session` deixa de ser congelado no mount: `useState` ganha o setter
     (`setSession`) — o efeito de reabertura já depende de `[session, …]`, então
     ele **reage sozinho** quando a sessão buscada chega. Atualizar o comentário
     que afirma "referência estável do mount".
   - efeito novo (só com `AI_SQUAD_ENABLED`): se há `routeSessionId` e
     `session.squadSessionId !== routeSessionId` → `listSquadSessions`, acha o
     id, `setSession({...})`. Estados `sessionLookupLoading` /
     `sessionLookupError` / não-encontrada.
   - render: no canvas, **antes** do ramo `reopen`, os estados de carga /
     não-encontrada / erro da busca por id (R5, R6).

4. **Testes**:
   - `AiSquadSessions.reopen.test.tsx`: o clique agora navega para
     `/canvas/library/sessions/<id>` (rota da sonda muda; o `state` continua
     sendo asseverado — R1 + R3).
   - novo: deep-link sem estado carrega pelo id (R4); id inexistente mostra
     "não encontrada" (R5).

Sem mudança de backend — só os 2 endpoints que já existem.

## Riscos

- `CanvasView` é grande (~850 linhas) e concentra triagem, fluxo ao vivo e
  reabertura. O efeito de reabertura tem `exhaustive-deps` desligado apoiado na
  premissa de que `session` é estável; tornar `session` mutável **muda** essa
  premissa. Mitigação: o guard `session.squadSessionId !== routeSessionId` faz o
  `setSession` acontecer no máximo uma vez por id, e R7 tem teste.

## Verificação

- `tsc --noEmit` limpo.
- Suíte `features/aira-squad` verde (inclui os testes de canvas/triagem — R7).
- Manual: clicar num card leva à URL com id; F5 nela recarrega a sessão; colar
  a URL numa aba nova funciona; id inventado mostra "não encontrada"; `/canvas`
  puro segue abrindo a triagem.
