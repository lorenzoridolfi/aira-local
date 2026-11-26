# Plans — índice

Planos de implementação do backend do Aira sandbox. Cada plano define objetivo, vertical slice mínima, solução proposta, arquivos a criar/modificar e critérios de aceite.

**Prioridade:** P0 bloqueia MVP · P1 alto impacto · P2 polish. Detalhes em [`../plano-estrategico-backend.md`](../plano-estrategico-backend.md).

## P0 — Críticos

| # | Plano | Foco | Esforço |
|---|---|---|---|
| [01](01-persona-generation-pipeline.md) | Pipeline de geração de personas | LLM 5-camadas com structured outputs + anti-mode-collapse + validação psicométrica | 2 semanas |
| [02](02-template-reconciliation.md) | Reconciliação de templates | Unificar slugs FE↔BE; servir `suggested_*` | 2–3 dias |
| [03](03-questionnaire-persistence.md) | Persistência de questionários | Blocos por grupo com scope; CRUD e hidratação em `/quali/forms` | 3–4 dias |
| [04](04-interview-synthesis-pipeline.md) | Pipeline de síntese de entrevista | Respostas individuais → agregação por pergunta → blocos com citações | 2 semanas |

## P1 — Alto impacto

| # | Plano | Foco | Esforço |
|---|---|---|---|
| [05](05-state-hydration-from-backend.md) | Hidratação do ReviewContext via backend | F5-resilient; project_id nas rotas; lookup `aira:last_project_id` | 1 semana |
| [06](06-ai-attribute-suggestions.md) | Sugestões de atributos com IA | Vocabulário controlado; coerência com objetivo/briefing | 3–5 dias |
| [07](07-persona-id-unification.md) | Unificação de `persona_id` | UUID string em todo o stack (FE + BE) | 2 dias |
| [08](08-eval-harness.md) | Eval harness | DeepEval + Evidently + golden Nemotron + LLM-as-judge calibrado | 2 semanas |
| [09](09-observability-prompt-versioning.md) | Observability + prompt versioning | Langfuse self-hosted; DSPy/GEPA para 3 prompts críticos | 1 semana |

## P2 — Otimização

| # | Plano | Foco | Esforço |
|---|---|---|---|
| [10](10-llm-routing-and-caching.md) | LLM routing + caching | LiteLLM task-based; prompt caching estruturado hit-rate >90% | 3–5 dias |

---

## Ordem sugerida de execução

Fases por critério de saída (ver [`../plano-estrategico-backend.md §2`](../plano-estrategico-backend.md)):

- **Fase 0 — fundações** (semanas 1-2): plugar Langfuse + LiteLLM, migrar Postgres, reconciliar templates (**02**), unificar persona_id (**07**).
- **Fase 1 — vertical slice** (semanas 3-5): pipeline de geração (**01**) + eval mínimo v0 (parcial de **08**).
- **Fase 2 — síntese e questionários** (semanas 6-8): **03**, **04**, **06**, **05**.
- **Fase 3 — qualidade observável** (semanas 9-11): **08** completo + **09**.
- **Fase 4 — otimização** (semanas 12+): **10**.
