# [US-030B] Tasks — Progresso Linear na Geração de Personas

## Task 1: Refatorar `calcular_progresso()` para fórmula linear

- **What:** Substituir o cálculo baseado em pesos por contagem linear de etapas. Adicionar campos `etapa_global_atual` e `total_etapas` ao dict retornado.
- **Where:** `apps/api-personas-sinteticas-quali/services/progress.py`
- **Depends on:** —
- **Done when:**
  - `calcular_progresso(1, 2, "narrativa", "Maria")` retorna `progresso_percentual = 50.0` (etapa_global = 11+1 = 12, total = 22, 12/22*100 = 54.5)
  - Todos os campos existentes continuam presentes no retorno
  - Campos novos `etapa_global_atual` e `total_etapas` presentes
  - Retro-compatibilidade: assinatura da função inalterada
- **Tests:** Unit — `tests/test_progress.py`
- **Gate:** `cd apps/api-personas-sinteticas-quali && python -m pytest tests/test_progress.py -v`
- **Traces:** REQ-01, REQ-02, REQ-03

## Task 2: Atualizar testes unitários de progresso

- **What:** Reescrever/adicionar testes em `test_progress.py` para validar: linearidade, campos novos, edge cases (1 persona, skip_perfis, modo_arquivo, sub_etapa desconhecida).
- **Where:** `apps/api-personas-sinteticas-quali/tests/test_progress.py`
- **Depends on:** Task 1
- **Done when:**
  - Testes cobrem: fluxo padrão (11 etapas), skip_perfis (10 etapas), modo_arquivo (12 etapas)
  - Testa linearidade: para 3 personas, etapa K tem progresso = round(K/33*100, 1)
  - Testa campos novos presentes em todo retorno
  - Testa cap em 99.9% (última etapa antes de concluido)
  - Testa sub_etapa_key inexistente retorna progresso 0
- **Tests:** Unit — self-validating
- **Gate:** `cd apps/api-personas-sinteticas-quali && python -m pytest tests/test_progress.py -v`
- **Traces:** REQ-01, REQ-02

## Task 3: Adicionar campos à interface `SSEChunk` no frontend

- **What:** Adicionar `etapa_global_atual` e `total_etapas` (opcionais) à interface TypeScript `SSEChunk`.
- **Where:** `apps/web/src/features/synthetic-users/services/personas-sse.ts`
- **Depends on:** —
- **Done when:**
  - Interface `SSEChunk` contém `etapa_global_atual?: number` e `total_etapas?: number`
- **Tests:** Type check
- **Gate:** `cd apps/web && npx tsc --noEmit`
- **Traces:** REQ-04

## Task 4: Adicionar campos ao `ProcessingMeta` e propagar no consumer

- **What:** Adicionar `etapaGlobalAtual` e `totalEtapas` ao `ProcessingMeta`. Propagar no `updateProcessing()` dentro de `ReviewAttributesView.tsx`.
- **Where:**
  - `apps/web/src/providers/ReviewContext.tsx` — interface `ProcessingMeta`
  - `apps/web/src/features/review/ReviewAttributesView.tsx` — chamada `updateProcessing()`
- **Depends on:** Task 3
- **Done when:**
  - `ProcessingMeta` expõe `etapaGlobalAtual?: number` e `totalEtapas?: number`
  - `updateProcessing()` em ReviewAttributesView propaga `chunk.etapa_global_atual` e `chunk.total_etapas`
- **Tests:** Type check
- **Gate:** `cd apps/web && npx tsc --noEmit`
- **Traces:** REQ-04

## Ordem de Execução

```
Task 1 ──→ Task 2
Task 3 ──→ Task 4

Tasks 1+3 são paralelas [P] (backend e frontend independentes)
Task 2 depende de Task 1
Task 4 depende de Task 3
```

## Resumo

| # | Task | Tipo | Estimativa |
|---|------|------|-----------|
| 1 | Refatorar `calcular_progresso()` | Backend | ~20 linhas |
| 2 | Atualizar testes | Backend | ~60 linhas |
| 3 | Interface `SSEChunk` | Frontend | ~2 linhas |
| 4 | `ProcessingMeta` + propagação | Frontend | ~6 linhas |
