# Pausar a sessão em execução (v4) — Tasks

**Design**: `.specs/features/api-ai-squad-v4-pausar-sessao/design.md`
**Status**: Em execução · backend (T1–T6, T10) ✅ e front (T7–T9) ✅ 2026-11-16 na branch `feat/api-ai-squad-v4-pausar-sessao` (sem commit); T11 (UAT) pendente
**17/11:** a spec ganhou CTX-01..16 (contexto novo com card de três opções, D-9..D-12). Spec aprovada 17/11; design na Parte 2 do `design.md` (AD-12..AD-23); tarefas **C1–C11** no fim deste arquivo; C1–C10 ✅ 17/11 (sem commit); C11: docs ✅ (deploy.md, STATE D-CTXCARD-01, nota na R9 da nota 43), UAT pendente.
**18/11 (UAT, CTX-07/12):** depois de "Refazer", o contexto, o card e a confirmação sumiam da sala. Causa: o `useFetch` do detail tem o `accessToken` na chave; ao girar o token, o efeito [B] da `CanvasView` re-semeava `setItems([abertura])`, e o histórico (CHT-18) não voltava (guardado por `historicoDeRef`). Fix: a abertura é semeada uma vez por sessão (`aberturaDeRef`, zerada no teardown do [A]); o gate pausado do detail entra por `withPendingGate` (sem duplicar). Backend já gravava a fala do usuário e a confirmação em `orch_chat`. Teste: `CanvasView.session.test.tsx` "o token girar no meio do refazer…" (32/32 verdes).

**Execução 16/11 — notas**
- T2: `runs.save` zerava o lease em todo status ≠ RUNNING (quebraria AD-2) → `PAUSED` mantém o lease; `lease.release` de uma `PAUSED` agora incrementa `version`, para o "retomar" concorrente perder a corrida e reler. CHECK trocado via `op.drop_constraint`/`create_check_constraint` (naming convention).
- T3: nenhum código novo no motor (loop e graph já param em `RunStopped`/STOPPED sem fechar o passo, e o renovador de lease só acusa perda em RUNNING/QUEUED) — só testes.
- T5: os testes de rota são e2e (`tests/e2e/test_session_pause.py`), feitos junto com a T10.
- T6: o stream relê a cada 5 s (ou num evento); a passagem `pausing → paused` não publica evento, então chega em até 5 s.
- T10: 3 e2e que usavam "cancelar → rerun" para testar a retomada viraram "pausar → retomar" (`test_session_actions`, `test_graph_convene`, `test_graph_deliverable`).
- T8/T9 (SPEC_DEVIATION): `composerStateFor` (`lib/chat-composer.ts`) NÃO é usado pela sala — só pelo próprio teste. O placeholder real é `chatPlaceholderFor` no `CanvasView`; a pausa entrou lá. `composerStateFor` ficou intocado (código morto, com o texto antigo "Rode de novo" da interrompida).
- T9: controles no `toolbarSlot` do `HubChatPanel` ao lado do `RunModeToggle`; `StopSessionButton` reduzido a `icon-xs` (nunca tinha sido montado). Faixa "Sessão pausada" na janela, no molde da faixa da fila.
- Web: `rag-attachments.test.ts` falha só sob carga (timers), passa isolado; `eslint` não está instalado em `apps/web` (lint não rodou).
- UAT 16/11: cancelar mostrava "A sessão falhou: erro desconhecido." — o `onEnded` do `CanvasView` tratava todo desfecho ≠ `done` como falha. Agora `mensagemDoFim` diz "Sessão cancelada…" para `interrupted` (e a abertura pelo histórico também); testes no `CanvasView.session.test.tsx`.
- UAT 16/11 (decisão do usuário): sessão cancelada some com o CAMPO de digitar (não a coluna): `HubChatPanel.composerHidden`; a conversa fica só leitura. Vale ao vivo (`ended interrupted`) e ao reabrir pelo histórico.
- Falhas PRÉ-EXISTENTES (falham igual na base): `test_settings::test_run_engine_default…`, `test_session_codec::test_fake_catalog_applies_tenant_visibility`, `worker/test_rerun::test_a_failed_loop_run…`, e2e `test_the_feature_adds_no_migration`, `test_stream_follows_the_run_to_the_end`, `test_detail_of_a_completed_session_matches_the_stream`, `test_run_started_over_http_completes` (motor padrão `graph` no ambiente local).

**Regras de teste do projeto (memória):** rodar **só os testes das alterações**, sem install nem suíte inteira. No web, **só testes unitários**, nunca `ComposeView.test.tsx` nem os testes de tela do Studio. Node **24.15**.

**Gates**
- API quick: `cd apps/api-ai-squad && uv run pytest <arquivos da tarefa> -q && uv run ruff check <arquivos> && uv run mypy --strict <arquivos de app>`
- API pg (integração/e2e, precisa do Postgres local): `uv run pytest <arquivo> -q`
- Web quick: `cd apps/web && npx vitest run <arquivos .test da tarefa>` + `npx tsc --noEmit -p .`

---
- C7 ✅ 17/11 (sem commit). Só `domain/session_stream.py` mudou: o use case já monta o snapshot do `Run` lido (lê `rewind_from_phase` sozinho), o router serializa qualquer `Frame` genericamente e o stream acorda com qualquer evento do run (não filtra tipo), então nada a fazer no `messaging.py`/router. Gates: `tests/unit/orchestration/domain/test_session_stream{,_gate,_graph}.py` + `application/use_cases/test_session_stream{,_graph}.py` 90 ✅ (11 novos); ruff/format/mypy --strict limpos.
- C7: `SessionSnapshot.rewind_from` (0-based, `None` sem rewind ou com o run terminal) e `pending_rewind(run)`. A máscara está em `_phase_status(..., rewind=K)`: posição ≥ K → `pending` (inclui a cauda `__deliverable__`), logo `closed`/`detail.phases` só têm as fases < K. `SessionDetail` **não** ganhou campo: o corpo do `GET` é o mesmo de antes (status `running` para `REWINDING`; `paused` se pausada com rewind pendente).
- C7: frame SSE `rewind` = `{"desde_fase": K+1, "fase": "<chave da fase K>"}` (`__deliverable__` se K passar das fases). Vai uma vez por pedido: quando o rewind pendente aparece ou um K menor o substitui (K maior/igual não repete); um novo pedido depois de aplicado manda de novo. Na primeira leitura vai logo depois do `plan` (já mascarado); nas seguintes, **antes** dos `progress` da mesma leitura. Ao mandar, o tracker esquece as fases ≥ K, então o `phase` da fase refeita vai de novo quando ela fechar.
- C7 (robustez, além do design): se o worker aplicou o rewind entre duas leituras (o stream nunca viu o pendente), o tracker deduz o K de uma fase que tinha mandado `done` e deixou de estar `done`, e manda o `rewind` mesmo assim. Limite: "refazer a fase atual" aplicado nesse intervalo não deixa rastro (a fase segue `running`) e não gera frame — a confirmação no chat (CTX-12) continua valendo.
- C7: cancelado em `REWINDING` → sem máscara e sem `rewind`. Se o stream já tinha mandado o `rewind`, as fases que ainda existem voltam como `phase` + `progress done` antes do `ended` (o mesmo que o detalhe mostra); o front deve aceitar isso.

## Execution Plan

```
Fase 1 — fundação (sequencial)
T1 ─→ T2 ─→ T3

Fase 2 — núcleo (paralelo após T3)
       ┌→ T4 (use cases + cancel) ─→ T5 (rotas + wiring) ─┐
T3 ────┤                                                   ├─→ T10 (e2e)
       └→ T6 (stream/detalhe) ─────────────────────────────┘

Fase 3 — front (sequencial; T7 roda em paralelo com T10)
T5,T6 ─→ T7 (cliente HTTP + stream) ─→ T8 (composer + selo) ─→ T9 (controles na sala)

Fase 4 — fechamento
T9,T10 ─→ T11 (docs + STATE + UAT local)
```

---

## Task Breakdown

### T1: Domínio — status `PAUSED` e transições do `Run`

**What**: `RunStatus.PAUSED`, `ACTIVE_STATUSES` com `PAUSED`, `Run.pause`, `Run.unpause -> RunStatus`, `Run.pause_state(now) -> "pausing"|"paused"|None` (pausando = `PAUSED` com `lease_owner` e lease não vencido). Mais `SessionStatus.PAUSED` e o mapeamento em `session_summary.py`.
**Where**: `app/modules/orchestration/domain/run.py`, `domain/session_summary.py`
**Depends on**: None
**Reuses**: `_expect`, `_clear_lease`, `_touch` do próprio `Run`
**Requirement**: PAU-03, PAU-06, PAU-07, PAU-11, PAU-13, PAU-14, PAU-16, CAN-02, CAN-05

**Done when**:
- [ ] `pause` só de `RUNNING`; mantém o lease (AD-2); `InvalidTransitionError` nos outros.
- [ ] `unpause` só de `PAUSED`: lease vivo → `RUNNING`; vencido/ausente → `QUEUED` com lease limpo (AD-3).
- [ ] `cancel` de `PAUSED` → `CANCELLED`; `requeue_for_rerun` de `PAUSED` → erro (não é rerunnable).
- [ ] `legacy_status(PAUSED) == "paused"`.
- [ ] AD-10: `RERUNNABLE_STATUSES == {FAILED}`; `requeue_for_rerun` de `CANCELLED` → `InvalidTransitionError`; `RerunSessionUseCase` devolve 409 "sessão cancelada não pode ser retomada" (ajustar os testes do rerun que hoje retomam cancelada).
- [ ] Testes novos em `tests/unit/orchestration/domain/test_run*.py` e `test_session_summary*.py`.

**Tests**: unit · **Gate**: API quick

---

### T2: Persistência — migration `v4_0019_run_paused` + modelos/consultas

**What**: migration que recria o CHECK de status e o índice da vaga com `PAUSED`; `own_models.RUN_STATUSES` e o `Index` parcial; `lease._IN_PROGRESS` e `repositories.queue_positions` com `PAUSED`.
**Where**: `migrations/versions/20261116_v4_0019_run_paused.py`, `infrastructure/persistence/own_models.py`, `persistence/lease.py`, `persistence/repositories.py`
**Depends on**: T1
**Reuses**: `v4_0016_fila_por_tenant` (molde do índice), `NAMING_CONVENTION` de `shared/infrastructure/db/base.py` (para o nome real do CHECK)
**Requirement**: PAU-06, PAU-17

**Done when**:
- [ ] `upgrade`: o CHECK aceita `PAUSED`, e o índice cobre `RUNNING/WAITING_HUMAN/PAUSED`.
- [ ] `downgrade` aborta com mensagem se houver run `PAUSED`; senão restaura os dois.
- [ ] Integração: claim **não** toma a `QUEUED` de um tenant com uma `PAUSED`; `queue_positions` conta a `PAUSED` à frente; `release` de um run `PAUSED` limpa o lease e mantém `PAUSED`.
- [ ] `tests/integration/test_migration_v4_0019.py` (molde da `test_migration_v4_0018.py`).

**Tests**: integration (pg) · **Gate**: API pg

---

### T3: Motor — travar a parada por pausa (sem código novo esperado)

**What**: testes que provam AD-4: o worker que vê `PAUSED` descarta a chamada em voo, sai sem fechar o step `RUNNING`, e solta o lease. Conferir se existe renovador de lease em paralelo (`engine/scheduler.py`) e se ele trata `PAUSED` como o `_loop` trata (`run_engine.py:218-222`). Se não tratar, corrigir ali.
**Where**: `tests/unit/orchestration/application/engine/` (`run_engine` + `phases/test_service.py`/steps), `app/.../engine/scheduler.py` se precisar
**Depends on**: T1
**Reuses**: harness dos testes de cancelamento existentes (`test_session_stream_cancel.py`, testes de `RunStopped`)
**Requirement**: PAU-03, PAU-04, PAU-12

**Done when**:
- [ ] Graph e loop: pausa durante a chamada → resultado descartado, step segue `RUNNING`, sem `orch_llm_call` nova depois, e o `ExecutionResult` é `STOPPED` com `PAUSED`.
- [ ] Depois do `unpause` → `QUEUED` e uma nova execução: o step `RUNNING` é refeito e os `SUCCEEDED` são lidos de volta, sem nova chamada.
- [ ] Nenhum `LeaseLost` por causa da pausa.

**Tests**: unit · **Gate**: API quick

---

### T4: Use cases `PauseRun`/`UnpauseRun` + cancel libera a pausada [P]

**What**: `use_cases/pause_run.py` com retry ×3, idempotência e eventos `RUN_PAUSED`/`RUN_UNPAUSED` (`messaging.py`). O unpause notifica os workers quando vira `QUEUED`. `cancel_run._FREES_THE_QUEUE` passa a incluir `PAUSED`.
**Where**: `application/use_cases/pause_run.py`, `ports/outbound/messaging.py`, `use_cases/cancel_run.py`
**Depends on**: T1, T3
**Reuses**: `cancel_run.py` inteiro como molde; `_common.load_owned_run/notify_quietly`
**Requirement**: PAU-02, PAU-07, PAU-08, PAU-09, PAU-11, PAU-13, PAU-14

**Done when**:
- [ ] Pausar `RUNNING` → `PAUSED` + evento; já `PAUSED` → devolve sem gravar nem publicar.
- [ ] Fora de `RUNNING`/`PAUSED` → `InvalidTransitionError` "sessão não está em execução"; unpause fora de `PAUSED` → "sessão não está pausada".
- [ ] Corrida (`ConcurrentModificationError`) re-lê e tenta de novo; na 3ª, propaga.
- [ ] Cancel de `PAUSED` chama o notifier.
- [ ] `tests/unit/orchestration/application/use_cases/test_pause_run.py` (+ caso novo no teste do cancel).

**Tests**: unit · **Gate**: API quick

---

### T5: Rotas `POST`/`DELETE /squad/v1/session/{id}/pause` + wiring

**What**: as rotas no `compat_session_run_router.py` (AD-5), a facade/container `pause_run`/`unpause_run`, e `pausing` no `_detail_body`.
**Where**: `interfaces/http/compat_session_run_router.py`, facade `Orchestration` + `bootstrap/container.py`
**Depends on**: T4
**Reuses**: `cancel_session_run` (molde), `WritePrincipal`, tradução de erros existente (409/404)
**Requirement**: PAU-02, PAU-07, PAU-08, PAU-13

**Done when**:
- [ ] `POST` → 200 `{session_id, status: "pausing"|"paused"}`; `DELETE` → 200 `{session_id, status: "running"|"queued", queue_position}`.
- [ ] 409 e 404 com corpo no formato das rotas vizinhas.
- [ ] Teste de rota em `tests/unit/orchestration/interfaces/http/` (molde dos testes do `/cancel`).

**Tests**: unit · **Gate**: API quick

---

### T6: Stream e detalhe — frame `pause` e `pausing` [P]

**What**: `SessionSnapshot.pause`, `SessionDetail.pausing`, `FrameTracker._pause_frames` (AD-6), `build_detail` com status `paused`. Teste de que a fase em curso continua `running` no plano.
**Where**: `domain/session_stream.py`, `use_cases/session_stream.py` (passa `now` para `pause_state`)
**Depends on**: T1
**Reuses**: `_queue_frames` (molde)
**Requirement**: PAU-05, PAU-11, PAU-15

**Done when**:
- [ ] `pausing` → frame `pause {status:"pausing"}`; ao soltar o lease → `{status:"paused"}`; ao retomar → `{status:"running"}` uma vez; interrompida na pausa → só `ended`.
- [ ] Sem `ended` enquanto pausada (o stream fica aberto).
- [ ] Detalhe de uma pausada: `status: "paused"`, `pausing` correto.
- [ ] Testes em `tests/unit/orchestration/domain/test_session_stream.py`.

**Tests**: unit · **Gate**: API quick

---

### T7: Front — cliente HTTP e stream [P]

**What**: `pauseSquadSession`, `unpauseSquadSession`, `SquadStatus` + `"paused"`, detalhe + `pausing`, handler `onPause` no `streamSquadSession`, e os helpers de sessão ativa (`squad-engine.ts:1461`, `session-route.ts:48`) com `paused`.
**Where**: `apps/web/src/features/aira-squad/lib/squad-engine.ts`, `lib/session-route.ts`
**Depends on**: T5, T6
**Reuses**: `cancelSquadSession`, o handler `onQueue`
**Requirement**: PAU-05, PAU-11, PAU-15

**Done when**:
- [ ] Testes unitários das duas chamadas (método, path `SESSIONS_PATH`, header de tenant) e do `onPause`.
- [ ] `tsc` limpo.

**Tests**: unit · **Gate**: Web quick

---

### T8: Front — composer na pausa + selo na biblioteca

**What**: `composerStateFor` com `paused` (PAU-18/21); `SquadSessionsActivity` com o selo "Pausada · aguardando você retomar" e Cancelar habilitado para `paused`; selo `interrupted` → "Cancelada" e `canRerun` só para `error` (CAN-03).
**Where**: `lib/chat-composer.ts`, `library/SquadSessionsActivity.tsx`
**Depends on**: T7 (tipo `SquadStatus`)
**Reuses**: ramos `awaiting`/`queued` do selo
**Requirement**: PAU-16, PAU-18, PAU-21, CAN-03

**Done when**:
- [ ] `chat-composer.test.ts`: pausada → aberto com o placeholder da pausa; gate tem precedência; retomada → fechado.
- [ ] Teste unitário do selo (só se já existir teste unitário de `SquadSessionsActivity`; senão, o selo é conferido na UAT da T11).

**Tests**: unit · **Gate**: Web quick

---

### T9: Front — controles Pausar/Retomar + Interromper na sala

**What**: rótulos do `StopSessionButton` → "Cancelar" (AD-11, CAN-01/04); `components/SessionRunControls.tsx` (Pausar/Retomar + `StopSessionButton`), montado no `toolbarSlot` do `HubChatPanel` ao lado do `RunModeToggle`; `CanvasView` com `pauseState` (stream + detalhe ao reabrir), faixa "Sessão pausada", chat roteado para `/chat` na pausa, e Interromper chamando `cancelSquadSession`.
**Where**: `components/SessionRunControls.tsx` (+ `.test.tsx`), `CanvasView.tsx`
**Depends on**: T7, T8
**Reuses**: `StopSessionButton`, `RunModeToggle`, o fluxo de reabrir pelo detalhe (`CanvasView.tsx:1107`)
**Requirement**: PAU-01, PAU-02, PAU-10, PAU-14, PAU-15, PAU-19, PAU-20, CAN-01, CAN-04

**Done when**:
- [ ] `SessionRunControls.test.tsx`: running → Pausar + Interromper; pausing → "Pausando…" desabilitado; paused → Retomar + Interromper; Pausar sem diálogo; Cancelar com diálogo (texto de CAN-01). `StopSessionButton.test.tsx` atualizado para os rótulos novos.
- [ ] `CanvasView.session.test.tsx` (unitário que já existe): reabrir uma sessão `paused` mostra Retomar e o composer aberto.
- [ ] `tsc` limpo.

**Tests**: unit · **Gate**: Web quick

---

### T10: E2E do motor — pausar → conversar → retomar até o entregável

**What**: e2e no molde do `tests/e2e/test_session_stream_cancel.py`: sessão graph rodando, `POST /pause`, stream `pausing`→`paused`, `/chat` respondendo com o run `PAUSED`, segunda sessão do tenant segue `queued`, `DELETE /pause`, conclusão sem repetir as chamadas das fases fechadas. Outro caso: `/cancel` na pausada libera a segunda sessão e o `/rerun` dela responde 409 (CAN-02).
**Where**: `tests/e2e/test_session_pause.py`
**Depends on**: T2, T5, T6
**Reuses**: fakes do e2e de cancelamento e da fila por tenant
**Requirement**: PAU-03..PAU-09, PAU-11..PAU-14, PAU-17, PAU-19, PAU-20

**Done when**:
- [ ] Os dois cenários passam no Postgres local.

**Tests**: e2e (pg) · **Gate**: API pg

---

### T11: Docs, STATE e UAT local

**What**: `apps/api-ai-squad/docs/deploy.md` (aplicar a `v4_0019` **antes** do deploy do squad, e o squad antes do front); decisão no `.specs/project/STATE.md`; ideia adiada "expirar pausa"; traceability da spec atualizada. UAT local guiada (pausar, recarregar, biblioteca, chat, retomar, interromper).
**Where**: `apps/api-ai-squad/docs/deploy.md`, `.specs/project/STATE.md`, `spec.md`
**Depends on**: T9, T10
**Requirement**: todos (verificação)

**Done when**:
- [ ] UAT dos 3 cenários independentes da spec feita com o usuário.

**Tests**: none (manual) · **Gate**: —

---

## Diagram-Definition Cross-Check

| Task | Depends on (definição) | No diagrama | ✓ |
|---|---|---|---|
| T1 | — | início | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T1 | T2→T3 (sequencial, cobre T1) | ✅ |
| T4 | T1, T3 | T3→T4 | ✅ |
| T5 | T4 | T4→T5 | ✅ |
| T6 | T1 | T3→T6 (cobre T1) | ✅ |
| T7 | T5, T6 | T5,T6→T7 | ✅ |
| T8 | T7 | T7→T8 | ✅ |
| T9 | T7, T8 | T7,T8→T9 | ✅ |
| T10 | T2, T5, T6 | T5,T6→T10 (T2 antes de T3) | ✅ |
| T11 | T9, T10 | T9,T10→T11 | ✅ |

## Test Co-location Validation

| Task | Código | Teste na mesma tarefa | ✓ |
|---|---|---|---|
| T1 | domínio | unit | ✅ |
| T2 | migration/persistência | integration pg | ✅ |
| T3 | (motor, possível fix) | unit | ✅ |
| T4 | use cases | unit | ✅ |
| T5 | rotas | unit | ✅ |
| T6 | stream | unit | ✅ |
| T7 | cliente web | unit | ✅ |
| T8 | composer/selo | unit | ✅ (selo: UAT se não houver teste unitário da tela) |
| T9 | componente + canvas | unit | ✅ |
| T10 | — | e2e | ✅ |
| T11 | docs | manual | ✅ |

---

# Parte 2 — Contexto novo com card (CTX-01..16) · 2026-11-17

**Design**: `design.md`, Parte 2 (AD-12..AD-23). **Pré-requisito**: T1–T10 (pausa) na branch, porque `REWINDING` e o Retomar com rewind (AD-20) se apoiam no `PAUSED`.

**Execução 17/11 — notas (Parte 2)**
- C1/C2 ✅ 17/11 (sem commit). Gates: unit domínio+fakes 76 ✅; `tests/unit/orchestration` 1937 ✅ (1 falha pré-existente `test_session_codec`); integração pg 92 ✅ (`test_migration_v4_0019/0020`, `test_migrations` com autogenerate sem diff, `runs/test_{repositories,run_context,in_progress_statuses,lease,queue_positions,chat_and_delete}`); e2e `test_session_{pause,actions,stream_cancel}` 28 ✅ + 2 falhas pré-existentes; mypy --strict e ruff limpos.
- SPEC_DEVIATION (C1): `request_rewind` também aceita `QUEUED` **com rewind pendente** (o worker já soltou o `REWINDING` e o próximo claim ainda não aplicou): fica `QUEUED` e guarda o `min`. Sem isso, um segundo "refazer" nesse intervalo daria 409 com a sessão em curso. `QUEUED` sem rewind pendente continua recusado (CTX-13 é aceite direto, sem rewind).
- C1: `Run.requeue` passou a aceitar `REWINDING` (é o que o `release`/`recover_expired` fazem com ele); `apply_rewind` devolve `bool` (mudou ou não). `pause` de um `REWINDING` cai no `_expect(RUNNING)` (o use case já respondia 409 "sessão não está em execução").
- C1: textos do aceite em `domain/chat.py` como funções: `accepted_ahead_answer(n, nome)` (n=2 → "a fase 1 fica como está"; n=3 → "as fases 1 e 2 ficam como estão", como o exemplo da CTX-12; n≥4 → "as fases 1 a {n-1}…"; `n=None` → variante do entregável; n=1 → texto da CTX-13), `accepted_redo_answer`, `accepted_from_start_answer`; constantes `CONTEXT_CARD_ANSWER` e `MOMENT_CHANGED_ANSWER`. `ContextChoice` (`AHEAD`/`REDO`) e `RunContextStatus` em `domain/run_context.py`.
- C2: a migration também cria `ck_orch_run_rewind_from_phase` (`>= 0`) e `ck_orch_run_context_since_phase`, no molde do `ck_orch_run_current_step_index`. `orch_run_context` entrou em `OWN_TABLES` (senão o `include_object` do Alembic a ignoraria).
- C2: repositório em `infrastructure/persistence/context_repository.py` (molde do `chat_repository.py`); porta `RunContextRepository` em `ports/outbound/repositories.py`. `list_accepted(run_id, *, up_to_phase)` e `expire_open(run_id, *, now)` com keyword; `expire_open` devolve quantos expirou (a tabela não tem `expired_at`, então o `now` só é usado no fake). `delete_for_phases` devolve quantos passos apagou.
- C2: `orch_chat.effect` vazio grava SQL `NULL` (`sqlalchemy.null()`), não o JSON `null` que um `None` vira em JSONB.
- C2: o fake agora apaga passos (`deleted_steps`, com cascata em artefatos/pedidos de gate) e deixa recriar a mesma chave/sequência na mesma UoW, porque o `apply_rewind` do C3 pode apagar e o motor recriar a fase.
- Armadilha de teste (pré-existente): passar `tests/integration/runs/test_repositories.py` **depois** de outro arquivo de `runs/` que o importa, com um arquivo de fora de `runs/` no meio, dá "fixture 'uow_factory' not found". Ponha os arquivos de `runs/` juntos, com `test_repositories.py` primeiro.
- Fora do escopo C1/C2, para o C5 lembrar: `cancel_run._FREES_THE_QUEUE` ainda não tem `REWINDING`, e nada chama `contexts.expire_open` ainda (AD-23).
- C3 ✅ 17/11 (sem commit). Gates: `tests/unit/orchestration/application/engine` + `infrastructure/engine` 607 ✅ (14 novos em `phases/test_service_rewind.py`, 1 em `test_run_engine.py`); e2e `test_graph_{session,convene}` 46 ✅ + 1 falha pré-existente (`test_the_feature_adds_no_migration` espera head `v4_0003`); ruff e mypy --strict limpos.
- C3: `PhaseSteps.apply_rewind(run_id, *, owner, phase_keys)` recebe as chaves do plano (o `PhaseSteps` não conhece o plano) e devolve K ou `None`. No `resume_state` a ordem é `running_run` → `_plan` → `apply_rewind` → `history` (o plano é carregado uma vez só, antes do `history`, como pede o AD-19). Log `run_rewind_applied {from_phase, deleted_steps}`.
- C3: o bloco entra pelo kwarg `added_context` dos builders (`SessionPromptBuilder.{frame_challenge,synthesis,phase_without_members,lens_user,consolidate,round_robin_turn,round_robin_consolidate}`, `ConvenePromptBuilder.user`) via `with_context(text, bloco)` em `phases/prompts.py` (texto intacto sem bloco; os templates `.txt` não mudaram, nem o `prompt_version`). O `_phase_call` recebe um `build(bloco)` e só monta o prompt **depois** do `begin` (enquadramento, síntese, sem membros, consolidação, consolidação do debate); convocação, lente e turno leem depois do próprio `begin`. Lugar do bloco: após o prior (lente, turno, síntese, sem membros, convocação); no fim do enquadramento (o desafio é a última linha); na consolidação de lentes, que não tem prior, fecha a seção de contexto (desafio + briefing), antes de "Fase: …"; na consolidação do debate, depois da transcrição. A pergunta do gate não recebe o bloco (fora da lista do AD-22).
- C3: entregável — `DeliverableInputs.contexts` (lido com `up_to_phase=len(phases)` depois do `begin`) e `Assembly.added_context`, somado ao prior **de cada fragmento** em `structure_fragment` (depois do foco e do `cap_prior`, que cortariam ou descartariam o bloco por não ser uma fase). O juiz não recebe o bloco.
- C3: `REWINDING` já parava como a pausa sem mudança de código: `guard`/`succeed`/`record_usage` exigem `RUNNING`, `_close_if_terminal` só fecha em terminal, e o `_LEASED_STATUSES` do `executor.py` (graph) e do `run_engine.py` é `{RUNNING, QUEUED}`, então a renovação recusada por `REWINDING` não vira `LEASE_LOST`. Coberto por teste.
- C3 (AD-23, lado do motor): `expire_open` no mesmo commit do terminal em `PhaseSteps.{succeed,advance,complete,fail_run}` (helper `_expire_open_if_terminal`) e no `run_engine` (`_finish_orchestration` quando termina, `_fail_run`). O `cancel_run` continua com o C5.
- C4/C5/C6 ✅ 17/11 (sem commit). Gates: unit `use_cases/` + `test_prompt_files`/`test_gate_prompts`/`test_fake_gateway`/`interfaces/`/`test_fakes`/`test_degraded` 325 ✅ (20 novos em `test_session_chat_context.py`, 21 em `test_choose_context.py`; `test_session_chat.py` ajustado ao `ChatReply`); e2e `test_session_{context_choice,actions,pause}` 10 ✅ (novo `test_session_context_choice.py`), `test_graph_deliverable::test_chat_after…` ✅, `test_session_stream_cancel` 20 ✅ + 2 pré-existentes; `tests/unit/bootstrap` 113 ✅ + 1 pré-existente (`test_settings`); ruff/format/mypy --strict limpos; `lint-imports` 13 contratos ok.
- C4: `ChatIntentClassifier` em `engine/chat/intent.py` (`CHAT_INTENT_SCHEMA_NAME = "chat_intent"`, schema estrito `{destino, fase, resumo, motivo}`, 300 tokens, últimas 6 falas, mensagem entre `<<<`/`>>>`). Pergunta não leva `fase`; `fase` fora do plano é descartada junto com o `motivo`. O `AskSessionChatUseCase` ganhou `classifier`, `clock`, `ids` obrigatórios e abre **uma** correlação por mensagem (`usage_scope(operation=OP_CHAT)` na classificação; a resposta do Q&A usa a mesma correlação). Toda resposta do Q&A grava `intent=pergunta` no `orch_chat`.
- C4: "fase N" do card = `current_step_index` (ou o rewind pendente, se menor), **limitado à última fase**: com o entregável sendo escrito (`index == len(phases)`), o card mostra a última fase como atual (SPEC_DEVIATION leve: o design não diz o que o card mostra nessa hora). `QUEUED` **sem passo** → aceite direto desde a fase 1 (salva o run para cercar um claim no meio); `QUEUED` com passos (requeue/recover) → card. Se o run sai do momento entre a classificação e a gravação (gate, fim), a mensagem vira pergunta (Q&A), sem card.
- C4: o `efeito.escolha_contexto` gravado leva também `total_fases` (para o `GET` calcular `desde_fase` sem reler o plano); `estado` (`pendente`/`escolhido`/`expirado`) e `escolha` (`{opcao, desde_fase}` ou `null`) são montados na leitura (e já vêm no `POST`). Card sem linha de contexto → `expirado`. Helpers comuns em `use_cases/_context_card.py`.
- C4: fake local (`LLM_PROVIDER=fake`): mensagem que termina em `?` → `pergunta`; qualquer outra → `contexto_novo` sem fase, `resumo` = a própria mensagem (≤ 200).
- C5: `ChooseContextUseCase` — ordem dos erros: 404 (tenant/contexto de outro run/id malformado) → 409 (run fora de `QUEUED|RUNNING|PAUSED|REWINDING`, ou `loop`) → 409 (contexto não `PROPOSED`) → 422 (`desde_fase` ausente, fora do plano ou sem passo). Retry ×3 em `ConflictError` que não seja `InvalidTransitionError` (version e ordinal do chat). `adiante` com rewind pendente desde K conta K como primeira fase sem passo (as fases ≥ K vão rodar de novo). `refazer` com um rewind anterior menor pendente: a confirmação e a resposta dizem a fase efetiva (o `min`), o contexto guarda o K pedido. Confirmação gravada como fala do assistente com `intent=contexto_novo` e `efeito.contexto {id, desde_fase, fase, opcao}`. `RUN_REWIND_REQUESTED = "run.rewind_requested"` com `{status, desde_fase, fase, by}`; `notify_quietly` só se o run ficou `QUEUED`.
- C5: `cancel_run`: `REWINDING` em `_FREES_THE_QUEUE` e `contexts.expire_open` no commit do cancel. `pause_run` não precisou mudar: pausar `REWINDING` já é 409 ("sessão não está em execução") e o Retomar publica `run.unpaused` com `status: REWINDING` quando o lease está vivo (testes em `test_choose_context.py`).
- C5 (limite, não corrigido): `refazer` num run `QUEUED` **sem** rewind pendente (ex.: card aberto na pausa, Retomar sem lease → `QUEUED`, e só então o clique) dá 409, porque o `Run.request_rewind` (C1) recusa. Seria seguro aceitar (o próximo claim aplica o rewind); fica para decidir.
- C6: rotas — `POST /chat` → `{answer, destino, momento, efeito}`; `GET /chat` → `[{role, text, destino, efeito}]`; `POST /squad/v1/session/{id}/context/{context_id}/choice` com `{opcao: "adiante"|"refazer", desde_fase?}` (`extra="forbid"`, opção inválida = 422 do FastAPI) → `{session_id, status, opcao, desde_fase, fase, mensagem}` (`status` = `legacy_status`, `REWINDING` → `running`; `desde_fase`/`fase` `null` = só o entregável). O `POST /chat` continua só JSON: o `askSquadSessionStream` do front, ao receber JSON, **reenvia** pelo `askSquadSession` (mensagem gravada duas vezes) — o front (C8) deve chamar `askSquadSession` direto ou o backend ganhar o SSE da nota 43.
- C10 ✅ 17/11 (sem commit). Só teste: `tests/e2e/test_session_context.py` (5 testes, um por cenário + o card aberto na pausa clicado depois do Retomar). Gates: `test_session_{context,context_choice,pause}` 9 ✅ (o arquivo novo rodou 3× sem flake); ruff check/format limpos. Nenhum bug de app encontrado: nenhuma mudança fora de `tests/`.
- C10: as chamadas são lidas por um `RecordingLlm` em volta do `_llm` do `SessionPhaseService` e do `DeliverableService` (por fora do `GatedLlm`), que guarda o `call_detail` do contexto (`fase <chave> · …` / `entregável · …`) e o texto do pedido — o mesmo `purpose` que vai para o `orch_llm_call`, sem esperar o recorder assíncrono. Toda chamada do motor depois do clique tem fase atribuída (asserção explícita), então "fase 1 sem chamada nova" não passa por omissão.
- C10 (a): com o template de readout (entregável ligado). Depois do `adiante` (desde a fase 4), as chamadas restantes do `debate` **não** levam o bloco; `todos`, `sintese` e a estruturação do entregável levam (com "1. <texto>"); o juiz não. Passos de `enquadrar`/`divergir` com os mesmos ids; sem frame `rewind`.
- C10 (b): o `rewind` sai uma vez, `{desde_fase: 2, fase: "divergir"}` (espera 0,5 s antes de soltar o turno preso, para o stream ler o pendente antes do claim aplicar). Passos de `divergir` são outros ids (apagados e refeitos), `enquadrar` os mesmos. A segunda sessão do tenant é amostrada a cada 50 ms até a primeira terminar: só `QUEUED`.
- C10 (c): o caso "card aberto na pausa → Retomar sem lease → `QUEUED` → `refazer`" é determinístico parando o `container.worker` antes do Retomar e religando depois do clique; o run fica `QUEUED` com `rewind_from_phase=1` e o claim seguinte aplica. Confirma que o limite anotado no C5 (409) já não existe: o `Run.request_rewind` aceita `QUEUED`.
- C10 (d): além do caso já coberto em `test_session_context_choice.py` (cancel com `REWINDING`), o novo testa o cancel de uma sessão **pausada** com card aberto: `adiante` e `refazer` → 409, card `expirado` com `escolha: null`.
- C8/C9 ✅ 17/11 (sem commit). Gates: `npx vitest run` só dos arquivos tocados — `ContextChoiceChatCard.test.tsx` (9, novo), `lib/squad-engine.contexto.test.ts` (10, novo), `chat-historico.test.ts`, `squad-engine.{chat-stream,stream,rotas}.test.ts`, `HubChatPanel.test.tsx`, `CanvasView.session.test.tsx` (31, 3 novos) = 106 ✅; `CanvasView.test.tsx` 47 ✅; `tsc --noEmit` limpo. Node 24.15.
- C8: duplo envio corrigido no `askSquadSessionStream`: resposta 2xx em JSON agora usa o próprio corpo (`respostaDoChat`, o mesmo parser do `askSquadSession` e do evento `done`); só erro HTTP (401 para renovar etc.) ou falha de rede caem no `askSquadSession`. Teste prova **um** `fetch`. `SquadChatMomento` ganhou `pausada` (`momentoDe`, um parser só para JSON, `classified` e `done`).
- C8: `escolhaContextoDoEfeito` é tolerante: sem `id`/`fase_atual` → sem card; `fases_anteriores` filtradas a `n < fase_atual.n`; `sugerida` só vale se estiver entre as anteriores (senão `null`); `estado` desconhecido → `pendente`; `total_fases` ausente → `fase_atual.n`. `chooseSquadSessionContext` manda só `{opcao: "adiante"}` no adiante (a rota recusa extra) e `{opcao: "refazer", desde_fase}` no refazer; `mensagem` passa pelo `cleanDash`. Frame `rewind` → `onRewind` (`SquadRewind {desde_fase, fase}`).
- C9: item `{kind: "context-choice", id, contexto, aviso?}` — o estado/escolha vivem no próprio `contexto` (o mesmo objeto do `GET /chat`); `aplicando` é o `applyingContextId` da sala, como o `confirmingProposalId`. Card usa `RadioGroup`/`NativeSelect`/`Label` do `@aira/ui`. Opção 3 sem sugestão abre o select em "Escolha a fase" e o Aplicar fica desabilitado até escolher; mexer no select marca a opção 3.
- C9: SPEC_DEVIATION leve — o texto do "Só dali em diante" segue a gramática da confirmação do motor (`a fase 1 fica como está` / `as fases 1 e 2 ficam como estão` / `as fases 1 a N…`) e o nome da fase N+1 vem do **plano** da sala (`reasoning.plan`, pelo `index`), porque o card não traz o nome da fase seguinte; sem plano, sai sem o parêntese. O card `expirado` vindo do histórico (sem 409 nesta tela) mostra "Este contexto não chegou a ser aplicado: a sessão mudou de estado."; o texto da CTX-14 fica para o 409 ao vivo.
- C9: `CanvasView` — `onRewind` (e o próprio sucesso do `refazer`, idempotente) tira de `squadPhases` as fases com índice ≥ K no plano (sem plano, da posição da chave `fase` em diante), volta o plano a `pending` desde K, limpa o `progress` ≥ K e liga a faixa "Refazendo desde a fase K ({nome})…"; a faixa some no primeiro `progress` com `index ≥ K` e no `ended`. O plano é lido por `squadPlanRef` (os handlers do stream são criados uma vez). Placeholder da pausa: "Sessão pausada. Pergunte ou traga um contexto novo…" (PAU-15 do teste ajustado).
- C9 (teste): o mock de `@/lib/env` do `CanvasView.session.test.tsx` ganhou `API_BASE: ""` — sem ele o `askSquadSessionStream` lançava no acesso e caía no `apiFetch`, mascarando o duplo envio. O mock do `PromptBar` ganhou o botão "enviar (teste)" para mandar pelo `onSubmit`.
- C9 (limite, não feito): enquanto o rewind está pendente, um heartbeat `progress` de fase > K (passo antigo ainda em voo) também apagaria a faixa e reacenderia o andamento; conta com a máscara do `FrameTracker` (AD-21) para não emitir. Não roda lint (sem `eslint` instalado no `apps/web`).

## Execution Plan

```
Fase A — fundação (sequencial)
C1 (domínio) ─→ C2 (migration v4_0020 + persistência)

Fase B — núcleo (paralelo após C2)
      ┌→ C3 (motor: apply_rewind + bloco no prompt) ─────────────┐
C2 ───┼→ C4 (classificador + chat) ─→ C5 (escolha) ─→ C6 (rotas) ┼─→ C10 (e2e)
      └→ C7 (stream/detalhe: máscara + frame rewind) ────────────┘

Fase C — front (sequencial)
C6,C7 ─→ C8 (cliente + histórico) ─→ C9 (card + CanvasView)

Fase D — fechamento
C9,C10 ─→ C11 (docs, STATE, nota 43, UAT)
```

## Task Breakdown

### C1: Domínio — `REWINDING`, `RunContext`, `ChatIntent`

**What**: `RunStatus.REWINDING` (em `ACTIVE_STATUSES`); `Run.rewind_from_phase`, `request_rewind(K)`, `apply_rewind()`; `unpause` com AD-20; `pause` recusa `REWINDING`; `legacy_status(REWINDING) = running`. `domain/run_context.py` (`RunContext` + transições, `first_unstarted_phase`, `context_block`). `domain/chat.py`: `ChatIntent`, `ChatReply`, `chat_moment`, textos fixos.
**Where**: `domain/run.py`, `domain/run_context.py` (novo), `domain/chat.py`, `domain/session_summary.py`
**Depends on**: T1 (pausa)
**Requirement**: CTX-04, CTX-08, CTX-09, CTX-11, CTX-13, CTX-14, CTX-16

**Done when**:
- [x] `request_rewind`: `RUNNING → REWINDING` com o lease mantido; `PAUSED` continua `PAUSED` com K; um segundo K fica com o `min`; outros status → `InvalidTransitionError`.
- [x] `apply_rewind`: `current_step_index = K`, `rewind_from_phase = None`; sem rewind pendente → no-op.
- [x] `unpause` com rewind pendente e lease vivo → `REWINDING`; sem lease → `QUEUED`.
- [x] `first_unstarted_phase`: fase em curso com convocação conta como começada; nenhuma sobrando → `len(phases)`; `QUEUED` sem passo → 0.
- [x] `context_block` vazio → `""`; corte por item.
- [x] Testes em `tests/unit/orchestration/domain/test_run*.py`, `test_run_context.py`, `test_chat.py`.

**Tests**: unit · **Gate**: API quick

---

### C2: Persistência — migration `v4_0020_run_context` + repositórios

**What**: migration (CHECK + índice com `REWINDING`, `orch_run.rewind_from_phase`, `orch_run_context`, `orch_chat.intent/effect`); modelos e mappers; `RunContextRepository` (`add`, `get_for_run`, `save`, `list_accepted(run_id, up_to_phase)`, `expire_open`); `StepRepository.delete_for_phases(run_id, keys)`; `lease.release`/`recover_expired` tratam `REWINDING` como `RUNNING`; `_IN_PROGRESS` e `queue_positions` com `REWINDING`; porta e UoW (`uow.contexts`).
**Where**: `migrations/versions/20261117_v4_0020_run_context.py`, `infrastructure/persistence/{own_models,mappers,repositories,lease,unit_of_work}.py`, `ports/outbound/{repositories,unit_of_work}.py`, `tests/fakes/*`
**Depends on**: C1, T2
**Reuses**: `v4_0019_run_paused` (molde CHECK/índice), `test_migration_v4_0019.py`
**Requirement**: CTX-07, CTX-09, CTX-11, CTX-16

**Done when**:
- [x] Upgrade/downgrade (o downgrade aborta com `REWINDING`); `tests/integration/test_migration_v4_0020.py`.
- [x] Integração: `delete_for_phases` leva artefatos e pedidos de gate (CASCADE) e mantém as outras fases; `release` de `REWINDING` → `QUEUED` sem lease; `recover_expired` pega `REWINDING` vencido; claim não toma `QUEUED` de tenant com `REWINDING`; `queue_positions` conta `REWINDING`.
- [x] Teste que enumera os status não terminais e confere os 5 pontos (CHECK, índice, `_IN_PROGRESS`, contagem, `ACTIVE_STATUSES`).
- [x] Fakes (`orchestration_store`, `lease`) com o mesmo comportamento.

**Tests**: integration (pg) + unit (fakes) · **Gate**: API pg

---

### C3: Motor — `apply_rewind` e contexto no prompt [P]

**What**: `PhaseSteps.apply_rewind(run_id, owner)` (transação com fencing; chaves das fases ≥ K + `__deliverable__`) chamado no início de `resume_state`; `PhaseSteps.contexts_for(run_id, i)` lido em cada nó **depois** do `begin`; bloco depois do prior (lente, consolidação, turno, síntese, sem membros) e depois do desafio (enquadramento); entregável com todos os `ACCEPTED`.
**Where**: `engine/phases/steps.py`, `engine/phases/service.py`, `engine/deliverable/{inputs,service}.py`, prompts só se o template precisar de placeholder
**Depends on**: C2
**Reuses**: `gate_adjustments`/`_prior` (molde), harness `phase_harness.py`
**Requirement**: CTX-09, CTX-10, CTX-16

**Done when**:
- [x] Rewind desde K: os passos das fases < K ficam, sem chamada nova; K em diante e o entregável rodam de novo; o gate HITL de uma fase refeita abre de novo.
- [x] Contexto aceito com o worker na fase i entra na fase i+1 do **mesmo** worker (leitura fresca).
- [x] Sem contexto, os prompts são idênticos byte a byte (snapshot dos prompts do harness).
- [x] `REWINDING` durante a chamada → descarta, passo não fecha, `STOPPED`, sem `LeaseLost`.

**Tests**: unit · **Gate**: API quick

---

### C4: Classificador + chat que propõe [P]

**What**: `engine/chat/intent.py` + `prompts/chat/intent_{system,user}.v1.txt` + `chat_prompt_repository()`; `AskSessionChatUseCase -> ChatReply` (momento, classificação, proposta `PROPOSED` + `orch_chat.effect`, aceite direto em `QUEUED`); `GetSessionChatUseCase` com `destino`/`efeito` montado pelo estado do contexto; `fake_gateway` responde `chat_intent`.
**Where**: `application/engine/chat/`, `engine/prompt_files.py`, `use_cases/session_chat.py`, `infrastructure/llm/fake_gateway.py`
**Depends on**: C2
**Reuses**: `call_llm`, `LlmResponseFormat`, gate prompts (molde de repositório)
**Requirement**: CTX-01, CTX-02, CTX-03, CTX-04, CTX-05, CTX-06, CTX-07, CTX-13

**Done when**:
- [x] Pergunta → Q&A, `efeito null`; contexto em `RUNNING`/`PAUSED` → card com N, sugerida só se K < N, sem `fases_anteriores` quando N = 1; `QUEUED` → aceite desde a fase 1.
- [x] Falha/saída inválida → pergunta; `LlmTerminalError` → propaga (502), nada gravado.
- [x] Run `loop`, `WAITING_HUMAN` ou terminal → sem chamada ao classificador.
- [x] `GET /chat` mostra o card `pendente`/`escolhido`/`expirado` conforme a linha.

**Tests**: unit · **Gate**: API quick

---

### C5: Use case da escolha

**What**: `use_cases/choose_context.py` (AD-16/17/18), confirmação gravada no `orch_chat`, evento `RUN_REWIND_REQUESTED` (`messaging.py`), `notify_quietly` quando couber; `cancel_run`: `REWINDING` libera a vaga e `expire_open`; expiração também no fechamento terminal do motor (AD-23).
**Where**: `use_cases/choose_context.py`, `use_cases/cancel_run.py`, `ports/outbound/messaging.py`, fechamento terminal em `engine/phases/steps.py`
**Depends on**: C4
**Reuses**: `pause_run.py` (retry, posse)
**Requirement**: CTX-08, CTX-09, CTX-11, CTX-12, CTX-14, CTX-15

**Done when**:
- [x] Adiante: `since` calculado no clique; corrida com o `begin` do motor relê e recalcula.
- [x] Refazer em `RUNNING` → `REWINDING`; em `PAUSED` → continua `PAUSED` com K.
- [x] 409 (terminal, gate, contexto já escolhido/expirado), 404 (tenant, contexto de outro run), 422 (`desde_fase` inválido).
- [x] Cancelar `REWINDING` notifica e expira os cards abertos.

**Tests**: unit · **Gate**: API quick

---

### C6: Rotas + wiring

**What**: `POST /chat` → `{answer, destino, momento, efeito}`; `GET /chat` → `{role, text, destino, efeito}`; `POST …/context/{context_id}/choice`; facade/container `choose_context`.
**Where**: `interfaces/http/compat_session_run_router.py`, `interfaces/http/dependencies.py`, `bootstrap/container.py`
**Depends on**: C5
**Requirement**: CTX-04, CTX-14, CTX-15

**Done when**:
- [x] Teste de rota dos três corpos e dos 404/409/422 no formato das rotas vizinhas.

**Tests**: unit · **Gate**: API quick

---

### C7: Stream e detalhe — máscara e frame `rewind` [P]

**What**: `build_detail`/`FrameTracker` mascaram as fases ≥ K e o entregável enquanto há rewind pendente num run não terminal; frame `rewind {desde_fase, fase}` (1-based) no evento e na primeira leitura que vê o rewind; `REWINDING` → `running`.
**Where**: `domain/session_stream.py`, `use_cases/session_stream.py`
**Depends on**: C2
**Reuses**: `_pause_frames` (molde)
**Requirement**: CTX-09, CTX-12

**Done when**:
- [x] Antes e depois do `apply_rewind`, o detalhe mostra o mesmo plano (fases ≥ K pendentes).
- [x] Um único `rewind` por pedido; run cancelado em `REWINDING` → só `ended`, sem máscara.

**Tests**: unit · **Gate**: API quick

---

### C8: Front — cliente HTTP e histórico

**What**: tipos `SquadChatEscolhaContexto`, `escolhaContextoDoEfeito`, `chooseSquadSessionContext`, `onRewind` no stream, `chat-historico.ts` reconstrói o card com o estado.
**Where**: `lib/squad-engine.ts`, `lib/chat-historico.ts`
**Depends on**: C6, C7
**Reuses**: `propostaDoEfeito`, `confirmSquadChatProposal`, `onPause`
**Requirement**: CTX-04, CTX-07, CTX-12

**Done when**:
- [x] Testes unitários: parse tolerante do efeito (malformado → sem card), método/path/headers da escolha, `onRewind`, histórico com card `pendente`/`escolhido`/`expirado`.
- [x] `tsc` limpo.

**Tests**: unit · **Gate**: Web quick

---

### C9: Front — `ContextChoiceChatCard` + sala

**What**: o card (AD-15/front), o item no `HubChatPanel`, e a `CanvasView` (empilhar o card, aplicar, mensagem de confirmação, 409 → expirado com o texto de CTX-14, `onRewind` zerando a timeline e mostrando a faixa "Refazendo desde a fase K…", placeholder da pausa novo).
**Where**: `components/ContextChoiceChatCard.tsx` (+ `.test.tsx`), `components/HubChatPanel.tsx`, `types.ts`, `CanvasView.tsx`
**Depends on**: C8
**Reuses**: `ProposalChatCard` (molde), `@aira/ui` `Card`/`Button`/`RadioGroup`/`Select`
**Requirement**: CTX-04, CTX-05, CTX-06, CTX-07, CTX-11, CTX-12, CTX-14

**Done when**:
- [x] `ContextChoiceChatCard.test.tsx`: "Só dali em diante" marcada por padrão; sugerida pré-selecionada com o motivo; sem opção 3 com N = 1; aviso de descarte nas opções 2/3; Aplicar manda `opcao`/`desde_fase` certos; estados `aplicando`/`escolhido`/`expirado`.
- [x] `CanvasView.session.test.tsx` (unitário existente): resposta com `escolha_contexto` empilha o card; `rewind` limpa as fases ≥ K.
- [x] `tsc` limpo.

**Tests**: unit · **Gate**: Web quick

---

### C10: E2E — card até o fim

**What**: `tests/e2e/test_session_context.py`: (a) sessão `graph` na fase 3 → `/chat` com contexto → card → `adiante` → fases 4+ e entregável com o bloco no prompt (`orch_llm_call`), fases 1–3 intactas; (b) `refazer` desde 2 → `REWINDING` → stream `rewind` → fases 2+ refeitas, fase 1 sem chamada nova, segunda sessão do tenant `queued` o tempo todo; (c) na pausa: `refazer` grava, continua `PAUSED`, Retomar roda desde K; (d) escolha depois do cancel → 409 e card `expirado` no `GET /chat`.
**Where**: `tests/e2e/test_session_context.py`
**Depends on**: C3, C6, C7
**Reuses**: `test_session_pause.py`, fakes da fila por tenant
**Requirement**: CTX-01..CTX-16

**Done when**:
- [x] Os quatro cenários passam no Postgres local.

**Tests**: e2e (pg) · **Gate**: API pg

---

### C11: Docs, STATE, nota 43 e UAT

**What**: `docs/deploy.md` (aplicar `v4_0020` antes do squad; squad antes do front); `STATE.md` (D-9..D-12); nota em `docs/handoff-backend/43-…md` dizendo que R9/`NO_PHASE_LEFT_ANSWER` com a sessão em curso foram substituídas pelo card e que `orch_chat.intent/effect` e o `chat_intent` já existem; rastreabilidade da spec. UAT local guiada com o Independent Test de CTX.
**Depends on**: C9, C10
**Requirement**: todos (verificação)

**Tests**: none (manual) · **Gate**: —

---

## Cross-check (Parte 2)

| Task | Depends on | No diagrama | Teste na mesma tarefa |
|---|---|---|---|
| C1 | T1 | início | unit ✅ |
| C2 | C1, T2 | C1→C2 | integration + unit ✅ |
| C3 | C2 | C2→C3 | unit ✅ |
| C4 | C2 | C2→C4 | unit ✅ |
| C5 | C4 | C4→C5 | unit ✅ |
| C6 | C5 | C5→C6 | unit ✅ |
| C7 | C2 | C2→C7 | unit ✅ |
| C8 | C6, C7 | C6,C7→C8 | unit ✅ |
| C9 | C8 | C8→C9 | unit ✅ |
| C10 | C3, C6, C7 | C3,C6,C7→C10 | e2e ✅ |
| C11 | C9, C10 | C9,C10→C11 | manual ✅ |
