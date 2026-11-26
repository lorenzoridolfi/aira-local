# Sugestão de objetivo na criação da pesquisa (perfil demo-febraban)

**Escopo:** Medium — feature clara, ≤10 passos. Design e Tasks ficam inline
(sem `design.md` / `tasks.md`).

## Problem Statement

Na home, o perfil `demo-febraban` tem o bloco `ChallengeSuggestions`: um
accordion "ghost" ("Me sugira um desafio") que abre cards prontos e, ao toque,
preenche o `PromptBar` para revisão. É o que tira o visitante do totem da folha
em branco.

No wizard de criação da pesquisa de personas (`/quali/setup`, passo **"Defina o
objetivo"**) não existe nada equivalente: o campo **Objetivo** de cada grupo
abre vazio, com apenas um placeholder. Para o demo da Febraban Tech isso quebra
o roteiro — quem apresenta precisa digitar (ou colar) o objetivo na frente da
plateia.

Queremos o mesmo gesto da home dentro do passo de objetivo, com um texto pronto
sobre oferta de crédito personalizada via Open Finance, **visível apenas** para
o perfil `demo-febraban`.

## Goals

- [ ] Um gatilho "Me sugira um objetivo" abaixo do campo Objetivo de **cada**
      grupo de personas, no passo "Defina o objetivo".
- [ ] Ao tocar no card, o texto preenche o campo Objetivo **daquele grupo** —
      nunca envia nem avança o wizard sozinho.
- [ ] Layout reconhecível como o mesmo da home: accordion ghost fechado por
      padrão + card com título, contexto em peso normal e fecho em negrito.
- [ ] Nada muda para quem está fora do perfil (o padrão): sem o gatilho, sem
      nó extra na árvore.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Chips de tema (`PillToggleGroup`) | As sugestões daqui não se dividem por tema. Decisão do usuário. |
| Sugestões além das especificadas em R-01 | A lista é dado — acrescentar é editar `OBJECTIVE_SUGGESTIONS`, não o componente. Não inventamos conteúdo. |
| Sugestão no passo "Personas" ou "Template" | O texto é um **objetivo de pesquisa**; só o passo de objetivo o recebe. |
| Ligar a flag `demo_febraban` em novas contas | Já existe (`demo@febraban2026.com.br` no RDS de dev). Nada de migração aqui. |
| Backend / geração do objetivo por IA | O texto é estático, versionado no front. |
| Alterar `ChallengeSuggestions` ou a home | Só a extração do card compartilhado toca esse arquivo (R-04); comportamento idêntico. |

---

## User Stories

### P1: Objetivo sugerido no passo de objetivo ⭐ MVP

**User Story**: Como apresentador do demo da Febraban Tech, quero um objetivo de
pesquisa pronto no passo "Defina o objetivo", para preencher o campo com um
toque em vez de digitar na frente da plateia.

**Acceptance Criteria**:

1. WHEN a conta está no perfil `demo-febraban` E o wizard está no passo "Defina
   o objetivo" com ao menos um grupo THEN o sistema SHALL renderizar, abaixo do
   `Textarea` de Objetivo de cada grupo, um gatilho **"Me sugira um objetivo"**,
   fechado por padrão.
2. WHEN o gatilho de um grupo é aberto THEN o sistema SHALL revelar **um card
   por sugestão de R-01** — hoje "Oferta de crédito personalizada" e "Seguro
   contextual" —, cada um com o contexto em peso normal e o fecho
   (`O objetivo é entender…`) em negrito, sem chips de tema.
3. WHEN um card é acionado THEN o sistema SHALL gravar no campo Objetivo **do
   grupo daquele gatilho** o parágrafo integral **daquele card**, exatamente
   como especificado em R-01 — e SHALL manter os objetivos dos demais grupos
   intactos.
4. WHEN o card é acionado sobre um campo já preenchido THEN o sistema SHALL
   **substituir** o conteúdo (o gesto é "me dê um objetivo", não "acrescente").
5. WHEN o card é acionado THEN o sistema SHALL NOT disparar `onRun` nem avançar
   de passo — o preenchimento é para revisão.

### P2: Exclusividade do perfil

**User Story**: Como responsável pelo produto, quero a sugestão restrita ao
perfil do demo, para que nenhuma outra conta veja um objetivo do setor
financeiro num wizard genérico.

**Acceptance Criteria**:

1. WHEN a flag `demo_febraban` está desligada ou ausente THEN o sistema SHALL
   NOT renderizar o gatilho nem o card em passo algum.
2. WHEN o gate é avaliado THEN o sistema SHALL usar `useIsDemoFebraban()`
   (`@/providers/demo-profile`) — nunca `useCanUseFeature("demo_febraban")`
   com a string solta.

---

## Requirements

**R-01 — Textos das sugestões (contrato literal).**
Os parágrafos preenchidos no campo Objetivo são, integralmente:

*Oferta de crédito personalizada*

> Testar a proposta de valor de uma oferta de crédito personalizada, gerada
> automaticamente a partir dos dados que o cliente já compartilha via Open
> Finance. O objetivo é entender se o cliente perceberia valor real em receber
> uma condição de crédito sob medida logo após autorizar o compartilhamento de
> dados e mapear as principais objeções antes de decidir migrar ou portar o
> crédito.

*Seguro contextual*

> Testar a proposta de valor de um seguro oferecido no exato momento de uma
> transação bancária (por exemplo, ao contratar um empréstimo ou fazer uma
> compra maior), sem precisar buscar isso separadamente. O objetivo é entender a
> percepção de utilidade e confiança nessa oferta contextual, e medir a intenção
> de contratação comparada à forma como o cliente contrata seguro hoje.

Cada card exibe o seu texto quebrado em duas partes — a 1ª frase como `context`
(peso normal) e a 2ª como `question` (negrito). A função que remonta o
parágrafo (`context + " " + question`) é a **única** fonte do que vai ao campo:
não existe terceiro campo com o texto duplicado, pelo mesmo motivo documentado
em `challenge-suggestions.ts`.

**R-02 — Gate.** `useIsDemoFebraban()` decide a montagem, dentro de
`ObjectivesStep`. `demo_febraban` **não** entra em `DEFAULT_ON`.

**R-03 — Limite do campo.** O campo Objetivo tem `maxLength={2000}`
(`OBJETIVO_MAX_CHARS`); o mais longo dos textos tem ~370 caracteres. Nenhum truncamento é
necessário, e o preenchimento programático SHALL respeitar o mesmo caminho de
escrita já usado pelo `onChange` (`updateObjective`).

**R-04 — Reuso do card.** O card (título + contexto + fecho em negrito, mesmas
classes de borda/hover/foco) SHALL viver num componente compartilhado usado
pelas duas telas, para que home e wizard não divirjam com o tempo.

**R-05 — Acessibilidade.** O card é um `<button type="button">`, com o mesmo
anel de foco visível da home.

---

## Design inline (Medium — sem `design.md`)

| Arquivo | Ação |
| --- | --- |
| `apps/web/src/components/shared/SuggestionCard.tsx` | **novo** — extrai o card da home: props `title`, `context`, `question`, `onClick`. Fonte única das classes. |
| `apps/web/src/features/home/ChallengeSuggestions.tsx` | **refatora** — passa a montar `SuggestionCard`; markup renderizado idêntico. |
| `apps/web/src/features/quali-research/objective-suggestions.ts` | **novo** — `OBJECTIVE_SUGGESTIONS` + `objectivePrompt()`, espelhando `challenge-suggestions.ts`. |
| `apps/web/src/features/quali-research/components/ObjectiveSuggestions.tsx` | **novo** — accordion ghost (`size="sm"`, trigger `mx-auto w-fit … rounded-full text-muted-foreground`) + um `SuggestionCard` por sugestão, em `grid-cols-1 sm:grid-cols-2`; prop `onPick(text)`. |
| `apps/web/src/features/quali-research/steps/ObjectivesStep.tsx` | **edita** — `useIsDemoFebraban()`; dentro do `map` dos grupos, renderiza `<ObjectiveSuggestions onPick={(t) => updateObjective(o.groupId, { objetivo: t })} />` abaixo do `Textarea`. |

Decisões:

- **D-01** — o accordion vive *dentro* do `section` de cada grupo (escolha do
  usuário): elimina a ambiguidade de "qual campo recebe o texto" quando há mais
  de um grupo.
- **D-02** — sem `PillToggleGroup`: as sugestões daqui não se dividem por tema.
- **D-03** — o componente novo NÃO reaproveita `ChallengeSuggestions`: aquele
  componente é dono do estado de tema e dos `CHALLENGE_THEMES`. O que se
  compartilha é o card (R-04), não o container.
- **D-04** — dados em lista (`OBJECTIVE_SUGGESTIONS: ObjectiveSuggestion[]`):
  acrescentar uma sugestão é editar a lista, nunca o componente.

## Testes (gate: `pnpm --filter @aira/web test`)

| Teste | Prova |
| --- | --- |
| `ObjectiveSuggestions.test.tsx` — "o accordion nasce fechado" / "abrir revela um card por sugestão" | AC P1.1, P1.2 |
| `ObjectiveSuggestions.test.tsx` — "cada card chama onPick com o SEU parágrafo integral" | AC P1.3 — percorre a lista inteira; com um card só não separaria "mandou o do card clicado" de "mandou o do primeiro" |
| `objective-suggestions.test.ts` — "objectivePrompt remonta o parágrafo integral de cada sugestão" | R-01 — asserção contra as **strings literais**, casadas por título (não por índice), e não contra `objectivePrompt()` |
| `ObjectivesStep.test.tsx` — "perfil ligado: o card preenche o objetivo do grupo tocado e não altera os demais" | AC P1.3, P1.4 (dois grupos; verifica o `setReview` recebido) |
| `ObjectivesStep.test.tsx` — "perfil desligado: não renderiza o gatilho" | AC P2.1 |
| `ChallengeSuggestions.test.tsx` (existente) verde | R-04 — a extração do card não regride a home |

⚠ O teste de P1.3 usa **dois** grupos com objetivos distinguíveis — um só grupo
não distingue "preencheu o certo" de "preencheu qualquer um".
Ver `feedback_fixture_que_modela_resposta_inexistente`.

## Riscos

- `apps/web` **não** tem `strictNullChecks` (`project_web_sem_strict_null_checks`).
- O gate do web já oscila com timeouts de 5s (`feedback_gate_web_timeout_5s_instavel`);
  falhas fora dos arquivos tocados não são regressão desta feature.
- O pipeline do front roda `tsc -b`, não `--noEmit` (`feedback_pipeline_roda_tsc_b_nao_noemit`).
