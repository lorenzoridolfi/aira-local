# Fila por tenant — Design

**Spec**: [spec.md](spec.md) · **Decisões**: [context.md](context.md)
**Status**: Draft

---

## Architecture Overview

A fila **já existe**: toda run nasce `QUEUED` em `orch_run` e o worker a toma com o `claim`
(`FOR UPDATE SKIP LOCKED`, ordem `created_at, id`). A feature acrescenta **um filtro e um
invariante**, e não cria tabela nem fila nova:

1. **Filtro no claim** (`PostgresRunLeaseManager.claim` e o ramo `QUEUED` de `acquire`): só é
   tomável a run que é a **cabeça da fila do seu tenant** (a `QUEUED` mais antiga) **e** cujo
   tenant não tem run `RUNNING`/`WAITING_HUMAN`.
2. **Invariante no banco** (FILA-04): índice único parcial
   `uq_orch_run_tenant_em_andamento ON orch_run(tenant_id) WHERE status IN
   ('RUNNING','WAITING_HUMAN')`. É a rede de segurança para a corrida que o filtro não fecha.
   O claim que esbarrar nele devolve `[]`, e o worker tenta de novo no próximo ciclo.
3. **Acordar ao liberar** (FILA-03): quem libera a vaga notifica o `WorkNotifier` (Redis
   Stream lido por todas as instâncias). Isso acontece no fim da execução no scheduler e no
   cancelamento de run `WAITING_HUMAN`/`QUEUED`.
4. **Status `queued` + `queue_position`** (FILA-10..15): uma consulta conta quem está à frente.
   A camada de apresentação (`legacy_status`) passa a receber a posição. O SSE ganha o frame
   `queue`.

```mermaid
sequenceDiagram
    participant U as Home / Canvas
    participant API as POST /sessions (StartRun)
    participant DB as orch_run
    participant W as Workers (N instâncias)
    U->>API: desafio (tenant T)
    API->>DB: INSERT status=QUEUED
    API->>W: notify (Redis Stream)
    W->>DB: claim: cabeça da fila de T, T sem RUNNING/WAITING_HUMAN
    alt T livre
        DB-->>W: run → RUNNING
    else T ocupado
        DB-->>W: nada de T (segue QUEUED)
        U-->>U: SSE "queue" {position: N}
    end
    W->>DB: run termina (COMPLETED/FAILED/CANCELLED)
    W->>W: notify → todas as instâncias reclamam
    W->>DB: claim pega a próxima cabeça de T
    U-->>U: SSE "queue" {position: 0} → "plan"/"progress"
```

### Por que cabeça da fila + índice parcial (e não advisory lock)

- O adaptador declara "no advisory locks: RDS Proxy friendly" (`lease.py`); mantido.
- **Cabeça da fila** fecha a corrida comum. O worker A trava `run1` (cabeça de T) sem ter feito
  commit. O worker B, no mesmo instante, ainda vê `run1` como `QUEUED`, logo como cabeça de T.
  Ele tenta travá-la, pula por `SKIP LOCKED` e **não** escolhe `run2`, porque `run2` não é
  cabeça. Se A já fez commit quando B trava, o `UPDATE ... WHERE status='QUEUED'` de B é
  reavaliado em READ COMMITTED e não pega nada.
- **Índice único parcial** cobre o resto: o retorno à fila (`resume_after_human`, `release`,
  `recover_expired`) reordena as cabeças, e o legado pode ter duplicatas. Uma violação vira
  `IntegrityError` → `claim` devolve `[]` e loga `run_claim_tenant_busy`. Nunca derruba o worker.
- **Por que não "um por tenant" só na consulta, sem índice**: com 2+ instâncias isso é
  check-then-act, e a spec exige a garantia no banco.

### FILA-17 — legado com 2+ `RUNNING` no tenant

O filtro do claim já resolve o legado: o tenant com qualquer run em andamento não recebe nova,
e as duplicatas terminam sozinhas. Um `CREATE UNIQUE INDEX` falharia sobre esse estado, então o
deploy segue esta ordem:

1. Deploy do squad com o claim novo. Ele funciona **sem** o índice: a guarda contra a violação
   é inofensiva quando o índice não existe.
2. Conferir `SELECT tenant_id, count(*) FROM orch_run WHERE status IN ('RUNNING','WAITING_HUMAN')
   GROUP BY 1 HAVING count(*) > 1` → vazio.
3. Aplicar a `v4_0016`. A migration roda essa mesma consulta e **aborta** com a lista de
   tenants se ela não vier vazia, em vez de deixar o `CREATE INDEX` falhar sem explicação.

A spec é ajustada: FILA-17 passa a "aborta com mensagem clara" no lugar de "não falha".

---

## Code Reuse Analysis

| Componente | Local | Uso |
| --- | --- | --- |
| `PostgresRunLeaseManager` | `infrastructure/persistence/lease.py` | `claim`/`acquire` ganham o filtro; o resto fica intocado |
| `RunScheduler._run_one` | `application/engine/scheduler.py` | `finally` passa a chamar `self._notify(run_id)` (FILA-03) |
| `notify_quietly` | `application/use_cases/_common.py` | cancelamento acorda os workers |
| `CancelRunUseCase` | `application/use_cases/cancel_run.py` | notifica quando a run cancelada era `WAITING_HUMAN`/`QUEUED` |
| `legacy_status` / `SessionStatus` | `domain/session_summary.py` | ganha `QUEUED = "queued"` e a posição |
| `FrameTracker` | `domain/session_stream.py` | novo frame `queue` |
| `SessionStreamUseCase.frames` | `application/use_cases/session_stream.py` | a run em espera já relê a cada `BLOCK_SECONDS` (5 s); a posição anda nesse ritmo, sem mexer no `_wait` |
| `Index(None, "tenant_id", "created_at")` | `own_models.py` | já existe; serve a cabeça da fila e a contagem da posição |
| `streamSquadSession` | `web/.../lib/squad-engine.ts` | `onQueue` no padrão de `onPlan`/`onGate` |

---

## Components

### 1. Claim por tenant — `PostgresRunLeaseManager` (FILA-01..05, 07, 09)

- **Local**: `app/modules/orchestration/infrastructure/persistence/lease.py`
- **`claim(owner, limit, ttl)`**: mesma assinatura, porta inalterada (o docstring da porta é
  ajustado). SQL alvo:

```sql
WITH heads AS (                       -- cabeça da fila de cada tenant
  SELECT DISTINCT ON (tenant_id) id
  FROM orch_run WHERE status = 'QUEUED'
  ORDER BY tenant_id, created_at, id
),
claimable AS MATERIALIZED (
  SELECT r.id FROM orch_run r JOIN heads h ON h.id = r.id
  WHERE r.status = 'QUEUED'
    AND NOT EXISTS (SELECT 1 FROM orch_run a
                    WHERE a.tenant_id = r.tenant_id
                      AND a.status IN ('RUNNING','WAITING_HUMAN'))
  ORDER BY r.created_at, r.id
  LIMIT :limit
  FOR UPDATE OF r SKIP LOCKED
)
UPDATE orch_run SET status='RUNNING', lease_owner=:owner, ... 
WHERE id = claimable.id AND status = 'QUEUED'
RETURNING id, created_at;
```

  Por construção, no máximo **uma run por tenant por claim** (uma cabeça por tenant).
  `IntegrityError` da `uq_orch_run_tenant_em_andamento` → `return []` + log `info`.
- **`acquire(run_id, owner, ttl)`**: o ramo "era `QUEUED`" ganha a mesma condição (cabeça +
  tenant livre). O ramo "já `RUNNING` sob `owner`", que é o caminho normal depois do claim, não
  muda. `IntegrityError` → `False` (o engine já trata isso como `NOT_ACQUIRED`).
- **`release` / `recover_expired`**: escrevem só `RUNNING → QUEUED`, saindo do conjunto do
  índice. Não mudam.
- **Transições do domínio** (`RUNNING → WAITING_HUMAN`, `WAITING_HUMAN → QUEUED`, cancel):
  continuam dentro do conjunto ou saem dele, e não podem violar o índice. Não mudam.

### 2. Acordar ao liberar (FILA-03, FILA-08)

- `RunScheduler._run_one` `finally`: depois de `_slot_freed.set()`, chama `await
  self._notify(run_id)`. Sem isso, as outras instâncias só veriam a vaga no `poll_interval`.
- `CancelRunUseCase`: depois do commit, se o status anterior era `WAITING_HUMAN` ou `QUEUED`,
  chama `notify_quietly`. Uma run `RUNNING` cancelada termina no worker e cai no item acima.
- `WAITING_HUMAN → QUEUED` (resposta HITL): conferir no Execute que `human_requests` e
  `session_actions` já notificam. Se não, notificar.

### 3. Posição na fila — `RunRepository.queue_position` (FILA-11, 15)

- **Local**: porta `application/ports/outbound/repositories.py`, adaptador SQLAlchemy dos runs.
- **Interface**: `async def queue_positions(run_ids: Sequence[EntityId]) -> dict[EntityId, int]`.
  É em lote por causa da listagem do histórico. Só calcula para runs `QUEUED`; as ausentes do
  dict valem 0.
- **Regra**: `posição(r) = #{a do tenant de r : a.status ∈ {RUNNING, WAITING_HUMAN}} +
  #{q do tenant de r : q.status = QUEUED e (q.created_at, q.id) < (r.created_at, r.id)}`.
- **SQL**: uma consulta com `LATERAL`/subselects correlacionados sobre o índice
  `(tenant_id, created_at)`.

### 4. Status `queued` na apresentação (FILA-10, 14, 15)

- `SessionStatus.QUEUED = "queued"`.
- `legacy_status(status, queue_position: int = 0)`: devolve `QUEUED` quando `status is QUEUED`
  e `queue_position > 0`; nos outros casos, o mapa atual. Com `position == 0` continua
  `running` (FILA-15).
- Os chamadores passam a posição:
  - `session_summary` (histórico): `SessionSummaryReader` busca `queue_positions` das runs
    `QUEUED` da página.
  - `build_detail` / `GET` de sessão: `SessionDetail` ganha `queue_position: int | None`, e
    `load_session` busca a posição quando a run é `QUEUED`.
  - `start_session` / `session_actions` (rerun): a resposta do `POST` já sai com `queued` +
    posição, para a home poder abrir o canvas direto na espera.

### 5. Frame SSE `queue` (FILA-10, 12, 13)

- `SessionSnapshot` ganha `queue_position: int`.
- `FrameTracker`: enquanto `queue_position > 0`, emite `queue {"status": "queued", "position":
  N}` no primeiro envio e sempre que N mudar. **Não** emite `plan` enquanto estiver na fila.
  Quando a run sai da fila (`position == 0`), emite `queue {"status": "running", "position":
  0}` uma vez e segue o fluxo atual (`plan`, `progress`, ...).
- Cliente antigo ignora o evento desconhecido (`EventSource` sem listener) e continua vendo
  "executando". O contrato é retrocompatível.
- Cancelada na fila: `ended {"status": "interrupted"}`, como já acontece hoje.

### 6. Front — `apps/web` (FILA-13, 14, 16)

- `lib/squad-engine.ts`: `SquadStatus` ganha `"queued"`. `SquadSessionDetail`/`Summary` ganham
  `queue_position?: number`. `streamSquadSession` ganha `onQueue?: (q: {status; position}) =>
  void`. `isActive` (l.1456) e `session-route.ts` (l.47) tratam `queued` como ativo.
- `CanvasView.tsx`: o estado `queued` mostra "Aguardando — N à frente" no palco/timeline
  (`mensagemDeAbertura` ganha o caso). Reata o SSE como faz em `running`. `onQueue` com
  `running` limpa o aviso, e as fases chegam pelo `plan` normal.
- `library/SquadSessionsActivity.tsx`: o card `queued` mostra o selo "Na fila" e permite
  cancelar (`canCancel` inclui `queued`, FILA-16).
- Os textos passam pelo skill `aira-front` (padrão de UI e textos de interface).

---

## Data Models

### Migration `20261027_v4_0016_fila_por_tenant.py`

```python
def upgrade():
    dup = op.get_bind().execute(sa.text(
        "SELECT tenant_id, count(*) FROM orch_run "
        "WHERE status IN ('RUNNING','WAITING_HUMAN') GROUP BY 1 HAVING count(*) > 1"
    )).all()
    if dup:
        raise RuntimeError(f"tenants com mais de uma run em andamento: {dup} — "
                           "aguarde terminarem (claim novo já impede novas) e reaplique")
    op.create_index("uq_orch_run_tenant_em_andamento", "orch_run", ["tenant_id"],
                    unique=True, postgresql_where=sa.text(
                        "status IN ('RUNNING','WAITING_HUMAN')"))

def downgrade():
    op.drop_index("uq_orch_run_tenant_em_andamento", table_name="orch_run")
```

`own_models.py`: o mesmo `Index(..., unique=True, postgresql_where=...)` em `__table_args__`
mantém o modelo e o banco alinhados (o autogenerate não acusa diferença).

### Contrato HTTP/SSE (aditivo)

| Onde | Antes | Depois |
| --- | --- | --- |
| `status` (summary, detail, POST) | `running\|awaiting\|done\|error\|interrupted` | `+ queued` |
| detail / summary / POST | — | `queue_position: number` (0 fora da fila) |
| SSE | `plan, progress, phase, gate, ended` | `+ queue {status, position}` |

---

## Testing

- **Unit (`-m "not pg"`)**: `legacy_status` com posição; `FrameTracker` (fila → `queue`, sem
  `plan`; posição muda → novo `queue`; sai da fila → `queue running` + `plan`); scheduler
  notifica no `finally`; cancel notifica quando era `WAITING_HUMAN`/`QUEUED`.
- **Integração (`-m pg`, `tests/.../test_lease*.py`)**: tenant ocupado não é tomado; cabeça por
  tenant; dois tenants no mesmo claim; `WAITING_HUMAN` segura; run devolvida (`release`) volta à
  frente; dois `claim` concorrentes do mesmo tenant (duas sessões, `asyncio.gather`) → um vence;
  violação do índice → `[]`; `queue_positions`.
- **Web**: só testes unitários de `squad-engine`/`session-route` (regra de memória: nada de
  testes de tela).
- **Gate**: rodar só os testes alterados (regra de memória), sem a suíte inteira.

## Rollout

Ordem: **web → squad → migration**.

1. **Web primeiro.** Ele aceita `queued`/`queue` mesmo com um backend que nunca os envia. O
   inverso quebra: um front antigo que recebe `status: "queued"` no detail cai no `else` de
   `mensagemDeAbertura` ("parou antes de consolidar") e não reata o SSE.
2. **Squad** (claim + notify + posição + SSE + migration no repo) → develop → homolog → deploy.
3. Com a consulta de duplicatas vazia, aplicar `v4_0016` no RDS (FILA-17).
