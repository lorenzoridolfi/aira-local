# Spec — Abrir a sessão do histórico e apresentar o entregável

**Rota alvo:** `/canvas/library?tab=activity` (aba **Sessões**) do `apps/web`.
**Feature:** clicar num card de sessão abre a **tela do entregável** (`/canvas`) daquela sessão.

## Contexto (o gap real)

Hoje o clique **não faz nada** — é intencional:

- `library/AiSquadSessions.tsx:74-77` — o `AiSquadSessionCard` é `cursor-default` e **sem `onClick`** ("reabrir a sessão no canvas ainda não existe no modo AI_SQUAD").
- `CanvasView.tsx:61` — o campo `HubSession.squadSessionId` existe como **andaime** ("Sessão do motor real aberta pelo histórico"), mas **nenhum efeito o consome**. Só influencia `hasSessionData` (`CanvasView.tsx:72`).

A "tela do entregável" **já existe**: é o `/canvas` (`CanvasView` → `AiSquadRunCanvas`, `CanvasView.tsx:494-569`), que sabe renderizar `deliverable` com `running=false`, incluindo empty state. O endpoint `GET /squad/sessions/{id}/deliverable` (`getSquadDeliverable`, `ai-squad-engine.ts:454`) já devolve os artefatos persistidos (404 se não for do dono; 503 sem persistência).

**Faltam duas pontas:** (1) o card ganhar `onClick`; (2) o `CanvasView` reidratar a partir de `squadSessionId`.

### Dados disponíveis por sessão

`SquadSessionSummary` (`ai-squad-engine.ts:131-137`): `{ id, title, team, status, createdAt }`.
- `team` = **slug** do time (o backend serializa `team_slug`, apesar do comentário — `sessions.py:74`).
- `status` ∈ `running | awaiting_input | error | complete | …`.
- **Não traz `challenge`** — embora o `SessionORM` tenha a coluna (`models.py:69`). Necessário para o "reprocessar" repreencher a triagem.

## Requisitos

### FR-1 — Cards de sessão clicáveis
Todo `AiSquadSessionCard` fica clicável (`cursor-pointer`, hover, acessível por teclado). O clique navega para `/canvas` com router state:
`{ squadSessionId: id, sessionTitle: title, sessionTeam: team, sessionStatus: status, challenge? }`.
Reusa o andaime `HubSession.squadSessionId` já previsto.

### FR-2 — Reidratação no CanvasView
Um efeito dedicado, sob `AI_SQUAD_ENABLED`, dispara quando há `squadSessionId` no state (e não há `prompt`/`aiSquad` de handoff). Guard de StrictMode (espelha `aiStartKeyRef`, `CanvasView.tsx:226/345`) para não disparar 2×. Ativa `aiActive` e ajusta o header (`sessionName = sessionTitle`).

### FR-3 — Estado por status da sessão *(decisão do usuário: Opção 1)*
- **Concluída (`complete`)** → busca `getSquadDeliverable(id)`; enquanto carrega, estado de carga; em erro de fetch, card de erro com "Tentar novamente"; ao chegar, mostra o **entregável** (o `AiSquadRunCanvas` atual já cobre steps>0 e o empty "sem artefatos").
- **Em andamento (`running` / `awaiting_input`)** → **não** busca entregável; mostra mensagem clara: "Esta sessão ainda está em andamento. O entregável aparece aqui quando o squad concluir." (a reabertura não re-anexa o stream ao vivo — o `plan` é stream único não re-anexável).
- **Erro (`error`)** → mostra "Algo deu errado ao gerar esta sessão." + ação **Reprocessar**.

### FR-4 — Reprocessar (sessão em erro)
O botão **Reprocessar** leva à triagem (`/canvas/triage`) **com o desafio original preenchido** (`state: { prompt: challenge }`) — reusa o fluxo provado (triagem → nova sessão → plan), sem re-executar um `sessionId` obsoleto.
Degradação: se `challenge` não veio (backend antigo — ver FR-6), o botão abre a triagem **vazia** (ou fica desabilitado com dica). O front nunca assume presença.

### FR-5 — Título da sessão no header
`CanvasHeader.sessionName` reflete o `sessionTitle` da sessão reaberta (não "Nova sessão").

### FR-6 — Backend: expor `challenge` no summary *(aditivo, opcional p/ MVP)*
`SessionSummaryResponse` (`sessions.py:32-44`) ganha `challenge: str`, preenchido de `item.challenge`. `SquadSessionSummary` (front) ganha `challenge?: string`.
- **Aditivo e retrocompatível.** ⚠ `dev` roda imagem antiga (memória `api-ai-squad-dev-deploy-gap`) — sem rebuild o campo não chega; por isso o front (FR-4) **degrada** sem ele.

### NFR
- **`apps/web` sem `strictNullChecks`** — todo acesso a `status`/`title`/`challenge` é defensivo (memória `web-sem-strict-null-checks`).
- **Falha nunca vira vazio** — herda a regra dura da lista (`AiSquadSessions.tsx` cabeçalho); erro de fetch do entregável mostra retry, não "sessão vazia".
- Rotas só via gateway com Bearer (já garantido pelo engine).

## Não faz parte
- Re-anexar / retomar o stream ao vivo de uma sessão em andamento.
- Re-executar `plan` sobre o mesmo `sessionId` (reprocessar cria sessão nova via triagem).
- Readout estruturado (`DeliverableReadout`/`DeliveryCanvas` — não usados no fluxo real).

## Plano de tarefas

- **T1 — Card clicável** · `library/AiSquadSessions.tsx`
  `useNavigate`; `AiSquadSessionCard` recebe `onOpen`; `onClick` + `cursor-pointer` + `role`/`tabIndex`/`onKeyDown` (Enter/Espaço). Navega com o state do FR-1.
  *Done:* clicar/Enter navega para `/canvas` com `squadSessionId` e metadados.

- **T2 — Tipos do handoff** · `CanvasView.tsx` (`HubSession`) + reuso
  Estende `HubSession` com `sessionTitle?`, `sessionTeam?`, `sessionStatus?`, `challenge?`. `hasSessionData` já cobre `squadSessionId`.
  *Done:* tipos compilam; state lido no mount.

- **T3 — Efeito de reidratação** · `CanvasView.tsx`
  Novo `useEffect([squadSessionId])` sob `AI_SQUAD_ENABLED`, guard StrictMode, cleanup que aborta/zera. Deriva o estado por `sessionStatus` (FR-3). Para `complete`, chama `getSquadDeliverable` com loading/erro-de-fetch. Seta `aiActive`, `stage`, `sessionName`.
  *Done:* abrir uma sessão concluída mostra o entregável; em andamento/erro mostram as mensagens certas.

- **T4 — Estados visuais de reabertura** · `CanvasView.tsx` (`AiSquadRunCanvas` ou wrapper)
  Renderiza: carga do entregável; "em andamento"; "erro + Reprocessar". Minimiza churn no `AiSquadRunCanvas` (prop opcional `notice`/`reopenState` ou branch no canvas area).
  *Done:* os três estados renderizam sem quebrar o fluxo ao vivo existente.

- **T5 — Reprocessar** · `CanvasView.tsx`
  Botão do estado de erro → `navigate("/canvas/triage", { state: { prompt: challenge } })`; degrada sem `challenge`.
  *Done:* reprocessar abre a triagem (com desafio quando houver).

- **T6 — Backend `challenge` no summary** *(opcional)* · `api-ai-squad/.../routes/sessions.py` + `ai-squad-engine.ts`
  Add `challenge` ao response e ao tipo TS (opcional). Teste do contrato.
  *Done:* `GET /squad/sessions` inclui `challenge`; front lê quando presente.

- **T7 — Testes** · `AiSquadSessions.test`/novo + `CanvasView`/`AiSquadRunCanvas.test.tsx`
  (a) clique navega com o state certo; (b) reabrir concluída busca e mostra o entregável; (c) em andamento e erro mostram as mensagens; (d) reprocessar navega para triagem.
  *Gate:* suíte vitest do `apps/web` verde nos arquivos tocados.

## Rastreabilidade
FR-1→T1 · FR-2→T2,T3 · FR-3→T3,T4 · FR-4→T5 · FR-5→T3 · FR-6→T6 · NFR→T3,T4,T7
