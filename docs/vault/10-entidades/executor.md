---
tipo: entidade
tags: [execucao, executor, v4]
aliases: [Executor, Worker, BackgroundWorker, RunScheduler, Fila, Lease, Posse, APP_MODE]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/application/engine/scheduler.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/worker/background_worker.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/lease.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/dispatcher.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/run_engine.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/executor.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/degraded.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/work_notifier.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/stream_tickets.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_stream.py
  - apps/api-ai-squad/app/main.py
  - apps/api-ai-squad/app/worker.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/README.md
  - apps/api-ai-squad/docs/decisions.md (T16 a T33, AD-33)
---

# Executor

> [!abstract] Em uma frase
> O executor é o trabalhador de fundo que pega as sessões da fila no banco, entrega cada uma ao [[motor]] certo e cuida para que nenhuma se perca: se ele cai, outro executor continua a sessão de onde ela parou.

## Para que serve

Quando alguém pede uma sessão, a resposta volta na hora: a sessão foi aceita e está na fila. Quem trabalha é o executor, separado do pedido. Isso dá três coisas que a pessoa sente sem ver:

- **A sessão não depende da aba aberta.** Pode fechar o navegador; o executor segue.
- **A sessão não morre com o processo.** Se o servidor reinicia ou cai, a sessão volta para a fila e outro executor a retoma pelas fases já gravadas.
- **Cada cliente tem a sua vez.** O executor só pega a próxima sessão de um cliente quando a anterior terminou ou foi interrompida (a fila por cliente, ver [[sessao]]).

## Como funciona

### O ciclo

```mermaid
flowchart TB
  W([espera aviso ou 5 s]) --> C[pega sessões da fila<br/>até as vagas livres do processo]
  C --> D[entrega cada uma ao motor gravado nela]
  D --> H[renova a posse a cada 40 s<br/>enquanto o motor trabalha]
  D --> F{como terminou}
  F -->|fim, pausa, erro, interrupção| N[avisa os outros executores<br/>a próxima do cliente pode sair]
  F -->|posse perdida| X[para sem gravar nada]
  N --> W
  R([a cada 30 s]) --> V[sessões com posse vencida<br/>voltam à fila]
```

1. **Espera.** O executor dorme até chegar um aviso de trabalho novo ou passar o intervalo de consulta (5 s).
2. **Pega.** Reivindica no banco até o número de vagas livres do processo (4 por padrão). Só pega a sessão mais antiga de cada cliente, e só de cliente sem outra sessão em andamento.
3. **Executa.** Entrega a sessão ao motor gravado nela (`graph` ou `loop`). O motor grava um [[passo]] por unidade de trabalho.
4. **Mantém a posse.** Enquanto o motor trabalha, inclusive esperando o modelo, o executor renova a posse a cada terço da validade.
5. **Solta e avisa.** Ao terminar (concluída, pausada, com erro, interrompida), solta a posse e avisa os demais: a próxima sessão daquele cliente pode estar esperando.

### A posse (lease)

A posse diz quem está executando a sessão e até quando. Ela vale 120 s e é renovada a cada 40 s. Toda gravação do motor confere duas coisas ao mesmo tempo: a versão do run que ele leu e que a posse ainda é dele. Se outro executor tomou a sessão (porque a posse venceu), a gravação do antigo é recusada e ele para sem escrever mais nada. Isso é o **fencing**: um executor atrasado nunca sobrescreve o trabalho de quem o substituiu.

### Recuperação

A cada 30 s (e na subida do processo) o executor procura sessões `RUNNING` com a posse vencida e as devolve à fila. Quem pegar de novo retoma do banco: os passos fechados não rodam outra vez; o passo que ficou aberto é refeito, até 3 tentativas.

### Desligamento gracioso

Ao receber o sinal de parar, o executor deixa de pegar sessões, espera até 60 s as que estão rodando terminarem, cancela as que não terminaram e devolve a posse delas (a sessão volta à fila). Outro processo as retoma do último passo gravado. O tempo de parada do contêiner precisa ser maior que esses 60 s.

### Onde o executor roda

O mesmo código sobe de três jeitos, escolhidos pela variável `APP_MODE`:

| `APP_MODE` | O processo serve | Executor |
|---|---|---|
| `all` (default) | as rotas HTTP | sim, dentro do mesmo processo |
| `api` | as rotas HTTP | não |
| `worker` | nada de HTTP (`python -m app.worker`) | sim, sozinho |

### O Redis é atalho, não fonte de verdade

O estado da sessão mora no Postgres. O Redis só acelera:

| Função | Com Redis | Sem Redis (ou com ele fora do ar) |
|---|---|---|
| Acordar executores | aviso imediato | cada executor consulta o banco a cada 5 s |
| Acordar o acompanhamento da sala | evento imediato | a sala relê o banco a cada intervalo |
| Ticket para abrir o acompanhamento ao vivo | sim | não emite: o acompanhamento ao vivo não abre (503) |
| Idempotência do pedido | atalho validado | só pela coluna `client_request_id` |
| Cache do acervo e semáforo do modelo | sim | lê o banco; semáforo local |

Sem `REDIS_URL` configurado, entram adaptadores degradados; com Redis configurado e caindo, cada adaptador degrada sozinho por um disjuntor (breaker).

## Limites de hoje

Tudo nesta nota já está na `develop` da origin (a fila por cliente é a AD-33, migration `v4_0016`); nada aqui é exclusivo da branch `flint-squad-studio`.

| O quê | Estado |
|---|---|
| Fila no Postgres com `SKIP LOCKED`, várias instâncias | ✅ |
| Uma sessão em andamento por cliente | ✅ |
| Posse com renovação, fencing e recuperação | ✅ |
| Desligamento gracioso que devolve à fila | ✅ |
| Teto de tentativas por sessão inteira | 🟡 não existe: o teto é por passo; uma sessão que derruba o processo sempre no mesmo ponto vira `unrecoverable_error` ou esgota o passo, mas a posse vencida em si nunca falha a sessão |
| Vários processos `api` retomam o mesmo anexo pendente na subida | 🟡 idempotente, mas gasta embedding em dobro |
| Acompanhamento ao vivo sem Redis | 🟡 503 no ticket |

## Relações

- [[motor]]: o que o executor chama.
- [[passo]]: o checkpoint que torna a retomada possível.
- [[sessao]]: o que vai para a fila; fila por cliente e posição.
- [[chaves-da-sessao]]: as colunas de posse e fila.
- [[03-execucao]]: onde o executor entra no encadeamento.

> [!example]- Para devs e agentes de IA
> **Onde mora.**
> - `application/engine/scheduler.py`: `RunScheduler` (só portas): `run_forever`, `_claim`, `_wait`, `_run_one`, `_heartbeat` (a cada `lease_ttl/3`), `_recovery_loop`, `_shutdown`, `_notify`.
> - `infrastructure/worker/background_worker.py`: `BackgroundWorker` (a tarefa asyncio, SIGTERM/SIGINT no modo `worker`; em `all` o lifespan do FastAPI chama `stop`). `worker_crashed` loga sem derrubar o processo.
> - `infrastructure/persistence/lease.py`: `PostgresRunLeaseManager` com `claim` (CTE `MATERIALIZED` + `FOR UPDATE OF r SKIP LOCKED` + `_takeable`: cabeça da fila do tenant e tenant sem `RUNNING`/`WAITING_HUMAN`), `acquire`, `renew`, `release` (run `RUNNING` volta a `QUEUED`), `recover_expired`. Relógio do banco (`now()`), uma transação por operação. Violação de `uq_orch_run_tenant_em_andamento` vira `[]` com log `run_claim_tenant_busy`.
> - `application/engine/dispatcher.py`: `EngineDispatcher` (lê `run.engine`; não toma lease).
> - `app/worker.py` (`python -m app.worker`) e `app/main.py` (recusa `APP_MODE=worker` com HTTP).
> - Degradado: `infrastructure/cache/degraded.py` (`PollingWorkNotifier`, `DisabledRunEventPublisher`, `DisabledRunEventReader`, `DisabledIdempotencyStore`); tickets em `cache/stream_tickets.py` (Lua `GET`+`DEL`, `StreamTicketsUnavailableError` sem Redis).
>
> **Env.** `APP_MODE` (`all`), `WORKER_MAX_CONCURRENT_RUNS` (4), `WORKER_POLL_INTERVAL_SECONDS` (5), `LEASE_TTL_SECONDS` (120), `RECOVERY_INTERVAL_SECONDS` (30), `SHUTDOWN_GRACE_SECONDS` (60), `MAX_STEP_ATTEMPTS` (3), `REDIS_URL`/`REDIS_SECRET_ARN`, `REDIS_BREAKER_*`, `SESSION_LENS_CONCURRENCY` (4, paralelismo dentro de uma sessão `graph`).
>
> **Regras (decisions.md, T16 a T33).** Owner = `hostname:pid:uuid12`. Claim, release de `RUNNING` e recuperação incrementam `version`; `renew` só mexe na expiração. `CancelRun` e a resposta humana gravam com `owner=None`; o motor percebe o cancelamento pelo conflito de versão. Renovação que falha só é posse perdida se o run ainda está `RUNNING`/`QUEUED`. Com todas as vagas ocupadas o executor não consome notificações. O notifier (Redis stream) começa do último id; todos os workers leem todas as notificações e o `SKIP LOCKED` decide quem executa. `CancelledError` (desligamento) devolve a `QUEUED`; exceção inesperada leva a `FAILED` (`unrecoverable_error`).
>
> **Armadilhas.** O stream de eventos expira 24 h após o fim do run. O executor não roda migrations (a v4 não migra no boot; `docs/deploy.md`). `APP_MODE=api` sem nenhum processo `worker`/`all` deixa todas as sessões em `QUEUED` para sempre.
