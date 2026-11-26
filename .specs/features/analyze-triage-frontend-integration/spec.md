# Spec — Integração da triagem real (`/squad/sessions/analyze`) no front (CanvasView → TriageView → acionar squad)

**Escopo:** Large (multi-componente: novo cliente HTTP/SSE, TriageView, CanvasView, flag/env, gate HITL, testes)
**Status:** Draft — aguardando aprovação para tasks/execução
**Data:** 2026-07-17
**Fonte da verdade:** análise direta do código-fonte (backend `apps/api-ai-squad`, front `apps/web`). Nenhum documento foi usado como base.

---

## Contexto (fatos do código)

O `apps/api-ai-squad` (`:5803`, exposto pelo gateway sob `/squad`) hospeda o motor LangGraph e
expõe o ciclo de vida de uma sessão de squad. **Todos os endpoints de escrita respondem SSE**
(`text/event-stream`); só o entregável é JSON. Sem auth/CORS no serviço (o gateway cuida na borda).

Contrato (lido em `src/adapters/http/routes/*` e `src/adapters/http/schemas.py`):

| Endpoint | Body | Resposta | Papel |
|---|---|---|---|
| `POST /squad/sessions/analyze` | `{challenge}` | SSE: `meta{session_id}` → `stage*` → `result{steps, analysis}` | **Triagem.** Cunha o `session_id`. `analysis` = `{selected:{team,name}}` (1 time) **ou** `{prompt, options:[{team,reason}]}` (0 ou 2+). |
| `POST /squad/sessions/{id}/select-squad` | `{team}` | SSE: `meta` → `stage*` → `result{selected:{team,name}}` | Confirma o time. **Cosmético/stateless** — não persiste nada. |
| `POST /squad/sessions/{id}/plan` | `{team, challenge}` | SSE: `meta` → `stage*` → `update{node}*` → (`interrupt{...}` \| `complete{total_cost}`) \| `error{message}` | **Inicia E streama** a execução real. Termina no 1º gate (`interrupt`) ou no fim (`complete`). |
| `POST /squad/sessions/{id}/resume` | `{answer}` | SSE: `meta` → `update{node}*` → (`interrupt` \| `complete`) \| `error` | Retoma após um gate HITL. Um gate = `plan`→`interrupt`→`resume`→(`interrupt`\|`complete`). |
| `GET /squad/sessions/{id}/deliverable` | — | JSON `Roteiro`: `{session_id, steps:[{id,description,status:"done"}]}` | Lista os artefatos `.md` gerados (só nomes/status). |

Formato do gate (`interrupt`): HITL = `{prompt:str, kind:"confirm"|"question", choices:list[str]|null, allow_rework:bool}`;
orçamento = `{reason, spent}`. `session_id` propaga por **path** em select/plan/resume/deliverable
(reutilizando o id cunhado no analyze) e o cliente **re-carrega `team` e `challenge`** no `plan`
(o servidor não guarda estado entre chamadas; continuidade = path + checkpoint LangGraph em disco).

**Diferenças do que o front já tem** (`apps/web/src/features/aira-squad/lib/squad-engine.ts`, hoje
apontando ao protótipo `:5810`): aquele usa `EventSource` (GET) com eventos `phase/token/gate/ended`
e entregável HTML/estruturado rico; **este** é POST-SSE com `update/interrupt/complete` e entregável
mínimo (lista de nomes). Não há re-attach de stream nem list/detail de sessão.

**Fluxo atual do front** (`CanvasView.tsx` idle → botão enviar → `handleSend`):
- `CREW_ENGINE_ENABLED` on → `startSquadSession` (protótipo `:5810`, sessão completa);
- senão → `navigate("/canvas/triage")`, e a `TriageView` roda triagem **100% mockada** (`useTriageAgent`).

---

## Objetivo

Ao clicar em **enviar a descrição do desafio no `CanvasView`**, disparar a triagem **real**
(`/squad/sessions/analyze`) do `api-ai-squad`, exibi-la e resolvê-la na **`TriageView`** existente
e, confirmado/escolhido o time, **acionar a execução do squad** (`plan`/`resume`/`deliverable`) no
`CanvasView`. Tudo atrás de uma flag dev dedicada, apontando direto ao `:5803`, **sem** remover ou
alterar o comportamento mock/protótipo atual.

---

## Decisões do usuário (discuss)

1. **Destino do resultado:** na `TriageView` existente (o `CanvasView` navega pra lá; a TriageView passa a chamar o analyze real).
2. **Escopo pós-triagem:** triagem **+ acionar squad** (encadeia a execução da sessão real após decidir o time).
3. **Ativação/URL:** atrás de flag (`VITE_AI_SQUAD=1`, dev-only) + `VITE_AI_SQUAD_URL` (default `http://localhost:5803`), **sem auth** (fala direto ao serviço, espelhando o padrão `CREW_ENGINE_*`).

---

## Requisitos Funcionais

### FR-1 — Config: flag + URL + cliente
- **AISQ-01** — `env.ts` expõe `AI_SQUAD_URL` (de `VITE_AI_SQUAD_URL`, default `http://localhost:5803`) e `AI_SQUAD_ENABLED` (`IS_DEV && VITE_AI_SQUAD==='1'`), espelhando `CREW_ENGINE_*`. `.env.example` documenta ambas.
- **AISQ-02** — Novo módulo cliente `lib/ai-squad-engine.ts` com: `analyzeSquad(challenge, handlers)`, `selectSquad(sessionId, team, handlers?)`, `planSquad(sessionId, {team, challenge}, handlers)`, `resumeSquad(sessionId, answer, handlers)`, `getSquadDeliverable(sessionId)`. Consome POST-SSE via `fetch` + `ReadableStream` (o `EventSource` não faz POST), reusando o parser SSE já existente no app (padrão `streamSSE` de `synthetic-users/services/personas-sse.ts`). Tipos espelham o contrato (`AnalyzeResult`, `AnalyzeAnalysis`, `SquadUpdate`, `SquadInterrupt`, `SquadComplete`, `SquadDeliverable`).

### FR-2 — Disparo no CanvasView (idle)
- **AISQ-03** — Em `handleSend` (stage `idle`), quando `AI_SQUAD_ENABLED`, o clique de enviar navega para `/canvas/triage` com `{ prompt }` (mesmo handoff de hoje), sinalizando modo real. Precedência de flags: definir e documentar (proposta: `AI_SQUAD_ENABLED` tem precedência sobre `CREW_ENGINE_ENABLED`; ver design). Com a flag off, o comportamento atual é idêntico (mock/protótipo).

### FR-3 — Triagem real na TriageView
- **AISQ-04** — Com `AI_SQUAD_ENABLED`, a `TriageView` **não** roda o `useTriageAgent` mock; ela chama `analyzeSquad(prompt)` e consome o SSE: os eventos `stage` alimentam a timeline de raciocínio ("Análise do desafio"), e o `session_id` do `meta` é retido para o handoff.
- **AISQ-05** — `result.analysis.selected` (1 time): a view mostra o time sugerido (nome amigável do `selected.name`) e habilita **Acionar squad**.
- **AISQ-06** — `result.analysis.options` (0/2+): a view lista as opções (`team` + `reason`) com um seletor; o usuário escolhe um time antes de acionar (o guardrail nunca auto-escolhe). Um novo envio pela promptBar re-dispara o analyze.
- **AISQ-07** — Erro/queda do stream do analyze: estado de erro com retry (reusa o padrão de erro já existente na TriageView), sem travar a UI.

### FR-4 — Handoff para acionar o squad
- **AISQ-08** — Ao acionar/confirmar o time, a TriageView faz o handoff para `/canvas` via router state `{ aiSquad: { sessionId, team, challenge } }` (o `plan` só pode ser chamado uma vez, por quem consome o stream — logo o handoff acontece **antes** do `plan`). Chamar `selectSquad` é opcional (cosmético) e **não** é pré-requisito do `plan`; decisão registrada no design.

### FR-5 — Execução real no CanvasView
- **AISQ-09** — Recebendo `{ aiSquad }` no router state (e `AI_SQUAD_ENABLED`), o `CanvasView` chama `planSquad(sessionId, {team, challenge})` e consome o stream: cada `update{node}` vira um passo/fase visível no canvas; o canvas entra em `working`.
- **AISQ-10** — `interrupt` (gate HITL): o CanvasView pausa e mostra um card de confirmação com `prompt`, `kind` e `choices`; a resposta do usuário chama `resumeSquad(sessionId, answer)` e o stream segue pelos mesmos handlers até o próximo gate ou `complete`.
- **AISQ-11** — `complete`: a sessão encerra (`delivered`); o CanvasView busca `getSquadDeliverable(sessionId)` e renderiza a **lista de artefatos** (entregável mínimo). Degradação explícita: sem readout HTML/estruturado, a UI mostra os nomes/status dos artefatos (não o entregável rico do protótipo).
- **AISQ-12** — `error`/queda do stream do plan/resume: destrava a UI, mostra o erro e não deixa spinner preso (espelha o tratamento `onError` atual).

### FR-6 — Coexistência e guardas
- **AISQ-13** — Guard de StrictMode (dev roda effects 2×): `plan` e `analyze` disparam uma única vez por (sessionId/desafio), espelhando o `startKeyRef` atual. O caminho mock e o caminho protótipo (`CREW_ENGINE_*`) permanecem intactos quando `AI_SQUAD_ENABLED` está off.

---

## Edge Cases
- Envio com desafio vazio → não dispara (guard atual `if (!prompt) return`).
- `options` com lista vazia (nenhum time) → o backend devolve o catálogo completo em options; a UI trata como "escolha um time" normal.
- Gate `interrupt` do tipo orçamento (`{reason, spent}`) → tratado como gate genérico exibindo `reason` (sem `choices`).
- `deliverable` 404 (sessão sem `artifacts/`) → UI mostra "sem entregável ainda", sem quebrar.
- Novo envio no meio de uma triagem → re-dispara analyze (reinicia a decisão), sem sessão órfã (nada foi acionado ainda).
- Serviço fora do ar (`:5803`) → erro de rede tratado em analyze/plan com mensagem clara ("o api-ai-squad está rodando em localhost:5803?").

## Fora de Escopo
- Remover/alterar o fluxo mock ou o fluxo protótipo (`CREW_ENGINE_*`), a `squad-engine.ts` ou o `:5810`.
- Auth/JWT/CSRF na chamada ao `:5803` (flag dev fala direto ao serviço; via gateway fica para depois).
- Renderizar entregável rico (HTML/estruturado) — o `api-ai-squad` não expõe isso hoje (só nomes de artefatos).
- Histórico/list/detail de sessões do `api-ai-squad` (não há endpoints).
- Mapear os slugs do catálogo (`inovacao`/`dados`/`growth`) para `MOCK_SQUADS`/`MOCK_EXPERTS`: no modo real a UI é dirigida pelo payload do analyze, não pelos mocks.
- Deploy/produção via gateway (`${VITE_API_URL}/squad`) — a flag mira o serviço local.

---

## Requirement Traceability

| ID | Requisito | Fase | Status |
|---|---|---|---|
| AISQ-01 | env: flag + URL + .env.example | Execute | Implemented (typecheck/build ✓) |
| AISQ-02 | cliente `ai-squad-engine.ts` (POST-SSE) | Execute | Verified (9 testes unit ✓) |
| AISQ-03 | CanvasView idle → navega p/ triage (modo real) | Execute | Implemented (UAT pendente) |
| AISQ-04 | TriageView consome analyze SSE | Execute | Implemented (UAT pendente) |
| AISQ-05 | decisão `selected` → time sugerido | Execute | Implemented (UAT pendente) |
| AISQ-06 | decisão `options` → seletor | Execute | Implemented (UAT pendente) |
| AISQ-07 | erro/retry do analyze | Execute | Implemented (UAT pendente) |
| AISQ-08 | handoff `{sessionId,team,challenge}` p/ canvas | Execute | Implemented (UAT pendente) |
| AISQ-09 | CanvasView chama plan + streama `update` | Execute | Implemented (UAT pendente) |
| AISQ-10 | gate `interrupt` → resume | Execute | Implemented (UAT pendente) |
| AISQ-11 | `complete` → deliverable (lista) | Execute | Implemented (UAT pendente) |
| AISQ-12 | erro/queda do plan/resume | Execute | Implemented (UAT pendente) |
| AISQ-13 | guards StrictMode + coexistência | Execute | Implemented (UAT pendente) |

**Status values:** Pending → Implementing → Implemented → Verified
**Nota UAT (T9):** a UAT ponta-a-ponta exige o `api-ai-squad` no ar; ele **não sobe neste ambiente**
(o `CREW_CONTENT` é um corpus externo ausente do repo e o `analyze` exige LLM Azure sem VPN). Gates de
código (typecheck, build, 116/116 em `aira-squad`) verdes; falta a validação em runtime com o backend.

---

## Critérios de Aceite
1. Com `VITE_AI_SQUAD=1` e o `:5803` no ar, enviar um desafio no CanvasView leva à TriageView que mostra o raciocínio da triagem real e a decisão (time único ou opções).
2. Escolhido/confirmado o time, o CanvasView aciona a sessão (`plan`), mostra o progresso por `update`, pausa e retoma nos gates (`interrupt`/`resume`) e, no `complete`, lista os artefatos do `deliverable`.
3. Erros (serviço fora, stream caído, gate de orçamento, deliverable 404) são tratados sem travar a UI.
4. Com a flag off, o comportamento mock/protótipo é byte-a-byte o de hoje.
5. `pnpm --filter web test` e `pnpm --filter web build`/tsc verdes; testes novos do cliente `ai-squad-engine.ts` (SSE parse + decisão) passam.
