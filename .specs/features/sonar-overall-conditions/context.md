# Context — Decisões do usuário (2026-07-29)

Quatro áreas cinzentas decididas **depois** de o inventário abaixo estar medido. Nenhum número
aqui é estimativa: todos vêm da API do Sonar local (`26.2.0.119303`, mesma build do `sonarlab`)
sobre a análise de 2026-07-29.

---

## O inventário que sustenta as decisões

`1060` issues abertas no `apps/web` — `88` HIGH, `297` MEDIUM, `669` LOW, `23` INFO.
Por qualidade de software: `MAINTAINABILITY` 1055, `RELIABILITY` 69, `SECURITY` **0**.

### As 88 HIGH são 6 regras, e 3 delas dão 82

| Regra | Qtd | O que é |
| --- | ---: | --- |
| `typescript:S3776` | 35 | Complexidade cognitiva alta demais (teto 15) |
| `typescript:S3735` | 28 | Uso do operador `void` |
| `typescript:S2004` | 19 | Funções aninhadas fundo demais |
| `typescript:S1186` | 3 | Função vazia |
| `typescript:S4123` | 2 | `await` em não-promise |
| `typescript:S7727` | 1 | Referência de função passada direto a método iterador |

45 arquivos; os 10 piores concentram 46 das 88.

### As 297 MEDIUM são 30 regras, e 4 dão 181

`S3358` ternário aninhado **97** · `S6478` componente React aninhado **30** · `S6479` índice de
array como `key` **28** · `S4624` template literal aninhado **26** · `S6535` **16** · `S1854` dead
store **15** · `S6481` **14** · `S6819` **12** · depois cauda de 22 regras.

### `reliability_rating` = D vem de UMA issue

Grade oficial (`docs.sonarsource.com`, MQR): **A** = nenhuma issue (ou só info) · **B** = ≥1 low ·
**C** = ≥1 medium · **D** = ≥1 high · **E** = ≥1 blocker.

As 69 issues de reliability, por severidade e regra:

| Severidade | Qtd | Regras |
| --- | ---: | --- |
| HIGH | **1** | `typescript:S7727` — `src/hooks/use-filtered-fetch.ts:107` |
| MEDIUM | 21 | `S7773`×8, `S6845`×6, **`css:S4662`×3**, `S6825`×2, `S7737`×1, `S6848`×1 |
| LOW | 47 | `S7781`×42, `S7758`×3, `S6772`×2 |

⚠️ **A premissa da onda 1 envelheceu.** Aquela spec afirmava que a única HIGH de reliability era
`typescript:S7767` em `features/aira-squad/LibraryView.tsx:71`, e que corrigi-la levaria o rating a
C. **Hoje a única HIGH é outra regra, em outro arquivo.** É por isso que o rating continuou D
mesmo depois da onda 1 — e é o motivo pelo qual esta spec mede antes de planejar.

### Os 20 hotspots

`S5852` ReDoS ×8 (MEDIUM) · `S2245` PRNG fraco ×8 (MEDIUM) · `S2068` senha embutida ×3 (HIGH) ·
`S1523` avaliação dinâmica ×1 (MEDIUM). Todos `TO_REVIEW`, `0,0%` revisados.

### As condições NÃO são independentes — e isso reordena tudo

**Zerar `high_issues` e `medium_issues` já leva o reliability a B**, porque a única HIGH e as 21
MEDIUM de reliability **estão dentro** daqueles 88/297. Para chegar a **A** sobram apenas as 47
LOW — 42 delas do `S7781` (`replace` com regex global → `replaceAll`), que é mecânico.

### Cobertura de teste dos arquivos a refatorar — decide o risco

| Arquivo | Cobertura | ncloc | Complexidade |
| --- | ---: | ---: | ---: |
| `hooks/use-filtered-fetch.ts` ← **a issue que tira o D** | **93,3%** | 85 | 12 |
| `features/aira-squad/lib/readout-markdown.ts` | 60,3% | 763 | **442** |
| `features/aira-squad/library/SquadSessionsActivity.tsx` | 63,0% | 443 | 54 |
| `features/aira-squad/CanvasView.tsx` | 59,8% | 934 | 144 |
| `providers/PlansProvider.tsx` | 64,8% | 144 | 7 |
| `features/workspaces/hooks/use-knowledge-uploads.ts` | 40,9% | 200 | 38 |
| `features/aira-squad/LibraryView.tsx` (4 HIGH) | **0,0%** | 472 | 75 |

---

## D1 — Reliability: `D → C` nesta onda, `A` depois

**Decisão:** a fase que fecha `high_issues` já derruba o D (a única HIGH é uma delas). Chegar a
**A** exige as 47 LOW e fica numa fase própria, ao fim.

**Por quê não ir a A de uma vez:** as 3 `css:S4662` são **falsos positivos** do parser CSS com
Tailwind v4 (`@reference`, `@source` são at-rules legítimas). Elas não saem por refatoração —
alguém precisa marcá-las como *False Positive*. No local temos o token de admin; **no remoto isso
é negado**. Amarrar o `A` a uma permissão de terceiro travaria a onda inteira.

## D2 — Regras de estilo: refatorar código, **não** mexer no quality profile

**Decisão:** `S3358` (97), `S3735` (28), `S4624` (26) e companhia são corrigidas no código.

**Por quê não ajustar o profile:** seria mais rápido, mas exige permissão de administração no
`sonarlab` — hoje negada. O painel oficial não mudaria, e local e remoto passariam a discordar. A
refatoração é a única via que vale nos dois lados.

**Custo assumido, declarado:** ~150 pontos de refatoração em JSX com risco real de regressão
visual, em arquivos com cobertura entre 0% e 64%. Por isso todo grupo de refatoração desta spec
exige teste antes da mudança quando a cobertura do arquivo for baixa.

**Nota medida, não suposta:** apenas **3 das 88 HIGH** e **15 das 297 MEDIUM** estão em código
vendorizado (`src/components/ui/minimal-tiptap`, primitivos copiados pelo CLI do shadcn).
Refatorar ali é churn que a próxima atualização apaga — mas é 18 de 385, então não estrutura a
onda. Fica como decisão pontual na fase correspondente.

## D3 — Hotspots: classificar no local e entregar lista pronta para o remoto

**Decisão:** classificar os 20 no Sonar local (temos admin) — leva `security_hotspots_reviewed` a
100% **aqui** e prova o efeito no gate — e produzir inventário item a item com veredito e
justificativa, aplicável no `sonarlab` em minutos por quem tiver permissão.

**Base já julgada na onda 1** (D4 daquela spec, reconfirmada agora): `S2068`×3 e `S2245`×8 são
*Safe*, `S1523`×1 é a checagem que **bloqueia** `javascript:`. Os `S5852`×8 (ReDoS) são os únicos
que exigem leitura caso a caso — os 2 quadráticos reais já foram corrigidos na MR !246.

## D4 — Pronto = gate verde no **local**, com inventário do que depende de terceiro

**Decisão:** o critério de aceite é medível por nós — as 4 condições verdes no Sonar local — mais
uma lista explícita do que só fecha no remoto com permissão de outra pessoa.

**Por quê não "gate verde no remoto":** duas das quatro condições dependem de ações negadas ao
nosso papel (classificar hotspot: **403 medido**; marcar FP), e a própria publicação da análise
está travada por IAM (`B-SONAR-01`). Prometer o remoto seria prometer o que não controlamos.
