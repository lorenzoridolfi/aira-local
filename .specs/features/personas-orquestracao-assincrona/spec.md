# Orquestração Assíncrona da Geração de Personas (Lambda + SQS + Redis) — Specification

> Escopo: **Large/Complex**. Todas as decisões de arquitetura da seção "Decisões" foram **confirmadas pelo usuário** — spec pronta para avançar ao Design.
>
> **Regras confirmadas pelo usuário:** (1) as personas geradas são salvas no **Redis/ElastiCache** pela lambda `aira-persona-generate` (não diretamente no Postgres); quando todas as personas do job estiverem finalizadas, a **api-personas** busca as personas geradas no Redis e as persiste no banco de dados; (2) **um novo endpoint** deve ser criado na api-personas para consultar o status/progresso de um job diretamente no Redis (o item estava marcado como fora de escopo numa versão anterior desta spec — foi trazido para dentro do escopo).

## Problem Statement

Hoje, `POST /gerar-direto` (`apps/api-personas-sinteticas-quali/routes/personas.py:187` → `services/persona.py::gerar_direto_sse`) gera personas **100% síncrono, dentro do processo da API**, via `ThreadPoolExecutor` local, e transmite progresso por SSE amarrado à conexão HTTP aberta (ver `.specs/features/analise-gerar-direto-personas/spec.md` para o mapeamento completo do fluxo atual). Isso significa: progresso não sobrevive a reconexão/reload, sem retry independente por persona, geração fica sujeita a timeout de gateway/ALB para lotes grandes, e não há desacoplamento entre o request HTTP e o trabalho pesado de LLM (1 chamada de perfis + 5 chamadas de LLM por persona).

O objetivo desta feature é extrair a geração pesada para um pipeline assíncrono de **Lambdas** (`aira-orchestration` → `aira-persona-orchestration` → `aira-persona-generate`, já existentes como *scaffolds* vazios em `apps/microservices/`), disparado via **SQS** a partir de um **novo** serviço na api-personas, com o plano e o progresso de geração persistidos no **Redis** (ElastiCache, já provisionado no CDK mas sem client Python no projeto).

## Goals

- [ ] Um novo service `request_persona_orchestration` na api-personas publica uma mensagem SQS com os dados necessários para gerar o lote de personas, sem alterar `routes/personas.py::gerar_direto` nem `services/persona.py::gerar_direto_sse`.
- [ ] `aira-orchestration` (consumindo a fila publicada pela api-persona) aciona `aira-persona-orchestration` com o payload recebido.
- [ ] `aira-persona-orchestration` monta o plano de progresso (etapas por persona, replicando a granularidade de `services/progress.py::ETAPAS_PADRAO`), persiste esse plano/status inicial no Redis, e aciona `aira-persona-generate` para cada persona do lote.
- [ ] `aira-persona-generate` executa a geração completa de **uma** persona (as mesmas 5 chamadas de LLM hoje feitas em `_worker_persona`, `services/persona.py:171`), atualiza o progresso dessa persona no Redis a cada sub-etapa concluída, e **salva os dados completos da persona gerada no Redis** (não persiste diretamente no Postgres).
- [ ] Fidelidade funcional: a persona gerada pela lambda tem os mesmos campos/estrutura (`dados_completos`) que a gerada hoje pelo fluxo síncrono.
- [ ] Quando **todas** as personas de um job atingem status terminal, a **api-personas** busca os dados completos das personas geradas no Redis e as persiste no Postgres (via `db.inserir_persona`, mesmo schema/model `Persona` de hoje).
- [ ] Um novo endpoint na api-personas permite consultar o status/progresso de um `job_id` diretamente do Redis (status agregado do job + status individual de cada persona).

## Out of Scope

| Item | Motivo |
|---|---|
| Alterar `POST /gerar-direto` ou `services/persona.py::gerar_direto_sse` | Requisito explícito do usuário — fluxo síncrono atual continua existindo e funcionando em paralelo, sem consumidor do novo pipeline ainda |
| Streaming (SSE/WebSocket) do progresso para o frontend | O novo endpoint de status é **request/response simples** (polling pelo cliente), não streaming — ver "Decisões" #3 |
| Migração da orquestração para Step Functions | Ver "Decisões" #1 — confirmado invoke direto Lambda→Lambda |
| Deploy real do ambiente (aplicar CDK, criar filas/lambdas na AWS, VPC peering ElastiCache↔Lambda) | Fica para a fase de Tasks/execução de infra; esta spec cobre código + design de infra, não a operação de deploy |
| Criação/gestão de grupo (`db.criar_grupo`) | Já fora de escopo no fluxo atual (`grupo_id` deve pré-existir); mantido |

---

## Decisões (✅ todas confirmadas pelo usuário)

1. **Mecanismo de invocação entre lambdas** → ✅ **Confirmado: Invoke direto (Lambda-to-Lambda, `boto3.client("lambda").invoke`)** entre `aira-orchestration → aira-persona-orchestration` e `aira-persona-orchestration → aira-persona-generate`. Apenas o primeiro hop (api-persona → aira-orchestration) usa SQS.
2. **Granularidade do fan-out de geração** → ✅ **Confirmado: 1 invocação de `aira-persona-generate` por persona**, espelhando o paralelismo já existente (`PERSONAS_CONCURRENCY`, commit `2d980367`) no fluxo síncrono atual. Cada invocação atualiza seu próprio progresso no Redis de forma independente.
3. **Como o frontend acompanha o progresso** → ✅ **Confirmado: novo endpoint de consulta.** Ao contrário da suposição inicial (fora de escopo), o usuário pediu explicitamente um **novo endpoint** na api-personas para buscar o status/progresso de um job no Redis (ver User Story "Endpoint de consulta de status via Redis"). Assumido como **request/response simples** (o cliente faz polling chamando o endpoint), não streaming/SSE — se o usuário quiser streaming, ajustar antes do Design.
4. ~~**Persistência das personas geradas** → Conexão direta da lambda ao RDS~~ — ✅ **Confirmado (substituído):** `aira-persona-generate` salva os dados completos da persona **no Redis** (não conecta ao Postgres). A persistência definitiva no Postgres é feita pela **api-personas**, que busca as personas do Redis quando o job termina (ver Goals e User Story "Persistência final no Postgres pela api-personas"). A lambda **não** precisa mais de VPC/acesso a RDS/Secrets Manager de banco — só precisa de acesso ao Redis.
5. **Como a api-personas sabe que o job terminou** → ✅ **Confirmado: Callback HTTP interno.** Quando o status agregado do job no Redis transiciona para `concluido` (todas as personas em status terminal), a última lambda a concluir chama um **novo endpoint interno** na api-personas (ex. `POST /personas/interno/orquestracao/{job_id}/concluido`) que dispara a leitura do Redis + persistência em lote no Postgres. Padrão já usado no repo para caso análogo — ver `.specs/features/rag-status-callback/spec.md`.

Spec pronta para avançar ao Design.

---

## User Stories

### P1: Disparo assíncrono do pipeline a partir da api-persona ⭐ MVP

**User Story**: Como a api-personas-sinteticas-quali, quero publicar uma mensagem SQS com os dados de uma solicitação de geração de personas, para que o processamento pesado ocorra fora do request HTTP síncrono.

**Why P1**: É o ponto de entrada de todo o pipeline; sem ele nada mais pode ser testado ponta a ponta.

**Acceptance Criteria**:

1. WHEN um novo service `request_persona_orchestration.py` é chamado com os parâmetros de geração (quantidade, instruções, grupo, grupo_id, atributos, contexto_produto, user_id) THEN o sistema SHALL publicar uma mensagem na fila SQS consumida por `aira-orchestration`, com um `job_id` (UUID) gerado nesse momento para rastreamento.
2. WHEN a publicação SQS falha (erro de rede/credencial) THEN o service SHALL propagar o erro ao chamador (sem fallback silencioso).
3. WHEN o novo service é adicionado THEN `routes/personas.py::gerar_direto` e `services/persona.py::gerar_direto_sse` SHALL permanecer byte-a-byte inalterados (verificável via diff).

**Independent Test**: Chamar `request_persona_orchestration.solicitar(...)` isoladamente (mock de `boto3.client("sqs")`) e verificar o `SendMessageCommand`/`send_message` com o payload esperado.

---

### P1: `aira-orchestration` aciona `aira-persona-orchestration` ⭐ MVP

**User Story**: Como pipeline de orquestração, quero que a lambda `aira-orchestration`, ao consumir a mensagem SQS da api-persona, invoque `aira-persona-orchestration` repassando o payload, para iniciar o planejamento da geração.

**Why P1**: É o elo que conecta a fila pública (api-persona) ao domínio de personas.

**Acceptance Criteria**:

1. WHEN `aira-orchestration` recebe um `Record` SQS válido THEN SHALL invocar `aira-persona-orchestration` (via `lambda.invoke`, assíncrono/`Event`) com o `body` desserializado.
2. WHEN o `body` da mensagem SQS é inválido (JSON malformado ou schema incompleto) THEN SHALL reportar `batchItemFailures` para o `messageId` (padrão já usado no scaffold), sem invocar a próxima lambda.
3. WHEN a invocação de `aira-persona-orchestration` falha (erro de permissão/lambda inexistente) THEN o erro SHALL propagar para o `_process_record`, contando como falha do item de lote (retry via redrive policy da fila já configurada).

**Independent Test**: Mockar `boto3.client("lambda")` e verificar que `invoke(FunctionName="aira-persona-orchestration-<env>", InvocationType="Event", Payload=...)` é chamado com o payload correto para um evento SQS de exemplo.

---

### P1: `aira-persona-orchestration` planeja e persiste progresso no Redis, aciona geração ⭐ MVP

**User Story**: Como orquestrador de domínio, quero montar o plano de progresso do lote (etapas por persona) e persistir esse plano no Redis, e então acionar uma invocação de `aira-persona-generate` por persona, para que o trabalho de LLM ocorra em paralelo e cada worker saiba onde reportar seu progresso.

**Why P1**: É o núcleo do planejamento — sem ele não há chave de progresso nem fan-out.

**Acceptance Criteria**:

1. WHEN `aira-persona-orchestration` recebe o payload (quantidade, instruções, atributos, grupo, grupo_id, user_id, job_id) THEN SHALL escrever no Redis uma chave `persona_job:{job_id}` com o plano inicial: status `planejado`, `total_personas`, lista de `personas` com status `pendente` cada, timestamp de criação, e TTL definido (ex.: 24h).
2. WHEN o plano é persistido com sucesso THEN SHALL invocar `aira-persona-generate` uma vez por persona do lote (`InvocationType="Event"`), repassando `job_id`, índice da persona, e os dados necessários para gerar 1 persona (perfil básico, se aplicável — ver Design para decidir se perfis são gerados aqui ou na generate).
3. WHEN a escrita no Redis falha (timeout de conexão, indisponibilidade) THEN SHALL propagar o erro como falha do item de lote (sem acionar a geração sem plano persistido).

**Independent Test**: Mockar client Redis (`fakeredis` ou `unittest.mock`) e client Lambda; verificar que a chave `persona_job:{job_id}` é escrita com a estrutura esperada e que N invocações de `aira-persona-generate` ocorrem para N personas.

---

### P1: `aira-persona-generate` gera 1 persona e atualiza progresso no Redis ⭐ MVP

**User Story**: Como worker de geração, quero executar as mesmas chamadas de LLM e persistência hoje feitas por `_worker_persona`, e atualizar o progresso dessa persona específica no Redis a cada sub-etapa concluída, para que o status agregado no Redis reflita o avanço real.

**Why P1**: É onde o trabalho de LLM realmente acontece — sem fidelidade aqui, as personas geradas divergem do fluxo síncrono existente.

**Acceptance Criteria**:

1. WHEN `aira-persona-generate` recebe o payload de uma persona (perfil básico, `job_id`, índice, `grupo`, `grupo_id`, `user_id`, `contexto_produto`) THEN SHALL executar as mesmas etapas de `_worker_persona` (`services/persona.py:171-359`): perfil de voz, motivação JTBD, narrativa (LLM), personalidade/axiomas (LLM), conhecimento/ignorância (LLM), âncoras/mídia (LLM), resumo (LLM, tolerante a falha), prompt de simulação (não-LLM, tolerante a falha).
2. WHEN cada sub-etapa é concluída THEN SHALL atualizar no Redis (`persona_job:{job_id}`) o status daquela persona (sub-etapa atual, percentual) sem sobrescrever o progresso das demais personas do mesmo job (atualização atômica/parcial, não leitura-modificação-escrita ingênua sob concorrência).
3. WHEN a persona é gerada com sucesso THEN SHALL salvar os dados completos da persona (`dados_completos`, equivalente ao hoje montado em `persona.py:290-319`) **no Redis** sob uma chave associada ao job/persona (ex. `persona_job:{job_id}:persona:{indice}:dados`), marcando o status dessa persona como `concluido` no plano do job — **sem** conectar ao Postgres.
4. WHEN uma etapa obrigatória falha (narrativa, personalidade, conhecimento ou âncoras — as que hoje propagam erro em `_worker_persona:340`) THEN a persona SHALL ser marcada como `erro` no Redis (com mensagem) e **não** ter `dados_completos` salvos, sem derrubar as demais invocações (isolamento por persona, mesmo comportamento do fluxo síncrono atual).
5. WHEN todas as personas de um `job_id` atingem status terminal (`concluido` ou `erro`) THEN o status agregado do job no Redis SHALL transicionar para `concluido` (percentual 100%, contagem de sucesso/erro) e SHALL disparar a notificação de conclusão para a api-personas (ver "Decisões" #5).

**Independent Test**: Invocar o handler com um payload de 1 persona (mock de LLM client e Redis), e verificar que os campos de `dados_completos` escritos no Redis (mock) equivalem aos hoje montados em `persona.py:290-319`, e que as chaves de progresso no Redis avançam por sub-etapa.

---

### P1: Persistência final no Postgres pela api-personas ⭐ MVP

**User Story**: Como api-personas, quero ser notificada quando todas as personas de um job terminarem de ser geradas, buscar os dados completos dessas personas no Redis, e persisti-las no Postgres (mesmo caminho de `db.inserir_persona` usado hoje pelo fluxo síncrono), para que o resultado final do pipeline assíncrono fique disponível nas mesmas tabelas consultadas pelo restante do sistema.

**Why P1**: Sem esta etapa, as personas geradas pelo pipeline assíncrono nunca chegam ao banco — o pipeline ficaria incompleto.

**Acceptance Criteria**:

1. WHEN a api-personas recebe a notificação de que o job `job_id` está `concluido` (ver "Decisões" #5) THEN SHALL ler do Redis os dados completos de todas as personas com status `concluido` daquele job.
2. WHEN os dados são lidos com sucesso THEN SHALL persistir cada persona no Postgres via `db.inserir_persona` (mesmo `models.py:35-45`), preservando `grupo`, `grupo_id`, `user_id` originais da solicitação.
3. WHEN uma ou mais personas do job estão com status `erro` no Redis THEN SHALL persistir apenas as `concluido` (mesma tolerância a falha parcial do fluxo síncrono atual — persona com erro não é salva, as demais seguem normalmente).
4. WHEN a persistência em lote termina (sucesso ou falha parcial) THEN SHALL marcar o job como finalizado (ex. `persistido`) no Redis, para que uma notificação repetida (retry do callback) não persista as mesmas personas duas vezes (idempotência).
5. WHEN a leitura ou persistência falha (Redis ou Postgres indisponível no momento do callback) THEN o erro SHALL ser propagado/logado de forma explícita (sem perder silenciosamente os dados — os dados permanecem no Redis até TTL expirar, permitindo reprocessamento).

**Independent Test**: Popular o Redis (mock/fakeredis) com 3 personas `concluido` e 1 `erro` para um `job_id`, disparar o gatilho de conclusão, e verificar que exatamente 3 chamadas a `db.inserir_persona` ocorrem com os campos esperados.

---

### P2: Cálculo de progresso agregado do job

**User Story**: Como consumidor futuro do status (fora de escopo desta spec, mas o dado precisa existir), quero que o Redis tenha, além do status por persona, um percentual agregado do job inteiro, para que uma futura tela de progresso não precise recalcular isso no cliente.

**Why P2**: Não bloqueia o MVP (a estrutura por persona já permite calcular na leitura), mas evita retrabalho.

**Acceptance Criteria**:

1. WHEN o status de qualquer persona do job muda THEN o campo `progresso_percentual` agregado do job SHALL ser recalculado como a média do progresso individual das personas do lote (mesma lógica de peso de `services/progress.py::ETAPAS_PADRAO`).

**Independent Test**: Simular atualizações parciais de 3 personas e verificar o percentual agregado após cada uma.

---

### P1: Endpoint de consulta de status via Redis ⭐ MVP

**User Story**: Como frontend/cliente da api-personas, quero consultar o status de um job de geração assíncrona (progresso agregado e status de cada persona) diretamente por um endpoint HTTP, para acompanhar o andamento sem depender do SSE do fluxo síncrono atual.

**Why P1**: Sem este endpoint, o novo pipeline assíncrono não tem nenhuma forma de ser observado externamente — ninguém consegue saber se um job está rodando, travado ou concluído.

**Acceptance Criteria**:

1. WHEN o cliente chama `GET /personas/orquestracao/{job_id}/status` (ou rota equivalente definida em Design) THEN o sistema SHALL ler a chave `persona_job:{job_id}` no Redis e retornar o status agregado do job (`planejado`/`em_andamento`/`concluido`/`persistido`), o percentual agregado (`progresso_percentual`, ver P2) e o status individual de cada persona do lote.
2. WHEN o `job_id` não existe no Redis (nunca existiu ou TTL expirou) THEN o endpoint SHALL responder HTTP 404 com mensagem clara.
3. WHEN o Redis está indisponível durante a consulta THEN o endpoint SHALL responder HTTP 502/503 (erro explícito), não silenciar como se o job não existisse.
4. WHEN o endpoint é criado THEN SHALL seguir a mesma convenção de router/service da api-personas (novo módulo em `services/`, autenticação via `Depends(get_current_user)` já aplicada a nível de router — mesma convenção de `routes/personas.py`).

**Independent Test**: Popular o Redis (mock/fakeredis) com um `persona_job:{job_id}` de exemplo (2 personas `concluido`, 1 `pendente`) e chamar o endpoint via `TestClient`, verificando o payload de resposta.

---

## Edge Cases

- WHEN a fila SQS da api-persona está indisponível/credencial AWS ausente THEN `request_persona_orchestration` SHALL levantar exceção explícita (sem fallback para o fluxo síncrono).
- WHEN `quantidade` excede o limite atual do domínio (hoje 20 em `/gerar-direto`) THEN a validação SHALL ocorrer **antes** da publicação SQS (no novo service ou no router que o chamar), não dentro das lambdas.
- WHEN uma mensagem SQS é entregue mais de uma vez (at-least-once) THEN `aira-persona-orchestration` SHALL ser idempotente por `job_id` (não recriar o plano nem re-disparar `aira-persona-generate` se o plano já existir no Redis para aquele `job_id`).
- WHEN `aira-persona-generate` recebe uma invocação repetida (retry) para a mesma persona já `concluido` THEN SHALL checar o status atual no Redis antes de reprocessar/regravar os dados completos (evitar trabalho duplicado).
- WHEN o Redis está indisponível durante `aira-persona-generate` THEN a lambda SHALL falhar (retry via DLQ, se aplicável) em vez de gerar a persona sem rastreamento de progresso nem lugar para salvar o resultado.
- WHEN `grupo_id` não é informado (mesma regra do fluxo atual) THEN a persona SHALL ser persistida sem grupo estruturado, igual ao comportamento hoje.
- WHEN o TTL da chave `persona_job:{job_id}` expira no Redis **antes** da api-personas buscar e persistir os dados THEN os dados daquele job são perdidos — o TTL definido em Design SHALL ser generoso o suficiente (ex. várias horas) para cobrir o tempo entre conclusão e persistência, e este risco SHALL ficar registrado como conhecido.
- WHEN a notificação de conclusão chega à api-personas mais de uma vez (retry do callback) THEN a persistência em lote SHALL ser idempotente (ver Acceptance Criteria #4 da story "Persistência final no Postgres"), não duplicando personas no Postgres.
- WHEN todas as personas de um job terminam em status `erro` (nenhuma `concluido`) THEN a api-personas SHALL registrar o job como finalizado sem nenhuma persistência no Postgres (nenhum dado a inserir), sem erro adicional.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| ORCH-01 | P1: Disparo assíncrono (request_persona_orchestration → SQS) | Design | Pending |
| ORCH-02 | P1: Disparo assíncrono (job_id, propagação de erro) | Design | Pending |
| ORCH-03 | P1: aira-orchestration invoca aira-persona-orchestration | Design | Pending |
| ORCH-04 | P1: aira-orchestration trata payload inválido (batchItemFailures) | Design | Pending |
| ORCH-05 | P1: aira-persona-orchestration escreve plano no Redis | Design | Pending |
| ORCH-06 | P1: aira-persona-orchestration aciona fan-out de generate por persona | Design | Pending |
| ORCH-07 | P1: aira-persona-generate replica lógica de _worker_persona | Design | Pending |
| ORCH-08 | P1: aira-persona-generate atualiza progresso por persona no Redis | Design | Pending |
| ORCH-09 | P1: aira-persona-generate salva dados completos da persona no Redis (não no Postgres) | Design | Pending |
| ORCH-10 | P1: isolamento de erro por persona (não derruba o job) | Design | Pending |
| ORCH-11 | P1: transição do job para status terminal + disparo de notificação de conclusão | Design | Pending |
| ORCH-12 | P2: progresso agregado do job | Design | Pending |
| ORCH-13 | Edge: idempotência por job_id / retry SQS at-least-once | Design | Pending |
| ORCH-14 | Edge: Redis indisponível → falha explícita (sem geração "às cegas") | Design | Pending |
| ORCH-15 | P1: api-personas busca personas `concluido` no Redis ao término do job | Design | Pending |
| ORCH-16 | P1: api-personas persiste as personas buscadas no Postgres via db.inserir_persona | Design | Pending |
| ORCH-17 | P1: persistência final idempotente (não duplica em retry de callback) | Design | Pending |
| ORCH-18 | Edge: TTL do Redis expira antes da persistência final | Design | Pending |
| ORCH-19 | Edge: job com todas as personas em erro → nenhuma persistência, sem erro adicional | Design | Pending |
| ORCH-20 | P1: endpoint GET de status do job lê do Redis e retorna status agregado + por persona | Design | Pending |
| ORCH-21 | P1: endpoint de status retorna 404 se job_id não existe / TTL expirado | Design | Pending |
| ORCH-22 | P1: endpoint de status retorna erro explícito se Redis indisponível | Design | Pending |

**Coverage:** 22 total, 0 mapped to tasks (Design ainda não iniciado), 22 unmapped ⚠️

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

---

## Success Criteria

- [ ] Uma chamada a `request_persona_orchestration` resulta, fim a fim (ambiente local/ministack com SQS+Lambda+Redis emulados), em N personas persistidas no Postgres pela api-personas (buscadas do Redis após a conclusão do job), com os mesmos campos de `dados_completos` do fluxo síncrono atual.
- [ ] O Redis reflete, a qualquer momento durante o processamento, o status individual de cada persona do lote, um percentual agregado do job, e os dados completos das personas `concluido`.
- [ ] `git diff` de `routes/personas.py` e `services/persona.py` (endpoint/service atuais) é vazio ao final da implementação.
- [ ] Falha em 1 persona do lote não impede a conclusão das demais nem corrompe o plano do job no Redis; apenas as personas `concluido` são persistidas no Postgres.
- [ ] Uma notificação de conclusão duplicada (retry) não gera personas duplicadas no Postgres.
- [ ] `GET /personas/orquestracao/{job_id}/status` retorna o progresso correto em qualquer ponto do processamento (planejado, em andamento, concluído) e 404 para um `job_id` inexistente.

---

## Referências

- `.specs/features/analise-gerar-direto-personas/spec.md` — mapeamento linha-a-linha do fluxo síncrono atual (nota: essa análise é anterior ao commit `2d980367`, que introduziu paralelismo real via `ThreadPoolExecutor`/`PERSONAS_CONCURRENCY`; o comportamento de concorrência descrito lá como "sequencial" está desatualizado nesse ponto específico).
- `.specs/features/aira-orchestration-lambda/spec.md` e `.specs/features/scaffold-lambdas-interview/spec.md` — origem dos scaffolds das lambdas envolvidas (SAM, Python 3.13 arm64, `ReportBatchItemFailures`, filas + DLQ próprias).
- `apps/microservices/persona/aira-persona-orchestration/` e `apps/microservices/persona/aira-persona-generate/` — scaffolds atuais (handler só com `TODO`, sem wiring entre si, sem Redis).
- `apps/microservices/aira-orchestration/` — lambda scaffold já existente para acionar a próxima etapa.
- `infra/cdk/lib/elasticache-construct.ts` — ElastiCache Redis já provisionado (sem client Python no projeto ainda).
- `.specs/features/rag-status-callback/spec.md` — precedente de lambda chamando um endpoint HTTP interno da API para reportar conclusão/status; referência para a "Decisões" #5 (notificação de conclusão do job para a api-personas).
