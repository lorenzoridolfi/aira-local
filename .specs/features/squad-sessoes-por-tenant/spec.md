# Sessões do AI Squad vinculadas ao tenant — Especificação

> Escopo **Large**: DDL + borda de autenticação nova + 8 pontos no store + duas entradas de
> motor (v1/v2) + cliente do front. Design e tasks completos vêm a seguir.

## Problem Statement

As sessões do `api-ai-squad` **não têm vínculo nenhum com tenant**. Não é filtro faltando em
uma rota: `grep -i tenant` em todo `apps/api-ai-squad/` (src, tests, alembic, scripts, docs)
devolve **zero ocorrências** — o conceito não existe no serviço. `GET /squad/sessions`
devolve as sessões de **todos os clientes**, com o texto do desafio; `GET/PATCH/DELETE
/squad/sessions/{id}` operam sobre qualquer sessão por id; e a idempotência por `client_key`
faz um tenant **receber a sessão de outro** quando os dois rodam o mesmo time com o mesmo
desafio.

O `api-personas-sinteticas-quali` já resolveu esse problema no mesmo monorepo, com a mesma
stack (FastAPI + SQLAlchemy async + headers do gateway). Esta feature porta aquele desenho.

## Goals

- [ ] Nenhuma rota do `api-ai-squad` devolve, altera ou apaga sessão de outro tenant — nem
      pelo gateway, nem pela entrada direta do ALB
- [ ] Um `mjv-admin`/`mjv-member` que troca de cliente na interface vê as sessões daquele
      cliente, com a **mesma** semântica das pesquisas Quali (paridade de comportamento)
- [ ] `client_key` deixa de ser um canal de leitura cruzada entre tenants
- [ ] Zero regressão no gate default do serviço (hoje **771 passed, 0 failed**)

## Out of Scope

| Item | Razão |
|---|---|
| Fechar a regra prioridade 10 do ALB | Infra; o papel SSO é read-only. Esta feature torna a porta **inútil** (401 sem identidade), não a fecha. Segue como `project_squad_alb_bypassa_gateway_sem_auth` |
| `tenant_id` no catálogo (`experts`, `squads`, `triage_*`) e no corpus (`crew_*`) | São globais por design — a metodologia e os times são da plataforma, não do cliente. Já auditado como sensível por outro motivo (vazamento de `model`/`persona`), fora desta spec |
| RLS no Postgres para o schema `crew` | O isolamento aqui é de aplicação, como no personas. RLS é decisão de plataforma e mudaria o desenho dos 4 serviços de uma vez |
| Sessões do `api-ai-squad-legacy` (schema `ai_squad`) | Serviço em remoção (deletado no working tree atual) |
| `user_id` na sessão | Decisão C-1: escopo é o tenant, não o usuário |
| Coluna `tenant_id` em `artifacts` / `chat` | Todo acesso a essas tabelas passa por `fetch_session`; denormalizar abriria divergência sem ganho. Ver `SQTEN-05` |

---

## User Stories

### P1: A sessão nasce carimbada com o tenant ⭐ MVP

**User Story**: Como operador da plataforma, quero que toda sessão criada registre a qual
cliente pertence, para que exista o que filtrar.

**Why P1**: sem a coluna, nenhuma outra história tem onde se apoiar.

**Acceptance Criteria**:

1. WHEN a migration é aplicada THEN a tabela `<schema>.sessions` SHALL ter a coluna
   `tenant_id` `TEXT NOT NULL`, indexada, com `server_default`
   `'00000000-0000-0000-0000-000000000000'`
2. WHEN a migration é aplicada sobre linhas existentes THEN todas SHALL ficar com o tenant de
   dev, sem `UPDATE` explícito (o default do servidor É o backfill — decisão C-2)
3. WHEN `POST /squad/sessions` (v1) ou `POST /squad/v2/sessions` cria uma sessão THEN o
   `tenant_id` efetivo do chamador SHALL ser gravado na linha
4. WHEN a migration é revertida (`downgrade`) THEN a coluna e o índice SHALL ser removidos
   sem tocar nas demais

**Independent Test**: aplicar a migration num banco descartável (`-m pg`), inserir uma sessão
pela rota e conferir a coluna preenchida; conferir que uma linha pré-existente ficou com o
tenant de dev.

---

### P1: Resolução do tenant com paridade MJV ⭐ MVP

**User Story**: Como usuário MJV que atende vários clientes, quero que o AI Squad respeite o
cliente que selecionei na interface, para não ver o balde errado de sessões.

**Why P1**: é a decisão C-4 e o que diferencia esta entrega de um filtro ingênuo por header.
Sem ela, todo usuário MJV cai no próprio tenant e a feature entrega isolamento com a
funcionalidade quebrada.

**Acceptance Criteria**:

1. WHEN a requisição traz `x-user-sub` de um usuário de tenant THEN o serviço SHALL resolver o
   tenant por `public.users.tenant_id` (casando `keycloak_id = sub`)
2. WHEN o chamador tem role `mjv-admin` e envia `x-customer-id` THEN o serviço SHALL honrar o
   customer **sem** validar atribuição
3. WHEN o chamador tem role `mjv-member` e envia `x-customer-id` THEN o serviço SHALL exigir
   atribuição em `public.mjv_customer_assignments` e responder **403** quando ausente
4. WHEN o chamador é MJV e **não** envia `x-customer-id` THEN o serviço SHALL usar o customer
   atribuído mais recentemente (`ORDER BY assigned_at DESC`)
5. WHEN `public.*` está inacessível (`OperationalError`) THEN o serviço SHALL responder **503**
   com mensagem opaca, sem nomear banco, schema ou query
6. WHEN o cliente forja `x-app-roles` ou `x-user-sub` direto no ALB THEN — reconhecidamente —
   não há barreira no serviço; a mitigação é o gateway apagar os headers forjados
   (`tenant-context.ts:16-25`) e a pendência do ALB seguir registrada

**Independent Test**: testes de unidade da dependency com um `UserDirectory` fake, cobrindo os
4 caminhos (tenant comum, mjv-admin, mjv-member atribuído, mjv-member não atribuído) + o 503.

---

### P1: Leitura e escrita de sessão só dentro do tenant ⭐ MVP

**User Story**: Como cliente da plataforma, quero que minhas sessões e entregáveis sejam
invisíveis para os outros clientes.

**Why P1**: é o vazamento em si.

**Acceptance Criteria**:

1. WHEN `GET /squad/sessions` é chamado THEN SHALL devolver **apenas** as sessões do tenant
   efetivo, mantendo a ordenação `created DESC`
2. WHEN `GET /squad/sessions/{id}` recebe um id de outro tenant THEN SHALL responder **404**
   com o texto `"sessão não encontrada"` — **não 403**, para não permitir enumerar (é o que o
   personas faz em `entrevista_service.py:57-59`)
3. WHEN `PATCH /squad/sessions/{id}`, `PATCH /squad/sessions/{id}/hitl`,
   `DELETE /squad/sessions/{id}`, `POST /squad/sessions/{id}/approve`,
   `POST/GET /squad/sessions/{id}/chat` ou `POST /squad/sessions/{id}/stream/ticket` recebem
   id de outro tenant THEN SHALL responder **404**, sem efeito colateral algum
4. WHEN qualquer dessas rotas é chamada sem identidade (entrada direta pelo ALB) THEN SHALL
   responder **401** (decisão C-3)
5. WHEN `GET /squad/sessions/{id}/stream` (v1 e v2) é chamado THEN SHALL continuar autenticada
   **só por ticket**, sem exigir header — o `EventSource` não envia nenhum, e o ticket só é
   emitido pela rota que já passou pelo gate de tenant
6. WHEN `/health` ou `/squad/catalog/*` são chamados THEN SHALL permanecer sem exigência de
   tenant (catálogo é global — ver Out of Scope)

**Independent Test**: com duas sessões de tenants diferentes no banco, exercitar as 8 rotas com
a identidade de cada um e conferir 200 no próprio / 404 no alheio / 401 sem header.

---

### P1: A idempotência não atravessa tenant ⭐ MVP

**User Story**: Como cliente, quero que rodar um desafio com o mesmo texto de outro cliente não
me entregue a sessão dele.

**Why P1**: é o único vetor **ativo** — não depende de o atacante conhecer id nenhum. O front
monta a chave como `"${squad}::${challenge}"` (`squad-engine.ts:658`, fixado em
`squad-engine.create.test.ts:43`) e `find_alive_by_client_key` (`store.py:93`) filtra só por
chave + status.

**Acceptance Criteria**:

1. WHEN dois tenants postam o mesmo `client_key` com sessão viva THEN cada um SHALL receber a
   **sua** sessão (ou uma nova), nunca a do outro
2. WHEN o mesmo tenant repete o `client_key` com sessão em `running`/`awaiting` THEN o
   comportamento atual SHALL ser preservado: devolve a existente com `"reused": true`
3. WHEN a sessão anterior do mesmo tenant já terminou (`done`/`error`) THEN SHALL nascer sessão
   nova, como hoje

**Independent Test**: dois POSTs com `client_key` idêntico e identidades de tenants distintos →
dois `session_id` diferentes.

---

### P2: O front envia o cliente selecionado nas rotas do squad

**User Story**: Como usuário MJV, quero que a troca de cliente no seletor valha também no AI
Squad, e não só nas pesquisas Quali.

**Why P2**: sem isto o backend resolve corretamente, mas sempre para o customer *default* do
usuário MJV — o seletor da interface não tem efeito. Não é o vazamento (que já estará fechado),
é a funcionalidade.

**Acceptance Criteria**:

1. WHEN um usuário MJV com customer selecionado chama qualquer rota de sessão do squad THEN o
   cliente SHALL enviar `x-customer-id` com o `currentTenantId` do `TenantProvider`, no mesmo
   padrão de `entrevistas-api.ts:69`
2. WHEN o usuário não é MJV (sem customer atual) THEN o header SHALL ser omitido

**Independent Test**: espionar o `fetch` do `squad-engine` e conferir o header presente/ausente
conforme o `TenantProvider`.

---

### P3: O tenant aparece no registro de execução

**User Story**: Como operador, quero saber de qual cliente é a sessão ao ler o histórico de
execução, para diagnosticar sem abrir o banco.

**Acceptance Criteria**:

1. WHEN o `RunTrace` é emitido THEN SHALL incluir o `tenant_id` da sessão
2. WHEN o `tenant_id` é emitido em log THEN SHALL ser só o identificador — nunca nome de
   cliente, email ou o texto do desafio

---

## Edge Cases

- WHEN a thread worker (`_run_session`) persiste fase/status THEN SHALL escrever **por
  `session_id`**, sem resolver tenant — a autorização já aconteceu na rota que a disparou, e a
  thread não tem `Request`
- WHEN uma sessão pausada em gate é retomada por `approve` THEN o gate de tenant SHALL correr
  **antes** de reacquire da vaga de concorrência, para que um 404 não consuma slot
- WHEN o ticket de stream de um tenant é usado para abrir o stream de outro THEN o `sid` no
  claim SHALL continuar sendo a barreira (o ticket já é por sessão e de uso único)
- WHEN o corpo do erro sai para o cliente THEN SHALL usar a constante
  `SESSAO_NAO_ENCONTRADA` já existente — os 8 pontos que a compartilham não podem divergir
- WHEN `AI_SQUAD_TEST_DB` roda a suíte `-m pg` THEN a migration nova SHALL ser exercitada junto
  das outras 4 (o fixture faz `DROP SCHEMA crew CASCADE`)
- WHEN o gate default (`pytest -q`, sem banco) roda THEN as rotas SHALL ser testáveis com o
  `UserDirectory` substituído por fake via `dependency_overrides`, sem exigir Postgres

---

## Requirement Traceability

| ID | Story | Fase | Status |
|---|---|---|---|
| SQTEN-01 | P1: Sessão carimbada — coluna + migration + backfill por default | Design | Pending |
| SQTEN-02 | P1: Sessão carimbada — `create_session` grava o tenant (v1 e v2) | Design | Pending |
| SQTEN-03 | P1: Resolução — port `UserDirectory` + adapter `public.*` | Design | Pending |
| SQTEN-04 | P1: Resolução — dependency de tenant efetivo (tenant comum, mjv-admin, mjv-member, default; 401/403/503) | Design | Pending |
| SQTEN-05 | P1: Isolamento — filtro por tenant nos 8 acessos do `store.py` | Design | Pending |
| SQTEN-06 | P1: Isolamento — 404 (não 403) em id de outro tenant, nas 8 rotas | Design | Pending |
| SQTEN-07 | P1: Isolamento — 401 sem identidade (fail-closed, entrada do ALB) | Design | Pending |
| SQTEN-08 | P1: Isolamento — streams e `/catalog/*` isentos, e por quê | Design | Pending |
| SQTEN-09 | P1: `find_alive_by_client_key` escopado por tenant | Design | Pending |
| SQTEN-10 | P2: `x-customer-id` no cliente do front (`squad-engine.ts`) | — | Pending |
| SQTEN-11 | ✅ **Resolvido (paridade)**: `sub` presente que não resolve em `public.users` → tenant de dev, como no personas | Design | Pending |
| SQTEN-12 | P3: `tenant_id` no `RunTrace` | — | Pending |
| SQTEN-13 | Suíte: 7 arquivos do **gate default** + 3 do `-m pg` passam a exercitar identidade (ver design) | Design | Pending |

**Cobertura:** 13 requisitos · 13 prontos para design · 0 bloqueados

---

## ✅ SQTEN-11 — resolvido: paridade (decisão C-5)

Um `x-user-sub` presente que **não** resolve em `public.users` cai no tenant de dev
(`00000000-…`), exatamente como no personas (`auth.py:149`). Não é afrouxamento do
fail-closed: a **ausência** de `x-user-sub` continua sendo 401, e é ela que fecha a entrada
direta pelo ALB.

Registrado como pendência conhecida: dois tenants não resolvidos compartilham o balde de dev
e se veem mutuamente. Fecha quando o provisionamento garantir `public.users` para todo `sub`
emitido — a mesma condição que já pende para o personas.

**Acceptance Criteria** (SQTEN-11):

1. WHEN `x-user-sub` está presente mas não casa `public.users.keycloak_id` THEN o tenant
   efetivo SHALL ser `00000000-0000-0000-0000-000000000000`
2. WHEN `x-user-sub` está ausente THEN SHALL ser **401**, sem consultar o banco

---

## Success Criteria

- [ ] Um usuário do tenant A não consegue ler, renomear, excluir nem conversar com qualquer
      sessão do tenant B — provado por teste, nas 8 rotas
- [ ] `POST /squad/sessions` sem header de identidade responde 401 (entrada do ALB fechada na
      aplicação)
- [ ] `client_key` idêntico em tenants distintos gera sessões distintas
- [ ] `mjv-admin` com `x-customer-id` vê as sessões do cliente selecionado; `mjv-member` sem
      atribuição toma 403
- [ ] Gate default segue em **zero falhas**; `-m pg` segue nas mesmas 7 falhas de baseline
      (`test_api_flow.py`, `KeyError: 'session_id'`)
