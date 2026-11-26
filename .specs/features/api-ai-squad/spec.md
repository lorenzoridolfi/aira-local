# api-ai-squad — Specification

## Problem Statement

O monorepo precisa de um novo serviço `apps/api-ai-squad`: uma API FastAPI assíncrona,
com SQLAlchemy 2.0 async e migrations Alembic, seguindo a **mesma arquitetura hexagonal
do `apps/myapp`**. Hoje `apps/api-ai-squad` está vazio. Esta entrega cria o serviço como
um slice vertical funcional (domínio "squad") pronto para rodar local e para deploy no
pipeline, servindo de base para evoluções futuras do domínio de esquadrões de agentes.

> Nota de escopo: o pacote `ai_squad` (motor LangGraph/"Crew Platform") existente em
> `api-personas-sinteticas-quali/src/ai_squad` **não** faz parte desta entrega. Aqui
> construímos um serviço novo com camada relacional (SQLAlchemy/Alembic), decisão
> explícita do usuário (arquitetura `myapp`, não wrap do motor).

## Goals

- [ ] Novo serviço `apps/api-ai-squad` executável via `uvicorn main:app --app-dir src` com health que valida o banco.
- [ ] Arquitetura hexagonal idêntica ao `myapp` (domain / ports / application / adapters http+persistence / config / dependencies / main).
- [ ] Persistência Postgres async (asyncpg) em schema dedicado `ai_squad`, com pool configurado.
- [ ] Alembic configurado (env.py) com migração inicial versionada criando as tabelas do schema `ai_squad` — sem `create_all` em produção.
- [ ] Slice vertical do domínio Squad+Agent com CRUD mínimo, regras de negócio no domínio e testes (unit + e2e).
- [ ] Serviço deployável: Dockerfile + entrypoint (`alembic upgrade head` + uvicorn) + job no `.gitlab-ci.yml`.
- [ ] Exposto pelo api-gateway sob o domínio `/squad` (proxy Fastify), mantendo o prefixo até o upstream (simétrico ao `/personas`).

## Out of Scope

| Feature | Reason |
| --- | --- |
| Integrar/portar o motor `ai_squad` (LangGraph) | Decisão do usuário: arquitetura `myapp`, serviço novo relacional; grande e divergente |
| Autenticação / RBAC / JWT | CORS e auth são responsabilidade do api-gateway; fora do MVP deste serviço |
| SSE / streaming de eventos | Não faz parte do domínio relacional mínimo |
| LLM / OpenAI / Bedrock | Sem orquestração de agentes reais nesta entrega (só modelagem relacional) |
| Redis / SQS / mensageria | Não requerido pelo slice vertical |
| Deploy real em EKS/ECS (rodar o pipeline) | Entregamos os artefatos de CI; execução do pipeline é operação separada |

---

## User Stories

### P1: Serviço executável com persistência Postgres async ⭐ MVP

**User Story**: Como desenvolvedor da plataforma, quero um serviço `api-ai-squad`
FastAPI async com SQLAlchemy conectado a Postgres, para ter uma base hexagonal
padronizada onde evoluir o domínio de squads.

**Why P1**: Sem a app factory, engine async e composition root não há serviço.

**Acceptance Criteria**:

1. WHEN executo `uvicorn main:app --app-dir src` com `DATABASE_URL` Postgres válido THEN o serviço SHALL subir sem erro e servir `/health`.
2. WHEN chamo `GET /health` THEN o sistema SHALL responder `{"status": "ok"}` (liveness, sem tocar o banco) com 200; e `GET /health/ready` SHALL executar `SELECT 1` e responder 200 quando o banco está acessível (readiness, para o gateway/ALB).
3. WHEN o `DATABASE_URL` não é Postgres THEN a config SHALL rejeitar na inicialização (validação).
4. WHEN o serviço encerra THEN o engine SHALL ser descartado no shutdown (lifespan graceful).

**Independent Test**: Subir a app contra o Postgres do docker-compose e obter 200 em `/health`.

---

### P1: CRUD de Squad com regras de domínio ⭐ MVP

**User Story**: Como consumidor da API, quero criar e consultar squads (com seus agents),
para gerenciar esquadrões de agentes.

**Why P1**: É o slice vertical que prova a arquitetura ponta-a-ponta (http → application → domain → persistence).

**Acceptance Criteria**:

1. WHEN faço `POST /squad` com `{name, description?}` válido THEN o sistema SHALL criar o squad e responder 201 com o recurso.
2. WHEN faço `POST /squad` com um `name` já existente THEN o sistema SHALL responder 409 (SquadNameAlreadyExists).
3. WHEN faço `GET /squad?limit=&offset=` THEN o sistema SHALL responder 200 com página (limit teto 100) ordenada por `created_at desc`.
4. WHEN faço `GET /squad/{id}` de um squad existente THEN o sistema SHALL responder 200 com o squad e seus agents (sem N+1, via selectinload).
5. WHEN faço `GET /squad/{id}` inexistente THEN o sistema SHALL responder 404 (SquadNotFound).

**Independent Test**: Fluxo e2e: criar squad, duplicar (409), listar, buscar por id.

---

### P1: Adicionar Agent a um Squad ⭐ MVP

**User Story**: Como consumidor da API, quero adicionar agents a um squad, para compor o esquadrão.

**Why P1**: Exercita relacionamento 1:N e regra de domínio (fábrica no agregado), espelhando `User.place_order`.

**Acceptance Criteria**:

1. WHEN faço `POST /squad/{id}/agents` com `{name, role}` válido em squad existente THEN o sistema SHALL criar o agent (201) vinculado ao squad.
2. WHEN o `role` é vazio THEN o sistema SHALL rejeitar com 422 (InvalidAgent — regra de domínio).
3. WHEN o squad não existe THEN o sistema SHALL responder 404 (SquadNotFound).

**Independent Test**: Criar squad, adicionar agent, buscar squad e ver o agent na lista.

---

### P2: Exposição via api-gateway sob `/squad`

**User Story**: Como cliente externo (web/SPA), quero acessar o serviço de squads
através do api-gateway em `/squad`, para consumir a API pelo mesmo host/borda dos
demais serviços (auth, personas), com autenticação já aplicada pelo gateway.

**Why P2**: Sem o proxy, o serviço não é alcançável pela borda pública; mas não bloqueia
rodar/validar o serviço isoladamente.

**Acceptance Criteria**:

1. WHEN o gateway recebe `GET|POST /squad/**` THEN SHALL encaminhar ao upstream `API_AI_SQUAD_URL` **mantendo** o prefixo `/squad` (rewritePrefix `/squad`), simétrico ao `/personas`.
2. WHEN o upstream está indisponível THEN o gateway SHALL responder 502 `{code: "UPSTREAM_UNAVAILABLE"}` (padrão dos demais proxies).
3. WHEN a request a `/squad/**` chega sem access token válido THEN o gateway SHALL rejeitar (401) — `/squad` é rota protegida (não isenta como `/auth`).
4. WHEN o gateway está atrás de base-path (`GATEWAY_BASE_PATH=/api`) THEN `/api/squad/**` SHALL rotear corretamente (strip do base-path antes do proxy).

**Independent Test**: Teste do gateway (mock upstream) confirma que `/squad/x` é encaminhado como `/squad/x`; sem token → 401.

---

### P2: Readiness compatível com gateway/ALB

**User Story**: Como plataforma, quero que o serviço exponha `/health/ready`, para o
gateway/ALB aferirem prontidão de forma consistente com os demais upstreams.

**Why P2**: O gateway consulta `<upstream>/health/ready`; o ALB usa `/health` na raiz.

**Acceptance Criteria**:

1. WHEN o gateway/ALB chama `GET /health/ready` THEN o serviço SHALL validar o banco (`SELECT 1`) e responder 200 `{status: "ok"}` quando saudável.
2. WHEN o banco está indisponível THEN `/health/ready` SHALL responder não-200 (degradado/down).
3. `/squad` **não** entra no conjunto crítico de readiness do gateway nesta entrega (evita que o serviço recém-criado derrube o gateway); o endpoint fica pronto para inclusão futura.

**Independent Test**: `GET /health/ready` retorna 200 com DB up; endpoint disponível para o gateway.

---

### P1: Migração inicial Alembic no schema `ai_squad` ⭐ MVP

**User Story**: Como operador, quero migrations versionadas, para provisionar o schema
sem `create_all` em produção.

**Why P1**: Requisito explícito (Alembic) e pré-condição do deploy (`alembic upgrade head`).

**Acceptance Criteria**:

1. WHEN rodo `alembic upgrade head` em um Postgres limpo THEN o Alembic SHALL criar `SCHEMA ai_squad` e as tabelas `squads` e `agents`.
2. WHEN rodo `alembic revision --autogenerate` THEN o env.py SHALL detectar o metadata de `ORMBase` com `include_schemas=True` e `version_table_schema="ai_squad"`.
3. WHEN a app sobe em produção THEN ela SHALL **não** usar `metadata.create_all` (apenas migrations).

**Independent Test**: `alembic upgrade head` num banco vazio e inspecionar `\dt ai_squad.*`.

---

### P2: Serviço deployável (Docker + CI)

**User Story**: Como responsável por deploy, quero Dockerfile, entrypoint e job de CI,
para o serviço entrar no fluxo padrão do monorepo.

**Why P2**: Necessário para deploy, mas não bloqueia rodar/validar local.

**Acceptance Criteria**:

1. WHEN builda a imagem THEN o Dockerfile SHALL usar `python:3.13-slim`, usuário não-root e instalar o pacote via `pip install .`.
2. WHEN o container inicia THEN o `entrypoint.sh` SHALL rodar `alembic upgrade head` e então `uvicorn ... --host 0.0.0.0 --port <PORT>`.
3. WHEN o pipeline roda em `main` THEN SHALL existir `build:api-ai-squad` e o serviço no loop de deploy, seguindo o template dos demais apps.

**Independent Test**: `docker build` da imagem conclui; `grep` confirma o job no `.gitlab-ci.yml`.

---

## Edge Cases

- WHEN `limit` > 100 em `GET /squad` THEN o sistema SHALL rejeitar (validação Query `le=100`).
- WHEN `POST /squad` sem `name` THEN o sistema SHALL responder 422 (validação Pydantic).
- WHEN o banco está indisponível THEN `GET /health/ready` SHALL falhar (não retornar ok); `GET /health` (liveness) permanece 200.
- WHEN dois `POST /squad` concorrentes com mesmo `name` THEN a constraint UNIQUE SHALL garantir unicidade (o 2º falha).

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| SQUAD-01 | P1: Serviço executável | Execute | Verified (smoke uvicorn vs aira-postgres ✓) |
| SQUAD-02 | P1: Serviço executável (health+DB) | Execute | Verified (/health + /health/ready live ✓) |
| SQUAD-03 | P1: CRUD Squad — criar + unicidade | Execute | Verified (unit + e2e + smoke 201/409 ✓) |
| SQUAD-04 | P1: CRUD Squad — listar paginado | Execute | Verified (e2e + smoke ✓) |
| SQUAD-05 | P1: CRUD Squad — get com agents (no N+1) | Execute | Verified (e2e ✓) |
| SQUAD-06 | P1: Adicionar Agent + regras | Execute | Verified (unit + e2e ✓) |
| SQUAD-07 | P1: Alembic schema ai_squad + migração inicial | Execute | Verified (upgrade head live ✓) |
| INFRA-01 | P2: Dockerfile + entrypoint | Execute | Implemented (docker build da imagem não verificado) |
| INFRA-02 | P2: Job .gitlab-ci build+deploy | Execute | Verified (YAML válido ✓) |
| GW-01 | P2: Proxy `/squad` no api-gateway | Execute | Verified (119 testes + tsc ✓) |
| GW-02 | P2: Readiness `/health/ready` (paridade gateway/ALB) | Execute | Verified (live ✓) |

**ID format:** `[CATEGORY]-[NUMBER]`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 11 total, 11 implementados; 10/11 verificados em runtime contra o `aira-postgres` da raiz. Resta apenas o `docker build` da imagem (INFRA-01).

---

## Success Criteria

- [ ] `uvicorn main:app --app-dir src` sobe contra Postgres e `/health` responde 200.
- [ ] Fluxo e2e (criar/duplicar/listar/get squad + add agent + regras 404/409/422) passa.
- [ ] `alembic upgrade head` cria schema `ai_squad` com `squads` e `agents` num banco limpo.
- [ ] `docker build` conclui e `build:api-ai-squad` existe no `.gitlab-ci.yml`.
- [ ] Estrutura de pacotes espelha `myapp` (domain/ports/application/adapters/config/dependencies/main).
- [ ] Gateway encaminha `/squad/**` ao upstream mantendo o prefixo; teste do gateway passa; sem token → 401.
