# Deploy do api-ai-squad: porta do container e resiliência do boot

**Escopo:** Medium — feature clara, <10 tarefas, sem decisão arquitetural nova.
**Data:** 2026-07-24
**Origem:** deploy da rev 5 do `AIRA-SQUAD-SERVICE` travado em dev; task `90ada0fba2dd44118f115c1c2e000220` com exit 3.

## Contexto — o que os dados de dev mostram

Levantado direto da conta AIRA-DEV (546494700342), não por inferência:

| Evidência | Fonte |
|---|---|
| App novo sobe em `0.0.0.0:5803` | log da task `b7427137` ("Uvicorn running on http://0.0.0.0:5803") |
| Task def rev 5 mapeia `containerPort 5802`, sem env `API_PORT` | `describe-task-definition` |
| Target group `AiraPl-Squad-FWYTL1OUEUZY` = porta 5802, HC `GET /health`, interval 120s, unhealthy threshold 10 | `describe-target-groups` |
| Regra do ALB prioridade 10 (`/squad`, `/squad/*`) aponta para esse TG | `describe-rules` |
| Deployment rev 5 `IN_PROGRESS` desde 20:37; deployment rev 2 `DRAINING` com 1 task ainda RUNNING | `describe-services` |
| A task "saudável" de 17/07 é um **Apache httpd**, não o squad | log da task `8d12d0f8` (`AH00489 Apache/2.4.68`) |
| Task `90ada0fb` (20:43) morreu com `TimeoutError` no connect asyncpg do lifespan | log da task |
| A **mesma** imagem (`sha256:37a1a98f`) e task def subiram OK 6 min depois (`b7427137`, 20:49) | logs + `describe-tasks` |
| RDS `available`, 7 conexões, CPU ~4%, CPUCreditBalance 576 estável | CloudWatch |
| SG do RDS libera `172.18.32.0/24` (IP da task era `172.18.32.39`); egress do squad `0.0.0.0/0`; NACL allow-all; CloudTrail sem `AuthorizeSecurityGroupIngress` hoje | EC2 + CloudTrail |
| Health check do container é `CMD-SHELL echo "health check"` | task definition |

### Causa raiz 1 — porta (determinística, é o bloqueador)

O `entrypoint.sh` sobe o uvicorn em `${API_PORT:-5803}` e a task definition não define `API_PORT`.
Nada escuta em 5802 dentro do container ⇒ o health check do ALB nunca passa ⇒ com
`unhealthyThreshold=10 × interval=120s` a task leva ~20 min para ser reprovada, o ECS a mata e
recomeça. O deploy nunca conclui e o `/squad/*` continua servido pelo Apache placeholder de 17/07.

O default 5803 do container nasceu de um comentário incorreto (`Dockerfile:33`,
`entrypoint.sh:10`, `README.md:9`) que afirma "alinhada ao gateway/ALB" — a infra real usa 5802.

### Causa raiz 2 — boot sem retry (intermitente, amplifica a 1)

`src/db.py` fixa `CONNECT_TIMEOUT_S = 10` e o `lifespan` chama `store.reconcile_interrupted()`
sem nenhuma tolerância a falha. Um blip de 10s no connect ao RDS derruba a task inteira
(exit 3). Foi exatamente o que aconteceu às 20:43 — a rede e o RDS estavam íntegros.

## Requisitos

- **R1** — O container DEVE escutar na porta 5802, a mesma do `containerPort` da task definition
  e do target group do ALB, sem depender de env var adicional na infra.
- **R2** — `API_PORT` DEVE continuar funcionando como override (nenhuma regressão de contrato).
- **R3** — O desenvolvimento local DEVE permanecer na 5803 (`scripts/dev.mjs` e `scripts/start.mjs`
  já fixam 5803), para não colidir com `api-personas`, que escuta 5802 localmente.
- **R4** — O boot DEVE tolerar falha transiente de conexão ao banco, com retry de backoff
  exponencial e teto de tentativas.
- **R5** — Esgotadas as tentativas, o boot DEVE continuar fail-loud: propagar o erro original
  e sair, com log explícito de cada tentativa.
- **R6** — R4/R5 NÃO podem transformar erro permanente (URL ausente/inválida) em espera longa:
  a validação fail-loud da `DATABASE_URL` continua antes do retry.
- **R7** — Comentários e README que afirmam "5803 alinhada ao gateway/ALB" DEVEM ser corrigidos.

## Fora de escopo (pendências para infra — papel SSO é read-only)

- Health check do container `echo "health check"` sempre passa e mascarou a task morta como
  `HEALTHY`. Deveria ser um `curl -f http://localhost:5802/health`.
- `HealthCheckIntervalSeconds=120` + `UnhealthyThresholdCount=10` ⇒ ~20 min para reprovar um
  target quebrado. Valores muito frouxos para dev.
- Task rev 2 (`DRAINING`) ainda com 1 task RUNNING servindo o Apache placeholder.
- `API_AI_SQUAD_URL` no secret aponta para a raiz do gateway público
  (`https://aira-plataform-gateway.mjvmobile.com.br`), o que faz o gateway fazer hairpin pela
  internet até o ALB. Mesmo padrão do bug já conhecido de `/api/personas`. Observação, não fix.

## Critério de aceite

- `entrypoint.sh` sem override sobe em 5802; com `API_PORT=9999` sobe em 9999 (R1, R2).
- `pnpm --filter api-ai-squad dev` continua em 5803 (R3).
- Teste unitário: uma operação de boot que falha N vezes e depois sucede é retentada com os
  atrasos esperados; uma que falha sempre propaga a exceção original após o teto (R4, R5).
- Suíte `pytest` do app verde e sem novas falhas.

## Verificação em dev (pós-merge em `homolog` e build do pipeline)

1. `describe-target-health` do TG mostra o IP da task nova como `healthy` na porta 5802.
2. `describe-services` mostra o deployment da nova rev com `rolloutState: COMPLETED` e o
   deployment antigo sem tasks.
3. `GET /squad/health` pelo gateway responde 200 com `provider=azure`.
