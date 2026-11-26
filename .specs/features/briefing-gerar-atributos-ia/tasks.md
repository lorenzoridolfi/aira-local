# Tasks — Briefing gera atributos via IA

> Spec: [spec.md](./spec.md) · Design: [design.md](./design.md)
> Status: **T1–T5 concluídas e verificadas (typecheck 0 + vitest 6/6)** · T6 (E2E manual) pendente do ambiente rodando
> Legenda: `[P]` = paralelizável (sem dependência com outras `[P]` da mesma onda)

## Status de execução (2026-06-25)
- ✅ **T1** — backend: `gerar_atributos` repassa `nome_grupo`/`perfil_personas`/`contexto_produto` (services/persona.py + routes/personas.py). `py_compile` ok.
- ✅ **T2** — tipos `AtributosPayload`/`AtributosResponse`/`CategoriaAtributos`/`AtributoGerado` em personas-api.ts.
- ✅ **T3** — util `map-atributos-to-chips.ts` + teste vitest (6/6 verde).
- ✅ **T4** — `handleBriefingContinue` async: chama IA, mapeia, regera-e-substitui, loading + toast de erro.
- ✅ **T5** — `BriefingStep` com `isSubmitting` (spinner "Gerando…" nos 2 botões Continuar).
- ⏳ **T6** — verificação E2E manual (AC-01..05): requer web dev server + api-personas com chaves LLM + RDS via VPN. Gates automáticos (tsc --noEmit = 0, vitest = 6/6) passam.

## Onda 1 — Backend + Tipos front (paralelas)

### T1 [P] — Backend: repassar contexto/nome ao gerar_atributos
- **What:** Threadar `nome_grupo`, `perfil_personas`, `contexto_produto` da rota até
  `GeradorPersonas._gerar_atributos` (hoje descartados em `services/persona.py:449`).
- **Where:**
  - `apps/api-personas-sinteticas-quali/services/persona.py` — assinatura + chamada de
    `gerar_atributos` (ver snippet em design.md).
  - `apps/api-personas-sinteticas-quali/routes/personas.py:152` — passar `payload.nome_grupo`,
    `payload.perfil_personas`, `payload.contexto_produto`.
- **Reuses:** `schemas.AtributosPayload` (já tem os campos), `_gerar_atributos` (já usa).
- **Depends on:** —
- **Done when:** POST `/personas/gerar-atributos` com `contexto_produto` preenchido retorna
  `resumo_contexto_produto` não-vazio refletindo o contexto; chamadas sem os novos campos
  continuam funcionando (params default `None`).
- **Tests:** unit do serviço se existir suíte pytest; senão verificação manual via curl/log.
- **Gate:** import/sintaxe ok (`python -c "import services.persona, routes.personas"` no venv 3.13); app sobe.

### T2 [P] — Frontend: estender tipos do gerarAtributos
- **What:** Completar `AtributosPayload` e adicionar `AtributosResponse` +
  `CategoriaAtributos` + `AtributoGerado`; tipar retorno de `gerarAtributos`.
- **Where:** `apps/web/src/features/synthetic-users/services/personas-api.ts` (`:26-30`, `:142`).
- **Reuses:** `apiFetch`.
- **Depends on:** —
- **Done when:** `gerarAtributos` retorna `Promise<AtributosResponse>`; `tsc` sem erros.
- **Tests:** — (cobertura via T3/T4).
- **Gate:** `pnpm -C apps/web typecheck` (ou `tsc --noEmit`) passa.

## Onda 2 — Mapeador (depende de T2)

### T3 — Frontend: util mapAtributosToChips + teste
- **What:** Criar função pura que converte `AtributosResponse.categorias[].atributos[]` →
  `AttributeChip[]` (regras de category/type/source na tabela §5 da spec / design.md).
- **Where:**
  - `apps/web/src/features/review/lib/map-atributos-to-chips.ts`
  - `apps/web/src/features/review/lib/__tests__/map-atributos-to-chips.test.ts`
- **Reuses:** `AttributeChip` (`features/review/types.ts`), padrão de teste de
  `features/research/lib/__tests__/chip-parsers.test.ts`.
- **Depends on:** T2.
- **Done when:** mapeia comportamentais→`behavioral`, demográficos→`demographic`, ids B2B→`b2b`;
  `value = tags.join(", ")`; `faixa_etaria`→`range`; `source="ai"`.
- **Tests (vitest):** casos B2C (comportamental+demográfico), B2B (gera bloco `b2b`),
  tags vazias→`freetext`, `faixa_etaria`→`range`.
- **Gate:** `pnpm -C apps/web test map-atributos` verde + typecheck.

## Onda 3 — Wiring da view (depende de T2, T3) e UI (depende de T4)

### T4 — Frontend: handleBriefingContinue assíncrono (chama IA + mapeia)
- **What:** Tornar `handleBriefingContinue` async: chamar `personasApi.gerarAtributos`,
  mapear via `mapAtributosToChips`, gravar chips no primeiro grupo (`setGroupAttrs`),
  criar/atualizar grupo e avançar; estado `isGeneratingAttrs`; erro → `toast.error` + permanecer.
- **Where:** `apps/web/src/features/review/ReviewAttributesView.tsx` (`handleBriefingContinue`
  `:134`; remover dependência de `MOCK_ATTRIBUTES` como fonte primária — manter só como
  fallback de edit flow se necessário); usar `useAuth().accessToken`.
- **Reuses:** `personasApi.gerarAtributos` (T2), `mapAtributosToChips` (T3), `toast` (sonner),
  `setGroupAttrs`/`getGroupAttrs` existentes.
- **Depends on:** T2, T3.
- **Done when:** ao clicar Continuar, a chamada ocorre; sucesso popula `AttributesStep` com
  chips da IA; reentrar+editar+Continuar **regera e substitui** (D3); erro mantém no briefing.
  `tipo_publico` derivado: `audience==='b2b' ? 'B2B' : 'B2C'`. `contexto_produto` = `contexto.trim()||null`.
- **Tests:** verificação manual (T6); componente sem suíte dedicada.
- **Gate:** typecheck + lint do arquivo; sem `MOCK_ATTRIBUTES` órfão causando warning.

### T5 — Frontend: loading no botão Continuar do BriefingStep
- **What:** Prop `isSubmitting?: boolean`; botões Continuar (header md+ e bottom bar mobile)
  `disabled` + spinner + label "Gerando…".
- **Where:** `apps/web/src/features/review/steps/BriefingStep.tsx` (`:77` e `:232`); passar
  `isSubmitting={isGeneratingAttrs}` em `ReviewAttributesView.tsx:280`.
- **Reuses:** `Button` (@aira/ui), `Loader2` (lucide-react).
- **Depends on:** T4.
- **Done when:** durante a geração o botão mostra spinner e fica desabilitado; volta ao normal
  em sucesso/erro.
- **Tests:** verificação manual (T6).
- **Gate:** typecheck + lint.

## Onda 4 — Verificação

### T6 — Verificação E2E manual em /personas/briefing
- **What:** Validar AC-01..AC-05 da spec rodando o app.
- **Where:** `http://localhost:5173/personas/briefing` (web) + api-personas local.
- **Depends on:** T1, T4, T5.
- **Done when:**
  - AC-01: briefing B2C gera atributos derivados do texto (≠ mock).
  - AC-02: B2B gera os 4 atributos profissionais (bloco Profissional, `category="b2b"`),
    sem duplicidade (DSGN-04).
  - AC-03: editar briefing + Continuar regera e substitui.
  - AC-04: `contexto_produto` influencia (resumo/atributos coerentes).
  - AC-05: falha do LLM → toast + permanece no briefing.
- **Tests:** roteiro manual (considerar skill `/verify`).
- **Gate:** todos os AC observados; sem erros no console do front nem 500 no back.

## Grafo de dependências

```
T1 [P] ─────────────────────────────┐
T2 [P] ──▶ T3 ──▶ T4 ──▶ T5 ──┐      │
                              ▼      ▼
                              T6 ◀───┘
```

## Notas de execução

- Node 24 (nvm) p/ web; venv Python 3.13 p/ api-personas (memórias de ambiente).
- Front testa com **vitest** (`vi.fn()`), não jest.
- Commits atômicos por tarefa; MRs miram `develop`.
