# Tasks — readout do febraban no apps/web

> **Status: 15/15 concluídas (2026-08-18).** Duas branches:
> `feat/squad-v2-knowledge-slice` (T1 + esta spec) e `feat/readout-do-febraban`
> (o front, commit `540d8897`). Resultado medido: `apps/api-ai-squad`
> **1250 passed / 189 skipped / 0 falhas** + ruff limpo; `apps/web`
> **263 arquivos / 3093 testes / 0 falhas**, `tsc --noEmit` limpo,
> `vite build` OK com o CSS do readout no bundle. Os desvios estão no fim.

Fonte da verdade do desenho: `aira-demo-febraban/frontend/src/features/aira-squad/`
no commit `000d53e`. Regra que governa todo o port, herdada da onda da
biblioteca: **visual do febraban, lógica do web**.

Gate padrão de toda task do front (baseline medido em 18/08 — 24 arquivos /
255 testes / 0 falhas):

```
cd apps/web && pnpm exec vitest run --testTimeout=30000 src/features/aira-squad
cd apps/web && pnpm exec tsc --noEmit
```

Gate padrão do backend:

```
cd apps/api-ai-squad && pytest tests/ -q && ruff check src/
```

⚠️ Há 5 arquivos fora deste escopo com alteração pendente na working tree
(`IdleReset.tsx`, `MjvBottomBar.tsx`, `LibraryView.tsx`, `LibrarySessions.tsx`,
`AppLayout.tsx`). Nenhuma task abaixo os toca. Commitar cedo.

---

## Fase 1 — Base

### T1 [P] — Rota de leitura de slice no motor v2
- **What:** `GET /squad/v2/knowledge/{dossier_slug}/{arquivo}` devolvendo
  `{ref, titulo, markdown}`.
- **Where:** `apps/api-ai-squad/src/v2/routes/knowledge.py` (novo);
  `src/main.py` (registro sob `f"{API_PREFIX}/v2"`, junto do `v2_sessions`).
- **Reuses:** `src/v2/engine/dossier.py:236` `read_slice_for_reader` — já
  existe, já tem a guarda de travessia de caminho. Modelo: o
  `backend/routes/knowledge.py` do demo.
- **Depends on:** —
- **Done when:** a rota responde 200 para uma slice de
  `crew_data/library/knowledge/dossiers/setor-financeiro/` e 404 para o resto.
- **Tests:** `tests/test_v2_knowledge_route.py` — 200 com título+markdown;
  404 em slice inexistente; 404 com `..` no dossiê; 404 com `..` no arquivo.
- **Gate:** `pytest tests/test_v2_knowledge_route.py -q` + `ruff check src/v2/`
- **Requirements:** R-12

### T2 — Tipos do desenho novo em `squad-engine.ts`
- **What:** entram `CommitteeLentes`, `CommitteePlanoAcao`,
  `CommitteePrimeiraAcao`, `CommitteeCriterioSucesso`, `CrisisMapaImpacto`,
  `CrisisAcaoPrioritaria`, `CrisisRecomendacaoEstrategica`, `ReadoutEliminado`,
  `ReadoutFonte` e `getKnowledgeSlice`. Saem `DecisionCouncilData`,
  `StructuredDebateData`, `SyntheticFocusGroupData` e seus tipos-satélite.
- **Where:** `apps/web/src/features/aira-squad/lib/squad-engine.ts`
- **Depends on:** T1 (o caminho da rota é o contrato de `getKnowledgeSlice`)
- **Done when:** `getKnowledgeSlice` chama
  `` `${SQUAD_RUN_BASE}/knowledge/${dossie}/${arquivo}` `` via **`apiFetch` com
  token** (R-13), não via `engineFetch` aberto.
- **⚠ Não pode sair:** `SquadStreamTicket`, `fetchStreamTicket`,
  `mapSquadSessionDetail`, `squadSessionPath`, `SquadPlan`, `SquadPlanPhase`,
  `SquadProgress`. São o transporte do web e não existem no demo.
- **Tests:** `squad-engine.rotas.test.ts` ganha o caso da rota de knowledge;
  os casos existentes continuam verdes.
- **Requirements:** R-04, R-13

### T3 — Higiene de proveniência, ordem das lentes e parágrafos em `readout.ts`
- **What:** entram `cleanRefs`, `refsDoTexto`, `deepCleanRefs`, `conceptKey`,
  `COMMITTEE_LENS_ORDER`, `orderCommitteeMatrix`, `toParagraphs`. Saem
  `isCouncilData`, `isDebateData`, `isFocusGroupData` e os `DeliverableKind`
  `council`/`debate`/`focus`.
- **Where:** `apps/web/src/features/aira-squad/lib/readout.ts`
- **Depends on:** T2
- **Done when:** `deliverableKind` reconhece 4 formas e devolve `"unknown"`
  para as 3 podadas.
- **Tests:** portar `lib/readout.test.ts` do febraban (o web não tem esse
  arquivo hoje). Casos que não podem faltar: `refsDoTexto` ignora citação que
  não é documento; `orderCommitteeMatrix` move a célula junto com o critério;
  `toParagraphs` não quebra em `"ex."` nem pica markdown estruturado.
- **Requirements:** R-01, R-02, R-03, R-14 (parcial)

---

## Fase 2 — Blocos e visualizações

### T4 — `SourceChips` + `FontesProvider`
- **What:** portar `components/SourceChips.tsx` e `SourceChips.test.tsx`.
- **Where:** `apps/web/src/features/aira-squad/components/SourceChips.tsx`
- **Reuses:** `@aira/ui/components/popover` (existe no `aira-ui` do web),
  `readout-print-context` (byte-idêntico), `refsDoTexto` de T3.
- **Depends on:** T2, T3
- **Done when:** o chip é ícone + contagem, o popover mostra a abertura da
  slice rotulada, e no modo impressão o comportamento é o do demo.
- **Tests:** `SourceChips.test.tsx` portado.
- **Requirements:** R-11

### T5 — `readout-blocks.tsx` (a task de maior risco)
- **What:** trazer os blocos novos — `ColumnBands`, `MetricChip`, `Pill`,
  `LabeledBlock`, `TermPair`, `ReadoutTabPanel`, `ReadoutSectionGroup`,
  `levelKey`/`LEVEL_VARIANT`, `TextoComFontes`, rodapé de 120px só na tela.
  Sai `DegradedBanner`.
- **Where:** `apps/web/src/features/aira-squad/components/readout-blocks.tsx`
- **Depends on:** T3, T4
- **⚠ R-08 — o ponto que não pode passar batido:** o febraban emite **texto
  cru** em `TextoComFontes`/`Prose`; o web tem `InlineMarkdown`
  (`readout-inline.tsx`), conserto da MR !237, em **11 slots**. A composição
  correta é `InlineMarkdown(cleanRefs(texto))` seguida de `<SourceChips>` — não
  uma nem outra.
- **Done when:** `grep -c InlineMarkdown readout-blocks.tsx` ≥ 11 **e** os
  blocos novos existem.
- **Tests:** portar `readout-blocks.test.tsx` do febraban; `readout-inline.test.tsx`
  (só do web) continua verde sem edição.
- **Requirements:** R-08, R-15 (parcial)

### T6 [P] — `readout-viz.tsx`
- **What:** entram `QuadrantLabels`, `heatBg`, `scatterPointsEsforco` e os
  ajustes de `PriorityMatrix`/`ScatterMatrix`.
- **Where:** `apps/web/src/features/aira-squad/components/readout-viz.tsx`
- **Depends on:** T3
- **Done when:** `readout-viz.test.tsx` (só do web) continua verde.
- **Requirements:** R-09

### T7 [P] — `ExpandableCard` e `pdfFileName`
- **What:** recuo do corpo por marcador e chevron sem cinza em repouso
  (`a0d5524`, `a9cc813`); `pdfFileName` em `readout-print.tsx` (`document.title`
  vira o nome sugerido do PDF, restaurado na limpeza).
- **Where:** `components/ExpandableCard.tsx`, `components/readout-print.tsx`
- **Reuses:** `displaySquadName` de `lib/engine-squads.ts` — já existe no web.
- **Depends on:** —
- **Tests:** `ExpandableCard.test.tsx` portado; `readout-print.test.tsx` ganha
  os casos de nome de arquivo (com e sem timestamp, timestamp inválido).
- **Requirements:** R-10

---

## Fase 3 — Os 4 entregáveis

### T8 — `OpportunityCommitteeReadout`
- **What:** 689 → ~1208 linhas. 3 seções decisão-primeiro, lentes e parceiro no
  card, riscos por oportunidade, matriz e mapa se lendo juntos
  (`orderCommitteeMatrix` + `conceptKey`), aba de decisão sem repetição.
- **Where:** `components/OpportunityCommitteeReadout.tsx`
- **Depends on:** T5, T6
- **Tests:** portar `OpportunityCommitteeReadout.test.tsx` do febraban.
- **Requirements:** R-05

### T9 — `CrisisCommitteeReadout`
- **What:** 338 → ~750 linhas. Aba "Processo", sentence case nas abas, higiene
  do DS, `leitura_transversal` opcional no contrato.
- **Where:** `components/CrisisCommitteeReadout.tsx`
- **Depends on:** T5, T6
- **Tests:** portar `CrisisCommitteeReadout.test.tsx` do febraban.
- **Requirements:** R-06

### T10 [P] — `IdeationReadout` e `ConceptIdeationReadout`
- **What:** realinhamento de 07-11/08 (higiene do DS; sai o campo que
  perguntava o que o motor já respondia).
- **Where:** `components/IdeationReadout.tsx`, `components/ConceptIdeationReadout.tsx`
- **Depends on:** T5
- **Tests:** os dois `.test.tsx` já existem no web — atualizar pelos do febraban.
- **Requirements:** R-07

### T11 — Export `.md` alinhado
- **What:** os 4 conversores vivos de `readout-markdown.ts` realinhados ao
  desenho novo; saem `decisionCouncilToMarkdown`, `structuredDebateToMarkdown`,
  `syntheticFocusGroupToMarkdown`.
- **Where:** `lib/readout-markdown.ts`
- **Depends on:** T3, T8, T9, T10
- **Done when:** a ordem das lentes no `.md` é a mesma da tela
  (`COMMITTEE_LENS_ORDER` é a fonte única).
- **Tests:** `readout-markdown.test.ts` atualizado pelo do febraban.
- **Requirements:** R-16, R-14 (parcial)

---

## Fase 4 — Poda e fechamento

### T12 — Despacho de 7 para 4, e a poda
- **What:** `DeliverableReadout` perde os 3 `lazy` e os 3 ramos de `pickReadout`,
  e perde as props `degraded`/`panelOk`/`panelTotal`. Apagar
  `DecisionCouncilReadout.tsx`, `StructuredDebateReadout.tsx`,
  `FocusGroupReadout.tsx`, `readouts-other.test.tsx`.
- **Where:** `components/DeliverableReadout.tsx` + as 4 remoções
- **Depends on:** T11
- **Done when:**
  `grep -rn "DecisionCouncilReadout\|StructuredDebateReadout\|FocusGroupReadout\|DegradedBanner" apps/web/src`
  não retorna nada.
- **Tests:** `DeliverableReadout.test.tsx` atualizado pelo do febraban.
- **Requirements:** R-14, R-15

### T13 — Degradação fora do canvas, `FontesProvider` dentro
- **What:** `SquadSessionCanvas.tsx` e `CanvasView.tsx` param de passar
  `degraded`/`panelOk`/`panelTotal` e de marcar a versão degradada no
  histórico; o entregável passa a ser envolvido pelo `FontesProvider` com
  `deliverable.data.fontes`.
- **Where:** `components/SquadSessionCanvas.tsx`, `CanvasView.tsx`
- **Depends on:** T12
- **⚠:** `SquadFilesView.test.tsx` também cita `degraded` — conferir se é a
  mesma superfície ou a lista de arquivos (outra superfície, **fora do escopo**)
  antes de editar.
- **Requirements:** R-15, R-11

### T14 [P] — Fixtures de readout
- **What:** `features/dev/readout-fixtures.ts` atualizado para o dado do
  desenho novo (467 → ~692 linhas).
- **Where:** `apps/web/src/features/dev/readout-fixtures.ts`
- **Depends on:** T2
- **Nota:** o `DevReadoutPreview.tsx` do demo **não** é portado — no web o
  único consumidor das fixtures é `readout-print.test.tsx`.
- **Requirements:** R-05, R-06

### T15 — Gate completo e UAT
- **What:** suíte inteira de `apps/web`, `tsc`, build, e o roteiro de UAT.
- **Depends on:** T13, T14
- **Done when:**
  - `pnpm exec vitest run --testTimeout=30000` — sem falha nova sobre o
    baseline de develop (memória: 260 arquivos / 2954 testes / 0 falhas).
  - `pnpm exec tsc --noEmit` limpo.
  - `pnpm exec vite build` — o CSS do readout entra no bundle (o teste não
    valida CSS; só o build prova).
  - UAT: sessão real do comitê de oportunidades com lentes no card, matriz na
    ordem das lentes, chip de fonte abrindo o trecho, PDF nomeado pela squad.
- **Requirements:** todos

---

## Ordem de execução sugerida

```
T1 ─┐
    ├─ T2 ─ T3 ─┬─ T4 ─┐
    │           ├─ T6 ─┤
    │           └──────┴─ T5 ─┬─ T8 ─┐
T7 ─┘                         ├─ T9 ─┼─ T11 ─ T12 ─ T13 ─┬─ T15
                              └─ T10 ┘                   │
                                          T14 ───────────┘
```

Duas MRs: uma no `apps/api-ai-squad` (T1) e uma no `apps/web` (o resto). A do
backend sobe primeiro ou junto — nunca depois, senão o chip nasce 404.


---

## Desvios do plano (SPEC_DEVIATION)

Registrados no fim porque nenhum deles mudou o escopo entregue — mudaram o
caminho, e dois deles são defeitos que o plano não previa.

### D-A · A poda da T12 foi antecipada para dentro da T2

Remover os tipos das 3 receitas mortas quebra os 3 componentes **no mesmo
instante**: `tsc` acusou 40+ erros em `DecisionCouncilReadout`,
`StructuredDebateReadout` e `FocusGroupReadout` assim que `DecisionCouncilData`
saiu do `squad-engine.ts`. A deleção dos arquivos, dos 3 conversores de markdown
e do despacho virou parte da T2. A T12 ficou só com o que sobrou.

### D-B · O `readout-markdown.ts` foi reescrito, não copiado

O `apps/web` tem uma camada de **primitivas de montagem** (`textLines`,
`boldLines`, `labeled`, `sectionLines`, `listSection`, `groupSection`,
`tableLines`, …) que o `aira-demo-febraban` **não tem** — é a refatoração de
complexidade cognitiva (S3776) que respondeu ao Sonar. Copiar o arquivo do demo
por cima a apagaria e devolveria quatro funções gigantes ao gate.

Os conversores novos foram escritos no idioma do web, com helpers nomeados
(`risksByConceptLines`, `firstActionLines`, `successCriterionLines`,
`actionPlanLines`, `reframingLines`, `conceptLensLines`, `crisisStrategyLines`,
`crisisImpactMapLines`). O `cell` do demo — que escapa `\|` e colapsa quebra de
linha — foi adotado: é melhor que o `replaceAll("|", "/")` que estava lá.

### D-C · Defeito achado: `useAuth()` derrubaria a exportação em PDF

O port inicial do `SourceChips` usava `useAuth()`, como manda a convenção do
web. Mas `readout-print.tsx` monta o documento num **root React separado**
(`createRoot(host)`), fora da árvore do app: nenhum provider chega lá, e
`useAuth` lança quando não encontra o contexto. O "Baixar PDF" quebraria em
produção — e não em teste, porque o teste renderiza o componente direto.

O token passou a viajar no `FontesContext`, com default nulo. Há teste que trava
a ausência de provider.

### D-D · Defeito achado: o `FontesProvider` aninhado zerava o token

O canvas sabe o token; cada readout sabe as suas fontes (`data.fontes`, tipado).
São dois `FontesProvider` aninhados, e o de dentro sobrescrevia o token do de
fora com `null` — **em silêncio**, porque o chip continua aparecendo e só o
popover falharia. O provider passou a herdar do pai o que não recebe.

### D-E · A rota nova quebrou o contrato de "três rotas, e só três"

`tests/v2/test_boot.py` afirma que a v2 expõe exatamente as rotas da
`squad-endpoints-v2`. A quarta rota o fez falhar — que é o comportamento
desejado, e foi assim que a guarda se pagou. A lista virou contrato anotado:
cada rota cita a spec que a pediu.

### D-F · Três testes portados cravavam valores do demo

- **Nome do squad**: o catálogo do `apps/web` renomeia (`opportunity-committee`
  exibe "Ranking de oportunidades", não "Comitê de Oportunidades"). Três testes
  passaram a derivar de `displaySquadName` em vez de cravar a string.
- **Classe do `Badge`**: o DS do web pinta o `default` com `bg-muted`, o do demo
  com `bg-muted/60`. A asserção passou a provar a INTENÇÃO (variante `default`,
  tom neutro, não `text-primary`) — mudar o `Badge` do web repercutiria no app
  inteiro e não é deste escopo.
- **Timeout do `readout-print`**: adotado o teto de 15s do demo no lugar dos 5s
  (ver `feedback_gate_web_timeout_5s_instavel`).

### D-G · Fora do escopo, observado

- Durante a execução, `LibraryView.test.tsx` falhou em 6 testes por alteração
  **não commitada de outra sessão** na working tree (`<LibrarySessions />`
  perdeu as props enquanto o arquivo era esvaziado em 298 linhas). Nada foi
  tocado; ao fim da sessão aquelas mudanças já não estavam na árvore e a suíte
  fechou verde.
- `pnpm exec eslint` continua indisponível no `apps/web` (binário ausente,
  condição conhecida). O gate rodou com `vitest` + `tsc` + `vite build`.
