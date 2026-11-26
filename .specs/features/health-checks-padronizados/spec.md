# Health Checks Padronizados (4 APIs) Specification

## Problem Statement

As 4 APIs HTTP do monorepo (api-app, api-auth, api-gateway, api-personas) já expõem `GET /health`, mas com **formatos divergentes** (`{service,status,timestamp}` vs `{status,message}`) e **profundidade inconsistente** (gateway agrega só o api-auth; api-app/api-auth respondem "sempre ok" sem checar dependências; só personas checa DB em `/health/db`). As probes do Kubernetes usam `tcpSocket` em vez de HTTP, e o `infra/k8s/10-ingress.yaml` carrega um TODO explícito esperando um `/health` HTTP para o ALB. Precisamos de um contrato único de liveness/readiness em todas as APIs, com checagem de dependências e testes de integração.

## Goals

- [ ] Contrato único de **liveness** (`GET /health`) nas 4 APIs com payload idêntico `{ service, status, timestamp }` (schema canônico de `@aira/shared-types`).
- [ ] **Readiness** (`GET /health/ready`) nas 4 APIs checando dependências reais (Prisma, Redis, DB, upstreams), com `503` quando `down`.
- [ ] Probes do k8s migradas de `tcpSocket` para `httpGet` (`/health` liveness, `/health/ready` readiness) nas 4 APIs + `healthcheck-path: /health` no ingress/ALB.
- [ ] Testes de integração cobrindo liveness e readiness (incl. dependência indisponível) por API.

## Out of Scope

| Feature | Reason |
| ------- | ------ |
| Probes k8s / ALB (infra/k8s) | Fora de escopo por decisão do usuário (2026-06-15) — HLTH-09/HLTH-10 não implementados |
| rag-pipeline-aws | Lambdas via Step Functions — sem servidor HTTP de longa duração; health não se aplica |
| web / docs | SPA/estático — sem endpoint de backend |
| Métricas/observabilidade (Prometheus `/metrics`) | Escopo separado; aqui é só health/probe |
| Autenticação do endpoint | `/health*` permanece público por design (probe de LB/k8s) |
| Dashboard de status agregado no frontend | Não solicitado |

---

## User Stories

### P1: Liveness padronizado nas 4 APIs ⭐ MVP

**User Story**: Como operador de infraestrutura (k8s/ALB), quero que toda API responda `GET /health` com o mesmo payload e sempre `200` enquanto o processo está vivo, para configurar `livenessProbe` HTTP uniforme.

**Why P1**: É o contrato mínimo que destrava as probes HTTP e remove o TODO do ingress.

**Acceptance Criteria**:

1. WHEN um cliente faz `GET /health` em qualquer das 4 APIs THEN o sistema SHALL responder `200` com `{ service: <nome>, status: "ok", timestamp: <ISO-8601> }`.
2. WHEN o payload é validado contra `healthStatusSchema` de `@aira/shared-types` THEN ele SHALL passar (api-personas valida contra a forma equivalente em Pydantic).
3. WHEN o endpoint é chamado sem token THEN o sistema SHALL responder normalmente (rota pública, sem guard).
4. WHEN o processo está no ar mas uma dependência (DB/Redis) está fora THEN `/health` (liveness) SHALL continuar retornando `200 status:"ok"` (não derruba o pod).

**Independent Test**: `curl localhost:{3000,3001,3002,8000}/health` retorna o mesmo formato e `200`.

---

### P1: Readiness com checagem de dependências ⭐ MVP

**User Story**: Como operador de infraestrutura, quero `GET /health/ready` que verifique as dependências críticas de cada API, para o `readinessProbe` tirar o pod do balanceamento quando ele não consegue servir tráfego.

**Why P1**: Sem readiness real, o k8s envia tráfego para pods que ainda não conectaram no banco/redis (regressão conhecida: RDS sobe vazio — ver `project_keycloak_token_exchange`).

**Acceptance Criteria**:

1. WHEN `GET /health/ready` no **api-app** THEN o sistema SHALL executar `SELECT 1` via `PrismaService` e retornar `checks.db: "ok"|"down"`.
2. WHEN `GET /health/ready` no **api-auth** THEN o sistema SHALL fazer `PING` no Redis e retornar `checks.redis: "ok"|"down"`.
3. WHEN `GET /health/ready` no **api-personas** THEN o sistema SHALL checar o banco (`SELECT 1`, reusando a lógica do atual `/health/db`) e retornar `checks.db`.
4. WHEN `GET /health/ready` no **api-gateway** THEN o sistema SHALL agregar os `/health/ready` (ou `/health`) dos upstreams api-auth, api-app e api-personas e retornar `checks` por serviço.
5. WHEN qualquer check obrigatório está `down` THEN o sistema SHALL retornar HTTP `503` com `status: "down"`.
6. WHEN todos os checks estão `ok` THEN o sistema SHALL retornar `200` com `status: "ok"`.
7. WHEN um check secundário (ex.: um upstream não-crítico do gateway) falha mas os críticos estão ok THEN o sistema SHALL retornar `200` com `status: "degraded"`.

**Independent Test**: derrubar o Redis/DB local e ver `/health/ready` retornar `503`; subir e ver `200`.

---

### P2: Probes k8s e ALB migradas para HTTP

**User Story**: Como mantenedor da infra, quero as probes do k8s e o healthcheck do ALB apontando para os endpoints HTTP, para detecção de saúde real em vez de só "porta aberta".

**Why P2**: Depende de P1 estar entregue; é a ativação operacional do contrato.

**Acceptance Criteria**:

1. WHEN os manifests de api-app, api-auth, api-gateway e api-personas são aplicados THEN `livenessProbe` SHALL usar `httpGet /health` e `readinessProbe` SHALL usar `httpGet /health/ready`.
2. WHEN o `10-ingress.yaml` é aplicado THEN `alb.ingress.kubernetes.io/healthcheck-path` SHALL ser `/health` e o comentário TODO SHALL ser removido.

**Independent Test**: `kubectl describe pod` mostra probes `HTTP-GET` e pods ficam `Ready` só após dependências conectadas.

---

### P3: Alias de compatibilidade no api-personas

**User Story**: Como consumidor existente do `/health/db` do personas, quero que a rota continue funcionando, para não quebrar scripts/checagens atuais.

**Why P3**: Compatibilidade retroativa de baixo custo.

**Acceptance Criteria**:

1. WHEN `GET /health/db` é chamado no api-personas THEN o sistema SHALL continuar respondendo (manter como alias do novo readiness ou preservado).

---

## Edge Cases

- WHEN o check de dependência excede timeout (ex.: 3s) THEN o sistema SHALL tratar como `down` e não pendurar a requisição.
- WHEN o gateway não consegue alcançar um upstream (rede) THEN SHALL marcar aquele serviço como `down`/`degraded` sem lançar 500.
- WHEN o timestamp é gerado THEN SHALL ser ISO-8601 UTC válido (`new Date().toISOString()` / `datetime.now(timezone.utc).isoformat()`).
- WHEN há concorrência de probes THEN os checks SHALL ser idempotentes e sem efeitos colaterais (somente leitura).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| HLTH-01 | P1: Liveness padronizado | Design | Pending |
| HLTH-02 | P1: Payload via shared-types | Design | Pending |
| HLTH-03 | P1: Liveness público e resiliente a deps | Design | Pending |
| HLTH-04 | P1: Readiness api-app (Prisma) | Design | Pending |
| HLTH-05 | P1: Readiness api-auth (Redis) | Design | Pending |
| HLTH-06 | P1: Readiness api-personas (DB) | Design | Pending |
| HLTH-07 | P1: Readiness api-gateway (agregação upstreams) | Design | Pending |
| HLTH-08 | P1: 503 quando down / degraded | Design | Pending |
| HLTH-09 | P2: Probes k8s httpGet | Design | Pending |
| HLTH-10 | P2: ALB healthcheck-path /health | Design | Pending |
| HLTH-11 | P1: Testes de integração liveness+readiness | Design | Pending |
| HLTH-12 | P3: Alias /health/db personas | Design | Pending |

**Coverage:** 12 total, 0 mapped to tasks (preenchido na fase Tasks), 0 unmapped.

---

## Success Criteria

- [ ] `curl /health` nas 4 APIs retorna payload idêntico e `200`.
- [ ] `/health/ready` retorna `503` com dependência fora e `200` quando saudável, nas 4 APIs.
- [ ] Probes k8s e ALB usam HTTP; TODO do ingress removido.
- [ ] Suites de teste de integração verdes para liveness e readiness (incl. cenário de dependência indisponível) em api-app, api-auth, api-gateway (Vitest) e api-personas (pytest).
- [ ] `pnpm typecheck && pnpm lint` sem novos erros.
