# Onda 3 — o motor v2 no sonarlab — Especificação

**Feature:** `sonar-api-squad-onda-3`
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Retrato:** análise **`14cc41e7`, 2026-08-14T17:40:52 UTC** — medida com User Token em 15/08
**Ondas anteriores:** onda 1 e onda 2 **fecharam** — a análise de 04/08 traz o evento `Passed`
**Tamanho:** Complex — 46 achados + 22 hotspots + ~2.100 linhas a cobrir, em 2 motores vivos
**Decisões:** D1–D8 fechadas em [`context.md`](context.md) **antes** desta spec

---

## Problem Statement

O quality gate está em **ERROR** com **10 das 16 condições**. O serviço **já esteve verde** em
04/08. O que aconteceu entre lá e cá tem causa única e medida: o **motor v2** (`src/v2/**`,
~6.000 ncloc, MR !334) entrou praticamente **sem suíte**, com funções de complexidade cognitiva
que chegam a **297** (o limite da regra é 15).

A concentração é o dado que desenha esta spec:

| | total | dentro de `src/v2/` |
| --- | ---: | ---: |
| achados HIGH | 35 | **33** (94%) |
| achados MEDIUM | 11 | 8 (73%) |
| security hotspots | 22 | **19** (86%) |
| linhas descobertas | 3.388 | **2.882** (85%) |
| complexidade cognitiva | 3.247 | ~2.100 (65%) |

O código das ondas anteriores **não regrediu**: `src/engine/` segue entre 90,4% e 91,2% de
cobertura e sem nenhum `S3776`. Uma cópia da v1 entrou ao lado dela, cresceu e não foi medida.

**Isto não trava deploy.** `sonar.qualitygate.wait` está fora do buildspec desde 31/07 (D5). É
dívida medida — o que dá margem para fazer certo, não pressa.

---

## Retrato medido (não estimado)

```
alert_status                 ERROR      ncloc                      12.729
coverage / line_coverage     57,2%      new_coverage                35,0%
lines_to_cover               7.922      uncovered_lines             3.388
new_lines_to_cover           4.492      new_uncovered_lines         2.921
cognitive_complexity         3.247      complexity                  3.165
bugs 1 · vulnerabilities 0 · code_smells 65 · security_hotspots 22 (0,0% revisados)
HIGH 35 · MEDIUM 11 · LOW 18 · INFO 2 · sqale_index 1.149 min (≈19 h)
duplicated_lines_density 2,4% (24 blocos) — VERDE · reliability D · security A · maintainability A
new_code_period = PREVIOUS_VERSION, baseline 2026-07-29
```

**Suíte local, medida em 15/08 no gate default (`.venv/bin/pytest -q`, sem `-m pg`):**
`870 passed, 173 skipped` em 32,78 s. **Zero falhas** — o ponto de partida é uma suíte verde que
simplesmente não olha para a v2 (14 dos 76 arquivos de teste mencionam `v2`, quase todos por
tabela ou rota, não pelo motor).

### As 10 condições em ERROR

| # | Condição | Limite | Atual | Sustentada por | Fase |
| :-: | --- | :-: | ---: | --- | :-: |
| C1 | `software_quality_reliability_rating` | A | **D** | o único bug: `S1143` | **A** |
| C2 | `new_reliability_rating` | A | **D** | o mesmo bug | **A** |
| C3 | `software_quality_medium_issues` | 0 | **11** | S1172×4, S6019×2, S6395×2, S7632×2, S3358 | **B** |
| C4 | `new_software_quality_medium_issues` | 0 | **11** | os mesmos 11 | **B** |
| C5 | `security_hotspots_reviewed` | 100% | **0,0%** | 22 hotspots, **todos `S5852`** | **C** |
| C6 | `new_security_hotspots_reviewed` | 100% | **0,0%** | os mesmos 22 | **C** |
| C7 | `coverage` | 80% | **57,2%** | 3.388 linhas descobertas | **D** |
| C8 | `new_coverage` | 80% | **35,0%** | 2.921 linhas novas descobertas | **D** |
| C9 | `software_quality_high_issues` | 0 | **35** | 33× `S3776` + `S1143` + `S1192` | **A+E** |
| C10 | `new_software_quality_high_issues` | 0 | **35** | os mesmos 35 | **A+E** |

As 6 condições **verdes que não podem regredir**: `software_quality_security_rating` A ·
`new_security_rating` A · `software_quality_maintainability_rating` A · `new_maintainability_rating`
A · `duplicated_lines_density` 2,4% · `new_duplicated_lines_density` 1,08%.

⚠️ **Todos os 46 achados têm `creationDate = 2026-08-14`** — ou seja, *overall* e *new code* são
hoje o **mesmo conjunto**. Fechar o overall fecha o new automaticamente. O inverso não vale, e é
por isso que o critério de aceite é sempre o número overall (D8).

### Os 35 HIGH, por arquivo

`effort` é a estimativa do próprio Sonar. `cov%` é do arquivo inteiro.

| Arquivo | achados | complexidade cognitiva encontrada | effort | cov% |
| --- | :-: | --- | ---: | ---: |
| `v2/engine/deliverable.py` | **15** | 297, 76, 61, 57, 37, 36, 35, 32, 27, 25, 20, 20, 18, 17, 16 | **624 min** | **10,5** |
| `v2/engine/runner.py` | 7 | 69, 49, 23, 17, 16, 16, 16 | 136 min | **15,5** |
| `v2/engine/audit_render.py` | 6 + 1 | 62, 59, 23, 20, 17, 16 + `S1192` | 143 min | **0,0** |
| `v2/engine/verification.py` | 1 | 53 | 43 min | 16,6 |
| `v2/engine/structured.py` | 1 | 32 | 22 min | 20,0 |
| `v2/engine/dossier.py` | 1 | 26 | 16 min | 27,4 |
| `v2/engine/toolbox.py` | 1 | 22 | 12 min | 26,0 |
| `llm/provider.py` | 1 + 1 | 23 + o bug `S1143` | 43 min | 85,6 |

**A cabeça da distribuição é uma função só.** `build_deliverable` em
`v2/engine/deliverable.py:2500` tem complexidade **297** e sozinha vale **287 dos 1.096 minutos**
de débito HIGH+MEDIUM — 26% da onda inteira num único símbolo, num arquivo a 10,5% de cobertura.

### Os 11 MEDIUM

| Regra | Onde | O quê |
| --- | --- | --- |
| `S1172` ×4 | `llm/provider.py:429,430,434,434` | `complete_tools` da base ignora `tools`, `dispatch`, `max_rounds`, `force_first` |
| `S6019` ×2 | `v2/engine/runner.py:69,580` | quantificador reluctant que só casa 0 repetições — **a regex não faz o que parece** |
| `S6395` ×2 | `v2/engine/runner.py:69,580` | grupo desnecessário nas mesmas duas regex |
| `S7632` ×2 | `llm/provider.py:365`, `v2/routes/sessions.py:250` | comentário de supressão com sintaxe inválida — **a supressão não está valendo** |
| `S3358` ×1 | `v2/engine/runner.py:1041` | ternário aninhado |

Dois desses não são cosméticos: `S6019` diz que a regex casa vazio, e `S7632` diz que um `noqa`
que alguém escreveu para silenciar algo **não silencia nada**.

### Os 22 hotspots — todos `python:S5852`, categoria `dos`

| Arquivo | linhas |
| --- | --- |
| `v2/engine/deliverable.py` | 65, 66, 67, 835, 836, 988, 989, 1247, 1652 (9) |
| `v2/engine/runner.py` | 177, 180, 285, 589 (4) |
| `engine/deliverable.py` (**v1**) | 78, 79, 80 (3) |
| `v2/engine/dossier.py` | 128, 210 (2) |
| `v2/engine/verification.py` | 84, 259 (2) |
| `v2/engine/methods.py` | 150 (1) |
| `v2/engine/structured.py` | 41 (1) |

O hotspot `S5247` (autoescape do Jinja) que a onda 2 deixou aberto **não aparece mais** neste
inventário. Confirmar na Fase 0 se ele foi resolvido ou apenas deslocado.

### A aritmética da cobertura — o que exatamente precisa ser coberto

| Condição | hoje | alvo | linhas a cobrir |
| --- | ---: | ---: | ---: |
| `coverage` (C7) | 3.388 descobertas de 7.922 | ≤ 1.584 descobertas | **≥ 1.804** |
| `new_coverage` (C8) | 2.921 descobertas de 4.492 | ≤ 898 descobertas | **≥ 2.023** |

**A C8 é a mais cara e domina o alvo: ~2.023 linhas.** A boa notícia é que os dois conjuntos se
sobrepõem quase por completo — é o mesmo código da v2.

**Regra de bolso desta onda:** levar **cada módulo da v2 a ≥80% de linha** rende
**2.157 linhas cobertas** (de 3.626 `lines_to_cover` na v2, hoje com 2.882 descobertas), o que
fecha C7 **e** C8 com folga de ~130 linhas. Nenhum trabalho fora da v2 é obrigatório para a
cobertura — o que sobra na v1 é reserva, não meta:

| Módulo v2 | ncloc | `lines_to_cover` | descobertas | cov hoje | meta |
| --- | ---: | ---: | ---: | ---: | ---: |
| `v2/engine/deliverable.py` | 1.949 | 1.271 | 1.137 | 10,5% | ≥80% |
| `v2/engine/runner.py` | 1.483 | 755 | 638 | 15,5% | ≥80% |
| `v2/engine/audit_render.py` | 674 | 321 | 321 | **0,0%** | ≥80% |
| `v2/engine/verification.py` | 523 | 265 | 221 | 16,6% | ≥80% |
| `v2/engine/loader.py` | 300 | 217 | 86 | 60,4% | ≥80% |
| `v2/engine/dossier.py` | 198 | 168 | 122 | 27,4% | ≥80% |
| `v2/engine/toolbox.py` | 196 | 127 | 94 | 26,0% | ≥80% |
| `v2/engine/methods.py` | 153 | 127 | 90 | 29,1% | ≥80% |
| `v2/engine/structured.py` | 189 | 115 | 92 | 20,0% | ≥80% |
| `v2/engine/audit.py` | 63 | 63 | 45 | 28,6% | ≥80% |
| `v2/routes/sessions.py` | 255 | 183 | 30 | 83,6% | manter |
| `v2/engine/cancel.py` | 14 | 14 | 6 | 57,1% | ≥80% |

**Reserva na v1, se a conta apertar** (não é meta): `store_catalog.py` 83 descobertas (21,7%),
`routes/sessions.py` 82 (71,1%), `store.py` 74 (39,8% — mas boa parte só roda com `-m pg`, fora do
gate default), `llm/provider.py` 72 (85,6%), `config.py` 30 (87,6%).

---

## Goals

- [ ] **G1** `software_quality_reliability_rating` **D → A** e `bugs` **1 → 0**
- [ ] **G2** `software_quality_medium_issues` **11 → 0**
- [ ] **G3** `security_hotspots_reviewed` **0,0% → 100%** por *desaparecimento dos hotspots*
      (regex corrigidas), não por exclusão nem por mudança de status no painel (D3)
- [ ] **G4** `coverage` **57,2% → ≥80%** e `new_coverage` **35,0% → ≥80%**
- [ ] **G5** `software_quality_high_issues` **35 → 0**
- [ ] **G6** Nenhuma das 6 condições verdes regride — com atenção a `duplicated_lines_density`
      (2,4% contra limite 3%: a margem é de 0,6 pt, e extrair helper repetido em 12 lugares pode
      criar bloco duplicado)
- [ ] **G7** A suíte no gate default (`pnpm --filter api-ai-squad test`, **sem** `-m pg`) fecha com
      **zero falhas** ao fim de **cada tarefa** — a linha de base é `870 passed, 173 skipped`
- [ ] **G8** Nenhum comportamento observável do motor v2 muda: mesma saída de entregável, mesmos
      eventos SSE, mesmo contrato de rota — provado por teste escrito **antes** do refactor (D4)

---

## Out of Scope

| Item | Razão |
| --- | --- |
| **Unificar v1 e v2** / atacar os 24 blocos duplicados | D2. A duplicação está **verde** (2,4% < 3%) e boa parte dela é o par v1/v2 do mesmo arquivo contado dos dois lados. Refactor de arquitetura entre dois motores vivos não cabe numa onda de qualidade. |
| **Aposentar a v1** | D2. E o alerta que fica registrado: apagar `src/engine/` **derruba** a cobertura global — a v1 é a parte bem coberta. Só depois da v2 em ≥80%. |
| Os 18 LOW e 2 INFO (`S7498`×14, `S1135`×2, `S117`, `S1481`, `S5713`, `S7500`) | Nenhuma condição do gate incide sobre LOW/INFO. Mesma decisão das ondas 1 e 2. Os 14 `S7498` (`dict()` → `{}`) são candidatos a varredura mecânica futura. |
| Reduzir `cognitive_complexity` agregada (3.247) como métrica | Não há condição sobre o agregado. O alvo é o achado `S3776`; arquivos seguirão altos depois de fechados. |
| `sonar.coverage.exclusions` para `audit_render.py` (0,0%) | D6 — este serviço mede antes de esconder. |
| Reintroduzir `sonar.qualitygate.wait` | D5 — o buildspec traz `⛔ NÃO ACRESCENTE`. |
| Unificar a chave do Sonar local com a remota | Diferido desde 30/07: trocaria a chave do projeto local e descartaria a série de medições dele. |
| `alembic/`, `scripts/`, `crew_data/` em `sonar.sources` | Diferido desde 30/07. Ampliar o escopo da análise no meio de uma onda mistura duas medições. |

---

## User Stories

### P1-A: O bug — um `return` dentro de `finally` que engole exceção ⭐ MVP

**Requisito:** `SQ3-01` · **Fecha:** C1, C2 (e 1 dos 35 de C9/C10) · **Arquivo:** `llm/provider.py:360`

**User Story:** Como quem opera o Crew Engine, quero que uma falha de LLM dentro de
`with medindo(...)` **suba**, para que uma sessão que quebrou pare de parecer bem-sucedida — e para
que `reliability_rating` volte a A.

**Why P1:** é **1 achado que sozinho sustenta 2 condições inteiras** (C1 e C2) — a melhor
razão/esforço da onda, 30 minutos de `effort`. E não é dívida cosmética: é defeito de
comportamento em produção.

**O defeito, concretamente.** `medindo()` é um `@contextmanager` cujo `finally` faz:

```python
finally:
    _medicao.alvo = anterior
    if not alvo["rodadas"]:
        return          # ← S1143
```

Quando o bloco `with` levanta, o `contextlib` injeta a exceção no gerador; o `finally` roda; o
`return` faz o gerador **retornar em vez de relevantar**, e `_GeneratorContextManager.__exit__`
devolve `True` — **a exceção é suprimida**. A condição `rodadas == 0` é exatamente o caso de falha
logo na primeira chamada (erro de conexão, credencial inválida, timeout antes da primeira resposta).
`medindo()` embrulha `v2/engine/deliverable.py:2294` (síntese), `v2/engine/runner.py:2107` e `:2652`
(rodadas) e `v2/engine/verification.py:477` (grounding) — ou seja, **os quatro pontos onde o motor
v2 fala com o LLM**.

Isso conecta com um sintoma já conhecido da casa: entregável vazio **sem erro nenhum**
([[project_api_ai_squad_defaults_lab_em_producao]]).

**Acceptance Criteria:**

1. WHEN o bloco `with medindo(...)` levantar exceção **e** `rodadas == 0` THEN a exceção SHALL
   propagar para o chamador
2. WHEN o bloco levantar exceção **e** houver rodadas medidas THEN a exceção SHALL propagar
   **e** o evento de `timing` SHALL continuar sendo gravado (a medição não pode virar refém do
   conserto)
3. WHEN o bloco terminar sem exceção e sem rodadas THEN o comportamento SHALL ser idêntico ao de
   hoje: **nenhum** evento de `timing` gravado
4. WHEN houver teste novo THEN ele SHALL falhar contra o código de hoje — teste de regressão que
   passa antes do conserto não prova nada
5. WHEN a análise seguinte rodar THEN `bugs` SHALL ser **0** e `software_quality_reliability_rating`
   SHALL ser **A**

---

### P1-B: Os 11 MEDIUM — duas supressões que não suprimem e duas regex que não casam

**Requisito:** `SQ3-02` · **Fecha:** C3, C4 · **Effort Sonar:** 57 min

**User Story:** Como mantenedor, quero os 11 MEDIUM fechados, para que duas condições saiam do
vermelho pelo custo de menos de uma hora — e para que dois defeitos silenciosos apareçam.

**Why P1:** melhor razão/esforço depois do bug, e **dois dos 11 não são cosméticos**:
`S6019` afirma que as regex de `v2/engine/runner.py:69` e `:580` têm quantificador reluctant que
**só casa 0 repetições** (a regex não faz o que o autor quis), e `S7632` afirma que os comentários
de supressão de `llm/provider.py:365` e `v2/routes/sessions.py:250` estão com sintaxe inválida —
**não estão suprimindo coisa alguma**.

**Acceptance Criteria:**

1. WHEN as regex de `runner.py:69` e `:580` forem corrigidas THEN SHALL haver teste que prova o
   casamento pretendido — a correção do `S6019` muda o que a regex captura, e mudar captura sem
   teste é trocar um defeito silencioso por outro
2. WHEN os 4 `S1172` de `complete_tools` forem tratados THEN a assinatura da base e a dos overrides
   SHALL permanecer compatíveis — ⚠️ **a onda 2 quebrou uma condição verde exatamente aqui**, ao
   divergir base e override em `structured` (`S2638`). Se a saída for renomear parâmetros para `_`,
   verificar override por override
3. WHEN os 2 `S7632` forem corrigidos THEN o comportamento do linter SHALL ser verificado: se a
   supressão passar a valer, o que ela silenciava pode aparecer — e se o que ela silenciava não
   existir mais, o comentário SHALL ser removido em vez de consertado
4. WHEN a análise seguinte rodar THEN `software_quality_medium_issues` SHALL ser **0**

---

### P1-C: Os 22 hotspots de regex — ReDoS sobre texto de LLM

**Requisito:** `SQ3-03` · **Fecha:** C5, C6 · **Decisão:** D3 (corrigir, não silenciar)

**User Story:** Como responsável pelo serviço, quero as 22 regex reescritas para não terem
backtracking patológico, para que `security_hotspots_reviewed` chegue a 100% **por não haver mais
hotspot** — e para que uma entrada adversa pare de poder travar um worker.

**Why P1:** a conta do usuário **não pode** marcar hotspot como revisado (`canChangeStatus: false`,
medido — ver D3), então este é o único caminho que fecha a condição sem esconder nada. E o risco é
real neste serviço: essas regex parseiam **texto gerado por LLM a partir de prompt do usuário**.

**Acceptance Criteria:**

1. WHEN cada regex for reescrita THEN SHALL haver teste que prova **o mesmo casamento de antes**
   sobre as entradas legítimas conhecidas (caracterização — D4)
2. WHEN as 3 ocorrências da v1 (`engine/deliverable.py:78,79,80`) espelharem as da v2
   (`v2/engine/deliverable.py:65,66,67`) THEN SHALL ser corrigidas **no mesmo commit** (D2) —
   corrigir um lado só deixa o outro como hotspot e a condição não fecha
3. WHEN a análise seguinte rodar THEN `security_hotspots` SHALL ser **0** e
   `security_hotspots_reviewed` SHALL sair de `0,0%`
4. WHEN a correção não for possível para alguma regex THEN a exceção SHALL ser registrada com o
   caso concreto, e **não** resolvida por `ignore.multicriteria` sem nova decisão do usuário

---

### P2-D: Cobrir o motor v2 — de 35,0% de código novo a ≥80%

**Requisito:** `SQ3-04` · **Fecha:** C7, C8 · **É também a rede de segurança da P2-E** (D4)

**User Story:** Como mantenedor do Crew Engine, quero cada módulo da v2 a ≥80% de cobertura de
linha, para que as duas condições de cobertura fechem **e** para que exista rede embaixo do
refactor que vem depois.

**Why P2:** é a maior fase e a que não tem atalho — 2.023 linhas a cobrir. Vem depois das P1
porque aquelas fecham 6 condições por menos de 2 h somadas, e porque o bug da P1-A **atrapalha
escrever teste**: enquanto `medindo()` engolir exceção, teste que espera erro passa por engano.

**Acceptance Criteria:**

1. WHEN a fase terminar THEN **cada** módulo da tabela de metas SHALL estar a **≥80% de linha**,
   medido por `pnpm --filter api-ai-squad run test:coverage` e conferido por módulo — não pela
   média do serviço (média esconde módulo em 0%)
2. WHEN o teste de um módulo for escrito THEN SHALL passar contra o código **de hoje, sem nenhuma
   alteração de produção** — se precisar mudar produção para passar, não é caracterização, é
   mudança de comportamento disfarçada (única exceção: os consertos das P1, que vêm antes)
3. WHEN `v2/engine/audit_render.py` (hoje **0,0%**) for coberto THEN SHALL haver teste que fixa o
   **texto renderizado** do relatório de auditoria, não apenas o caminho feliz de chamada
4. WHEN a suíte crescer THEN o tempo do gate default SHALL permanecer **abaixo de 90 s** (hoje
   32,78 s) — suíte lenta é a forma mais comum de uma onda de cobertura ser revertida na prática
5. WHEN algum teste precisar de Postgres THEN SHALL ser marcado `-m pg` e ⚠️ **NÃO** contará para a
   cobertura: o caminho de cobertura roda sem banco, e `-m pg` faz `DROP SCHEMA crew CASCADE` com
   o secret vencendo `AI_SQUAD_TEST_DB` ([[project_sonar_local_api_ai_squad]])
6. WHEN nenhum teste tocar rede THEN SHALL ser garantido por *stub* de provider — o serviço já tem
   `StubProvider`; teste que chama LLM de verdade não é teste
7. WHEN a análise seguinte rodar THEN `coverage` SHALL ser **≥80%** e `new_coverage` **≥80%**

---

### P2-E: Os 33 `S3776` + o `S1192` — a complexidade da v2

**Requisito:** `SQ3-05` · **Fecha:** C9, C10 · **Depende de:** P2-D (D4) · **Effort Sonar:** ~1.010 min

**User Story:** Como mantenedor, quero as 33 funções abaixo de 15 de complexidade cognitiva, cada
uma no seu commit e cada uma pousando sobre teste que já existia, para que a condição feche por
correção real e o diff continue auditável.

**Why P2:** é o maior bloco de `effort` e o de maior risco — e o único que **não pode** vir antes
da cobertura, por uma razão medida: com `sonar.scm.disabled=true` não há blame, o recorte de *new
code* vem de casamento de hashes de linha, e **arquivo reescrito em bloco é marcado inteiro como
novo**. Decompor `v2/engine/deliverable.py` a 10,5% de cobertura jogaria centenas de linhas
descobertas para dentro do *new code* e **afundaria** a C8 (D4).

**Acceptance Criteria:**

1. WHEN uma função for decomposta THEN o teste de caracterização dela SHALL já existir e SHALL
   continuar passando **sem alteração** — teste ajustado junto com o refactor não é rede, é eco
2. WHEN `build_deliverable` (complexidade **297**, `v2/engine/deliverable.py:2500`) for tratada
   THEN SHALL ser a **última** tarefa da fase, em sequência isolada — 287 min de `effort` num
   símbolo só, e nada mais pode estar em voo no mesmo arquivo
3. WHEN a extração criar helper repetido THEN SHALL ser verificado que `duplicated_lines_density`
   continua **<3%** — a margem hoje é de 0,6 pt (G6)
4. WHEN cada tarefa terminar THEN a suíte default SHALL fechar com **zero falhas** e a cobertura do
   módulo SHALL permanecer **≥80%** — refactor que derruba a cobertura do próprio arquivo desfaz a
   fase anterior
5. WHEN a análise seguinte rodar THEN `software_quality_high_issues` SHALL ser **0**
6. WHEN a análise seguinte rodar THEN nenhum achado novo SHALL aparecer por causa do refactor —
   conferir o **inventário por regra**, não o total: ⚠️ a onda 2 fechou uma condição e **abriu
   outra** ao mudar assinatura, e a leitura errada sobreviveu 3 fases

---

## Riscos

| # | Risco | Evidência | Mitigação |
| :-: | --- | --- | --- |
| R1 | Refatorar antes de cobrir **afunda** `new_coverage` | Medido no api-gateway: 44 de 44 linhas marcadas `isNew` para diff de 16+/12− | Ordem D4: P2-D antes de P2-E, sem exceção |
| R2 | `build_deliverable` (297) não ceder a extração mecânica | 600+ linhas, um único símbolo | Tarefa isolada, última da fase, com plano B declarado antes de começar |
| R3 | Condição `new_*` ficar verde **sozinha** e mascarar a dívida | `PREVIOUS_VERSION` sem versão ⇒ baseline anda a cada análise | D8: aceite só pelo número **overall** |
| R4 | Fechar uma condição e abrir outra | A onda 2 trocou 1 MEDIUM por 1 HIGH em new code (`S2638`) | Comparar inventário **por regra** antes/depois, não o total |
| R5 | Extração criar duplicação e estourar os 3% | Margem atual: 0,6 pt | Conferir `duplicated_lines_density` a cada fase |
| R6 | Sessão concorrente capturar trabalho na working tree | Já aconteceu neste repositório | Um commit por tarefa; `git diff` de **todos** os arquivos antes de cada commit; **nenhum** `git stash` |
| R7 | Esperar número novo olhando a branch errada | Os pipelines disparam de `homolog`, não de `develop` | D7: só medir depois de `homolog` construir |
| R8 | Suíte ficar lenta e ser revertida na prática | Gate default hoje em 32,78 s | Teto de 90 s como critério de aceite (P2-D.4) |

---

## Protocolo de medição

O veredito desta onda **não** é o painel: é a API, com **User Token** (`squ_`) — token de análise
(`sqa_`/`sqp_`) dá 403 em `/api/hotspots/*`. `resolved=false` é **obrigatório** em `issues/search`,
senão a contagem inclui resolvidos e devolve retrato antigo com cara de atual.

```sh
T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad

# 1. as 16 condições
curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"

# 2. inventário POR REGRA (R4) — nunca só o total
curl -s -u "$T:" "$B/api/issues/search?components=$P&resolved=false&ps=1&facets=rules,impactSeverities"

# 3. cobertura por arquivo (P2-D.1) — média esconde módulo em 0%
curl -s -u "$T:" "$B/api/measures/component_tree?component=$P&metricKeys=ncloc,line_coverage,uncovered_lines,lines_to_cover&qualifiers=FIL&ps=500"

# 4. hotspots (C5/C6)
curl -s -u "$T:" "$B/api/hotspots/search?projectKey=$P&ps=100"

# 5. a análise chegou? (D7 — a branch que alimenta é homolog)
curl -s -u "$T:" "$B/api/project_analyses/search?project=$P&ps=3"
```

`GET /api/system/status` responde **200 sem auth** — serve para separar "VPN caída" de "token
errado". O token **não** entra em arquivo versionado.

---

## Success Metrics

| Métrica | Hoje | Meta |
| --- | ---: | ---: |
| `alert_status` | ERROR (10 de 16) | **OK** |
| `bugs` / `reliability_rating` | 1 / D | **0 / A** |
| `software_quality_high_issues` | 35 | **0** |
| `software_quality_medium_issues` | 11 | **0** |
| `security_hotspots` | 22 | **0** |
| `coverage` | 57,2% | **≥80%** |
| `new_coverage` | 35,0% | **≥80%** |
| `duplicated_lines_density` | 2,4% | **<3%** (não regredir) |
| suíte default | 870 passed, 173 skipped, 32,8 s | zero falhas, **<90 s** |
