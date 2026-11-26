# `GET /squad/sessions/{sid}/stream` — documentação técnica profunda

> **Endpoint documentado**
> `https://aira-plataform-gateway.mjvmobile.com.br/api/squad/sessions/ae31eb3e525e/stream?ticket=<JWT>`
>
> **Data da apuração:** 2026-07-25 · **Ambiente:** AIRA-DEV (conta `546494700342`, cluster `Aira-Cluster`)
> **Serviço:** `apps/api-ai-squad` (Crew Engine) · **Sessão de referência:** `ae31eb3e525e`
> **Método:** leitura do código no HEAD de `develop` + sondagem read-only do ambiente vivo + inspeção da task definition/secret via SSO.

---

## 1. Sumário executivo

O endpoint é a **espinha dorsal de observabilidade** do motor de squads: um stream SSE que
entrega, em tempo real, o progresso de uma sessão de trabalho multiagente (8 fases, 24 chamadas
a LLM) enquanto ela roda numa thread daemon do processo do `api-ai-squad`.

Ele **não executa nada** — é um assinante. A sessão foi disparada antes, por `POST /squad/sessions`,
e roda de forma independente do stream: fechar o browser não cancela a sessão, e reabrir o stream
faz *catch-up* das fases já concluídas a partir do Postgres.

Três achados materiais saíram desta apuração, todos verificados contra o ambiente vivo:

| # | Achado | Severidade | Evidência |
|---|---|---|---|
| **F1** | O **entregável final está 100% vazio em produção**. O provider de síntese aponta para `ollama` em `localhost:11434`, que não existe no container Fargate. Todos os 5 fragmentos JSON e o quality-gate falham; o HTML exportado sai com 17 ocorrências de "não disponível". | 🔴 Crítica | `GET /squad/models` → `default_synth: "ollama:qwen3:14b"`; sessão `ae31eb3e525e` → 19 de 45 folhas do entregável em "não disponível", 10 listas vazias, `verificacao.ok=false`, `degraded=true` com painel 16/16 |
| **F2** | `/squad/*` está **aberto na internet sem autenticação** pelo caminho direto do ALB (sem o prefixo `/api`), e o app **não verifica dono da sessão** em nenhuma rota. | 🔴 Crítica | `curl https://…/squad/sessions` → **200** com o histórico completo, sem token |
| **F3** | Em `gpt-5.4` (reasoning model), `max_completion_tokens=3500` **inclui os tokens de raciocínio**, e `reasoning_effort` nunca é enviado para o Azure — o orçamento de saída visível é o que sobrar do raciocínio. | 🟠 Alta | `config.py:122` (`LLM_MAX_TOKENS=3500`, não sobrescrito no secret) + `provider.py:249-255` (o `reasoning_effort` só é passado para `ollama`) |

E a medição de performance da sessão real:

```
8 fases · 16 spawns de agente · 8 chamadas de orquestrador  =  24 chamadas a LLM
wall clock: 01:17:33Z → 01:29Z  ≈  11 min 27 s
latência média por chamada:      ≈  28,6 s
paralelismo efetivo:                1 (CREW_MAX_WORKERS default)
```

O modelo de latência serializada reproduz a medição com precisão (§7.4), o que dá confiança
nas projeções de ganho da §9.

---

## 2. Anatomia da URL

```
https://aira-plataform-gateway.mjvmobile.com.br / api / squad / sessions / ae31eb3e525e / stream ? ticket=<JWT>
└────────────────── host do ALB ──────────────┘ └─┬─┘ └──┬──┘ └──────────┬─────────┘ └──┬──┘   └────┬────┘
                                                  │      │               │              │          │
                    base-path do api-gateway ──────┘      │               │              │          │
                    prefixo preservado até o app ─────────┘               │              │          │
                    session id (uuid4().hex[:12]) ────────────────────────┘              │          │
                    rota SSE ───────────────────────────────────────────────────────────┘          │
                    auth (o EventSource não manda header) ────────────────────────────────────────┘
```

**`sid` = `uuid4().hex[:12]`** — 12 hex chars, gerado em `routes/sessions.py:203`. São 48 bits de
entropia; não é sequencial, mas também não é secreto (ver §5.4).

### 2.1 O ticket, decodificado

O JWT da URL fornecida (assinatura truncada aqui por higiene; ele já expirou e é de uso único):

```json
// header
{ "alg": "HS256", "typ": "JWT" }
// payload
{
  "sid": "ae31eb3e525e",
  "jti": "b60f730c-060d-4aa9-be9c-c7bf63224023",
  "iat": 1784942253.903764,   // 2026-07-25T01:17:33.903Z
  "exp": 1784942313.903764    // 2026-07-25T01:18:33.903Z  → TTL de 60 s
}
```

Dois fatos que o payload conta:

1. **O `iat` bate com o `created` da sessão** (`2026-07-25T01:17:33`). O front minta o ticket no
   mesmo segundo em que cria a sessão — a UI abre o stream imediatamente após o `POST`.
2. **Não há claim de identidade.** Nenhum `sub`, `user_id` ou `tenant`. O ticket autoriza *uma
   sessão*, não *um usuário*. Isso é deliberado no código (`stream_ticket.py:15-17`) mas tem
   consequência de autorização — §5.4.

---

## 3. Topologia de rede: os 4 saltos

```mermaid
flowchart LR
    B["Browser<br/>EventSource"] -->|"HTTPS<br/>/api/squad/…/stream"| ALB["ALB público<br/>aira-plataform-gateway<br/>.mjvmobile.com.br"]
    ALB -->|"regra /api/*"| GW["api-gateway<br/>Fastify + @fastify/http-proxy<br/>porta 5800"]
    ALB -.->|"⚠ regra /squad/* — prio 10<br/>DESVIA do gateway"| SQ
    GW -->|"rewritePrefix '/squad'<br/>undici bodyTimeout 120 s"| SQ["api-ai-squad<br/>uvicorn, containerPort 5802<br/>ECS Fargate 1 vCPU / 2 GB<br/>desiredCount = 1"]
    SQ --> PG[("RDS Postgres<br/>schema crew")]
    SQ --> RD[("Redis<br/>uso único do ticket")]
    SQ -->|"HTTPS"| AZ["Azure OpenAI<br/>deployment gpt-5.4<br/>api-version 2025-03-01-preview"]
    SQ -.->|"❌ localhost:11434<br/>não existe no Fargate"| OL["Ollama<br/>qwen3:14b"]

    style OL stroke-dasharray: 5 5
```

### 3.1 O que cada salto faz

| Salto | Componente | Responsabilidade nesta rota |
|---|---|---|
| 1 | **ALB** | Roteia `/api/*` → gateway. **Também** roteia `/squad/*` direto ao serviço (regra de prioridade 10), o que cria o bypass da §5.5. |
| 2 | **api-gateway** | Valida JWT — **exceto** neste path (§5.1). Proxy com `rewritePrefix: '/squad'`, preservando o prefixo. Rate limit 100 req/min. `undici.bodyTimeout = 120_000`. |
| 3 | **api-ai-squad** | Valida o ticket, assina o broker, faz catch-up no Postgres e serve o SSE. |
| 4 | **Azure OpenAI** | As 24 chamadas de geração. Ver §7. |

### 3.2 Acoplamento não obvio: o keepalive de 1 s é o que mantém o stream vivo

O gateway configura `undici: { bodyTimeout: TIMEOUTS.SQUAD }` = **120 000 ms**
(`apps/api-gateway/src/app.ts:224`, `config/constants.ts:14`). Num SSE, `bodyTimeout` mede o
intervalo **entre bytes**. Se o app ficasse 120 s sem escrever nada, o gateway mataria a conexão.

O que impede isso é o `q.get(timeout=1.0)` do gerador (`routes/sessions.py:388`): a cada segundo
sem evento, ele emite `: keepalive\n\n`. Ou seja — **o keepalive de 1 s não é cosmético, é o que
mantém o stream dentro da janela do proxy.** Quem aumentar esse timeout acima de 120 s quebra
sessões longas em produção sem tocar em nenhuma linha do gateway.

> Comparação: o proxy do `api-app` usa `APP_SSE: 0` (sem timeout) para SSE. O `/squad` **não**
> usa essa configuração — depende inteiramente do keepalive.

---

## 4. Contrato SSE

`Content-Type: text/event-stream`. Cinco tipos de frame, todos serializados por
`_sse()` (`routes/sessions.py:331`) com `json.dumps(..., ensure_ascii=False)`.

| Evento | Quando | Payload | Persistido? |
|---|---|---|---|
| `phase` | Uma fase da receita concluiu e consolidou | `PhaseArtifact` — `phase_id`, `name`, `primitive`, `text` (markdown), `contributors[]`, `contributors_ok/total`, `phase_ok` | ✅ tabela `crew.artifacts` |
| `token` | Cada delta de geração, ao vivo | `{ phase_id, kind: "reasoning"\|"content", delta }` | ❌ transitório, não entra no catch-up |
| `gate` | A sessão pausou num gate HITL | `{ kind: "framing"\|"winner", phase_id }` | ✅ colunas `paused_gate_*` |
| `ended` | Fim (`done` ou `error`) | `status`, `readout` (HTML), `readout_format`, `degraded`, `panel_ok/total`, `data` (JSON do entregável), `error` | ✅ |
| *comentário* | 1 s sem evento | `: keepalive` | — |

### 4.1 Catch-up: o stream é idempotente na reconexão

O gerador executa, **nesta ordem** (`routes/sessions.py:349-384`):

1. `broker.subscribe(sid)` — **antes** de ler o banco. Inverter isso perderia os eventos
   publicados na janela entre o read e o subscribe.
2. `store.get_session(sid)` — replay de todas as fases já persistidas como eventos `phase`,
   registrando cada `phase_id` no set `sent`.
3. Se `status ∈ {done, error}` → emite `ended` e **encerra** (a sessão já acabou).
4. Se `status == awaiting` → emite `gate` e **segue aberto** (a aprovação relança o worker e os
   próximos eventos chegam neste mesmo stream).
5. Laço ao vivo, com dedup por `phase_id` contra o set `sent`.

Consequência prática: **abrir o stream de uma sessão concluída é um `GET` de resultado completo**,
não um erro. E o dedup garante que a corrida entre o replay e o vivo não duplique fases.

> Nuance conhecida: eventos `token` publicados durante o passo 2 ficam enfileirados e são
> entregues *depois* do replay das fases — os tokens ao vivo podem aparecer fora de ordem em
> relação à fase que os gerou. O próprio código declara isso best-effort
> (`runner.py:180-183`): "o display ao vivo é sinal, não o artefato final".

### 4.2 Watchdog: o `ended` que não veio pela fila

A cada timeout de 1 s, antes de emitir keepalive, o gerador **relê a sessão no banco** e, se o
status já é `done`/`error`, sintetiza o `ended` dali (`routes/sessions.py:393-409`). Isso cobre o
caso do worker que morreu depois de persistir o status mas antes/durante o `publish` — sem ele o
stream faria keepalive para sempre.

O custo: **1 query ao Postgres por segundo, por stream aberto** (§9, P8).

---

## 5. Autenticação e autorização

### 5.1 Por que existe um ticket

O `EventSource` nativo do browser é GET-only e **não envia `Authorization`**. Sem tratamento, o
gateway responderia 401. A solução (espelhada do `api-personas`) é um handshake de dois passos:

```
1) POST /api/squad/sessions/{sid}/stream/ticket    ← fetch com Bearer (JWT exigido pelo gateway)
   → { "ticket": "<JWT HS256>", "expires_in": 60 }
2) GET  /api/squad/sessions/{sid}/stream?ticket=…  ← EventSource (isento de JWT no gateway)
```

A isenção é um **regex exato** no gateway (`plugins/auth.helpers.ts:132`):

```ts
if (/^\/squad\/sessions\/[^/]+\/stream$/.test(path)) return true;
```

Note o `$`: casa `/squad/sessions/{id}/stream` e **não** `/squad/sessions/{id}/stream/ticket` —
a rota de mint continua exigindo JWT. O desenho está correto.

### 5.2 Validação do ticket, linha a linha

`stream_ticket.validar()` (`stream_ticket.py:64-87`), chamada **antes** de qualquer byte de stream:

| Checagem | Falha → | Observação |
|---|---|---|
| `jwt.decode(..., HS256)` | `401` | Cobre assinatura inválida **e** `exp` vencido (o PyJWT valida `exp` nativamente) |
| `claims["jti"]` presente | `401` | |
| `claims["sid"] == sid da rota` | `401` | Impede usar um ticket para streamar **outra** sessão |
| `redis.set(key, nx=True, ex=TTL+5)` | `401` se já existe | **Uso único** — neutraliza o reconnect automático do EventSource |
| `RedisError` | **fail-open** | Redis fora do ar não derruba o stream; só relaxa o uso único |

Todos os modos de falha respondem o **mesmo** corpo, sem distinguir a causa:

```
GET /api/squad/sessions/ae31eb3e525e/stream                     → 401 {"detail":"ticket inválido ou expirado"}
GET /api/squad/sessions/ae31eb3e525e/stream?ticket=lixo          → 401 {"detail":"ticket inválido ou expirado"}
GET /api/squad/sessions/ae31eb3e525e/stream?ticket=<o do enunciado> → 401 {"detail":"ticket inválido ou expirado"}
```

*(as três respostas foram medidas em 2026-07-25; o ticket do enunciado está expirado desde
01:18:33Z e, tendo sido usado, também está queimado no Redis)*

O cliente Redis aqui é **síncrono** (`redis.Redis`), divergindo do `api-personas`, porque a rota
`/stream` é síncrona — assim a validação não precisa da ponte `db_call` nem casa com o loop do
asyncpg. Decisão documentada em `stream_ticket.py:9-13`.

**Ponto positivo verificado:** `CREW_SSE_TICKET_SECRET` **está** definido no secret
`dev/aira/app` — o ambiente não roda com o default `"dev-crew-sse-ticket-secret-change-me-in-prod"`
de `config.py:109`.

### 5.3 O 401 do gateway vem com o corpo errado

Fora do path isento, o gateway rejeita corretamente, mas com um corpo enganoso:

```
GET /api/squad/health   → 401  {"code":"INTERNAL_ERROR","message":"erro interno"}
GET /api/squad/sessions → 401  {"code":"INTERNAL_ERROR","message":"erro interno"}
```

Status 401 correto, `code` `INTERNAL_ERROR`. Quem depurar pelo corpo vai caçar um bug de servidor
inexistente. É o mesmo padrão de "401 mascarado" já visto no login Google.

### 5.4 🔴 O ticket não amarra dono — e o mint também não

`mint_stream_ticket` (`routes/sessions.py:320-328`) faz **exatamente uma** verificação: a sessão
existe. Não há checagem de dono, tenant ou role — e o app **não tem middleware de auth algum**
(`main.py` registra só CORS `allow_origins=["*"]`).

Logo, pelo caminho do gateway: **qualquer usuário autenticado da plataforma pode mintar um ticket
para qualquer `sid`** e ler a sessão inteira de outro cliente. O `sid` é obtenível em
`GET /squad/sessions`, que lista tudo sem filtro.

O `api-ai-squad-legacy` tinha um `require_owner` (identidade por header). Esta reescrita
("Crew Engine") **não portou** esse controle.

### 5.5 🔴 E pelo ALB, não precisa nem de usuário

A regra `/squad/*` do ALB (prioridade 10) manda direto ao serviço, **desviando do gateway** —
portanto sem JWT, sem rate limit e sem `tenant-context`. Medido em 2026-07-25:

```
GET https://aira-plataform-gateway.mjvmobile.com.br/squad/health
  → 200 {"status":"ok","provider":"azure","model":"gpt-5.4"}

GET https://aira-plataform-gateway.mjvmobile.com.br/squad/sessions
  → 200 [{"id":"ae31eb3e525e","squad":"Inovação v3","recipe":"ideation-workshop-v3",
          "challenge":"Somos uma rede varejista com 80 lojas físicas…", …}]  ← 5 sessões, íntegras
```

Ou seja: **o desafio de negócio do cliente, o entregável e todo o histórico estão públicos na
internet.** E `POST /squad/sessions` pelo mesmo caminho dispara sessões que **queimam cota do
Azure OpenAI** sem autenticação.

O único controle que sobrevive nesse caminho é o próprio ticket do `/stream` — que é validado no
app, não no gateway. É por isso que a sondagem de `/squad/sessions/…/stream?ticket=lixo` deu 401
mesmo sem passar pelo gateway.

---

## 6. Arquitetura interna: 3 contextos de execução no mesmo processo

Este é o ponto mais sutil do serviço. Coexistem, no mesmo processo uvicorn:

| Contexto | Natureza | Como fala com o banco |
|---|---|---|
| Rotas CRUD (`POST /sessions`, `GET /sessions`, …) | `async def` no event loop | `await store.*` direto |
| Worker da sessão (`_run_session`) | **thread daemon**, síncrona | ponte `db.db_call(store.*)` |
| Gerador SSE + `POST /chat` | **síncronos**, na threadpool do Starlette | ponte `db.db_call(store.*)` |

A ponte é `db.db_call()` (`db.py:189-198`):

```python
return asyncio.run_coroutine_threadsafe(coro, APP_LOOP).result()
```

O loop do ASGI é capturado no `lifespan` (`main.py:44`) e é o **dono do pool asyncpg** — conexões
asyncpg são *loop-bound*, então não há como abrir uma conexão de outra thread. `db_call` marshala
a corrotina para o loop correto e bloqueia a thread chamadora até o resultado.

Um efeito colateral virtuoso, documentado em `routes/sessions.py:346-348`: como a corrotina roda
até o fim no loop do app, **o abort do cliente HTTP não a cancela no meio** — o que evita a classe
de bug de vazamento de conexão asyncpg em SSE abortado.

### 6.1 O broker é in-process

`events.Broker` (`events.py`) é um `dict[session_id, list[Queue]]` protegido por `threading.Lock`.
Nada externo. Isso significa:

- ✅ Funciona hoje: `AIRA-SQUAD-SERVICE` tem **`desiredCount = 1`** (verificado via ECS).
- ❌ **Escalar para 2 tasks quebra o stream ao vivo**: se o `POST` cai na task A e o `EventSource`
  na task B, o cliente só vê o catch-up do banco e depois keepalive — os eventos `phase`/`token`
  de A nunca chegam a B. A sessão *conclui* corretamente (o banco é compartilhado) e o **watchdog**
  da §4.2 acaba emitindo o `ended` pelo store, mas o progresso ao vivo desaparece.
- ❌ `_ConcurrencyGate` (`BoundedSemaphore(4)`) também é por processo: 2 tasks = teto real de 8.
- ❌ `reconcile_interrupted()` (`store.py:34`) faz `UPDATE … WHERE status='running'` **sem filtrar
  instância**: o boot de qualquer task marcaria como "interrompida" as sessões vivas das outras.
  (A sessão `cbc678e0872c` de 2026-07-24 21:41 está exatamente nesse estado —
  `error: "sessão interrompida (motor reiniciado)"` — consequência legítima de um deploy, hoje.)

### 6.2 Ciclo de vida do worker

```python
threading.Thread(target=_run_session, args=(...), daemon=True).start()
```

`daemon=True` → **o worker morre com o processo**. Um deploy no meio de uma sessão de 11 minutos a
perde; o `reconcile_interrupted` do próximo boot a marca como `error`. Não há retomada automática
(só a retomada *de gate*, via `POST /approve`, que é outro mecanismo).

O teto de concorrência é liberado no `finally` (`routes/sessions.py:171-173`) e — detalhe elegante —
**também na pausa de gate**: uma sessão parada esperando o usuário não segura vaga.

---

## 7. As chamadas a LLM, em profundidade

### 7.1 Configuração real em execução

Apurado em `GET /squad/models` + secret `dev/aira/app` + task definition
`AiraPlatformDevStackTaskDefPRDAiraSquadC098CE8E:6`:

```
default_phase : azure:gpt-5.4          ← CREW_LLM_PROVIDER=azure, CREW_AZURE_OPENAI_MODEL=gpt-5.4
default_synth : ollama:qwen3:14b       ← ❌ NÃO sobrescrito no secret → default do código
api-version   : 2025-03-01-preview     ← do secret (sobrepõe o default 2024-10-21 do código)
```

**A task definition não define nenhuma env `CREW_*`.** Tudo vem do secret compartilhado, que
define **apenas** `CREW_LLM_PROVIDER`, `CREW_AZURE_OPENAI_MODEL`, `CREW_SSE_TICKET_SECRET` e as
credenciais Azure. Todo o resto roda no **default do código** — defaults que foram calibrados para
um laboratório local com Ollama e Groq free tier:

| Parâmetro | Default vigente | Foi calibrado para | Efeito no ambiente atual (Azure) |
|---|---|---|---|
| `CREW_MAX_WORKERS` | **1** | teto de ~8000 TPM do Groq free tier | **serializa os 16 spawns** — o maior custo de latência |
| `CREW_LLM_MAX_TOKENS` | **3500** | geração curta por lente | em `gpt-5.4` é `max_completion_tokens`, **incluindo raciocínio** |
| `CREW_ORCH_CONTEXT_MAX_CHARS` | **12000** | limite de *request* de 8k tokens do Groq | trunca contexto sem necessidade em janela grande |
| `CREW_ORCH_SECTION_MAX_CHARS` | **2800** | idem | idem |
| `CREW_LLM_TIMEOUT` | **120 s** | Ollama local pendurado | ok |
| `CREW_LLM_MAX_RETRIES` | **6** | 429 do Groq com `retry-after` | pior caso 6 × 120 s = **12 min numa única chamada** |
| `CREW_SYNTH_PROVIDER/MODEL` | **ollama / qwen3:14b** | LLM local sem rate limit | **não existe no Fargate** → F1 |
| `CREW_SYNTH_PRIOR_MAX_CHARS` | **24000** | janela de 8192 tokens do qwen | irrelevante se o synth for Azure |
| `CREW_LLM_FALLBACK` | **""** | — | sem cadeia de fallback ativa |

### 7.2 Resolução de provider

```mermaid
flowchart TD
    A["POST /sessions<br/>body.models"] --> B{"models['geral']?"}
    B -->|sim| C["build_provider(spec)"]
    B -->|não| D["get_llm_provider()<br/>CREW_LLM_PROVIDER"]
    C --> E["CrewRunner(provider=…)"]
    D --> E
    E --> F{"CREW_LLM_FALLBACK<br/>definido?"}
    F -->|sim| G["FallbackProvider<br/>primário → reserva"]
    F -->|não - caso atual| H["AzureOpenAI client<br/>deployment gpt-5.4"]
    E --> I{"models['synth']?"}
    I -->|não - caso atual| J["get_synth_provider()<br/>ollama qwen3:14b ❌"]
    E --> K["_provider_for(phase_id)<br/>override por fase, cache por spec"]
```

Três níveis de override, todos fail-soft (spec inválido cai no default e só loga):

1. **`models["geral"]`** — troca o provider de todas as fases e do orquestrador.
2. **`models["synth"]`** — troca só a estruturação do entregável.
3. **`models["<phase_id>"]`** — override por fase, com cache de client por spec
   (`runner.py:575-587`). **Este é o gancho que a §9/P9 usa.**

### 7.3 Inventário completo das chamadas — receita `ideation-workshop-v3`

Time `Inovação v3`: 5 membros (`researcher`, `strategist`, `provocateur`, `executor`, `critic`)
+ `synthesizer` declarado no topo do manifesto + `quality_gate.enabled: true`.

| Fase | `primitive` | Participantes | Spawns | Consolidação | Calls |
|---|---|---|---:|---:|---:|
| 0 | `frame-challenge` | — (só orquestrador) | 0 | 1 | **1** |
| 1 | `parallel-inquiry` · gate `framing` | researcher, strategist | 2 | 1 | **3** |
| 2 | `parallel-diverge` | **all** (5) | 5 | 1 | **6** |
| 3 | `converge-cluster` | synthesizer¹ | 1 | 1 | **2** |
| 4 | `anonymous-peer-review` | **all** (5) | 5 | 1 | **6** |
| 5 | `converge-decision-matrix` · gate `winner` | strategist | 1 | 1 | **2** |
| 6 | `parallel-inquiry` | executor, strategist | 2 | 1 | **3** |
| 7 | `synthesis` | — (só orquestrador) | 0 | 1 | **1** |
| | | **total fases** | **16** | **8** | **24** |
| — | quality-gate `independent-check` | verificador (synth provider) | — | 1 | **1** ❌ |
| — | estruturação do entregável | 5 fragmentos × até 2 tentativas | — | 5–10 | **5–10** ❌ |

¹ `synthesizer` não é membro, é campo de topo do manifesto; `_resolve_members` não o acha e o
código o *binda sob demanda* (`runner.py:387-394`) — daí `contributors: ["Analisador de Padrões"]`.

**Validação contra a sessão real `ae31eb3e525e`:** `panel_total = 16` ✅ (bate com os 16 spawns),
`panel_ok = 16` ✅ (nenhuma lente caiu), 8 artefatos ✅, todos com `phase_ok = true` ✅.

### 7.4 Modelo de latência — e por que ele reproduz a medição

Com `MAX_WORKERS=1`, `_spawn` usa `ThreadPoolExecutor(max_workers=1)`, então **os spawns de uma
fase são sequenciais** e a latência da fase é a *soma*, não o *máximo*:

```
latência da sessão ≈ Σ_fases (n_spawns + 1) × t_call = 24 × t_call
```

Medido: `created 01:17:33Z` → `meta.timestamp 01:29Z` ≈ **687 s**. Logo `t_call ≈ 28,6 s`.

> Precisão: `meta.timestamp` é gravado com `%H:%M` (truncado no minuto), então o wall clock real
> está entre **687 s e 746 s** e `t_call` entre **28,6 s e 31,1 s**. As projeções da §9 usam o
> limite inferior — são conservadoras.

Aplicando de volta:

| Fase | Calls | Latência estimada |
|---|---:|---:|
| 0 frame-challenge | 1 | 29 s |
| 1 parallel-inquiry | 3 | 86 s |
| 2 parallel-diverge | 6 | **172 s** |
| 3 converge-cluster | 2 | 57 s |
| 4 anonymous-peer-review | 6 | **172 s** |
| 5 converge-decision-matrix | 2 | 57 s |
| 6 parallel-inquiry | 3 | 86 s |
| 7 synthesis | 1 | 29 s |
| **total** | **24** | **≈ 687 s = 11 min 27 s** ✅ |

As fases 2 e 4 (5 spawns cada) concentram **50% do wall clock** — e são justamente as
paralelizáveis por construção (lentes independentes, nenhuma vê a saída da outra).

### 7.5 Anatomia dos prompts

Há **quatro** formatos de prompt distintos no motor:

**a) Spawn de agente** (`runner.py:429-464`) — 16 das 24 chamadas:

```
system = persona do agente (markdown de library/agents/{slug}.md)
       + "Contexto do domínio desta sessão:" (squad.context)
       + 5 regras fixas de qualidade (concretude, proibição de platitude,
         "fique 100% na sua lente", profundidade > brevidade, sem travessão)

user   = 'Desafio: "{challenge}".'                      ← estável na sessão
       + dossiê do agente (cap 2500/arquivo, 6000 total) ← estável por agente
       + 'Registros das fases anteriores:' + _cap_context(prior)  ← CRESCE por fase
       + 'Sua tarefa nesta fase ({phase.name}): {task}'  ← varia por fase
```

**b) Consolidação do orquestrador** (`runner.py:540-560`) — 6 chamadas:

```
system = _ORCH_SYSTEM (título do facilitador, idioma, "sintetize sem amaciar")
       + squad.context + squad.posture (posturas sempre-ativas do manifesto)
user   = "Fase: {name}." + orientação de condução (tasks.orchestrator ou _auto)
       + "PRESERVE A AUTORIA: mantenha os cabeçalhos '### Nome (papel)' …"
       + contribuições, cada uma capada em 2800 chars, total capado em 12000
```

A cláusula de autoria não é decorativa: o comentário do código registra que, sem ela, a
consolidação **descartava ou inventava** nomes de especialista e a matriz de impacto downstream
saía com atribuição errada.

**c) Frame/síntese** (`runner.py:355-377`) — 2 chamadas, orquestrador puro sobre o `prior`.

**d) Estruturação do entregável** (`deliverable.py:396-422`) — JSON por fragmento, com
`_SECTION_HINTS` por chave e *prior focado* (`_focused_prior`, ver §7.7).

### 7.6 Crescimento e truncagem do contexto

O `prior` é **append-only** (`runner.py:254`): cada fase concatena `## {nome}\n{texto}` ao
acumulado. Na sessão real ele termina com **84 662 chars** (≈ 24 k tokens) somando os 8 artefatos.

Duas truncagens diferentes protegem as chamadas:

```python
# runner.py — para as fases (calibrado para o limite de REQUEST do Groq free tier)
_cap_context(text) = cap(2800 por seção "## fase") → cap(12000 total)

# deliverable.py — para a síntese (calibrado para a janela de 8192 tokens do qwen local)
_cap_prior(text)   = cap(5000 por seção) → cap(24000 total)
```

Detalhe importante e favorável: **`_cap` trunca pelo fim da string, preservando o início**
(`runner.py:51-56`). O prefixo do prompt permanece byte-estável entre fases para um mesmo agente
— o que é exatamente o que qualquer mecanismo de prompt caching por prefixo precisa (§9, P4).

Estimativa de input por chamada no pior caso (fase 6+):
`system (~1,5–2 k tokens) + challenge (~0,15 k) + dossiê (até ~1,7 k) + prior (até ~3,4 k) ≈ 5–7 k tokens`.
Vezes 24 chamadas ≈ **120–170 k tokens de input por sessão**, contra ~24 k tokens de output
consolidado. **O input domina o custo em ~5:1.**

### 7.7 Roteamento de reasoning model — onde está o risco (F3)

`OpenAICompatProvider._create_kwargs` (`provider.py:257-273`):

```python
if self.is_reasoning():          # is_reasoning_model("gpt-5.4") → startswith("gpt-5") → True
    kwargs["max_completion_tokens"] = maxt      # 3500
else:
    kwargs["temperature"] = temp
    kwargs["max_tokens"] = maxt
```

Portanto, em produção hoje, **cada uma das 24 chamadas envia**:

```json
{ "model": "gpt-5.4", "messages": [...], "max_completion_tokens": 3500, "stream": true }
```

Sem `temperature` (correto — a família gpt-5 rejeita com 400) e **sem `reasoning_effort`**.

O problema: em reasoning models, `max_completion_tokens` é o orçamento **combinado** de tokens de
raciocínio + tokens visíveis. Com o effort no default do serviço, o raciocínio pode consumir a
maior parte dos 3500 e devolver conteúdo visível truncado — ou vazio. Os artefatos da sessão real
(2 985 a 14 665 chars) mostram que isso **não** está ocorrendo de forma sistemática hoje, mas a
margem é apertada e não há guarda: uma fase que estoure o orçamento no raciocínio volta curta e
o motor a aceita como válida (`phase_ok=True`), porque o fail-soft só detecta *exceção*, não
*saída degradada*.

E o lever existe, mas está cabeado só para o Ollama (`provider.py:248-255`, `_make_provider:596`):

```python
reasoning_effort=config.OLLAMA_REASONING_EFFORT if provider == "ollama" else ""
```

O comentário de `config.py:155-159` registra o ganho medido desse mesmo lever no Ollama:
**312 s → 75 s, com mais conteúdo útil**. No Azure ele nunca é acionado.

**Fragilidade adjacente:** `is_reasoning_model()` inspeciona o **nome do deployment**, não o
modelo base. Funciona porque o deployment se chama `gpt-5.4`. Se alguém criar o deployment como
`aira-chat`, a função retorna `False`, o código passa `temperature=0.8` + `max_tokens` e **toda
chamada falha com 400** — em produção, sem teste que pegue isso.

### 7.8 O caminho de streaming

Como `_run_session` passa `on_token`, `_token_delta()` devolve um callable e o provider entra no
ramo streaming (`provider.py:289-302`):

```python
stream = client.chat.completions.create(**kwargs, stream=True)
for chunk in stream:
    reasoning = delta.reasoning_content or delta.reasoning   # deepseek-like
    if reasoning: on_delta("reasoning", reasoning)
    if content:   parser.feed(content)                       # _ThinkStream separa <think>…</think>
return _sanitize("".join(parser.raw))                        # garantia sobre o ACUMULADO
```

`_ThinkStream` é um parser incremental que segura uma "cauda" para lidar com a tag `<think>`
partida entre chunks (`_hold`, `provider.py:194-201`) — separa raciocínio de resposta para o
display estilo DeepSeek. Com `gpt-5.4` via Azure o campo de raciocínio não é exposto, então na
prática todos os deltas chegam como `kind: "content"`.

O texto final passa por `_sanitize` = `_strip_think` → `_strip_doc_fence` → `_clean_dash`. O
`_clean_dash` é o *chokepoint* de tom de voz Aira: **todo** output do motor (fases, consolidação,
chat) perde o travessão longo. A garantia é aplicada sobre o acumulado, não sobre fragmentos —
correto, porque um travessão partido entre chunks passaria por um filtro por fragmento.

**Cada delta gera um `broker.publish` → `Queue.put` → `json.dumps` → frame SSE.** Para ~84 k chars
de saída, são milhares de frames por sessão (§9, P6).

### 7.9 A etapa final: quality-gate + entregável — e por que está quebrada (F1)

```mermaid
sequenceDiagram
    autonumber
    participant R as CrewRunner.run
    participant V as verification.verify_deliverable
    participant D as deliverable.build_deliverable
    participant S as synth_provider<br/>(ollama qwen3:14b)
    participant J as Jinja2

    Note over R: 8 fases concluídas · prior = 84.662 chars

    R->>V: quality_gate.enabled = true<br/>rubrica readout-workshop
    V->>S: structured(VerdictPayload)<br/>6 tentativas + sleep(1) + fallback
    S--xV: ❌ Connection refused<br/>localhost:11434
    V-->>R: Verdict(ok=false, veredito="não disponível")

    R->>D: build_deliverable(verification=…)
    Note over D: 5 fragmentos: sintese, decisao,<br/>bastidores, plano, escalares<br/>ThreadPoolExecutor(max_workers=4)
    par 5 fragmentos em paralelo
        D->>S: complete(_SYNTH_SYSTEM, prompt JSON)
        S--xD: ❌ Connection refused
        D->>S: retry (_SYNTH_RETRIES=1)
        S--xD: ❌ Connection refused
    end
    Note over D: structured = 0 → synth_failed = true
    D->>D: _skeleton(example) → _coerce → _normalize<br/>19 folhas viram "não disponível"
    D->>J: render(readout-ideation-workshop.html)
    J-->>D: HTML 19.186 chars · 17× "não disponível"
    D-->>R: Deliverable(degraded=true, panel_ok=16/16)
    R->>R: publish ended{status:"done", degraded:true, …}
```

**A prova medida na sessão `ae31eb3e525e`:**

```
folhas do entregável        : 45
"não disponível"            : 19   ← todo campo de origem LLM
listas vazias               : 10   ← ranking, matriz, critérios, ideias por participante…
preenchidas                 : 16   ← APENAS meta.* (derivado em Python) + verificacao.ok
verificacao                 : {"veredito":"não disponível","dimensoes":[],"itens":[],"ok":false}
HTML exportado              : 17 ocorrências de "não disponível"
degraded                    : true  (com panel_ok == panel_total == 16)
```

A assinatura é inequívoca: `degraded=true` **com o painel completo** e todas as fases `phase_ok=true`
só pode vir de `synth_failed` (`deliverable.py:588-589`) — isto é, `structured == 0`, **todos os 5
fragmentos falharam**.

E a causa é de configuração, não de código: `get_synth_provider()` cai no default
`ollama` @ `SYNTH_BASE_URL = OLLAMA_BASE_URL = http://localhost:11434/v1`, que no container
Fargate não tem ninguém escutando. O secret não define `CREW_SYNTH_PROVIDER`.

**O custo real disso:** o usuário espera 11 minutos, paga 24 chamadas de `gpt-5.4`, os 8 artefatos
markdown ficam perfeitos no banco — e o **entregável, que é o produto final da sessão, sai vazio**.
O fail-soft funcionou como projetado (nada quebrou, o `ended` chegou com `degraded=true`), mas
degradou 100% do valor entregue.

> Nota de robustez adjacente: `deliverable.py` **não** usa o `provider.structured()` tipado que
> existe em `llm/provider.py` — reimplementa extração de JSON (`_extract_json`, `_loads_lenient`,
> `_coerce`). Com um provider Azure suportando `response_format` strict / Responses API, essa
> camada de tolerância deixa de ser necessária para o caminho principal.

---

## 8. Diagrama de sequência completo

### 8.1 Fluxo ponta a ponta

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuário
    participant FE as apps/web<br/>squad-engine.ts
    participant ALB as ALB
    participant GW as api-gateway
    participant API as api-ai-squad<br/>(event loop)
    participant W as Worker<br/>(thread daemon)
    participant BR as Broker<br/>(in-process)
    participant PG as RDS Postgres<br/>schema crew
    participant RD as Redis
    participant AZ as Azure OpenAI<br/>gpt-5.4

    rect rgb(238,244,255)
    Note over U,PG: FASE A — criação da sessão
    U->>FE: envia o desafio
    FE->>GW: POST /api/squad/sessions (Bearer)
    GW->>GW: valida JWT
    GW->>API: POST /squad/sessions
    API->>API: loader.load_squad("innovation-crew-v3")
    API->>PG: find_alive_by_client_key (idempotência)
    API->>API: _session_gate.try_acquire()<br/>cheio → 429
    API->>PG: INSERT session (sid = uuid4().hex[:12])
    API->>W: Thread(_run_session, daemon=True).start()
    API-->>FE: 201 {session_id:"ae31eb3e525e", status:"running"}
    end

    rect rgb(240,255,240)
    Note over U,RD: FASE B — handshake do SSE (2 passos)
    FE->>GW: POST /api/squad/sessions/{sid}/stream/ticket (Bearer)
    GW->>GW: valida JWT — path NÃO é isento
    GW->>API: POST /squad/sessions/{sid}/stream/ticket
    API->>PG: get_session(sid) — 404 se não existe
    API->>API: jwt.encode({sid, jti, iat, exp = iat+60}, HS256)
    API-->>FE: {ticket:"eyJ…", expires_in:60}

    FE->>ALB: new EventSource(GET /api/squad/…/stream?ticket=…)
    ALB->>GW: /api/*
    GW->>GW: isPublicPath — regex do path exato de stream → ISENTO
    GW->>API: GET /squad/sessions/{sid}/stream?ticket=…
    API->>API: jwt.decode (assinatura + exp) · claims.sid == route.sid
    API->>RD: SET sse_ticket_used:{jti} NX EX 65
    RD-->>API: OK (1º uso) — falha → 401 · RedisError → fail-open
    API->>BR: subscribe(sid) ANTES de ler o banco
    API->>PG: get_session(sid) — catch-up
    API-->>FE: event: phase (replay das fases já persistidas)
    Note over API,FE: status done/error → emite ended e ENCERRA<br/>status awaiting → emite gate e SEGUE aberto
    end

    rect rgb(255,250,235)
    Note over W,AZ: FASE C — pipeline (8 fases · 24 chamadas · serializado)
    loop para cada fase da receita ideation-workshop-v3
        loop para cada participante (ThreadPoolExecutor max_workers=1)
            W->>AZ: chat.completions.create(stream=true)<br/>max_completion_tokens=3500, sem temperature
            AZ-->>W: deltas de conteúdo
            W->>BR: publish token{phase_id, kind, delta}
            BR-->>FE: event: token (por delta)
        end
        W->>AZ: consolidação do orquestrador<br/>"PRESERVE A AUTORIA"
        AZ-->>W: markdown do artefato
        W->>PG: db_call(add_artifact) — asyncio.shield
        W->>BR: publish phase{PhaseArtifact}
        BR-->>FE: event: phase
        alt fase tem gate E store.get_hitl(sid) = true
            W->>PG: set_gate + set_status("awaiting")
            W->>BR: publish gate{kind, phase_id}
            BR-->>FE: event: gate
            Note over W: worker RETORNA · libera a vaga<br/>POST /approve relança em resume=True
        end
        W->>W: prior += "## {nome}\n{texto}"
    end
    end

    rect rgb(255,240,240)
    Note over W,FE: FASE D — quality-gate + entregável (QUEBRADO hoje — F1)
    W->>W: _quality_verdict → synth_provider = ollama@localhost:11434
    Note over W: ❌ Connection refused → Verdict(ok=false)
    W->>W: build_deliverable — 5 fragmentos em paralelo (max_workers=4)
    Note over W: ❌ todos falham → synth_failed=true<br/>19 folhas → "não disponível"
    W->>PG: set_readout + set_deliverable + set_status("done")
    W->>BR: publish ended{status:"done", degraded:true, data:{…}}
    BR-->>FE: event: ended
    FE->>FE: es.close()
    W->>W: finally — _session_gate.release()
    end

    rect rgb(245,245,245)
    Note over API,FE: Caminhos alternativos do gerador SSE
    alt 1 s sem evento na fila
        API->>PG: watchdog — get_session(sid)
        alt status já é done/error
            API-->>FE: event: ended (sintetizado do store)
        else
            API-->>FE: ": keepalive" (mantém o bodyTimeout de 120 s do gateway)
        end
    end
    Note over API: finally → broker.unsubscribe(sid, q)
    end
```

### 8.2 Zoom numa fase de fan-out (fase 2, `parallel-diverge`)

Onde está metade do wall clock — e onde está o ganho da §9/P1:

```mermaid
sequenceDiagram
    autonumber
    participant W as _run_phase
    participant EX as ThreadPoolExecutor<br/>max_workers = CREW_MAX_WORKERS
    participant A1 as Pesquisador de Design
    participant A2 as Estrategista de Negócio
    participant A3 as Catalisador Criativo
    participant A4 as Especialista de Viabilidade
    participant A5 as Avaliador Crítico
    participant O as Orquestrador<br/>(Facilitador)
    participant AZ as Azure gpt-5.4

    Note over W,EX: HOJE — max_workers=1 → soma das latências ≈ 172 s
    W->>EX: map(one, 5 membros)
    EX->>A1: system=persona+regras · user=desafio+dossiê+prior+tarefa
    A1->>AZ: complete(stream=true)
    AZ-->>A1: ~28,6 s
    EX->>A2: (só começa quando A1 termina)
    A2->>AZ: complete
    AZ-->>A2: ~28,6 s
    EX->>A3: …
    EX->>A4: …
    EX->>A5: …
    Note over EX: 5 × 28,6 s ≈ 143 s

    W->>O: _consolidate(5 contribuições)<br/>cada uma capada em 2800 chars, total 12000
    O->>AZ: complete
    AZ-->>O: ~28,6 s → PhaseArtifact (14.665 chars)
    Note over W,AZ: total da fase ≈ 172 s

    rect rgb(235,255,235)
    Note over EX,AZ: PROPOSTO — max_workers=5 → máximo, não soma
    Note over EX: as 5 lentes são independentes<br/>(nenhuma vê a saída da outra)
    Note over EX: 1 × ~30-40 s + consolidação ≈ 60-70 s<br/>economia ≈ 100-110 s NESTA fase
    end
```

Cada lente recebe **o mesmo `prior`** e não vê a saída das outras (`_spawn` mapeia sobre
`selected` de forma independente e só o orquestrador junta). A serialização é imposta apenas por
`MAX_WORKERS=1`, não pela receita.

---

## 9. Sugestões de melhoria de performance das chamadas a LLM

Priorizadas por (impacto medido ÷ custo de implementação). As estimativas usam a baseline aferida
de `t_call ≈ 28,6 s` e 24 chamadas.

### 🥇 P1 — Paralelizar os spawns por fase (`CREW_MAX_WORKERS`)

**Onde:** `config.py:136` · `runner.py:463` · secret `dev/aira/app`
**Mudança:** definir `CREW_MAX_WORKERS=4` no secret. **Zero linha de código.**

> \* O valor adotado é **4** (decisão de 2026-07-25). O ganho modelado abaixo foi calculado
> para **5**, a largura da maior fase do `innovation-crew-v3`: com 4, uma fase de 5 lentes
> custa duas levas em vez de uma, então o ganho real é um pouco menor que o −36% da tabela.

O default `1` está documentado como calibrado para "o free tier do Groq (~8000 TPM)". **O ambiente
não usa Groq há tempo** — usa Azure OpenAI com deployment dedicado. O teto que justificava a
serialização não existe mais.

Caminho crítico com fan-out paralelo (a fase passa a custar `max`, não `Σ`):

| Fase | Calls hoje | Latência hoje | Calls no caminho crítico | Latência projetada |
|---|---:|---:|---:|---:|
| 0 | 1 | 29 s | 1 | 29 s |
| 1 | 3 | 86 s | 2 | ~65 s |
| 2 | 6 | **172 s** | 2 | **~70 s** |
| 3 | 2 | 57 s | 2 | 57 s |
| 4 | 6 | **172 s** | 2 | **~70 s** |
| 5 | 2 | 57 s | 2 | 57 s |
| 6 | 3 | 86 s | 2 | ~65 s |
| 7 | 1 | 29 s | 1 | 29 s |
| **total** | 24 | **687 s** | 14 | **≈ 440 s** |

**Ganho: ~4 min (≈ 36%), de 11 min 27 s para ~7 min 20 s.** A projeção usa 35 s (não 28,6 s) para
as chamadas paralelas, assumindo que o mais lento de 5 concorrentes é ~20% pior que a média.

**Riscos e mitigações:**
- *Rate limit do Azure*: 5 chamadas concorrentes × ~7 k tokens de input. Verificar TPM/RPM do
  deployment antes; `LLM_MAX_RETRIES=6` já respeita `retry-after`. Subir gradual: 2 → 3 → 5.
- *Intercalação do feed de tokens*: já é comportamento conhecido e declarado best-effort
  (`runner.py:180-183`). O front carimba `phase_id` em cada token, então a UI pode agrupar por
  fase em vez de assumir sequencialidade.
- Cada spawn ocupa uma thread; com `MAX_CONCURRENT_SESSIONS=4` o pior caso é 20 threads +
  chamadas HTTP. Cabe em 1 vCPU / 2 GB (o trabalho é I/O-bound).

### 🥇 P2 — Consertar o provider de síntese (elimina retries mortos e devolve o entregável)

**Onde:** secret `dev/aira/app` · `config.py:166-171`
**Mudança:** `CREW_SYNTH_PROVIDER=azure` + `CREW_SYNTH_MODEL=gpt-5.4`.

Primariamente é correção (F1), mas tem componente de performance: hoje o pipeline gasta
**~10–20 s** em falhas de conexão inúteis — 5 fragmentos × 2 tentativas × (1 + 2 retries do SDK)
para a estruturação, mais 6 tentativas com `time.sleep(1)` entre elas na verificação
(`provider.py:358-363`), mais uma tentativa de fallback. Tudo para `localhost:11434`.

Ao apontar para o Azure, dois caps deixam de fazer sentido e devem subir (foram dimensionados para
a janela de 8192 tokens do qwen local):

```
CREW_SYNTH_PRIOR_MAX_CHARS         = 24000  → pode ir a 84000+ (prior completo)
CREW_SYNTH_PRIOR_SECTION_MAX_CHARS =  5000  → pode ir a 20000
CREW_SYNTH_MAX_TOKENS              =  4000  → revisar (é reasoning model, ver P3)
```

Bônus: com Azure, `verify_deliverable` passa pelo `structured()` rico
(`_is_responses_api_model("gpt-5.4")` → `True` → `client.responses.parse` com
`reasoning={"effort":"low"}`), que é mais rápido e mais confiável que o parse tolerante de texto.

**Alternativa se houver requisito de manter LLM local:** subir um sidecar Ollama na task
definition. Custo alto (modelo de 14B em Fargate sem GPU é inviável na prática) — **não recomendado**.

### 🥈 P3 — Orçamento de tokens e `reasoning_effort` explícitos no Azure

**Onde:** `provider.py:248-255`, `provider.py:526-535` · `config.py:122`
**Mudança:** pequena, no código + secret.

Duas ações:

1. **Passar `reasoning_effort` para o Azure**, hoje cabeado só para Ollama:

```python
# provider.py, _make_provider, ramo azure — HOJE não passa reasoning_effort
return OpenAICompatProvider(
    _azure_client(timeout=config.LLM_TIMEOUT),
    config.AZURE_OPENAI_MODEL, config.LLM_TEMPERATURE, config.LLM_MAX_TOKENS,
    reasoning_effort=config.AZURE_REASONING_EFFORT,   # ← nova env, ex.: "low"
)
```

O `_extra` já traduz isso em `extra_body={"reasoning_effort": …}` e já respeita "vazio = não
manda o campo", preservando o comportamento atual como default.

2. **Separar o orçamento visível do orçamento de raciocínio**: `CREW_LLM_MAX_TOKENS=3500` é o
   `max_completion_tokens` **combinado**. Com effort explícito `low` e o teto em ~8000, a saída
   visível deixa de competir com o raciocínio.

**Ganho esperado:** o próprio código registra o efeito desse lever no provider análogo —
`config.py:155-159`: **312 s → 75 s com MAIS conteúdo** ao desligar o thinking no Ollama. No Azure
o ganho será menor (o raciocínio da família gpt-5 é mais eficiente), mas é a **única alavanca que
reduz `t_call` em si** — todas as outras reduzem o *número* de chamadas ou as paralelizam.

**Faça junto:** trocar `is_reasoning_model(deployment_name)` por uma env explícita
(`CREW_AZURE_IS_REASONING=true`) ou por consulta ao modelo base. Hoje a detecção só funciona porque
o deployment se chama `gpt-5.4`; renomeá-lo quebra todas as chamadas com 400 (§7.7).

### 🥈 P4 — Preservar a estabilidade do prefixo para prompt caching

**Onde:** `runner.py:429-448` (layout do prompt de spawn)
**Mudança:** nenhuma imediata — é uma **restrição a documentar e não violar**.

O layout atual já é o ideal para cache por prefixo:

```
[ system: persona + contexto do domínio + regras ]  ← idêntico em todas as fases do agente
[ 'Desafio: "…"'                                 ]  ← idêntico na sessão
[ dossiê do agente                               ]  ← idêntico na sessão
[ Registros das fases anteriores (prior)         ]  ← cresce, sempre APENDANDO no fim
[ Sua tarefa nesta fase                          ]  ← varia
```

E `_cap` trunca **pelo fim**, preservando o início — então o prefixo não se desloca quando o prior
cresce. Para um agente que participa de 3 fases, o bloco estável (~2–4 k tokens de system + desafio
+ dossiê) é repetido 3 vezes e é candidato natural a cache.

**Ações concretas:**
- Nunca injetar timestamp, contador de fase ou ordem variável **antes** do prior.
- Ao adicionar campos, apendar no fim do `user`, jamais no início.
- Adicionar um teste de regressão que afirme que o prefixo até `"Registros das fases anteriores:"`
  é byte-idêntico entre duas fases do mesmo agente.

> ⚠️ **A confirmar:** os detalhes de prompt caching do Azure OpenAI para `api-version
> 2025-03-01-preview` (limite mínimo de tokens do prefixo, desconto aplicado, se há `prompt_cache_key`)
> **não foram verificados** nesta apuração — não tive acesso à documentação do provider. O ganho
> potencial (menor TTFT + desconto no input, que domina o custo em ~5:1 conforme §7.6) justifica
> confirmar na doc oficial antes de prometer número.

### 🥉 P5 — Não consolidar uma única contribuição

**Onde:** `runner.py:403-416`
**Mudança:** ~5 linhas.

Nas fases 3 (`converge-cluster`) e 5 (`converge-decision-matrix`) há **exatamente 1 spawn**, e o
motor gasta uma chamada completa do orquestrador (~29 s) para "consolidar" **uma** contribuição.
Isso não é síntese: é uma reescrita que custa uma chamada e **arrisca perder informação** — a fase
5 produz a matriz de decisão numérica, exatamente o conteúdo que uma paráfrase degrada.

```python
contribs = self._spawn(...)
if not contribs:
    return None
if len(contribs) == 1 and contribs[0].ok:
    # 1 lente = nada a consolidar. Preserva o cabeçalho de autoria que o
    # downstream (_SECTION_HINTS, matriz de impacto) exige.
    c = contribs[0]
    text, cons_ok = f"### {c.agent_name} ({c.role})\n{c.text}", True
else:
    text, cons_ok = self._consolidate(squad, phase, contribs)
```

**Ganho: 2 chamadas (~57 s, ≈ 8% do wall clock atual) + menos perda de fidelidade numérica.**
Cuidado: manter o cabeçalho `### Nome (papel)`, porque a estruturação do entregável depende dele
para atribuir autoria (`_consolidate` exige isso explicitamente no prompt).

### 🥉 P6 — Coalescer os frames de `token`

**Onde:** `routes/sessions.py:123-128` (`on_token`) · `events.py:31-36`
**Mudança:** pequena, no `on_token`.

Cada delta do LLM gera `Queue.put` → `json.dumps` → um frame SSE. Para ~84 k chars de saída são
**milhares de frames por sessão**, cada um com overhead de serialização no backend e um
`JSON.parse` + re-render no React.

Bufferizar por tempo/tamanho (ex.: flush a cada 80 ms ou 200 chars, com flush forçado na troca de
fase) reduz a contagem de frames em 1–2 ordens de magnitude sem prejuízo perceptível — a UI de
token ao vivo é sinal de progresso, não conteúdo canônico (o `phase` traz o texto final).

Não reduz o tempo das chamadas a LLM, mas reduz CPU do container (que compete com as 5 threads de
spawn do P1) e o jank na UI.

### 🥉 P7 — Prior focado nos spawns (a técnica já existe no repo)

**Onde:** `runner.py:446` · reusar `deliverable.py:469-490` (`_SECTION_SOURCES` / `_focused_prior`)
**Mudança:** média — exige um mapa `primitive → primitivas que a alimentam` na receita.

Hoje **todo** spawn recebe o `prior` inteiro, capado em 12 000 chars. Mas uma fase raramente
precisa de todas as anteriores: `anonymous-peer-review` precisa das ideias (`parallel-diverge`,
`converge-cluster`), não do enquadramento; `converge-decision-matrix` precisa dos critérios
(fase 1) e dos clusters (fase 3).

O padrão já está implementado e **validado empiricamente** no entregável — o comentário de
`deliverable.py:464-468` registra que mandar só as fases relevantes fez o modelo local "preencher a
matriz inteira, enquanto com o prior cheio só pontuava a vencedora". Ou seja: **menos contexto deu
melhor resultado**, além de mais barato.

**Ganho:** redução de 40–60% no input de spawn. Como o input domina o custo em ~5:1 e o TTFT
cresce com o input, o efeito é em custo **e** latência. ⚠️ Precisa medição: o ganho de latência por
token de input não foi aferido neste ambiente.

### 🥉 P8 — Não pollar o banco a cada segundo por stream

**Onde:** `routes/sessions.py:386-411`
**Mudança:** ~3 linhas.

O watchdog relê a sessão no Postgres a **cada** timeout de 1 s. Com 4 sessões simultâneas são 4
queries/s contínuas contra um pool de `pool_size=5, max_overflow=10`, e cada uma passa pela ponte
`db_call` (marshalling para o event loop + bloqueio de uma thread da threadpool).

```python
idle = 0
while True:
    try:
        ev = q.get(timeout=1.0)
    except Empty:
        idle += 1
        if idle % 10 == 0:          # checa o store a cada ~10 s, não a cada 1 s
            s2 = db.db_call(store.get_session(sid))
            ...
        yield ": keepalive\n\n"     # keepalive SEGUE em 1 s (§3.2 — não mexer!)
        continue
    idle = 0
```

**Crítico:** o `yield` do keepalive precisa continuar a cada 1 s. Só a *query* é que passa a ser
esparsa. Confundir os dois quebra o stream no `bodyTimeout` de 120 s do gateway.

### 🥉 P9 — Tiering de modelo por fase (o gancho já existe)

**Onde:** `runner.py:575-587` (`_provider_for`) · `CreateSession.models`
**Mudança:** média — expor no manifesto/receita, não só no body do POST.

O motor já aceita `models["<phase_id>"] = "provider:model"` com cache de client por spec. Hoje só
a UI usa, e só com dois botões (`geral` e `synth`).

Nem toda chamada precisa do modelo mais forte:

| Fase | Natureza | Modelo sugerido |
|---|---|---|
| 0 `frame-challenge` | reescrita estruturada do desafio | tier rápido |
| 2 `parallel-diverge` | geração criativa — **o valor da sessão** | tier forte |
| 3 `converge-cluster` | agrupamento temático, quase mecânico | tier rápido |
| 4 `anonymous-peer-review` | crítica afiada | tier forte |
| 5 `converge-decision-matrix` | raciocínio numérico | tier forte |
| 7 `synthesis` | consolidação | tier forte |
| consolidações de fase | fidelidade + preservação de autoria | tier médio |

Como o Azure expõe *deployments* (não modelos), isso exige um segundo deployment (ex.: um tier
mini) e um mapa default na receita. **Ganho:** latência das fases mecânicas e custo; o valor cai
principalmente no custo por sessão.

### 🥉 P10 — Deadline de sessão e teto de retry

**Onde:** `config.py:126,131` · `runner.py`

`LLM_MAX_RETRIES=6` × `LLM_TIMEOUT=120 s` = **uma única chamada pode consumir 12 minutos** antes de
desistir, e não existe deadline de sessão. Uma sessão pode, no papel, ficar horas em `running`
enquanto o front vê keepalive.

Sugestões: orçamento de tempo por sessão (ex.: `CREW_SESSION_DEADLINE=1800`), verificado entre
fases; e reduzir os retries agora que não há mais o 429 crônico do Groq free tier (`2` cobre blip
transiente). Ambos são guard rails, não ganho de throughput — mas transformam uma cauda invisível
em erro explícito.

### Resumo do impacto projetado

| # | Ação | Tipo | Ganho de wall clock | Confiança |
|---|---|---|---|---|
| P1 | `CREW_MAX_WORKERS=4` | config | **−4 min (−36%)** \* | Alta — modelo validado contra medição |
| P2 | `CREW_SYNTH_PROVIDER=azure` | config | −10 a 20 s + **destrava o entregável** | Alta — causa confirmada |
| P3 | `reasoning_effort` + orçamento | código + config | reduz `t_call` (magnitude a medir) | Média — análogo medido no Ollama |
| P5 | não consolidar 1 contribuição | código (~5 linhas) | **−57 s (−8%)** | Alta |
| P8 | watchdog a cada 10 s | código (~3 linhas) | 0 (reduz carga no PG/pool) | Alta |
| P7 | prior focado nos spawns | código (médio) | −40 a 60% de input | Média — precisa medição |
| P4 | estabilidade de prefixo/caching | disciplina | TTFT + custo de input | **A confirmar** na doc do Azure |
| P6 | coalescer tokens | código (pequeno) | 0 (reduz CPU e jank) | Alta |
| P9 | tiering por fase | config + receita | custo > latência | Média |
| P10 | deadline + menos retries | config | 0 (guard rail) | Alta |

**Só com P1 + P2 + P5 — duas envs no secret e ~5 linhas de código — a sessão vai de 11 min 27 s
para ~6 min 20 s (−45%) e o entregável passa a sair preenchido.**

---

## 10. Achados fora de performance

| # | Achado | Severidade | Onde |
|---|---|---|---|
| F1 | Entregável e quality-gate 100% vazios (synth provider inexistente) | 🔴 Crítica | §7.9 · P2 |
| F2 | `/squad/*` aberto na internet sem auth pelo ALB; `POST /squad/sessions` gasta LLM sem autenticação | 🔴 Crítica | §5.5 |
| F2b | Sem verificação de dono: qualquer autenticado minta ticket de qualquer `sid`; `GET /squad/sessions` lista tudo | 🔴 Crítica | §5.4 |
| F3 | `max_completion_tokens=3500` combinado com raciocínio; `reasoning_effort` nunca enviado ao Azure | 🟠 Alta | §7.7 · P3 |
| F4 | `is_reasoning_model()` decide pelo **nome do deployment**; renomear o deployment quebra 100% das chamadas com 400 | 🟠 Alta | §7.7 |
| F5 | 401 do gateway responde `{"code":"INTERNAL_ERROR"}` | 🟡 Média | §5.3 |
| F6 | Broker in-process + gate + `reconcile_interrupted` sem filtro de instância ⇒ **não escala além de 1 task** | 🟡 Média (latente) | §6.1 |
| F7 | `keepalive` de 1 s é o que segura o `bodyTimeout` de 120 s do gateway — acoplamento não documentado no gateway | 🟡 Média | §3.2 · P8 |
| F8 | Worker `daemon=True`: deploy no meio de uma sessão de 11 min a perde, sem retomada | 🟡 Média | §6.2 |
| F9 | Fase pode voltar curta/truncada e ainda ser aceita com `phase_ok=True` (fail-soft só detecta exceção, não degradação de saída) | 🟡 Média | §7.7 |
| F10 | CORS `allow_origins=["*"]` no app; comentado como "lab local", vale em dev | 🟡 Média | `main.py:57-62` |

---

## 11. Referência rápida de arquivos

| Arquivo | Papel nesta rota |
|---|---|
| `apps/api-ai-squad/src/routes/sessions.py` | `POST /sessions`, `POST /stream/ticket`, **`GET /stream`** (gerador SSE), worker `_run_session`, `_ConcurrencyGate` |
| `apps/api-ai-squad/src/stream_ticket.py` | mint/validate do ticket JWT HS256 + uso único no Redis |
| `apps/api-ai-squad/src/events.py` | `Broker` in-process (`dict[sid, list[Queue]]`) |
| `apps/api-ai-squad/src/db.py` | ponte `db_call` (`run_coroutine_threadsafe`), `read`/`write` com `asyncio.shield` |
| `apps/api-ai-squad/src/engine/runner.py` | pipeline de fases, `_spawn`, `_consolidate`, `_provider_for`, gates HITL |
| `apps/api-ai-squad/src/llm/provider.py` | factory, `OpenAICompatProvider`, roteamento reasoning, streaming, `_ThinkStream`, `_sanitize` |
| `apps/api-ai-squad/src/engine/deliverable.py` | estruturação por fragmento, coerção, normalização anti-confabulação, render Jinja |
| `apps/api-ai-squad/src/engine/verification.py` | quality-gate (verificador independente, 6 dimensões) |
| `apps/api-ai-squad/src/config.py` | **todos os defaults da §7.1** |
| `apps/api-gateway/src/plugins/auth.helpers.ts:132` | regex de isenção de JWT do `/stream` |
| `apps/api-gateway/src/app.ts:214-226` | proxy `/squad` com `rewritePrefix` e `bodyTimeout` |
| `apps/web/src/features/aira-squad/lib/squad-engine.ts:653-741` | `fetchStreamTicket` + `streamSquadSession` (EventSource) |
| `apps/api-ai-squad/crew_data/engine/session-recipes/ideation-workshop-v3.md` | a receita: 8 fases, participantes, gates |
| `apps/api-ai-squad/data/squads/innovation-crew-v3.yaml` | manifesto: 5 membros, synthesizer, `quality_gate` |

---

## 12. Como reproduzir as medições

```bash
# Config viva do motor (provider das fases e da síntese)
curl -s https://aira-plataform-gateway.mjvmobile.com.br/squad/models | jq '{default_phase, default_synth}'

# Estrutura da sessão de referência
curl -s https://aira-plataform-gateway.mjvmobile.com.br/squad/sessions/ae31eb3e525e \
  | jq '{status, n_fases: (.artifacts|length), degraded: .deliverable.degraded,
         painel: "\(.deliverable.panel_ok)/\(.deliverable.panel_total)",
         verificacao_ok: .deliverable.data.verificacao.ok}'

# Taxa de preenchimento do entregável (a prova de F1)
curl -s .../squad/sessions/ae31eb3e525e | jq '[.deliverable.data|..|strings]
  | {nao_disponivel: map(select(.=="não disponível"))|length, total: length}'

# Modos de falha do ticket (todos 401, mensagem única)
curl -si ".../api/squad/sessions/ae31eb3e525e/stream"              | head -1
curl -si ".../api/squad/sessions/ae31eb3e525e/stream?ticket=lixo"   | head -1

# Config real do container (perfil SSO aws_aira_plataform, read-only)
aws ecs describe-services --cluster Aira-Cluster --services AIRA-SQUAD-SERVICE \
  --region us-east-1 --profile aws_aira_plataform \
  --query 'services[].{desired:desiredCount,running:runningCount}'
```

> **Nota de ferramental:** os diagramas deste documento são mermaid inline. A skill
> `mermaid-studio` não está instalada neste ambiente — com ela, dá para renderizar em SVG/PNG,
> validar a sintaxe e aplicar tema. Vale instalar se a documentação visual for recorrente.
