# Fila por tenant — Tasks

**Design**: [design.md](design.md) · **Spec**: [spec.md](spec.md)
**Status**: Squad T1–T11 Done (27/10/2026, branch `feat/api-ai-squad-v4-fila-por-tenant`); W1–W3 (web) pendentes

> **Testes.** O `TESTING.md` raiz descreve o layout antigo do api-ai-squad. Para a v4 vale:
> `tests/unit/**` sem dependências (`.venv/bin/pytest <arquivo> -q`) e `tests/integration/**`
> com testcontainers PG18 + Redis (`-m integration`, precisa de Docker). No web, vitest só
> unitário (`pnpm --filter web exec vitest run <arquivo>`), **nunca** testes de tela.
> **Gate = rodar só os arquivos de teste da tarefa**, sem install e sem a suíte inteira.

---

## Execution Plan

Duas MRs, na ordem de deploy do design: **web primeiro**, depois squad, e a migration por último no RDS.

### Fase A — Web (MR 1, independente do squad)

```
W1 ──┬→ W2
     └→ W3
```

### Fase B — Squad: base (paralelo)

```
T1 → T2
T3 [P]
T4 [P]
T5 [P]
T6 [P]
```

### Fase C — Squad: apresentação

```
T5 + T6 ──┬→ T7
          ├→ T8 → T9
          └→ T10
```

### Fase D — Fecho

```
T2, T3, T4, T7, T9, T10 → T11
```

---

## Task Breakdown

### W1: Contrato do front — `queued`, `queue_position`, `onQueue` [P]

**What**: Acrescentar `"queued"` a `SquadStatus` e `queue_position?: number` a
`SquadSessionSummary`/`SquadSessionDetail`. Em `streamSquadSession`, criar `onQueue(q: {status:
"queued" | "running"; position: number})` com listener do evento `queue`. `queued` passa a
contar como ativo em `squad-engine.ts:1456` e em `session-route.ts:47`.
**Where**: `apps/web/src/features/aira-squad/lib/squad-engine.ts`, `lib/session-route.ts`
**Depends on**: None
**Reuses**: listeners `plan`/`gate` de `streamSquadSession`
**Requirement**: FILA-10, FILA-11, FILA-12
**Tools**: Skill `aira-front`

**Done when**:
- [ ] Tipos e handler criados; sessão `queued` roteia para `files`, como `running`
- [ ] `session-route.test.ts` cobre `queued` (criar o arquivo se não existir)
- [ ] `tsc` sem erro no pacote web

**Tests**: unit · **Gate**: `vitest run src/features/aira-squad/lib/session-route.test.ts`

---

### W2: Canvas — estado "Aguardando — N à frente"

**What**: No `CanvasView`, o detail `queued` mostra a mensagem de espera com N
(`mensagemDeAbertura` ganha o caso) e reata o SSE como em `running`. `onQueue` atualiza N, e o
aviso some com `running`. As fases seguem pelo `plan`.
**Where**: `apps/web/src/features/aira-squad/CanvasView.tsx`
**Depends on**: W1
**Reuses**: efeito [B] de reidratação/reatache (l.~1020–1075)
**Requirement**: FILA-12, FILA-13
**Tools**: Skill `aira-front`

**Done when**:
- [ ] Sessão aberta pela URL em `queued` mostra a espera e começa sozinha
- [ ] Handoff da home com `queued` no POST abre direto na espera
- [ ] `tsc` + lint sem erro; conferência manual no localhost (portão do `aira-front`)

**Tests**: none (tela — regra: sem teste de tela) · **Gate**: build/typecheck

---

### W3: Histórico — selo "Na fila" e cancelar [P]

**What**: Em `SquadSessionsActivity`, o card `queued` mostra o selo "Na fila" e a posição.
`canCancel` passa a incluir `queued`.
**Where**: `apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx`
**Depends on**: W1
**Reuses**: selos de `running`/`interrupted` (l.~362–370), fluxo de cancelar (l.~533–590)
**Requirement**: FILA-14, FILA-16
**Tools**: Skill `aira-front`

**Done when**:
- [ ] Card `queued` distinto de "executando"; cancelar disponível
- [ ] `tsc` + lint sem erro

**Tests**: none (tela) · **Gate**: build/typecheck

---

### T1: Migration `v4_0016` + índice no modelo

**What**: Criar a migration `20261027_v4_0016_fila_por_tenant.py` (down_revision = `v4_0015`).
Ela confere as duplicatas, aborta com a lista de tenants e cria
`uq_orch_run_tenant_em_andamento` (único parcial). Declarar o mesmo `Index` em
`own_models.py`.
**Where**: `apps/api-ai-squad/migrations/versions/`, `app/modules/orchestration/infrastructure/persistence/own_models.py`
**Depends on**: None
**Reuses**: padrão das migrations `v4_0012..0015`
**Requirement**: FILA-04, FILA-17

**Done when**:
- [x] `upgrade`/`downgrade` funcionam no PG de teste
- [x] Teste de integração: com duas `RUNNING` do mesmo tenant, o `upgrade` aborta com mensagem
      que cita o tenant; sem duplicatas, o índice existe e um 2º `RUNNING` do tenant viola

**Tests**: integration · **Gate**: `pytest tests/integration/<novo test_migration_v4_0016.py> -m integration`

---

### T2: `claim`/`acquire` por tenant

**What**: Reescrever `PostgresRunLeaseManager.claim` com a cabeça da fila por tenant e o filtro
de tenant livre (SQL do design). No ramo `QUEUED` de `acquire`, aplicar a mesma condição.
`IntegrityError` do índice → `[]`/`False` + log `run_claim_tenant_busy`. Atualizar o docstring
da porta `RunLeaseManager.claim` e o fake `tests/fakes/lease.py` com a mesma regra.
**Where**: `app/modules/orchestration/infrastructure/persistence/lease.py`, `application/ports/outbound/lease.py`, `tests/fakes/lease.py`
**Depends on**: T1
**Reuses**: CTE `MATERIALIZED` atual
**Requirement**: FILA-01, 02, 04, 05, 06, 07, 09, 17

**Done when** (em `tests/integration/runs/test_lease.py`, os existentes seguem verdes):
- [x] Tenant com `RUNNING` não é tomado; o mesmo vale com `WAITING_HUMAN`
- [x] Duas `QUEUED` do mesmo tenant → só a mais antiga é tomada, mesmo com `limit` > 1
- [x] Tenants A (ocupado, fila antiga) e B (livre) → B é tomado
- [x] Run devolvida por `release`/`recover_expired` volta antes das mais novas do tenant
- [x] Dois `claim` concorrentes (`asyncio.gather`, sessões distintas) no mesmo tenant → um vence
- [x] Violação do índice → `[]`, sem exceção
- [x] Legado com 2 `RUNNING` (sem o índice) → nada novo do tenant é tomado

**Tests**: integration · **Gate**: `pytest tests/integration/runs/test_lease.py -m integration`

---

### T3: Scheduler acorda os workers ao liberar a vaga [P]

**What**: No `finally` de `RunScheduler._run_one`, chamar `await self._notify(run_id)` depois
de `_slot_freed.set()`.
**Where**: `app/modules/orchestration/application/engine/scheduler.py`
**Depends on**: None
**Requirement**: FILA-03

**Done when**:
- [x] `test_scheduler.py`: o fim da execução (sucesso e crash) notifica o `WorkNotifier`; uma
      falha do notifier não derruba o loop

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/application/engine/test_scheduler.py -q`

---

### T4: Cancelar e responder HITL acordam os workers [P]

**What**: O `CancelRunUseCase` chama `notify_quietly` depois do commit quando o status anterior
era `WAITING_HUMAN` ou `QUEUED`. Conferir se a resposta HITL (`human_requests.py`,
`session_actions.py`: `WAITING_HUMAN → QUEUED`) já notifica; se não, notificar.
**Where**: `app/modules/orchestration/application/use_cases/cancel_run.py` (+ `human_requests.py`/`session_actions.py` se faltar)
**Depends on**: None
**Reuses**: `notify_quietly` (`_common.py`)
**Requirement**: FILA-03, FILA-06, FILA-08, FILA-16

**Done when**:
- [x] `test_cancel_and_human.py`: cancelar `WAITING_HUMAN`/`QUEUED` notifica; cancelar
      `RUNNING` não (o worker o fará); a resposta HITL notifica

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/application/use_cases/test_cancel_and_human.py -q`

> **Adendo (27/10, decisão do usuário):** `DeleteSessionUseCase` também notifica quando a
> sessão apagada estava ativa (`QUEUED`/`RUNNING`/`WAITING_HUMAN`); coberto em
> `test_session_actions.py` (`test_delete_*_wakes_the_workers`).

---

### T5: `RunRepository.queue_positions` [P]

**What**: Criar `queue_positions(run_ids) -> dict[EntityId, int]` na porta, no adaptador
SQLAlchemy e no fake (`tests/fakes/orchestration_store.py`), com a regra do design (em
andamento do tenant + `QUEUED` anteriores; só para runs `QUEUED`).
**Where**: `application/ports/outbound/repositories.py`, `infrastructure/persistence/repositories.py`, `tests/fakes/orchestration_store.py`
**Depends on**: None
**Requirement**: FILA-11, FILA-15

**Done when**:
- [x] Integração: posição 0 sem ninguém à frente; 1 com uma `RUNNING`; 1 com uma
      `WAITING_HUMAN`; 3 com uma em andamento + duas `QUEUED` anteriores; outro tenant não conta;
      run não `QUEUED` fica fora do dict; lote com várias runs

**Tests**: integration · **Gate**: `pytest tests/integration/runs/<novo test_queue_positions.py> -m integration`

---

### T6: `SessionStatus.QUEUED` + `legacy_status(status, queue_position)` [P]

**What**: Criar `QUEUED = "queued"` e dar a `legacy_status` o parâmetro `queue_position: int =
0`: `QUEUED` com posição > 0 → `queued`; com posição 0 → `running` (FILA-15).
**Where**: `app/modules/orchestration/domain/session_summary.py`
**Depends on**: None
**Requirement**: FILA-10, FILA-15

**Done when**:
- [x] `test_session_summary.py` cobre os dois casos; os chamadores atuais não mudam de
      comportamento (default 0)

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/domain/test_session_summary.py -q`

---

### T7: Histórico com `queued` + `queue_position`

**What**: Na listagem de sessões, buscar `queue_positions` das runs `QUEUED` da página e
preencher `status`/`queue_position` no `SessionSummary` e no schema HTTP da resposta.
**Where**: `application/use_cases/` (summaries), `infrastructure/persistence/session_summaries.py`, `domain/session_summary.py`, schema da rota
**Depends on**: T5, T6
**Requirement**: FILA-10, FILA-11, FILA-14

**Done when**:
- [x] `test_session_summaries.py` (unit): run na fila sai `queued` com posição; run `QUEUED`
      sem ninguém à frente sai `running`, posição 0

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/application/use_cases/test_session_summaries.py -q`

---

### T8: Detalhe da sessão com `queued` + `queue_position`

**What**: `SessionSnapshot` e `SessionDetail` ganham `queue_position`. `load_session` busca a
posição quando a run é `QUEUED`, e `build_detail` usa `legacy_status(run.status, position)`.
Expor o campo no schema HTTP do `GET` de sessão.
**Where**: `domain/session_stream.py`, `application/use_cases/session_stream.py`, schema da rota
**Depends on**: T5, T6
**Requirement**: FILA-10, FILA-11

**Done when**:
- [x] `test_session_stream.py` (use case): detail `queued` com posição; fora da fila
      `queue_position = 0`

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/application/use_cases/test_session_stream.py -q`

---

### T9: Frame SSE `queue` no `FrameTracker`

**What**: Com `queue_position > 0`, emitir `queue {status: "queued", position}` no primeiro
envio e a cada mudança de N, sem `plan`. Na saída da fila, emitir `queue {status: "running",
position: 0}` uma vez e seguir com `plan`/`progress`. Cancelada na fila → `ended interrupted`.
**Where**: `app/modules/orchestration/domain/session_stream.py`
**Depends on**: T8
**Requirement**: FILA-10, FILA-12, FILA-13

**Done when**:
- [x] `tests/unit/orchestration/domain/test_session_stream.py`: as 4 transições acima; uma run
      que nunca esteve na fila não recebe frame `queue` (regressão zero)

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/domain/test_session_stream.py -q`

---

### T10: POST de sessão e rerun respondem `queued` + posição

**What**: `StartSessionUseCase` (sessão nova e reaproveitada) e o rerun (`session_actions.py`
l.154) consultam a posição, se a run é `QUEUED`, e devolvem `status`/`queue_position`. Expor o
campo no schema HTTP.
**Where**: `application/use_cases/start_session.py`, `session_actions.py`, `ports/inbound/runs.py`, schema da rota
**Depends on**: T5, T6
**Requirement**: FILA-10, FILA-11

**Done when**:
- [x] `test_start_session.py` e `test_session_actions.py`: tenant ocupado → `queued` +
      posição; tenant livre → `running`, posição 0

**Tests**: unit · **Gate**: `pytest tests/unit/orchestration/application/use_cases/test_start_session.py tests/unit/orchestration/application/use_cases/test_session_actions.py -q`

---

### T11: Decisão + runbook de deploy

**What**: Registrar o AD da fila por tenant em `apps/api-ai-squad/docs/decisions.md`. Em
`docs/deploy.md`, descrever a ordem web → squad → consulta de duplicatas → `v4_0016`. Atualizar
a rastreabilidade da spec.
**Where**: `apps/api-ai-squad/docs/`, `.specs/features/api-ai-squad-v4-fila-por-tenant/spec.md`
**Depends on**: T2, T3, T4, T7, T9, T10
**Requirement**: FILA-17

**Done when**:
- [x] AD e runbook escritos; spec com o status `Verified` nos requisitos cobertos

**Tests**: none · **Gate**: —

---

## Validação pré-aprovação

### Check 1 — Granularidade

| Task | Entregável único? | OK |
| --- | --- | --- |
| W1 | contrato TS (tipos + 1 handler) em 2 arquivos acoplados | ✅ |
| W2 | 1 componente | ✅ |
| W3 | 1 componente | ✅ |
| T1 | 1 migration (+ espelho no modelo) | ✅ |
| T2 | 1 adaptador (claim/acquire) | ✅ |
| T3 | 1 função | ✅ |
| T4 | 1 use case (+ conferência) | ✅ |
| T5 | 1 método de repositório (porta/adaptador/fake) | ✅ |
| T6 | 1 função de domínio | ✅ |
| T7 | 1 leitura (histórico) | ✅ |
| T8 | 1 leitura (detalhe) | ✅ |
| T9 | 1 classe (`FrameTracker`) | ✅ |
| T10 | 1 resposta (POST/rerun) | ✅ |
| T11 | docs | ✅ |

### Check 2 — Diagrama × `Depends on`

| Task | Depends on (definição) | Diagrama | OK |
| --- | --- | --- | --- |
| W1 | — | raiz da Fase A | ✅ |
| W2 | W1 | W1 → W2 | ✅ |
| W3 | W1 | W1 → W3 | ✅ |
| T1 | — | raiz | ✅ |
| T2 | T1 | T1 → T2 | ✅ |
| T3 | — | [P] | ✅ |
| T4 | — | [P] | ✅ |
| T5 | — | [P] | ✅ |
| T6 | — | [P] | ✅ |
| T7 | T5, T6 | T5+T6 → T7 | ✅ |
| T8 | T5, T6 | T5+T6 → T8 | ✅ |
| T9 | T8 | T8 → T9 | ✅ |
| T10 | T5, T6 | T5+T6 → T10 | ✅ |
| T11 | T2, T3, T4, T7, T9, T10 | Fase D | ✅ |

### Check 3 — Testes co-locados

| Task | Camada | Teste exigido | Na tarefa | OK |
| --- | --- | --- | --- | --- |
| W1 | lib web | unit | `session-route.test.ts` | ✅ |
| W2, W3 | tela web | none (regra do projeto) | typecheck + manual | ✅ |
| T1 | migration | integration | `test_migration_v4_0016.py` | ✅ |
| T2 | persistência | integration | `test_lease.py` | ✅ |
| T3, T4 | aplicação | unit | `test_scheduler.py`, `test_cancel_and_human.py` | ✅ |
| T5 | persistência | integration | `test_queue_positions.py` | ✅ |
| T6, T9 | domínio | unit | `test_session_summary.py`, `test_session_stream.py` | ✅ |
| T7, T8, T10 | aplicação | unit | arquivos de use case citados | ✅ |
| T11 | docs | none | — | ✅ |

**Paralelismo:** os testes de integração (T1, T2, T5) sobem testcontainers e **não** rodam em
paralelo entre si (a mesma máquina Docker). T2 e T5 podem ser escritos em paralelo, mas os
gates rodam em sequência.

## Traceability

| Req | Tasks |
| --- | --- |
| FILA-01, 02, 05 | T2 |
| FILA-03 | T3, T4 |
| FILA-04 | T1, T2 |
| FILA-06, 07, 09 | T2, T4 |
| FILA-08 | T4 |
| FILA-10 | W1, T6, T7, T8, T9, T10 |
| FILA-11 | W1, T5, T7, T8, T10 |
| FILA-12 | W1, W2, T9 |
| FILA-13 | W2, T9 |
| FILA-14 | W3, T7 |
| FILA-15 | T5, T6 |
| FILA-16 | W3, T4 |
| FILA-17 | T1, T2, T11 |
| FILA-18 | T2 (o `tenant_id` gravado na run; teste incluso no `test_lease.py`) |

**Coverage:** 18/18 mapeados.
