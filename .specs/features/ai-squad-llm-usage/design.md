# Design — Coleta de consumo de LLM (`llm_usage`) no motor v2 do AI Squad

> Spec: [`spec.md`](spec.md) · Escopo: **Large** · Serviço: `apps/api-ai-squad`
> Este documento resolve **como**. O **o quê** e o **porquê** estão na spec.

## Sumário das escolhas

| # | Questão de design | Escolha | Alternativas em [Trade-offs](#trade-offs) |
| --- | --- | --- | --- |
| 1 | Como a identidade (tenant + correlation) chega na worker thread? | **Parâmetro explícito** `UsageIdentity` propagado como `sessao`/`session_id` já é hoje | `initializer=` do pool · `contextvars` + `copy_context()` |
| 2 | Onde o evento é montado? | **`_emit_usage`** — o choke point único, já atravessado pelas 6 emissões | Por call site · decorator no `complete()` |
| 3 | Como sai do processo? | **Fila + 1 thread daemon** despachante | Em linha · `db_call` para o loop do ASGI · `asyncio` próprio |
| 4 | Onde vive o estado de escopo? | **Mesmo `threading.local()` do `medindo()`**, atributo irmão de `alvo` | ContextVar nova · registry global por `sid` |
| 5 | Como o strict mode barra regressão? | Levanta em `_emit_usage`, **só** quando há `usage` e sink ligado | Lint/AST · assert em teste |

---

## 1. Fronteiras de componente

```
┌──────────────────────────────── src/llm/ ────────────────────────────────┐
│                                                                          │
│  usage.py  ← NOVO                          provider.py  ← MODIFICADO     │
│  ┌────────────────────────────┐            ┌──────────────────────────┐  │
│  │ OP_* (9 constantes)        │◄───────────│ medindo(usage_id=…)      │  │
│  │ UsageIdentity  (frozen)    │            │   _medicao.identidade    │  │
│  │ UsageEvent     (frozen)    │◄───────────│ _emit_usage(…)           │  │
│  │                            │            │   monta + enfileira      │  │
│  │ UsageSink                  │            │ _anthropic_usage(+cache) │  │
│  │  ├ enqueue(event)  ← O(1)  │            │ OpenAICompat (+details)  │  │
│  │  ├ _dispatch_loop() thread │            └──────────────────────────┘  │
│  │  ├ _post_com_retry()       │                                          │
│  │  └ close(timeout)          │  Dependência de sentido único:           │
│  │ get_usage_sink()/close_…() │  provider.py → usage.py. usage.py NÃO    │
│  └────────────┬───────────────┘  importa provider, engine nem config.    │
└───────────────┼──────────────────────────────────────────────────────────┘
                │ httpx.Client (keep-alive, thread-safe)
                ▼
        POST {CREW_API_APP_INTERNAL_URL}/internal/llm-usage
```

**Regra de dependência.** `usage.py` recebe a URL base por parâmetro do construtor; quem lê
`config` é `main.py` no boot. Isso mantém `usage.py` importável em teste sem env e sem o
`fail-loud` do `config` — o mesmo motivo pelo qual `medindo()` importa `timing` tarde e
tolerante (`provider.py:365-373`).

### Por que `src/llm/` e não `src/v2/`

O sink serve qualquer chamador do provider. Colocá-lo sob `v2/` obrigaria `llm/` a importar
`v2/` — inversão da dependência que `medindo()` evita explicitamente com import tardio. E o
motor v1, se um dia entrar em escopo, não precisaria de nada novo.

---

## 2. Interfaces públicas

### 2.1 `src/llm/usage.py`

```python
# --- Taxonomia (RN-001) — strings estáveis; mudar quebra histórico ---------
OP_SPAWN        = "squad_spawn"
OP_ROUND_ROBIN  = "squad_round_robin"
OP_ORCHESTRATION= "squad_orchestration"
OP_SYNTHESIS    = "squad_synthesis"
OP_QUALITY_GATE = "squad_quality_gate"
OP_GROUNDING    = "squad_grounding"
OP_CHAT         = "squad_chat"
OP_TRIAGE       = "squad_triage"
OP_TRIAGE_V2    = "squad_triage_v2"

OPERACOES_CONHECIDAS: tuple[str, ...] = (...)   # as 9, para validação em teste


@dataclass(frozen=True, slots=True)
class UsageIdentity:
    """Quem paga e o que agrega. Imutável: viaja entre threads."""
    tenant_id: str
    correlation_id: str
    operation: str

    def com_operacao(self, operation: str) -> "UsageIdentity": ...
    # deriva uma cópia trocando só a operação — é como o runner reaproveita
    # a mesma identidade de sessão em blocos de operação diferentes.


@dataclass(frozen=True, slots=True)
class UsageEvent:
    """Uma resposta do provedor, no formato do POST."""
    event_key: str
    provider_response_id: str | None
    tenant_id: str
    correlation_id: str
    operation: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cached_tokens: int | None
    cache_write_tokens: int | None
    reasoning_tokens: int | None
    occurred_at: datetime

    def to_payload(self) -> dict:
        """`total_tokens` é SEMPRE calculado (RN-017) e `user_id` é sempre
        None (RN-014, decisão C-1 do serviço)."""


class UsageSink:
    def __init__(self, base_url: str, *, timeout: float = 2.0,
                 maxsize: int = 1000,
                 sleep=time.sleep, monotonic=time.monotonic) -> None: ...
    def enqueue(self, event: UsageEvent) -> None:   # NUNCA bloqueia, nunca levanta
    def close(self, timeout: float = 3.0) -> None:  # drena, encerra thread, fecha client


def get_usage_sink() -> UsageSink | None: ...          # None quando desligado
def init_usage_sink(base_url: str) -> UsageSink: ...   # chamado no lifespan
def close_usage_sink(timeout: float = 3.0) -> None: ...
```

`sleep` e `monotonic` são injetados pelo mesmo motivo do `ApiAppUsageClient` do quali
(`api_app_usage_client.py:75-77`): teste de breaker sem esperar 30 s de relógio real.

### 2.2 `src/llm/provider.py` — mudanças de assinatura

```python
# ANTES
def _emit_usage(on_usage, usage) -> None: ...

# DEPOIS (RN-004)
def _emit_usage(
    on_usage, usage, *,
    provider: str = "", model: str = "", response_id: str | None = None,
) -> None: ...
```

Os três novos são keyword-only **com default** de propósito: os 6 call sites são atualizados
nesta feature, mas um 7º que nasça sem eles ainda alimenta `medindo()` e `on_usage` — degrada
a medição remota, não quebra a geração.

```python
# ANTES
@contextmanager
def medindo(**contexto): ...

# DEPOIS (RN-002)
@contextmanager
def medindo(usage_id: UsageIdentity | None = None, **contexto): ...
```

`usage_id` é posicional-ou-nomeado e vem **antes** do `**contexto` — nenhum call site atual
passa argumento posicional, então a mudança é retrocompatível. Não há colisão: as chaves de
`contexto` hoje em uso são `session`, `bloco`, `phase`, `agent`, `role`, `fragmento`, `claims`,
`amostra`.

### 2.3 Motor v2 — propagação da identidade

| Função | Assinatura hoje | Mudança |
| --- | --- | --- |
| `CrewRunner.__init__` (`runner.py:826`) | `..., max_workers=None` | `+ tenant_id: str = ""` → `self._tenant_id` |
| `build_deliverable` (`deliverable.py:3697`) | `..., session_id: str = ""` | `+ usage_id: UsageIdentity \| None = None` |
| `_Montagem` (`deliverable.py:2827`) | tem `session_id: str` | `+ usage_id: UsageIdentity \| None = None` (campo só-leitura) |
| `verify_deliverable` (`verification.py:947`) | `..., sessao: str = ""` | `+ usage_id: UsageIdentity \| None = None` |
| `_colhe_amostras` / `_le_uma_amostra` | `..., sessao: str` | `+ usage_id` (repasse) |
| `ground_claims` (`verification.py:444`) | `..., sessao: str = ""` | `+ usage_id: UsageIdentity \| None = None` |
| `_aplica_grounding` (`verification.py:928`) | `..., sessao: str` | `+ usage_id` (repasse) |
| `_run_session_v2` (`v2/routes/sessions.py:244`) | `(sid, squad_slug, challenge, …)` | `+ tenant_id: str` |

`usage_id` acompanha o `sessao`/`session_id` que **já viaja** por todas essas assinaturas —
é o mesmo caminho, não um novo. `None` = não medir, que é o comportamento em teste unitário.

---

## 3. Fluxo de dados

### 3.1 Threads

O ponto crítico do design. Três famílias de thread, nenhuma herdando `threading.local()`:

```mermaid
graph TB
    subgraph loop["Event loop do ASGI"]
        R1["rota create_session_v2<br/>resolve tenant_id"]
        R2["rota suggest_squads_v2<br/>resolve tenant_id"]
    end

    subgraph worker["threading.Thread — worker da sessão"]
        W["_run_session_v2(sid, squad, challenge, tenant_id)<br/>CrewRunner(tenant_id=…)"]
    end

    subgraph pools["ThreadPoolExecutor — 3 pools distintos"]
        P1["_spawn · runner.py:2389<br/>one_medido → medindo(usage_id)"]
        P2["_run_wave · deliverable.py:3312<br/>_timed_fragment → _structure_fragment"]
        P3["deliverable.py:2794<br/>fragmentos em lote"]
    end

    subgraph tp["run_in_threadpool — Starlette"]
        T["provider.structured(…)<br/>medindo(usage_id) DENTRO"]
    end

    subgraph sink["Thread daemon do sink — 1 por processo"]
        Q[("queue.Queue<br/>maxsize=1000")]
        D["_dispatch_loop<br/>httpx.Client + breaker"]
    end

    R1 --> W
    W --> P1 & P2 & P3
    R2 --> T
    P1 & P2 & P3 & T -->|"_emit_usage → enqueue (O(1))"| Q
    Q --> D
    D -->|POST| API["api-app<br/>/internal/llm-usage"]
```

**A armadilha, explicitada.** Um `with medindo(...)` em volta de `ex.map(...)` ou de
`await run_in_threadpool(...)` compila, roda, não emite erro e **mede zero** — o
`threading.local()` do worker é outro objeto. É o bug que a docstring de `_spawn`
(`runner.py:2372-2379`) já descreve para o timing, e que o `stream_com_escopo_de_uso` do quali
descreve para o caso análogo em `asyncio`. Por isso o bloco é sempre aberto **dentro** do
callable submetido (`one_medido`, `_timed_fragment`) ou **dentro** da função passada ao
threadpool.

### 3.2 Sequência de uma chamada

```mermaid
sequenceDiagram
    participant M as motor v2 (worker thread)
    participant P as OpenAICompatProvider
    participant E as _emit_usage
    participant L as _medicao (thread-local)
    participant Q as fila
    participant D as despachante

    M->>M: with medindo(usage_id=UsageIdentity(tenant, sid, OP_SPAWN), …)
    M->>L: alvo = {} ; identidade = usage_id
    M->>P: complete(system, user)
    P->>P: chat.completions.create(...)
    P->>E: _emit_usage(on_usage, resp.usage,<br/>provider=self.provider_name,<br/>model=resp.model, response_id=resp.id)
    E->>L: _acumular_usage(usage)      %% timing local — inalterado
    E->>L: identidade?
    alt identidade presente e sink ligado
        E->>E: monta UsageEvent (total = in + out)
        E->>Q: put_nowait  %% ~µs, nunca bloqueia
    else ausente e STRICT
        E-->>M: RuntimeError  %% só em teste
    else ausente
        E->>E: logger.error("usage_scope_missing")
    end
    E->>M: on_usage(...)               %% run_trace — inalterado
    M->>L: sai do medindo → timing.record(kind="usage", …)
    Note over Q,D: assíncrono, fora do caminho crítico
    D->>D: POST com retry / breaker
```

A ordem dentro de `_emit_usage` é **acumular → enfileirar → `on_usage`** (RN-003): a
telemetria local existente não pode passar a depender de a nova funcionar. Cada etapa tem
`try/except` próprio.

---

## 4. Máquina de estados do sink

```mermaid
stateDiagram-v2
    [*] --> FECHADO: init_usage_sink()
    FECHADO --> FECHADO: 2xx → falhas = 0
    FECHADO --> FECHADO: 4xx → log + falhas++<br/>(sem retry — contrato quebrado)
    FECHADO --> FECHADO: 5xx/timeout → até 3 tentativas<br/>backoff 0,25s · 0,75s
    FECHADO --> ABERTO: falhas consecutivas == 5
    ABERTO --> ABERTO: descarta + log<br/>(zero I/O de rede)
    ABERTO --> FECHADO: passaram 30s
    FECHADO --> [*]: close(timeout=3s)
    ABERTO --> [*]: close(timeout=3s)
```

Não há half-open explícito: expirada a janela, o próximo evento é uma tentativa real; se
falhar, `falhas` já está em 5 e o circuito reabre imediatamente. Mesma simplificação do
`ApiAppUsageClient` (`api_app_usage_client.py:96-98`), e o suficiente para o objetivo — que é
não pagar RTT com o `api-app` fora, não recuperar eventos.

**Contrapressão.** `enqueue` usa `put_nowait`; `queue.Full` descarta o evento **novo** e loga
no máximo 1×/30 s (RN-024). Descartar o novo em vez do mais antigo é deliberado: com a fila
cheia, o mais antigo já está sendo despachado, e um `get_nowait` para abrir espaço competiria
com o despachante por lock no caminho crítico do motor.

**Dimensionamento.** 1000 slots × ~300 B ≈ 300 KB. Uma sessão grande gera 100–300 eventos; a
fila só enche se o `api-app` estiver lento **e** houver várias sessões concorrentes — que é
exatamente quando descartar é o comportamento certo.

---

## 5. Extração de tokens por provider

O ponto onde os três caminhos divergem e o único lugar com risco de silenciosamente medir
errado. Tabela normativa:

| Campo do evento | OpenAI-compat (`chat.completions`) | Responses API (`responses.parse`) | Anthropic (`messages.create`) |
| --- | --- | --- | --- |
| `input_tokens` | `usage.prompt_tokens` | `usage.input_tokens` | `usage.input_tokens` |
| `output_tokens` | `usage.completion_tokens` | `usage.output_tokens` | `usage.output_tokens` |
| `cached_tokens` | `usage.prompt_tokens_details.cached_tokens` | `usage.input_tokens_details.cached_tokens` | `usage.cache_read_input_tokens` |
| `cache_write_tokens` | — | — | `usage.cache_creation_input_tokens` |
| `reasoning_tokens` | `usage.completion_tokens_details.reasoning_tokens` | `usage.output_tokens_details.reasoning_tokens` | — |
| `response_id` | `resp.id` | `resp.id` | `msg.id` |
| `model` | `resp.model or self.model` | idem | `msg.model or self.model` |

A extração é feita por **um único helper** `_extrai_tokens(usage) -> dict`, que tenta os dois
nomes de cada par (`prompt_tokens` → `input_tokens`, `prompt_tokens_details` →
`input_tokens_details`), como o quali já faz em `openai_client.py:201-220`. Isso evita três
cópias divergentes e cobre a Responses API sem ramo próprio.

⚠️ **`_Usage` do Anthropic perde dados hoje.** `_anthropic_usage` (`provider.py:877`) monta um
`_Usage(prompt_tokens, completion_tokens)` de dois campos. Precisa ganhar os dois de cache —
senão a economia de prompt caching do Claude fica invisível no ledger. É RN-019, e é a única
mudança desta feature que altera uma classe existente em vez de estendê-la.

**Regra de ausência (RN-018).** Ausente vira `None`, nunca `0` — `_emit_usage` já documenta
isso (`provider.py:213-215`). Mas `input_tokens`/`output_tokens` são obrigatórios no DTO: se
qualquer um for `None`, o evento é **descartado com log**, não enviado com zero. Zero é uma
medição; ausência é "o provider não contou", e confundir os dois faz a soma mentir para baixo.

---

## 6. Strict mode — como a regressão é barrada

```python
# em _emit_usage, depois de _acumular_usage
identidade = getattr(_medicao, "identidade", None)
sink = usage.get_usage_sink()
if sink is None:
    return                      # medição desligada: nada a cobrar
if identidade is None:
    if _STRICT:
        raise RuntimeError(
            f"usage_scope_missing provider={provider} model={model}: "
            "chamada LLM fora de um bloco medindo(usage_id=…)"
        )
    logger.error("usage_scope_missing provider=%s model=%s", provider, model)
    return
```

O predicado tem três guardas em ordem deliberada:

1. **`usage is None`** (já no topo da função) — `StubProvider` e falhas de contagem passam sem
   cobrança. Sem isso, todo teste com stub quebraria (risco A-7 da spec).
2. **`sink is None`** — com `CREW_LLM_USAGE_ENABLED=false`, strict é irrelevante. É o que
   permite os testes de provider isolado (`test_openai_compat_provider.py`,
   `test_anthropic_provider.py`, `test_medindo.py`) seguirem sem alteração.
3. **`identidade is None` + strict** — só aqui levanta.

O teste que dá valor a isso é `test_llm_usage_cobertura_v2.py`: roda uma sessão v2 completa
com provider dublê, `ThreadPoolExecutor` **real** (não mockado — senão a armadilha da §3.1
passa batido) e compara a contagem de eventos **por `operation`** com um dicionário esperado
exato. Um 13º ponto de chamada que nasça sem escopo quebra a suíte; se nascer com escopo mas
com `operation` nova, quebra a contagem exata. Os dois modos de erro ficam cobertos.

---

## 7. Trade-offs

### 7.1 Propagação da identidade *(escolha 1)*

| Opção | Como | Prós | Contras | Veredito |
| --- | --- | --- | --- | --- |
| **A — parâmetro explícito** | `usage_id: UsageIdentity \| None` viaja junto do `sessao` que já existe | Falha ruidosa (parâmetro faltando = erro em teste); testável sem infra; consistente com como `session_id` já viaja | 8 assinaturas tocadas | ✅ **Escolhida** |
| B — `initializer=` do pool | `ThreadPoolExecutor(initializer=_bind, initargs=(usage_id,))` | Zero churn nos call sites internos | Os pools de `deliverable.py:2794,3312` são criados dentro de funções de módulo que **ainda precisariam receber** a identidade para passá-la como `initargs` — move o problema, não resolve. E um pool novo sem `initializer` mede zero em silêncio | ❌ |
| C — `contextvars` + `copy_context()` | Envolver cada `submit`/`map` com `ctx.run` | Propagação automática, inclusive para `asyncio` | Contradiz a escolha documentada do serviço (`provider.py:317-321`); exige embrulhar 3 pontos de submit e todo pool futuro; falha silenciosa se esquecerem | ❌ |

A diferença decisiva é o **modo de falha**. Em A, esquecer a identidade é um erro de
assinatura que o type checker e o teste de cobertura pegam. Em B e C, é um evento que
simplesmente não acontece — a mesma classe de bug que a spec existe para eliminar.

### 7.2 Transporte *(escolha 3)*

| Opção | Latência somada ao caminho crítico | Contras |
| --- | --- | --- |
| Em linha (síncrono no worker) | RTT + até 1 s de backoff, **por chamada LLM**; ~7 s no pior caso | Inviável: 100–300 chamadas por sessão, com SSE ao vivo |
| `db.db_call()` para o loop do ASGI | ~0, mas acopla telemetria ao loop do app e ao guard de deadlock de `db.py:187-209` | Telemetria não deve depender do ciclo de vida do pool asyncpg |
| **Fila + thread daemon** | `put_nowait` ≈ µs | Perde a cauda no shutdown (mitigado: dreno de 3 s, RN-029) | ✅ **Escolhida** |

### 7.3 Um evento por resposta vs. por bloco

Já decidido na spec (D-03), mas a consequência de design merece registro: `complete_tools`
faz 2+ chamadas HTTP ao provedor e **cada uma** vira evento. O `medindo()` continua agregando
para o timing local (campo `rodadas`) — os dois mecanismos passam a discordar de propósito, e
`test_medindo.py` não muda. Quem quiser o número por bloco olha o timing; quem quiser o custo
real olha o ledger.

---

## 8. Ordem de implementação e paralelismo

```mermaid
graph LR
    T1["T1 usage.py<br/>tipos + taxonomia"] --> T2["T2 UsageSink<br/>fila/retry/breaker"]
    T1 --> T3["T3 config<br/>3 envs"]
    T2 --> T4["T4 main.py<br/>init/close + log boot"]
    T1 --> T5["T5 provider.py<br/>medindo + _emit_usage"]
    T5 --> T6["T6 extração<br/>por provider"]
    T5 --> T7["T7 runner v2"]
    T5 --> T8["T8 deliverable v2"]
    T5 --> T9["T9 verification v2"]
    T5 --> T10["T10 rotas triagem"]
    T7 --> T11["T11 sessions v2<br/>tenant na thread"]
    T7 & T8 & T9 & T10 & T11 --> T12["T12 cobertura<br/>+ strict na suíte"]

    style T1 fill:#1f6feb,color:#fff
    style T5 fill:#1f6feb,color:#fff
    style T12 fill:#8957e5,color:#fff
```

Dois gargalos reais: **T1** (todo mundo depende dos tipos) e **T5** (o choke point). Entre
T7–T10 há paralelismo de 4 vias — arquivos disjuntos, nenhuma dependência cruzada. **T12** é
serializado por construção: é o teste que só passa quando os quatro anteriores fecharam.

---

## 9. O que este design NÃO resolve

Registrado para não virar surpresa na execução:

- **Eventos perdidos não voltam.** Sem DLQ, sem buffer em disco. `api-app` fora por 30 s = os
  eventos daquela janela somem, com log. Herdado do quali (D-03 daquela spec).
- **A cauda do shutdown.** SIGTERM no Fargate + dreno de 3 s: a fila pode não esvaziar.
- **`answer()` (E12) fica sem rota.** Instrumentado, mas o chat do hub hoje roda no runner v1
  (`src/routes/sessions.py:659`), fora de escopo. Enquanto isso, `squad_chat` não aparece no
  ledger — é esperado, não é bug.
- **Custo por usuário.** `user_id = null` sempre (D-04). Reverter é trocar uma linha no
  `to_payload` **e** propagar o `x-user-sub` até o worker — que hoje não viaja.
- **Volume.** Se 100–300 eventos por sessão se mostrarem demais para o `api-app`, a resposta é
  endpoint de lote — mudança de contrato, spec própria.

---

## Rastreabilidade design → requisitos

| Seção | Requisitos cobertos |
| --- | --- |
| §1 Fronteiras | RN-023 |
| §2 Interfaces | RN-001 – RN-004, RN-009 – RN-012 |
| §3 Fluxo/threads | RN-003, RN-005, RN-011, RN-012 |
| §4 Máquina de estados | RN-024 – RN-029 |
| §5 Extração | RN-016 – RN-022 |
| §6 Strict | RN-006, RN-031 |
| §7 Trade-offs | D-02, D-05 (spec) |
| §8 Ordem | base do `tasks.md` |
