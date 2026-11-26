# Especificação — Reescrita `api-personas-quali` (hexagonal, drop-in)

> Ver decisões travadas em [context.md](./context.md). Referência do serviço de origem: `apps/api-personas-sinteticas-quali/.specs/codebase/CODE_REFERENCE.md`.

## Problem Statement

O `api-personas-sinteticas-quali` é um serviço grande em camadas cujo acesso a dados (`db.py`), regras e I/O (LLM/Redis/SQS/SSE) estão acoplados e são difíceis de testar isoladamente — a lógica de negócio depende diretamente de SQLAlchemy síncrono e dos SDKs de infraestrutura. Queremos reescrevê-lo como `api-personas-quali` sobre a arquitetura hexagonal do `myapp` (ports & adapters, async, UoW), mantendo **paridade funcional e de contrato** para ser uma **substituta transparente** (mesmo banco `personas`, mesmos endpoints, mesmo gateway trust), entregue de forma **incremental por fatias verticais**.

## Goals

- [ ] Novo app `apps/api-personas-quali` estruturado igual ao `myapp` (domain/ports/application/adapters/config/dependencies/main), 100% async.
- [ ] Paridade de contrato HTTP com o serviço atual (paths, payloads, status codes) — validável endpoint a endpoint.
- [ ] Drop-in no schema `personas` existente (models espelham as tabelas; Alembic reusado).
- [ ] `domain/` e `ports/` sem dependência de framework; regras testáveis com fakes (sem I/O).
- [ ] Suíte de testes em 3 níveis (unit/integration/e2e) cobrindo cada fatia entregue.
- [ ] Qualidade das personas geradas preservada (motor psicográfico portado sem alterar prompts/etapas v3).

## Out of Scope

| Item | Motivo |
|------|--------|
| Frontend `apps/web` | Consome o mesmo contrato; não muda. |
| Lambdas de orquestração | Permanecem; a API só publica SQS e lê Redis (ports). |
| CLI `generate_persona_flow.py` / `main()` do `camada_psicografica` | Caminho standalone morto que duplica lógica. |
| Export/Import SQLite (`/settings/export-db`, `/settings/import-db`) | Legado do banco antigo; avaliar remoção na P3. |
| Migração de dados | Drop-in no mesmo DB (D3); nenhum dado a mover. |
| Deploy/pipeline (GitLab CI, ECS) e cutover em produção | Tratados após aprovação funcional; a spec cobre até "pronto para deploy". |

---

## User Stories

### P1: Núcleo de personas + grupos + geração LLM ⭐ MVP

**User Story**: Como usuário do produto Aira, quero criar/listar/detalhar/excluir personas e grupos e gerar personas sintéticas via LLM, para montar minha base qualitativa — atendido por uma API hexagonal nova, com o mesmo contrato do serviço atual.

**Why P1**: É a fatia vertical mínima que exercita todas as camadas do hexágono (HTTP → application → ports → domain → persistence + adapter LLM) e prova o padrão de ponta a ponta. Sem ela nada mais faz sentido.

**Acceptance Criteria**:

1. WHEN o app sobe THEN o sistema SHALL expor `GET /health` (liveness 200 sem checar deps) e `GET /health/ready` + `/health/db` (503 se o banco falhar) idênticos ao atual.
2. WHEN um request chega sem header `x-user-sub` em rota protegida THEN o sistema SHALL responder 401.
3. WHEN chega com `x-user-*` válido THEN o sistema SHALL resolver `public.users.id` por email (com cache TTL) e isolar dados por `user_id`/`tenant_id` cross-schema, como hoje.
4. WHEN `GET /personas` (e `/personas/` — anti-307) THEN o sistema SHALL listar só as personas do usuário; `POST /personas` cria; `GET /personas/{id}` retorna `PersonaDetalheResponse`; `DELETE /personas/{id}` remove (404 se inexistente/alheia, 409 se em entrevista ativa).
5. WHEN CRUD/agregações de grupos (`GET/POST/PATCH/DELETE /personas/grupos`, `/grupos/{id}/personas`) THEN o sistema SHALL manter o contrato atual (201 na criação, 409 ao deletar grupo com personas em pesquisa ativa, 404 vazio).
6. WHEN operações em massa (`/bulk-delete`, `/bulk-grupo`, `/bulk-export`) THEN o sistema SHALL replicar validações (400 vazio, 409 bloqueadas, JSON p/ 1 e ZIP p/ várias).
7. WHEN geração via LLM (`POST /personas/gerar-atributos`, `/gerar-preview`, `/gerar`, `/gerar-direto`, `/confirmar-preview`) THEN o sistema SHALL executar o pipeline psicográfico v3 (motor portado atrás do port `LLMClient`) e emitir SSE onde o atual emite, com paralelismo async equivalente ao `PERSONAS_CONCURRENCY`.
8. WHEN `POST /personas/gerar-atributos` recebe `quantidade` fora de 1..20 THEN o sistema SHALL responder 400.

**Independent Test**: subir o app apontando para um `personas` de teste, exercitar o fluxo CRUD + `gerar-preview`/`confirmar-preview` via HTTP (ASGITransport com fakes de LLM) e ver personas persistidas e isoladas por usuário; comparar respostas com o serviço atual.

---

### P2: Entrevistas + síntese + exportação PDF

**User Story**: Como usuário, quero iniciar entrevistas (v1 upload e v2 roteiro estruturado com SSE), acompanhar progresso, ver resultados agregados/por-persona, gerar sínteses (bloco/pergunta/geral) e exportar PDF — com o mesmo contrato atual.

**Why P2**: Segunda fatia vertical, depende do núcleo de personas (P1) e do port `LLMClient`, mas adiciona um domínio próprio (entrevistas/sínteses) e streaming SSE de progresso.

**Acceptance Criteria**:

1. WHEN `POST /personas/entrevistas/iniciar` (multipart) THEN o sistema SHALL parsear o roteiro (422 se vazio), criar a entrevista e processar as personas em paralelo (async), como hoje.
2. WHEN `POST /personas/entrevistas/v2/iniciar` e `/v2/gerar` THEN o sistema SHALL responder `StreamingResponse` SSE com eventos `iniciada`/`progress`/`done`/`error` (422 de payload antes do stream).
3. WHEN `GET .../progresso`, `.../resultados`, `.../resultados-por-persona` THEN o sistema SHALL retornar os mesmos shapes agregados (incl. `amostra`), com 404 cross-user/tenant.
4. WHEN `POST .../sintetizar` THEN o sistema SHALL gerar sínteses por bloco/pergunta e a síntese geral via SSE, validando `persona_id` das citações.
5. WHEN `GET .../pdf` THEN o sistema SHALL retornar `application/pdf` (attachment) equivalente ao atual; 404 se inexistente.
6. WHEN CRUD de entrevistas (`GET`/`PUT`/`DELETE` soft, `GET /entrevistas`) THEN o sistema SHALL manter isolamento por tenant e semântica de soft-delete.

**Independent Test**: com personas semeadas (P1), rodar v2 estruturado via SSE com fake de LLM determinístico, verificar respostas/sínteses persistidas e PDF gerado; conferir 404 cross-tenant.

---

### P3: Orquestração assíncrona + SSE tempo-real + settings/processar

**User Story**: Como usuário/lambda, quero disparar geração assíncrona (SQS), consultar status (Redis), receber a lista de grupos em tempo real (SSE por ticket) e usar settings/processar/perguntas/questionários — fechando a paridade total.

**Why P3**: Fecha os módulos restantes e os adapters de infraestrutura (SQS, Redis pub/sub, ticket JWT, callback interno). Depende de P1 (personas) e do padrão de ports de mensageria.

**Acceptance Criteria**:

1. WHEN `POST /personas/orquestracao` (1..20) THEN o sistema SHALL publicar na SQS e retornar `job_id` (202); `GET /orquestracao/{job_id}/status` lê do Redis (404 inexistente, 502 Redis).
2. WHEN a lambda chama `POST /personas/interno/orquestracao/{job_id}/concluido` com `x-internal-token` válido THEN o sistema SHALL persistir as personas idempotentemente (204; 401 token inválido; 502 falha).
3. WHEN `POST /personas/grupos/stream/ticket` e `GET /personas/grupos/stream?ticket=` THEN o sistema SHALL emitir ticket JWT de uso único e abrir SSE (Redis pub/sub) SEM herdar o guard global de auth, como hoje (401 `TicketInvalido`).
4. WHEN `GET/POST /personas/settings*`, `/questionarios/gerar`, `/processar/*`, `/perguntas` THEN o sistema SHALL manter os contratos atuais (com decisão explícita sobre cortar export/import SQLite).

**Independent Test**: mockar SQS/Redis (fakes dos ports), disparar orquestração e status, validar callback interno idempotente e o stream de grupos por ticket.

---

## Edge Cases

- WHEN o banco cai THEN readiness SHALL responder 503 e liveness SHALL seguir 200.
- WHEN `x-user-email` ausente ou sem match em `public.users` THEN rota protegida SHALL responder 401; `OperationalError` na resolução SHALL responder 503.
- WHEN o LLM falha/timeout durante geração SSE THEN o sistema SHALL emitir evento SSE de erro (não 500) e encerrar o stream limpo.
- WHEN o roteiro/pesquisa vem vazio THEN o sistema SHALL responder 422.
- WHEN `quantidade` de geração/orquestração fora de 1..20 THEN 400.
- WHEN ticket SSE expirado/reutilizado/assinatura inválida THEN 401 `TicketInvalido`; falha transitória do Redis no consumo do ticket SHALL ser fail-open (como hoje).
- WHEN persona/grupo/entrevista de outro usuário/tenant THEN 404 (nunca vazar existência).
- WHEN persona está em entrevista ativa THEN delete individual/bulk/grupo SHALL responder 409 com a lista bloqueada.

---

## Requirement Traceability

| Req ID | Story | Fase | Status |
|--------|-------|------|--------|
| PQ-CORE-01 | Scaffold hexagonal + config/async engine + main/lifespan | T01–T03,T08 | ✅ Verified |
| PQ-CORE-02 | Models ORM espelhando `personas` + Alembic drop-in | T04–T05 | ✅ Verified (PG) |
| PQ-CORE-03 | Auth gateway-trust (get_current_user/_id, tenant, internal) | T09 | ✅ Verified |
| PQ-CORE-04 | Health liveness/readiness/db | T08 | ✅ Verified |
| PQ-P1-01 | Domínio Persona/Grupo + erros + ports repos/UoW | T06–T07 | ✅ Verified |
| PQ-P1-02 | Repos + UoW async (personas/grupos + cross-schema users) | T11 | ✅ Verified (PG) |
| PQ-P1-03 | Port `LLMClient` + adapters OpenAI/Azure async | T10 | ✅ Verified |
| PQ-P1-04 | Motor psicográfico portado (camada + gerador v3) | T12–T13 | ✅ Verified |
| PQ-P1-05 | Rotas personas/grupos + schemas + bulk + export | T15 | ✅ Verified (e2e) |
| PQ-P1-06 | Geração SSE (bridge sync→async / async nativo) | T14–T15 | ✅ Verified (e2e) |
| PQ-P2-01 | Domínio Entrevista/Síntese + ports + repos | T17–T18 | ✅ Verified (PG) |
| PQ-P2-02 | Services entrevistas (paralelo async) + resultados/amostra + síntese | T20–T21 | ✅ Verified (PG) |
| PQ-P2-03 | Rotas entrevistas v1/v2 + SSE + PDF + roteiro | T19,T22,T23 | ✅ Verified (e2e) |
| PQ-P3-01 | Ports mensageria (SQS queue, Redis job store, pub/sub, ticket) | T24 | ✅ Verified |
| PQ-P3-02 | Orquestração + interno + grupos-stream tempo-real | T25–T26 | ✅ Verified |
| PQ-P3-03 | Settings + questionários + corte de legado (SQLite) | T27–T28 | ✅ Verified |

**Coverage:** 15/15 requisitos (**CORE + P1 + P2 + P3**) implementados e
verificados — **219 testes verdes** (unit + integração PostgreSQL + e2e
ASGITransport); app sobe via uvicorn com ~40 endpoints. Diferidos abaixo.

**Diferido dentro da P1** (não bloqueia a fatia demonstrável; a detalhar):
- Rotas de geração por arquivo: `/gerar-de-arquivo`, `/interpretar-pesquisa`
  (extração PDF/DOCX/XLSX + `services/persona.py` `_extrair_*`).
- Publicação em tempo real de grupos: `/grupos/stream/ticket` +
  `publicar_mudanca` (pertence à P3 — SSE de grupos).
- E2e do fluxo por arquivo; validação com LLM real (testes usam fakes).

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Success Criteria

- [ ] `apps/api-personas-quali` sobe com `uvicorn` e passa `GET /health`.
- [ ] Fatia P1 demonstrável: CRUD de personas/grupos + `gerar-preview`/`confirmar-preview` via HTTP, isolados por usuário, contra um `personas` de teste.
- [ ] `pytest` verde nos 3 níveis para cada fatia entregue; `domain/` e `ports/` importam zero framework (checável por lint/grep).
- [ ] Respostas idênticas (path/shape/status) às do serviço atual nos endpoints migrados (comparação de contrato).
- [ ] Personas geradas pelo motor portado equivalentes às atuais (mesmas etapas v3, prompts inalterados).
