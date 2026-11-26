# api-ai-squad

API do Orquestrador de Squad de Agentes. Executa **runs** de squads cadastrados no schema `ai_crew`: em cada etapa, um orquestrador (LLM) escolhe qual participante executa qual método sobre os dossiês do run; o código valida a escolha, controla etapas, limites e encerramento, e grava um checkpoint no Postgres ao fim de cada passo.

- Especificação, design, tarefas e decisões de discussão: `.specs/features/api-ai-squad-v4/` (raiz do monorepo).
- Decisões tomadas onde a especificação era omissa: [`docs/decisions.md`](docs/decisions.md).
- Mapeamento do `ai_crew` e DDL das tabelas novas: [`docs/schema-mapping.md`](docs/schema-mapping.md).
- Módulo admin (CRUD do acervo, paridade com a v3): `.specs/features/api-ai-squad-v4-admin/`.

Convive com o `apps/api-ai-squad` atual: não importa nada dele, não altera nenhum objeto pré-existente do `ai_crew` e cria apenas tabelas próprias (`ai_crew.orch_*`) com tabela de versão própria do Alembic (`ai_crew.alembic_version_v4`).

## Rodar localmente

### Tudo em containers (recomendado para experimentar)

Requer Docker. Sobe Postgres 18 + pgvector já com o schema `ai_crew` (do dump em `tests/fixtures/ai_crew_schema.sql`), Redis, a migração e a API em `APP_MODE=all`, com LLM e busca **falsos** (sem custo nem segredos) e `AUTH_ENABLED=false`.

```bash
docker compose up -d --build          # banco, Redis, migrate e API em http://localhost:5804
docker compose run --rm seed          # squad de exemplo "exemplo-comite" no acervo compartilhado (2 etapas, 2 participantes)

curl -s localhost:5804/health/ready
curl -s -X POST localhost:5804/api/v1/runs -H 'content-type: application/json' \
  -d '{"workflow_key": "exemplo-comite", "input": {"tema": "crédito rural"}}'
curl -s localhost:5804/api/v1/runs/<run_id>          # QUEUED → RUNNING → COMPLETED
curl -N localhost:5804/api/v1/runs/<run_id>/events   # eventos SSE

docker compose down -v
```

Portas de host: API `5804`, Postgres `55432`, Redis `56379` (não colidem com `aira-postgres`/`aira-redis`). OpenAPI em `http://localhost:5804/docs`.

### Processo local com uv

Requer Python 3.13 e [uv](https://docs.astral.sh/uv/).

```bash
uv sync
cp .env.example .env                  # ajuste DATABASE_URL (Postgres 18 com pgvector e o schema ai_crew)
make migrate                          # alembic upgrade head (só cria as tabelas orch_*)
make seed                             # só com ENV=local
make run                              # API (+ worker, em APP_MODE=all) na porta 5804
make worker                           # worker sozinho (APP_MODE=worker)
```

Nenhum `.env` é lido implicitamente pela aplicação: os alvos do `Makefile` passam `--env-file .env` ao `uv run` quando o arquivo existe. As migrações **nunca** rodam na inicialização; são um passo separado do deploy.

## Configuração

Todas as variáveis estão em [`.env.example`](.env.example), agrupadas. As principais:

| Variável | Padrão | Uso |
| --- | --- | --- |
| `ENV` | — (obrigatória) | `local`, `dev`, `homolog`, `prod`. `AUTH_ENABLED=false` só com `local`. |
| `APP_MODE` | `all` | `api` (rotas), `worker` (worker + recuperação) ou `all` (ambos). |
| `DATABASE_URL` / `DB_SECRET_ARN` | — | Conexão PostgreSQL (asyncpg). Em ambientes reais, o ARN completo do Secrets Manager. |
| `DB_SSL_ROOT_CERT` | — | Bundle da AWS para TLS no RDS. |
| `REDIS_URL` / `REDIS_SECRET_ARN` | — | Sem Redis a API funciona em modo degradado (polling, SSE 503). |
| `REDIS_CLUSTER_MODE`, `REDIS_TLS` | `true`, `true` | ElastiCache em modo cluster com TLS. |
| `LLM_PROVIDER` | `azure_openai` | `fake` roda sem custo (determinístico). |
| `LLM_CLIENT` | `sdk` | `langchain` usa `AzureChatOpenAI` atrás da mesma porta (só com a Responses API). |
| `RUN_ENGINE_DEFAULT` | `loop` | Motor gravado em cada run novo: `loop` (orquestrador decide) ou `graph` (LangGraph com o fluxo e os prompts do motor v2 — AD-24). |
| `SESSION_*`, `SPAWN_WORD_CAP`, `PRIOR_*`, `ORCH_*_MAX_CHARS`, `DOSSIER_*`/`METHOD_*_MAX_CHARS` | defaults do motor v2 | Concorrência das lentes, ferramentas, tetos de prior/contexto/material do motor `graph` (ver `.env.example`). `SESSION_GATE_QUESTION` (default `true`) faz a fase que pausa levar uma pergunta com 2 a 4 opções ao card do gate. |
| `DELIVERABLE_*`, `PRIOR_DIRECT_SYNTHESIS` | defaults do motor v2 | Entregável do motor `graph` (AD-25): tokens e tetos do prior da estruturação, foco por seção, amostras e schema do juiz, largura das ondas. |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_VERSION` | — | Recurso do Azure OpenAI. |
| `AZURE_OPENAI_API_KEY` / `AZURE_OPENAI_SECRET_ARN` | — | Chave; com ARN é relida a cada `SECRET_REFRESH_SECONDS`. |
| `AZURE_OPENAI_ORCHESTRATOR_DEPLOYMENT` | — | Deployment do orquestrador. |
| `AZURE_OPENAI_PARTICIPANT_DEPLOYMENT` | — | Deployment de participante sem `model` próprio. |
| `LLM_MODEL` | — | Deployment do `quality_gate_judge_model` do juiz quando o squad nomeia um; vem do secret compartilhado. |
| `MODEL_PRICING` | `{}` | Preço por 1M tokens (entrada, cache, saída) por deployment/modelo. |
| `LLM_MAX_CONCURRENCY`, `LLM_TIMEOUT_SECONDS`, `LLM_MAX_RETRIES` | `10`, `120`, `3` | Semáforo global, timeout e retentativas de 429. |
| `SEARCH_PROVIDER` | `cohere` | `fake` = embeddings por hash e rerank identidade. |
| `COHERE_API_KEY` / `COHERE_SECRET_ARN`, `COHERE_EMBED_MODEL`, `COHERE_RERANK_MODEL` | — | Cohere Embed e Rerank. |
| `EMBEDDING_DIMENSIONS` | — (obrigatória) | Fixada na migração (1024); trocar exige migração e reindexação. |
| `WORKER_MAX_CONCURRENT_RUNS`, `WORKER_POLL_INTERVAL_SECONDS` | `4`, `5` | Capacidade e polling do worker. |
| `LEASE_TTL_SECONDS`, `RECOVERY_INTERVAL_SECONDS`, `SHUTDOWN_GRACE_SECONDS` | `120`, `30`, `60` | Lease, recuperação e encerramento gracioso (o stop timeout do ECS deve ser maior que o grace). |
| `DEFAULT_MAX_STEPS`, `DEFAULT_MAX_TOTAL_TOKENS`, `DEFAULT_MAX_COST_USD`, `DEFAULT_MAX_REPEATED_DELEGATIONS` | `50`, `500000`, `5.00`, `2` | Limites padrão do run (sobrescrevíveis no `POST /runs`). |
| `DOSSIER_MAX_BYTES`, `DOSSIER_FULL_CONTEXT_MAX_TOKENS`, `RETRIEVAL_TOP_K` | 5 MB, `30000`, `8` | Dossiês e RAG. |
| `AUTH_ENABLED`, `JWT_ISSUER`, `JWT_AUDIENCE` | `true` | Validação do access token do `api-auth`. |
| `JWT_PUBLIC_KEY` / `JWKS_URL` | — | Chave PEM RS256 (o `api-auth` não publica JWKS) ou URL do JWKS. |
| `ROLE_SCOPES`, `DEFAULT_ROLE_SCOPES` | admin → todos; demais → `runs:read,runs:write` | Escopos derivados das roles do token. |
| `LOG_LLM_PAYLOADS` | `false` | Só `local`/`dev`: inclui prompts e respostas nos logs. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | — | Exportador OTLP dos traces. |

Segredos nunca vão para log nem para mensagens de erro de configuração.

## Arquitetura

Monólito modular com arquitetura hexagonal. Cada módulo de negócio (`app/modules/<nome>`) tem as camadas `domain`, `application`, `infrastructure` e `interfaces`; só `app/bootstrap` conhece todas e faz a composição. A regra de dependência é verificada pelo import-linter (`[tool.importlinter]` no `pyproject.toml`).

```mermaid
graph TD
  subgraph interfaces["interfaces (FastAPI, Pydantic)"]
    R[routers /api/v1]
  end
  subgraph application["application (casos de uso, motor, portas)"]
    UC[casos de uso]
    E[RunEngine + RunScheduler]
    P[(portas: typing.Protocol)]
  end
  subgraph domain["domain (dataclasses puras)"]
    D[Run · RunStep · Decision · Workflow · Participant · DecisionValidator]
  end
  subgraph infrastructure["infrastructure (adaptadores)"]
    SA[SQLAlchemy + mappers] --> PG[(PostgreSQL 18<br/>ai_crew + orch_*)]
    RD[Redis: notifier, eventos, cache, semáforo] --> RC[(ElastiCache)]
    AZ[AzureOpenAiLlmGateway] --> AOAI[Azure OpenAI]
    CO[Cohere embed/rerank] --> COH[Cohere]
    LE[PostgresRunLeaseManager] --> PG
  end
  B[bootstrap: settings + container] -.compõe.-> R & UC & E & SA & RD & AZ & CO
  R --> UC
  UC --> D
  E --> D
  UC --> P
  E --> P
  P -.implementadas por.-> SA & RD & AZ & CO & LE
```

```text
app/
  main.py                 FastAPI, lifespan, registro dos routers
  worker.py               python -m app.worker (APP_MODE=worker)
  bootstrap/              Settings, container (composição), segredos rotativos, ponte entre módulos
  shared/                 ids, erros, Clock, UnitOfWork, auth, problem+json, health, db, Redis, observabilidade
  modules/
    orchestration/        SÓ execução: runs, motor, leitura do catálogo (ai_crew), eventos, pendências humanas
    dossiers/             RAG dos dossiês: documentos, ingestão, busca híbrida (pgvector + Cohere)
    admin/                CRUD do acervo (squads, agents, methods, dossiers) e versões de workflow — só mjv-admin
migrations/               Alembic (só as tabelas orch_*)
scripts/                  seed local, ingestão dos dossiês do ai_crew, dump do schema
tests/                    unit · integration (testcontainers) · e2e (HTTP) · fakes
```

## Módulo admin (acervo)

CRUD do acervo do `ai_crew` com o mesmo comportamento observável da v3 do `apps/api-ai-squad` (versões, "nada mudou", referências por slug, "em uso", arquivar/restaurar), no padrão do v4. **Só `mjv-admin`**, inclusive nas leituras (checado pela role do token, não por escopo). Sem `x-customer-id` o admin trabalha no acervo compartilhado da MJV (`tenant_id IS NULL`); com o header, no acervo daquele cliente.

| Método | Rota (sob `/api/v1/admin`) | Efeito |
| --- | --- | --- |
| GET | `/{squads,agents,methods,dossiers}` | lista por cursor (`{items, next_cursor}`), ordenada por slug, sem arquivados |
| GET | `/{entidade}/{slug}` | ficha: corpo + `version`, `status`, `updated_at`, `published_at` (dossiê: + `id` e `ingestion_status`) |
| POST | `/{entidade}` | cria v1 publicada (201, `Location`) |
| PUT | `/{entidade}/{slug}` | substituição total: `unchanged`, `draft_saved` (rascunho reescrito) ou `new_version` (vN+1 publicada) |
| DELETE | `/{entidade}/{slug}` | arquiva (204); em uso → 409 com `referenced_by` |
| POST | `/{entidade}/{slug}/restore` | desarquiva e devolve a ficha |
| GET | `/workflows/{key}` | versão ativa + histórico do squad |
| GET | `/workflows/{key}/versions/{v}` | visão executável (etapas, métodos permitidos, `output_schema`) |
| POST | `/workflows/{key}/versions/{v}/publish` | rascunho → publicada (422 se algum alvo não está publicado) |
| POST | `/workflows/{key}/versions/{v}/activate` | aponta para uma versão já publicada (voltar versão) |

A configuração de execução viaja nos corpos e por versão: `output_schema` no método, `max_tool_calls` no agente, `completion_criteria` em cada fase do squad (o `budget` da fase é o `max_delegations`). O `model` do agente e o juiz do squad nunca entram nem saem — são herdados da versão anterior. Ao salvar um dossiê, as fatias com versão nova são (re)ingeridas no RAG em segundo plano; o módulo `dossiers` cuida só de documentos, status e busca.

### Compatibilidade com o Estúdio (`/squad/v1/*`, `/squad/studio/*`)

O Estúdio do front (`/canvas/studio/squads`) ainda fala o contrato do `apps/api-ai-squad`, e o gateway repassa `/squad/*` para a 5803 sem reescrever o caminho. Por isso o admin tem uma camada só de interface HTTP em `app/modules/admin/interfaces/http/compat/`, que traduz aquele contrato para os casos de uso do admin (decisão A-7). Fica montada **na raiz** (sem `/api/v1`) e **fora do OpenAPI**; toda rota exige `mjv-admin`, menos `GET /squad/v1/participants` e `…/participants/groups` (qualquer token com `runs:read`, recortado pelo escopo).

| Rotas | Comportamento |
| --- | --- |
| `GET/POST /squad/v1/{squads,agents,methods,dossiers}`, `GET/PUT/DELETE /squad/v1/{e}/{slug}`, `POST …/{slug}/restore` | lista nua (todas as páginas), ficha da v3, `{slug, version, status, acao}` com `acao` em português; sempre o acervo compartilhado (exceto as leituras de métodos, linha abaixo; dossiês têm a lista enriquecida e as rotas de fatia, duas linhas abaixo) |
| `GET /squad/v1/squad/{slug}` | ficha do squad (no singular, AD-19; procura `squad-{slug}` e depois `{slug}`, AD-20); `GET /squad/v1/squads/{slug}` responde 405 — `PUT`/`DELETE`/`restore` seguem no plural. |
| `GET /squad/v1/methods`, `GET /squad/v1/methods/{slug}`, `GET …/{slug}/usage` | absorvem a antiga estante `/squad/studio/methods` (removida, AD-17). Lista nua por `slug`: campos do resumo da v1 (`slug, name, description, version, status, updated_at, kind`) **mais** `sources`, `modes`, `visual_artifact_path`, `published_at`, `size` (bytes do `body`, que não vem) e `shared`. Sem `x-customer-id` (ou em branco): só o acervo compartilhado (`shared: true`); com ele: compartilhado + o do cliente (`shared: false`; a cópia do cliente vence no mesmo slug). Ficha (com `body`) e uso (`{referenciado_por:[{entidade, slug, name}]}`, `GetUsage`; 404 para inexistente/arquivado) procuram primeiro no acervo do cliente, depois no compartilhado. `POST`, `PUT`, `DELETE` e `restore` continuam só no compartilhado |
| `GET /squad/v1/dossiers`, `GET/PUT /squad/v1/dossiers/{slug}/slices/{filename}` | absorvem o antigo acervo `/squad/studio/dossiers` (removido, AD-18). Lista nua por `slug`, sempre do acervo compartilhado: campos do resumo da v1 (`slug, name, description, version, status, updated_at, slices_count`) **mais** `sources`, `origin` (sempre `panel`) e `slices:[{filename, slice, ordinal, sources, size, updated_at}]` (sem corpos; `size` em bytes; `updated_at` da fatia sempre `null`). Fatia: `GET` → `{dossier, filename, slice, body}` (404 para dossiê ou fatia inexistente); `PUT` corpo `{slice, body, sources?}` (`ordinal` ou `body` em branco → 422) → `{dossier, filename, version, status, acao}`, 201 para fatia nova (próximo `ordinal`, `acao` `criar_identidade`) e 200 para editada (lê a ficha, troca a fatia, salva o dossiê inteiro — AD-10). `POST`, `PUT /{slug}` (corpo inteiro da v1, toda fatia existente presente), `DELETE` (409 `referenciado_por`) e `restore` são os genéricos da v1 |
| `PUT /squad/studio/squads/{slug}` | grava o squad do Estúdio **como rascunho** (upsert, nunca publica — AD-15): corpo `SquadDoPainel` do `api-ai-squad` (chave desconhecida, nome vazio ou `archetype` fora do `ai_crew` → 422), traduzido para o squad do v4 (`members[{role, agent, dossier}]` → `role_id`/`agent_slug`/`dossier_slug`; `hitl` `true`/`false` → `manual`/`nunca`; `synthesizer_agent` → `synthesizer_fallback_agent_slug`; `recipe_origin` = `recipe_origin` ou `recipe_slug`; texto vazio → `null`) e mesclado com a ficha atual: `readout_template` e `task`/`budget`/`consolidate`/`writer`/`completion_criteria` das fases (por `phase_id`) ficam (AD-16). Resposta `{slug, version, status, acao}`: `criar_identidade` (v1 `draft`), `atualizar_rascunho` (rascunho regravado), `criar_rascunho` (vN+1 `draft` ao lado da publicada) ou `inalterado`. Agente/dossiê/método inexistente ou arquivado → 422 `invalid_reference`; slug arquivado → 409. Acervo do `x-customer-id` (ausente = compartilhado). A ficha e as listas continuam mostrando a versão **publicada** até `POST /api/v1/admin/workflows/{key}/versions/{v}/publish` |
| `POST /squad/studio/squads/{slug}/suggest-experts` | o "Sugerir participantes" do Estúdio (AD-22): a LLM escolhe, **entre os agentes que o squad pode sentar** (compartilhados + os do `x-customer-id`, o do cliente vence), quem ocupa cada papel da versão corrente do squad. Pedido e conferência do `studio_compose` do `api-ai-squad` (slug inventado, nulo ou repetido vira lacuna; nome e slug da resposta vêm do banco). Resposta `{suggestions:[{roleId, slug, name, motivo}], gaps:[{roleId, nome, descricao, motivo}]}` — nunca provider/modelo. 404 squad ausente/arquivado · 422 squad sem papéis · 502 acervo sem agentes (antes da LLM), falha da LLM ou nada aproveitável. Uma chamada `AUTHORING` (deployment e esforço do orquestrador; `LLM_PROVIDER=fake` senta o n-ésimo agente no n-ésimo papel) |
| `GET /squad/v1/participants?kind=&agent_class=&group_id=&q=&limit=&cursor=` | página `{items:[...], next_cursor}` (itens no formato da v3: agentes e personas em cards, `kind` discrimina). Ordem **alfabética com agentes e personas intercalados**: `lower(name) COLLATE "und-x-icu"` (ICU explícita = ordem do `Intl.Collator` do front, independente da collation padrão do banco), `ref` desempata, numa consulta só (`UNION ALL` + keyset em SQL); `limit` 1–100 (padrão **30**), `cursor` = o `next_cursor` anterior (opaco; inválido → 422), `next_cursor: null` na última página. Filtros: `kind=agent\|persona`; `agent_class=expert\|stakeholder` (só agentes; `stakeholder` = `archetype='stakeholder'`); `group_id` (só personas do grupo); `q` (trim, 1–200, vazio = sem filtro; `ILIKE` literal — `%`, `_` e `\` escapados — em nome/descrição/rótulo/arquétipo do agente e nome/rótulo/descrição do grupo da persona). Contradições (`kind=persona`+`agent_class`, `group_id` com `kind=agent` ou `agent_class`) → 422. `mjv-admin` sem `x-customer-id` vê todos os tenants; os demais (e `mjv-admin` com cliente) veem o tenant: agentes compartilhados + os do tenant (o do tenant vence no mesmo slug, antes dos filtros) e as personas cujo grupo é do tenant. Lê as tabelas-base de `ai_crew` e `personas` (decisões AD-12, AD-13, AD-14); sem o schema `personas`, 503 em toda consulta que inclui personas (sem filtro, `kind=persona`, `group_id`) e 200 nas só de agentes (`kind=agent`, `agent_class`) |
| `GET /squad/v1/participants/groups` | `{items:[{id, label, description, count}]}`: os grupos de persona do mesmo escopo (mesma regra de `mjv-admin`/`x-customer-id`), por `lower(label)`, `id`; `count` = personas do grupo no escopo (grupo vazio aparece com 0); sem paginação; sem o schema `personas`, 503 (AD-13) |

409 "em uso": `{detail, referenciado_por:[{entidade, slug, name}]}` (agente = `expert`), dossiês incluídos (o `bloqueadores` do antigo `/squad/studio/dossiers` saiu com ele, AD-18). Os demais erros seguem o problem+json do v4 (o front lê `detail`). Sem equivalente no v4 e portanto ausentes: `DELETE`/`move` de fatia (nunca existiram no v4) e as rotas `/squad/catalog/*`/`/squad/clients/*` (que nem o api-ai-squad tem).

### Fluxo de um run

1. `POST /api/v1/runs` valida o squad (publicado e visível ao tenant) e os dossiês, grava o run `QUEUED`, avisa os workers (Redis Stream) e responde **202**.
2. Um worker reivindica o run com `FOR UPDATE SKIP LOCKED` (lease no Postgres: `lease_owner`, `lease_expires_at`) e renova a lease por heartbeat a cada `TTL/3`.
3. O `RunEngine` alterna **turnos do orquestrador** (decisão estruturada `DELEGATE`, `ADVANCE_STEP`, `REQUEST_HUMAN` ou `FINISH`, validada contra o catálogo da etapa) e **turnos de participante** (método + trechos de dossiê, ferramenta `search_dossier`, saída validada contra o `output_schema`).
4. Cada passo é gravado `RUNNING` antes da chamada ao LLM (que roda fora de transação) e fechado numa única transação com o resultado, o uso acumulado e o run — com controle otimista por `version` e fencing por `lease_owner`. Eventos de progresso vão para o stream SSE.
5. O run termina `COMPLETED`, `FAILED` (limite, loop, decisão inválida) ou pausa em `WAITING_HUMAN`. Se a instância cair, a recuperação devolve o run a `QUEUED` quando a lease expira, e outro worker retoma pelo histórico sem reexecutar passos concluídos.

## Como adicionar um novo módulo de rotas

Exemplo: um módulo `reports`.

1. **Estrutura.** Crie `app/modules/reports/{domain,application,infrastructure,interfaces/http}/` com `__init__.py`.
2. **Domínio.** Entidades e regras em `domain/` como `dataclasses`, importando só a stdlib e `app.shared.domain` (erros base, ids, `Clock`).
3. **Portas e casos de uso.** Em `application/ports/` declare as dependências de saída como `typing.Protocol`; em `application/use_cases/` escreva classes que recebem as portas pelo construtor e o `Principal` em `execute(...)` (cheque o escopo com `principal.require_scope(...)`). Nenhum import de FastAPI, SQLAlchemy, Redis, Pydantic ou SDKs.
4. **Adaptadores.** Em `infrastructure/` implemente as portas (repositórios SQLAlchemy com mappers explícitos, clientes externos). Tabela nova? Modele-a sobre `app.shared.infrastructure.db.base.OwnBase`, acrescente o nome em `app/modules/orchestration/infrastructure/persistence/own_tables.py` (lista única usada pelo `include_object` do Alembic) e escreva a migração revisada à mão.
5. **Fakes.** Para cada porta de saída, um adaptador em memória em `tests/fakes/` para os testes unitários.
6. **HTTP.** Em `interfaces/http/`: `schemas.py` (Pydantic com exemplos — o teste de OpenAPI exige exemplo em request e respostas 2xx), `dependencies.py` lendo os casos de uso de `request.app.state.reports` e `router.py` com `APIRouter`. Autenticação por `require_scopes(...)` de `app.shared.interfaces.http.auth`; erros de domínio viram `application/problem+json` pelo handler central.
7. **Composição.** Em `app/bootstrap/container.py`, construa os adaptadores e os casos de uso e exponha-os no `Container`; no lifespan de `app/main.py`, publique-os em `app.state.reports`; acrescente o router em `business_routers()`.
8. **Contratos.** Acrescente o módulo aos contratos `layers`, `forbidden` e `independence` do import-linter no `pyproject.toml`. Módulos só conversam por portas da camada de aplicação, ligadas no bootstrap (veja `app/bootstrap/dossier_bridge.py`).
9. **Testes.** Unitários com fakes, integração com testcontainers e e2e via `httpx.AsyncClient` sobre `create_app`.

## Testes e gates

| Comando | O que roda |
| --- | --- |
| `make lint` | ruff (lint + formato) e import-linter |
| `make typecheck` | `mypy --strict` em `app`, `tests/fakes` e `scripts` |
| `make test-unit` | testes unitários (sem Docker) |
| `make test-integration` | integração e e2e com Postgres 18 + pgvector e Redis em testcontainers (Docker obrigatório) |
| `make coverage` | cobertura de `domain` e `application` dos módulos, mínimo 85% |

Nenhum teste chama Azure OpenAI ou Cohere reais. Smoke tests contra os serviços reais ficam em `tests/external` com `@pytest.mark.external`, desligados por padrão (`uv run pytest -m external`).

Docker Desktop no macOS: se o testcontainers ou o build travarem ao baixar imagem, a causa costuma ser o `credsStore` do `~/.docker/config.json` (o helper espera o keychain num shell não interativo). Os testes já usam uma configuração do Docker sem credenciais; para o `docker compose build`, use um `DOCKER_CONFIG` com `{"cliPluginsExtraDirs": ["~/.docker/cli-plugins"]}` e `DOCKER_HOST=unix://$HOME/.docker/run/docker.sock`.

## Banco no RDS

- PostgreSQL 18 com pgvector. Segundo a documentação da AWS (RDS for PostgreSQL extensions), o RDS 18.1–18.3 traz pgvector **0.8.1** e o 18.4/18.6 traz **0.8.2** — ambos ≥ 0.8, com `hnsw.iterative_scan`, usado em toda busca vetorial. Os testes usam `pgvector/pgvector:pg18` (0.8.6). A minor da instância de dev ainda não foi conferida.
- TLS obrigatório (`DB_SSL_ROOT_CERT`), credenciais pelo Secrets Manager, compatível com RDS Proxy (sem estado de sessão; só `SET LOCAL` dentro de transação).
- `alembic upgrade head` sobre um banco que já tem o `ai_crew` cria só a extensão `vector` (se faltar) e as tabelas `orch_*`; `alembic downgrade base` remove só elas.
