# `POST /squad/sessions` — documentação técnica profunda

> **Endpoint documentado**
> `https://aira-plataform-gateway.mjvmobile.com.br/api/squad/sessions`
>
> **Data da apuração:** 2026-07-25 · **Ambiente:** AIRA-DEV (conta `546494700342`, cluster `Aira-Cluster`)
> **Serviço:** `apps/api-ai-squad` (Crew Engine) · **Handler:** `src/routes/sessions.py:176-219`
> **Documento companheiro:** [`DOCUMENTACAO-TECNICA.md`](./DOCUMENTACAO-TECNICA.md) — o SSE
> `GET /squad/sessions/{sid}/stream`, que é o passo seguinte deste.

---

## 1. Sumário executivo

Este é o endpoint que **cria a sessão de squad**. É a FASE A do fluxo: o usuário manda um desafio,
o serviço admite (ou recusa) o pedido, grava a sessão no Postgres, dispara uma **thread daemon** e
responde. Do stream (`GET …/stream`) para frente, tudo é observação do que esta thread produz.

O ponto arquitetural central: **o POST não faz nenhuma chamada a LLM.** Ele responde em menos de
meio segundo e devolve o controle; as 24 chamadas ao Azure OpenAI e os ~11 minutos de trabalho
acontecem **depois da resposta**, fora do ciclo request/response. É fire-and-forget com estado no
banco — o que também explica por que fechar o browser não cancela nada.

Medido em 2026-07-25 (5 amostras de `GET /squad/health` como baseline de rede/TLS da minha máquina
sob VPN, contra as respostas de validação do POST):

```
baseline de RTT (health)        : 0,395 · 0,399 · 0,423 · 0,428 · 0,437 s
POST 422 "challenge vazio"      : 0,400 s
POST 422 (pydantic, campo falta): 0,420 s
POST 404 "time não encontrado"  : 0,391 s   ← inclui abrir e parsear YAML no disco
```

As respostas de admissão são **indistinguíveis do RTT puro**: o trabalho de servidor é ruído
estatístico diante da rede. O custo do endpoint é todo do lado do que ele *arma*, não do que
ele *faz*.

Três achados materiais desta apuração, além dos que o documento do stream já registrou:

| # | Achado | Severidade | Evidência |
|---|---|---|---|
| **G1** | A chave de idempotência é `` `${squad}::${challenge}` `` — **sem identidade de usuário**. Dois usuários que submetem o mesmo desafio para o mesmo squad, com um deles ainda rodando, recebem **o mesmo `session_id`**: o segundo passa a ver a sessão do primeiro. | 🔴 Crítica | `squad-engine.ts:596` (`const key = …`) + `store.find_alive_by_client_key` filtra só por `client_key` e `status`, sem dono |
| **G2** | A idempotência é um **SELECT-depois-INSERT sem constraint**: o índice de `client_key` é **não-único**. Dois POSTs concorrentes com a mesma chave criam duas sessões e consomem duas vagas. | 🟠 Alta | `alembic/…a1b2c3d4e5f6:66` → `create_index(..., unique=False)` |
| **G3** | Teto global de **4 sessões simultâneas para toda a plataforma** (semáforo em memória, `desiredCount = 1`). A ~11,5 min por sessão, o throughput máximo é de **~21 sessões/hora** para todos os usuários somados. | 🟠 Alta | `config.py:141` + `desiredCount=1` no ECS + medição de 11 min 27 s do doc companheiro |

E um achado que muda como se lê o endpoint: **o front nunca envia `models`**. Todo o mecanismo de
override de modelo por fase e de provider de síntese existe no backend e está morto no caminho web
(§8.2).

---

## 2. Contrato

### 2.1 Request

```http
POST /api/squad/sessions HTTP/1.1
Host: aira-plataform-gateway.mjvmobile.com.br
Authorization: Bearer <JWT do Keycloak>
Content-Type: application/json
```

Corpo — modelo pydantic `CreateSession` (`routes/sessions.py:55-72`):

| Campo | Tipo | Default | Obrigatório | O que faz |
|---|---|---|---|---|
| `challenge` | `str` | — | ✅ | O desafio de negócio. Validado como não-vazio após `.strip()`. |
| `squad` | `str` | `"innovation-crew-v3"` | ❌ | Slug do manifesto YAML. Determina time, receita e quality-gate. |
| `models` | `dict[str,str] \| None` | `None` | ❌ | Override de modelo. Chaves especiais `geral` e `synth`; qualquer outra chave é um `phase_id`. **Nunca enviado pelo front** (§8.2). |
| `hitl` | `bool` | `false` | ❌ | Opt-in de Human-in-the-Loop: o motor pausa nos gates `framing` e `winner`. |
| `client_key` | `str \| None` | `None` | ❌ | Chave de idempotência. O front envia `` `${squad}::${challenge.trim()}` ``. |

O que o front realmente manda (`squad-engine.ts:595-620`) — note a ausência de `models`:

```jsonc
{
  "challenge": "Somos uma rede varejista com 80 lojas físicas…",
  "squad": "innovation-crew-v3",
  "client_key": "innovation-crew-v3::Somos uma rede varejista com 80 lojas físicas…",
  "hitl": true   // só aparece quando ligado; omitido = sessão autônoma
}
```

### 2.2 Response

**Sucesso — `200 OK`** (não 201: a rota não declara `status_code`, então vale o default do FastAPI):

```json
{ "session_id": "ae31eb3e525e", "status": "running" }
```

**Reuso por idempotência — `200 OK`** com um terceiro campo:

```json
{ "session_id": "ae31eb3e525e", "status": "running", "reused": true }
```

O `status` aqui é o **status real da sessão existente** (`running` ou `awaiting`), não uma
constante. O front lê apenas `session_id` e **ignora `reused`** — não há UI distinguindo "criei"
de "reaproveitei".

### 2.3 Erros — todos medidos no ambiente vivo

| Código | Quando | Corpo (real) | Consome vaga? |
|---|---|---|---|
| `422` | `challenge` vazio ou só espaços | `{"detail":"challenge vazio"}` | ❌ |
| `422` | `challenge` ausente no corpo | `{"detail":[{"type":"missing","loc":["body","challenge"],…}]}` | ❌ |
| `422` | corpo não é JSON válido | `{"detail":[{"type":"json_invalid",…}]}` | ❌ |
| `404` | slug de squad sem manifesto YAML | `{"detail":"time 'nao-existe-999' não encontrado"}` | ❌ |
| `429` | teto de concorrência atingido | `{"detail":"Limite de 4 sessões simultâneas atingido. Tente novamente em instantes."}` | — |
| `401` | sem Bearer, **via gateway** | `{"code":"INTERNAL_ERROR","message":"erro interno"}` ⚠️ corpo enganoso | ❌ |
| `502` | upstream fora | `{"code":"UPSTREAM_UNAVAILABLE","message":"serviço indisponível"}` | ❌ |

Duas observações sobre o `429`: ele **vaza o valor configurado do teto** (hoje `4`) num endpoint
que também responde sem autenticação pelo ALB, e **não traz header `Retry-After`** — o cliente
precisa adivinhar o intervalo. O front detecta pelo status (`isEngineBusy`, `squad-engine.ts:591`).

---

## 3. Onde este endpoint fica no fluxo

```mermaid
flowchart LR
    U["Usuário<br/>digita o desafio"] --> P["POST /squad/sessions<br/>ESTE DOCUMENTO<br/>~0,4 s · 0 chamadas LLM"]
    P -->|"session_id"| T["POST /…/stream/ticket<br/>ticket JWT · TTL 60 s"]
    T -->|"ticket"| S["GET /…/stream<br/>SSE · doc companheiro"]
    P ==>|"dispara e devolve<br/>o controle"| W["Thread daemon<br/>24 chamadas a LLM<br/>~11 min 27 s"]
    W -.->|"phase / token / gate / ended"| S

    style P stroke-width:3px
```

O POST e o worker se separam no instante do `Thread.start()`. Daí em diante o único canal entre
eles é o **Postgres** (estado) e o **broker in-process** (eventos ao vivo).

---

## 4. Os cinco portões de admissão, em ordem

A ordem importa: ela determina o que consome recurso e o que não consome.

```mermaid
sequenceDiagram
    autonumber
    participant FE as apps/web
    participant GW as api-gateway
    participant API as create_session<br/>(event loop)
    participant FS as Disco<br/>data/squads/*.yaml
    participant PG as RDS Postgres<br/>schema crew
    participant GT as _ConcurrencyGate<br/>BoundedSemaphore(4)
    participant W as Thread daemon

    FE->>GW: POST /api/squad/sessions (Bearer)
    GW->>GW: valida JWT — rota NÃO é isenta
    GW->>API: POST /squad/sessions

    rect rgb(255,245,245)
    Note over API: PORTÃO 1 — validação de entrada
    API->>API: body.challenge.strip() vazio?
    Note over API: sim → 422 "challenge vazio"<br/>nada foi alocado
    end

    rect rgb(255,250,240)
    Note over API,FS: PORTÃO 2 — resolução do squad
    API->>FS: loader.load_squad(slug)<br/>open + yaml.safe_load
    FS-->>API: Squad(name, recipe, members, quality_gate, context, posture)
    Note over API: FileNotFoundError → 404<br/>ainda sem vaga consumida
    end

    rect rgb(245,255,245)
    Note over API,PG: PORTÃO 3 — idempotência (só se client_key veio)
    API->>PG: find_alive_by_client_key(key)<br/>WHERE client_key=? AND status IN (running, awaiting)<br/>ORDER BY created DESC LIMIT 1
    alt achou sessão viva
        PG-->>API: {id, status}
        API-->>FE: 200 {session_id, status, reused:true}
        Note over API: RETORNA — não consome vaga,<br/>não cria thread
    else nada vivo
        PG-->>API: null
    end
    end

    rect rgb(240,245,255)
    Note over API,GT: PORTÃO 4 — teto de concorrência
    API->>GT: try_acquire() — NÃO bloqueia
    alt semáforo cheio
        GT-->>API: false
        API-->>FE: 429 "Limite de 4 sessões simultâneas"
        Note over API: sem Retry-After
    else vaga obtida
        GT-->>API: true
    end
    end

    rect rgb(250,240,255)
    Note over API,W: PORTÃO 5 — materialização
    API->>API: sid = uuid4().hex[:12]
    API->>PG: INSERT sessions (status="running", created=now,<br/>hitl, squad_slug, models JSON, client_key)
    API->>W: Thread(_run_session, daemon=True).start()
    Note over API: qualquer exceção aqui →<br/>_session_gate.release() e propaga
    API-->>FE: 200 {session_id:"ae31eb3e525e", status:"running"}
    end

    Note over W: a partir daqui o POST já respondeu.<br/>build_provider · 8 fases · 24 chamadas LLM · ~11 min
```

### 4.1 Por que a ordem é boa (e onde ela falha)

**Boa:** validação e resolução do squad vêm **antes** do semáforo. Um cliente mandando lixo em loop
recebe 422/404 sem nunca consumir uma das 4 vagas — não há como fazer negação de serviço barata
pelos caminhos de erro. Confirmei isso na prática: as sondagens de 422/404 da §2.3 não criaram
sessão nem apareceram no `GET /squad/sessions`.

**Onde falha:** o portão 3 é um SELECT sem constraint no banco (G2, §6.3), e a chave que ele
compara não tem dono (G1, §6.4).

---

## 5. Ciclo de vida da sessão que este endpoint inaugura

```mermaid
stateDiagram-v2
    [*] --> running: POST /sessions<br/>INSERT status="running"
    running --> awaiting: fase com gate<br/>E hitl=true<br/>(libera a vaga)
    awaiting --> running: POST /approve<br/>(reacquire da vaga → 429 se cheio)
    running --> done: 8 fases + entregável<br/>publish ended
    running --> error: exceção no worker<br/>publish ended{error}
    running --> error: boot do serviço<br/>reconcile_interrupted()
    done --> [*]
    error --> [*]

    note right of awaiting
        Vaga do semáforo é LIBERADA na pausa:
        sessão parada esperando o usuário
        não segura recurso.
    end note

    note right of error
        "sessão interrompida (motor reiniciado)":
        worker é daemon, morre com o processo.
        Um deploy no meio dos 11 min perde a sessão.
    end note
```

Estado observado no ambiente (5 sessões): `done` ×4, `error` ×1 — esta última é
`cbc678e0872c`, com `error: "sessão interrompida (motor reiniciado)"` e apenas 1 artefato,
exatamente o cenário do `reconcile_interrupted` após um deploy.

---

## 6. Idempotência: três camadas e dois furos

O problema que o mecanismo resolve: o usuário aperta enviar, o `fetch` sai, a página recarrega
antes da resposta. O servidor processou, a sessão nasceu, a resposta caiu no vazio e o cliente
reposta — **duas sessões de 11 minutos e duas vagas queimadas para um único pedido**.

### 6.1 Camada 1 — `sessionStorage` no cliente

`squad-engine.ts:548-575`:

```ts
const LAST_CREATE_KEY  = "aira-squad:last-create";
const LAST_CREATE_TTL_MS = 10 * 60_000;          // 10 min
const key = `${squad}::${challenge.trim()}`;
```

Guarda `{key, sid, at}`. Numa nova tentativa com a mesma chave dentro de 10 minutos, recupera o
`sid`. Falha se o `sessionStorage` não existe (SSR/teste) — degrada para o comportamento antigo.

### 6.2 Camada 2 — verificação de vitalidade

Antes de reusar o `sid` do `sessionStorage`, o front confirma no servidor
(`sessionAlive`, `squad-engine.ts:579-587`):

```ts
const s = await apiFetch<{status?: string}>(`/squad/sessions/${sid}`, { token });
return s?.status === "running" || s?.status === "awaiting";
```

Sessão morta/inexistente → não reusa, cria nova. **Isso custa um GET extra em todo POST** que
encontre chave no `sessionStorage`.

### 6.3 Camada 3 — `client_key` no servidor · 🟠 e a race (G2)

`store.find_alive_by_client_key` só considera `running`/`awaiting`, ordenado por `created DESC`.
A escolha é deliberada e correta: sessões `done`/`error` **não** contam, então repetir o mesmo
desafio depois de concluído cria sessão nova — é o usuário pedindo para rodar de novo.

O furo é a ausência de constraint. O índice é explicitamente não-único:

```python
# alembic/versions/a1b2c3d4e5f6_sessions_artifacts_chat.py:65-67
op.create_index(
    f"ix_{_SCHEMA}_sessions_client_key", "sessions", ["client_key"], unique=False, schema=_SCHEMA
)
```

Logo o padrão é *check-then-act* sem serialização:

```
t0  POST A → find_alive_by_client_key("k") → null
t1  POST B → find_alive_by_client_key("k") → null      ← A ainda não inseriu
t2  POST A → INSERT sid=aaa, try_acquire OK
t3  POST B → INSERT sid=bbb, try_acquire OK
    resultado: 2 sessões, 2 vagas de 4, ~22 min de LLM para 1 pedido
```

A janela é curta (um SELECT e um INSERT no mesmo event loop), e as camadas 1 e 2 do front tornam o
cenário raro — mas o mecanismo cujo propósito é **exatamente** impedir duplicata não a impede sob
concorrência. Correção em §12/S1.

### 6.4 🔴 O furo grave: a chave não tem dono (G1)

```ts
const key = `${squad}::${challenge.trim()}`;   // ← nenhum user_id, nenhum tenant
```

E a consulta no servidor:

```python
select(SessionORM.id, SessionORM.status).where(
    SessionORM.client_key == client_key,
    SessionORM.status.in_(("running", "awaiting")),
)
```

Nada de dono — porque o app **não tem identidade nenhuma**: não há middleware de auth, e o
`sub`/`user_id` do JWT do gateway nunca chega ao handler.

Consequência: **se dois usuários submetem o mesmo texto de desafio para o mesmo squad e a primeira
sessão ainda está viva, o segundo recebe o `session_id` do primeiro.** Ele então minta um ticket
para aquele `sid` (o mint também não checa dono) e assiste à sessão alheia pelo SSE, incluindo o
entregável.

Isso não é hipotético em uso real: desafios de demonstração, textos copiados de um roteiro comercial
ou de um template são exatamente o caso em que dois usuários digitam a mesma coisa. E como a
comparação é `strip()` do texto integral, basta ser byte-idêntico.

É a mesma raiz do achado **F2b** do documento companheiro (ausência de vínculo de dono), aqui com
um vetor mais provável: não exige que o atacante descubra um `sid`, o colisor aparece sozinho.

---

## 7. O gate de concorrência e o teto de capacidade (G3)

```python
class _ConcurrencyGate:
    def __init__(self, limit: int):
        self._sem = threading.BoundedSemaphore(limit)
    def try_acquire(self) -> bool:
        return self._sem.acquire(blocking=False)   # NÃO bloqueia: cheio → False → 429
    def release(self) -> None:
        self._sem.release()

_session_gate = _ConcurrencyGate(config.MAX_CONCURRENT_SESSIONS)   # default 4
```

O ciclo da vaga é mais cuidadoso do que parece:

| Momento | Ação | Onde |
|---|---|---|
| Admissão | `try_acquire()` — cheio → 429 | `sessions.py:195` |
| Falha antes do worker | `release()` no `except` e propaga | `sessions.py:215-217` |
| Pausa em gate HITL | `release()` no `finally` — **sessão parada não segura vaga** | `sessions.py:171-173` |
| `POST /approve` | **reacquire**; cheio → 429 e a sessão fica em `awaiting` | `sessions.py:234-241` |
| Fim (`done`/`error`) | `release()` no `finally` | `sessions.py:171-173` |

Liberar a vaga na pausa é a decisão certa: um usuário que sai para almoçar no meio de um gate não
deveria bloquear a plataforma. O preço é que o `approve` pode ser recusado com 429 — e nesse caso
o estado permanece `awaiting`, então é seguro repetir.

### 7.1 A conta de capacidade

O semáforo é **por processo** e o serviço roda com `desiredCount = 1`. Então o teto é global:

```
capacidade = 4 vagas ÷ 11,45 min por sessão × 60  ≈  21 sessões/hora  (plataforma inteira)
```

Com a sugestão P1 do documento companheiro (`CREW_MAX_WORKERS=4`; a projeção de ~6,4 min
foi modelada para 5 workers, então com 4 a sessão fica um pouco acima disso):

```
capacidade ≈ 4 ÷ 6,4 × 60  ≈  37 sessões/hora
```

Duas leituras disso:

- **O gargalho de vazão não é o teto de 4, é a duração da sessão.** Subir `MAX_CONCURRENT_SESSIONS`
  sem encurtar a sessão só troca 429 por contenção no Azure e mais threads em 1 vCPU.
- **Escalar horizontalmente não resolve hoje**, porque o semáforo é in-process (2 tasks = teto real
  de 8, sem coordenação) e o broker também é — ver §6.1 do documento companheiro.

---

## 8. O que este endpoint decide sobre as chamadas a LLM

O POST não chama LLM nenhum, mas é ele que **fixa os parâmetros** de todas as 24 chamadas que
vêm depois.

### 8.1 O que é decidido na admissão e o que é decidido no worker

| Decisão | Onde acontece | Consequência |
|---|---|---|
| Qual receita, quantas fases, quantos spawns | `load_squad` → `squad.recipe`, no **POST** | Define o número de chamadas (24 para `ideation-workshop-v3`) |
| Quality-gate ligado | `squad.quality_gate` do manifesto, lido no **POST** | +1 chamada ao provider de síntese |
| Provider das fases | `build_provider(models["geral"])` ou `get_llm_provider()`, no **worker** | `azure:gpt-5.4` hoje |
| Provider da síntese | `get_synth_provider()`, no **worker** | `ollama:qwen3:14b` — quebrado em Fargate (F1) |
| Paralelismo dos spawns | `config.MAX_WORKERS` lido no `CrewRunner.__init__`, no **worker** | `1` → serializado |
| Modo HITL | `hitl` gravado no **POST**, relido a cada gate | pode ser trocado ao vivo via `PATCH /hitl` |

Detalhe importante: o `hitl` do corpo é apenas o **valor inicial**. O runner recebe
`gate_pause = lambda phase: bool(phase.gate) and db.db_call(store.get_hitl(sid))`, que relê o banco
a cada gate — então `PATCH /sessions/{sid}/hitl` muda o comportamento de uma sessão em voo, a
partir do próximo gate elegível, sem reiniciar a thread.

### 8.2 🟡 O `models` é um lever morto no caminho web (G6)

O backend implementa três níveis de override (`geral`, `synth`, por `phase_id`), com cache de
client por spec e fail-soft em spec inválido. É trabalho real e bem feito. Mas:

```
$ grep -n 'models' apps/web/src/features/aira-squad/lib/squad-engine.ts   # no createSquadSession
(nenhuma ocorrência)
```

O front envia apenas `challenge`, `squad`, `client_key` e, opcionalmente, `hitl`. Portanto
**`models` é sempre `None` em produção** e todas as sessões rodam nos defaults — o que é
consistente com o `GET /squad/models` do ambiente (`default_phase: azure:gpt-5.4`,
`default_synth: ollama:qwen3:14b`).

Quem exercita o `models` é a UI de laboratório servida em `GET /` pelo próprio FastAPI
(`main.py:81-84`, `static/index.html`). **Essa UI não está exposta**: as regras do ALB roteiam
apenas `/squad` e `/squad/*` para o serviço, e `/` vai para o front. Verificação da §14.

Consequência prática: as duas alavancas mais baratas para consertar o entregável (F1) e acelerar a
sessão existem na API e **não têm como ser acionadas pela interface** — só por env no secret, ou
chamando a API na mão.

### 8.3 🟡 Spec de modelo inválido morre em silêncio (G7)

Se alguém *usar* o `models` com um spec ruim, o POST responde `200` normalmente e a falha só
aparece depois, num log do worker:

```python
# sessions.py:104-105
except Exception as exc:
    log.warning("[session %s] modelo geral '%s' indisponível: %s; usando default", sid, geral, exc)
```

O usuário pediu um modelo, recebeu outro, e nada na resposta nem no stream diz isso. O
`build_provider` já é chamado no worker; validar no POST seria barato (§12/S5).

---

## 9. Persistência

`INSERT` único na tabela `crew.sessions` (`store.create_session`, `store.py:49-77`), dentro de
`db.write` — que abre sessão + transação e envolve tudo em `asyncio.shield`, garantindo que a
conexão asyncpg volte ao pool mesmo se o cliente HTTP abortar no meio.

Colunas gravadas na criação:

| Coluna | Valor na criação | Índice |
|---|---|---|
| `id` | `uuid4().hex[:12]` | PK `pk_sessions` |
| `squad` | `squad.name` (nome de exibição, ex.: `"Inovação v3"`) | |
| `recipe` | `squad.recipe` (ex.: `"ideation-workshop-v3"`) | |
| `challenge` | texto com `.strip()` | |
| `status` | `"running"` | `ix_crew_sessions_status` |
| `created` | ISO-8601 sem timezone (`_now_iso()`) | `ix_crew_sessions_created` |
| `hitl` | `1`/`0` (Integer, não Boolean) | |
| `squad_slug` | o slug técnico — **necessário para retomada** | |
| `models` | `json.dumps(models)` ou `NULL` | |
| `client_key` | a chave de idempotência | `ix_crew_sessions_client_key` (**não-único**) |
| `readout` | `""` | |
| `error`, `gate_*`, `deliverable_*` | `NULL`/default | |

Duas notas de modelagem:

- **`squad` guarda o nome, `squad_slug` guarda o slug.** A retomada de gate depende do slug
  (`get_resume_info`), e sessões antigas gravadas antes desse campo têm `squad_slug` vazio — daí o
  `info.get("squad_slug", "")` defensivo em `approve_gate`. O front, por sua vez, mantém um mapa de
  normalização de nomes históricos (`SQUAD_DISPLAY_NAMES`, com entradas como `"Inovação v3"` e
  `"Innovation Crew"`) justamente para exibir sessões gravadas em versões anteriores.
- **`created` é `Text`, não `timestamptz`.** O `ORDER BY created DESC` funciona porque ISO-8601
  ordena lexicograficamente, mas o banco não valida nem converte, e não há timezone no valor.

### 9.1 🟡 A janela entre o INSERT e o `Thread.start()` (G8)

```python
await store.create_session(...)         # status = "running"
threading.Thread(target=_run_session, …).start()
```

O `INSERT` acontece **antes** do worker existir. Se o `start()` falhar (exaustão de threads, por
exemplo), o `except` libera a vaga do semáforo, mas a linha permanece `running` — uma sessão
fantasma que só é reconciliada no **próximo boot** do serviço, via `reconcile_interrupted()`.
O front, coerentemente, a trataria como viva (`sessionAlive` → `true`) e o stream ficaria em
keepalive até o watchdog nunca convergir.

---

## 10. Resolução do squad: três fontes que precisam concordar

Escolher um squad na interface atravessa **três** representações independentes:

```mermaid
flowchart TD
    A["Catálogo no Postgres<br/>schema crew, tabelas de catálogo<br/>GET /squad/catalog/squads<br/>id: squad-innovation-v3"]
    B["Mapa hardcoded no front<br/>engine-squads.ts<br/>ENGINE_SQUAD_BY_HUB<br/>6 entradas"]
    C["Manifesto YAML no disco<br/>data/squads/*.yaml<br/>6 arquivos<br/>slug: innovation-crew-v3"]
    A -->|"o usuário escolhe<br/>o id do catálogo"| B
    B -->|"engineSquadFor(id)<br/>traduz para o slug"| C
    C -->|"loader.load_squad<br/>404 se não existir"| D["Sessão criada"]
    B -.->|"⚠ id NÃO mapeado →<br/>DEFAULT_ENGINE_SQUAD<br/>silenciosamente"| E["Roda innovation-crew-v3<br/>sem erro, sem aviso"]
```

Verifiquei as três no ambiente vivo e **hoje elas concordam exatamente** — 6 ids no catálogo do
banco, 6 chaves no mapa do front, 6 manifestos no disco, todos correspondentes:

| id do catálogo (banco) | → slug do motor (mapa do front) | → receita (YAML) |
|---|---|---|
| `squad-innovation-v3` | `innovation-crew-v3` | `ideation-workshop-v3` |
| `squad-opportunity-committee` | `opportunity-committee` | `opportunity-committee` |
| `squad-crisis-consumer` | `comite-de-crise-comportamento-do-consumidor` | `crisis-committee` |
| `squad-crisis-risk` | `comite-de-crise-risco` | `crisis-committee` |
| `squad-crisis-thinkers` | `comite-de-crise-pensadores` | `crisis-committee` |
| `squad-claro-intelligence` | `squad-inteligencia-estrategica-claro` | `concept-ideation-sprint` |

### 10.1 🟡 O risco é o fallback silencioso (G9)

```ts
export function engineSquadFor(hubSquadId: string | undefined): string {
  return (hubSquadId && ENGINE_SQUAD_BY_HUB[hubSquadId]) || DEFAULT_ENGINE_SQUAD;
}
```

Um squad novo semeado no catálogo do banco, sem entrada no mapa do front, **não dá erro**: cai em
`innovation-crew-v3`. O usuário escolhe "Cenários de risco" e recebe uma sessão de "Sprint de
conceito", com receita, membros e entregável diferentes — e nada na resposta do POST o denuncia,
porque o slug que chegou ao backend era válido.

O modo de falha oposto é o saudável: se o mapa aponta um slug sem YAML, o POST responde
`404 {"detail":"time 'x' não encontrado"}` — barulhento e fácil de diagnosticar. O acoplamento
frágil é a tradução no front, não a validação no backend.

---

## 11. Achados

| # | Achado | Severidade | Onde |
|---|---|---|---|
| G1 | `client_key` = `squad::challenge` **sem identidade**: mesmo desafio + mesmo squad ⇒ o segundo usuário recebe a sessão do primeiro e pode streamá-la | 🔴 Crítica | §6.4 |
| G2 | Idempotência é check-then-act sem constraint (índice não-único) ⇒ POSTs concorrentes criam sessões duplicadas | 🟠 Alta | §6.3 |
| G3 | Teto global de 4 sessões (semáforo in-process, 1 task) ⇒ **~21 sessões/hora** para a plataforma inteira | 🟠 Alta | §7.1 |
| G4 | `POST /squad/sessions` sem autenticação pelo caminho direto do ALB **cria sessão e gasta cota do Azure**; o app não tem middleware de auth | 🔴 Crítica | §14 · F2 do doc companheiro |
| G5 | `429` sem `Retry-After` e vazando o teto configurado num endpoint alcançável sem auth | 🟡 Média | §2.3 |
| G6 | `models` nunca é enviado pelo front ⇒ overrides de modelo/synth são inalcançáveis pela UI | 🟡 Média | §8.2 |
| G7 | Spec de modelo inválido responde `200` e degrada em silêncio (só log no worker) | 🟡 Média | §8.3 |
| G8 | `INSERT` antes do `Thread.start()` ⇒ falha no start deixa sessão `running` fantasma até o próximo boot | 🟡 Média | §9.1 |
| G9 | Fallback silencioso de squad não mapeado no front ⇒ roda a receita errada sem erro | 🟡 Média | §10.1 |
| G10 | `load_squad`/`load_recipe` fazem I/O de disco + parse YAML a cada POST e a cada start de worker, sem cache | 🟢 Baixa | §12/S7 |
| G11 | Responde `200` sem `Location`; `reused: true` é ignorado pelo front | 🟢 Baixa | §2.2 |
| G12 | `created` é `Text` sem timezone; `hitl`/`degraded` são `Integer` em vez de `Boolean` | 🟢 Baixa | §9 |

---

## 12. Sugestões de melhoria

Ordenadas por (impacto ÷ custo). As de performance do *pipeline* de LLM estão no documento
companheiro (§9); aqui o foco é a **admissão**.

### 🥇 S1 — Fechar a race de idempotência com constraint no banco

**Onde:** nova migration Alembic + `store.create_session`
**Fecha:** G2

Índice único **parcial** (Postgres) refletindo exatamente a regra de negócio já implementada
("só sessão viva conta"):

```sql
CREATE UNIQUE INDEX uq_crew_sessions_client_key_alive
    ON crew.sessions (client_key)
    WHERE client_key IS NOT NULL AND status IN ('running', 'awaiting');
```

Com isso o INSERT concorrente falha em vez de duplicar, e o handler passa a tratar a violação como
"alguém chegou primeiro" — reconsultando e devolvendo `reused: true`. O `WHERE` é essencial:
sem ele, repetir o mesmo desafio depois de `done` passaria a ser bloqueado, quebrando o
comportamento correto de §6.3.

⚠️ **A confirmar antes de aplicar:** se existem hoje linhas `running`/`awaiting` com `client_key`
duplicado, a criação do índice falha. Checar com um `GROUP BY client_key HAVING count(*) > 1` no
schema `crew` antes da migration.

### 🥇 S2 — Dar identidade ao serviço (e à chave de idempotência)

**Onde:** `main.py` (middleware) · `routes/sessions.py` · `squad-engine.ts:596`
**Fecha:** G1, G4 e habilita ownership em todas as rotas

Três passos, na ordem:

1. O gateway já resolve o JWT; propagar o `sub`/`user_id` como header ao upstream (é o que o
   `tenant-context` faz para `api-app` e `api-personas`).
2. O app passa a exigir esse header e a gravar `owner_id` na sessão. `GET /sessions` filtra por
   dono; `mint_stream_ticket` e `GET /sessions/{sid}` recusam sessão de outro (`403`).
3. A chave passa a ser `` `${owner}::${squad}::${challenge}` `` — colisão entre usuários deixa de
   existir por construção.

O `api-ai-squad-legacy` tinha um `require_owner`; esta reescrita não o portou. **Sem o passo 1
não há como fazer o 2 nem o 3** — é o pré-requisito de tudo.

E, independentemente disso: **remover ou restringir a regra `/squad/*` do ALB**, para que o único
caminho de entrada seja o gateway. Enquanto ela existir, qualquer controle no app é opcional para
quem chama direto.

### 🥈 S3 — Trocar o 429 seco por enfileiramento (ou, no mínimo, `Retry-After`)

**Onde:** `routes/sessions.py:195-202` · `squad-engine.ts:591`
**Fecha:** G5, melhora a UX de G3

Mínimo (barato): incluir `Retry-After` na resposta e parar de expor o valor do teto na mensagem.

Melhor: admitir a sessão em estado `queued` e deixar um worker de fila puxá-la quando abrir vaga,
respondendo `200` com `status: "queued"`. O stream já é preparado para isso — ele lida com estados
que não são `running` e faz catch-up — e o usuário troca "tente de novo em instantes" por uma
posição na fila. Requer um estado novo e um laço de despacho.

### 🥈 S4 — Validar o `models` na admissão

**Onde:** `routes/sessions.py:176` (antes do `try_acquire`)
**Fecha:** G7

`build_provider` já existe e é síncrono. Chamá-lo na admissão para cada spec do `models` transforma
uma degradação silenciosa em `422` imediato:

```python
for chave, spec in (body.models or {}).items():
    try:
        build_provider(spec)
    except Exception as exc:
        raise HTTPException(422, detail=f"modelo '{spec}' (chave '{chave}') indisponível: {exc}")
```

Cuidado: `build_provider` **instancia o client** (e para `azure`/`anthropic` valida a presença de
credenciais), mas não faz chamada de rede — então o custo é desprezível. Fazer isso antes do
portão 4 mantém a propriedade boa da §4.1 (erro não consome vaga).

### 🥉 S5 — Expor as alavancas de modelo na UI (ou remover o código morto)

**Onde:** `squad-engine.ts:595` · `CanvasView.tsx` · `TriageView.tsx`
**Fecha:** G6

Decisão a tomar, não código a escrever: ou o front passa a enviar `models` (mesmo que só com um
seletor de tier na tela de criação), ou o mecanismo é declarado interno e documentado como tal. Hoje
ele está num limbo — implementado, testado, e inalcançável pelo produto.

Vale notar que consertar F1 (o entregável vazio) por `models["synth"]` seria possível **hoje, sem
deploy**, se a UI enviasse o campo. Como não envia, a única via é env no secret.

### 🥉 S6 — Alinhar catálogo ↔ manifesto e trocar fallback por erro

**Onde:** `engine-squads.ts:20-22`
**Fecha:** G9

O mapa de 6 entradas no front duplica conhecimento que o backend já tem. Duas opções:

- **Melhor:** o catálogo do banco passa a carregar o slug do motor num campo, e o front lê dali —
  uma fonte de verdade, sem mapa.
- **Barato:** manter o mapa, mas falhar explicitamente em id não mapeado, em vez de cair no default.
  Um squad novo passa a dar erro visível na hora, não uma sessão silenciosamente errada.

### 🥉 S7 — Cachear o loader

**Onde:** `engine/loader.py` (`load_squad`, `load_recipe`, `load_agent`)
**Fecha:** G10

`open` + `yaml.safe_load` a cada POST, e de novo no `CrewRunner.run` (que recarrega squad, receita,
todos os agentes e todos os dossiês). São arquivos versionados na imagem, imutáveis em runtime —
`functools.lru_cache` resolve. Ganho absoluto pequeno (a §1 mostra que a admissão é ruído diante da
rede), mas o custo é uma linha por função e some do caminho do worker também.

### 🥉 S8 — Contrato REST: `201` + `Location`

**Onde:** `routes/sessions.py:176`
**Fecha:** G11

```python
@router.post("/sessions", status_code=201)
```

...com `Location: /squad/sessions/{sid}` no header, e `200` (não 201) no caminho de reuso, que é
semanticamente diferente. Mudança de contrato: exige alinhar o front, que hoje só lê o corpo — e
por isso é barata, mas **não** é retrocompatível para consumidores que checassem o status.

### Resumo

| # | Ação | Tipo | Fecha | Custo |
|---|---|---|---|---|
| S1 | índice único parcial + tratar conflito | migration + código | G2 | Baixo |
| S2 | identidade/ownership + fechar rota do ALB | infra + código | **G1, G4** | Alto |
| S3 | `Retry-After` (mín.) ou fila (ideal) | código | G5, G3 | Baixo / Médio |
| S4 | validar `models` na admissão | código (~5 linhas) | G7 | Muito baixo |
| S5 | expor ou aposentar o `models` | decisão de produto | G6 | Baixo |
| S6 | alinhar catálogo ↔ manifesto | código | G9 | Médio |
| S7 | `lru_cache` no loader | código (~3 linhas) | G10 | Muito baixo |
| S8 | `201` + `Location` | código | G11 | Baixo (quebra contrato) |

**A dupla de maior retorno imediato é S1 + S4** (baixo custo, fecham duas classes de falha
silenciosa). **S2 é o item que realmente importa** — é o único que resolve G1 e G4, e nenhum dos
outros o substitui.

---

## 13. Referência rápida de arquivos

| Arquivo | Papel neste endpoint |
|---|---|
| `apps/api-ai-squad/src/routes/sessions.py:55-72` | modelo `CreateSession` (o contrato de entrada) |
| `apps/api-ai-squad/src/routes/sessions.py:176-219` | **o handler `create_session`** — os 5 portões |
| `apps/api-ai-squad/src/routes/sessions.py:36-52` | `_ConcurrencyGate` e a instância global |
| `apps/api-ai-squad/src/routes/sessions.py:83-173` | `_run_session` — o worker que o POST dispara |
| `apps/api-ai-squad/src/engine/loader.py:98-123` | `load_squad` — YAML → `Squad` (portão 2) |
| `apps/api-ai-squad/src/store.py:49-99` | `create_session` e `find_alive_by_client_key` |
| `apps/api-ai-squad/src/store.py:34-46` | `reconcile_interrupted` — o que fecha sessões órfãs |
| `apps/api-ai-squad/src/models.py:40-70` | `SessionORM` — todas as colunas |
| `apps/api-ai-squad/alembic/versions/a1b2c3d4e5f6_*.py:35-67` | tabela `sessions` e os 3 índices |
| `apps/api-ai-squad/src/db.py:107-115` | `db.write` — transação + `asyncio.shield` |
| `apps/api-ai-squad/src/config.py:141` | `MAX_CONCURRENT_SESSIONS` (o teto de 4) |
| `apps/web/src/features/aira-squad/lib/squad-engine.ts:548-620` | idempotência de cliente + `createSquadSession` |
| `apps/web/src/features/aira-squad/lib/engine-squads.ts:6-22` | `ENGINE_SQUAD_BY_HUB` e o fallback silencioso |
| `apps/web/src/features/aira-squad/CanvasView.tsx:471` · `TriageView.tsx:205` | os call sites |
| `apps/api-gateway/src/app.ts:214-226` | proxy `/squad` (este path **não** é isento de JWT) |

---

## 14. Como reproduzir as medições

```bash
B=https://aira-plataform-gateway.mjvmobile.com.br

# Baseline de rede/TLS, para comparar com as respostas de admissão
for i in 1 2 3 4 5; do curl -s -m 15 -o /dev/null -w "%{time_total} " $B/squad/health; done

# Caminhos de erro — NENHUM cria sessão nem consome vaga do semáforo
curl -s -X POST $B/squad/sessions -H 'Content-Type: application/json' \
     -d '{"challenge":"   "}'                              # 422 challenge vazio
curl -s -X POST $B/squad/sessions -H 'Content-Type: application/json' \
     -d '{"squad":"innovation-crew-v3"}'                    # 422 pydantic
curl -s -X POST $B/squad/sessions -H 'Content-Type: application/json' \
     -d '{"challenge":"x","squad":"nao-existe-999"}'        # 404 time não encontrado

# Autenticação: pelo gateway exige Bearer; pelo ALB direto, não
curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/api/squad/sessions \
     -H 'Content-Type: application/json' -d '{"challenge":"   "}'   # 401
curl -s -o /dev/null -w '%{http_code}\n' -X POST $B/squad/sessions \
     -H 'Content-Type: application/json' -d '{"challenge":"   "}'   # 422 — chegou no app

# As três fontes de resolução de squad (devem concordar)
curl -s $B/squad/catalog/squads | jq -r '.[]?.id // .squads[]?.id'   # catálogo do banco
curl -s $B/squad/squads         | jq -r '.[].slug'                   # manifestos YAML
grep -oE '"squad-[a-z0-9-]+":' apps/web/src/features/aira-squad/lib/engine-squads.ts

# A UI de laboratório (que usaria o `models`) NÃO está exposta pelo ALB
curl -s -o /dev/null -w '%{http_code}\n' $B/          # vai para o front, não para o motor
```

> ⚠️ **Não incluí sondagem do caminho de sucesso.** Um `POST` com corpo válido cria uma sessão real,
> consome 1 das 4 vagas e dispara ~24 chamadas ao Azure OpenAI (~11 min de trabalho e custo de
> cota). Os fatos sobre o caminho de sucesso neste documento vêm da leitura do código e da inspeção
> das 5 sessões já existentes no ambiente, não de escrita nova.
