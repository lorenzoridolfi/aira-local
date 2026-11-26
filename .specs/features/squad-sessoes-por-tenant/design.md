# Sessões do AI Squad vinculadas ao tenant — Design

**Spec**: `.specs/features/squad-sessoes-por-tenant/spec.md`
**Contexto**: `.specs/features/squad-sessoes-por-tenant/context.md` (decisões C-1..C-5 travadas)
**Status**: Draft

---

## Architecture Overview

Três camadas novas, nenhuma inventada: a resolução do tenant é o `auth.py` do personas
achatado na convenção deste serviço, a coluna é uma migration como as outras 4, e o filtro é
um predicado nos acessos que já existem.

```mermaid
graph TD
    FE["apps/web<br/>squad-engine.ts"] -->|"Bearer + x-customer-id"| GW["api-gateway<br/>tenantContextPlugin"]
    GW -->|"x-user-sub · x-app-roles<br/>x-customer-id (repassado)"| RT
    ALB["ALB regra prio 10<br/>(sem gateway, sem headers)"] -->|"sem identidade"| RT

    subgraph SVC["api-ai-squad"]
        RT["routes/sessions.py<br/>v2/routes/sessions.py"] --> DEP["src/tenant.py<br/>get_resolved_tenant_id"]
        DEP -->|"401 sem sub"| X(["401"])
        DEP --> UD["src/user_directory.py<br/>SQLAlchemyUserDirectory"]
        RT --> ST["store.py<br/>+ predicado tenant_id"]
        ST --> DB[("airadb<br/>schema crew")]
        UD -->|"db.read (mesma engine)"| PUB[("airadb<br/>schema public")]
    end

    TK["stream/{sid}<br/>SSE"] -.->|"ticket, NÃO header"| ST
```

O ponto que faz o desenho funcionar: `UD` e `ST` falam com o **mesmo** `airadb` pela **mesma**
engine — só schemas diferentes. A `DATABASE_URL` vem do secret compartilhado da plataforma
(`README.md:109`) e o `crew` coexiste ali com o `public` e com o `ai_squad` do legado
(`README.md:100-101`). Nada de infra nova, nenhuma segunda conexão.

---

## Pesquisa — o que foi MEDIDO (não inferido)

### M-0 · Linha de base REAL deste checkout (medida na T1, 2026-08-17)

A baseline que `TESTING.md` registra (medida 2026-08-04) **não vale mais neste checkout**.
Medido no venv real (`fastapi 0.140.2`, Python 3.13, Windows/cp1252):

| Gate | Registrado em `TESTING.md` | **Medido na T1** |
|---|---|---|
| quick (`pytest tests -q`) | `771 passed, 169 skipped`, 0 falhas | **15 failed, 1221 passed, 189 skipped** |
| full (`-m pg`) | 7 falhas em `test_api_flow.py` | **59 failed, 130 passed** |

As duas divergências são **pré-existentes e alheias a esta feature** — nenhuma linha de
produto foi tocada quando foram medidas:

1. **quick, 15 falhas** — `test_config_*.py` (14) + `test_corpus_load.py` (1) sobem
   subprocesso com env raspada; em Windows o `import asyncio` precisa de `SystemRoot` para o
   Winsock inicializar e morre com `OSError: [WinError 10106]`. Artefato de ambiente local,
   não do código.
2. **full, 59 falhas** — 43 são corpus (`test_pg_corpus_paridade`, `test_pg_loader`,
   `test_pg_corpus_ingest`, `test_pg_store_corpus`) pedindo `innovation-crew-v3`,
   `comite-de-crise-*` e `squad-inteligencia-estrategica-claro`. O commit `8064037f`
   (*"tira do catalogo os 5 manifestos que ainda nao executam"*) moveu esses 5 manifestos
   para `crew_data/squads-inprogress/`, então o ingestor não os encontra. As outras 16 são
   `test_api_flow.py` (13) + `test_create_idempotency.py` (3) — a família das 7 conhecidas,
   que cresceu junto.

**Dois pré-requisitos de ambiente que a T1 teve de resolver** para o `-m pg` rodar de verdade:

- O database descartável `aira_ai_squad_test` **não existia** no container `aira-postgres`
  (`CREATE DATABASE aira_ai_squad_test`).
- `alembic.ini` tinha acentos e travessões. O `alembic >= 1.18` (o pin é `alembic>=1.13`, e
  resolveu 1.18.5) lê o ini com `encoding="locale"`, que **ignora o UTF-8 mode de propósito**
  (PEP 686) e usa a codepage ANSI — cp1252 nesta máquina. Resultado: `UnicodeDecodeError` na
  fixture `prepared_db`, **185 erros antes do primeiro teste**, e nem `PYTHONUTF8=1` nem
  `-X utf8` resolvem. O arquivo passou a ASCII puro (só comentários mudaram), com o porquê
  registrado no topo dele.

A lista de IDs medida está em `baseline-pg.txt`/`baseline-quick.txt` e é a referência de
comparação de T3..T12. `TESTING.md` é corrigido na T13.

### M-1 · Dependency que levanta 401 vence a validação de body (422)

✅ **Reconfirmada na T1** (2026-08-17) no venv real — `fastapi 0.140.2` / `starlette 1.3.1`,
não o Python global. Os quatro casos saíram `401 / 401 / 422 / 200`, idênticos à medição
original. A T8 segue com a forma planejada.

Experimento em `$CLAUDE_JOB_DIR/tmp/ordem_dep_vs_body.py`, app FastAPI mínimo com uma
dependency de header e um body pydantic obrigatório:

| Requisição | Com dependency | Sem dependency |
|---|---|---|
| body inválido, **sem** header | **401** | 422 |
| body válido, sem header | **401** | — |
| body inválido, **com** header | 422 | 422 |
| body válido, com header | 200 | — |

**Consequência direta no desenho:** `test_create_contract.py` afirma 422 para `squad` ausente,
422 para `challenge` vazio e 404 para squad inexistente — **sem mandar header nenhum**. Com a
dependency, os três viram 401. Não é regressão do produto; é a suíte medindo o portão antigo.
É a razão de existir o SQTEN-13.

⚠ **Medido em `fastapi 0.135.1` / `starlette 0.52.1`** (o Python global desta máquina — não há
`.venv` neste checkout). O serviço pina `fastapi==0.140.2` / `starlette==1.3.1`. A ordem
`solve_dependencies` → body é estável há muitas versões, mas **confirmar na primeira task** que
tocar a suíte, no venv real. Se divergir, a T-1 muda de forma (não o resto do desenho).

### M-2 · Raio de impacto na suíte, por arquivo e por gate

`grep -cE '/squad/(v2/)?sessions'` em `tests/`:

| Arquivo | Chamadas | Gate |
|---|---:|---|
| `test_create_contract.py` | 10 | **default** (zero falhas) |
| `v2/test_boot.py` | 10 | **default** |
| `v2/test_contrato.py` | 9 | **default** |
| `test_nao_vaza_llm.py` | 3 | **default** |
| `v2/test_v2_stream_ticket.py` | 3 | **default** |
| `test_stream_ticket.py` | 2 | **default** |
| `v2/test_sem_gate.py` | 2 | **default** |
| `v2/test_cobertura_do_catalogo.py` | 1 | **default** |
| `test_api_flow.py` | 46 | `-m pg` |
| `test_create_idempotency.py` | 10 | `-m pg` |
| `test_pg_corpus_runtime.py` | 1 | `-m pg` |

**40 chamadas em 8 arquivos do gate default** (que tem de ficar em zero falhas) e **57 em 3 do
`-m pg`** (baseline de 7 falhas conhecidas em `test_api_flow.py`). Não existe
`test_routes_sessions.py` — as rotas de sessão nunca tiveram teste de rota dedicado.

### M-3 · O front já tem o padrão do header

`features/research/services/entrevistas-api.ts:69,77` manda `x-customer-id` a partir do
`currentTenantId` do `TenantProvider`. O `tenantContextPlugin` do gateway **não** apaga
`x-customer-id` (apaga `x-app-role(s)`, `x-tenant-id`, `x-internal-token`, `x-user-name`,
`x-user-sub`, `x-user-email`, `x-gateway-token` — `tenant-context.ts:16-25`), então ele
atravessa até o serviço. É por isso que a resolução do personas funciona e o header puro não.

---

## Code Reuse Analysis

### Componentes a aproveitar

| Componente | Onde | Como usar |
|---|---|---|
| `_resolve_tenant_id` + `get_resolved_tenant_id` | `api-personas.../adapters/http/auth.py:111,152` | **Portar** achatado para `src/tenant.py`. Mesma máquina de decisão (tenant comum, mjv-admin, mjv-member, default), mesmos códigos (401/403/503) |
| `SQLAlchemyUserDirectory` | `api-personas.../adapters/persistence/user_directory.py` | **Portar** para `src/user_directory.py`, trocando o sessionmaker próprio por `db.read` |
| `UserDirectory` (Protocol) | `api-personas.../ports/repositories.py:219` | Copiar o Protocol — é o seam que os testes substituem por fake |
| `db.read(fn)` | `src/db.py:95` | Usar no adapter em vez de abrir sessão própria: traz o `asyncio.shield` que impede vazar conexão asyncpg quando o cliente aborta |
| `_guard(coro)` | `src/routes/_guard.py:17` | **Padrão a seguir, não a reusar** — o texto dele é "catálogo indisponível". A resolução precisa do 503 com mensagem própria (`MSG_SERVICO_INDISPONIVEL` do personas) |
| `Header(default=None)` em rota | `src/routes/catalog.py:117-120` | Precedente **dentro deste serviço** de exigir `x-user-sub` e responder 401 — a capability de editar squad já faz exatamente isso |
| `SESSAO_NAO_ENCONTRADA` | `src/routes/sessions.py:69` | Reusar a constante nos 404 novos; os 8 pontos não podem divergir (é contrato de string com o front) |
| `DEFAULT_DEV_TENANT_ID` | `auth.helpers.ts:163` · `auth.py:40` · `models.py:26` | Mesma constante, quarta cópia. Declarar em `src/tenant.py` |
| `tenantHeaders()` | `web/.../entrevistas-api.ts:73-78` | Copiar o helper para `squad-engine.ts` |
| Migration com schema fail-loud | `alembic/versions/c3d4e5f6a7b8_*.py:33-38` | Molde exato da 5ª migration (é a que adiciona **uma coluna** em `sessions`) |
| `dependency_overrides` como seam | `auth.py:61` (`get_user_directory`) | O mesmo truque resolve os 40 call sites do gate default sem editar chamada nenhuma |

### Concerns que o desenho tem de respeitar

- **`/squad/*` publicado pelo ALB sem auth** — o desenho não fecha a porta (fora de escopo);
  torna-a inútil para sessões via 401. As rotas de catálogo seguem abertas, como hoje.
- **`crew_agents.model` / `persona` são sensíveis** (`models.py:292-302`) — nada neste desenho
  toca a serialização do corpus; nenhum payload novo.
- **Baseline do `-m pg` é 7 falhas, não zero** (`TESTING.md`) — o gate desta feature compara
  conjunto de IDs, não contagem.

---

## Components

### 1 · `src/tenant.py` — resolução do tenant efetivo (NOVO)

- **Purpose**: única fonte da resposta "de qual tenant é este chamador".
- **Location**: `apps/api-ai-squad/src/tenant.py` (flat, como `db.py`/`store.py`/`session_live.py`)
- **Interfaces**:
  - `get_user_directory() -> UserDirectory` — composition seam; substituído por fake nos testes
  - `async get_resolved_tenant_id(request, directory=Depends(get_user_directory)) -> str` — a
    dependency das rotas
  - `DEFAULT_DEV_TENANT_ID: str`, `MJV_ADMIN_ROLE`, `MJV_ROLES`, `MSG_SERVICO_INDISPONIVEL`
- **Dependencies**: `fastapi`, `sqlalchemy.exc.OperationalError`, `src/user_directory.py`
- **Reuses**: `auth.py:111-166` do personas, achatado (sem `CurrentUser` — este serviço não
  precisa de identidade, só de tenant; `x-user-sub` é só a chave da resolução)
- **Decisão de escopo**: **não** porta `get_current_user_id` nem o `TTLCache` de
  `email → users.id`. O AI Squad não grava `user_id` (C-1), então o cache não teria consumidor.
  Nasce sem cache — ver "Tech Decisions".

Máquina de decisão (porte fiel, C-4 + C-5):

```
sem x-user-sub                          → 401 "identidade ausente (x-user-sub)"
roles ∩ {mjv-admin, mjv-member} ≠ ∅
├── x-customer-id presente
│   ├── mjv-admin                       → x-customer-id (sem validar atribuição)
│   └── mjv-member + atribuído          → x-customer-id
│       mjv-member + NÃO atribuído      → 403
└── sem x-customer-id                   → customer_default_mjv(sub) ?? DEV
usuário de tenant                       → tenant_do_usuario(sub) ?? DEV   ← C-5
OperationalError em qualquer ramo       → 503 (mensagem opaca)
```

### 2 · `src/user_directory.py` — adapter cross-schema `public.*` (NOVO)

- **Purpose**: as 3 consultas em `public.*` de que a resolução depende.
- **Location**: `apps/api-ai-squad/src/user_directory.py`
- **Interfaces** (Protocol + impl):
  - `async tenant_do_usuario(keycloak_sub) -> str | None`
  - `async mjv_atribuido(keycloak_sub, customer_id) -> bool`
  - `async customer_default_mjv(keycloak_sub) -> str | None`
- **Dependencies**: `db.read`, `sqlalchemy.text`
- **Reuses**: o SQL literal do personas (`user_directory.py:48-114`), **inclusive o
  `CAST(:customer AS uuid)`** de `mjv_atribuido` — sem ele um `customer_id` malformado vira erro
  de tipo do Postgres em vez de `False`
- **`user_id_por_email` NÃO é portado**: sem consumidor (C-1)
- **Semântica de erro preservada**: os 3 métodos **toleram** falha devolvendo `None`/`False` e
  logam; quem decide o 503 é a camada acima. Divergir aqui trocaria 503 por 500

### 3 · `src/models.py` + 5ª migration — a coluna

- **Purpose**: onde o vínculo mora.
- **Location**: `src/models.py` (`SessionORM`) + `alembic/versions/e5f6a7b8c9d0_sessions_tenant_id.py`
- **Mudança**: `tenant_id: Mapped[str] = mapped_column(Text, nullable=False, server_default=DEFAULT_DEV_TENANT_ID, index=True)`
- **Reuses**: o molde de `c3d4e5f6a7b8` (fail-loud de `CREW_DB_SCHEMA`, índice
  `ix_<schema>_<tabela>_<coluna>`)
- **`server_default` É o backfill** (C-2): as linhas existentes ganham o tenant de dev sem
  `UPDATE`, num passo. O `server_default` **fica** na coluna de propósito — é o que mantém
  compatível qualquer INSERT que ainda não passe o campo (nenhum, depois da T-4, mas o custo de
  deixar é zero e o de tirar é uma migration extra)
- **`artifacts` e `chat` não ganham coluna**: todo acesso a elas passa por `fetch_session`, que
  já será escopado. Denormalizar abriria divergência sem ganho

### 4 · `src/store.py` — o predicado, e a separação que faz o desenho ser seguro

⚠ **O ponto mais delicado de todo o desenho.** `get_session(sid)` tem hoje **dois tipos** de
chamador:

| Chamador | Autorizado por | Tem tenant? |
|---|---|---|
| as 8 rotas de sessão | header do gateway | **sim** |
| gerador SSE (`stream_session`, v1 e v2) | **ticket** de uso único | **não** |
| worker em thread (`_ao_vivo` watchdog) | já autorizado na criação | **não** |

Exigir tenant em `get_session` **quebraria o SSE**. Usar a versão sem tenant nas rotas **não
isolaria nada**. Então a função se divide, e o nome carrega o aviso:

| Assinatura nova | Quem usa |
|---|---|
| `get_session_sem_escopo(sid)` (era `get_session`) | SSE + watchdog. Docstring: *"NÃO autoriza — só para contextos já autorizados por ticket"* |
| `get_session(sid, tenant_id)` | as 8 rotas |
| `list_sessions(tenant_id)` | `GET /sessions` |
| `rename_session(sid, challenge, tenant_id) -> bool` | `PATCH /sessions/{id}` |
| `delete_session(sid, tenant_id) -> bool` | `DELETE /sessions/{id}` |
| `set_hitl(sid, value, tenant_id) -> bool` | `PATCH /sessions/{id}/hitl` |
| `get_resume_info(sid, tenant_id)` | `POST /sessions/{id}/approve` |
| `get_chat(sid, tenant_id)` | `GET /sessions/{id}/chat` — **hoje esta rota não checa nada** |
| `find_alive_by_client_key(client_key, tenant_id)` | criação, v1 e v2 |
| `create_session(..., tenant_id)` | criação, v1 e v2 |

**Não recebem tenant, de propósito** (lado do worker, por `sid`, já autorizado na admissão):
`set_status`, `set_readout`, `set_deliverable`, `set_gate`, `clear_gate`, `add_adjustment`,
`add_artifact`, `add_chat`, `get_hitl`, `fetch_adjustments`, `reconcile_interrupted`. Nenhum é
alcançável por HTTP sem passar por uma rota já escopada.

**O nome `get_session` fica com a versão SEGURA** (a que exige tenant), e a insegura ganha
sufixo. É deliberado: um call site novo que esqueça o tenant não compila (`TypeError`), em vez
de silenciosamente vazar. O inverso — deixar o nome curto na insegura — é como o bug volta.

### 5 · `src/routes/sessions.py` + `src/v2/routes/sessions.py` — as rotas

Todas ganham `tenant_id: str = Depends(get_resolved_tenant_id)`, **exceto** os dois
`GET .../stream` (ticket-only, ver componente 4) e nada em `catalog`/`triage`/`health`.

| Rota | Mudança |
|---|---|
| `POST /sessions` (v1) e `POST /v2/sessions` | dependency; passa tenant a `find_alive_by_client_key` e a `create_session` |
| `GET /sessions` | dependency; `list_sessions(tenant_id)` |
| `GET /sessions/{sid}` | dependency; `get_session(sid, tenant_id)` → 404 |
| `PATCH /sessions/{sid}` | dependency; `rename_session(..., tenant_id)` → 404 |
| `PATCH /sessions/{sid}/hitl` | dependency; `set_hitl(..., tenant_id)` → 404 |
| `DELETE /sessions/{sid}` | dependency; `delete_session(sid, tenant_id)` → 404 |
| `POST /sessions/{sid}/approve` | dependency; gate **antes** do `try_acquire` |
| `POST /sessions/{sid}/chat` | dependency; `get_session(sid, tenant_id)` → 404 |
| `GET /sessions/{sid}/chat` | dependency; `get_chat(sid, tenant_id)` → 404 — **rota que hoje não checa nada** |
| `POST /sessions/{sid}/stream/ticket` (v1 e v2) | dependency; `get_session(sid, tenant_id)` → 404 |
| `GET /sessions/{sid}/stream` (v1 e v2) | **inalterada** — ticket |

Duas ordens que importam:

1. **`approve`**: o 404 de tenant sai **antes** de `_session_gate.try_acquire()`. Invertido, um
   pedido de outro tenant consumiria uma das poucas vagas simultâneas antes de ser recusado.
2. **`chat` (POST)**: a rota é `def` síncrona (chamada LLM bloqueante). Uma dependency `async`
   funciona numa rota síncrona no FastAPI — o framework a resolve no loop antes de despachar o
   handler para o threadpool. Não há `db_call` envolvido na resolução, então **não** há risco da
   guarda anti-deadlock de `db.py:206-216`. **Confirmar na T-6** com um teste que exercite
   `POST /chat` de outro tenant.

### 6 · `apps/web` — `x-customer-id` (P2, SQTEN-10)

- `squad-engine.ts`: helper `tenantHeaders(customerId)` copiado de `entrevistas-api.ts:73-78`;
  as funções de sessão ganham `customerId?: string | null`
- Chamadores (`CanvasView`, `SquadSessionsActivity`, hooks de triagem) passam o
  `currentTenantId` do `TenantProvider`
- **`EventSource` não muda**: não envia header e não precisa — o ticket já autoriza

---

## Data Models

```python
# src/models.py — SessionORM (única mudança)
tenant_id: Mapped[str] = mapped_column(
    Text, nullable=False, server_default=DEFAULT_DEV_TENANT_ID, index=True
)
```

**Relacionamentos**: nenhum novo. `tenant_id` é opaco — string do `public.users.tenant_id` ou
de `mjv_customer_assignments.customer_id`, **sem FK** (o `public` é de outro serviço; a
convenção deste bloco de tabelas é FK lógico, `models.py:24-29`).

**Contrato de resposta: inalterado.** `tenant_id` **não** entra em `SessionResult`
(`engine/models.py`) nem nos dicts de `list_sessions`. O filtro vive no `WHERE`; o cliente não
ganha campo novo, e o `response_model_exclude` de `models_effective` continua como está.

---

## Error Handling Strategy

| Cenário | Tratamento | O cliente vê |
|---|---|---|
| Sem `x-user-sub` (entrada direta pelo ALB) | 401 na dependency, antes de banco e de body | `401 "identidade ausente (x-user-sub)"` |
| `sub` presente, não resolve em `public.users` | tenant de dev (C-5) | 200, escopo do balde de dev |
| `mjv-member` com `x-customer-id` não atribuído | 403 | `403 "Usuário MJV não atribuído a este customer"` |
| `public.*` inacessível na resolução | 503, mensagem opaca (sem nomear banco/schema/query) | `503 "Serviço temporariamente indisponível"` |
| Sessão de outro tenant, em qualquer das 8 rotas | 404 com `SESSAO_NAO_ENCONTRADA` — **nunca 403** | `404 "sessão não encontrada"` |
| Ticket válido de sessão de outro tenant | Não existe: o ticket é por `sid` e só é emitido pela rota já escopada | — |
| `client_key` colidindo entre tenants | `find_alive_by_client_key` filtra por tenant → sessão nova | 200 com `session_id` próprio |
| Banco do `crew` fora numa rota de sessão | Comportamento atual preservado (não é escopo desta feature) | como hoje |

---

## Tech Decisions

| Decisão | Escolha | Racional |
|---|---|---|
| Onde a resolução mora | 2 módulos flat (`src/tenant.py`, `src/user_directory.py`) | O serviço é flat (`config.py`, `db.py`, `store.py`, `session_live.py`). Criar `adapters/http/` só para isto importaria a árvore do personas sem o resto dela |
| Sessão do adapter | `db.read` em vez de sessionmaker próprio | Traz o `asyncio.shield` que evita vazar conexão asyncpg em abort de cliente — bug real já visto neste serviço (`db.py:86-93`) |
| Cache de resolução | **Nenhum**, na primeira versão | O personas cacheia `email → users.id`, que não é portado. O tenant em si ele **não** cacheia — e já tem instrumentação de perf ali (`auth.py:157-165`). Medir antes de otimizar; a resolução é 1 SELECT por request |
| Tenant como parâmetro | Argumento explícito no store, não `ContextVar` | Estilo do arquivo (tudo explícito) e testável sem contexto de request. `ContextVar` não atravessaria a ponte `db_call` para a thread do worker de forma óbvia |
| Nome seguro × inseguro | `get_session(sid, tenant)` seguro; `get_session_sem_escopo(sid)` explícito | Esquecer o tenant num call site novo dá `TypeError`, não vazamento silencioso |
| Como a suíte injeta identidade | `dependency_overrides[get_resolved_tenant_id]` numa fixture **opt-in** | Resolve 40 call sites do gate default sem editar chamada nenhuma. **Opt-in, nunca `autouse`**: um override global desligaria o gate na suíte inteira e os testes de 401 passariam sem provar nada |
| Testes de 401/403/503 | Sem banco, com `UserDirectory` fake | Vão para o **gate default** (hoje zero falhas), que é onde a regressão é visível |
| Testes de isolamento entre tenants | `-m pg`, banco real | Precisam de duas sessões de tenants distintos gravadas — é afirmação sobre `WHERE`, e mock de `WHERE` não prova nada |
| `x-tenant-id` do gateway | **Ignorado** | O gateway o deriva do claim e não honra `x-customer-id`; usá-lo quebraria a troca de cliente do usuário MJV (C-4). O serviço resolve do zero, como o personas |

---

## Pontos a confirmar na execução

1. **M-1 no venv real** (`fastapi==0.140.2`): a ordem dependency → body se mantém? Muda a T-1.
2. **Dependency `async` em rota `def`** (`POST /chat`): confirmar com teste (componente 5).
3. **Não há `.venv` neste checkout** — a primeira task precisa criar o ambiente
   (`scripts/setup.mjs` / `pnpm --filter api-ai-squad setup`) antes de qualquer gate.
