# Fila de execução por tenant (um motor por cliente) — Specification

**Escopo:** Large — `apps/api-ai-squad` (worker/lease, contrato de sessão) + `apps/web` (canvas).
**Decisões do usuário:** [context.md](context.md) (D-1..D-3, 27/10/2026).

## Problem Statement

Na home (`https://aira-plataform.mjvmobile.com.br/`), cada desafio informado vira um `orch_run`
no api-ai-squad (v4), criado como `QUEUED` e tomado pelo worker. O worker só limita a concorrência
por instância (`WORKER_MAX_CONCURRENT_RUNS`, default 4) e não olha o tenant. Por isso, um mesmo
cliente pode ter vários motores rodando ao mesmo tempo, disputando LLM, custo e cota. Queremos no
máximo **um motor em andamento por tenant**. Os demais desafios desse tenant esperam e rodam por
**ordem de chegada**.

## Goals

- [ ] Um tenant nunca tem mais de uma run "em andamento" (`RUNNING` ou `WAITING_HUMAN`), mesmo
      com várias instâncias de worker.
- [ ] As runs em espera de um tenant começam sozinhas, na ordem de `created_at`, quando a vaga
      do tenant libera.
- [ ] Tenants diferentes não esperam um pelo outro. O limite por instância continua valendo.
- [ ] O usuário vê que o desafio está na fila e quantos estão à frente dele.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Limite configurável por tenant (N > 1 ou por plano) | Pedido é "nenhum motor em andamento" → N = 1 fixo. Ver Deferred. |
| Timeout que expira um `WAITING_HUMAN` esquecido | Decisão D-1 aceita o risco; o destravamento é cancelar a sessão. Ver Deferred. |
| Fila por usuário ou por squad | O recorte pedido é o tenant. |
| Prioridade / furar fila / reordenar | Pedido é ordem de chegada pura. |
| Bloquear a criação do desafio (HTTP 409/429) | Pedido é aceitar e colocar em espera. |
| Chat de follow-up do entregável | Não cria `orch_run`; não ocupa o motor. |

---

## User Stories

### P1: Um motor por tenant, demais em espera por ordem de chegada ⭐ MVP

**User Story**: Como usuário de um cliente, quero que meus desafios rodem um de cada vez para o
meu cliente, na ordem em que foram enviados, para que as execuções não concorram entre si.

**Why P1**: É o pedido.

**Acceptance Criteria**:

1. WHEN um desafio é enviado e o tenant não tem run `RUNNING` nem `WAITING_HUMAN` THEN o worker
   SHALL tomar a run normalmente, sem espera adicional (FILA-01).
2. WHEN um desafio é enviado e o tenant já tem run `RUNNING` ou `WAITING_HUMAN` THEN a nova run
   SHALL ser aceita (`POST` responde como hoje), SHALL ficar `QUEUED` e o worker SHALL NOT
   tomá-la (FILA-02).
3. WHEN a run em andamento do tenant termina (`COMPLETED`, `FAILED` ou `CANCELLED`) THEN o worker
   SHALL tomar a run `QUEUED` mais antiga do tenant (`created_at`, desempate por `id`) e notificar
   os workers sem esperar o polling (FILA-03).
4. WHEN várias instâncias de worker reivindicam ao mesmo tempo THEN o tenant SHALL NOT ficar com
   duas runs `RUNNING`/`WAITING_HUMAN`. O invariante é garantido pelo banco, não só pela consulta
   (FILA-04).
5. WHEN o tenant A tem fila e o tenant B não tem run em andamento THEN a run de B SHALL ser
   tomada, mesmo que a de A seja mais antiga (FILA-05).
6. WHEN a run fica `WAITING_HUMAN` (gate HITL) THEN ela SHALL continuar ocupando a vaga do tenant
   (D-1). WHEN o humano responde e a run volta a `QUEUED` THEN ela SHALL ser a próxima do tenant,
   à frente das runs que chegaram depois dela (FILA-06).
7. WHEN o lease expira (worker morreu) ou o worker desliga e devolve a run a `QUEUED` THEN ela
   SHALL retomar antes das runs mais novas do tenant (FILA-07).
8. WHEN uma run `QUEUED` em espera é cancelada THEN ela SHALL sair da fila sem afetar a run em
   andamento, e a ordem das demais SHALL ser mantida (FILA-08).
9. A regra SHALL valer para toda run do tenant: desafio da home, rerun, Studio e API (D-3)
   (FILA-09).

**Independent Test**: Enviar dois desafios seguidos no mesmo cliente. O segundo fica `QUEUED`
enquanto o primeiro roda e começa sozinho quando o primeiro termina. Um desafio enviado de outro
cliente no meio disso começa na hora. Teste de integração `-m pg` com dois `claim` concorrentes
para o mesmo tenant: só um vence.

---

### P1: Usuário vê "na fila" e a posição ⭐ MVP

**User Story**: Como usuário que enviou um desafio, quero ver que ele está aguardando e quantos
estão à frente, para não achar que travou.

**Why P1**: Sem isso, uma run em espera aparece como "executando" (`QUEUED → running`) e fica
parada sem explicação (D-2).

**Acceptance Criteria**:

1. WHEN a run está `QUEUED` e há run do tenant em andamento ou à frente na fila THEN o status
   legado SHALL ser `queued`, novo no vocabulário (`running | awaiting | done | error |
   interrupted | queued`), em `GET` de sessão, lista do histórico e SSE (FILA-10).
2. WHEN a run está `queued` THEN a resposta SHALL trazer `queue_position`: quantas runs do tenant
   estão à frente, contando a em andamento (1 = só a em andamento à frente) (FILA-11).
3. WHEN a run é tomada pelo worker THEN o SSE da sessão SHALL emitir a transição para `running`,
   e o canvas SHALL começar a mostrar a execução sem recarregar a página (FILA-12).
4. WHEN o canvas abre uma sessão `queued` THEN SHALL mostrar o estado de espera ("Aguardando —
   N à frente"), atualizando N enquanto a fila anda (FILA-13).
5. WHEN o histórico lista uma sessão `queued` THEN o card SHALL mostrar o estado de espera, e não
   "executando" (FILA-14).
6. WHEN a run está `QUEUED` só porque o worker ainda não a pegou (sem ninguém à frente no tenant)
   THEN o status SHALL continuar `running`, como hoje, para não piscar "na fila" a cada desafio
   (FILA-15).

**Independent Test**: Com um desafio rodando, enviar outro pela home. O canvas mostra "Aguardando
— 1 à frente" e passa a executar sozinho quando o primeiro termina.

---

### P2: Cancelar enquanto espera

**User Story**: Como usuário, quero desistir de um desafio que ainda está na fila.

**Why P2**: O cancelamento de run `QUEUED` já existe no domínio (`QUEUED → CANCELLED`). Falta
garantir isso na tela de espera.

**Acceptance Criteria**:

1. WHEN o usuário cancela uma sessão `queued` no canvas THEN a run SHALL ir a `CANCELLED`, e as
   posições das runs atrás dela SHALL diminuir em 1 (FILA-16).

---

## Edge Cases

- WHEN a run em andamento fica `WAITING_HUMAN` e ninguém aprova THEN a fila do tenant SHALL ficar
  parada até aprovar ou cancelar. Esse risco foi aceito em D-1, e o cancelamento destrava
  (FILA-08/FILA-16).
- WHEN o deploy acontece com o tenant já tendo 2+ runs `RUNNING` (legado do paralelismo) THEN o
  sistema SHALL deixá-las terminar e SHALL NOT tomar nova run do tenant até sobrar zero. A
  migration do invariante SHALL abortar com a lista de tenants em violação, e o runbook a aplica
  só depois do deploy do claim novo e com a consulta de duplicatas vazia (FILA-17).
- WHEN o principal é "MJV sem cliente" (`unscoped`) THEN a fila SHALL ser a do `tenant_id` gravado
  na run, ou seja, o tenant do próprio token (FILA-18).
- WHEN o worker toma a vez de um tenant e a run falha no início THEN a vaga SHALL liberar como em
  qualquer término e a próxima SHALL ser tomada (coberto por FILA-03).
- WHEN `client_key` reaproveita uma sessão viva (`find_active_by_client_request_prefix`) THEN
  nenhuma run nova é criada, e a fila não muda (comportamento atual preservado).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| FILA-01 | P1: Um motor por tenant | Execute | Verified — `test_lease.py` (cabeça da fila) |
| FILA-02 | P1: Um motor por tenant | Execute | Verified — `test_lease.py` (`RUNNING`/`WAITING_HUMAN`) |
| FILA-03 | P1: Um motor por tenant | Execute | Verified — `test_scheduler.py`, `test_cancel_and_human.py` |
| FILA-04 | P1: Um motor por tenant | Execute | Verified — `test_migration_v4_0016.py`, `test_lease.py` (concorrência, violação do índice) |
| FILA-05 | P1: Um motor por tenant | Execute | Verified — `test_lease.py` |
| FILA-06 | P1: Um motor por tenant | Execute | Verified — `test_lease.py` (volta do HITL), `test_cancel_and_human.py` |
| FILA-07 | P1: Um motor por tenant | Execute | Verified — `test_lease.py` (`release`, `recover_expired`) |
| FILA-08 | P1: Um motor por tenant | Execute | Verified — `test_cancel_and_human.py`, `test_queue_positions.py` |
| FILA-09 | P1: Um motor por tenant | Execute | Verified — o claim é o único caminho de execução; `test_lease.py` |
| FILA-10 | P1: Na fila + posição | Execute | Verified (backend) — `test_session_summary.py`, `test_session_summaries.py`, `test_session_stream.py`, `test_start_session.py`, `test_session_actions.py`; W1 pendente |
| FILA-11 | P1: Na fila + posição | Execute | Verified (backend) — `test_queue_positions.py` + use cases; W1 pendente |
| FILA-12 | P1: Na fila + posição | Execute | Partial — frame `queue` verificado (`domain/test_session_stream.py`, use case); canvas (W1/W2) pendente |
| FILA-13 | P1: Na fila + posição | Execute | Partial — frames `queue` verificados; tela "Aguardando — N à frente" (W2) pendente |
| FILA-14 | P1: Na fila + posição | Execute | Partial — histórico com `queued` verificado (`test_session_summaries.py`); card (W3) pendente |
| FILA-15 | P1: Na fila + posição | Execute | Verified — `test_session_summary.py`, `test_session_summaries.py`, `test_start_session.py` |
| FILA-16 | P2: Cancelar na fila | Execute | Partial — cancelar `QUEUED` e posições verificados (`test_cancel_and_human.py`, `test_queue_positions.py`); botão (W3) pendente |
| FILA-17 | Edge: legado paralelo | Execute | Verified — `test_migration_v4_0016.py`, `test_lease.py` (legado sem índice); runbook em `docs/deploy.md` |
| FILA-18 | Edge: MJV sem cliente | Execute | Verified — `test_lease.py` (fila = `tenant_id` gravado na run) |

**Coverage:** 18 total, 18 mapped to tasks, 0 unmapped. Squad (T1–T11) concluído em 27/10/2026:
14 Verified e 4 Partial, que esperam só o front (W1–W3, MR do web).

---

## Success Criteria

- [ ] Em hml, dois desafios do mesmo cliente nunca aparecem `RUNNING` juntos em `orch_run`.
      Consulta de verificação: `SELECT tenant_id, count(*) FROM orch_run WHERE status IN
      ('RUNNING','WAITING_HUMAN') GROUP BY 1 HAVING count(*) > 1` → vazio.
- [ ] O segundo desafio começa em ≤ poll interval após o término do primeiro (com a notificação,
      ~imediato).
- [ ] O usuário na fila vê "Aguardando — N à frente" e a transição para execução sem recarregar.

## Deferred

- Limite por tenant configurável (por plano ou env), para N > 1.
- Expirar ou liberar automaticamente um `WAITING_HUMAN` parado há X horas.

## Notas para o Design (não são requisito)

- O ponto de mudança é `PostgresRunLeaseManager.claim` (`infrastructure/persistence/lease.py`).
  Hoje ele pega as `QUEUED` mais antigas globais com `FOR UPDATE SKIP LOCKED`. Precisa pegar a
  mais antiga **por tenant** e só de tenant sem run `RUNNING`/`WAITING_HUMAN`.
- Para FILA-04, considerar um índice único parcial `orch_run(tenant_id) WHERE status IN
  ('RUNNING','WAITING_HUMAN')`. Atenção: ele não pode nascer com o legado de FILA-17 em
  violação, e o adaptador evita advisory locks (RDS Proxy).
- `acquire`, `release` e `recover_expired` também escrevem `RUNNING`/`QUEUED`; todos devem
  respeitar o invariante.
- A resposta a HITL (`resume_after_human`: `WAITING_HUMAN → QUEUED`) solta a vaga por um
  instante. FILA-06 depende de a ordem `created_at` colocá-la à frente.
- A notificação ao terminar a run (FILA-03) deve chamar `WorkNotifier`, se o scheduler ainda não
  faz isso ao liberar o slot.
