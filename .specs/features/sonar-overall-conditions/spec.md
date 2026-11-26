# Fechar as 4 condições Overall do quality gate — Especificação

**Feature:** `sonar-overall-conditions` · **Data:** 2026-07-29
**Decisões do usuário:** [`context.md`](context.md) (D1–D4)
**Mede-se em:** Sonar local (`26.2.0.119303`), gate espelhado `Sonar way (legacy)` — ver
[`sonar-local-quality-gate`](../sonar-local-quality-gate/spec.md)
**Tamanho:** Large — 385 issues + 20 hotspots, em fases. `tasks.md` a criar após aprovação desta.

---

## Problem Statement

Das 8 condições do bloco *Overall* do gate `Sonar way (legacy)`, **5 reprovam**. Três já têm
caminho conhecido (`coverage` é a onda 2 de cobertura; duplicação já passou). Esta spec ataca as
**4 restantes**, que hoje não têm plano:

| Condição | Limite | Remoto | Local | |
| --- | :-: | ---: | ---: | :-: |
| `software_quality_high_issues` | 0 | 90 | **88** | ❌ |
| `software_quality_medium_issues` | 0 | 368 | **297** | ❌ |
| `software_quality_reliability_rating` | A | D | **D** | ❌ |
| `security_hotspots_reviewed` | ≥ 100% | 0,0% | **0,0%** | ❌ |

O inventário completo — regra por regra, com cobertura de teste de cada arquivo alvo — está em
[`context.md`](context.md). Três fatos dele reordenam o trabalho:

1. **O `D` do reliability vem de UMA issue** (`typescript:S7727`, `src/hooks/use-filtered-fetch.ts:107`)
   — num arquivo com **93,3% de cobertura**. É a correção de menor risco e maior efeito no gate de
   todo o lote.
2. **As condições não são independentes.** Zerar HIGH e MEDIUM leva o reliability a **B**
   automaticamente, porque a única HIGH e as 21 MEDIUM de reliability estão dentro desses 385.
   Para `A` sobram só 47 LOW — 42 mecânicas (`S7781`: `replace` global → `replaceAll`).
3. **`medium_issues = 0` NÃO é alcançável só com código.** Três das 297 são falsos positivos do
   Tailwind v4 (`css:S4662` em `src/index.css:32,33` e
   `src/components/ui/minimal-tiptap/styles/index.css:7`). Saem por marcação de *False Positive* —
   possível no local, **negada no remoto**.

## Goals

- [ ] `software_quality_high_issues` = **0** no local
- [ ] `software_quality_medium_issues` = **0** no local (inclui os 3 FP marcados)
- [ ] `security_hotspots_reviewed` = **100%** no local, com inventário aplicável no remoto
- [ ] `software_quality_reliability_rating` = **A** no local (fase final)
- [ ] **Nenhuma regressão funcional**: gate de teste = *mesmo conjunto de falhas*, não "zero falhas"
      (a suíte do `apps/web` é intermitente — medido: uma execução 4 falhas/784, a seguinte 0)

## Out of Scope

| Item | Razão |
| --- | --- |
| `coverage` ≥ 80% | É a onda 2 de cobertura, spec própria. Hoje 37,3%. |
| `duplicated_lines_density` | Já aprovada (1,5% contra teto de 3%). |
| As 8 condições de *New Code* | Não são comparáveis no local (sem baseline de release) — ver `sonar-local-quality-gate`. |
| Ajustar o quality profile / desativar regra | D2. Exige permissão negada; local e remoto divergiriam. |
| Aplicar as classificações de hotspot **no remoto** | `403` medido. Esta spec entrega a lista pronta. |
| As 669 issues LOW de maintainability | O gate não tem condição sobre LOW. Fora, deliberadamente. |
| Reintroduzir `sonar.qualitygate.wait` | Decisão D3 da onda 1 mantém o portão fora até o fim da onda 2. |

---

## Fases — ordenadas por (efeito no gate ÷ risco)

### Fase 0 — Hotspots: 0% → 100% (horas)

Fecha **1 das 4 condições** sem tocar em uma linha de código de produção. Independe das outras
fases. É o maior ganho por unidade de esforço de toda a spec.

| Regra | Qtd | Veredito proposto | Base |
| --- | ---: | --- | --- |
| `typescript:S2245` (PRNG fraco) | 8 | **Safe** | `Math.random()` para id de UI, nunca para segredo |
| `typescript:S2068` (senha embutida) | 3 | **Safe** | falso positivo: rótulo de força de senha, texto de UI em PT, `password:'x'` de teste |
| `typescript:S1523` (avaliação dinâmica) | 1 | **Safe** | a string `javascript:` está na lista `blockedProtocols` — é a checagem que bloqueia |
| `typescript:S5852` (ReDoS) | 8 | **caso a caso** | os 2 quadráticos reais foram corrigidos na MR !246; os 8 restantes exigem leitura do regex |

⚠️ **Não classificar por severidade sem ler o código.** Os 3 `S2068` são probabilidade HIGH e são
os três **não**-problemas. Cada veredito desta spec cita o código, não a severidade.

### Fase 1 — as 88 HIGH → 0, e o reliability sai de D (dias)

Ordem por risco crescente, não por quantidade:

| # | Grupo | Qtd | Cobertura do alvo | Natureza |
| --- | --- | ---: | --- | --- |
| 1.1 | `S7727` — **a issue que tira o D** | 1 | **93,3%** | 1 linha; `.map(fn)` → `.map(x => fn(x))` |
| 1.2 | `S1186` função vazia + `S4123` await em não-promise | 5 | variada | pontual, sem redesenho |
| 1.3 | `S3735` `void` | 28 | variada (3 em vendorizado) | mecânico; `void promise` → `.catch()` explícito |
| 1.4 | `S2004` funções aninhadas | 19 | variada | extração de função nomeada |
| 1.5 | `S3776` complexidade cognitiva | 35 | 0%–64% | **o item mais caro da spec** |

**Sobre 1.5, com o número na mesa:** são **551 pontos** de complexidade acima do teto de 15, e só
**10 das 35** excedem por ≤5 pontos. O pior arquivo é
`features/aira-squad/lib/readout-markdown.ts` — **quatro** funções em 109, 80, 58 e 55 de
complexidade, com 60,3% de cobertura. E `features/aira-squad/LibraryView.tsx` tem 4 HIGH com
**0% de cobertura**.

⚠️ **Regra de execução:** arquivo com cobertura abaixo de ~50% **recebe teste antes** da
refatoração. Refatorar 763 linhas de complexidade 442 sem rede é troca de um problema medido por um
bug não medido.

### Fase 2 — as 297 MEDIUM → 0, e o reliability chega a B (dias a semanas)

| # | Grupo | Qtd | Natureza / risco |
| --- | --- | ---: | --- |
| 2.1 | `css:S4662` **marcar como False Positive** | 3 | at-rules do Tailwind v4; **não** mexer no CSS |
| 2.2 | `S1854` dead store · `S6535` escape desnecessário | 31 | mecânico, risco baixo |
| 2.3 | `S6479` índice de array como `key` · `S6478` componente aninhado | 58 | React; risco de **remontagem/estado** — exige teste de interação |
| 2.4 | `S3358` ternário aninhado | 97 | JSX; maior volume e maior risco de **regressão visual** |
| 2.5 | `S4624` template literal aninhado | 26 | mecânico |
| 2.6 | cauda de 22 regras | ~82 | avaliar em bloco no fim |

### Fase 3 — reliability B → A (dias)

As 47 LOW de reliability: `S7781`×42 (`replace` global → `replaceAll` — mecânico),
`S7758`×3, `S6772`×2. Fecha a 4ª condição.

---

## Requisitos

| ID | Requisito | Critério de aceite (medido no local) |
| --- | --- | --- |
| SONARQ-01 | Os 20 hotspots classificados com justificativa | `security_hotspots_reviewed` = **100%**; nenhum `TO_REVIEW` em `/api/hotspots/search` |
| SONARQ-02 | Inventário de hotspots aplicável no remoto | documento com regra, arquivo:linha, veredito e justificativa dos 20 — suficiente para quem tem permissão aplicar sem reanalisar |
| SONARQ-03 | `S7727` corrigida | `software_quality_reliability_rating` deixa de ser **D** |
| SONARQ-04 | As 88 HIGH zeradas | `software_quality_high_issues` = **0** |
| SONARQ-05 | Nenhuma refatoração sem rede | todo arquivo com cobertura < 50% tocado na fase 1/2 tem teste **acrescentado antes** da mudança |
| SONARQ-06 | Os 3 `css:S4662` marcados FP | não aparecem mais em `issues/search?resolved=false` |
| SONARQ-07 | As 297 MEDIUM zeradas | `software_quality_medium_issues` = **0** |
| SONARQ-08 | Reliability = A | `software_quality_reliability_rating` = **A** (as 69 issues de reliability zeradas) |
| SONARQ-09 | Sem regressão | conjunto de testes falhando **idêntico** ao baseline por diff de IDs; `pnpm -C apps/web build` verde |
| SONARQ-10 | Cobertura não regride | `line_coverage` do projeto ≥ 40,6% (valor atual) ao fim de cada fase |
| SONARQ-11 | Nada do CI alterado | `apps/web/sonar-project.properties` e o buildspec intactos (`git diff --exit-code`) |

## Edge Cases

- WHEN a refatoração de `S3776` mudar comportamento THEN o teste acrescentado por `SONARQ-05` SHALL
  falhar — é ele a rede, não a revisão visual
- WHEN uma issue estiver em `src/components/ui/minimal-tiptap` (3 HIGH + 15 MEDIUM) THEN a correção
  SHALL ser avaliada contra o fato de ser **código vendorizado** — a próxima atualização do shadcn
  apaga a mudança
- WHEN o `S3358` for corrigido extraindo variável em JSX THEN SHALL verificar que a extração não
  move a avaliação para fora de um `&&` de renderização condicional (mudaria o que é executado)
- WHEN um `S5852` (ReDoS) for de fato quadrático THEN SHALL ser **corrigido**, não classificado
  como *Safe*
- WHEN a suíte falhar THEN o gate SHALL ser "mesmo conjunto de IDs de falha", nunca "zero falhas" —
  a suíte é intermitente e um critério de zero levaria a mascarar falha real
- WHEN o total de issues **subir** depois de uma fase THEN SHALL investigar antes de seguir:
  refatoração que extrai função pode criar novas issues (ex.: função extraída sem tipo de retorno)

## Riscos declarados

| Risco | Evidência | Mitigação |
| --- | --- | --- |
| Regressão visual em massa no JSX | 97 `S3358` + 58 React em arquivos de 40–64% de cobertura | teste antes (SONARQ-05); fases 2.3 e 2.4 separadas para revisão independente |
| Refatorar `readout-markdown.ts` (cc 442) | 4 funções em 109/80/58/55 | tratar como tarefa própria, função por função, com teste por função |
| `LibraryView.tsx` com 0% de cobertura | medido | teste primeiro, refatoração depois — sem exceção |
| A cópia do gate envelhecer | as 16 condições são cópia do remoto | `pnpm sonar:gate --check` antes de cada medição de fase |
| `medium_issues = 0` depender de terceiro | 3 FP só saem por marcação; **403** no remoto | fase 2.1 marca no local; inventário para o remoto (SONARQ-02) |

## Success Criteria

- [ ] `pnpm sonar:status` mostra as 4 condições **✅** no bloco Overall
- [ ] `pnpm sonar:gate --check` verde antes de cada medição (a definição não envelheceu)
- [ ] `SONARQ-09` e `SONARQ-10` verdes ao fim de **cada** fase, não só no fim
- [ ] Documento de hotspots entregue e aplicável no `sonarlab` sem reanálise
- [ ] Lista final e explícita do que **não** fecha no remoto sem permissão de terceiro
