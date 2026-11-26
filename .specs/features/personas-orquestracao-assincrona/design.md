# Orquestração Assíncrona da Geração de Personas — Design

**Spec**: `.specs/features/personas-orquestracao-assincrona/spec.md`
**Status**: Draft

> Nota: a skill `mermaid-studio` não está instalada neste ambiente — os diagramas abaixo são blocos mermaid inline. Instalá-la permite renderizar/validar/tematizar como SVG/PNG.

---

## ⚠️ Achado de infra que precisa de confirmação antes das Tasks

Ao inspecionar os `template.yaml` (SAM) das 3 lambdas, descobri que **`aira-persona-orchestration` e `aira-persona-generate` já têm, cada uma, sua própria fila SQS + DLQ + event source mapping** (mesmo padrão de `aira-orchestration`) — provisionadas pelos scaffolds anteriores, mas **nunca conectadas entre si** (handlers só fazem `TODO`).

A decisão já confirmada pelo usuário é **invoke direto Lambda-to-Lambda** entre esses dois hops. Isso significa que as filas `aira-persona-orchestration-<env>` e `aira-persona-generate-<env>` (+ suas DLQs) **ficam órfãs** — ninguém mais publica nelas. Recomendo removê-las dos respectivos `template.yaml` na fase de Tasks (ver Tech Decisions #5). Se preferir mantê-las como caminho alternativo/futuro, avise antes da execução.

---

## Architecture Overview

O pipeline tem 3 saltos entre lambdas, dos quais **apenas o primeiro usa SQS** (fila já existente `aira-orchestration-<env>`); os demais são invocações diretas (`lambda.invoke`, `InvocationType=Event`). O estado (plano, progresso, dados gerados) vive inteiramente no Redis durante o processamento; o Postgres só é escrito no final, pela própria api-personas, disparada por um callback HTTP interno da última lambda a terminar.

```mermaid
sequenceDiagram
    autonumber
    participant FE as Cliente/Frontend
    participant API as api-personas<br/>(routes/orquestracao.py)
    participant SQS as SQS<br/>aira-orchestration-&lt;env&gt;
    participant L1 as Lambda<br/>aira-orchestration
    participant L2 as Lambda<br/>aira-persona-orchestration
    participant L3 as Lambda<br/>aira-persona-generate (xN)
    participant R as Redis<br/>(ElastiCache)
    participant PG as Postgres

    FE->>API: POST /personas/orquestracao
    API->>API: valida quantidade (1..20)<br/>gera job_id (uuid4)
    API->>SQS: request_persona_orchestration.solicitar(...)<br/>send_message(job_id, payload)
    API-->>FE: 202 {job_id}

    SQS->>L1: evento SQS (batch)
    L1->>L2: invoke(Event, payload)

    L2->>R: SET NX persona_job:{job_id}:meta (plano, status=planejado)
    L2->>L2: perfis básicos (1 LLM call, N perfis)
    L2->>R: SET persona_job:{job_id}:pendentes = N
    loop para cada perfil i (fan-out)
        L2->>L3: invoke(Event, {job_id, i, perfil, ...})
    end

    par N invocações paralelas
        L3->>L3: narrativa/personalidade/conhecimento/âncoras/resumo (LLM)
        L3->>R: SET persona_job:{job_id}:persona:{i} (status, sub_etapa)
        L3->>R: SET persona_job:{job_id}:persona:{i} (dados_completos, status=concluido|erro)
        L3->>R: DECR persona_job:{job_id}:pendentes
        alt pendentes == 0
            L3->>R: SET meta.status = concluido
            L3->>API: POST /personas/interno/orquestracao/{job_id}/concluido<br/>(X-Internal-Token)
        end
    end

    API->>R: MGET persona_job:{job_id}:persona:* (status=concluido)
    API->>PG: db.inserir_persona(...) por persona concluída
    API->>R: SET meta.status = persistido

    FE->>API: GET /personas/orquestracao/{job_id}/status (polling)
    API->>R: GET meta + personas
    API-->>FE: {status, progresso_percentual, personas:[...]}
```

```mermaid
graph TD
    FE[Frontend] -->|POST /personas/orquestracao| API[api-personas]
    FE -->|GET /personas/orquestracao/id/status| API
    API -->|send_message| Q1[(SQS aira-orchestration)]
    Q1 --> L1[Lambda aira-orchestration]
    L1 -->|invoke Event| L2[Lambda aira-persona-orchestration]
    L2 -->|invoke Event x N| L3[Lambda aira-persona-generate]
    L2 -.-> Layer[[Layers aira-deps + aira-persona-domain]]
    L3 -.-> Layer
    L2 --> Redis[(Redis / ElastiCache)]
    L3 --> Redis
    API --> Redis
    L3 -->|POST callback interno| API
    API --> PG[(Postgres)]
```

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
|---|---|---|
| `services/progress.py::ETAPAS_PADRAO` (pesos das sub-etapas) | `apps/api-personas-sinteticas-quali/services/progress.py:9-18` | Portar a mesma lista de pesos para calcular `progresso_percentual` por persona dentro da lambda (layer) e no agregado do job |
| `_gerar_perfis_basicos` (perfis básicos, 1 LLM call/lote) | `apps/api-personas-sinteticas-quali/gerador_personas.py:595-728` | Portar para o layer, chamado por `aira-persona-orchestration` antes do fan-out |
| `_worker_persona` (construção de 1 persona) | `apps/api-personas-sinteticas-quali/services/persona.py:171-359` | Portar para o layer, chamado por `aira-persona-generate`; mesmas 5 chamadas LLM + montagem de `dados_completos` |
| `CamadaPsicografica._llm_structured` (client OpenAI/Azure + retries + fallback) | `apps/api-personas-sinteticas-quali/camada_psicografica.py:303-389` | Portar integralmente para o layer — inclui o workaround do `openai==1.58.1` (ver CONCERNS.md #13); **não reimplementar do zero** |
| `infra/llm_client.get_llm_provider` (resolução de provider/model) | `apps/api-personas-sinteticas-quali/infra/llm_client.py:40-74` | Portar versão simplificada para o layer (a lambda não tem `Depends`, resolve direto de env/secret) |
| Padrão de `boto3.client(..., endpoint_url=AWS_ENDPOINT_URL)` para localstack/ministack | `apps/api-personas-sinteticas-quali/config.py:48-51` | Mesmo padrão para o novo client SQS em `request_persona_orchestration` |
| Padrão de carregamento de config via Secret Manager + fallback `.env` | `apps/api-personas-sinteticas-quali/config.py:60-90` | Adicionar `REDIS_HOST`, `REDIS_PORT`, `SQS_ORCHESTRATION_QUEUE_URL`, `INTERNAL_ORCHESTRATION_TOKEN` seguindo o mesmo bloco secret/env |
| `db.inserir_persona` + model `Persona` | `apps/api-personas-sinteticas-quali/db.py:566-579`, `models.py:35-45` | Reusado sem alteração pelo novo endpoint de persistência final (mesmo caminho do fluxo síncrono) |
| Padrão `ReportBatchItemFailures` + SAM (Python 3.13 arm64, Queue+DLQ) | `apps/microservices/aira-orchestration/template.yaml` | Mantido para `aira-orchestration`; **removido** (Queue/DLQ/Event) dos outros dois SAM templates (ver Tech Decisions #5) |
| Lambda Layer `aira-deps-layer` (já publica `openai==1.58.1` e `pydantic==2.10.4`, idênticos ao pin da api-personas) | `apps/microservices/layers/aira-deps-layer/dependencies/requirements.txt` | **Reaproveitado diretamente** para as dependências de terceiros (openai/pydantic) das 2 lambdas de persona — só precisa adicionar `redis` ao seu `requirements.txt`. Não recriar um layer de dependências do zero |
| Callback lambda → endpoint HTTP interno de status | `.specs/features/rag-status-callback/spec.md` (R1, R5) | Padrão de token compartilhado (`INTERNAL_*_TOKEN`) reaplicado como `INTERNAL_ORCHESTRATION_TOKEN` |

### Integration Points

| Sistema | Método de integração |
|---|---|
| SQS (`aira-orchestration-<env>`) | `request_persona_orchestration` publica via `boto3.client("sqs").send_message` |
| Lambda → Lambda | `boto3.client("lambda").invoke(InvocationType="Event")` |
| Redis / ElastiCache | `redis-py` (`redis.Redis(host=REDIS_HOST, port=REDIS_PORT)`) — **sem AUTH** (cluster provisionado sem token, ver `infra/cdk/lib/elasticache-construct.ts`), lambdas e api-personas precisam apenas de reachability de rede (VPC) |
| Postgres | `db.inserir_persona` (inalterado) — só chamado pela api-personas, nunca pelas lambdas |
| api-personas ← Lambda (callback) | `POST /personas/interno/orquestracao/{job_id}/concluido` com header `X-Internal-Token`, sem `Depends(get_current_user)` |

---

## Components

### `services/request_persona_orchestration.py` (novo)

- **Purpose**: Publicar a solicitação de geração assíncrona na fila SQS consumida por `aira-orchestration`.
- **Location**: `apps/api-personas-sinteticas-quali/services/request_persona_orchestration.py`
- **Interfaces**:
  - `solicitar(quantidade: int, instrucoes: str, grupo: str | None, grupo_id: str | None, atributos: dict | None, contexto_produto: str | None, user_id: str, *, sqs_client) -> str` — monta o payload, gera `job_id` (`uuid4`), chama `sqs_client.send_message(QueueUrl=config.SQS_ORCHESTRATION_QUEUE_URL, MessageBody=json.dumps(payload))`, retorna `job_id`.
- **Dependencies**: `boto3` (client `sqs` injetado via `Depends` no router, mesmo padrão de `provider: LLMProvider = Depends(get_llm_provider)`), `config.SQS_ORCHESTRATION_QUEUE_URL`.
- **Reuses**: padrão `boto3.client(..., endpoint_url=config.AWS_ENDPOINT_URL or None)` de `config.py:48-51`.

### `routes/orquestracao.py` (novo router)

- **Purpose**: Expor os 2 endpoints públicos do novo fluxo — disparo e consulta de status.
- **Location**: `apps/api-personas-sinteticas-quali/routes/orquestracao.py`
- **Interfaces**:
  - `POST /` (montado sob prefixo `/personas/orquestracao`, mesma auth `Depends(get_current_user)` do restante do app) — valida `quantidade` (reusa `MAX_PERSONAS_POR_REQUISICAO` de `routes/personas.py`), chama `request_persona_orchestration.solicitar(...)`, retorna `202 {"job_id": ...}`.
  - `GET /{job_id}/status` — chama `persona_job_store.buscar_status(job_id)`; `404` se não existir; `502` se Redis indisponível.
- **Dependencies**: `services.request_persona_orchestration`, `services.persona_job_store` (abaixo), `get_current_user_id`.
- **Reuses**: `MAX_PERSONAS_POR_REQUISICAO` (import de `routes/personas.py`, não duplicar a constante).

### `routes/interno.py` (novo router, callback)

- **Purpose**: Receber a notificação de conclusão do job vinda da lambda `aira-persona-generate` e disparar a persistência final.
- **Location**: `apps/api-personas-sinteticas-quali/routes/interno.py`
- **Interfaces**:
  - `POST /orquestracao/{job_id}/concluido` (montado sob prefixo `/personas/interno`, **sem** `Depends(get_current_user)` — protegido por `Depends(verify_internal_token)`) — chama `services.persistir_personas_geradas.persistir(job_id)`.
- **Dependencies**: `verify_internal_token` (novo, compara header `X-Internal-Token` com `config.INTERNAL_ORCHESTRATION_TOKEN`, análogo ao `INTERNAL_UPLOAD_TOKEN` do `rag-status-callback`), `services.persistir_personas_geradas`.
- **Reuses**: padrão de dependency function de `auth_dependency.py` (mesmo formato, header diferente).

### `services/persona_job_store.py` (novo)

- **Purpose**: Encapsular leitura/escrita das chaves Redis do domínio (usado pelos 2 routers acima; espelha as mesmas chaves que as lambdas escrevem, mas só a api-personas usa este módulo — as lambdas usam sua própria cópia no layer, ver abaixo).
- **Location**: `apps/api-personas-sinteticas-quali/services/persona_job_store.py`
- **Interfaces**:
  - `buscar_status(job_id: str, *, redis_client) -> dict | None` — lê `persona_job:{job_id}:meta` + `MGET` de todas as `persona_job:{job_id}:persona:*`; retorna `None` se a chave meta não existir.
  - `buscar_personas_concluidas(job_id: str, *, redis_client) -> list[dict]` — filtra apenas as com `status == "concluido"`, retorna `dados_completos` de cada uma.
  - `marcar_persistido(job_id: str, *, redis_client) -> None` — `SET persona_job:{job_id}:meta.status = "persistido"` (idempotência do callback).
- **Dependencies**: `redis-py`, `config.REDIS_HOST`/`REDIS_PORT`.
- **Reuses**: nada existente (primeira integração Redis em Python no projeto).

### `services/persistir_personas_geradas.py` (novo)

- **Purpose**: Ler as personas `concluido` do Redis e persisti-las no Postgres, de forma idempotente.
- **Location**: `apps/api-personas-sinteticas-quali/services/persistir_personas_geradas.py`
- **Interfaces**:
  - `persistir(job_id: str, *, redis_client) -> int` — se `meta.status == "persistido"`, retorna `0` sem reprocessar (idempotência); senão, para cada persona `concluido`, chama `db.inserir_persona(...)` (mesmos campos de `_worker_persona`/`persona.py:290-324`, usando `grupo`/`grupo_id`/`user_id` gravados no `meta` do job); ao final, `persona_job_store.marcar_persistido(job_id)`. Retorna a contagem persistida.
- **Dependencies**: `db.inserir_persona`, `services.persona_job_store`.
- **Reuses**: `db.inserir_persona` (`db.py:566-579`), model `Persona` (`models.py:35-45`) — **sem** alterações nesses dois arquivos.

### `apps/microservices/aira-orchestration` (existente, modificado)

- **Purpose**: Repassar o payload recebido via SQS para `aira-persona-orchestration`.
- **Location**: `apps/microservices/aira-orchestration/src/handler.py::_process_record`
- **Interfaces**: mantém assinatura `lambda_handler(event, context)`; `_process_record` agora chama `_invocar_persona_orchestration(payload)`.
- **Dependencies**: `boto3.client("lambda")`, env var `PERSONA_ORCHESTRATION_FUNCTION_NAME` (ex. `aira-persona-orchestration-${Environment}`).
- **Reuses**: contrato `ReportBatchItemFailures` já implementado; fila/DLQ próprias inalteradas.

### `apps/microservices/persona/aira-persona-orchestration` (existente, modificado)

- **Purpose**: Gerar os perfis básicos do lote (1 LLM call), montar e persistir o plano de progresso no Redis, e disparar 1 invocação de `aira-persona-generate` por persona.
- **Location**: `apps/microservices/persona/aira-persona-orchestration/src/handler.py`
- **Interfaces**: `lambda_handler(event, context)` — evento agora é a invocação direta (`Event`) de `aira-orchestration`, não mais SQS (ver Tech Decisions #5); `_process_record`-equivalente recebe o payload direto (não um envelope SQS).
- **Dependencies**: layers `aira-deps-layer` (openai/pydantic/redis) + `aira-persona-domain-layer` (perfis básicos + client Redis + client LLM), `boto3.client("lambda")` (para o fan-out), env vars `REDIS_HOST`/`REDIS_PORT`, `PERSONA_GENERATE_FUNCTION_NAME`.
- **Reuses**: `_gerar_perfis_basicos` portado no layer.

### `apps/microservices/persona/aira-persona-generate` (existente, modificado)

- **Purpose**: Construir 1 persona completa (5 LLM calls), atualizar progresso no Redis, salvar `dados_completos` no Redis, detectar conclusão do job (contador atômico) e, se for a última, notificar a api-personas.
- **Location**: `apps/microservices/persona/aira-persona-generate/src/handler.py`
- **Interfaces**: `lambda_handler(event, context)` — evento é a invocação direta de `aira-persona-orchestration` (payload: `job_id`, índice, perfil, `grupo`, `grupo_id`, `user_id`, `contexto_produto`).
- **Dependencies**: layers `aira-deps-layer` + `aira-persona-domain-layer`, `httpx`/`requests` (chamada HTTP ao callback), env vars `REDIS_HOST`/`REDIS_PORT`, `API_INTERNAL_BASE_URL`, `INTERNAL_ORCHESTRATION_TOKEN`.
- **Reuses**: `_worker_persona` portado no layer.

### `apps/microservices/layers/aira-deps-layer` (existente, modificado)

- **Purpose**: Fornecer `redis-py` às 2 lambdas de persona, junto com `openai`/`pydantic` que já publica.
- **Location**: `apps/microservices/layers/aira-deps-layer/dependencies/requirements.txt`
- **Change**: adicionar uma linha `redis>=5.0.0`. Nenhuma outra mudança — layer continua sendo só dependências de terceiros.
- **Reuses**: o layer inteiro (não recriar); `openai==1.58.1` e `pydantic==2.10.4` já alinhados com `api-personas-sinteticas-quali/requirements.txt`.

### `apps/microservices/layers/aira-persona-domain-layer` (novo)

- **Purpose**: Código de **domínio (primeira parte)** compartilhado entre `aira-persona-orchestration` e `aira-persona-generate` — evita duplicar ~1500 linhas de lógica de LLM/prompt em 2 lambdas (ver Tech Decisions #1). Separado do `aira-deps-layer` (que é só dependências de terceiros) para não misturar responsabilidades.
- **Location**: `apps/microservices/layers/aira-persona-domain-layer/` (estrutura de layer análoga ao `aira-deps-layer`, mas com `ContentUri` apontando para código-fonte próprio em vez de um `requirements.txt`)
- **Interfaces** (módulos portados, mantendo a mesma assinatura/comportamento do código-fonte original):
  - `gerador_personas.gerar_perfis_basicos(...)` (portado de `gerador_personas.py:595-728`)
  - `persona_worker.construir_persona(...)` (portado de `services/persona.py::_worker_persona`, sem a parte de fila/thread — retorna `dados_completos` em vez de enfileirar eventos)
  - `camada_psicografica.CamadaPsicografica` (portado de `camada_psicografica.py`, incluindo `_llm_structured` com o workaround do `openai==1.58.1`)
  - `redis_job_store.py` — mesmas chaves/operações de `persona_job_store.py` da api, porém do lado da lambda (escrita, não leitura): `criar_plano`, `atualizar_progresso_persona`, `salvar_dados_persona`, `decrementar_pendentes`
- **Dependencies**: depende do `aira-deps-layer` estar também anexado à função (para `openai`/`pydantic`/`redis`) — as duas lambdas de persona levam **2 layers** cada.
- **Reuses**: cópia fiel (não reimplementação) do código de `camada_psicografica.py` e `gerador_personas.py` — qualquer divergência de comportamento aqui quebra a fidelidade funcional exigida pela spec (Goals).

---

## Data Models

### SQS — mensagem publicada por `request_persona_orchestration`

```json
{
  "job_id": "uuid4-string",
  "quantidade": 5,
  "instrucoes": "string",
  "grupo": "string | null",
  "grupo_id": "uuid-string | null",
  "atributos": { "...": "..." },
  "contexto_produto": "string | null",
  "user_id": "string"
}
```

### Redis — `persona_job:{job_id}:meta` (Hash, TTL 24h)

| Campo | Tipo | Notas |
|---|---|---|
| `status` | string | `planejado` \| `em_andamento` \| `concluido` \| `persistido` |
| `total_personas` | int | = `quantidade` |
| `pendentes` | int | contador atômico (DECR a cada persona terminal) — quando chega a 0, dispara conclusão |
| `progresso_percentual` | float | agregado (P2), recalculado a cada atualização de persona |
| `grupo`, `grupo_id`, `user_id`, `contexto_produto` | string/null | copiados do payload, necessários na persistência final |
| `criado_em` | string ISO | timestamp de criação do plano |

### Redis — `persona_job:{job_id}:persona:{indice}` (Hash, mesmo TTL do job)

| Campo | Tipo | Notas |
|---|---|---|
| `status` | string | `pendente` \| `em_andamento` \| `concluido` \| `erro` |
| `sub_etapa` | string | uma de `ETAPAS_PADRAO` (voz, narrativa, personalidade_axiomas, ...) |
| `progresso_percentual` | float | progresso individual (peso das sub-etapas) |
| `nome` | string | preenchido assim que disponível |
| `mensagem_erro` | string \| null | preenchido só em `erro` |
| `dados_completos` | JSON string \| null | preenchido só em `concluido` — mesmo shape de `persona.py:290-319` |

### Callback interno — `POST /personas/interno/orquestracao/{job_id}/concluido`

```json
{ "job_id": "uuid4-string" }
```
Header: `X-Internal-Token: <INTERNAL_ORCHESTRATION_TOKEN>`. Resposta `204` (sucesso, idempotente) ou `502` (Redis/Postgres indisponível).

### `GET /personas/orquestracao/{job_id}/status` — resposta

```json
{
  "job_id": "uuid4-string",
  "status": "em_andamento",
  "progresso_percentual": 62.5,
  "total_personas": 5,
  "personas": [
    {"indice": 0, "status": "concluido", "nome": "...", "progresso_percentual": 100},
    {"indice": 1, "status": "em_andamento", "sub_etapa": "narrativa", "progresso_percentual": 34}
  ]
}
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto |
|---|---|---|
| Falha ao publicar SQS (`request_persona_orchestration`) | Exceção propagada, sem fallback silencioso | `POST /personas/orquestracao` responde 5xx |
| `body` SQS inválido em `aira-orchestration` | `batchItemFailures` (item retry via redrive policy existente) | mensagem some após `maxReceiveCount` → DLQ `aira-orchestration-dlq` |
| Falha no invoke `aira-orchestration → aira-persona-orchestration` | Erro propaga em `_process_record`, conta como falha do item de lote (retry SQS) | job nunca é criado; cliente vê `404` no status até expirar a fila/DLQ |
| Falha ao escrever plano no Redis (`aira-persona-orchestration`) | Propaga, não faz fan-out sem plano persistido | invocação de `aira-orchestration` é reconsiderada falha (retry) |
| Falha no invoke de 1 `aira-persona-generate` (throttling/erro de submissão) | `aira-persona-orchestration` marca aquela persona como `erro` diretamente no Redis (sem aguardar timeout) antes de seguir para as próximas | job não trava esperando uma persona que nunca rodou |
| Falha de etapa obrigatória (narrativa/personalidade/conhecimento/âncoras) em `aira-persona-generate` | Persona marcada `erro` no Redis, sem `dados_completos`; `DECR pendentes` roda mesmo assim (no `finally`) | as demais personas do job seguem normalmente (isolamento, igual ao fluxo síncrono) |
| Falha de etapa opcional (resumo/prompt_simulacao) | Tolerada (try/except), persona segue para `concluido` sem esses campos | igual ao comportamento hoje |
| Redis indisponível durante `aira-persona-generate` | Lambda falha (exceção não tratada) → retry padrão de invocação assíncrona da Lambda (2 tentativas automáticas) | se persistir, persona fica órfã sem contabilizar `pendentes` — risco aceito e registrado (Edge Case da spec) |
| Duas invocações decrementam `pendentes` para 0 "ao mesmo tempo" | Impossível pela atomicidade do `DECR` do Redis — só uma delas recebe o valor `0` como retorno | garante exatamente 1 chamada de callback por job |
| Callback chega duplicado (retry de rede) | `persistir_personas_geradas.persistir` checa `meta.status == "persistido"` antes de inserir — no-op idempotente | nenhuma persona duplicada no Postgres |
| `X-Internal-Token` ausente/incorreto no callback | `verify_internal_token` retorna 401 antes de tocar Redis/Postgres | protege o endpoint interno mesmo com ALB roteando `/personas/*` direto ao serviço (sem gateway) |
| `job_id` inexistente/TTL expirado em `GET /status` | `404` explícito | cliente sabe que precisa re-disparar a geração |
| Todas as personas terminam em `erro` | `persistir` não insere nada, mas ainda marca `persistido` (idempotência) e retorna `0` | sem erro adicional, consistente com a spec |

---

## Tech Decisions (só as não óbvias)

| Decisão | Escolha | Racional |
|---|---|---|
| Compartilhamento de código de domínio entre as 2 lambdas de persona | Novo Lambda Layer `aira-persona-domain-layer`, **separado** do `aira-deps-layer` existente (que continua só dependências de terceiros + ganha `redis`) — desvio do padrão "cada lambda 100% isolada" descrito nos READMEs atuais | Duplicar ~1500 linhas de prompts/LLM (`camada_psicografica.py`, `gerador_personas.py`) entre 2 lambdas cria risco real de divergência de resultado; reaproveita o `aira-deps-layer` já existente para as deps de terceiros em vez de recriá-lo |
| Estrutura de chaves no Redis | 1 Hash por job (`:meta`) + 1 Hash por persona (`:persona:{i}`), não 1 blob JSON único | Evita race de leitura-modificação-escrita quando N lambdas de `aira-persona-generate` escrevem progresso concorrentemente no mesmo job |
| Detecção de "job concluído" | Contador atômico `pendentes` com `DECR`, não "ler todas e checar se todas terminaram" | `DECR` é atômico no Redis; a alternativa (ler N status e comparar) tem race condition clássica de dupla-notificação quando 2 personas terminam quase simultaneamente |
| Idempotência da criação do plano | `SET persona_job:{job_id}:meta NX` (falha silenciosa se já existir) | SQS é *at-least-once*; `aira-orchestration` pode invocar `aira-persona-orchestration` mais de uma vez para o mesmo `job_id` |
| Filas SQS já existentes em `aira-persona-orchestration`/`aira-persona-generate` | Remover `Queue`/`DLQ`/`Events.SqsTrigger` desses 2 `template.yaml` na fase de Tasks | Ficam órfãs sob invoke direto (decisão confirmada #1) — manter geraria confusão sobre qual é o caminho real de disparo. **Ver aviso no topo deste documento — confirmar antes de remover.** |
| Acesso a dados das lambdas de persona | Nenhuma lambda acessa RDS/Postgres diretamente (mudança vs. suposição inicial da spec) | Persistência ficou só no lado da api-personas (regra confirmada pelo usuário); reduz superfície de IAM/VPC das lambdas (só precisam falar com Redis, LLM e, no caso da `generate`, com o callback HTTP) |
| Rede das lambdas (VPC) | `aira-persona-orchestration` e `aira-persona-generate` precisam estar na mesma VPC do ElastiCache, com rota de saída (NAT Gateway) para as APIs OpenAI/Azure | ElastiCache não é acessível fora da VPC; chamadas a LLM e ao callback HTTP exigem egress à internet — implica custo/latência de NAT que hoje nenhuma lambda do domínio persona paga (flag para revisão de custo na fase de Tasks) |
| Autenticação do callback interno | Header compartilhado `X-Internal-Token` (env `INTERNAL_ORCHESTRATION_TOKEN`), endpoint fora do `Depends(get_current_user)` | O ALB roteia `/personas/*` direto ao serviço sem passar pelo gateway (ver memória `project_alb_direct_path_routing`), então não há validação de JWT de usuário nesse caminho; mesma solução já usada em `rag-status-callback` |
| Fidelidade do client LLM portado | Copiar `_llm_structured` e o pin `openai==1.58.1` tal como estão, não reimplementar | CONCERNS.md #13 documenta um workaround específico (Responses API ausente + bug de schema strict nessa versão); reimplementar do zero arriscaria perder esse workaround |
| Onde gerar os "perfis básicos" (1 LLM call/lote) | Em `aira-persona-orchestration`, antes do fan-out — não em `aira-persona-generate` | É uma única chamada para o lote inteiro (não por persona); faz mais sentido no orquestrador, que já monta o plano, do que duplicar/coordenar entre N invocações de generate |

---

## Riscos conhecidos (herdados da spec, detalhados aqui)

- **NAT Gateway**: nenhuma lambda do domínio persona hoje sai da AWS-managed network; colocar 2 lambdas em VPC com NAT é uma mudança de custo/operação real, não coberta pelo escopo desta spec (deploy fica para Tasks/infra).
- **TTL do Redis vs. tempo de persistência**: se o callback falhar e não houver retry automático, os dados ficam no Redis até o TTL (24h) — não há hoje um mecanismo de reprocessamento automático após esse período; fica como risco aceito (mesma linha da spec).
