# Spec — Health/readiness sob o prefixo do serviço (api-auth + api-personas)

- **Status:** Draft — aguardando aprovação para Design/Tasks/Execute
- **Data:** 2026-06-17
- **Escopo:** Médio→Grande (multi-componente, 2 serviços, 2 stacks: Node/NestJS + Python/FastAPI)
- **Conta/Ambiente:** AIRA-DEV `546494700342` (us-east-1), cluster ECS `Aira-Cluster`

## 1. Problema

O readiness agregado do gateway reporta a plataforma como **degradada (503)** mesmo com os
serviços de pé, e gera ruído de **404** nos logs do api-auth a cada ciclo de health.

Evidência coletada em produção (AIRA-DEV):

```
GET https://aira-plataform-gateway.mjvmobile.com.br/api/health/ready  → 503
{"service":"api-gateway","status":"down",
 "checks":{"api-auth":"down","api-app":"ok","api-personas":"down"}}
```

O log trazido pelo usuário (`GET /auth/health/ready → 404`, `service:"api-auth"`) é o sintoma:
uma requisição a `/auth/health/ready` chega ao api-auth e cai em rota inexistente.

## 2. Causa raiz (confirmada — ALB + logs dos serviços, não o gateway)

> **Correção de diagnóstico:** a hipótese inicial (gateway faz strip de prefixo) estava
> errada. A investigação na AWS (regras do ALB + CloudWatch dos serviços) provou que o
> **gateway só está no caminho de `/api/*`**. Os demais prefixos vão **direto** do ALB ao
> serviço.

### 2.1 Roteamento real (ALB `loadBalancer01`, listener HTTPS:443)

```
/auth/*     → AuthTarget     (api-auth:3002)      ← direto, prefixo MANTIDO
/app/*      → AppTarget      (api-app:3001)       ← direto
/personas/* → PersonasTarget (personas:5802)      ← direto, prefixo MANTIDO
/api/*      → GatewayTarget  (api-gateway:3000)   ← único que passa pelo gateway
```

O readiness agregado do gateway (`apps/api-gateway/src/app.ts:24,111-119`) faz
`fetch(${API_<SVC>_URL}/health/ready)` com `API_<SVC>_URL = https://gateway/<prefixo>`
(secret `dev/aira/app`). Como esses fetches saem para o host público, o **ALB** os roteia
direto a cada serviço **com o prefixo**. (O `rewritePrefix` do gateway em `app.ts:143-182`
é praticamente código morto para este fluxo.)

### 2.2 O que cada serviço recebe (provado por CloudWatch)

| Serviço      | Probe efetivo recebido      | Health registrado          | Resultado |
| ------------ | --------------------------- | -------------------------- | --------- |
| **api-app**  | `/health/ready` (ALB remove `/app` para o app — comprovado: `GET /app/xyz` → log `"/xyz"`) | raiz `/health[/ready]` | **200** ✅ |
| **api-auth** | `/auth/health/ready` (prefixo mantido — log do browser: `Cannot GET /auth/health/ready`) | raiz `/health[/ready]` | **404** ❌ |
| **api-personas** | `/personas/health/ready` (log: `GET /personas/health/ready 404`) | raiz `/health[/ready]` | **404** ❌ |

> O strip de `/app` (e a NÃO-remoção de `/auth`/`/personas`) é **assimétrico e específico
> por serviço** no ambiente atual — fica como observação; não vamos uniformizar o ALB aqui.

### 2.3 Restrição crítica: health-check do target group

Os **três** target groups fazem health-check `GET /health` (raiz, HTTP, traffic-port) e
estão `healthy` porque cada serviço serve `/health` na raiz. **Remover/mover a raiz
`/health` derruba o alvo no ALB → ECS recicla a task → serviço cai.** Logo a correção tem
de ser **aditiva** (manter raiz + adicionar prefixo).

**Diagnóstico:** cada serviço precisa servir health **na raiz** (`/health`, p/ o target
group) **e** sob o seu prefixo (`/<svc>/health/ready`, p/ o agregado via ALB). O api-app já
fica verde por outro motivo (ALB remove `/app`). api-auth e api-personas recebem o prefixo
intacto e **não** têm rota prefixada → 404.

## 3. Decisões do usuário

- **Escopo:** corrigir **api-auth E api-personas** (deixar `/api/health/ready` 100% verde).
- **Abordagem:** correção **aditiva** — cada serviço serve health **na raiz** (mantido, p/ o
  target-group health-check) **e** sob o seu prefixo (adicionado, p/ o agregado via ALB
  direto). Sem mexer no agregador, no secret nem no ALB:
  - **api-auth** → manter `/health[/ready]` e adicionar `/auth/health[/ready]`.
  - **api-personas** → manter `/health[/ready]` e adicionar `/personas/health[/ready]`.

## 4. Não-objetivos

- Não alterar o agregador do gateway nem as `API_*_URL` no secret `dev/aira/app`.
- O endpoint público de saúde da plataforma continua sendo `/api/health` e
  `/api/health/ready` (gateway). Os health por-serviço (`/auth/health/ready`, etc.) existem
  para o agregador, não como contrato de uso humano/documentado.
- Não refatorar o roteamento geral do api-auth (AuthController permanece `@Controller('auth')`);
  apenas o `HealthController` muda para `@Controller('auth')`.
- Não tratar a observação lateral `FRONTEND_URL = .../api` (fora de escopo).

## 5. Requisitos

### Funcionais

- **RF-01** — O api-auth DEVE responder health **na raiz E sob `/auth`**:
  `GET /health` + `GET /auth/health` (liveness) e `GET /health/ready` +
  `GET /auth/health/ready` (readiness com PING no Redis), mantendo o shape `ReadinessStatus`
  de `@aira/shared-types`. `service` = `"api-auth"`. A raiz `/health` NÃO pode ser removida
  (target-group health-check, §2.3).
- **RF-02** — O api-personas DEVE responder health **na raiz E sob `/personas`**:
  `GET /health` + `GET /personas/health` e `GET /health/ready` + `GET /personas/health/ready`.
  As rotas raiz e o readiness com check de DB já existem no serviço real
  (`apps/api-personas-sinteticas-quali`); falta **adicionar** o mount sob `/personas`. A raiz
  `/health` NÃO pode ser removida (target-group health-check).
- **RF-03** — Após o deploy, `GET https://gateway/api/health/ready` DEVE retornar **200**
  com `checks: {"api-auth":"ok","api-app":"ok","api-personas":"ok"}` (Redis/DB no ar).
- **RF-04** — O readiness DEVE refletir falha real de dependência: se o Redis (auth) ou a
  dependência do personas estiver fora, o respectivo check retorna `down` e o serviço
  responde **503** no seu `/<prefixo>/health/ready`.

### Não-funcionais / Compatibilidade

- **RNF-01** — A correção é **aditiva**; a raiz `/health` é mantida nos dois serviços porque
  os **target groups do ALB** fazem health-check `GET /health` (raiz) — removê-la derruba o
  alvo (§2.3). k8s (`infra/k8s/*`) usa `tcpSocket` e não pega no caminho do ECS atual; sem
  `HEALTHCHECK` em Dockerfile/compose. Logo não há regressão de probe.
- **RNF-05** — O serviço personas implantado é buildado de **`apps/api-personas-sinteticas-quali`**
  (`.gitlab-ci.yml:37`), **não** de `apps/api-personas-tmp` (snapshot obsoleto — ignorar).
- **RNF-02** — O healthcheck do container ECS do api-auth hoje é trivial (`echo "health check"`),
  portanto não cria dependência na raiz `/health` pelo lado AWS. Não regredir isso.
- **RNF-03** — Sem mudanças destrutivas no Keycloak, no secret ou em infra. Apenas código de
  aplicação + (se necessário) ajuste de probe local/k8s.
- **RNF-04** — Cada serviço corrigido em commit atômico próprio (api-auth e api-personas
  são stacks/repos lógicos distintos).

## 6. Critérios de aceite (verificáveis)

- **CA-01** (RF-01) `curl https://gateway/auth/health/ready` → 200, body com
  `service:"api-auth"`, `checks.redis:"ok"`; e `…/health/ready` (raiz) segue 200.
- **CA-02** (RF-02) `curl https://gateway/personas/health/ready` → 200 com
  `service:"api-personas"`, `checks.db:"ok"`.
- **CA-03** (RF-03) `curl https://gateway/api/health/ready` → 200, três checks `ok`.
- **CA-04** (RF-04) Com Redis derrubado, `/auth/health/ready` → 503 e o agregado reflete `down`.
- **CA-05** (RNF-01) Probes locais/k8s/docker continuam passando (verificado no ambiente local
  e/ou no rollout ECS sem flaps de health).
- **CA-06** Nenhum 404 `/auth/health/ready` novo nos logs do api-auth após o ciclo de readiness.

## 7. Gray areas / pendências para o Design

1. **api-auth — aditivo (resolvido):** `@Get(['health','auth/health'])` e
   `@Get(['health/ready','auth/health/ready'])` no `HealthController` (mantém raiz, adiciona
   `/auth`). Sem mover nada.
2. **personas — aditivo (resolvido):** segundo `app.include_router(health.router,
   prefix="/personas")` no `main.py`, mantendo o mount na raiz. Readiness e check de DB já
   existem no serviço real.
3. **(Dívida, fora de escopo) assimetria de roteamento do ALB:** `/app` é removido antes de
   chegar ao serviço, mas `/auth` e `/personas` não. Uniformizar (no ALB ou no gateway)
   eliminaria a necessidade de servir health sob prefixo, mas é mudança de infra com risco;
   registrado, não será feito agora.

## 8. Rastreabilidade

| Req     | Componente            | Verificação |
| ------- | --------------------- | ----------- |
| RF-01   | apps/api-auth (Health)| CA-01       |
| RF-02   | api-personas (Health) | CA-02       |
| RF-03   | gateway (agregado)    | CA-03       |
| RF-04   | api-auth / personas   | CA-04       |
| RNF-01  | docker/k8s/e2e        | CA-05       |
| —       | logs api-auth         | CA-06       |
