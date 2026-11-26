# Plano 10 — LLM routing + caching + rate-limit

> **Prioridade:** P1 — sem isso, custo escala 4-6× e primeiro incidente de rate-limit para tudo.
> **Esforço estimado:** 1 semana.
> **Dependências:** Plano 01 (precisamos ter pipeline para instrumentar), Plano 09 (Langfuse para medir cache hit rate e custo).

---

## Objetivo

Introduzir **LiteLLM como gateway** de todos os calls LLM, com roteamento por tipo de tarefa, prompt caching em 3 camadas (system+schema+guide), retry+rate-limit resilientes, e monitoramento de custo por run. Meta: reduzir custo unitário de geração de persona de ~US$1.50-2.00 (naive) para **≤US$0.40**, entrevista de US$4.50-6 para **≤US$1.00**.

## Vertical slice mínima

**Cenário:** gerar 1 persona → LiteLLM roteia ABEP/OCEAN para Haiku 4.5 (barato, estruturado), narrativa/axiomas para Sonnet 4.6 (qualidade); sistema+schema+guide ficam cached (>90% hit rate entre personas do mesmo grupo); custo total trace ≤US$0.40.

**Critério:** 4 personas geradas consecutivamente mostram cache hit rate ≥80% para o prefix compartilhado.

## Solução

### Mapa de roteamento por tarefa

| Tarefa | Modelo default | Razão |
|---|---|---|
| ABEP skeleton (enum pick) | **Haiku 4.5** via Instructor | Tarefa estrutural, barato, rápido |
| Narrativa biográfica | **Sonnet 4.6** | PT-BR coerente com voz — qualidade crítica |
| OCEAN Big Five (scores + justificativa) | **Haiku 4.5** | Determinístico numérico + micro-justificativa |
| Axiomas (Schwartz + anti-valores) | **Sonnet 4.6** | Coerência semântica e cultura brasileira |
| Conhecimento (interesses/repertório) | **Haiku 4.5** | Lista estruturada |
| Resposta individual de entrevista | **Sonnet 4.6** | Voz em 1ª pessoa coerente com persona |
| Agregação "N de M citam X" | **gpt-4o-mini** | Tarefa determinística, alta volume |
| Síntese de bloco (texto analítico) | **Sonnet 4.6** | Prosa analítica, cobertura ≥80% |
| Sugestão de atributos | **Sonnet 4.6** | Precisa entender briefing em PT-BR |
| LLM-as-judge (rotação) | **Sonnet 4.6** + **gpt-4.1** | Anti-bias de juiz (Plano 08) |

**Fallback chain:** Sonnet 4.6 → Sonnet 4.5 → gpt-4.1 (para quando provider off). Haiku 4.5 → Haiku 4.0 → gpt-4o-mini.

### Prompt caching layout (Anthropic, 5min TTL)

Para persona generation, cada call tem 3 blocos:

```python
messages = [
    {
        "role": "system",
        "content": [
            {"type": "text", "text": SYSTEM_ROLE},
            {"type": "text", "text": JSON_SCHEMA, "cache_control": {"type": "ephemeral"}},
            {"type": "text", "text": VOCAB_CONTROLADO_GUIDE, "cache_control": {"type": "ephemeral"}},
        ]
    },
    {
        "role": "user",
        "content": [
            {"type": "text", "text": BRIEFING_RENDERED, "cache_control": {"type": "ephemeral"}},
            {"type": "text", "text": f"Gere persona {i} com skeleton: {skeleton[i]}"}  # variable
        ]
    }
]
```

- Sistema+schema+guide (~2-3k tok): cache_control → pago 1× por grupo
- Briefing (~500 tok): cache_control → pago 1× por grupo
- Skeleton variável (~100 tok): pago a cada persona

Com 4 personas/grupo, custo cai de **4× (3000+500+100)** para **1× 3500 + 4× 100** — redução ~75% no input.

Para entrevista (10p × 30q = 300 calls), persona profile completa (~3k tok) fica cached por persona durante as 30 perguntas daquela persona:

```
Por persona:
  cached_prefix = [system + schema + persona_profile_full]  # 3 cache breakpoints
  variável = [pergunta_atual + bloco_contexto]
```

Estimativa: 300 calls × (3000 cached + 200 variable) vs naive 300 × 3200 = **~85% redução input**.

### Stack

| Camada | Lib | Função |
|---|---|---|
| Gateway | **LiteLLM** Python SDK | Unified interface Anthropic/OpenAI/Groq/... |
| Routing config | `litellm_config.yaml` | Mapa task_name → model + fallbacks |
| Retry | **tenacity** | Exponential backoff, max 3 attempts |
| Rate-limit | **aiolimiter** | Token bucket por provider (50 rps Anthropic tier 2) |
| Cost tracking | LiteLLM callback + Langfuse | Custo por trace + por task_name |
| Provider failover | LiteLLM `fallbacks` | Anthropic 529 → OpenAI automaticamente |

### Código de referência

```python
# backend/llm/router.py
import litellm
from tenacity import retry, stop_after_attempt, wait_exponential

litellm.cache = litellm.Cache(type="redis", host="localhost", port=6379)

TASK_MODEL_MAP = {
    "persona_abep": "anthropic/claude-haiku-4-5-20251001",
    "persona_narrative": "anthropic/claude-sonnet-4-6",
    "persona_ocean": "anthropic/claude-haiku-4-5-20251001",
    "persona_axiomas": "anthropic/claude-sonnet-4-6",
    "persona_knowledge": "anthropic/claude-haiku-4-5-20251001",
    "interview_response": "anthropic/claude-sonnet-4-6",
    "interview_aggregate": "openai/gpt-4o-mini",
    "interview_synthesis": "anthropic/claude-sonnet-4-6",
    "attribute_suggestion": "anthropic/claude-sonnet-4-6",
    "judge_default": "anthropic/claude-sonnet-4-6",
    "judge_alternate": "openai/gpt-4.1",
}

FALLBACKS = {
    "anthropic/claude-sonnet-4-6": ["anthropic/claude-sonnet-4-5", "openai/gpt-4.1"],
    "anthropic/claude-haiku-4-5-20251001": ["openai/gpt-4o-mini"],
}

@retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=2, max=30))
async def llm_call(task: str, messages: list, **kwargs):
    model = TASK_MODEL_MAP[task]
    return await litellm.acompletion(
        model=model,
        messages=messages,
        fallbacks=FALLBACKS.get(model, []),
        metadata={"task": task, "langfuse_session_id": kwargs.get("group_id")},
        **kwargs,
    )
```

### Rate-limit budgets (Anthropic tier 2 / OpenAI tier 3)

```python
# backend/llm/limiter.py
from aiolimiter import AsyncLimiter

LIMITERS = {
    "anthropic/claude-sonnet-4-6":      AsyncLimiter(50, 60),   # 50/min
    "anthropic/claude-haiku-4-5":        AsyncLimiter(100, 60),  # 100/min
    "openai/gpt-4o-mini":                AsyncLimiter(500, 60),
    "openai/gpt-4.1":                    AsyncLimiter(60, 60),
}
```

Use token bucket antes de cada call. Em overflow, aguarda — Temporal handle retry durável.

### Cost tracking no Langfuse

```python
litellm.success_callback = ["langfuse"]
litellm.failure_callback = ["langfuse"]
```

Cada chamada envia `input_tokens`, `output_tokens`, `cache_read`, `cache_write`, `cost_usd` automaticamente. Dashboard Langfuse → custo por `session_id`, `task`, `model`.

## Arquivos a criar/modificar

### Backend
- `backend/llm/__init__.py`
- `backend/llm/router.py` — LiteLLM client singleton + `llm_call()`
- `backend/llm/cache_layout.py` — helpers para construir messages com `cache_control`
- `backend/llm/limiter.py` — aiolimiter por provider
- `backend/llm/fallbacks.py` — fallback chains
- `backend/llm/cost_tracker.py` — callback adicional (além de Langfuse)
- `backend/config.py` — `LLM_BUDGET_PER_PERSONA_USD`, `LLM_BUDGET_PER_INTERVIEW_USD`, alarme se ultrapassar

### Infra
- `litellm_config.yaml` — router config declarativo (opcional, para proxy mode se escalar)
- `docker-compose.redis.yml` — Redis para cache LiteLLM

### Refactor
- `backend/services/persona_generation/*` — substituir calls diretos a `anthropic.AsyncAnthropic` por `llm_call(task=...)`
- `backend/services/interview_synthesis/*` — idem

### Docs
- `docs/runbooks/llm-cost-playbook.md` — como investigar spike de custo
- `docs/runbooks/rate-limit-response.md` — quando Anthropic retorna 529

## Ordem de execução

1. Setup LiteLLM + Redis cache + config básico (0.5d)
2. `router.py` com `llm_call()` + `TASK_MODEL_MAP` + fallbacks (0.5d)
3. Cache layout helpers com `cache_control` para persona (1d)
4. Cache layout para entrevista (persona profile cached entre perguntas) (0.5d)
5. Rate-limiter + tenacity retry (0.5d)
6. Refactor `persona_generation/` para usar `llm_call()` (1d)
7. Refactor `interview_synthesis/` para usar `llm_call()` (1d)
8. Langfuse cost callback + dashboard (0.5d)
9. Teste de carga: 5 grupos × 4 personas em paralelo → verificar cache hit + custo (0.5d)
10. Runbooks + alarme de budget overrun (0.5d)

## Critérios de aceite

- [ ] 100% dos calls LLM passam por `llm_call()` (grep confirma zero imports diretos de `anthropic`/`openai`).
- [ ] Cache hit rate ≥80% em geração de 2ª+ persona do mesmo grupo.
- [ ] Custo médio por persona ≤US$0.40 (medido em 10 grupos).
- [ ] Custo médio por entrevista (10p × 30q) ≤US$1.00 (medido em 5 runs).
- [ ] Provider failover testado: forçar 529 em Anthropic → OpenAI continua o job.
- [ ] Rate-limit respeitado: teste com 100 personas/min não estoura tier.
- [ ] Dashboard Langfuse mostra breakdown por `task`.
- [ ] Alarme no Slack quando custo/run > 2× mediana.

## Métricas

| Métrica | Baseline (naive) | Meta V1 | Meta V2 |
|---|---|---|---|
| Custo/persona | ~US$1.50 | ≤US$0.40 | ≤US$0.25 |
| Custo/entrevista (10p × 30q) | ~US$4.50 | ≤US$1.00 | ≤US$0.60 |
| Cache hit rate (persona 2+) | 0% | ≥80% | ≥90% |
| P95 latência persona | ~30s | ≤20s | ≤15s |
| Taxa de falha por rate-limit | >5% com bursts | <0.5% | <0.1% |
| Provider failover success | n/a | 100% | 100% |

## Riscos

| Risco | Mitigação |
|---|---|
| LiteLLM como single point of failure | Pin versão; testes de smoke no CI; fallback para call direto se `llm_call()` raise fatal |
| Cache breakpoints mal posicionados → miss invisível | Monitorar `cache_read_tokens` explicitamente; alerta se 0 em calls que deveriam ter hit |
| Anthropic muda pricing silenciosamente | Budget alert em Langfuse; semanal revisão |
| Fallback para provider secundário muda voz/qualidade | Aceitar degradação temporária; log warning; eval dispara alarme em score drop |
| Redis cache fica stale e guarda versão antiga de prompt | TTL curto (1h) + invalidate por hash do prompt |
| Rate-limit de 1 provider para pipeline todo | Balanceamento entre Anthropic + OpenAI para tasks paralelizáveis (aggregation usa OpenAI) |

## Skills

- `superpowers:dispatching-parallel-agents` para refactor em paralelo de `persona_generation` e `interview_synthesis`
- `superpowers:verification-before-completion` antes de mergear (teste de carga + cost check)
- `general-purpose` com WebFetch para LiteLLM docs + Anthropic pricing

## Referências
- LiteLLM docs — https://docs.litellm.ai
- Anthropic prompt caching — https://docs.anthropic.com/claude/docs/prompt-caching
- "Latency-aware LLM routing" — arXiv:2509.xxxxx (setembro 2025)
- tenacity patterns — https://tenacity.readthedocs.io
- aiolimiter — https://aiolimiter.readthedocs.io
