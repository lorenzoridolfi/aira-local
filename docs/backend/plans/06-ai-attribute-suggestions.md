# Plano 06 — Sugestão de atributos AI

> **Prioridade:** P1 — produto depende disso para briefings custom.
> **Esforço estimado:** 1.5 semanas.
> **Dependências:** Planos 01 (estrutura), 02 (templates como base de vocabulário).

---

## Objetivo

Substituir o seed manual de atributos em `ReviewAttributesView` (hoje vazio ou mock) por sugestão LLM contextualizada ao briefing + template + grupo. Atributos AI-generated devem respeitar `AttributeChip` schema (`engenharia-reversa-backend.md §3.3`) e usar **vocabulário controlado** quando aplicável (ABEP, escolaridade, etc.).

## Vertical slice mínima

**Cenário:** usuário cria grupo "donos-veiculos-vibra" com objetivo "validar Auto-Resolve" → clica "Sugerir atributos com IA" → backend retorna 8-12 `AttributeChip` mistos (3-4 demográficos com vocab controlado, 3-4 comportamentais, 2-4 contextuais relacionados ao briefing) → usuário pode aceitar/editar/rejeitar individualmente.

**Critério:** atributos sugeridos passam validação de schema; valores demográficos respeitam vocabulário controlado.

## Solução

### Estratégia híbrida — 3 fontes de atributos

```
Fonte 1: Template seed (zero LLM, instantâneo)
  template.suggested_attributes → 4-6 atributos com category+type+vocab fixo

Fonte 2: AI contextual (LLM)
  Input: briefing.objetivos + template.label + group.description
  Output: 4-8 atributos contextuais ou comportamentais NOVOS
  Modelo: Sonnet 4.6 (precisa entender briefing em PT-BR, gerar slug+label coerentes)
  Structured output: Instructor com schema AttributeChip
  Validação: slug único; values respeitam vocab se category=demographic
  Source field: "ai"

Fonte 3: User-added (manual)
  source: "user"
```

### Vocabulário controlado (validador)

Para `category="demographic"`, valores devem vir de listas canônicas:

```python
DEMOGRAPHIC_VOCABULARIES = {
  "classe": ["D", "C2", "C1", "B2", "B1", "A"],          # ABEP
  "sexo": ["Masculino", "Feminino", "Não-binário", "Prefiro não dizer"],
  "escolaridade": ["Ensino Fundamental Completo", ...],   # ver §4.1
  "estado_civil": ["Solteiro", "Casado", "Divorciado", "Separado", "Viúvo", "União estável"],
  "geracao": ["Baby Boomer", "Geração X", "Millennial", "Geração Z"],
}
```

LLM proposes; validator coerces or rejects.

### Endpoint

```
POST /api/groups/:id/attributes/suggest
  Body: { include_template: true, max_ai: 8 }
  Returns: { suggestions: AttributeChip[], source_breakdown: { template: 5, ai: 7 } }

POST /api/groups/:id/attributes        # accept/save
  Body: { attributes: AttributeChip[] }
```

## Arquivos a criar/modificar

### Backend
- `backend/services/attribute_service/suggester.py` — orquestra 3 fontes
- `backend/services/attribute_service/vocabularies.py` — vocab controlado
- `backend/services/attribute_service/validators.py` — coerce values
- `backend/prompts/attribute_suggestion_v1.md`
- `backend/routes/attributes.py` — endpoints
- `backend/schemas/attribute.py` — Pydantic AttributeChip
- `backend/db/migrations/0005_attributes.py` — `attributes` table com FK group_id
- `backend/tests/attributes/test_suggester.py`
- `backend/tests/attributes/test_vocabularies.py`

### Frontend
- `src/features/review/services/attribute-service.ts`
- `src/features/review/hooks/use-attribute-suggestions.ts`
- Modificar: `src/features/review/ReviewAttributesView.tsx` — botão "Sugerir com IA" + handler
- Modificar: `src/features/review/components/AttributeTable.tsx` — distinguir visualmente `source: "ai"` (badge "Sugerido pela IA") de `source: "schema"` e `"user"`

## Ordem de execução

1. Vocab controlado + validators + testes (1d)
2. Schema Pydantic AttributeChip + migration (0.5d)
3. Serviço Fonte 1 (template seed) — sem LLM, baseline (0.5d)
4. Prompt v1 + Serviço Fonte 2 (AI suggestion) (1.5d)
5. Endpoint suggest + endpoint save (1d)
6. Frontend service + hook (0.5d)
7. UI: botão + popover de sugestões + accept/reject individual (1.5d)
8. Badge visual "Sugerido pela IA" + tooltip (0.5d)
9. Trace no Langfuse + custom score (vocab respect rate) (0.5d)

## Critérios de aceite

- [ ] `POST /attributes/suggest` retorna ≥8 atributos em <8s p95.
- [ ] 100% dos atributos `source="ai"` passam Pydantic validation.
- [ ] 100% dos atributos `category="demographic"` têm valores no vocabulário controlado.
- [ ] Slug é único dentro do grupo (sem duplicatas).
- [ ] UI distingue visualmente `source: "ai"` com badge.
- [ ] Usuário pode editar valor de atributo sem perder o `source` original.
- [ ] Rejeitar sugestão remove sem afetar outras.

## Métricas

| Métrica | Threshold |
|---|---|
| Suggest p95 latência | ≤8s |
| Vocab respect rate (demographic) | 100% |
| Schema validation rate | ≥95% 1ª tentativa |
| Slug uniqueness | 100% |
| User accept rate (telemetria pós-V1) | ≥60% |

## Riscos

| Risco | Mitigação |
|---|---|
| LLM gera slug duplicado ou em camelCase | Validador + retry; lower-kebab-case enforcement |
| Sugestões genéricas demais (não usam briefing) | Eval manual + fewshot no prompt; teste cosine(briefing, attributes) |
| Vocab controlado bloqueia valores válidos não-listados | Permitir override com `source="user"` mantendo flag |
| User accept rate baixo → AI vira ruído | Telemetria + iteração de prompt; aceitar V1 com 60% |

## Skills

- `aira-ux-writing` para badge "Sugerido pela IA" + microcopy
- `superpowers:test-driven-development` para validators de vocab
- `superpowers:dispatching-parallel-agents` para Fonte 1+2 (independentes)
