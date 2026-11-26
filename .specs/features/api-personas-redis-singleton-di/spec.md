# Feature: Redis como Singleton via Injeção de Dependência (api-personas)

**App:** `apps/api-personas-sinteticas-quali` (Python / FastAPI)
**Escopo:** Médio — refactor de infraestrutura, ~6 arquivos + 1 módulo novo, camada de serviço intacta.
**Status:** ✅ Implementada (2026-07-04) — gate: 408 passed; 26 falhas pré-existentes de DB/env
(Concern #14), idênticas ao baseline verificado via stash.

## Objetivo

Consolidar a criação do cliente Redis (síncrono e assíncrono) em um **único Singleton** e
expô-lo às rotas **exclusivamente via injeção de dependência do FastAPI (`Depends`)**,
eliminando as 4 factories duplicadas que hoje criam uma nova conexão a cada chamada.

## Contexto atual (estado que motiva o refactor)

- 4 factories duplicadas instanciam `redis.Redis(host, port)` / `redis_async.Redis(host, port)`
  a cada chamada, sem reuso do connection pool:
  - `routes/orquestracao.py:40` `get_redis_client()` (sync) — já via `Depends` ✅
  - `routes/interno.py:11` reimporta a factory de `orquestracao` ✅
  - `routes/personas_grupos_stream.py:23/27` `get_redis_client()` + `get_redis_async_client()` — chamadas manuais
  - `routes/personas.py:46` `_get_redis_client()` — chamado **inline** em 3 handlers (linhas 88/104/127), sem `Depends`
- Os **services** (`persona_job_store`, `persona_grupos_stream`, `persistir_personas_geradas`)
  já recebem `redis_client` / `redis_async_client` por parâmetro keyword-only — **não mudam**.
- Config: `config.REDIS_HOST` / `config.REDIS_PORT` (Secret Manager ou env), sem senha/db/TLS/URL.

## Decisões de design (confirmadas com o usuário)

- **D1 — Estilo do Singleton:** provider idiomático com `functools.lru_cache(maxsize=1)`
  (um getter por cliente). É a forma Pythonic de Singleton, compatível com
  `app.dependency_overrides` do FastAPI e fácil de resetar em testes (`get_redis_client.cache_clear()`).
- **D2 — Ciclo de vida:** adicionar hook de shutdown na app que fecha os clientes sync e async
  do singleton. O `pubsub` por conexão SSE continua sendo criado/fechado por conexão no `finally`
  (comportamento atual, **não** alterar).
- **D3 — Localização:** módulo novo `services/redis_provider.py` (segue o layout `services/` existente).
- **D4 — Dois clientes:** manter singletons separados para sync (`redis.Redis`) e async
  (`redis.asyncio.Redis`) — ambos são necessários (pub/sub SSE usa o async).

## Requisitos

### R1 — Provider Singleton único
- **R1.1** Criar `services/redis_provider.py` com `get_redis_client()` (sync) e
  `get_redis_async_client()` (async), cada um decorado com `@lru_cache(maxsize=1)`, lendo
  `config.REDIS_HOST` / `config.REDIS_PORT`.
- **R1.2** Chamadas repetidas ao mesmo getter retornam **a mesma instância** (identidade `is`).
- **R1.3** Expor `close_redis_clients()` que fecha ambos os clientes (se instanciados) e limpa o
  cache dos getters, de forma idempotente (seguro chamar mais de uma vez).

### R2 — Rotas consomem o singleton via `Depends`
- **R2.1** `routes/orquestracao.py` e `routes/interno.py` passam a importar `get_redis_client`
  de `services/redis_provider` (remover a factory local de `orquestracao`); assinaturas `Depends`
  permanecem.
- **R2.2** `routes/personas.py`: remover `_get_redis_client()`; os 3 handlers (criar/atualizar/deletar
  grupo) recebem `redis_client = Depends(get_redis_client)` e passam adiante — sem criação inline.
- **R2.3** `routes/personas_grupos_stream.py`: remover as factories locais; usar
  `get_redis_client` / `get_redis_async_client` do provider. O endpoint SSE pode continuar
  obtendo os clientes conforme necessário, mas de um **único** singleton compartilhado.

### R3 — Ciclo de vida da aplicação
- **R3.1** `main.py` registra um hook de shutdown que chama `close_redis_clients()`.

### R4 — Comportamento preservado (não-regressão)
- **R4.1** Os services **não** mudam de assinatura — continuam recebendo `redis_client` /
  `redis_async_client` por parâmetro; a injeção manual nos serviços permanece.
- **R4.2** O tratamento de erro existente (`except redis.exceptions.RedisError` → HTTP 502 em
  `orquestracao.py`; fallbacks tolerantes no SSE) permanece inalterado.
- **R4.3** O `pubsub()` por conexão SSE continua criado e fechado por conexão (D2).
- **R4.4** Nenhuma mudança de comportamento observável nos endpoints (mesmas rotas, respostas e
  contratos).

### R5 — Testes
- **R5.1** Teste de unidade para o provider: identidade do singleton (R1.2) e idempotência de
  `close_redis_clients()` (R1.3), com `redis.Redis` / `redis.asyncio.Redis` mockados.
- **R5.2** Testes existentes que sobrepõem/injetam Redis (`test_routes_orquestracao.py`,
  `test_routes_interno.py`, `test_persona_grupos_stream.py`, `test_routes_personas_grupos_stream.py`,
  `test_persona_job_store.py`) continuam passando — ajustar apenas o ponto de override para o
  novo provider quando necessário (via `app.dependency_overrides` ou `monkeypatch`).

## Fora de escopo

- Adicionar senha/db/TLS/`REDIS_URL` à config (só host/port existem hoje).
- Trocar a lib de Redis ou introduzir pool explícito (`ConnectionPool`) — o pool interno do
  redis-py por cliente já é reaproveitado pelo singleton.
- Alterar a lógica de negócio de orquestração, tickets SSE ou pub/sub.

## Rastreabilidade / arquivos afetados

| Arquivo | Mudança | Requisito |
|---|---|---|
| `services/redis_provider.py` (novo) | Provider singleton sync/async + `close_redis_clients()` | R1 |
| `routes/orquestracao.py` | Remove factory local; importa do provider | R2.1 |
| `routes/interno.py` | Importa `get_redis_client` do provider | R2.1 |
| `routes/personas.py` | Remove `_get_redis_client`; `Depends` nos 3 handlers | R2.2 |
| `routes/personas_grupos_stream.py` | Remove factories locais; usa provider | R2.3 |
| `main.py` | Hook de shutdown → `close_redis_clients()` | R3.1 |
| `tests/test_redis_provider.py` (novo) | Testa singleton + close | R5.1 |
| tests existentes de Redis | Ajuste do ponto de override | R5.2 |

## Gate de verificação

```bash
cd apps/api-personas-sinteticas-quali && pytest
```
Nenhuma regressão além das 26 falhas de DB pré-existentes (Concern #14). Alvo: novos testes do
provider passam e os testes de rotas/serviços de Redis continuam verdes.
