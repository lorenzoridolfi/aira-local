# Pausar a sessão em execução (v4) — Design

**Spec**: `.specs/features/api-ai-squad-v4-pausar-sessao/spec.md`
**Status**: Draft · 2026-11-03 (rev. 2026-11-16: D-5..D-8 — Cancelar final, migration v4_0019, botão "Cancelar")

---

## Achados do código que mudam a spec

1. **A sala não tem Interromper hoje.** O `StopSessionButton` (`apps/web/.../components/StopSessionButton.tsx`, de 27/10, com teste próprio) **nunca foi montado**: `git grep StopSessionButton` só acha o arquivo e o teste dele. O Interromper existe só na aba Atividades da biblioteca (`library/SquadSessionsActivity.tsx:634`). Para cumprir D-3 ("os dois botões"), esta entrega **monta o Interromper na sala** junto com o Pausar (PAU-01 ajustado).
2. **"Retomar à frente de todas" tem a mesma brecha do gate.** A vaga do cliente é "sem run `RUNNING`/`WAITING_HUMAN`" e a fila anda por `created_at` (`persistence/lease.py:_takeable`). Uma pausada que volta como `QUEUED` concorre com as `QUEUED` do cliente pela idade. Ela vence todas que entraram na fila depois dela, ou seja, o caso normal, porque ela era a cabeça da fila quando começou. Só perde para um **rerun** de uma sessão mais antiga que entrou na fila durante a pausa. O gate (`WAITING_HUMAN → QUEUED`) já se comporta assim hoje. A AD-3 fecha a brecha no caso comum, e PAU-11 foi reescrito para dizer exatamente isso.

---

## Architecture Overview

Um status novo, **`PAUSED`**, não terminal e "em andamento", como o `WAITING_HUMAN`. Pausar é **só marcar**: o worker já relê o run antes de cada chamada à LLM e descarta o resultado em voo quando o run não está `RUNNING`. Sem `RUNNING`, ele sai do laço e solta o lease, e é isso que confirma a pausa.

```mermaid
stateDiagram-v2
    RUNNING --> PAUSED: POST /pause (lease mantido)
    PAUSED --> PAUSED: worker vê PAUSED, descarta a chamada, solta o lease (= "pausada")
    PAUSED --> RUNNING: DELETE /pause com lease ainda vivo (worker não parou)
    PAUSED --> QUEUED: DELETE /pause sem lease (worker já parou)
    QUEUED --> RUNNING: claim (a vaga do cliente era dela)
    PAUSED --> CANCELLED: POST /cancel (libera a vaga)
```

```mermaid
sequenceDiagram
    participant W as Web (sala)
    participant A as API v4
    participant DB as orch_run
    participant K as Worker
    W->>A: POST /squad/v1/session/{id}/pause
    A->>DB: RUNNING→PAUSED (lease_owner mantido, version+1)
    A-->>W: 200 {status: "pausing"}
    Note over K: chamada à LLM em voo
    K->>DB: _reload: status ≠ RUNNING → descarta, step fica RUNNING
    K->>DB: lease.release → lease_owner = NULL (status segue PAUSED)
    A-->>W: SSE pause {status: "paused"}
    W->>A: DELETE /squad/v1/session/{id}/pause
    A->>DB: PAUSED→QUEUED + notify workers
    K->>DB: claim (cabeça da fila do cliente) → RUNNING, refaz o step RUNNING
    A-->>W: SSE pause {status: "running"} + progress de sempre
```

---

## Decisões de arquitetura

| # | Decisão | Por quê |
|---|---|---|
| AD-1 | `PAUSED` é um `RunStatus` novo, **não terminal**, e entra no conjunto "em andamento" (`ACTIVE_STATUSES`, índice da vaga, `_IN_PROGRESS` do lease, contagem "à frente"). | D-2: segura a vaga. Não terminal porque `Run` bloqueia toda mutação em status terminal, e `CANCELLED` + `/rerun` já é o caminho "encerrar e voltar ao fim". |
| AD-2 | **Pausar NÃO limpa o lease.** Quem limpa é o `lease.release` do worker quando ele sai do laço. O `release` atual já faz isso: `status` só volta a `QUEUED` se estiver `RUNNING`, então `PAUSED` fica. A sala lê `PAUSED + lease_owner` como "pausando…" e `PAUSED` sem lease como "pausada". | Se a pausa limpasse o lease, um Retomar rápido poderia pôr um worker novo para rodar enquanto o antigo ainda termina a chamada dele. Seriam dois workers no mesmo run. Mantendo o dono, só existe um worker por vez. |
| AD-3 | **Retomar** (`unpause`): com lease vivo (`lease_owner` e `lease_expires_at > now`) → `RUNNING`, e o worker que ainda não parou simplesmente continua, sem perder a chamada. Sem lease → `QUEUED` + `WorkNotifier`. A vaga estava presa por ela, então ela é a cabeça da fila do cliente, salvo um rerun mais antigo (achado 2). | Pausar e retomar logo em seguida não custa nada. A pausa já confirmada volta pelo caminho de sempre (claim), sem atalho que ignore a fila. |
| AD-4 | A etapa em voo **não fecha**: `_close_dangling` (`run_engine.py:479`) e `_close_if_terminal` (`phases/steps.py:575`) só fecham quando o run é terminal. Como `PAUSED` não é, o step fica `RUNNING` e o próximo worker o refaz, como já acontece na recuperação de lease. | PAU-04/12 sem código novo no motor, só com testes que travam esse comportamento. |
| AD-5 | Rotas: `POST /squad/v1/session/{id}/pause` e `DELETE /squad/v1/session/{id}/pause`. | O verbo de retomar não pode se chamar `resume` (o front já usa esse nome para responder ao gate) nem `rerun` (que é o de sessão terminal). A pausa como recurso dá nome sem ambiguidade. O gateway repassa `/squad/v1/session/*` com JWT (`auth.helpers.ts:154` só trata o stream sem JWT), então **não muda**. |
| AD-6 | Stream: um frame novo, **`pause`**, com `{status: "pausing" \| "paused" \| "running"}`, emitido quando o estado de pausa muda. Ao retomar, vai `running` uma vez, como o `queue` faz ao sair da fila. O plano **não** ganha status de fase novo: a fase em curso continua `running` no plano, e a sala desenha a faixa "Pausada". | Quem não escuta `pause` não quebra. A fase não terminou, então chamá-la de outra coisa no plano mentiria no histórico. |
| AD-7 | Vocabulário do front: `SessionStatus.PAUSED = "paused"` no resumo e no detalhe. O detalhe ganha `pausing: bool` (PAUSED com lease). | A sala reabre no estado certo (PAU-15) e a biblioteca mostra o selo (PAU-16). |
| AD-8 | Chat na pausa: **sem mudança no backend.** `session_chat` já responde em `full_context` (as fases fechadas) quando o run não está `COMPLETED`. Só o `composerStateFor` abre o campo. | PAU-19/20 já estão garantidos. Uma tarefa trava com teste que o `/chat` funciona com o run `PAUSED`. |
| AD-9 | `/cancel` de uma `PAUSED` libera a vaga: `PAUSED` entra em `_FREES_THE_QUEUE` (`cancel_run.py:34`). | PAU-14. |
| AD-10 | **Cancelar é final (D-5):** `RERUNNABLE_STATUSES = {FAILED}` (`domain/run.py:49`); `NOT_RERUNNABLE` passa a "sessão não está com erro" e a cancelada recebe 409 "sessão cancelada não pode ser retomada". Nada muda no `/cancel` em si. Front: `canRerun` só para `error` (`SquadSessionsActivity.tsx:874`). | Sem isso, Pausar e Cancelar fariam a mesma coisa. Uma regra no domínio vale para a rota, o e2e e qualquer cliente. |
| AD-11 | Rótulos do `StopSessionButton`: "Interromper" → **"Cancelar"**; diálogo "Cancelar esta sessão?" com o aviso de que não dá para retomar; ação "Cancelar sessão" / "Voltar". Selo da biblioteca `interrupted` → "Cancelada". | D-8: o pedido fala em "cancelar". O valor `interrupted` do contrato fica (o front inteiro e a v2 legada leem esse nome). |

---

## Code Reuse Analysis

| O quê | Onde | Como |
|---|---|---|
| Laço de retry contra a gravação do motor | `use_cases/cancel_run.py` (`MAX_ATTEMPTS`, `ConcurrentModificationError`) | Copiar o padrão em `pause_run.py` (PAU-09). |
| Posse/tenant e scopes | `use_cases/_common.py` (`load_owned_run`, `RUNS_WRITE`, `notify_quietly`) | Igual ao cancel (PAU-08). |
| Parada no próximo ponto seguro | `run_engine.py:_loop/_reload`, `phases/steps.py:_running/_stopped`, `phases/service.py:349,1174` | Reaproveitado sem mudança (AD-4). Só testes. |
| Liberação do lease sem mexer no status | `persistence/lease.py:release` | Reaproveitado. Só entra `PAUSED` em `_IN_PROGRESS`. |
| Publicação de evento que acorda o stream | `RunEventPublisher`, `RunEventType` | Novos `RUN_PAUSED`, `RUN_UNPAUSED`. |
| Frame que avisa troca de estado | `FrameTracker._queue_frames` | Mesmo molde para `_pause_frames`. |
| Botão com confirmação | `components/StopSessionButton.tsx` | Montado pela primeira vez (Interromper na sala). |
| Cliente HTTP da sessão | `lib/squad-engine.ts:cancelSquadSession` | Molde de `pauseSquadSession` e `unpauseSquadSession`. |
| Estado do composer | `lib/chat-composer.ts:composerStateFor` | Entrada nova, `paused`. |
| Selo da biblioteca | `library/SquadSessionsActivity.tsx:368-400` | Novo ramo `paused`. |

---

## Components

### Backend (`apps/api-ai-squad`)

**`domain/run.py`**
- `RunStatus.PAUSED = "PAUSED"`, e `ACTIVE_STATUSES` passa a incluir `PAUSED`.
- `Run.pause(*, now)`: `RUNNING → PAUSED`. Mantém `lease_owner`/`lease_expires_at` (AD-2).
- `Run.unpause(*, now) -> RunStatus`: `PAUSED → RUNNING` se `lease_owner` existe e `lease_expires_at > now`. Senão, `PAUSED → QUEUED` e limpa o lease (AD-3). Devolve o novo status.
- `Run.is_pausing` (property): `status is PAUSED and lease_owner is not None`.
- `cancel` já aceita qualquer status não terminal, então nada muda.

**`domain/session_summary.py`**: `SessionStatus.PAUSED = "paused"` e o mapeamento `RunStatus.PAUSED → PAUSED`.

**`domain/session_stream.py`**
- `SessionSnapshot.pause: Literal["pausing","paused"] | None` (derivado do run).
- `SessionDetail.pausing: bool`.
- `FrameTracker._pause_frames`: emite `pause` quando o estado muda (`pausing`/`paused`) e `{status:"running"}` uma vez ao sair da pausa. Se a pausa termina em `ended` (interrompida), não emite o `running`.
- `_phase_status`: `PAUSED` não é terminal, então a fase atual segue `RUNNING`. Isso já sai da regra atual, e um teste trava.

**`application/use_cases/pause_run.py`** (novo)
- `PauseRunUseCase.execute(run_id, principal) -> Run`: scope `RUNS_WRITE`, `load_owned_run`, já `PAUSED` → devolve sem gravar (idempotente), `pause()`, `save(owner=None)`, retry ×3, publica `RUN_PAUSED`.
- `UnpauseRunUseCase.execute(run_id, principal) -> Run`: `unpause()`, `save`, retry ×3. Se virou `QUEUED`, chama `notify_quietly`. Publica `RUN_UNPAUSED`.
- Status inválido → `InvalidTransitionError`, que o router já traduz para 409. O motivo em português vai na mensagem, como `NOT_AWAITING` em `session_actions.py`.

**`application/use_cases/cancel_run.py`**: `PAUSED` entra em `_FREES_THE_QUEUE`.

**`application/ports/outbound/messaging.py`**: `RunEventType.RUN_PAUSED = "run.paused"` e `RUN_UNPAUSED = "run.unpaused"`.

**`interfaces/http/compat_session_run_router.py`**: `PAUSE_PATH = PATH + "/{session_id}/pause"`. `POST` → `{session_id, status: "pausing"|"paused"}`. `DELETE` → `{session_id, status: "running"|"queued", queue_position}`. O detalhe ganha `pausing` no corpo (`_detail_body`).

**Wiring**: `Orchestration` facade/container ganha `pause_run` e `unpause_run`, como o `cancel_run`.

**`infrastructure/persistence/`**: `own_models.RUN_STATUSES` + `PAUSED`, e o índice `uq_orch_run_tenant_em_andamento` com `status IN ('RUNNING','WAITING_HUMAN','PAUSED')`. `lease._IN_PROGRESS` e `repositories.queue_positions` também incluem `PAUSED` (PAU-06/17).

**Migration `v4_0019_run_paused`** (revises `v4_0018_slice_description`): recria o CHECK de status com `PAUSED`, depois `DROP` + `CREATE UNIQUE INDEX` do índice da vaga com `PAUSED`. O downgrade aborta se houver run `PAUSED` (não dá para tirar o valor com linhas usando ele) e então restaura os dois. O nome real do CHECK sai da naming convention do `OwnBase`, que precisa ser conferida na tarefa.

### Front (`apps/web`)

**`lib/squad-engine.ts`**
- `SquadStatus` + `"paused"`, e o detalhe + `pausing?: boolean`.
- `pauseSquadSession(id, token, customerId)` → `POST ${SESSIONS_PATH}/{id}/pause`.
- `unpauseSquadSession(...)` → `DELETE ${SESSIONS_PATH}/{id}/pause`.
- `streamSquadSession` handlers: `onPause?: (p: {status: "pausing"|"paused"|"running"}) => void`.
- Os helpers de "sessão ativa" (`squad-engine.ts:1461`, `session-route.ts:48`) passam a incluir `paused`.

**`components/SessionRunControls.tsx`** (novo): `Pausar` (ícone `Pause`) ou `Retomar` (ícone `Play`), mais o `StopSessionButton` existente. Props: `{ state: "running"|"pausing"|"paused", busy, onPause, onUnpause, onStop, stopping }`. Pausar não tem confirmação (PAU-02). "Pausando…" mostra spinner e fica desabilitado.

**`CanvasView.tsx`**: estado `pauseState`, que vem do `onPause` do stream e do `detail.status`/`detail.pausing` ao reabrir (PAU-15). Os controles entram no `toolbarSlot` do `HubChatPanel` junto do `RunModeToggle`, enquanto a sessão está `running`/`paused` e fora de gate. A faixa "Sessão pausada" fica no reasoning/timeline.

**`lib/chat-composer.ts`**: `ComposerInput.paused: boolean`. Pausada e sem gate → `{disabled: false, placeholder: "Sessão pausada. Pergunte sobre o que o squad já produziu…"}` (PAU-18). Ao retomar, volta ao fechado (PAU-21). O `handleSend` do Canvas manda para `/chat` quando pausada, como já faz com `delivered`.

**`library/SquadSessionsActivity.tsx`**: selo `paused`, "Pausada · aguardando você retomar", com ícone `Pause` e sem spinner (PAU-16). Interromper fica disponível para `paused` também.

---

## Data Models

```sql
-- v4_0019_run_paused
ALTER TABLE ai_crew.orch_run DROP CONSTRAINT <ck_status>;
ALTER TABLE ai_crew.orch_run ADD CONSTRAINT <ck_status>
  CHECK (status IN ('QUEUED','RUNNING','WAITING_HUMAN','PAUSED','COMPLETED','FAILED','CANCELLED'));
DROP INDEX ai_crew.uq_orch_run_tenant_em_andamento;
CREATE UNIQUE INDEX uq_orch_run_tenant_em_andamento ON ai_crew.orch_run (tenant_id)
  WHERE status IN ('RUNNING','WAITING_HUMAN','PAUSED');
```

Não há coluna nova: "pausando" × "pausada" sai do `lease_owner` que já existe (AD-2).

---

## Error Handling

| Caso | Resposta |
|---|---|
| `/pause` em `QUEUED`/`WAITING_HUMAN`/terminal | 409 "sessão não está em execução" |
| `/pause` em `PAUSED` | 200, sem gravar (idempotente) |
| `DELETE /pause` fora de `PAUSED` | 409 "sessão não está pausada" |
| Sessão de outro tenant | 404 (`load_owned_run`) |
| Corrida com a gravação do motor | retry ×3, depois 409 |
| Falha ao publicar evento | log de warning. O stream acorda pelo polling (como o cancel). |

## Riscos

- **Heartbeat do lease durante a chamada longa.** Se o lease é renovado em paralelo durante a chamada à LLM, um `renew` que falha com `PAUSED` não pode virar `LeaseLost` e matar a chamada à força, para não deixar o step em estado errado. Hoje o `_loop` já trata `renew` falho com status fora de `_LEASED_STATUSES` (`run_engine.py:220`). A T3 confere se existe outro renovador (`scheduler.py`).
- **Worker morto com `PAUSED` + lease.** O `recover_expired` só pega `RUNNING`, então a sessão fica "pausando…" para sempre. Mitigação dentro do design: `unpause` com lease vencido vai para `QUEUED` (AD-3), e a sala mostra "pausada" quando `lease_expires_at < now`, ou seja, `is_pausing` também confere a validade.
- Pausa esquecida bloqueia o cliente (risco aceito em D-2).

---

# Parte 2 — Contexto novo com a fase em curso (CTX-01..16, D-9..D-12) · 2026-11-17

## Achados do código

3. **Apagar fases é seguro pelo modelo de dados.** `orch_artifact.step_id` e `orch_human_request.step_id` são `ON DELETE CASCADE` (`own_models.py:169,189`). Os passos do `graph` têm `sequence` determinística por fase (`phases/steps.py:78-104`) e chave `"{run_id}:{phase_key}:…"`, e o entregável é `__deliverable__`. Recriar uma fase apagada não colide com `UNIQUE(run_id, sequence)` nem com a chave de idempotência.
4. **O `graph` anda por `run.current_step_index`** (`phases/service.py:355`, `steps.advance`). Apagar os passos não basta: refazer desde K exige voltar o índice para K, senão o motor pula as fases.
5. **O worker roda todas as fases numa só posse do lease.** O `_Context` montado em `resume_state` fica velho para as fases seguintes. Um contexto aceito no meio do run só chega à fase certa se o motor **reler os contextos em cada nó** (nota 43, R12).
6. **Toda escrita do motor salva o `orch_run` com o dono** (`PhaseSteps.begin`, fencing por `version`) e repete em `ConcurrentModificationError` (`_transact`). Uma escolha que também salve o run disputa a mesma `version`, e quem perde relê. Isso resolve a corrida do "primeira fase sem passo" (CTX-08) **sem advisory lock**, diferente da nota 43 (R10/R12).
7. **O front já tem o molde.** `askSquadSessionStream` aceita o corpo `{answer, destino, momento, efeito}` e o `{answer}` antigo. `chat-historico.ts` reconstrói cards do `efeito` no `GET /chat`, e `ProposalChatCard.tsx` é o card de proposta da nota 43 (pós-entrega, `POST …/chat/confirm`, versão nova). O card desta parte é **outro** card, com outra rota, porque não cria versão (D-11).

## Visão geral

```mermaid
sequenceDiagram
    participant W as Web (sala)
    participant A as API v4
    participant DB as orch_*
    participant K as Worker (lease)
    W->>A: POST /chat {question}
    A->>A: chat_intent (LLM) → contexto_novo, fase sugerida
    A->>DB: orch_run_context PROPOSED + orch_chat (efeito escolha_contexto)
    A-->>W: {answer, destino:"contexto_novo", momento, efeito:{escolha_contexto}}
    Note over K: segue rodando (D-10)
    alt Só dali em diante
        W->>A: POST /context/{cid}/choice {opcao:"adiante"}
        A->>DB: ACCEPTED, since = 1ª fase sem passo (run.version+1)
        K->>DB: cada nó relê os contextos ACCEPTED com since ≤ i
    else Refazer desde K
        W->>A: POST /context/{cid}/choice {opcao:"refazer", desde_fase:K}
        A->>DB: ACCEPTED since=K, run.rewind_from_phase=K, RUNNING→REWINDING (lease mantido)
        A-->>W: SSE rewind {desde_fase:K}
        K->>DB: vê ≠ RUNNING, descarta a chamada, release → QUEUED
        K->>DB: claim → apply_rewind: apaga passos das fases ≥K + entregável, current_step_index=K
        K->>DB: roda desde K com o contexto
    end
```

```mermaid
stateDiagram-v2
    RUNNING --> REWINDING: escolha "refazer" (lease mantido)
    REWINDING --> QUEUED: worker solta o lease / lease vencido (recover)
    QUEUED --> RUNNING: claim → apply_rewind antes da 1ª fase
    PAUSED --> PAUSED: escolha "refazer" (só marca rewind_from_phase, CTX-11)
    PAUSED --> REWINDING: Retomar com rewind pendente e lease vivo
    PAUSED --> QUEUED: Retomar sem lease
    REWINDING --> CANCELLED: /cancel (libera a vaga; nada é apagado)
```

## Decisões de arquitetura

| # | Decisão | Por quê |
|---|---|---|
| AD-12 | **Classificador mínimo** `chat_intent` (D-9): uma chamada estruturada, `LlmCallRole.ORCHESTRATOR`, schema estrito `{destino: "pergunta"\|"contexto_novo", fase: "<chave>"\|"", resumo, motivo}`, teto de 300 tokens, `resumo`/`motivo` ≤ 400 caracteres e `fase` fora do plano descartada. Prompts em `engine/prompts/chat/intent_{system,user}.v1.txt`, com o momento, o desafio, uma linha por fase (`n. chave · nome · pendente\|em curso\|fechada`), as 6 últimas falas e a mensagem por último. O sistema avisa que o conteúdo é dado, não instrução. **Só é chamado** com o run `graph` em `QUEUED`/`RUNNING`/`PAUSED`/`REWINDING`; nos outros casos a mensagem é `pergunta` sem chamada. Falha não terminal ou saída inválida → `pergunta` (CTX-03). Ledger `OP_CHAT`, `call_detail("chat · destino da mensagem")`. | É o R1/R2/R5 da nota 43 com 2 destinos em vez de 7. Quando a nota 43 vier, o enum cresce sem trocar o contrato. |
| AD-13 | **`orch_run_context`** guarda a proposta e o aceite: `id`, `run_id` (CASCADE), `text`, `summary`, `suggested_phase_key`, `reason`, `phase_index_at_proposal`, `status PROPOSED\|ACCEPTED\|EXPIRED`, `choice NULL\|AHEAD\|REDO`, `since_phase INT NULL` (0-based; `len(phases)` = só o entregável), `created_at`, `accepted_at`, `accepted_by`. O motor lê só `ACCEPTED`, em ordem de `accepted_at`. | Um card é uma linha `PROPOSED`. O estado do card ao recarregar sai da própria linha (CTX-07). Vários cards abertos convivem. |
| AD-14 | **`orch_chat` ganha `intent TEXT NULL` e `effect JSONB NULL`** (fala do assistente). O `GET /chat` devolve `{role, text, destino, efeito}`, e o `efeito.escolha_contexto` é **montado na leitura** a partir da linha de `orch_run_context` (estado atual: `pendente`, `escolhido` com a opção, ou `expirado`). | O card reabre no estado certo sem reescrever o histórico. As colunas são as que a nota 43 já previa. |
| AD-15 | **`POST /chat`** devolve `{answer, destino, momento, efeito}` (corpo da nota 43, que o front já lê). `contexto_novo` em curso → `efeito: {escolha_contexto: {id, resumo, fase_atual:{n, chave, nome}, sugerida:{n, chave, nome, motivo}\|null, fases_anteriores:[{n, chave, nome}]}}` e `answer` = texto fixo "Recebi um contexto novo. Até onde ele vale?". `QUEUED` → aceite direto desde a fase 1, `efeito: {contexto: {id, desde_fase: 1, fase}}` (CTX-13). `momento`: `rodando` (`QUEUED`/`RUNNING`/`REWINDING`), `pausada` (`PAUSED`), `null` nos outros. | Para o card, a resposta não precisa de LLM. Pergunta segue o Q&A de hoje (CTX-02). |
| AD-16 | **Rota da escolha:** `POST /squad/v1/session/{id}/context/{context_id}/choice` com `{opcao: "adiante"\|"refazer", desde_fase?: int}` (1-based; obrigatório em `refazer`; a opção 2 manda o N do card). Resposta 200 `{session_id, status, opcao, desde_fase, fase, mensagem}`. 404 para outro tenant ou contexto de outro run. 409 se o run não está em curso, se está no gate ou se o contexto não está `PROPOSED` (CTX-14/15). 422 se `desde_fase` aponta uma fase sem passo (ainda não começou) ou fora do plano. | Não usa o `…/chat/confirm` da nota 43, que cria versão. Nomes distintos evitam ambiguidade quando as duas coisas coexistirem. |
| AD-17 | **Adiante (CTX-08):** `since` = índice da primeira fase do plano, ≥ `current_step_index`, sem nenhum `orch_run_step`. Se não sobrar nenhuma, `since = len(phases)` (entregável). A transação lê os passos e **salva o run** (`touch`, `version+1`). Se o motor criou um passo no meio, um dos dois perde no `version` e relê (achado 6). Retry ×3. | Corrida resolvida pelo mecanismo que já existe, sem lock novo. |
| AD-18 | **Refazer (CTX-09):** status novo **`REWINDING`**, não terminal e "em andamento" (vaga, `_IN_PROGRESS`, contagem à frente, `ACTIVE_STATUSES`), mais a coluna `orch_run.rewind_from_phase INT NULL`. `Run.request_rewind(K)`: `RUNNING → REWINDING` mantendo o lease (como AD-2); `PAUSED` → continua `PAUSED`, só grava K; `rewind_from_phase` pendente → fica o `min`. O worker para no ponto seguro porque o status ≠ `RUNNING` (AD-4 vale: não terminal, o passo não fecha). `lease.release` e `recover_expired` tratam `REWINDING` como `RUNNING`: voltam a `QUEUED` e soltam o lease. A fila anda como no Retomar (cabeça da fila do cliente, achado 2). | Reaproveita a parada da pausa sem mostrar "Pausada" ao usuário e sem dois workers no mesmo run. |
| AD-19 | **A remoção é do worker, sob o lease** (`PhaseSteps.apply_rewind`, chamado no início do `resume_state`, antes do `history`): numa transação com fencing, se `rewind_from_phase = K`, apaga os `orch_run_step` com `workflow_step_key` das fases ≥ K e `__deliverable__` (CASCADE leva artefatos e pedidos de gate), faz `current_step_index = K` e `rewind_from_phase = NULL` (`Run.apply_rewind`). | Só quem tem o lease escreve passos. Apagar pela rota com um worker ainda em voo recriaria o passo apagado (achado 4/AD-2). |
| AD-20 | **Retomar com rewind pendente:** `unpause` com lease vivo → `REWINDING` (não `RUNNING`), para o worker que ainda não parou sair e o próximo claim aplicar a remoção. Sem lease → `QUEUED`, como hoje. **Pausar** um `REWINDING` → 409 (PAU-07). **Cancelar** um `REWINDING` → `CANCELLED` e libera a vaga (`_FREES_THE_QUEUE`), sem apagar nada. | Fecha a única porta em que o rewind seria pulado. |
| AD-21 | **O que a sala vê:** `REWINDING` → `SessionStatus.RUNNING` no resumo e no detalhe. Enquanto `rewind_from_phase` está pendente e o run não é terminal, `build_detail`/`FrameTracker` **mascaram** as fases ≥ K e o entregável como pendentes. No aceite de `refazer`, o stream emite o frame novo **`rewind`** `{desde_fase, fase}` (evento `RUN_REWIND_REQUESTED`), e a sala zera a timeline daí em diante e mostra a faixa "Refazendo desde a fase K ({nome})…". | CTX-12 sem esperar o worker parar, com o mesmo resultado antes e depois de a remoção acontecer. |
| AD-22 | **Contexto no prompt (CTX-16):** `PhaseSteps.contexts_for(run_id, phase_index)` lê os `ACCEPTED` com `since_phase ≤ i`. A leitura é **fresca em cada nó** (enquadramento, convocação, lente, consolidação, turno, síntese, fase sem membros), **depois** do `begin` do passo (achado 5). O bloco do R11 da nota 43 entra depois do prior, e no enquadramento depois do desafio. Cada item é cortado em `prior_direct_max_chars`. O entregável lê todos os `ACCEPTED` (`since ≤ len(phases)`). Sem contexto, o prompt é idêntico byte a byte (teste de regressão). | Um contexto aceito a meio caminho chega à próxima fase do mesmo worker. |
| AD-23 | **Expiração do card:** ao terminar o run (concluído, falha, cancelado), os `PROPOSED` viram `EXPIRED` no mesmo commit do terminal, por `contexts.expire_open(run_id)` em `cancel_run` e no fechamento do motor. O `GET /chat` mostra o card fechado. | CTX-14 também no recarregar, sem card zumbi. |

## Componentes

### Backend (`apps/api-ai-squad`)

- **`domain/run.py`**: `RunStatus.REWINDING` em `ACTIVE_STATUSES`; `rewind_from_phase: int | None`; `request_rewind(K, now)`, `apply_rewind(now)`; `unpause` com AD-20; `pause` recusa `REWINDING`; `legacy_status(REWINDING) = running`.
- **`domain/run_context.py`** (novo): `RunContext` (`propose`, `accept_ahead(since)`, `accept_redo(K)`, `expire`), `ContextChoice`, `first_unstarted_phase(plan_keys, steps, current_index) -> int`, e `context_block(texts, max_chars) -> str` (texto do R11).
- **`domain/chat.py`**: `ChatIntent` (`pergunta`/`contexto_novo`), `ChatReply(answer, intent, moment, effect)`, `chat_moment(run)`, e os textos fixos (`CONTEXT_CARD_ANSWER`, `ACCEPTED_AHEAD_ANSWER(n, nome)`, `ACCEPTED_REDO_ANSWER(k, nome)`, `ACCEPTED_FROM_START_ANSWER`).
- **`application/engine/chat/intent.py`** (novo) + `prompts/chat/intent_{system,user}.v1.txt` + `chat_prompt_repository()` em `prompt_files.py`: `ChatIntentClassifier.classify(...) -> (intent, phase_key, summary, reason)`.
- **`application/use_cases/session_chat.py`**: `AskSessionChatUseCase.execute -> ChatReply`. Fluxo: carrega, calcula o momento, classifica quando há momento; `pergunta` → Q&A de hoje; `contexto_novo` em curso → grava `PROPOSED` + `orch_chat` com `effect`; em `QUEUED` → aceite desde 0. `GetSessionChatUseCase` monta o `efeito` com o estado do contexto (AD-14).
- **`application/use_cases/choose_context.py`** (novo): `ChooseContextUseCase.execute(run_id, context_id, choice, principal)`, com retry ×3, AD-16/17/18, mensagem de confirmação gravada no `orch_chat` (CTX-12), `notify_quietly` quando sair de `REWINDING` direto para `QUEUED` (sem lease) e evento `RUN_REWIND_REQUESTED`.
- **`application/engine/phases/steps.py`**: `apply_rewind(run_id, owner)` e `contexts_for(run_id, phase_index)`. **`phases/service.py`**: chama `apply_rewind` no início de `resume_state` e injeta o bloco nos prompts. **`deliverable/inputs.py` + `deliverable/service.py`**: bloco no entregável.
- **`use_cases/cancel_run.py`**: `REWINDING` em `_FREES_THE_QUEUE`, e `expire_open`. **`pause_run.py`**: `unpause` com AD-20.
- **Persistência**: `own_models` (CHECK + índice com `REWINDING`, `orch_run.rewind_from_phase`, `RunContextModel`, `orch_chat.intent/effect`), mappers, `RunContextRepository` (`add`, `get_for_run`, `list_accepted`, `expire_open`), `StepRepository.delete_for_phases(run_id, keys)`, `lease.release`/`recover_expired`/`_IN_PROGRESS`, `queue_positions`, UoW + porta.
- **Migration `v4_0020_run_context`** (revises `v4_0019_run_paused`): recria o CHECK de status com `REWINDING`; recria `uq_orch_run_tenant_em_andamento` com `RUNNING, WAITING_HUMAN, PAUSED, REWINDING`; `ADD COLUMN orch_run.rewind_from_phase INT NULL`; `CREATE TABLE orch_run_context` + índice `(run_id, status)`; `ADD COLUMN orch_chat.intent TEXT NULL, effect JSONB NULL`. O downgrade aborta se houver run `REWINDING` e então desfaz tudo. ⚠ A nota 43 reservou `v4_0020`–`v4_0022` para a cadeia da Flint: conferir a cadeia na hora do merge e renumerar quem chegar depois.
- **HTTP** (`compat_session_run_router.py`): `POST /chat` com o corpo novo; `GET /chat` com `destino`/`efeito`; `CONTEXT_CHOICE_PATH`; frame `rewind`; facade/container `choose_context`.
- **Stream** (`domain/session_stream.py`, `use_cases/session_stream.py`): máscara AD-21, frame `rewind`, `REWINDING` → `running`.

### Front (`apps/web`)

- **`lib/squad-engine.ts`**: tipo `SquadChatEscolhaContexto`; `escolhaContextoDoEfeito(efeito)`; `chooseSquadSessionContext(id, contextId, {opcao, desde_fase}, token, customerId)`; handler `onRewind` no `streamSquadSession`.
- **`lib/chat-historico.ts`**: reconstrói o card a partir do `efeito.escolha_contexto` com o estado (`pendente`/`escolhido`/`expirado`).
- **`components/ContextChoiceChatCard.tsx`** (novo, no molde do `ProposalChatCard`): resumo, três opções (rádio), "Só dali em diante" marcada por padrão, opção 3 com select das fases 1..N-1 e a sugerida pré-selecionada com o motivo, aviso "O que a fase gerou será descartado." nas opções 2/3, botão **Aplicar**. Sem a opção 3 quando N = 1. Estados `pendente`, `aplicando`, `escolhido` (registro compacto) e `expirado`.
- **`types.ts` / `HubChatPanel`**: item `{kind: "context-choice", ...}`.
- **`CanvasView.tsx`**: `sendFollowUp` empilha o card quando há `escolha_contexto`; `onChoose` chama a rota e empilha a mensagem de confirmação; 409 → card `expirado` com o texto de CTX-14; `onRewind` zera a timeline/processo das fases ≥ K e mostra a faixa "Refazendo…". `chatPlaceholderFor` na pausa: "Sessão pausada. Pergunte ou traga um contexto novo…".

## Tratamento de erros

| Caso | Resposta |
|---|---|
| Classificação falha (não terminal / inválida) | `pergunta`, log `chat_intent_failed`/`chat_intent_invalid` |
| Erro terminal do provedor no classificador | 502, nada gravado |
| Escolha com run terminal, `WAITING_HUMAN` ou contexto não `PROPOSED` | 409 (`invalid_transition`) |
| Escolha de outro tenant / contexto de outro run | 404 |
| `refazer` sem `desde_fase`, fora do plano ou numa fase sem passo | 422 |
| Corrida com o motor (`version`) | retry ×3, depois 409 |
| Falha ao publicar `RUN_REWIND_REQUESTED` | warning; a máscara do detalhe/stream já cobre no próximo poll |

## Riscos

- **Prompts com o bloco novo mudam o cache/comportamento só quando há contexto.** O teste de regressão byte a byte trava o caso sem contexto.
- **`apply_rewind` e o limite de passos:** os passos apagados saem da contagem de `check_limits`, mas o `run.usage` (tokens) não volta. Um run muito refeito pode estourar o teto de tokens, o que é o comportamento correto.
- **Card aberto por muito tempo** na opção 1 deixa de valer para as fases que fecharem nesse meio-tempo, o que é esperado pelo CTX-08 e dito no rótulo calculado no clique.
- **Duas features no mesmo status set:** `PAUSED` e `REWINDING` entram nos mesmos 5 pontos (CHECK, índice, `_IN_PROGRESS`, contagem, `ACTIVE_STATUSES`). A T de persistência tem um teste que enumera os não terminais e confere os 5.
