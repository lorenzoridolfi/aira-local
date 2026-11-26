# Rollout da Orquestração Assíncrona de Personas — Design

**Spec**: `.specs/features/personas-orquestracao-rollout/spec.md`
**Base já implementada**: `.specs/features/personas-orquestracao-assincrona` (não reabrir)

## Arquitetura

```mermaid
flowchart TD
  subgraph front["apps/web (flag VITE_PERSONAS_ASYNC)"]
    RV[ReviewAttributesView]
    S1[personas-sse.ts<br/>caminho ATUAL]
    S2[personas-orquestracao.ts<br/>NOVO]
    RV -->|flag OFF| S1
    RV -->|flag ON| S2
  end

  subgraph api["api-personas (ECS)"]
    P[POST /personas/orquestracao<br/>202 job_id + ticket]
    ST[GET /personas/orquestracao/:job_id/stream<br/>NOVO — SSE]
    IN[POST /personas/interno/.../concluido]
    OS[OrquestracaoService]
    OSS[OrquestracaoStreamService<br/>NOVO]
    JT[JobTicketService<br/>NOVO]
    P --> OS
    P --> JT
    ST --> JT
    ST --> OSS
    IN --> OS
  end

  S2 -->|POST| P
  S2 -->|EventSource| ST
  OS -->|send_message| SQS[(SQS aira-orchestration)]
  SQS --> L1[aira-orchestration]
  L1 -->|invoke Event| L2[aira-persona-orchestration]
  L2 -->|N invokes, sem teto| L3[aira-persona-generate ×N]
  L2 --> R[(ElastiCache Redis<br/>persona_job:*)]
  L3 --> R
  L3 -->|último: DECR == 0| IN
  OSS -->|polling read| R
  OS -->|persiste| PG[(Postgres)]
```

O único caminho de escrita no Redis continua sendo o das lambdas; a API só lê (e marca
`persistido`). O stream novo não introduz escrita nenhuma.

## Components

### 1. `apps/microservices/*/samconfig.toml` — 5 arquivos novos

Um por projeto SAM (2 layers + 3 lambdas). Perfis `dev`, `homolog`, `prod` com
`parameter_overrides`. **Nenhum segredo em texto claro**: só ARNs de secret e ids de rede
(que não são segredo). `stack_name` por ambiente, `resolve_s3 = true`, `capabilities = "CAPABILITY_IAM"`.

Parâmetros por stack (extraídos dos templates atuais, não inventados):

| Stack | Parâmetros exigidos |
| --- | --- |
| `aira-deps-layer`, `aira-persona-domain-layer` | `Environment` |
| `aira-persona-generate` | `Environment`, `VpcSubnetIds`, `VpcSecurityGroupIds`, `RedisHost`, `RedisPort`, `ApiInternalBaseUrl`, `LlmSecretArn`, `InternalOrchestrationTokenSecretArn` |
| `aira-persona-orchestration` | `Environment`, `VpcSubnetIds`, `VpcSecurityGroupIds`, `RedisHost`, `RedisPort`, `LlmSecretArn` |
| `aira-orchestration` | `Environment`, `BatchSize`, `MaxReceiveCount`, `OrchestrationConfigSecretArn` |

**Ordem de deploy (ROLL-02)** — metade imposta pelo CloudFormation, metade não:

- **Layers → funções de persona: imposta.** As funções usam `!ImportValue` do export
  `aira-deps-layer-arn-${Environment}` / `aira-persona-domain-layer-arn-${Environment}`. O
  CloudFormation RECUSA a stack da função enquanto o export não existir.
- **`generate` → `persona-orchestration` → `aira-orchestration`: NÃO imposta.** Aqui as
  referências são `!Sub` de nome de função e uma leitura do Secrets Manager em runtime. Fora de
  ordem, as três stacks sobem verdes e só quebram no primeiro job real.

É por causa da segunda metade que a ordem precisa ser um passo explícito do buildspec: o
CloudFormation não a protege.

**Ambientes**: os 5 templates declaram `AllowedValues: [dev, staging, prod]` — **não existe
ambiente `homolog`**, embora `homolog` seja a branch que dispara os builds. A branch `homolog`
constrói o ambiente `staging`.

### 2. `apps/microservices/buildspec.yml` — novo

Modelo dos 6 buildspecs existentes (`apps/api-personas-sinteticas-quali/buildspec.yml` é a
referência mais próxima): `version: '0.2'`, `runtime-versions: python: '3.13'` **entre aspas**
(sem elas o YAML lê como float — armadilha já documentada no repositório), `pip install aws-sam-cli`,
e um `sam build && sam deploy` por stack na ordem acima.

⚠️ O projeto CodeBuild correspondente **não existe** e a role SSO não cria/edita projeto do
CodeBuild. O buildspec entra no repositório agora e fica inerte até a infra criar o projeto —
mesmo padrão do buildspec da `api-personas`, que chegou antes do primeiro build. Disparo esperado
em `homolog`, como os outros 6.

### 3. `PEDIDO-INFRA.md` — documento de solicitação

Consolida, num só lugar: projeto CodeBuild a criar, permissões IAM do build, secrets a criar e
os valores de parâmetro por ambiente que só a infra tem. Vai como insumo do fluxo de e-mail que
o time já usa para infra.

Secrets envolvidos:

| Secret | Chaves | Consumidor |
| --- | --- | --- |
| `aira/{env}/orchestration-config` (novo) | `PERSONA_ORCHESTRATION_FUNCTION_NAME` | `aira-orchestration` (via `ORCHESTRATION_CONFIG_SECRET_ARN`) |
| `aira/{env}/orchestration-internal-token` (novo) | `token` | `aira-persona-generate` (dynamic reference no template) e `api-personas` (`INTERNAL_ORCHESTRATION_TOKEN`) — **o mesmo valor dos dois lados** |
| `aira/{env}/app` (existente) | `+ SQS_ORCHESTRATION_QUEUE_URL`, `+ INTERNAL_ORCHESTRATION_TOKEN` | `api-personas` |

### 4. `config.py` / disparo — verificação, não reescrita

`sqs_orchestration_queue_url` e `internal_orchestration_token` **já** existem em `Settings` e
**já** ficam fora de `_BOOTSTRAP_FIELDS` — ou seja, o secret já os sobrescreve pelo caminho
normal. Nada a mudar no carregamento; o que falta é o fail-loud:

- `OrquestracaoService.solicitar` passa a levantar `ServicoIndisponivel` quando a URL da fila é
  vazia (o router traduz para 503) e a propagar a falha do `send_message` como 502.
- `.env.example` ganha as duas chaves.

### 5. `JobTicketService` — novo (`application/job_ticket_service.py`)

Espelha `GerarDiretoStreamService` na emissão (JWT HS256, mesmo secret/TTL), com **duas
diferenças deliberadas**:

- claim `job_id` além de `sub` — o stream valida que o job pedido é o job do ticket (ROLL-10);
- **sem uso único**. No `gerar-direto` o uso único existe porque um 2º GET re-dispararia a
  geração; aqui o job roda nas lambdas e reconectar é exatamente o que se quer (ROLL-09). Não
  há chave `sse_ticket_used:*` neste fluxo.

### 6. `OrquestracaoStreamService` — novo (`application/orquestracao_stream_service.py`)

Async generator que faz polling do `RedisJobStore.buscar_status(job_id)` a cada
`ORQUESTRACAO_STREAM_POLL_SECONDS` (default 2s, configurável) e emite só quando o estado muda:

```
meta.status ∈ {planejado, concluido, erro, persistido}
persona[i] = {status: pendente|em_andamento|concluido|erro, sub_etapa, nome, mensagem_erro}
```

Tradução para o contrato de evento atual (mesmas chaves de `progress.py`, para o front não
precisar de shape novo):

- `total_etapas = total_personas × len(ETAPAS_PADRAO)`
- `etapa_global_atual = total_personas` (a fase `perfis` já terminou quando o plano existe)
  `+ Σ posição(sub_etapa) por persona não-pendente`
- `progresso_percentual = min(etapa_global/total_etapas × 100, 99.9)`
- terminal `concluido`: `evento_concluido(personas_salvas, total)` + contagem de falhas (ROLL-17)
- terminal `erro`: `{tipo: "erro", mensagem: meta.mensagem_erro}`
- job ausente → o router responde 404 **antes** de abrir o stream; job que some no meio (TTL)
  → terminal `erro` de expiração
- terminal também quando `pendentes <= 0` (não `== 0` — o `HINCRBY` não tem clamp)

Sem `sub_etapa` gravada (antes de ROLL-15/16), a fórmula degrada para granularidade por persona,
que é o comportamento aceitável do P1 isolado.

### 7. Rotas (`adapters/http/routes/orquestracao.py`)

- `POST ""` passa a responder `{job_id, ticket, expires_in}` (adição retrocompatível: `job_id`
  continua presente e no mesmo lugar).
- `GET "/{job_id}/stream"` — **sem** `Depends(get_current_user_id)`, auth por ticket na query,
  igual a `/gerar-direto/stream`; envolve o generator em `sse_response(..., heartbeat=…)`, que já
  resolve heartbeat, desconexão e conversão de exceção em evento (ROLL-10).
- `GET "/{job_id}/status"` fica como está.

### 8. Front (`apps/web/src/features/synthetic-users/services/personas-orquestracao.ts` — novo)

- `solicitarOrquestracao(payload, token)` → `POST /personas/orquestracao`
- `orquestracaoEventSource(jobId, ticket, opts)` → `EventSource`, **com** reconexão: ao contrário
  de `gerarDiretoEventSource`, `onerror` não resolve `interrompido`; deixa o `EventSource`
  reconectar (o ticket continua válido) e só desiste após N tentativas ou expiração do ticket.
- Flag: `import.meta.env.VITE_PERSONAS_ASYNC` — mesmo padrão de `VITE_AI_SQUAD`/`VITE_PREVIEW_SQUADS`.
  Default OFF quando ausente. Não é `useCanUseFeature`: aquilo é flag de negócio por usuário,
  isto é flag de rollout por build.
- `ReviewAttributesView` escolhe o serviço; o resto do componente (barra de progresso, navegação
  final) não muda, porque o shape do evento é o mesmo.

### 9. Layer de domínio — paridade e granularidade

- `construir_persona(..., instrucoes=None, on_etapa=None)`:
  - `instrucoes` vira o `tema=` do prompt de simulação quando presente, com fallback para
    `contexto_produto` (comportamento atual) — fecha ROLL-13 sem quebrar chamadas existentes;
  - `on_etapa(chave)` é chamado ao fim de cada etapa; sem callback, comportamento idêntico ao de
    hoje (ROLL-15).
- `aira-persona-orchestration`: repassa `instrucoes` no payload do fan-out e aplica
  `_gerar_nome_grupo` quando `grupo` é vazio (ROLL-14) — a regra é copiada de
  `persona_generation.py:64`, mantendo a mesma convenção de duplicação fiel já adotada no layer.
- `aira-persona-generate`: passa `on_etapa` que grava `sub_etapa` via `atualizar_progresso_persona`
  (parâmetro que já existe e nunca foi usado) — ROLL-16.

## Data Models

Nenhuma tabela nova. Nenhuma chave nova no Redis — só o preenchimento de `sub_etapa`, campo que
`criar_plano` já inicializa como `""`.

Evento SSE (idêntico ao contrato atual, por isso o front não muda de shape):

```json
{"tipo":"progresso","etapa":"persona","progresso_percentual":37.5,"persona_atual":3,
 "total_personas":10,"persona_nome":"…","sub_etapa":"narrativa",
 "sub_etapa_label":"Compondo narrativa e arco na categoria...",
 "etapa_global_atual":30,"total_etapas":80}
```

## Tech Decisions

1. **Polling do Redis no servidor, não pub/sub** — as lambdas escrevem com `HSET` simples; adotar
   pub/sub exigiria mudar o lado das lambdas (já testado e estável) e um canal por job. Polling de
   2s dentro do processo da API é barato e mantém a escrita intacta.
2. **Ticket reutilizável** — divergência consciente do `gerar-direto`, justificada em ROLL-09.
3. **Progresso derivado, não gravado** — `meta.progresso_percentual` existe no hash mas nunca é
   escrito pelas lambdas; calcular na API mantém a fórmula única (`progress.py`) em vez de
   duplicá-la no layer.
4. **Fail-loud no disparo** — 503/502 em vez do 202 silencioso de hoje. Alinha com a convenção
   "nada default" já adotada na plataforma.
5. **SAM mantido** — decisão do usuário. O custo aceito é um segundo mecanismo de IaC ao lado do
   CDK; o `PEDIDO-INFRA.md` registra isso explicitamente para quem for operar.
6. **Fan-out sem teto** — decisão do usuário. Mitigação é observabilidade (ROLL-17), não limite.

## Error Handling Strategy

| Falha | Onde | Comportamento |
| --- | --- | --- |
| Fila não configurada | `POST /orquestracao` | 503, log ERROR, sem `job_id` |
| `send_message` falha | `POST /orquestracao` | 502, sem `job_id` |
| Ticket inválido/expirado | `GET /stream` | 401 |
| `job_id` do path ≠ claim | `GET /stream` | 403 |
| Job inexistente | `GET /stream` | 404 antes de abrir o stream |
| Redis cai durante o stream | `sse_response` | evento `tipo: "erro"`, não 500 |
| Chave expira no meio | stream | terminal `erro` de expiração |
| Persona falha (throttling) | lambda | `mensagem_erro` no Redis, `DECR` mesmo assim; contagem no terminal |

## Riscos

| Risco | Mitigação |
| --- | --- |
| Nada foi exercitado em AWS real ainda | A verificação e2e é task explícita, com critério por evidência de execução, não por revisão |
| Duplicação do motor (API × layer) diverge | Toda mudança de paridade desta spec toca os dois lados na mesma task |
| Pipeline depende da infra criar o projeto | Buildspec + pedido são entregáveis desta spec; o build em si não é bloqueante para o resto |
| Fan-out sem teto estoura rate limit | ROLL-17 torna o sintoma legível; o teto continua disponível como parâmetro futuro |
