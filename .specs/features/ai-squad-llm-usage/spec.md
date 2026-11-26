# Spec — Coleta de consumo de LLM (`llm_usage`) no motor v2 do AI Squad

> Serviço: `apps/api-ai-squad` (consome o contrato interno do `apps/api-app`)
> Branch de origem: `feat_token`
> Escopo: **Large** — multi-componente (camada de provider, motor v2, rotas, config, ciclo de vida)
> Fora de escopo por decisão do solicitante: **motor v1** (`src/engine/*`)

## Contexto

O ledger de consumo (`llm_usage_events`) já existe e está em produção. O
`api-personas-sinteticas-quali` publica em `POST /internal/llm-usage` do `api-app`, que grava
de forma idempotente por `event_key`. O contrato é estável e não muda aqui.

O `api-ai-squad` **não publica nada**. Ele é hoje o serviço que mais queima token por
requisição na plataforma — uma sessão do motor v2 dispara dezenas de chamadas (uma por lente
por fase, mais orquestração, síntese do entregável, juiz e grounding) — e todas são invisíveis
para o custo por cliente.

O serviço **já mede** tokens, só que para outro fim e com outra granularidade:

| Mecanismo | Onde | O que faz | Por que não serve |
| --- | --- | --- | --- |
| `_emit_usage(on_usage, usage)` | `src/llm/provider.py:211` | Chama o callback do `run_trace` com `prompt_tokens`/`completion_tokens` | Local, por sessão, em arquivo. Não sai do processo. |
| `medindo(**contexto)` | `src/llm/provider.py:343` | Acumula tokens de todas as chamadas da thread e grava um evento `kind="usage"` no timing | **Agrega** N chamadas em 1 evento; grava em `data/*.jsonl`; não tem tenant. |
| `_acumular_usage(usage)` | `src/llm/provider.py:324` | Alimenta o bloco `medindo()` via `threading.local()` | Idem. |

A boa notícia: `_emit_usage` é um **choke point real** — as 6 emissões de token do serviço
passam por ele (`provider.py:697, 724, 779, 925, 934, 966`), e `medindo()` já resolveu o
problema difícil de propagação de contexto entre as worker threads do
`ThreadPoolExecutor`. Esta feature enxerta a publicação nesses dois seams em vez de criar
plumbing paralelo.

---

## Estado atual — inventário dos pontos de chamada (motor v2 + rotas)

Todo tráfego LLM do serviço passa por `src/llm/provider.py`. Não há SDK chamado de outro
lugar. Fora dele, os pontos em escopo são:

### Motor v2 — `src/v2/engine/`

| # | Path:linha | Método | Chamada | Sob `medindo()` hoje? |
| --- | --- | --- | --- | --- |
| E1 | `src/v2/engine/runner.py:2007` | `CrewRunner._spawn_structured` | `complete_tools()` | ✅ via `_spawn` (`:2380`) |
| E2 | `src/v2/engine/runner.py:2015` | `CrewRunner._spawn_structured` | `complete()` | ✅ via `_spawn` (`:2380`) |
| E3 | `src/v2/engine/runner.py:2139` | `CrewRunner._chama_em_texto` | `complete()` | ✅ via `_spawn` (`:2380`) |
| E4 | `src/v2/engine/runner.py:2140` | `CrewRunner._chama_em_texto` | `complete_tools()` | ✅ via `_spawn` (`:2380`) |
| E5 | `src/v2/engine/runner.py:2411` | `CrewRunner._uma_fala` | `complete()` | ❌ **nenhum** |
| E6 | `src/v2/engine/runner.py:2941` | `CrewRunner._orch_call` | `complete()` | ✅ (`:2938`) |
| E7 | `src/v2/engine/deliverable.py:2596` | `_structure_fragment` | `complete()` (synth) | ✅ (`:2594`) |
| E8 | `src/v2/engine/verification.py:236` | `_pede` | `complete()` | ✅ via `_le_uma_amostra` (`:728`) |
| E9 | `src/v2/engine/verification.py:238` | `_pede` | `complete(response_format=)` | ✅ via `_le_uma_amostra` (`:728`) |
| E10 | `src/v2/engine/verification.py:255` | `_pede` | `complete()` (retry em texto) | ✅ via `_le_uma_amostra` (`:728`) |
| E11 | `src/v2/engine/verification.py:492` | `ground_claims` | `complete()` | ✅ (`:491`) |
| E12 | `src/v2/engine/runner.py:2973` | `CrewRunner.answer` | `complete()` | ❌ **nenhum** |

**E5 e E12 são pontos cegos.** Toda rodada de debate round-robin do motor v2 hoje escapa até
do timing local. E12 (`answer`) não tem rota v2 — o chat do hub roda no `CrewRunner` da v1
(`src/routes/sessions.py:659`), que está fora de escopo — mas o método existe e será
instrumentado para não deixar buraco quando a rota v2 aparecer.

### Rotas HTTP com chamada LLM direta

| # | Path:linha | Rota / função | Chamada | Tenant hoje? |
| --- | --- | --- | --- | --- |
| R1 | `src/routes/triage_v2.py:72` | `suggest_squads_v2` (`:55`) | `provider.structured()` em threadpool | ❌ sem `Depends` |
| R2 | `src/routes/triage.py:152` | `suggest_squads` (`:135`) | `provider.structured()` em threadpool | ❌ sem `Depends` |

⚠️ R2 vive em `src/routes/` (a árvore da v1), mas é **rota**, não motor. Continua servida em
produção e é a única entrada de triagem do front hoje. Fica em escopo — o que o solicitante
excluiu foi o motor v1 (`src/engine/*`).

### Ponto de entrada da sessão v2

`src/v2/routes/sessions.py:263` (`_run_session_v2`) instancia o `CrewRunner` numa
`threading.Thread` (`:418` no create, `:491` no rerun). **A assinatura não recebe
`tenant_id`** — a rota resolve o tenant (`:366`, `Depends(get_resolved_tenant_id)`), grava na
sessão (`store.create_session`, `:410`) e descarta. Sem isso o worker não tem como carimbar o
evento.

### Fora de escopo (mas mapeado)

`src/engine/*` (motor v1: 9 pontos), `src/routes/sessions.py:659` (chat v1).
`src/v2/engine/toolbox.py`, `structured.py`, `audit*.py`, `dossier.py` e `src/corpus/*` não
chamam LLM.

---

## Contrato de destino (não muda)

`POST {api-app}/internal/llm-usage` — `src/presentation/internal/dto/record-llm-usage.dto.ts`:

```
event_key            string  obrigatório, único (idempotência)
provider_response_id string? 
tenant_id            uuid    obrigatório
user_id              uuid?   
correlation_id       string? 
operation            string  obrigatório
provider             string  obrigatório
model                string  obrigatório
input_tokens         int >= 0
output_tokens        int >= 0
cached_tokens        int? >= 0
cache_write_tokens   int? >= 0
reasoning_tokens     int? >= 0
total_tokens         int >= 0   ⚠ refine: total == input + output
occurred_at          ISO-8601 com offset
```

Resposta: `201` criado · `200` duplicado (idempotente) · `4xx` payload inválido.
A rota é `@Public()` — sem auth. Persistido em `llm_usage_events` (`schema.prisma:231`),
FK `tenant_id → Tenant`, índices por `(tenant_id, occurred_at)` e por `correlation_id`.

---

## Decisões tomadas

| ID | Decisão | Consequência |
| --- | --- | --- |
| **D-01** | O **`session_id`** (`sid`) é o `correlation_id` de tudo que roda numa sessão do motor v2 | `SUM(total_tokens) WHERE correlation_id = <sid>` = custo real de uma execução de squad, incluindo síntese e juiz. Triagem, que roda antes da sessão existir, usa `uuid4` por requisição. |
| **D-02** | O carregador do escopo de uso é o **`medindo()` existente**, estendido — não uma ContextVar nova | `medindo()` já é `threading.local()`, já é aberto **dentro** de cada worker thread do `ThreadPoolExecutor` (`runner.py:2372-2386` documenta exatamente essa armadilha) e já cobre 10 dos 12 pontos do motor. ContextVar não sobrevive a `ex.map` sem `copy_context()`, e criar um segundo mecanismo garantiria que os dois divergissem. |
| **D-03** | Um evento por **resposta do provedor**, não por bloco lógico | Diferente do `medindo()`, que agrega. A 2ª rodada do laço de ferramenta (`complete_tools`) reenvia `system+user` inteiros e hoje some — medida, o bloco de spawn estava subestimado em ~3×. Cada resposta tem `event_key` próprio. |
| **D-04** | `user_id = null` em todos os eventos | Decisão C-1 do serviço: o AI Squad não grava usuário, só tenant (`src/tenant.py:9-12`). `x-user-sub` é lido apenas como chave de resolução. O DTO aceita `null`. Custo por usuário fica indisponível para este serviço — é consciente. |
| **D-05** | Publicação **assíncrona por fila em thread dedicada**, fail-open | O motor é 100% síncrono e roda em threads. Publicar em linha somaria o RTT do `api-app` (mais retry/backoff, até ~7 s no pior caso) a **cada** chamada LLM, dentro do caminho crítico de uma sessão que o usuário acompanha por SSE. O `_emit_usage` só enfileira. |
| **D-06** | ~~Medição **desligável por env** (`CREW_LLM_USAGE_ENABLED`)~~ — **revertida em 2026-09-02** | Motivo da reversão: a env nascia `false` no `.env.example` E no `provision-aws.mjs`, então o default de TODO ambiente era não medir, e o ledger vazio não era decisão de ninguém — era o default vencendo. O fail-open do sink (D-05) já cobre o caso que justificava a chave: um serviço sem `api-app` ao lado loga e segue, sem atrasar nem derrubar sessão. **Hoje a coleta é incondicional**; só o destino é configurável, e opcional. |

### Alternativas descartadas

- **Publicar via `db.db_call()`** (marshalar corrotina para o loop do app): acopla telemetria
  ao loop do ASGI e ao guard de deadlock do `db.py`. A fila de D-05 não depende de loop nenhum.
- **Criar `src/llm/usage_context.py` com ContextVar**, espelhando o quali: o quali é async e
  ContextVar é o mecanismo certo lá. Aqui seria a terceira cópia de um contexto que
  `threading.local()` já carrega, com uma armadilha de propagação a mais.
- **Instrumentar cada um dos 12 call sites**: o custo do evento é derivável do choke point;
  espalhar a publicação garantiria que o 13º ponto nascesse sem medição.

---

## Goals

- [ ] **G-A** — Os 12 pontos de chamada do motor v2 (E1–E12) publicam `llm_usage_events`, um por resposta do provedor.
- [ ] **G-B** — As 2 rotas de triagem (R1, R2) publicam, com tenant resolvido.
- [ ] **G-C** — Todo evento carrega `tenant_id` real (nunca o tenant de dev por omissão) e `correlation_id` que agrega o custo por sessão.
- [ ] **G-D** — Medir nunca derruba nem atrasa uma sessão: fail-open ponta a ponta, fora do caminho crítico.
- [ ] **G-E** — Regressão barrada por teste: uma chamada LLM nova sem escopo falha na suíte, não em produção.
- [ ] **G-F** — Taxonomia de `operation` estável, documentada e disjunta das 12 do quali.

## Out of Scope

- Motor v1 (`src/engine/*`) e a rota de chat `src/routes/sessions.py:659` — exclusão explícita do solicitante.
- Buffer em disco / DLQ para eventos perdidos com o `api-app` fora. Perda é aceita e logada (mesma postura do quali, D-03 daquela spec).
- Preço/custo em moeda. O ledger guarda tokens; conversão é do `api-app`.
- Telemetria local existente (`run_trace`, `timing`, `audit`) — permanece intacta e independente.
- Backfill de sessões antigas.
- Frontend.

---

## Taxonomia de `operation` (RN-001)

Prefixo `squad_` para não colidir com as 12 do quali (`persona_*`, `quali_*`), que já estão
gravadas em produção.

| `operation` | Origem | Cardinalidade por sessão |
| --- | --- | --- |
| `squad_spawn` | E1–E4 — lente/agente numa fase | 1+ por membro por fase (2+ com laço de ferramenta) |
| `squad_round_robin` | E5 — fala de debate | 1 por membro por rodada |
| `squad_orchestration` | E6 — orquestrador, consolidação, transpose, record | 1+ por fase |
| `squad_synthesis` | E7 — estruturação de fragmento do entregável | 1 por fragmento (dezenas) |
| `squad_quality_gate` | E8–E10 — juiz (inclui reamostragem e retry em texto) | `samples` por gate |
| `squad_grounding` | E11 — verificação de lastro dos claims | 1 por bloco de grounding |
| `squad_chat` | E12 — `answer()` | sob demanda (sem rota v2 hoje) |
| `squad_triage` | R2 — triagem v1 | 1 por requisição |
| `squad_triage_v2` | R1 — triagem v2 | 1 por requisição |

`squad_triage` e `squad_triage_v2` são separadas de propósito: prompts, catálogos e schemas
diferentes: juntá-las apagaria a comparação de custo entre as duas gerações.

---

## Requisitos

### Núcleo — escopo de medição

- **RN-001** — As 9 `operation` SHALL ser declaradas como constantes em um único módulo novo (`src/llm/usage.py`). Nenhuma string literal em call site.
- **RN-002** — `medindo()` (`src/llm/provider.py:343`) SHALL aceitar uma identidade de uso opcional — `tenant_id`, `correlation_id`, `operation` — armazenada no mesmo `threading.local()` já usado por `_acumular_usage`. Os campos SHALL ser separados do `**contexto` que vai para o `timing`, para não poluir o evento local.
- **RN-003** — `_emit_usage` (`provider.py:211`) SHALL, além do comportamento atual, montar e enfileirar um evento `llm_usage` quando houver identidade ativa na thread. A ordem SHALL ser: `_acumular_usage` → enfileirar → `on_usage`. Nenhuma das três etapas SHALL propagar exceção.
- **RN-004** — A assinatura de `_emit_usage` SHALL ser estendida para receber `provider: str`, `model: str` e `response_id: str | None`. Os 6 call sites (`provider.py:697, 724, 779, 925, 934, 966`) SHALL ser atualizados. `provider` vem de `self.provider_name` (`provider.py:381`), `model` do `getattr(resp, "model", None) or self.model`.
- **RN-005** — Toda chamada LLM alcançável por rota HTTP SHALL rodar sob identidade de uso ativa. Os 12 pontos E1–E12 e as 2 rotas R1–R2 SHALL estar cobertos.
- **RN-006** *(revisada em 2026-09-02)* — `config.LLM_USAGE_STRICT` SHALL ser uma **constante**, `False`, e não uma env. Com `True`, `_emit_usage` SHALL levantar `RuntimeError` quando houver `usage` mas nenhuma identidade ativa, em vez de apenas logar. O único consumidor do `True` SHALL ser a fixture `usage_strict`, por `monkeypatch` — `_publica_usage` relê o atributo a cada chamada. Como env, ela só oferecia uma forma de alguém ligar strict em produção por engano, onde derrubar uma geração concluída por telemetria é o pior dos dois erros.

### Pontos cegos a fechar

- **RN-007** — `CrewRunner._uma_fala` (`runner.py:2392`) SHALL abrir um bloco `medindo(..., bloco="round_robin", operation=OP_ROUND_ROBIN)` em volta da chamada em `:2411`. Hoje ela não é medida nem localmente.
- **RN-008** — `CrewRunner.answer` (`runner.py:2964`) SHALL abrir bloco equivalente com `operation=OP_CHAT`. Sem sessão, `correlation_id` SHALL ser um `uuid4` por invocação.

### Identidade — tenant e correlação

- **RN-009** *(D-01)* — `_run_session_v2` (`src/v2/routes/sessions.py:244`) SHALL receber `tenant_id: str` como parâmetro e repassá-lo ao `CrewRunner`. As duas construções de thread (`:418` no create, `:491` no rerun) SHALL passar o valor. No rerun, o tenant SHALL vir do `Depends` da rota (`:432`), não da sessão persistida.
- **RN-010** — `CrewRunner.__init__` (`runner.py:826`) SHALL aceitar `tenant_id: str = ""` e guardá-lo. Todo `medindo()` do runner SHALL passar `tenant_id=self._tenant_id, correlation_id=self._session_id`.
- **RN-011** — `build_deliverable` (`deliverable.py:3697`) e `verify_deliverable` (`verification.py:947`) SHALL receber a identidade (tenant + correlation) e propagá-la aos `medindo()` internos (`deliverable.py:2594`, `verification.py:491`, `verification.py:728`). Esses caminhos rodam em `ThreadPoolExecutor` próprios (`deliverable.py:2794` e `:3312`) e o bloco SHALL ser aberto **dentro** da worker thread, nunca em volta do `submit`/`map`.
- **RN-012** — `suggest_squads_v2` (`triage_v2.py:55`) e `suggest_squads` (`triage.py:135`) SHALL injetar `tenant_id: str = Depends(get_resolved_tenant_id)` e abrir a identidade **dentro** do `run_in_threadpool`, com `correlation_id = uuid4().hex`. Abrir em volta da chamada `await run_in_threadpool(...)` não funciona: o `threading.local()` do worker é outro.
- **RN-013** — `tenant_id` SHALL ser um UUID válido. O `api-app` rejeita o contrário (`z.string().uuid()` + FK). `get_resolved_tenant_id` já devolve UUID, inclusive o tenant de dev (`DEFAULT_DEV_TENANT_ID`, `tenant.py:79`).
- **RN-014** *(revisada em 2026-09-02)* — `user_id` SHALL carregar o `public.users.id` do chamador quando ele for conhecido, e `null` quando não. A versão anterior fixava `null` **sempre**, justificada por "o motor roda a sessão numa thread que não recebe o `x-user-sub`". A premissa era meia verdade: a thread não recebe, mas a ROTA que a dispara recebe — e é ela que já passa o `tenant_id` (RN-009). O que fecha a conta é que **não há resolução a fazer**: o `sub` já É o `users.id` (RN-034). Detalhamento em RN-034 – RN-037.
- **RN-015** — Um evento sem `tenant_id` SHALL ser **descartado antes de sair da fila**, com `logger.error`. Publicar com tenant vazio produziria 4xx em série no `api-app` e abriria o breaker por um erro de programação.

### Payload

- **RN-016** — `event_key` SHALL ser `f"{provider}:{response_id}"` quando o provedor devolver id, e `f"{provider}:call:{uuid4()}"` caso contrário. Igual ao quali (`openai_client.py:237`) — o `api-app` deduplica por essa chave.
- **RN-017** — `total_tokens` SHALL ser `input_tokens + output_tokens`, **sempre calculado**, nunca lido do provedor. O `refine` do DTO rejeita divergência, e o `total_tokens` da OpenAI nem sempre fecha a soma.
- **RN-018** — Ausência de contagem SHALL virar `None`, nunca `0` — regra já documentada em `_emit_usage` (`provider.py:213-215`). Quando `input_tokens` ou `output_tokens` faltarem, o evento SHALL ser descartado com log (o DTO os exige).
- **RN-019** — `AnthropicProvider` SHALL passar os detalhes de cache. `_anthropic_usage` (`provider.py:877`) hoje devolve só `prompt_tokens`/`completion_tokens` e SHALL ser estendido para `cache_read_input_tokens → cached_tokens` e `cache_creation_input_tokens → cache_write_tokens`.
- **RN-020** — `OpenAICompatProvider` SHALL extrair `prompt_tokens_details.cached_tokens` e `completion_tokens_details.reasoning_tokens` quando presentes. No caminho da Responses API (`provider.py:855`), os nomes são `input_tokens_details` / `output_tokens_details` — ambos SHALL ser tentados, como no quali (`openai_client.py:215-220`).
- **RN-021** — `StubProvider` (`provider.py:938`) SHALL continuar sem publicar: ele chama `_emit_usage(on_usage, None)` e `usage=None` já é o predicado de "não gastou token".
- **RN-022** — `occurred_at` SHALL ser `datetime.now(timezone.utc).isoformat()` no momento da resposta do provedor (dentro de `_emit_usage`), não no momento do envio pela fila.

### Sink — transporte e resiliência *(D-05)*

- **RN-023** — Novo módulo `src/llm/usage.py` SHALL expor um sink singleton por processo com: fila `queue.Queue(maxsize=1000)` e **uma** thread daemon despachante. `_emit_usage` SHALL usar `put_nowait`.
- **RN-024** — Fila cheia SHALL descartar o evento novo e logar `usage_queue_full` no máximo 1×/30 s (o log não pode virar a fonte de pressão). Enfileirar SHALL ser não-bloqueante — nenhuma worker thread do motor pode esperar por telemetria.
- **RN-025** — O despachante SHALL usar um `httpx.Client` compartilhado (thread-safe, keep-alive), timeout de 2 s por tentativa. `httpx` já está em `requirements.txt`.
- **RN-026** — Retry SHALL cobrir apenas falhas transitórias (timeout, erro de conexão, HTTP 5xx): máximo 3 tentativas, backoff 0,25 s e 0,75 s. `4xx` SHALL desistir na primeira, com log — retry não conserta contrato quebrado.
- **RN-027** — Após 5 falhas consecutivas o sink SHALL abrir circuit breaker por 30 s; nesse intervalo os eventos SHALL ser descartados com log, sem tentativa de rede. Espelha `ApiAppUsageClient` (`api_app_usage_client.py:44-46`).
- **RN-028** — Nenhuma falha do sink SHALL escapar para o motor. O despachante roda fora das threads do motor; `_emit_usage` só enfileira.
- **RN-029** — O `lifespan` (`src/main.py:31`) SHALL fechar o sink no shutdown: drenar a fila com timeout curto (≤ 3 s), encerrar a thread e fechar o `httpx.Client`. O `finally` SHALL fechar mesmo com fila não drenada.

### Configuração

- **RN-030** *(revisada em 2026-09-02)* — A feature SHALL exigir **nenhuma** env. Sobra uma, opcional:

  | Env | Tipo | Obrigatória | Default |
  | --- | --- | --- | --- |
  | `CREW_API_APP_INTERNAL_URL` | string | não | `http://localhost:3001` |

  ⚠ É uma exceção deliberada à regra "nada default" de `src/config.py:165`, e o custo é
  conhecido: um ambiente que não declare o destino publica para `localhost` sem erro.
  A alternativa — mantê-la obrigatória — devolveria à feature uma chave sem a qual o
  serviço não sobe, que é o que esta revisão remove. O custo é pago por RN-032.

- **RN-031** *(revisada em 2026-09-02)* — O sink SHALL ser construído em **todo** boot. `get_usage_sink()` devolver `None` SHALL significar apenas "sink não construído neste processo": em serviço, que o `init` do `lifespan` falhou (e o boot logou `llm_usage=falhou`); fora dele, que ninguém chamou `init_usage_sink` — o estado normal dos testes de unidade e de scripts. Não SHALL existir caminho de configuração que desligue a coleta.
- **RN-032** — `.env.example` SHALL documentar a env que restou, e o log de boot SHALL informar que a coleta está de pé e para qual URL — pelo mesmo motivo do `corpus=%s` já logado ali. Com o destino agora tendo default, esta linha SHALL ser a superfície em que um ambiente apontando para `localhost` por omissão se denuncia.
- **RN-033** *(nova em 2026-09-02)* — `CREW_LLM_USAGE_ENABLED` e `CREW_LLM_USAGE_STRICT` SHALL ser **inertes**: seguem existindo em secrets e `.env` de ambientes provisionados antes da revisão, e um `false` esquecido num deles não SHALL voltar a desligar a coleta. Coberto por `test_as_envs_removidas_nao_voltam_a_desligar_a_coleta`.

### Identidade do chamador (`user_id`) — novas em 2026-09-02

Motivação medida: 46 de 46 eventos do squad saíram com `user_id` nulo, contra 247 de 247
**preenchidos** no `api-personas-sinteticas-quali` — mesma tabela, mesmo DTO. O ledger
responde "quanto este cliente gastou" e não responde "quem, dentro do cliente, gastou".

- **RN-034** — A origem do `user_id` SHALL ser o header `x-user-sub`, **sem consulta a banco**. O `api-auth` assina `sub: user.id` nos três caminhos de emissão (`login-google.usecase.ts:63`, `login-local.usecase.ts:54`, `refresh-token.usecase.ts:73`), então o header já É o `public.users.id` que o DTO quer. É a mesma escolha do quali (`auth.py:61-73`), que REMOVEU deliberadamente o round-trip por e-mail ao descobrir isso — e é por isso que esta feature não porta `get_current_user_id` com cache: não há nada a cachear.

  ⚠ Não confundir com `user_directory.py`, que casa o `sub` contra `users.keycloak_id`. Aquela premissa é anterior à D-AJR-01 (JWT RS256 próprio) e está registrada como pendência à parte; ela **não** governa este campo.

- **RN-035** — O `sub` SHALL viajar como `user_id` apenas quando parsear como UUID; caso contrário o evento SHALL sair com `user_id: null` e um `logger.warning` **uma vez por borda**, não por chamada LLM. O DTO exige `z.string().uuid()`, e um 400 em série abriria o breaker — o mesmo motivo pelo qual RN-015 descarta tenant vazio antes do POST. Esta regra é o que PRESERVA a disciplina da RN-014 original: um id "quase certo" continua sendo pior que nenhum; o que mudou é que agora existe um id certo.

- **RN-036** — O carregador SHALL ser `UsageIdentity`, que ganha `user_id: str | None`, e `com_operacao` SHALL propagá-lo. É o mesmo veículo do `tenant_id` (RN-009/RN-010) e pelas mesmas razões: `frozen`, já atravessa as worker threads dos `ThreadPoolExecutor` do motor, e um segundo canal paralelo daria duas fontes para a mesma identidade.

- **RN-037** — As **quatro bordas** SHALL passar o valor: `suggest_squads` (`triage.py`), `suggest_squads_v2` (`triage_v2.py`) e as duas construções de thread de `_run_session_v2` (create e rerun). `_run_session_v2` e `CrewRunner.__init__` SHALL aceitar `user_id`. Execução SEM chamador HTTP — reconciliação de sessões órfãs no boot — SHALL manter `null`: o campo é `nullable().optional()` no DTO e a coluna `user_id` não tem FK (`schema.prisma`), então nulo é dado válido, não lacuna.

  ⚠ O motor v1 (`src/engine/*`) segue FORA de escopo, inclusive o `answer` do chat (`routes/sessions.py:659`), que constrói o runner v1. O `OP_CHAT` do runner v2 recebe o campo pelo `_usage_id`, mas hoje não tem chamador.

---

## User Stories

### P1: Custo de uma sessão de squad é atribuível ao cliente ⭐ MVP

**Como** operador da plataforma
**Quero** que cada execução de squad grave o consumo de tokens no ledger
**Para** cobrar / dimensionar por cliente sem estimar

**AC1** — Quando uma sessão v2 roda até o fim, então
existe pelo menos um `llm_usage_events` para cada `operation` que aquela receita exercitou.
**AC2** — Todos os eventos da sessão têm `correlation_id == sid` e o `tenant_id` resolvido na
rota de criação.
**AC3** — `SUM(total_tokens) WHERE correlation_id = <sid>` bate com a soma dos eventos
`kind="usage"` do `timing` da mesma sessão, mais as chamadas de E5 (que o timing não vê).
**AC4** — Uma sessão retomada (`rerun`) grava sob o mesmo `sid`.
**AC5** — Um `complete_tools` que faz 2 rodadas grava **2** eventos, com `event_key` distintos.

### P1: Medir não atrasa nem derruba a sessão ⭐ MVP

**Como** usuário acompanhando uma sessão por SSE
**Quero** que a coleta de custo seja invisível
**Para** não pagar latência por telemetria

**AC1** — Com o `api-app` fora do ar, a sessão roda até o fim, com o mesmo tempo de parede
(tolerância: o `put_nowait` do sink).
**AC2** — Após 5 falhas seguidas o breaker abre; nas publicações seguintes não há chamada de
rede por 30 s.
**AC3** — Com a fila cheia, eventos são descartados e o motor não bloqueia.
**AC4** — Exceção no despachante não sobe para o motor: a sessão termina `done`.

### P1: Regressão barrada por teste ⭐ MVP

**Como** dev do serviço
**Quero** que uma chamada LLM sem escopo quebre a suíte
**Para** que o 13º ponto não nasça invisível

**AC1** — Com `config.LLM_USAGE_STRICT` ligado, `_emit_usage` com `usage` e sem identidade
levanta `RuntimeError`.
**AC2** — A suíte roda strict; um teste que exercita o motor v2 sem abrir escopo falha.
**AC3** — Teste de cobertura executa uma sessão v2 completa com provider dublê e compara a
contagem de eventos **por `operation`** com o esperado exato.

### P2: Triagem também é medida

**Como** operador
**Quero** o custo da triagem atribuído ao tenant
**Para** que o custo pré-sessão não fique órfão

**AC1** — `POST /squad/v2/triage` grava um evento `squad_triage_v2` com o tenant do chamador.
**AC2** — `POST /squad/triage` grava `squad_triage`.
**AC3** — Chamador sem `x-user-sub` recebe 401 **antes** de qualquer chamada LLM — a triagem
passa a exigir identidade, o que hoje não faz.
**AC4** — `correlation_id` é um `uuid4` por requisição.

---

## Contratos afetados

### `apps/api-ai-squad` — novos

- `src/llm/usage.py` — constantes de `operation`, dataclass do evento, sink com fila + breaker, `get_usage_sink()` / `close_usage_sink()`.

### `apps/api-ai-squad` — modificados

| Arquivo | Mudança |
| --- | --- |
| `src/llm/provider.py` | `medindo()` +identidade · `_emit_usage()` +`provider`/`model`/`response_id` + enfileiramento · `_anthropic_usage()` +cache · extração de details na Responses API |
| `src/v2/engine/runner.py` | `__init__` +`tenant_id` · `medindo()` em `_uma_fala` e `answer` · identidade nos 3 blocos existentes |
| `src/v2/engine/deliverable.py` | `build_deliverable()` +identidade → `medindo()` de `_structure_fragment` |
| `src/v2/engine/verification.py` | `verify_deliverable()` +identidade → `medindo()` de `_le_uma_amostra` e `ground_claims` |
| `src/v2/routes/sessions.py` | `_run_session_v2()` +`tenant_id`; 2 construções de `Thread` |
| `src/routes/triage_v2.py` | +`Depends(get_resolved_tenant_id)`, escopo dentro do threadpool |
| `src/routes/triage.py` | idem |
| `src/config.py` | 1 env nova, opcional (`CREW_API_APP_INTERNAL_URL` + default) · `LLM_USAGE_STRICT` como constante |
| `src/main.py` | subir o sink incondicionalmente no `lifespan`; fechar no shutdown; log de boot |
| `.env.example` | documentar a env opcional e a coleta incondicional |

### `apps/api-app`

**Nenhuma.** Contrato e schema já suportam. A única exposição é operacional:
`CREW_API_APP_INTERNAL_URL` precisa alcançar o `api-app` a partir da task do AI Squad —
verificar security group / service discovery no ambiente antes do deploy. Desde a revisão
de 2026-09-02 ela é opcional no código, então um ambiente que a omita não falha no boot:
publica para `http://localhost:3001` e o breaker abre. É a linha `[Crew] llm_usage=on url=…`
do boot que denuncia isso.

---

## Riscos e armadilhas técnicas

| # | Risco | Mitigação |
| --- | --- | --- |
| A-1 | **Escopo aberto fora da worker thread não mede nada.** `threading.local()` não atravessa `ThreadPoolExecutor`. Abrir em volta de `ex.map` (`runner.py:2389`) ou de `run_in_threadpool` compila, roda e mede zero — exatamente o bug que a docstring de `_spawn` (`:2372-2379`) descreve. | RN-011, RN-012 exigem abertura interna. Teste que roda o pool de verdade e conta eventos, não mock do executor. |
| A-2 | **Volume.** Uma sessão com 6 fases × 5 lentes + orquestração + dezenas de fragmentos passa de 100 eventos. 100 POSTs em série no caminho crítico seriam inviáveis. | D-05: fila + 1 despachante. Se o volume por sessão se mostrar alto demais na medição, avaliar batch no `api-app` — **fora desta spec**. |
| A-3 | **`total_tokens` do provedor não fecha a soma** e o DTO tem `refine`. | RN-017: sempre calcular. |
| A-4 | **Tenant de dev vazando para produção.** `get_resolved_tenant_id` cai em `DEFAULT_DEV_TENANT_ID` quando o `sub` não resolve (decisão C-5). Eventos assim são reais, mas não atribuíveis. | Não bloquear (paridade com o resto do serviço), mas logar em `warning` quando o tenant do evento for o de dev, para o operador ver. |
| A-5 | **Breaker global compartilhado com o motor.** Um singleton por processo é o que faz o breaker funcionar, mas também significa que uma sessão barulhenta abre o circuito para as outras. | Aceito — é o mesmo trade-off do quali (`api_app_usage_client.py:243-246`). O breaker fecha em 30 s. |
| A-6 | **Shutdown perde a cauda da fila.** Fargate manda SIGTERM e conta segundos. | RN-029: dreno com teto de 3 s e `finally` que fecha de todo jeito. Perda registrada em log. |
| A-7 | **`strict=True` na suíte quebra testes existentes** que exercitam o provider direto (`test_openai_compat_provider.py`, `test_anthropic_provider.py`, `test_medindo.py`). | Strict só levanta quando há `usage` **e** sink habilitado. Testes de provider isolado rodam com `ENABLED=false`. O gate strict é dos testes de cobertura de fluxo. |
| A-8 | **Rede do `api-app` inalcançável no ambiente.** | Verificar antes do deploy; com `ENABLED=false` o serviço sobe normalmente. |

---

## Verificação

| Nível | O que | Como |
| --- | --- | --- |
| Unit | Montagem do payload (RN-016 – RN-022) | `tests/test_llm_usage_payload.py` — usage fake de cada provider → evento esperado |
| Unit | Escopo (RN-002, RN-003, RN-006) | `tests/test_llm_usage_scope.py` — com/sem `medindo`, strict on/off |
| Unit | Sink (RN-023 – RN-029) | `tests/test_llm_usage_sink.py` — retry, breaker, fila cheia, dreno; `sleep`/`monotonic` injetados como no quali |
| Unit | Anthropic cache (RN-019) | estender `tests/test_anthropic_provider.py` |
| Cobertura | Sessão v2 completa (RN-005) | `tests/test_llm_usage_cobertura_v2.py` — provider dublê, `ThreadPoolExecutor` real, contagem exata por `operation`. **É o teste que barra a regressão.** |
| Cobertura | Triagem (RN-012) | contagem por `operation` nas duas rotas |
| Regressão | Telemetria local intacta | `tests/test_medindo.py` e `test_run_trace*.py` seguem verdes sem alteração |
| Manual | Ponta a ponta | Sessão real com `api-app` local; conferir `SELECT operation, count(*), sum(total_tokens) FROM llm_usage_events WHERE correlation_id = '<sid>' GROUP BY 1` |

Gate: `pytest` (sem `-m pg`) + `ruff check src tests`.

---

## Rastreabilidade

| Requisito | User Story | Verificação |
| --- | --- | --- |
| RN-001, RN-002, RN-003, RN-004 | P1 custo | Unit de escopo + payload |
| RN-005, RN-006 | P1 regressão | Cobertura v2 (strict) |
| RN-007, RN-008 | P1 custo AC1 | Cobertura v2 — `squad_round_robin` presente |
| RN-009 – RN-011 | P1 custo AC2, AC4 | Cobertura v2 + unit de rota |
| RN-012 – RN-015 | P2 triagem | Unit de rota + contrato do payload |
| RN-016 – RN-022 | P1 custo AC3, AC5 | Unit de payload |
| RN-023 – RN-029 | P1 não atrasa | Unit do sink |
| RN-030 – RN-033 | todas | `tests/test_config_required.py` estendido |
| RN-014, RN-034 – RN-037 | P2 atribuição | Unit de payload (`user_id` no dicionário e guarda de UUID) + propagação nas 4 bordas |

---

## Estimativa de esforço

| Bloco | Tasks | Paralelizável |
| --- | --- | --- |
| Sink + config + módulo `usage.py` | 3 | — (base) |
| `provider.py` (escopo, payload, extração por provider) | 3 | após base |
| Motor v2 (runner, deliverable, verification) | 4 | `[P]` entre si, após provider |
| Rotas (sessions v2, triage ×2) | 3 | `[P]` entre si |
| Testes de cobertura + strict na suíte | 3 | por último |
| Lifecycle, `.env.example`, log de boot | 1 | `[P]` |

**≈ 17 tasks.** Confirma o porte **Large** — justifica `tasks.md` formal antes da execução.
