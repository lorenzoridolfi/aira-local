# Tasks: `/quali/:id/research` com dados reais no acesso direto/reload

> Spec: `spec.md` (RAD-01..08) · Design: `design.md` (D1–D5). Frontend-only.
> Gate global: `pnpm --filter web typecheck` + `pnpm --filter web test` (vitest) verdes.
> Convenções: `apps/web` usa vitest. Não reintroduzir mock para resultado real.

## Ordem e dependências

```
T1 ─┐
T2 ─┼─▶ T3 ─▶ T6 ─▶ T7
T4 ─┘   T5
```
T1, T2, T4 são independentes entre si ([P]). T3 depende de T2. T5 depende de T2.
T6 depende de T2. T7 (testes) fecha cobrindo T1–T6.

---

### T1 — `attributeChips` ← `data.amostra` [P]
- **What:** Trocar a fonte de `attributeChips` de `entrevistaResultado?.amostra`
  para `data?.amostra`, mantendo o fallback `MOCK_PERSONA_GROUPS`.
- **Where:** `apps/web/src/features/research/ResearchView.tsx:202-208`
- **Reuses:** `data` (`:152`), `activeClusterId` (`:143`), `MOCK_PERSONA_GROUPS`.
- **Done when:** `attributeChips` lê `data?.amostra?.attributes?.length`; deps do
  `useMemo` = `[data, activeClusterId]`; sem `amostra` cai no mock como antes.
- **Tests:** coberto em T7 (chips presentes via fetched; mock sem amostra).
- **Gate:** typecheck verde.
- **Traceability:** RAD-01, RAD-02, RAD-04.

### T2 — `researchUsers` único e re-wire dos consumidores de persona-list
- **What:** Generalizar `dashboardUsers` → `researchUsers` (mesmo cálculo) e
  apontar para ele todos os consumidores hoje em `activeUsers`: seleção
  (`selectedUser`/`selectedUserIndex`/auto-select), `ResearchSidebar` (`:315` e
  `:437`), selector mobile (`:466`), `DemograficosBlock` (`:430`). `activeUsers`
  permanece apenas como fallback interno de `researchUsers`.
- **Where:** `apps/web/src/features/research/ResearchView.tsx:167-177,240-246,315,430,437,466`
- **Reuses:** `data.personas`, `entrevistaPersonaToProfile` (`:72-94`), `activeUsers` (`:167`).
- **Done when:** existe `researchUsers` (`data.personas` real → map; senão
  `activeUsers`); seleção e sidebars usam `researchUsers`; com personas reais a
  sidebar lista personas reais e auto-seleciona a 1ª; sem resultado real, comporta
  como hoje (mock).
- **Tests:** T7 (sidebar lista personas reais sem contexto SSE; mock no fallback).
- **Gate:** typecheck verde.
- **Traceability:** RAD-05, RAD-07.

### T3 — `RespostasView` coerente com persona real (header + avatar)
- **What:** Com `user` agora real (T2), garantir que header (nome/profissão/idade/
  badges) e `generateAvatar` refletem a persona exibida; ocultar badges de campos
  vazios sem origem no backend (`estadoCivil` string vazia) para não renderizar
  badge em branco.
- **Where:** `apps/web/src/features/research/components/RespostasView.tsx:76-98`
- **Depends on:** T2.
- **Reuses:** match por nome (`:30`), `generateAvatar`.
- **Done when:** persona real selecionada → header e corpo são a **mesma** persona;
  badges vazios (`estadoCivil`/`classe` ausentes) não aparecem como badge em branco;
  `filhos` continua gateado (`:93`).
- **Tests:** T7 (header = persona real; ausência de badge vazio).
- **Gate:** typecheck verde.
- **Traceability:** RAD-06.

### T4 — Confirmar gate demográfico e estados vazios [P]
- **What:** Verificar que, com chips reais (T1), os gráficos do `DemograficosBlock`
  renderizam via `researchUsers`; e que categoria sem chip exibe o estado vazio
  existente sem quebrar.
- **Where:** `apps/web/src/features/research/components/blocks/DemograficosBlock.tsx:22,73,136,177`
  (leitura/verificação; mudança só se gate impedir render com chip real presente)
- **Reuses:** `hasChip`, `chipsByBlock`.
- **Done when:** chips demográficos reais (`sexo`/`idade`/`escolaridade`) destravam
  os gráficos; categoria vazia → "Nenhum atributo…"; nenhuma regressão visual.
- **Tests:** T7 (gráfico visível com chip real; vazio sem chip).
- **Gate:** typecheck verde.
- **Traceability:** RAD-03, RAD-04.

### T5 — Estado vazio sem persona fantasma
- **What:** Confirmar que `isResultadoVazio(fetchedData)` (`:294`) curto-circuita
  antes de render e que, com `researchUsers` vazio, a sidebar de respostas não
  lista persona mock fantasma.
- **Where:** `apps/web/src/features/research/ResearchView.tsx:294-300`
- **Depends on:** T2.
- **Done when:** resultado vazio → tela "ainda não tem resultados"; nenhuma persona
  listada; sem erro de console.
- **Tests:** T7 (resultado vazio → estado vazio, zero personas).
- **Gate:** typecheck verde.
- **Traceability:** RAD-08.

### T6 — Export/Send dropdowns com dados reais (sem regressão)
- **What:** Apontar `users` dos dropdowns de export/send para `researchUsers`
  (`:258,337,349`) e verificar que o export "Dados da amostra"/respostas não quebra
  com `PersonaProfile` de campos parciais; se quebrar, degradar campos ausentes
  (sem reintroduzir mock).
- **Where:** `apps/web/src/features/research/ResearchView.tsx:258,337,349` +
  `components/ResearchDownloadDropdown.*` (verificação)
- **Depends on:** T2.
- **Done when:** export gerado a partir de personas reais; sem exceção/`undefined`
  no PDF; sem regressão para jornada mock.
- **Tests:** T7 (smoke do builder de export com personas reais, se houver teste;
  senão verificação manual documentada).
- **Gate:** typecheck verde.
- **Traceability:** RAD-05 (export).

### T7 — Testes vitest do caminho fetched + gate final
- **What:** Adicionar testes cobrindo o caminho URL/reload (sem `entrevistaResultado`
  no contexto, `useEntrevistaResultados` stubado com `amostra`+`personas`): 3 blocos
  reais, gráficos demográficos visíveis, sidebar com personas reais, `RespostasView`
  header = persona real; e os fallbacks (sem resultado real → mock; vazio → estado
  vazio).
- **Where:** `apps/web/src/features/research/**/*.test.tsx` (novo/estendido)
- **Depends on:** T1–T6.
- **Done when:** novos testes passam; `pnpm --filter web test` + `typecheck` verdes.
- **Tests:** os próprios.
- **Gate:** **vitest + typecheck verdes (gate global).**
- **Traceability:** RAD-01..08 (cobertura).

---

## Cobertura de requisitos

| Requisito | Tasks |
|---|---|
| RAD-01 `attributeChips ← data.amostra` | T1, T7 |
| RAD-02 fallback mock sem amostra | T1, T7 |
| RAD-03 gráficos demográficos reais sob gate | T4, T7 |
| RAD-04 estados vazios por categoria | T1, T4, T7 |
| RAD-05 lista/export ← personas reais | T2, T6, T7 |
| RAD-06 header RespostasView coerente | T3, T7 |
| RAD-07 fallback INITIAL_USERS sem resultado | T2, T7 |
| RAD-08 vazio sem persona fantasma | T5, T7 |

**Total:** 8 requisitos, todos mapeados. 7 tasks (3 com `[P]`: T1, T4 paralelizáveis
com T2).

## Status de execução (2026-06-26)

Todas as tasks **concluídas**. Implementação frontend-only:
- `ResearchView.tsx`: `attributeChips` e `researchUsers` extraídos para helpers puros
  exportados (`resolveAttributeChips`, `resolveResearchUsers`) lendo de `data`;
  `entrevistaPersonaToProfile` exportado; consumidores re-apontados de `activeUsers`
  → `researchUsers` (seleção, sidebars, export/send, dashboard).
- `RespostasView.tsx`: badges do header gateados por valor (sem badge em branco).
- Teste novo `ResearchView.fetched-path.test.ts` (10 casos) cobrindo as derivações.

**Gates:** `pnpm --filter web typecheck` verde; novo teste 10/10 verde.
**Nota:** 2 falhas pré-existentes em `QualiCard.test.tsx` (navegação legada
`/quali/research`, desatualizada desde a migração de rota `892581d`) — **não**
relacionadas a esta mudança (QualiCard não importa os arquivos alterados).
