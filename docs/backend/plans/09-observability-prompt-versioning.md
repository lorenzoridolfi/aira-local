# Plano 09 — Observability + prompt versioning

> **Prioridade:** P1 (mas bloqueia quase tudo — subir junto do Plano 01).
> **Esforço estimado:** 1 semana.
> **Dependências:** nenhuma — pode rodar em paralelo com Plano 01.

---

## Objetivo

Instrumentar o backend com **Langfuse self-hosted** (MIT) para traces, prompt registry versionado, datasets de golden, e scores de eval. Tornar cada geração de persona/entrevista debuggável via `session_id = group_id` e `trace_id`. Eliminar o cenário atual onde uma regressão de qualidade só aparece via reclamação de usuário.

## Vertical slice mínima

**Cenário:** dev roda `POST /groups/:id/generate-personas` em localhost → Langfuse UI mostra trace completo: briefing input, 5 etapas (ABEP, narrativa, OCEAN, axiomas, conhecimento), prompt version usado, token count, latência, custo, output final. Clica em trace → vê cada chamada LLM individual com prompt rendered, output, structured validation pass/fail.

**Critério:** um engenheiro consegue, sem ler código, responder "por que essa persona saiu ruim?" em <5min.

## Solução

### Stack

| Componente | Escolha | Razão |
|---|---|---|
| Observability | **Langfuse self-hosted (MIT)** | Traces + prompt registry + datasets + scores + experiments em **uma** plataforma — evita 3 ferramentas |
| Deploy | Docker Compose no mesmo VPS do backend | Simples, sem lock-in; migração para cloud trivial |
| SDK | `langfuse` Python + `@observe()` decorator | Integração direta com Instructor/LiteLLM/Anthropic |
| Prompt registry | Langfuse Prompts + **git mirror** | Versão única ≠ single point of failure; git é backup/blame trail |
| Trace standard | OpenTelemetry-compatível | Export futuro para Grafana/Honeycomb sem refactor |
| Prompt optimizer | **DSPy + GEPA (ICLR 2026 Oral)** | Prompt-as-program com otimização automática por reflexão textual |
| Dashboards | Grafana lendo Postgres Langfuse | Slicing customizado por tenant/fase |

### Arquitetura de traces

```
session_id   = group_id   (1 grupo = 1 sessão de trabalho do usuário)
trace_id     = job_id     (1 job Temporal = 1 trace)
span         = etapa do pipeline (ABEP, narrativa, OCEAN, axiomas, conhecimento, validação)
generation   = 1 call LLM (com prompt rendered + output + usage + model version)
score        = eval result (ligado ao trace via trace_id)
dataset_item = golden persona (ligado via dataset_run_item)
```

Benefício do `session_id = group_id`: clica no grupo no Langfuse UI → vê **todo** histórico de execuções daquele grupo (regeneração, ajustes, síntese, exports), incluindo quando o usuário re-gerou após editar atributos.

### Prompt registry: Langfuse + git mirror

```
backend/prompts/
├── persona_abep_v1.md         # Fonte git, canonical
├── persona_narrative_v1.md
├── persona_ocean_v1.md
├── persona_axiomas_v1.md
├── persona_knowledge_v1.md
├── interview_response_v1.md
├── interview_aggregation_v1.md
├── interview_block_synthesis_v1.md
├── attribute_suggestion_v1.md
└── registry.yaml              # Mapa prompt_name → version_atual + model_default
```

**Sync bidirecional:**
- PR que muda `.md` → CI job `prompts-sync.yml` faz `langfuse.create_prompt()` com label `staging`
- Merge para main → promote `staging` → `production` via API
- Langfuse UI permite teste/iteração; ao aceitar mudança, engenheiro PR-iza o `.md` correspondente

**Por quê ambos?** Langfuse dá versionamento semântico, A/B e rollback runtime sem redeploy; git dá blame, review, e diff visual. Divergência é impossível porque Langfuse versiona, git é espelho.

### DSPy + GEPA: prompts como programa

Para os 3 prompts críticos (narrativa, axiomas, síntese de bloco), migrar para DSPy `Module`:

```python
class PersonaNarrativeModule(dspy.Module):
    def __init__(self):
        self.generate = dspy.ChainOfThought(PersonaNarrativeSignature)

    def forward(self, briefing, demografia_skeleton, template):
        return self.generate(briefing=briefing, skeleton=demografia_skeleton, template=template)
```

Rodar GEPA trimestralmente contra golden:

```
gepa_optimizer = dspy.GEPA(metric=persona_quality_metric, auto="medium")
optimized = gepa_optimizer.compile(PersonaNarrativeModule(), trainset=golden_humano)
```

Output: prompt otimizado com fewshot selecionado automaticamente. Publicar nova versão em Langfuse com label `gepa_optimized_v{N}`.

### Scores customizados no Langfuse

Cada trace ganha scores (via eval harness do Plano 08):

- `schema_valid` (bool, 0/1)
- `ocean_correlation_rmse` (float)
- `coverage_bloco_texto` (float, 0-1)
- `judge_coherence_anti_valores` (float, Likert 1-5)
- `cost_usd` (float)
- `latency_p95_ms` (int)

Dashboards por fase (persona gen, synthesis, atributos) e por slice (cluster de persona).

## Arquivos a criar/modificar

### Backend
- `backend/observability/__init__.py`
- `backend/observability/langfuse_client.py` — singleton + context manager
- `backend/observability/decorators.py` — `@trace_pipeline_step`, `@trace_llm_call`
- `backend/observability/scores.py` — helpers para enviar scores
- `backend/prompts/registry.yaml` — mapa versão atual
- `backend/prompts/_sync.py` — utilitário sync com Langfuse
- `backend/prompts/*.md` — migrar prompts inline para files (Plano 01 já fez alguns)
- `backend/dspy_modules/persona_narrative.py` — DSPy Module (V2)
- `backend/dspy_modules/persona_axiomas.py`
- `backend/dspy_modules/interview_block_synthesis.py`
- `backend/config.py` — adicionar `LANGFUSE_HOST`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`

### Infra
- `docker-compose.langfuse.yml` — Langfuse + Postgres + ClickHouse (opcional)
- `.github/workflows/prompts-sync.yml` — CI que sincroniza prompts em PRs

### Docs
- `docs/runbooks/langfuse-setup.md` — como subir local + prod
- `docs/runbooks/debugging-trace.md` — protocolo de investigação via trace_id

## Ordem de execução

### Semana 1
1. Docker Compose Langfuse + Postgres local (0.5d)
2. `langfuse_client.py` singleton + `@observe()` em 3 endpoints pilotos (0.5d)
3. Migrar prompts inline para `.md` files (se Plano 01 não fez) (1d)
4. `registry.yaml` + `_sync.py` + CI workflow (1d)
5. Instrumentar pipeline de persona (5 spans) com `session_id=group_id` (1d)
6. Instrumentar pipeline de entrevista (3 spans) (1d)
7. Scores no Langfuse integrados com eval do Plano 08 (1d)
8. Dashboard Grafana básico (custo, latência, error rate) (0.5d)

### Semana 2 (overflow, paralelo com Plano 08 semana 2)
9. DSPy migration do prompt de narrativa (1d)
10. Primeiro rodada GEPA contra golden (0.5d)
11. Runbook debugging-trace com screenshots (0.5d)

## Critérios de aceite

- [ ] Langfuse rodando em `http://localhost:3000` e em VPS staging.
- [ ] 100% dos calls LLM em `persona_generation/` e `interview_synthesis/` têm trace.
- [ ] `session_id=group_id` em todos os traces do grupo.
- [ ] Trace de persona gen mostra 5 spans separados (ABEP, narrativa, OCEAN, axiomas, conhecimento).
- [ ] `registry.yaml` tem todos os 10 prompts com versão semântica.
- [ ] PR que altera `.md` de prompt cria nova versão em Langfuse automaticamente.
- [ ] Engenheiro consegue, via trace_id em log de erro, reproduzir problema em <5min.
- [ ] Dashboard Grafana mostra custo/dia, latência p95, error rate por endpoint.
- [ ] DSPy Module de narrativa roda em paralelo com prompt estático (shadow mode).

## Métricas

| Métrica | Threshold |
|---|---|
| Overhead de tracing | ≤5% latência adicional |
| Trace completude | 100% dos calls LLM |
| Prompt sync staleness | ≤1 commit (git ↔ Langfuse) |
| MTTR de regressão identificada via trace | <30min |
| Score fill rate | ≥95% dos traces têm score após eval |

## Riscos

| Risco | Mitigação |
|---|---|
| Langfuse self-hosted fica off e derruba pipeline | Feature flag `LANGFUSE_REQUIRED=false` em prod; trace best-effort |
| Custo de storage (ClickHouse) cresce fast | Retention 90d traces + amostragem 10% acima |
| DSPy+GEPA gera prompt que quebra schema | GEPA otimiza com metric que inclui schema validation; fallback para prompt anterior |
| Divergência git↔Langfuse (alguém edita só no UI) | CI valida em PR; UI edits rotulados `staging-only` até PR mergear |
| PII em traces (briefing contém dados sensíveis) | Scrubber de PII antes de enviar para Langfuse; docs de compliance |
| Prompt registry explode com versões | Limpeza trimestral; manter só `production` + `staging` + últimas 5 |

## Skills

- `superpowers:dispatching-parallel-agents` para setup Langfuse + migração de prompts
- Memory check: memórias de `project_routes_refactor.md` e `feedback_ux_writing.md`
- `general-purpose` com WebFetch para documentação Langfuse + DSPy

## Referências
- Langfuse self-hosted docs — https://langfuse.com/self-hosting
- DSPy 3.0 docs — https://dspy.ai
- GEPA paper — arXiv:2507.19457 (ICLR 2026 Oral)
- OpenLLMetry spec — OTEL for LLMs
- "Observability for LLM apps" — Chip Huyen blog 2025
