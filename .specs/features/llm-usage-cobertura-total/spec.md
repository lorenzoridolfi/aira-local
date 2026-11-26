# Spec — Cobertura total de `llm_usage` nas etapas de geração de personas e pesquisa qualitativa

> Serviço: `apps/api-personas-sinteticas-quali` (+ contrato no `apps/api-app` e no `apps/web`)
> Branch de origem: `feat_token`
> Escopo: **Large** (multi-componente, migração de banco, mudança de contrato)

## Contexto

O ledger de consumo de LLM (`llm_usage_events`) já existe e funciona: o adapter
`OpenAILLMClient._publish_usage` extrai os tokens de cada resposta do provedor e publica no
endpoint interno `POST /internal/llm-usage` do `api-app`, que grava de forma idempotente
(`event_key` único).

O problema não é o ledger — é a **cobertura**. Hoje um único endpoint dos onze que consomem
LLM registra consumo. Todo o resto queima tokens de forma invisível: as chamadas acontecem,
o provedor cobra, e o evento é descartado com um `logger.error("usage_context_missing")` que
ninguém lê.

A causa é o predicado de captura em `application/llm_usage_context.py:72`:

```python
def get_llm_call_context() -> LLMCallContext | None:
    generation = generation_usage_context.get()   # identidade (tenant/user/correlation)
    operation = llm_operation.get()               # nome da etapa
    if generation is None or operation is None:
        return None                               # → evento descartado
```

São **duas** ContextVars independentes e ambas são obrigatórias. `generation_usage_context` é
setada em um único lugar (`routes/personas_gerar_stream.py:52`) e `llm_operation` em seis
(`application/persona_generation.py`). Fora dessa interseção, não há medição.

---

## Estado atual — mapeamento completo

### Cobertura por endpoint

Coluna "Antes" = estado no mapeamento (2026-08-25). Coluna "Depois" = após a execução
das tasks T1–T16, verificada pelos testes citados.

| Endpoint | `correlation_id` | Antes | Depois |
| --- | --- | --- | --- |
| `GET /personas/gerar-direto/stream` | `jti` do ticket | ✅ 100% | ✅ 100% |
| `POST /personas/gerar-direto` | `uuid4` da requisição | ❌ 0% | ✅ 100% |
| `POST /personas/gerar` | `uuid4` da requisição | ❌ 0% | ✅ 100% |
| `POST /personas/confirmar-preview` | `uuid4` da requisição | ❌ 0% | ✅ 100% |
| `POST /personas/gerar-atributos` | `uuid4` da requisição | ❌ 0% | ✅ 100% |
| `POST /personas/gerar-preview` | `uuid4` da requisição | ❌ 0% | ✅ 100% |
| `POST /personas/questionarios/gerar` | `setup_id` (fallback `uuid4`) | ❌ 0% | ✅ 100% |
| `POST /personas/entrevistas/iniciar` | `entrevista_id` | ❌ 0% | ✅ 100% |
| `POST /personas/entrevistas/v2/iniciar` | `entrevista_id` | ❌ 0% | ✅ 100% |
| `POST /personas/entrevistas/v2/gerar` | `entrevista_id` | ❌ 0% | ✅ 100% |
| `POST /personas/entrevistas/{id}/sintetizar` | `entrevista_id` da rota | ❌ 0% | ✅ 100% |

Verificação: `tests/unit/test_cobertura_usage_personas.py` e
`tests/unit/test_cobertura_usage_quali.py` — cada fluxo é consumido através de
`sse._wrap` e a contagem por `operation` é comparada com o esperado exato,
falhando se qualquer chamada rodar fora de escopo.

### Etapas de GERAÇÃO DE PERSONAS

| # | `operation` | Chamada LLM (arquivo:linha) | Método | Escopo hoje |
| --- | --- | --- | --- | --- |
| G1 | `persona_attributes` | `geracao/gerador_personas.py:333` | `_gerar_atributos` (Briefing v3) | ❌ inexistente |
| G2 | `persona_profiles` | `geracao/gerador_personas.py:849` | `_gerar_lote` (perfis básicos) | ⚠️ só em `gerar_direto_sse` (`persona_generation.py:380`) |
| G3 | `persona_narrative` | `geracao/camada_psicografica.py:1760` | `criar_narrativa` | ✅ `persona_generation.py:150` |
| G4 | `persona_personality_axioms` | `geracao/camada_psicografica.py:2045` | `gerar_personalidade_e_axiomas` | ✅ `persona_generation.py:161` |
| G5 | `persona_knowledge_ignorance` | `geracao/camada_psicografica.py:2158` | `gerar_conhecimento_e_ignorancia` | ✅ `persona_generation.py:174` |
| G6 | `persona_anchors_media` | `geracao/camada_psicografica.py:2284` | `gerar_ancoras_e_hierarquia_midia` | ✅ `persona_generation.py:187` |
| G7 | `persona_summary` | `geracao/camada_psicografica.py:1407` | `gerar_resumo_persona` | ✅ `persona_generation.py:224` |

G3–G7 rodam **uma vez por persona**, dentro de `_worker_persona`. G2 pode fazer mais de uma
chamada por geração (retry de lote em `gerador_personas.py:866` quando a contagem não fecha).

### Etapas de PESQUISA QUALITATIVA

| # | `operation` | Chamada LLM (arquivo:linha) | Método | Cardinalidade |
| --- | --- | --- | --- | --- |
| Q1 | `quali_questionnaire` | `application/questionario_service.py:72` | `gerar` | 1 por geração de roteiro |
| Q2 | `quali_interview_persona` | `application/entrevista_service.py:247` | `_processar_uma_persona` | 1 por persona |
| Q3 | `quali_synthesis_block` | `application/sintese_service.py:120` | `_sintetizar_bloco` | 1 por bloco |
| Q4 | `quali_synthesis_question` | `application/sintese_service.py:142` | `_sintetizar_pergunta` | 1 por pergunta |
| Q5 | `quali_synthesis_overall` | `application/sintese_service.py:257` | `gerar_sintese_geral` | 1 por pesquisa |

Q2 é a chamada mais cara do serviço (`max_tokens=8000`) e é a que roda em maior volume:
uma pesquisa com 20 personas dispara 20 chamadas Q2 mais N blocos e M perguntas.

### Chamadas LLM fora de escopo (código morto)

`camada_psicografica.py` tem métodos com chamada LLM **sem nenhum chamador em produção**:
`enriquecer_persona` (L1004, só testes), `_interpretar_pesquisa_texto` (L1507),
`_interpretar_pesquisa_json` (L1561), `extrair_demografia` (L1691), `extrair_personalidade`
(L1829), `extrair_axiomas` (L1887), `extrair_conhecimento` (L1931), `processar_entrada_pesquisa`
(L2348) e `alinhar_questionario` (L2393). Não recebem escopo aqui — ver Out of Scope.

---

## Decisões tomadas (discuss)

| ID | Decisão | Consequência |
| --- | --- | --- |
| D-01 | O `correlation_id` da pesquisa qualitativa é o **`entrevista_id`** | Todas as chamadas Q2–Q5 de uma pesquisa agregam sob o mesmo id: `SUM(total_tokens) WHERE correlation_id = <entrevista_id>` = custo real da pesquisa. Exige que o `entrevista_id` exista **antes** do primeiro `__anext__` do stream (ver RN-011). |
| D-02 | O `/questionarios/gerar` é correlacionado por um **`setup_id` gerado pelo frontend** | Muda o contrato de `POST /personas/questionarios/gerar` e dos endpoints de entrevista v2, e exige persistir o vínculo (nova coluna + migração Alembic). |
| D-03 | Publicação **fail-open com retry e backoff** | O sink ganha retry para erros transitórios e um circuit breaker para não penalizar a geração quando o `api-app` está fora. Buffer/DLQ fica fora de escopo. |

---

## Goals

- [ ] **G-A** — As 7 etapas de geração de personas (G1–G7) registram `llm_usage_events` em **todos** os endpoints que as exercitam, não apenas no stream por ticket.
- [ ] **G-B** — As 5 etapas de pesquisa qualitativa (Q1–Q5) registram `llm_usage_events`, com o `entrevista_id` como `correlation_id`.
- [ ] **G-C** — Taxonomia de `operation` estável e documentada, com um valor por etapa de negócio (12 valores).
- [ ] **G-D** — Toda rota que injeta `LLMClient` resolve `tenant_id` e abre escopo de identidade. Não sobra caminho HTTP capaz de chamar LLM sem contexto.
- [ ] **G-E** — Regressão barrada por teste: uma nova chamada LLM sem escopo falha na suíte, não em produção.
- [ ] **G-F** — Perda de evento por falha transitória de rede é reduzida por retry, sem penalizar a latência da geração no caminho feliz.

---

## Out of Scope

| Item | Motivo |
| --- | --- |
| Buffer em memória/Redis, worker de flush e DLQ para eventos de consumo | D-03 escolheu retry + circuit breaker. Reprocessamento durável é feature própria. |
| Escopo para os métodos de `camada_psicografica.py` sem chamador | Código morto. Instrumentar cria taxonomia falsa. A remoção é follow-up próprio. |
| `llm.model = 'gpt-5.4'` hardcoded em `persona_generation.py:112` e `:372` | Sobrescreve `settings.llm_model` do tenant, mas **não** corrompe a atribuição de custo (o `model` gravado vem do echo do provedor, `openai_client.py:230`). Concern separado. |
| Tokens de tentativas que falham **antes** da resposta do provedor (timeout, connect error) | Não há objeto `usage` para publicar. O total registrado é um piso, não o faturado. Limitação inerente. |
| Custo em BRL/USD, tabela de preços por modelo, agregações e telas | O ledger grava tokens. Precificação e visualização são outra onda (ver `usage-monitoramento-clientes`). |
| Orquestração assíncrona (`/personas/interno/orquestracao/{job_id}/concluido`) | A chamada LLM acontece na lambda, fora deste serviço. Só persiste o resultado. |
| Correlacionar a cadeia `gerar-atributos → gerar-preview → confirmar-preview` sob um id único | Cada endpoint ganha `correlation_id` próprio (RN-010). Amarrar a cadeia exige id de sessão vindo do front, como em D-02. Follow-up. |

---

## Taxonomia de `operation` (RN-001)

Valores estáveis, `snake_case`, prefixados por domínio. O `api-app` aceita `operation` como
string livre (`record-llm-usage.dto.ts:11`), então a estabilidade é responsabilidade deste serviço.

```
persona_attributes            # G1 — briefing v3
persona_profiles              # G2 — perfis demográficos básicos
persona_narrative             # G3
persona_personality_axioms    # G4
persona_knowledge_ignorance   # G5
persona_anchors_media         # G6
persona_summary               # G7
quali_questionnaire           # Q1
quali_interview_persona       # Q2
quali_synthesis_block         # Q3
quali_synthesis_question      # Q4
quali_synthesis_overall       # Q5
```

Os sete primeiros (G1–G7) já são os nomes usados hoje em `persona_generation.py` e verificados
por `scripts/smoke_persona_token_usage.py:28` (`EXPECTED_OPERATIONS`) — **não podem mudar** sem
quebrar o smoke e os eventos já gravados. G1 é novo.

---

## Requisitos

### Núcleo — contexto e taxonomia

- **RN-001** — As 12 `operation` da taxonomia acima SHALL ser declaradas como constantes em um único módulo (`application/llm_usage_context.py`), e todo `llm_operation_scope` SHALL usar uma dessas constantes. Nenhuma string literal solta no call site.
- **RN-002** — Toda chamada `LLMClient.chat` / `LLMClient.structured` alcançável por uma rota HTTP SHALL executar dentro de um `llm_operation_scope` **e** de um `generation_usage_scope`.
- **RN-003** — `Settings` SHALL ganhar `llm_usage_strict: bool = False`. Quando `True`, `OpenAILLMClient._publish_usage` SHALL levantar `RuntimeError` em vez de apenas logar quando `get_llm_call_context()` retornar `None`. A suíte de testes SHALL rodar com `llm_usage_strict=True`.

### Identidade nas rotas

- **RN-004** — Toda rota que injeta `LLMClient = Depends(get_llm)` SHALL também injetar `tenant_id: str = Depends(get_resolved_tenant_id)`. Afeta: `/personas/gerar-atributos`, `/gerar-preview`, `/gerar-direto`, `/gerar`, `/confirmar-preview`, `/questionarios/gerar` e `/entrevistas/{id}/sintetizar`.
- **RN-005** — `tenant_id` e `user_id` SHALL ser propagados como UUID válido. O `api-app` rejeita o contrário: `tenant_id: z.string().uuid()` com FK para `Tenant` (`schema.prisma:250`) e `user_id: z.string().uuid().nullable()`. `get_current_user_id` devolve o `sub` (= `public.users.id`) e `get_resolved_tenant_id` devolve o tenant efetivo — ambos já são UUID.

### Escopo em streams SSE — a armadilha central

- **RN-006** — O escopo de identidade em endpoints SSE SHALL ser reaberto **a cada `__anext__`** do generator, nunca uma única vez na criação dele.

  **Por quê:** `adapters/http/sse.py:69` consome o generator com `asyncio.ensure_future(it.__anext__())` — cada passo roda em uma **task nova**, cujo contexto é copiado no momento do `ensure_future`. Um `with generation_usage_scope(...): return sse_response(agen)` compila, roda, não emite erro e **não captura nada**. É o padrão já usado em `personas_gerar_stream.py:52` e é a razão de ele existir.

- **RN-007** — O padrão de RN-006 SHALL ser extraído para um helper reutilizável em `application/llm_usage_context.py` (ex.: `stream_com_escopo_de_uso(agen, tenant_id, user_id, correlation_id)`), e as rotas SSE SHALL usá-lo em vez de replicar o `while True` do wrapper atual.
- **RN-008** — Tasks concorrentes criadas dentro de um passo do generator (`asyncio.create_task` em `persona_generation.py:396`, `entrevista_service.py:661`) herdam o contexto por cópia no momento da criação. O helper de RN-007 SHALL garantir que a criação dessas tasks aconteça com o escopo ativo. Setar a ContextVar **dentro** do generator não funciona: a mutação morre no fim do passo e não volta para o chamador.

### Correlação

- **RN-009** — Geração de personas via ticket (`GET /gerar-direto/stream`) SHALL manter o `jti` do ticket como `correlation_id` (comportamento atual, verificado por `scripts/smoke_persona_token_usage.py`).
- **RN-010** — Demais rotas de geração de personas (`/gerar-atributos`, `/gerar-preview`, `/gerar-direto`, `/gerar`, `/confirmar-preview`) SHALL gerar um `uuid4` por requisição como `correlation_id`.
- **RN-011** *(D-01)* — Rotas de pesquisa qualitativa SHALL usar o `entrevista_id` como `correlation_id`. Como o helper de RN-007 precisa do id **antes** do primeiro passo do generator e hoje ele nasce dentro dele (`entrevista_service.py:612`), o `entrevista_id` SHALL ser gerado na borda HTTP e passado como parâmetro opcional para `iniciar_entrevista`, `_iniciar_entrevista_v2_events` e `gerar_entrevista_stream`. Quando não informado, o service mantém o `uuid4` interno (compatibilidade com os testes existentes).
- **RN-012** *(D-02)* — `POST /personas/questionarios/gerar` SHALL aceitar `setup_id: Optional[str]` (UUID) no payload e usá-lo como `correlation_id` do evento `quali_questionnaire`. Ausente ou inválido → `uuid4` de fallback, sem erro.
- **RN-013** *(D-02)* — `IniciarEntrevistaV2Body` SHALL aceitar `setup_id: Optional[str]`. Quando presente, o valor SHALL ser persistido na entrevista (nova coluna `setup_correlation_id`), permitindo o join entre o custo do questionário e o custo da pesquisa que nasceu dele.
- **RN-014** *(D-02)* — O frontend SHALL gerar um `setup_id` (`crypto.randomUUID()`) uma vez por fluxo de setup de pesquisa e enviá-lo em `/personas/questionarios/gerar` (`features/quali-research/services/questionario-api.ts`) e em `/personas/entrevistas/v2/gerar` (`features/research/services/entrevistas-gerar-sse.ts`). O campo SHALL ser opcional no backend — o web pode subir depois sem quebrar a API.

### Persistência

- **RN-015** — Nova revision Alembic em `apps/api-personas-sinteticas-quali/alembic/versions/` SHALL adicionar `entrevistas.setup_correlation_id TEXT NULL`, com `downgrade` simétrico. Sem backfill: entrevistas anteriores ficam `NULL`.

### Confiabilidade do sink *(D-03)*

- **RN-016** — `ApiAppUsageClient.publish` SHALL tentar novamente em falhas **transitórias** (timeout, erro de conexão, HTTP 5xx): no máximo 3 tentativas, backoff 0,25 s e 0,75 s, timeout de 2 s por tentativa. Erros 4xx (payload inválido) SHALL falhar na primeira tentativa — retry não conserta contrato quebrado.
- **RN-017** — Após 5 falhas consecutivas, o cliente SHALL abrir um circuit breaker por 30 s, durante os quais `publish` retorna imediatamente com log — evita somar até ~7 s de latência por chamada LLM quando o `api-app` está fora.
- **RN-018** — A conexão HTTP SHALL ser reutilizada entre publicações, em vez de instanciar um `httpx.AsyncClient` por evento (`api_app_usage_client.py:60`). O ciclo de vida do cliente compartilhado SHALL ser fechado no shutdown da app.
- **RN-019** — `publish` SHALL permanecer fail-open: nenhuma falha de medição pode interromper geração ou pesquisa.

---

## User Stories

### P1: Geração de personas mede em todos os endpoints ⭐ MVP

**User Story**: Como responsável pelo custo da plataforma, quero que toda geração de persona registre consumo, independentemente de o usuário ter entrado pelo stream por ticket ou por qualquer outra rota, para que o custo por tenant não tenha buracos.

**Why P1**: `POST /personas/gerar-direto` executa exatamente o mesmo pipeline de 5 chamadas LLM por persona do stream instrumentado, e registra zero. É o maior consumidor não medido do serviço.

**Acceptance Criteria**:

1. WHEN `POST /personas/gerar-direto` gera N personas THEN o sistema SHALL registrar `1 + 5N` eventos (`persona_profiles` + 5 por persona), todos com o mesmo `correlation_id`, `tenant_id` e `user_id` do requisitante.
2. WHEN `POST /personas/gerar` ou `POST /personas/confirmar-preview` executa THEN o sistema SHALL registrar as mesmas etapas — incluindo o `persona_profiles` de `persona_generation.py:350`, hoje fora de escopo.
3. WHEN `POST /personas/gerar-atributos` executa THEN o sistema SHALL registrar exatamente 1 evento com `operation = persona_attributes`.
4. WHEN `POST /personas/gerar-preview` executa THEN o sistema SHALL registrar ao menos 1 evento com `operation = persona_profiles` (mais de um quando `_gerar_lote` faz retry de contagem).
5. WHEN `GET /personas/gerar-direto/stream` executa THEN o comportamento atual SHALL ser preservado: `correlation_id` = `jti` do ticket e as 6 `operation` esperadas por `scripts/smoke_persona_token_usage.py`.
6. WHEN uma persona falha no meio do pipeline THEN os eventos das etapas **já concluídas** SHALL permanecer registrados — o custo foi incorrido.

**Independent Test**: `POST /personas/gerar-direto` com `quantidade=2` → `SELECT operation, count(*) FROM llm_usage_events WHERE correlation_id = <id> GROUP BY operation` devolve `persona_profiles=1` e as 5 etapas de persona com `count=2` cada.

---

### P1: Pesquisa qualitativa mede todas as etapas, agregada por pesquisa ⭐ MVP

**User Story**: Como responsável pelo custo, quero somar o custo de uma pesquisa qualitativa inteira por `entrevista_id`, para saber quanto custou cada pesquisa entregue ao cliente.

**Why P1**: É o fluxo de maior volume (1 chamada de 8k tokens por persona) e hoje é 100% invisível. Sem o `correlation_id` = `entrevista_id`, o custo só seria reconstituível por tenant + janela de tempo.

**Acceptance Criteria**:

1. WHEN `POST /personas/entrevistas/v2/gerar` roda o stream completo com P personas, B blocos e Q perguntas THEN o sistema SHALL registrar `P` eventos `quali_interview_persona`, `B` eventos `quali_synthesis_block`, `Q` eventos `quali_synthesis_question` e `1` evento `quali_synthesis_overall`.
2. WHEN esses eventos são registrados THEN todos SHALL compartilhar `correlation_id = entrevista_id`.
3. WHEN `POST /personas/entrevistas/v2/iniciar` executa THEN o sistema SHALL registrar `P` eventos `quali_interview_persona` sob o `entrevista_id` criado.
4. WHEN `POST /personas/entrevistas/iniciar` (fluxo v1, upload de arquivo) executa THEN o sistema SHALL registrar `P` eventos `quali_interview_persona` sob o `entrevista_id` criado.
5. WHEN `POST /personas/entrevistas/{id}/sintetizar` executa THEN o sistema SHALL registrar os eventos de síntese sob o `entrevista_id` da rota.
6. WHEN uma persona falha na entrevista (`_registrar_erro_persona`) ou uma síntese de bloco retorna a degradação `"Erro ao gerar síntese: ..."` (`sintese_service.py:126`) THEN os eventos das chamadas que **obtiveram resposta do provedor** SHALL permanecer registrados.
7. WHEN o mesmo `entrevista_id` recebe uma segunda rodada de `/sintetizar` THEN novos eventos SHALL ser criados sob o mesmo `correlation_id` (a idempotência é por `event_key`, não por correlação).

**Independent Test**: pesquisa com 3 personas, 2 blocos e 5 perguntas via `/v2/gerar` → `SELECT count(*) FROM llm_usage_events WHERE correlation_id = <entrevista_id>` = `3 + 2 + 5 + 1 = 11`.

---

### P1: Questionário medido e vinculado à pesquisa que originou

**User Story**: Como responsável pelo custo, quero saber quanto custou gerar os roteiros — inclusive os descartados — e conseguir ligar o roteiro aprovado à pesquisa que nasceu dele.

**Why P1**: `/questionarios/gerar` é chamado repetidamente durante o setup (o usuário regenera até gostar) e hoje não deixa rastro nenhum.

**Acceptance Criteria**:

1. WHEN `POST /personas/questionarios/gerar` executa THEN o sistema SHALL registrar 1 evento `quali_questionnaire`.
2. WHEN o payload traz `setup_id` THEN o evento SHALL usá-lo como `correlation_id`; WHEN não traz ou é inválido THEN o sistema SHALL usar um `uuid4` e prosseguir sem erro.
3. WHEN `/personas/entrevistas/v2/gerar` recebe `setup_id` THEN a entrevista criada SHALL persistir esse valor em `setup_correlation_id`.
4. WHEN o front regenera o roteiro 3 vezes com o mesmo `setup_id` THEN os 3 eventos SHALL compartilhar aquele `correlation_id`, tornando visível o custo do setup inteiro.
5. WHEN uma requisição legada chega sem `setup_id` THEN a API SHALL responder normalmente (campo opcional).

**Independent Test**: `SELECT SUM(u.total_tokens) FROM llm_usage_events u JOIN entrevistas e ON e.setup_correlation_id = u.correlation_id WHERE e.id = <entrevista_id>` devolve o custo dos roteiros que originaram aquela pesquisa.

---

### P1: Regressão barrada por teste ⭐ MVP

**User Story**: Como dev do serviço, quero que uma chamada LLM nova sem escopo quebre a suíte, para não repetir o buraco que esta spec está corrigindo.

**Why P1**: A falha atual é silenciosa por construção — `_publish_usage` retorna cedo e loga. Sem guarda automatizada, a cobertura regride na próxima feature.

**Acceptance Criteria**:

1. WHEN a suíte roda com `llm_usage_strict=True` e uma chamada LLM acontece sem contexto THEN o teste SHALL falhar com `RuntimeError`, não passar com log.
2. WHEN um teste exercita um fluxo THEN ele SHALL usar um dublê de `LLMClient` que grava `get_llm_call_context()` a cada chamada, e SHALL asseverar o conjunto exato de `operation` e que nenhum contexto é `None`.
3. WHEN existe um fluxo na tabela de cobertura THEN SHALL existir um teste correspondente: 5 de geração de personas + 5 de pesquisa qualitativa.
4. WHEN `pytest` roda sem `PERSONAS_QUALI_TEST_DB` THEN os novos testes SHALL passar mesmo assim (dublês, sem banco), preservando o gate default verde.

**Independent Test**: comentar um `llm_operation_scope` qualquer em `persona_generation.py` faz ao menos um teste falhar.

---

### P2: Publicação resiliente a falha transitória

**User Story**: Como responsável pelo custo, quero que um blip de rede no `api-app` não apague o consumo de uma geração inteira.

**Why P2**: A cobertura (P1) é pré-requisito — não adianta endurecer o envio de eventos que nem são gerados. Mas com 12 operações medidas, o volume de publicações cresce muito e a perda silenciosa passa a doer.

**Acceptance Criteria**:

1. WHEN a publicação falha por timeout, erro de conexão ou HTTP 5xx THEN o cliente SHALL tentar novamente até 3 vezes com backoff 0,25 s / 0,75 s.
2. WHEN a publicação falha com HTTP 4xx THEN o cliente SHALL desistir na primeira tentativa e logar o payload rejeitado.
3. WHEN 5 publicações consecutivas falham THEN o cliente SHALL abrir circuito por 30 s e retornar imediatamente nas chamadas seguintes.
4. WHEN o circuito está aberto e o período expira THEN a próxima publicação SHALL ser tentada normalmente (half-open).
5. WHEN qualquer falha ocorre THEN a geração/pesquisa em curso SHALL prosseguir sem alteração de comportamento visível ao usuário.
6. WHEN publicações sucessivas acontecem THEN a conexão HTTP SHALL ser reutilizada, sem um `AsyncClient` novo por evento.

**Independent Test**: com o `api-app` desligado, gerar 1 persona → a geração conclui e persiste; o log mostra 3 tentativas nos 5 primeiros eventos e circuito aberto no restante.

---

## Contratos afetados

### Backend — `api-personas-sinteticas-quali`

| Arquivo | Mudança |
| --- | --- |
| `application/llm_usage_context.py` | Constantes das 12 `operation`; helper `stream_com_escopo_de_uso` (RN-007) |
| `adapters/http/routes/personas.py` | `Depends(get_resolved_tenant_id)` + escopo em 5 rotas |
| `adapters/http/routes/questionarios.py` | `Depends(get_resolved_tenant_id)` + escopo; `setup_id` no payload |
| `adapters/http/routes/entrevistas.py` | `Depends(get_resolved_tenant_id)` em `/sintetizar`; `entrevista_id` pré-gerado; escopo nas 4 rotas |
| `adapters/http/schemas.py` | `GerarQuestionarioPayload.setup_id`, `IniciarEntrevistaV2Body.setup_id` |
| `application/persona_generation.py` | `llm_operation_scope` no `_gerar_perfis_basicos` de `gerar_personas_sse` (L350) |
| `application/persona_service.py` | Escopo `persona_attributes` em `gerar_atributos` |
| `application/preview_service.py` | Escopo `persona_profiles` em `gerar_preview` |
| `application/questionario_service.py` | Escopo `quali_questionnaire` |
| `application/entrevista_service.py` | Escopo `quali_interview_persona`; `entrevista_id` como parâmetro opcional; persistir `setup_id` |
| `application/sintese_service.py` | Escopos `quali_synthesis_block` / `_question` / `_overall` |
| `adapters/usage/api_app_usage_client.py` | Retry, circuit breaker, conexão reutilizada |
| `adapters/llm/openai_client.py` | Modo estrito em `_publish_usage` (RN-003) |
| `adapters/persistence/models.py` + `mappers.py` + `repositories.py` | Coluna `setup_correlation_id` |
| `alembic/versions/<nova>.py` | Migração RN-015 |
| `config.py` | `llm_usage_strict` |

### Frontend — `apps/web`

| Arquivo | Mudança |
| --- | --- |
| `features/quali-research/services/questionario-api.ts:24` | Enviar `setup_id` |
| `features/research/services/entrevistas-gerar-sse.ts:86` | Enviar `setup_id` |
| `features/forms/hooks/use-iniciar-pesquisa.ts` | Gerar e guardar o `setup_id` do fluxo de setup |

### `api-app`

Nenhuma mudança. `RecordLlmUsageSchema` aceita `operation` como string livre e `correlation_id`
opcional; a coluna já é indexada (`schema.prisma:253`).

---

## Riscos e armadilhas técnicas

| Risco | Mitigação |
| --- | --- |
| **Escopo SSE aplicado no lugar errado** — falha silenciosa, testes de rota passam, produção não mede | RN-006/RN-007: helper único e testes que asseveram contexto por chamada (US "Regressão barrada") |
| **`tenant_id` não-UUID** → `422` do `api-app` a cada evento, engolido pelo fail-open | RN-005 + teste de contrato do payload publicado |
| **Modo estrito vazando para produção** → `RuntimeError` no meio de uma geração | RN-003 mantém `False` por default; ligado só na config de teste |
| **Volume de publicações** — pesquisa com 20 personas passa de 0 para 20+ POSTs no caminho crítico | RN-018 (conexão reutilizada) + RN-017 (circuito) |
| **Migração em tabela grande** — `entrevistas` em produção | `ADD COLUMN ... NULL` sem default é instantâneo no Postgres 11+ |
| **`_gerar_lote` recursivo** (`gerador_personas.py:866`) gera mais eventos `persona_profiles` que o esperado | Não é bug: cada chamada foi faturada. ACs falam em "ao menos 1" |
| **Testes existentes que chamam services sem escopo** quebram com `llm_usage_strict=True` | RN-011 mantém o parâmetro opcional; fixture de teste abre escopo padrão onde o foco do teste é outro |

---

## Verificação

| Nível | O que cobre | Comando |
| --- | --- | --- |
| Unit | Contexto por chamada em cada um dos 10 fluxos; taxonomia; modo estrito; retry/circuit breaker | `cd apps/api-personas-sinteticas-quali && .venv/bin/pytest -q` |
| Integration | Migração `setup_correlation_id`; persistência do vínculo | `PERSONAS_QUALI_TEST_DB=... .venv/bin/pytest -m pg -q` |
| Smoke E2E | Geração real com Postgres local, conferindo o ledger | `python scripts/smoke_persona_token_usage.py` (estender `EXPECTED_OPERATIONS`) |
| Web | Envio do `setup_id` | `cd apps/web && npm test` |

Gate default do serviço: **330 passed / 82 skipped / 0 failed** (`.specs/codebase/TESTING.md:20`).
Os novos testes SHALL rodar sem banco, mantendo o gate verde sem `PERSONAS_QUALI_TEST_DB`.

---

## Rastreabilidade

| Requisito | User Story | Verificação |
| --- | --- | --- |
| RN-001, RN-002 | Todas | Unit por fluxo |
| RN-003 | Regressão barrada | Unit — estrito levanta |
| RN-004, RN-005 | P1 personas, P1 quali | Unit de rota + contrato do payload |
| RN-006, RN-007, RN-008 | P1 personas, P1 quali | Unit dos fluxos SSE |
| RN-009 | P1 personas AC5 | Smoke |
| RN-010 | P1 personas AC1–4 | Unit |
| RN-011 | P1 quali AC2 | Unit + integration |
| RN-012, RN-013, RN-014 | P1 questionário | Unit + integration + teste web |
| RN-015 | P1 questionário AC3 | Integration (`-m pg`) |
| RN-016 – RN-019 | P2 resiliência | Unit do sink |
