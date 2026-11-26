# Plano 02 — Reconciliação de templates de pesquisa

> **Prioridade:** P0 — onboard quebrado sem isso.
> **Esforço estimado:** 0.5 semana.
> **Dependências:** nenhuma (pode rodar em paralelo com outros P0).

---

## Objetivo

Eliminar a divergência entre slugs de template do frontend (hoje em `src/features/quali-research/templates.ts` + wizard `TemplateStep`, catálogo também usado por `ObjectiveSheet`) e do backend (`backend/templates/*.md`, slugs canônicos). Frontend deve passar a consumir templates do backend como **fonte única**, eliminando hard-codes.

## Vertical slice mínima

**Cenário:** usuário entra em `/quali/setup` → no `TemplateStep` o frontend faz `GET /templates` → cards populam com dados reais do backend → seleciona "Percepção de marca" → `review.template = "percepcao-marca"` (slug, não label) → backend recebe `template_slug` canônico ao criar a pesquisa quali.

**Critério:** Zero strings hardcoded de template label/slug em componentes React. Backend é a fonte única.

## Solução

### Contrato de API
```
GET  /api/templates                     → ResearchTemplate[]
GET  /api/templates/:slug               → ResearchTemplate
ResearchTemplate {
  slug: string                          // canonical: "percepcao-marca"
  label: string                         // humano: "Percepção de marca"
  category: string                      // "validacao" | "exploratoria" | etc.
  description: string                   // 1-2 frases
  default_participants: number
  suggested_objectives: string[]
  suggested_attributes: { label, category, type }[]
  suggested_questions: string[]
  body_md: string                       // texto completo do md
}
```

### Slugs canônicos (decisão)

A partir de hoje, **5 slugs oficiais** existem:

| Slug | Label humana atual no FE | Status |
|---|---|---|
| `percepcao-marca` | "Percepção de marca" | OK no backend |
| `teste-conceito` | "Teste de proposta de valor / conceito" | renomear label no FE |
| `jornada-compra` | "Comportamento de consumo de produto / conteúdo / serviço" | renomear label no FE |
| `descoberta-segmentos` | "Descoberta de segmentos comportamentais" | **criar template no backend** |
| `exploratoria-livre` | "Outros" | renomear label no FE |

### Cache do frontend

`templates` raramente muda → cachear no `localStorage` com TTL 1h, fallback à última versão se backend offline.

## Arquivos a criar/modificar

### Backend
- Modificar: `backend/templates/percepcao-marca.md` — confirmar `default_participants`, completar `suggested_questions`
- Criar: `backend/templates/descoberta-segmentos.md` — novo template (5º slug)
- Modificar: `backend/routes/templates.py` — confirmar `GET /templates` retorna lista completa
- Adicionar: `backend/tests/test_templates_endpoint.py` — checa 5 slugs presentes

### Frontend
- Criar: `src/features/templates/services/template-service.ts` — fetch + cache
- Criar: `src/features/templates/types.ts` — `ResearchTemplate` typed
- Criar: `src/features/templates/hooks/use-templates.ts` — React Query ou SWR
- Modificar: `src/features/quali-research/templates.ts` — remover catálogo hardcoded, re-exportar do hook
- Modificar: `src/features/quali-research/steps/TemplateStep.tsx` — consumir hook diretamente
- Modificar: `src/features/quali-research/ObjectiveSheet.tsx` — popular prefills via `suggested_*` do backend
- Modificar: `src/providers/ReviewContext.tsx` — campo `template` já existe; validar contra slugs do backend
- Modificar: `src/mocks/template-mocks.ts` (se existir) — fallback offline opcional

## Ordem de execução

1. Backend: confirmar 4 templates existentes, criar 5º (`descoberta-segmentos`) (0.5d)
2. Backend: testar `GET /templates` retorna todos (0.5d)
3. Frontend: serviço + hook + tipos (0.5d)
4. Frontend: integrar `TemplateStep` + `ObjectiveSheet` com o hook (0.5d)
5. Smoke test E2E em `/quali/setup` → confirmar `template` salvo em `ReviewContext` usa slug canônico (0.5d)
6. Atualizar `engenharia-reversa-backend.md §7.2` com matriz oficial (0.5d)

## Critérios de aceite

- [ ] `GET /api/templates` retorna 5 templates com schema completo.
- [ ] `src/features/quali-research/templates.ts` não tem catálogo hardcoded (re-exporta do hook).
- [ ] Selecionar template no `TemplateStep` popula `suggested_objectives` em `ObjectivesStep`.
- [ ] Backend recebe `template_slug` canônico ao criar projeto (não a label).
- [ ] Cache localStorage TTL 1h funciona offline.
- [ ] Documentação `engenharia-reversa-backend.md §7.2` reflete matriz oficial.

## Métricas

| Métrica | Threshold |
|---|---|
| `GET /templates` p95 latência | ≤200ms |
| Cache hit rate | ≥95% após primeiro fetch do dia |
| Templates servidos sem erro | 100% |

## Riscos

| Risco | Mitigação |
|---|---|
| Frontend deploy antes do backend → quebra modal | Adicionar fallback hardcoded por 1 release; remover na sprint seguinte |
| Templates novos quebram parsing YAML frontmatter | Validador no startup do backend; teste `test_templates_loadable` |

## Skills

- `aira-ux-writing` para revisar labels finais em PT-BR (sentence case, sem uppercase)
- `superpowers:test-driven-development` para o validador de YAML
