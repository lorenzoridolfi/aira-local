# Entregável (readout) do aira-demo-febraban no apps/web — especificação

## Problem Statement

O `apps/web` renderiza o entregável da sessão de squad com componentes de
**~30/07**. Entre 05/08 e 12/08 o `aira-demo-febraban` redesenhou esses
componentes por inteiro — 14 commits, ~4.000 linhas líquidas — e nada disso
chegou à plataforma. A [onda anterior](../biblioteca-ui-do-febraban/spec.md)
trouxe a biblioteca; esta traz o documento que a sessão produz.

**O que torna este port urgente, e não cosmético:** o `apps/web` **já roda o
motor do febraban**. `SQUAD_RUN_BASE = "/squad/v2"`
(`lib/squad-engine.ts:644`) aponta para o motor v2 mergeado pela
[MR !334](../squad-endpoints-v2/spec.md). Comparei as chaves JSON emitidas por
`apps/api-ai-squad/src/v2/engine/deliverable.py` × `backend/engine/deliverable.py`
do demo: **idênticas**, salvo duas strings internas de motivo
(`"inexistente"`, `"nao_injetada"`). Ou seja, o `deliverable_data` que chega na
tela já é o do desenho novo — só os componentes de leitura é que são os antigos.
Campos como `lentes`, `primeira_acao`, `eliminados`, `fontes`, `mapa_impacto`,
`acoes_prioritarias` e `recomendacao_estrategica` **chegam e não são lidos**.

### O ponto de partida não é simétrico

Como na onda da biblioteca, copiar os arquivos por cima regrediria a
plataforma. Levantamento arquivo a arquivo:

| Arquivo | Quem está à frente | Natureza da diferença |
| --- | --- | --- |
| `components/OpportunityCommitteeReadout.tsx` | **febraban** | 689 → 1208 linhas. 3 seções decisão-primeiro, lentes/parceiro no card, riscos por oportunidade, matriz e mapa lidos juntos |
| `components/CrisisCommitteeReadout.tsx` | **febraban** | 338 → 750 linhas. Aba "Processo", sentence case nas abas, higiene do DS |
| `components/readout-blocks.tsx` | **febraban** (UI) / **web** (markdown) | febraban: `ColumnBands`, `MetricChip`, `Pill`, `LabeledBlock`, `TermPair`, `ReadoutTabPanel`, `ReadoutSectionGroup`, `levelKey`, rodapé de 120px. web: `InlineMarkdown` em 11 slots (ver R-08) |
| `components/readout-viz.tsx` | **febraban** | `QuadrantLabels`, `heatBg`, `scatterPointsEsforco` |
| `components/ExpandableCard.tsx` | **febraban** | Recuo do corpo por marcador; chevron sem cinza em repouso |
| `components/readout-print.tsx` | **febraban** | `pdfFileName`: o PDF sai como "Nome da squad — dd-mm-aaaa HHhMM" |
| `components/SourceChips.tsx` | **febraban** | Não existe no web. Chip de procedência inline + popover com o trecho |
| `components/DeliverableReadout.tsx` | ambos | febraban: despacho de 7 → 4. web: props `degraded`/`panelOk`/`panelTotal` |
| `lib/readout.ts` | ambos | febraban: `cleanRefs`, `refsDoTexto`, `deepCleanRefs`, `conceptKey`, `COMMITTEE_LENS_ORDER`, `orderCommitteeMatrix`, `toParagraphs`. web: as 3 receitas mortas |
| `lib/readout-markdown.ts` | ambos | febraban: os 4 conversores vivos, realinhados ao desenho novo. web: 936 linhas, das quais 3 conversores de receitas mortas |
| `lib/squad-engine.ts` | **web** (transporte) / **febraban** (tipos de readout) | web: `fetchStreamTicket`, `SquadStreamTicket`, `mapSquadSessionDetail`, `squadSessionPath`, `SquadPlan`, `SquadProgress`. febraban: `CommitteeLentes`, `CommitteePlanoAcao`, `CommitteePrimeiraAcao`, `CommitteeCriterioSucesso`, `CrisisMapaImpacto`, `CrisisAcaoPrioritaria`, `CrisisRecomendacaoEstrategica`, `ReadoutEliminado`, `ReadoutFonte`, `getKnowledgeSlice` |
| `components/readout-inline.tsx` | **web** | Não existe no febraban. É o conserto da [MR !237](../entregavel-estilizacao-readout/spec.md) |
| `components/readout-viz.test.tsx` | **web** | Não existe no febraban |
| `components/DeliverableWorkshopPanel.tsx` | — | **Byte-idêntico** nos dois (734 linhas) |
| `components/readout-print-context.ts` | — | **Byte-idêntico** |
| `lib/gate-readout.ts` | — | **Byte-idêntico** |
| `components/CanvasHeader.tsx` | — | **Byte-idêntico** (o commit que mexeu nele foi revertido em `607ed26`) |

Convenções de import e design system são compatíveis: os dois usam
`@aira/ui/components/*` e `@/lib/utils`, e `popover.tsx` existe nos dois
pacotes `aira-ui`. O atrito do port é de conteúdo, não de plataforma.

### A regressão que um copiar-por-cima causaria

`TextoComFontes` e `Prose` do febraban emitem **texto cru** (`cleanRefs`) nos
slots inline. O `apps/web` tem `InlineMarkdown` (`readout-inline.tsx`), criado
na MR !237 exatamente porque o motor entrega `**negrito**` e bullets nesses
campos e o `ChatMarkdown` — render de **bloco** — produz `<p>` aninhado dentro
de `<h3>`/`<li>`. São **11 pontos de uso** em `readout-blocks.tsx`. Copiar o
arquivo do febraban reintroduz marcação crua na tela. Ver R-08.

## Goals

- [ ] Os 4 entregáveis vivos (Comitê de oportunidades, Workshop de ideação,
      Comitê de crise, Sprint de conceito) renderizam o desenho de 12/08.
- [ ] Todo campo que o motor v2 já emite tem leitor: nenhum dado novo chega e
      morre sem superfície.
- [ ] A procedência (`[fonte: …]`) sai da prosa e vira chip clicável, com o
      backend real por trás — sem entrega inerte.
- [ ] O despacho encolhe de 7 para 4 receitas; o código das 3 mortas sai.
- [ ] O `InlineMarkdown` do web sobrevive ao port.

## Non-Goals

- Mexer no motor v2 (`src/v2/engine/`). O contrato de dados já está certo; a
  única mudança de backend é **uma rota de leitura** (R-12).
- Portar `CanvasView.tsx` do febraban (1017 linhas de diferença): é o
  container de rotas/auth, onde o web está à frente. Só sai dele o que R-11 pede.
- Mexer no caminho 2 do readout (HTML do banco, `crew_visual_artifacts`).
  Ver [readout nativo vence o HTML](../entregavel-estilizacao-readout/spec.md).
- Reabrir o `DeliverableWorkshopPanel` (byte-idêntico).

## Requirements

### Leitura do dado (lib)

- **R-01** — `lib/readout.ts` ganha a higiene de proveniência do febraban:
  `cleanRefs` (tira `[fonte: …]`, converte `[premissa: X]`), `refsDoTexto`
  (só o que é documento: tem `/` e termina em `.md`), `deepCleanRefs`,
  `conceptKey` (join tolerante entre blocos que nomeiam o mesmo conceito).
- **R-02** — `lib/readout.ts` ganha `COMMITTEE_LENS_ORDER` e
  `orderCommitteeMatrix`: a matriz de priorização passa a ser lida na mesma
  ordem das lentes dos cards. A célula é posicional — o índice original viaja
  com o critério, senão a nota troca de coluna.
- **R-03** — `lib/readout.ts` ganha `toParagraphs`: os resumos de fase deixam de
  ser um bloco único de 15+ frases. Precedência: quebras que o motor mandou >
  markdown estruturado passa inteiro > 3 frases por parágrafo. Guarda de
  abreviações pt-BR.
- **R-04** — `lib/squad-engine.ts` ganha os tipos do desenho novo
  (`CommitteeLentes`, `CommitteePlanoAcao`, `CommitteePrimeiraAcao`,
  `CommitteeCriterioSucesso`, `CrisisMapaImpacto`, `CrisisAcaoPrioritaria`,
  `CrisisRecomendacaoEstrategica`, `ReadoutEliminado`, `ReadoutFonte`) **sem
  perder** o transporte do web (`SquadStreamTicket`, `fetchStreamTicket`,
  `mapSquadSessionDetail`, `squadSessionPath`, `SquadPlan`, `SquadProgress`).

### Componentes de leitura

- **R-05** — `OpportunityCommitteeReadout` passa ao desenho de 12/08: 3 seções
  decisão-primeiro, lentes e parceiro no card de conceito, riscos por
  oportunidade, matriz e mapa se lendo juntos, aba de decisão sem repetição.
- **R-06** — `CrisisCommitteeReadout` passa ao desenho de 07/08: aba "Processo",
  sentence case nas abas, higiene do DS.
- **R-07** — `IdeationReadout` e `ConceptIdeationReadout` recebem o realinhamento
  de 07-11/08 (higiene do DS; sai o campo que perguntava o que o motor já
  respondia).
- **R-08** — `readout-blocks.tsx` recebe os blocos novos (`ColumnBands`,
  `MetricChip`, `Pill`, `LabeledBlock`, `TermPair`, `ReadoutTabPanel`,
  `ReadoutSectionGroup`, `levelKey`/`LEVEL_VARIANT`, rodapé de 120px só na
  tela) **preservando `InlineMarkdown` nos 11 slots de texto**. `TextoComFontes`
  e `Prose` combinam as duas leituras: `InlineMarkdown(cleanRefs(texto))` +
  `<SourceChips>`.
- **R-09** — `readout-viz.tsx` ganha `QuadrantLabels`, `heatBg` e
  `scatterPointsEsforco`. `readout-viz.test.tsx` (só do web) continua verde.
- **R-10** — `ExpandableCard` ganha o recuo do corpo por marcador e o chevron
  sem cinza em repouso. `readout-print.tsx` ganha `pdfFileName` — o PDF sai
  como "Nome da squad — dd-mm-aaaa HHhMM", via `document.title`.

### Procedência (D-03)

- **R-11** — `SourceChips` entra: chip **ícone** (não nome) ao lado da frase que
  ele sustenta, popover com a abertura da slice, `FontesProvider` no topo do
  entregável. Só documento vira chip.
- **R-12** — `apps/api-ai-squad` ganha `GET /squad/v2/knowledge/{dossie}/{arquivo}`,
  em `src/v2/routes/knowledge.py`, servindo `dossier.read_slice_for_reader`
  (que **já existe** em `src/v2/engine/dossier.py:236`). Registro sob o mesmo
  prefixo do `v2_sessions`. A guarda de travessia de caminho da função é o
  controle — nenhuma sanitização nova.
- **R-13** — O cliente do front chama a rota com o **token de auth** do web
  (`apiFetch`), não o `engineFetch` aberto do demo.

### Poda (D-01, D-02)

- **R-14** — Saem do web as 3 receitas que nenhum squad emite:
  `DecisionCouncilReadout.tsx`, `StructuredDebateReadout.tsx`,
  `FocusGroupReadout.tsx`, `readouts-other.test.tsx`, os 3 conversores de
  `readout-markdown.ts`, os type-guards `isCouncilData`/`isDebateData`/
  `isFocusGroupData`, os `DeliverableKind` correspondentes e os tipos em
  `squad-engine.ts`. O despacho vai de 7 para 4.
- **R-15** — A degradação sai de toda superfície de UI: `DegradedBanner`, as
  props `degraded`/`panelOk`/`panelTotal` do `DeliverableReadout` e a marca no
  histórico de versões. Os campos `degraded`/`degraded_reason` **continuam** no
  `SquadDeliverable` para quem lê o backend.

### Exportação

- **R-16** — `readout-markdown.ts` realinha os 4 conversores vivos ao desenho
  novo: o `.md` exportado e a tela não podem divergir na ordem das lentes nem
  no conteúdo das seções.

## Success Criteria

- [ ] `pnpm exec vitest run --testTimeout=30000 src/features/aira-squad` verde,
      partindo do baseline medido: **24 arquivos / 255 testes / 0 falhas** no
      escopo de readout.
- [ ] `pnpm exec tsc --noEmit` sem erro novo em `apps/web`.
- [ ] `grep -rn "DecisionCouncilReadout\|StructuredDebateReadout\|FocusGroupReadout\|DegradedBanner" apps/web/src` não retorna nada.
- [ ] `test_v2_knowledge_route.py` prova as 4 condições da rota: 200 com
      título+markdown, 404 em slice inexistente, 404 em `..` no dossiê,
      404 em `..` no arquivo.
- [ ] UAT visual: uma sessão real do comitê de oportunidades mostra lentes no
      card, matriz na ordem das lentes, chip de fonte abrindo o trecho, e o
      "Baixar PDF" nomeia o arquivo com a squad e a data.

## Risks

| Risco | Mitigação |
| --- | --- |
| Perder o `InlineMarkdown` no port do `readout-blocks` | R-08 é requisito explícito; `readout-inline.test.tsx` fica no gate |
| Perder o transporte do web ao portar `squad-engine.ts` | R-04 lista os símbolos que não podem sair; `squad-engine.rotas.test.ts` trava as rotas v2 |
| Sessões antigas (v1) com o dado velho na tela nova | Os campos ausentes caem em `MISSING` ("não disponível"), nunca em `0` — comportamento já projetado no febraban |
| `SourceChips` inerte, como o "Baixar log de auditoria" | R-12 entrega a rota junto; o critério de aceite exige o teste da rota |
| Working tree contestada por sessão concorrente | Há 5 arquivos modificados/untracked fora deste escopo (`IdleReset.tsx`, `MjvBottomBar.tsx`, `LibraryView.tsx`, `LibrarySessions.tsx`, `AppLayout.tsx`) — **não tocar**, e commitar cedo |
