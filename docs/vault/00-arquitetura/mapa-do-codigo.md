---
tipo: arquitetura
tags: [arquitetura, codigo, v4]
aliases: [Mapa do código, Onde mora cada coisa, api-ai-squad v4, Estrutura do serviço]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/pyproject.toml
  - apps/api-ai-squad/app/main.py
  - apps/api-ai-squad/app/worker.py
  - apps/api-ai-squad/app/bootstrap/container.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/app/bootstrap/admin_bridge.py
  - apps/api-ai-squad/app/bootstrap/dossier_bridge.py
  - apps/api-ai-squad/app/bootstrap/knowledge_bridge.py
  - apps/api-ai-squad/app/bootstrap/client_layer_bridge.py
  - apps/api-ai-squad/app/bootstrap/summary_bridge.py
  - apps/api-ai-squad/app/bootstrap/attachment_tickets_bridge.py
  - apps/api-ai-squad/app/bootstrap/search_call_log.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_tables.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/degraded.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/cache/llm_rate_limiter.py
  - apps/api-ai-squad/migrations/versions/ (v4_0001 a v4_0017)
  - apps/api-ai-squad/docs/decisions.md (A-1, AD-11, AD-12, AD-27, AD-28)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (o que é 🎯 nesta branch)
  - apps/api-ai-squad/docs/schema-mapping.md
  - apps/api-ai-squad/docs/deploy.md
  - apps/api-gateway/src/app.ts
  - apps/web/src/App.tsx
  - apps/web/src/features/aira-squad/
---

# Mapa do código

> [!abstract] Em uma frase
> O serviço de squads da v4 é um programa só (`apps/api-ai-squad/`), dividido em três módulos que não se conhecem: um guarda o acervo, um guarda o conhecimento e um roda as sessões; o front fala com ele pela tela da Flint em `apps/web/src/features/aira-squad/`.

## Para que serve

Esta nota diz onde cada coisa mora, para quem vai mexer no código e para quem quer entender o desenho sem abrir o código.

O serviço tem três partes, e cada uma cuida de um assunto:

| Parte | Cuida de | Exemplo do que faz |
|---|---|---|
| **Acervo** (módulo `admin`) | o que a MJV e o cliente montam antes de rodar | criar e publicar um [[squad]], editar um [[agente]], um [[metodo]] ou um [[dossie]]; o [[squad-studio]]; o [[camada-do-cliente\|contexto do cliente]]; a galeria de [[participantes]] |
| **Conhecimento** (módulo `dossiers`) | os textos que os agentes consultam | ler e indexar os documentos dos dossiês; receber os [[anexo\|anexos]] da home; guardar o [[corpus-do-cliente]]; buscar trechos |
| **Execução** (módulo `orchestration`) | a [[sessao]] | a [[triagem]] que sugere o squad; o [[motor]] que roda as fases; a pausa para [[validacao-humana]]; o [[chat-da-sessao]]; o [[entregavel]]; o [[consumo-de-llm]] |

Uma quarta peça, a **montagem** (`app/bootstrap/`), liga as três: é o único lugar que enxerga todas e faz uma conversar com a outra. Assim, mudar o jeito de guardar documentos não obriga a mexer no motor, e vice-versa.

## Como funciona

> [!info] Legenda de branch
> Nesta branch (`flint-squad-docs-bkend`) o backend é o da develop (`de2b3f1cc`, 29/10/2026): decisões até a AD-35, migrations até a `v4_0017`. O front (`apps/web`) é o da Flint. 🎯 marca o que a tela da Flint pede e o backend ainda não tem; a spec está em `docs/handoff-backend/` (comece pela 42), e cada linha 🎯 diz a nota.

```mermaid
flowchart LR
  subgraph web["apps/web (a Flint)"]
    H["Home e triagem"]
    S["Sala da sessão"]
    B["Minhas Squads e Sessões"]
    ST["Squad Studio"]
  end
  GW["api-gateway<br/>/squad/*"]
  subgraph svc["apps/api-ai-squad (v4)"]
    direction TB
    BOOT["bootstrap<br/>montagem e pontes"]
    ADM["admin<br/>acervo"]
    DOS["dossiers<br/>conhecimento"]
    ORC["orchestration<br/>execução"]
    SH["shared<br/>auth, erros, ids"]
    BOOT --> ADM & DOS & ORC
  end
  PG[("Postgres<br/>schema ai_crew")]
  RD[("Redis<br/>opcional")]
  APP["api-app<br/>ledger de custo"]
  AUTH["api-auth<br/>JWT"]
  PER[("schema personas<br/>serviço de personas")]
  LLM["provedor de LLM"]
  web --> GW --> svc
  svc --> PG & RD & LLM
  ORC -. "POST /internal/llm-usage" .-> APP
  AUTH -. "chave pública (JWKS)" .-> svc
  ADM -. "lê personas.personas" .-> PER
```

### As quatro camadas de cada módulo

Os três módulos e o `shared` seguem o mesmo corte hexagonal. A regra é de mão única: a camada de fora conhece a de dentro, nunca o contrário.

| Camada | O que guarda | Pode usar framework? |
|---|---|---|
| `domain` | as regras puras (o que é uma fase válida, como a triagem valida a escolha do modelo) | não; só biblioteca padrão e o `shared/domain` |
| `application` | os casos de uso e as portas (interfaces) que eles pedem | não |
| `infrastructure` | os adaptadores: SQL, Redis, provedores de LLM, LangGraph, Cohere, S3 | sim |
| `interfaces` | as rotas HTTP | sim |

### Os contratos que a CI confere

O `import-linter` (`[tool.importlinter]` no `pyproject.toml`) tem 13 contratos. Quebrar um deles reprova o build.

| Contrato | O que impede |
|---|---|
| `orchestration layers`, `dossiers layers`, `admin layers`, `shared layers` | camada de dentro importar a de fora |
| `domain and application stay framework-free` | `domain` e `application` importarem FastAPI, SQLAlchemy, Redis, OpenAI, Cohere, Pydantic, LangChain, LangGraph, Jinja, pypdf, docx ou o `app.bootstrap` |
| `domain depends only on stdlib and shared domain` | o domínio importar `jsonschema`, `uuid_utils` ou o resto do `shared` |
| `modules are independent` | um módulo importar outro; eles conversam por portas ligadas no bootstrap |
| `shared and modules never import the composition root` | módulo ou `shared` importarem `app.bootstrap` ou `app.main` |
| `shared does not depend on business modules` | o `shared` importar um módulo |
| `langchain only in the orchestration LLM adapter (LG-42)` | `langchain_*` fora de `orchestration.infrastructure.llm` |
| `langgraph only in the orchestration engine adapter (LG-42)` | `langgraph` fora de `orchestration.infrastructure.engine.graph` |
| `attachment parsers only in the dossiers extraction adapter (RAG-01)` | `pypdf` e `docx` fora de `dossiers.infrastructure.extraction` |
| `jinja2 only in the orchestration render adapter (DLV-02)` | `jinja2` fora de `orchestration.infrastructure.render` |

### As pontes do bootstrap

Como os módulos não se importam, cada vez que um precisa do outro existe uma ponte em `app/bootstrap/`. A ponte converte o tipo de um módulo no tipo do outro, campo a campo.

| Ponte | Quem precisa de quem | Por quê |
|---|---|---|
| `admin_bridge.py` | o acervo precisa do motor e do conhecimento | mostrar o squad como o motor o executa; limpar o cache do catálogo do motor quando o acervo grava; reindexar a fatia de dossiê que mudou; pedir ao LLM do motor a sugestão de elenco do Studio (AD-22) |
| `dossier_bridge.py` | o motor precisa dos dossiês | entregar trechos e resumos de dossiê à lente |
| `knowledge_bridge.py` | o motor precisa do corpus do cliente | a busca `buscar_conhecimento` e o resumo dos anexos no desafio |
| `client_layer_bridge.py` | o motor precisa do contexto do cliente; o acervo precisa do motor | levar diretrizes e documentos do cliente ao prompt; mostrar no Studio "Como o agente vê" (esta segunda parte é 🎯, nota 44 §3.3) |
| `summary_bridge.py` | o conhecimento precisa do LLM | resumir o anexo da home com o mesmo gateway, limites e fila de chamadas do motor |
| `attachment_tickets_bridge.py` | o conhecimento precisa do Redis de tickets do motor | abrir o acompanhamento ao vivo do anexo com ticket de uso único |
| `search_call_log.py` | o log de chamadas mora no motor, a busca no conhecimento | gravar embedding e rerank em `orch_llm_call` (AD-28) |

O resto do `bootstrap` é montagem: `container.py` (o ponto de composição), `settings.py` (a configuração), `auth.py` (o autenticador), `env_secret.py`, `secrets.py` e `rotating_secret.py` (segredos da AWS e rotação de chave), `observability.py` (log e tracing).

### Os grupos de rotas

| Prefixo | Quem chama | O que tem |
|---|---|---|
| `/health`, `/health/live`, `/health/ready` | ALB e operação | vida do processo; `ready` exige Postgres |
| `/api/v1/*` | contrato próprio da v4 (no OpenAPI) | `/runs` (sessão crua, eventos, pendências humanas), `/dossiers`, `/admin/{squads,agents,methods,dossiers,workflows}` |
| `/squad/v1/*` | o front, pela camada de compatibilidade (fora do OpenAPI, AD-11) | `session` (criar, detalhe, stream, chat, aprovar, retomar, relatório de LLM; 🎯 `versions` e `chat/confirm`, nota 43 §3; 🎯 `lock`, nota 41 §3), `session/triage` e `session/suggestions`, `participants`, `catalog`, 🎯 `processes` (nota 44 §3.2), 🎯 `componentes` (nota 40 §3.2), o CRUD `squads/agents/methods/dossiers`, `rag` (anexos e corpus; 🎯 `rag/extract-text`, nota 44 §3.4), `knowledge/{dossie}/{arquivo}` |
| `/squad/studio/*` | o Squad Studio | gravar rascunho, publicar, despublicar, `suggest-experts`; 🎯 `propose` (o compositor; recebe o squad da tela e completa o elenco; nota 44 §3.1, AD-42 e AD-49 a criar), 🎯 `propose-chat-script` e `rehearse-chat-script` (nota 41 §3.6 e §3.7, AD-39 e AD-40 a criar) |
| `/squad/clients/*` | a aba do cliente no Studio | a camada do cliente: diretrizes e documentos; 🎯 resumo, prévia e acervo (nota 44 §3.3) |
| `/squad/catalog/*` | o Studio | audiência do squad (`audience`, `personalizar`) |

### As tabelas

Tudo mora no schema `ai_crew` do Postgres. São dois grupos.

**O acervo**, que já existia antes da v4 (21 tabelas no dump de 05/10/2026): identidades (`squad`, `expert`, `method`, `dossier`, `dossier_slice`, `visual_artifact`), versões (`<entidade>_version`) e composição (`squad_role`, `squad_phase`, `squad_expert`, `expert_method`, `expert_dossier`...). A baseline da v4 não recria nem altera nada disso. As migrations seguintes, porém, mexem em algumas: a `v4_0004` tira `squad.tenant_id` e põe `all_clients` e `personalizar`; a `v4_0007` regrava `expert_version.avatar_url`; a `v4_0008` reescreve a função do trigger de imutabilidade; a `v4_0012`, `v4_0013` e `v4_0015` acrescentam colunas. As migrations 🎯 da Flint vão mexer de novo: a `v4_0018` e a `v4_0023` no `CHECK` de `visual_artifact`, e a `v4_0020` com uma coluna em `squad_version`. Ver [[acervo]].

**As tabelas próprias da v4**, listadas em `OWN_TABLES` (`orchestration/infrastructure/persistence/own_tables.py`). Só elas o Alembic cria, altera ou apaga:

| Grupo | Tabelas |
|---|---|
| Execução | `orch_run`, `orch_run_step`, `orch_artifact`, `orch_human_request`, `orch_chat`, `orch_run_pin`; 🎯 `orch_run_context` (a criar pela `v4_0021`, nota 43 §4.1) |
| Log de LLM | `orch_llm_call` |
| Extensões do catálogo | `orch_expert_settings`, `orch_method_settings`, `orch_phase_settings` |
| Acervo novo (v4) | `squad_tenant`, `client_layer_doc`, `squad_seat`, `squad_phase_seat`, `expert_dossier_line`, `expert_dossier_line_slice`, `expert_tension` |
| Conhecimento | `orch_dossier_ingestion`, `orch_document`, `orch_chunk` |

O Alembic da v4 registra a versão em `ai_crew.alembic_version_v4`, separado do serviço antigo.

### As migrations

Em `apps/api-ai-squad/migrations/versions/`. Não existe arquivo `v4_0011`: ela se perdeu antes do commit e foi absorvida pela `v4_0012`.

| Migration | Para que serve |
|---|---|
| `v4_0001_baseline` | extensão `vector` e as 10 tabelas `orch_*` iniciais (run, passo, artefato, pendência humana, settings, ingestão, documento, chunk) |
| `v4_0002_graph_engine` | `orch_run.engine` (`loop` ou `graph`) e os tipos de passo `LENS`, `PHASE`, `TURN` |
| `v4_0003_deliverable_chat` | o passo `DELIVERABLE` e a tabela `orch_chat` |
| `v4_0004_squad_audience` | audiência do squad: `squad_tenant` (N:N), `all_clients`, `personalizar`, slug global; sai `squad.tenant_id` |
| `v4_0005_llm_call_log` | `orch_llm_call` (uma linha por chamada) e `orch_run.created_by_name` |
| `v4_0006_llm_call_prompt` | `orch_llm_call.prompt`, o texto exato enviado |
| `v4_0007_agent_art_generic_names` | artes de agente com nome genérico (`h-NNN`, `m-NNN`) em `expert_version.avatar_url` |
| `v4_0008_purge_archived` | deixa excluir de vez a versão publicada de squad ou agente arquivado |
| `v4_0009_phase_inject_methods` | `orch_phase_settings.inject_methods`, o corte de métodos por fase |
| `v4_0010_knowledge_corpus` | `orch_document` e `orch_chunk` viram o corpus de cada cliente (anexos e entregáveis) |
| `v4_0012_acervo_aditivo` | assento (`squad_seat`), quem senta na fase, linha de dossiê, tensões, pin do run e colunas novas de fase, método e squad |
| `v4_0013_squad_deliverable_layout` | `squad_version.deliverable_layout`, a estrutura do entregável |
| `v4_0014_client_layer` | `client_layer_doc`, diretrizes e documentos do cliente |
| `v4_0015_dossier_slice_removed` | `dossier_slice.removed_at`, tirar documento do dossiê sem apagar histórico |
| `v4_0016_fila_por_tenant` | índice que garante no máximo uma sessão em andamento por cliente |
| `v4_0017_attachment_summary` | etapa, resumo e código de falha do anexo em `orch_document` |

#### As migrations a criar (🎯)

A `v4_0017` é a head desta árvore. As seis abaixo não existem aqui: são o backend da Flint, com nome e ordem fixados na nota 42 §2.

| Migration | Para que vai servir | Spec |
|---|---|---|
| 🎯 `v4_0018_visual_artifact_modulo` | a categoria `modulo` em `visual_artifact`, o contrato por componente do entregável | nota 39 §4 |
| 🎯 `v4_0019_session_lock` | a trava da sessão (`lock_sub`, `lock_name`, `lock_until` em `orch_run`) | nota 41 §4 |
| 🎯 `v4_0020_squad_chat_script` | `squad_version.chat_script`, o [[roteiro-de-chat]] | nota 41 §4 |
| 🎯 `v4_0021_session_lineage` | a [[linhagem]] do refazer, `orch_run_context`, e `moment`, `intent`, `effect` em `orch_chat` | nota 43 §4.1 |
| 🎯 `v4_0022_lineage_version_unique` | versão única por linhagem (`uq_orch_run_lineage_version`) | nota 43 §4.2 |
| 🎯 `v4_0023_deliverable_corpus` | a categoria `layout` em `visual_artifact` e o corpus do entregável (`corpus/library`) no banco | nota 40 §4 |

### A configuração

Tudo vem de variável de ambiente, lida por `Settings` (`app/bootstrap/settings.py`). Em ambiente AWS, a task só recebe o ponteiro do segredo compartilhado, e `env_secret.py` copia o JSON dele para o ambiente antes de ler. Os grupos, na ordem do arquivo:

| Grupo | Exemplos |
|---|---|
| Aplicação | `ENV` (obrigatório), `APP_MODE`, `API_PORT` (5804 por padrão; 5802 na AWS), `MAX_REQUEST_BODY_BYTES`, `MAX_RUN_INPUT_BYTES` |
| Banco | `DATABASE_URL` ou `DB_SECRET_ARN`, pool |
| Redis | `REDIS_URL` ou `REDIS_SECRET_ARN`, `REDIS_TLS`, `REDIS_CLUSTER_MODE`, breaker |
| Segredo compartilhado | `AWS_SECRET_ARN`, `AWS_ENDPOINT_URL` |
| LLM (Azure OpenAI) | `LLM_PROVIDER`, `LLM_CLIENT`, `AZURE_OPENAI_*`, esforço de raciocínio, `LLM_MAX_CONCURRENCY`, `LLM_TIMEOUT_SECONDS`, `MODEL_PRICING` |
| LLM (LiteLLM) | `LITELLM_BASE_URL`, `LITELLM_API_KEY`, modelos, `LITELLM_API_VERSION`; `API_APP_INTERNAL_URL` ou `API_APP_URL` (o ledger) |
| LLM (Claude API) 🎯 nota 45 | `ANTHROPIC_API_KEY`, `ANTHROPIC_ORCHESTRATOR_MODEL`, `ANTHROPIC_PARTICIPANT_MODEL`, `ANTHROPIC_MIN_OUTPUT_TOKENS`, `LLM_MODEL` |
| Busca | `SEARCH_PROVIDER` (`cohere` ou `fake`), `COHERE_*`, `EMBEDDING_DIMENSIONS` (obrigatório) |
| Motor | worker, lease, tentativas, limites por run (`DEFAULT_MAX_STEPS`, `DEFAULT_MAX_TOTAL_TOKENS`, `DEFAULT_MAX_COST_USD`), `RUN_ENGINE_DEFAULT` |
| Motor de sessão (`graph`) | `SESSION_LENS_CONCURRENCY`, `SESSION_SPAWN_TOOLS`, `SESSION_CONVENE`, `SESSION_GATE_QUESTION`, tetos de caracteres |
| Corpus do cliente | `KNOWLEDGE_BUCKET`, tamanho e resumo dos anexos, `KNOWLEDGE_TOP_K` |
| Entregável | tetos da síntese, amostras do juiz, concorrência das ondas |
| Auth | `AUTH_ENABLED` (falso só com `ENV=local`), `JWT_ISSUER`, `JWT_AUDIENCE`, `JWKS_URL` ou `JWT_PUBLIC_KEY`, `ROLE_SCOPES`, `LOCAL_AUTH_*` |
| Observabilidade | `LOG_LLM_PAYLOADS` (só `local` ou `dev`), `OTEL_EXPORTER_OTLP_ENDPOINT` |

`Settings` recusa combinações incoerentes no boot. Exemplo: qualquer provedor real sem `API_APP_INTERNAL_URL` ou `API_APP_URL` não sobe.

### Os provedores de LLM

`LLM_PROVIDER` aceita três valores (`LlmProvider` em `settings.py`); o quarto, `anthropic`, é 🎯:

| Valor | O que é | Estado |
|---|---|---|
| `azure_openai` (padrão; `azure` também é aceito) | Azure OpenAI, pelo SDK `openai` (`LLM_CLIENT=sdk`) ou por LangChain (`LLM_CLIENT=langchain`) | ✅ produção |
| `litellm` | o gateway LiteLLM da plataforma, compatível com OpenAI | ✅ |
| `anthropic` | a Claude API pelo SDK oficial, Claude Sonnet 5.5 nos dois papéis (AD-46 a criar) | 🎯 nota 45 §5.1 |
| `fake` | respostas determinísticas, custo zero, sem ledger | ✅ testes e ambiente local |

Toda chamada passa por três camadas em volta do provedor, montadas em `container.py`: `SystemLoggingLlmGateway` (log de sistema), `CallLoggingLlmGateway` (grava `orch_llm_call`) e `UsageReportingLlmGateway` (publica no ledger do api-app). Detalhe em [[consumo-de-llm]].

### Redis e o modo degradado

O Redis é opcional. Com `REDIS_URL`, a v4 usa para:

- avisar o worker que há sessão nova (sem ele, o worker consulta o Postgres de tempos em tempos);
- publicar e ler os eventos da sessão ao vivo (o stream da sala);
- idempotência da criação de sessão;
- tickets de uso único do stream da sessão e do stream do anexo;
- o limite global de chamadas simultâneas ao LLM entre instâncias;
- cache do catálogo, do squad da sessão e do material da sessão.

Sem Redis, ou com o Redis caindo (o circuit breaker abre), entram os adaptadores degradados de `cache/degraded.py`: o worker faz polling, os eventos não são publicados e o stream responde 503, a idempotência fica só no `client_request_id` do Postgres, e o limite de chamadas vira só local (`LocalLlmRateLimiter`). As chaves usam o prefixo `{app_name}:{env}:`.

### `APP_MODE`

| Valor | O processo faz |
|---|---|
| `all` (padrão) | serve HTTP e roda o worker dentro do mesmo processo |
| `api` | só HTTP; retoma ingestões pendentes |
| `worker` | só o worker, sem HTTP; sobe por `python -m app.worker` (`create_app` recusa esse modo) |

### O front

Em `apps/web/src/features/aira-squad/`. Rotas em `apps/web/src/App.tsx`.

| Tela | Rota | Arquivo principal |
|---|---|---|
| Home (o pedido e os anexos) | `/` | `apps/web/src/features/home/HomeView.tsx`, `use-home-attachments.ts` |
| [[triagem\|Triagem]] | `/canvas/triage` | `TriageView.tsx`, `lib/use-triage-agent.ts`, `lib/triage-agent.ts`, `lib/triage-suggest.ts` |
| Sala da sessão | `/canvas/:sessionId/:tab` (`entregavel` ou `arquivos`) | `CanvasView.tsx`, `components/HubChatPanel.tsx`, `components/GateChatCard.tsx`, `components/JanelaDaSessao.tsx`, `components/HeaderDaSessao.tsx` |
| Minhas Squads e Sessões | `/canvas/library/*` | `LibraryView.tsx`, `library/SquadSessionsActivity.tsx` |
| [[squad-studio\|Squad Studio]] | `/canvas/studio/*` | `studio/` (`compose/`, `plan/`, `agent/`, `client/`, `deliverable/`, `knowledge/`) |

Os clientes HTTP ficam em `lib/` (`squad-engine.ts` concentra a sessão) e em `studio/lib/` (o Studio, inclusive `participants-api.ts`).

### Os outros serviços que a v4 toca

| Serviço | Como a v4 o usa |
|---|---|
| `apps/api-gateway` | repassa `/squad/*` inteiro para `API_AI_SQUAD_URL`; libera sem JWT só os streams abertos por ticket |
| `apps/api-app` | recebe um evento por chamada de LLM em `POST /internal/llm-usage` (o ledger de custo, AD-27) |
| `apps/api-auth` | assina o JWT; a v4 confere pelo `JWKS_URL` ou pela chave pública, e lê `tenant_id`, papéis e `name` |
| `apps/api-personas-sinteticas-quali` | a v4 lê direto as tabelas `personas.personas` e `personas.grupos_persona` no mesmo Postgres, para a galeria de [[participantes]] (AD-12) |
| `apps/api-ai-squad-old` | o motor antigo; a v4 não o importa nem o chama |

## Se você vai mexer em X, leia Y

| Se você vai mexer em | Leia |
|---|---|
| a execução de uma fase ou do squad | [[motor]], [[executor]], [[passo]], [[03-execucao]] |
| o que a sessão guarda e seus limites | [[sessao]], [[chaves-da-sessao]] |
| a pausa da fase e o chat | [[validacao-humana]], [[chat-da-sessao]], [[validar-e-conversar]] |
| o acervo ou o Studio | [[acervo]], [[squad-studio]], [[squad]] |
| anexos e o RAG do cliente | [[anexo]], [[corpus-do-cliente]] |
| custo, log de chamadas, provedor de LLM | [[consumo-de-llm]] |
| a home e a sugestão de squads | [[triagem]] |
| a galeria de agentes e personas | [[participantes]] |
| a medida de qualidade do motor | [[avaliacao-de-qualidade]] |

## Relações

- [[arquitetura]]: o desenho conceitual; esta nota é o endereço de cada peça no código.
- [[visao-geral]]: a porta de entrada do vault.
- [[alvo-x-hoje]]: o que o alvo promete e o que a v4 entrega.
- [[glossario]]: os nomes de tela, de banco e de código.

> [!example]- Para devs e agentes de IA
> **Ponto de entrada.** `uvicorn app.main:create_app --factory` (ou `python -m app.main`). As rotas de negócio entram por `business_routers()` com prefixo `/api/v1`; as de compatibilidade por `compat_routers()`, na raiz e fora do OpenAPI (decisão A-7). Os casos de uso chegam às rotas por `request.app.state` (`orchestration`, `dossiers`, `admin`), preenchido no lifespan, para nenhum módulo importar o bootstrap.
>
> **Pastas por módulo.** `orchestration/infrastructure/` tem `cache/`, `engine/` (o LangGraph mora em `engine/graph`), `llm/` (adaptadores `azure_openai.py`, `langchain_azure.py`, `litellm.py`, `fake_gateway.py`, os decorators e `pricing.py`; o adaptador Anthropic é 🎯, nota 45 §5.1), `persistence/`, `render/` (Jinja), `usage/`, `worker/`. Os prompts ficam em `orchestration/application/engine/prompts/`. `dossiers/infrastructure/` tem `extraction/`, `ingestion/`, `persistence/`, `providers/` (Cohere), `storage/` (S3), `summary/`.
>
> **Armadilhas.**
> - Tabela nova só entra no Alembic se estiver em `OWN_TABLES`; o `include_object` de `migrations/env.py` ignora o resto.
> - A docstring da `v4_0010` diz `Revises: v4_0008_purge_archived`, mas o `down_revision` é `v4_0009_phase_inject_methods`. Vale o código.
> - Tabela do acervo alterada por migration nova exige regerar `tests/fixtures/ai_crew_schema.sql` (`scripts/dump_ai_crew_schema.sh`).
> - `MODEL_PRICING` sem o deployment em uso faz a chamada custar 0 (com um aviso no log), e aí `DEFAULT_MAX_COST_USD` nunca dispara.
> - O gateway tem default `API_AI_SQUAD_URL=http://localhost:5803`; a v4 sobe em 5804 por padrão e em 5802 na AWS.
> - `ROLE_SCOPES` padrão dá todos os escopos (`runs:read`, `runs:write`, `catalog:admin`) só ao `mjv-admin`; os outros papéis recebem `DEFAULT_ROLE_SCOPES` (`runs:read` e `runs:write`).
> - 🎯 nesta branch: AD-36 a AD-50 e `v4_0018` a `v4_0023` não existem aqui. São a criar, com a numeração da nota 42 (§2 e §6) de `docs/handoff-backend/`; `decisions.md` vai até a AD-35.
> - `x-customer-id` é o cliente escolhido pelo `mjv-admin`; sem ele, várias leituras do admin enxergam todos os clientes (escopo `unscoped`).
