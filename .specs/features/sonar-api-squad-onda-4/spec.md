# Onda 4 — o rastro da onda 3, e a guarda que faltava — Especificação

**Feature:** `sonar-api-squad-onda-4`
**Projeto Sonar:** `Aira-Platform-Dev-API-Squad` (remoto, `sonarlab.mjv.com.br`) = `apps/api-ai-squad`
**Retrato:** análise **`5bd9ec20`, 2026-08-16T16:32:18 UTC** — medida com User Token em 16/08
**Ondas anteriores:** 1 e 2 fecharam (04/08); a **onda 3** fechou 8 das 10 condições e zerou os 35 HIGH
**Tamanho:** Medium — 22 achados, 95 min de débito, 5 arquivos
**Decisões:** D1–D6 fechadas em [`context.md`](context.md) **antes** desta spec
**Status:** ✅ **ENTREGUE** — gate **OK (14 de 14)** na análise `9af4eb60`, 2026-08-16T18:52 UTC

---

## Problem Statement

O gate está em **ERROR por 2 condições**, e as duas são a mesma métrica
(`software_quality_medium_issues`, overall e new) presa em **3**. Os 3 achados somam **7 minutos**
de débito, vivem no mesmo arquivo e foram **criados hoje**, pela própria decomposição da onda 3.

É a terceira onda seguida em que o refactor deixa rastro que só o build de `homolog` revela. A causa
é a mesma nas três: **este serviço não tem linter Python nenhum** — 13.200 linhas sem `ruff`,
`flake8` ou `pylint` em lugar algum. `S1854`, `S1481` e `S1172` são `F841`, `RUF059` e `ARG001`: um
segundo de linter local contra um ciclo de horas até a análise remota.

🔴 **E ao medir esse buraco, ele devolveu dois defeitos de runtime que o Sonar não vê.** O ruff
aponta 7 `F821` (nome indefinido); 5 são reais e 2 estão em ramos vivos do motor v2:

| onde | o que | quando quebra |
| --- | --- | --- |
| `v2/engine/deliverable.py:3611` e `:3619` | `structured` é local sem ligação (`UnboundLocalError`); `raw` é global inexistente (`NameError`) | sempre que a headline da recomendação divergir da vencedora da matriz |
| `v2/engine/runner.py:2243`–`:2244` | `prim` e `units` lidos como globais inexistentes (`NameError`) | a cada `spawn` de agente, com auditoria ligada |

Confirmado por **sonda de runtime**, não por leitura: `_repara_headline.__code__.co_varnames` traz
`structured`, `hasattr(module, "raw")` é `False`, e `CrewRunner._registra_a_lente.__code__.co_names`
traz `prim` e `units` sem que existam no módulo.

O Sonar publica **`bugs = 0`** e **`reliability_rating = A`** com os dois vivos. Pior: ele reporta o
primeiro como um `S1481` **LOW** — *"Remove the unused local variable `structured`"*. Obedecer ao
conselho ao pé da letra **apaga a linha que quebra e mantém o defeito**, porque o `m.raw = raw` da
linha seguinte continua lá. É o mesmo padrão de `[[feedback_sonar_s6395_s5850_se_contradizem]]`: o
smell mediu o sintoma e prescreveu o remédio errado.

A suíte passa **1.228 testes em 35,7 s** com os dois defeitos presentes. Nenhum teste alcança os dois
ramos — verde não é evidência aqui.

**Isto não trava deploy.** `sonar.qualitygate.wait` está fora do buildspec desde 31/07 (D6). É dívida
medida, o que dá margem para fazer certo.

---

## Retrato medido (não estimado)

```
alert_status                 ERROR (2 de 14)     ncloc                      13.200
coverage / line_coverage     86,9%               new_coverage               87,3%
lines_to_cover               8.224               uncovered_lines            1.075
cognitive_complexity         2.830               complexity                 3.258
bugs 0 · vulnerabilities 0 · code_smells 24 · security_hotspots 0
HIGH 0 · MEDIUM 3 · LOW 19 · INFO 2 · sqale_index 95 min (≈1h35)
duplicated_lines_density 2,3% (limite 3) — VERDE · reliability A · security A · maintainability A
new_code_period = PREVIOUS_VERSION, baseline 2026-07-29
```

**Suíte local, medida em 16/08 no gate default (`.venv/bin/pytest -q`, sem `-m pg`):**
`1228 passed, 173 skipped` em **35,74 s**. Zero falhas.

### A trajetória em 48 horas

| | onda 3 (14/08) | 02:01 de 16/08 | **agora (`5bd9ec20`)** |
| --- | ---: | ---: | ---: |
| condições em ERROR | 10 de 16 | 2 de 14 | **2 de 14** |
| HIGH | 35 | 10 | **0** |
| MEDIUM | 11 | 0 | **3** |
| bugs / hotspots | 1 / 22 | 0 / 0 | **0 / 0** |
| cobertura | 57,2% | 86,8% | **86,9%** |
| débito | 1.149 min | — | **95 min** |

### As 2 condições em ERROR

| # | Condição | Limite | Atual | Sustentada por |
| :-: | --- | :-: | ---: | --- |
| C1 | `software_quality_medium_issues` | 0 | **3** | `S1854`×2 + `S1172`×1 |
| C2 | `new_software_quality_medium_issues` | 0 | **3** | os mesmos 3 |

As **12 condições verdes que não podem regredir**: `coverage` 86,9% · `new_coverage` 87,3% ·
`software_quality_high_issues` 0 · `new_software_quality_high_issues` 0 ·
`software_quality_reliability_rating` A · `new_reliability_rating` A ·
`software_quality_security_rating` A · `new_security_rating` A ·
`software_quality_maintainability_rating` A · `new_maintainability_rating` A ·
`duplicated_lines_density` 2,3% · `new_duplicated_lines_density` 0,92%.

⚠️ Como na onda 3, os 3 MEDIUM têm `creationDate = 2026-08-16` — *overall* e *new code* são hoje o
**mesmo conjunto**. Fechar o overall fecha o new. O inverso não vale (D5).

### O inventário completo — os 24, um a um

| severidade | regra | arquivo:linha | o que | fase |
| :-: | --- | --- | --- | :-: |
| MEDIUM | `S1854` | `v2/engine/deliverable.py:3489` | `analysis = m.analysis` nunca lido | **B** |
| MEDIUM | `S1854` | `v2/engine/deliverable.py:3675` | `analysis = m.analysis` nunca lido | **B** |
| MEDIUM | `S1172` | `v2/engine/deliverable.py:3634` | param `fontes_injetadas` não usado | **B** |
| LOW | `S1481` | `v2/engine/deliverable.py:3611` | `structured` — **é o defeito da Fase A** | **A** |
| LOW | `S1481` | `config.py:672` | `scheme` do `partition("://")` | **C** |
| LOW | `S117` | `v2/engine/runner.py:280` | `porUnidade` → `por_unidade` | **C** |
| LOW | `S5713` | `v2/engine/deliverable.py:272` | `except (JSONDecodeError, ValueError)` redundante | **C** |
| LOW | `S7500` | `v2/engine/verification.py:570` | `{w for w in …}` → `set(…)` | **C** |
| LOW | `S7498` ×13 | `corpus/parser.py` (218, 238, 257, 279, 300, 337, 359, 388, 403, 420, 465, 486, 558) | `dict(…)` → literal | **C** |
| LOW | `S7498` ×1 | `llm/provider.py:917` | `dict(…)` → literal | **C** |
| INFO | `S1135` ×2 | `engine/runner.py:69`, `v2/engine/deliverable.py:324` | TODO | **fora (D1)** |

### O que o `ruff` vê e o Sonar não

Medido em 16/08 com `ruff 0.16.3` sobre `src/`:

```
select estreito (D2)  →  31 achados  — contêm os 22 desta onda + os 5 F821 reais
default do ruff       → 293 achados  — 144 UP045, 34 ISC004, 26 BLE001… (uma onda por si)
```

Os 7 `F821`: 5 reais (`structured`, `raw`, `prim`, `units` — os dois defeitos da Fase A) e **2
benignos** (`Recipe` em `engine/runner.py:150` e `:374`, sob `from __future__ import annotations`,
que nunca são avaliados) — tratados em D3.

O `select` estreito também pega **11 argumentos não usados que o Sonar não reporta** (`ARG002` em
`adapters/config/*`, `llm/provider.py`, `routes/sessions.py`): a regra `S1172` do Sonar tem exceções
que o ruff não tem. **Não** entram nesta onda — a Fase D liga a guarda com esses 11 em `ignore`
explícito e datado, para que o `ruff check` saia limpo e o time confie no zero.

---

## Goals

- [ ] `alert_status` = **OK** — as 2 condições em ERROR fechadas, as 12 verdes intactas
- [ ] Os **dois defeitos de runtime** corrigidos, cada um com teste que falhou primeiro com a
      exceção real (D4)
- [ ] `code_smells` de 24 para **2** (só os TODO, por D1)
- [ ] `ruff` instalado e **limpo** (`0 achados` no `select` de D2), no gate local e como aviso no CI
- [ ] Suíte verde e abaixo de **90 s** no gate default

## Out of Scope

| Item | Razão |
| --- | --- |
| Os 2 `S1135` (TODO) | D1 — trabalho de produto, e `INFO` não entra em condição nenhuma |
| Os 262 achados do ruff fora do `select` estreito | D2 — onda própria; adotar o conjunto largo afoga o sinal |
| Os 11 `ARG002` que só o ruff vê | Fase D os coloca em `ignore` datado; corrigi-los mexe em assinatura de porta e adapter |
| `cognitive_complexity` (2.830) | Nenhuma condição do gate a cobra hoje, e `software_quality_high_issues` já está em 0 |
| Subir cobertura acima de 86,9% | As duas condições de cobertura estão **verdes** com folga de 6,9 pts |
| Unificar a chave do Sonar local com a remota | Descartaria a série de medições do projeto local; já registrado como onda posterior |
| `sonar.qualitygate.wait` | D6 — continua deliberadamente fora |

---

## User Stories

### P1: Os dois defeitos que o Sonar não vê ⭐ MVP

**User Story**: Como quem opera o motor v2 em produção, quero que o reparo de coerência e a
auditoria de spawn **executem** em vez de levantar exceção, para que o caminho que existe justamente
para corrigir o entregável não seja o que o derruba.

**Why P1**: é o único achado desta onda que muda comportamento em produção. `_repara_headline` roda
quando "o entregável recomenda uma coisa e a matriz elege outra" — pela própria docstring, "o defeito
mais destrutivo para o cliente". Hoje, nesse exato momento, o motor levanta `UnboundLocalError`.

**Acceptance Criteria**:

1. WHEN a headline da recomendação divergir da vencedora da matriz THEN `_repara_headline` SHALL
   completar sem levantar `UnboundLocalError` nem `NameError`, e o reparo SHALL ser observável
   (`m.analysis`/`m.winner` atualizados após o `finaliza()`)
2. WHEN `audit.enabled()` for verdadeiro durante um `spawn` THEN `CrewRunner._registra_a_lente`
   SHALL gravar o registro com `phase_mode` e `word_cap` preenchidos, sem `NameError`
3. WHEN o teste de caracterização de cada defeito for executado **contra o código de hoje** THEN ele
   SHALL falhar com a exceção real nomeada no output (vermelho observado antes da correção — D4)
4. WHEN `structured` e `raw` forem resolvidos THEN a solução SHALL preservar o contrato de
   `_run_wave` — o contador de estruturados é fotografado **antes** do gate (`estruturados_inicial`),
   conforme o comentário medido em `6527b12c4b50`; somar de novo ali reintroduz o "12 de 7 fragmentos"
5. WHEN o bloco de comentários órfãos em `deliverable.py:3623–3630` for avaliado THEN a spec SHALL
   registrar se ele descreve código que a decomposição perdeu ou prosa que sobrou — e o achado SHALL
   ser resolvido, não ignorado

**Independent Test**: os dois testes novos passam a verde; a suíte inteira segue verde;
`ruff check src --select=F821` cai de 7 para 2 (os benignos de D3).

---

### P1: O gate verde — os 3 MEDIUM ⭐ MVP

**User Story**: Como responsável pela qualidade do serviço, quero as 2 condições em ERROR fechadas,
para que `Aira-Platform-Dev-API-Squad` volte a `alert_status = OK` como esteve em 04/08.

**Why P1**: são 7 minutos de débito segurando o único número que o painel mostra. Os três são
mecânicos e verificados: `analysis` não é lido depois em nenhum dos dois pontos, e a docstring de
`_roda_o_gate` **já declara** que "a análise não volta na tupla porque ela já vive em `m.analysis`".

**Acceptance Criteria**:

1. WHEN `_talvez_reparar` retornar THEN o `analysis = m.analysis` de `:3489` SHALL ter sido removido,
   e o valor SHALL continuar acessível por `m.analysis`
2. WHEN `_roda_o_gate` chegar ao veredito THEN o `analysis = m.analysis` de `:3675` SHALL ter sido
   removido, sem alterar o `analysis` de `:3646` — este **é lido** por `_matrix_integrity_defect`,
   `_mapa_integrity_defect` e `_projection`
3. WHEN `_roda_o_gate` for declarada THEN o parâmetro `fontes_injetadas` SHALL ter saído da
   assinatura **e** do único call site (`deliverable.py:3861`); o corpo já usa `m.fontes_injetadas`,
   e `:3843` (`m.fontes_injetadas = fontes_injetadas`) prova que são o mesmo objeto
4. WHEN a análise seguinte rodar sobre `homolog` THEN `software_quality_medium_issues` e
   `new_software_quality_medium_issues` SHALL ser **0**, e `alert_status` SHALL ser **OK**
5. WHEN a análise seguinte rodar THEN as 12 condições verdes SHALL permanecer verdes — conferidas
   **uma a uma**, não pelo `alert_status` agregado

**Independent Test**: `curl .../api/qualitygates/project_status` devolve `status: OK` com as 14
condições em `OK`.

---

### P2: Os 19 LOW

**User Story**: Como quem mantém este código, quero o inventário LOW zerado, para que o próximo
achado que aparecer no painel seja sinal e não ruído acumulado.

**Why P2**: não trava condição nenhuma, mas 14 dos 19 são um único padrão mecânico (`dict(…)` →
literal) e 5 são de uma linha. Deixá-los é garantir que a próxima onda comece com fundo sujo.

**Acceptance Criteria**:

1. WHEN os 14 `S7498` forem corrigidos THEN cada `dict(chave=valor, …)` SHALL virar `{"chave": valor, …}`
   com as **mesmas chaves e os mesmos valores** — verificado por suíte verde, não por leitura
2. WHEN `config.py:672` for corrigido THEN `scheme` SHALL virar `_`, preservando o desempacotamento
   de três elementos de `partition("://")`
3. WHEN `v2/engine/runner.py:280` for corrigido THEN `porUnidade` SHALL virar `por_unidade` em
   **todas** as ocorrências do escopo da função, não só na declaração
4. WHEN `v2/engine/deliverable.py:272` for corrigido THEN `except (json.JSONDecodeError, ValueError)`
   SHALL virar `except ValueError` — `JSONDecodeError` **deriva** de `ValueError`, então o conjunto
   capturado é idêntico
5. WHEN `v2/engine/verification.py:570` for corrigido THEN
   `{w for w in re.findall(…)}` SHALL virar `set(re.findall(…))`
6. WHEN os 19 estiverem fechados THEN `code_smells` SHALL ser **2** na análise seguinte

**Independent Test**: `issues/search?resolved=false&impactSeverities=LOW` devolve `total: 0`.

---

### P2: A guarda — `ruff` local e no CI

**User Story**: Como quem vai fazer o próximo refactor neste serviço, quero que o rastro apareça na
minha máquina em 1 segundo, para não descobri-lo horas depois no painel do sonarlab.

**Why P2**: é o que impede a onda 5. Três ondas seguidas descobriram o mesmo tipo de rastro pelo
caminho mais lento possível — e o `select` estreito, medido, teria pego **todos os 22 achados desta
onda mais os dois defeitos de runtime**.

**Acceptance Criteria**:

1. WHEN `ruff check src` for executado com o `select` de D2 THEN SHALL sair com **0 achados** e
   código de saída 0, ao fim desta onda
2. WHEN a configuração for escrita THEN o `select` SHALL ser **explícito e enumerado**
   (`F821,F841,RUF059,ARG001,ARG002,N806,C408,C416,C417,C419`), nunca herdando o default — o default
   traz 293 achados (D2)
3. WHEN os 11 `ARG002` fora de escopo forem silenciados THEN o `ignore` SHALL ser **por caminho e
   datado em comentário**, jamais um `select` reduzido que também apagaria achados futuros
4. WHEN `Recipe` de `engine/runner.py` for resolvido THEN SHALL ser por bloco `if TYPE_CHECKING:`
   importando de `corpus.entities`, **não** por `# noqa` (D3)
5. WHEN o gate local for executado THEN o `ruff` SHALL rodar junto dos testes, pelo mesmo comando
   que o time já usa (`pnpm --filter api-ai-squad run test`)
6. WHEN o CodeBuild `API-SQUAD` executar THEN o passo do `ruff` SHALL emitir aviso e **não** derrubar
   o build — mesma política do passo de cobertura e da guarda `sonar-buildspec-check.mjs` (D2)
7. WHEN a versão do `ruff` for declarada THEN SHALL ser **fixada** (`ruff==0.16.3`) no
   `requirements-dev.txt` — regra nova em versão nova acende achado que ninguém pediu, e este
   repositório já pagou por scanner não fixado (`exit 127`, `.specs/quick/012-…`)

**Independent Test**: com o commit da Fase A revertido localmente, `ruff check src` acusa os `F821`
de `structured`/`raw`/`prim`/`units`. É a prova de que a guarda pega o que ela promete pegar.

---

### P3: Registrar o padrão em `STATE.md`

**User Story**: Como quem lê este repositório daqui a três meses, quero a lição registrada, para não
descobrir pela quarta vez que decomposição sem linter deixa rastro.

**Acceptance Criteria**:

1. WHEN a onda fechar THEN `STATE.md` SHALL registrar a decisão do `ruff` e o achado de que o Sonar
   publicou `bugs = 0` com dois `NameError` vivos

---

## Edge Cases

- WHEN a remoção de `analysis` em `:3675` for feita por busca-e-substitui THEN o `analysis` de
  `:3646` SHALL ser preservado — são a **mesma linha textual** em pontos com papéis opostos; um é
  lido três vezes, o outro nunca
- WHEN o `S5713` for corrigido THEN o `except ValueError` SHALL continuar **depois** do
  `try: return _loads_lenient(s)`, preservando o `pass` que cai na varredura — trocar a ordem muda o
  fluxo do parse de JSON com prosa
- WHEN um `dict(…)` do `S7498` contiver `**algo` ou chave não-identificadora THEN a conversão para
  literal SHALL ser feita à mão e conferida, não pelo `--fix` — o ruff marca 15 desses como
  *hidden fixes* que só saem com `--unsafe-fixes`
- WHEN a correção da Fase A tocar `_run_wave` THEN a cobertura de `deliverable.py` SHALL ser medida
  antes e depois — com `sonar.scm.disabled=true`, arquivo reescrito em bloco é marcado inteiro como
  novo e **afunda `new_coverage`** ([[feedback_sonar_previous_version_baseline_anda]])
- WHEN a análise seguinte trouxer achado novo que esta onda não previu THEN o veredito SHALL ser o
  inventário **por regra**, nunca o total — a onda 2 trocou 1 MEDIUM por 1 HIGH sem mudar a soma
- WHEN o `ruff` for adicionado ao `buildspec.yml` THEN a alteração SHALL passar por
  `pnpm sonar:check-buildspec` antes do merge — o buildspec deste serviço é **arquivo do repo**, e
  quebrá-lo para o build inteiro
- WHEN a suíte crescer com os testes de caracterização THEN o gate default SHALL permanecer abaixo de
  90 s (hoje 35,74 s) — suíte lenta é suíte revertida na prática

---

## Requirement Traceability

| ID | Story | Achado / alvo | Fase | Status |
| --- | --- | --- | :-: | --- |
| SQ4-01 | P1: defeitos | `deliverable.py:3611` `structured` (`UnboundLocalError`) | A | **Verified** |
| SQ4-02 | P1: defeitos | `deliverable.py:3619` `raw` (`NameError`) | A | **Verified** |
| SQ4-03 | P1: defeitos | `runner.py:2243–2244` `prim`/`units` (`NameError`) | A | **Verified** |
| SQ4-04 | P1: defeitos | teste de caracterização vermelho antes de cada correção (D4) | A | **Verified** |
| SQ4-05 | P1: defeitos | comentários órfãos `deliverable.py:3623–3630` — resolver ou justificar | A | **Verified** |
| SQ4-06 | P1: gate | `S1854` `deliverable.py:3489` | B | **Verified** |
| SQ4-07 | P1: gate | `S1854` `deliverable.py:3675` | B | **Verified** |
| SQ4-08 | P1: gate | `S1172` `deliverable.py:3634` + call site `:3861` | B | **Verified** |
| SQ4-09 | P1: gate | `alert_status = OK`, 14 de 14 condições conferidas uma a uma | B | **Verified** |
| SQ4-10 | P2: LOW | `S7498` ×13 em `corpus/parser.py` | C | **Verified** |
| SQ4-11 | P2: LOW | `S7498` ×1 em `llm/provider.py:917` | C | **Verified** |
| SQ4-12 | P2: LOW | `S1481` `config.py:672` | C | **Verified** |
| SQ4-13 | P2: LOW | `S117` `v2/engine/runner.py:280` | C | **Verified** |
| SQ4-14 | P2: LOW | `S5713` `v2/engine/deliverable.py:272` | C | **Verified** |
| SQ4-15 | P2: LOW | `S7500` `v2/engine/verification.py:570` | C | **Verified** |
| SQ4-16 | P2: guarda | `ruff==0.16.3` fixado em `requirements-dev.txt` | D | **Verified** |
| SQ4-17 | P2: guarda | `select` explícito + `ignore` datado dos 11 `ARG002` | D | **Verified** |
| SQ4-18 | P2: guarda | `Recipe` sob `TYPE_CHECKING` (D3) | D | **Verified** |
| SQ4-19 | P2: guarda | `ruff` no gate local (`run test`) | D | **Verified** |
| SQ4-20 | P2: guarda | passo não-bloqueante no `buildspec.yml` + `sonar:check-buildspec` | D | **Verified** |
| SQ4-21 | P3: memória | lição em `STATE.md` | E | **Verified** |

**Cobertura:** 21 requisitos, **21 mapeados** às 17 tarefas, **21 Verified**, 0 órfãos ✅
Placar por commit e o veredito medido: [`tasks.md`](tasks.md).

---

## Riscos

| # | Risco | Evidência de que é real | Mitigação |
| :-: | --- | --- | --- |
| R1 | Obedecer ao `S1481:3611` ao pé da letra e **mascarar** o defeito | O conselho da regra apaga a linha que quebra e deixa o `m.raw = raw` | SQ4-04: o teste vermelho vem primeiro e cobra o comportamento, não a ausência do smell |
| R2 | Refatorar antes de cobrir e afundar `new_coverage` | `sonar.scm.disabled=true` marca arquivo reescrito como novo | Ordem obrigatória cobrir → corrigir; medir cobertura local antes e depois |
| R3 | Trocar um achado por outro | A onda 2 trocou 1 MEDIUM por 1 HIGH sem mudar o total | Conferir o inventário **por regra** (`facets=rules`), nunca o total |
| R4 | Ligar o `ruff` e acender 293 avisos | Medido em 16/08 com o default | `select` estreito e enumerado (D2, SQ4-17) |
| R5 | Sessão concorrente capturar trabalho na working tree | Já aconteceu neste repositório | Um commit por tarefa; `git diff` antes de cada commit; **nenhum** `git stash` |
| R6 | Medir na branch errada | Os pipelines disparam de `homolog` | D5: só medir depois de `homolog` construir |
| R7 | O `ruff` quebrar o build do CI | O front ficou 6 dias sem deploy por buildspec quebrado | SQ4-20: passo não-bloqueante + `pnpm sonar:check-buildspec` antes do merge |

---

## Protocolo de medição

O veredito **não** é o painel: é a API, com **User Token** (`squ_`) — token de análise (`sqa_`/`sqp_`)
dá 403 em `/api/hotspots/*`. `resolved=false` é **obrigatório** em `issues/search`.

```sh
T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad

# 1. as 14 condições — conferir UMA A UMA (SQ4-09), não pelo alert_status
curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"

# 2. inventário POR REGRA (R3) — nunca só o total
curl -s -u "$T:" "$B/api/issues/search?components=$P&resolved=false&ps=1&facets=rules,impactSeverities"

# 3. os achados com arquivo e linha
curl -s -u "$T:" "$B/api/issues/search?components=$P&resolved=false&ps=100"

# 4. a análise chegou? (D5 — a branch que alimenta é homolog)
curl -s -u "$T:" "$B/api/project_analyses/search?project=$P&ps=3"
```

`GET /api/system/status` responde **200 sem auth** — separa "VPN caída" de "token errado". O token
**não** entra em arquivo versionado.

**Local, sem esperar o CI:**

```sh
cd apps/api-ai-squad
.venv/bin/pytest -q                                    # gate default: 1228 passed, 173 skipped, 35,7 s
pnpm --filter api-ai-squad run test:coverage           # reproduz a cobertura remota byte a byte
ruff check src --select=F821,F841,RUF059,ARG001,ARG002,N806,C408,C416,C417,C419
```

---

## Success Criteria

✅ **Todos atingidos.** Medido na análise `9af4eb60` (2026-08-16T18:52:04 UTC), com as 14
condições conferidas uma a uma pela API — não pelo `alert_status` agregado.

| Métrica | Antes | Meta | **Medido** | |
| --- | ---: | ---: | ---: | :-: |
| `alert_status` | ERROR (2 de 14) | OK (14 de 14) | **OK (14 de 14)** | ✅ |
| `software_quality_medium_issues` | 3 | 0 | **0** | ✅ |
| `new_software_quality_medium_issues` | 3 | 0 | **0** | ✅ |
| `code_smells` | 24 | 2 (os TODO, por D1) | **2** | ✅ |
| `sqale_index` | 95 min | ≤ 5 min | **0 min** | ✅ |
| `F821` reais no ruff | 5 | 0 | **0** | ✅ |
| `ruff check` no `select` de D2 | 31 | 0 | **0**, exit 0 | ✅ |
| `coverage` / `new_coverage` | 86,9% / 87,3% | ≥86,9% / ≥80% | **87,3% / 87,9%** | ✅ |
| `bugs` / `reliability_rating` | 0 / A | 0 / A | **0 / A** | ✅ |
| suíte (gate default) | 1228, 35,7 s | verde, < 90 s | **1235, 37,9 s** | ✅ |

O inventário por regra devolve **exatamente** os 2 `S1135` previstos: nenhum achado novo, e
nenhuma troca de um smell por outro — o modo como a onda 2 se enganou (R3).
