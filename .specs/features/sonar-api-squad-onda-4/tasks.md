# Onda 4 — o rastro da onda 3, e a guarda que faltava — Tarefas

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md) (D1–D6 fechadas)
**Status:** ✅ **DONE** — as 5 fases fechadas. Gate **OK (14 de 14)** na análise `9af4eb60` (16/08 18:52 UTC).
MRs **!370** (→`develop`) e **!371** (→`homolog`), 12 commits.
**Base:** `develop` (`ec153666`) · **branch sugerida:** `fix/sonar-api-squad-onda-4`
**Sem `design.md`:** nenhuma decisão arquitetural aberta. A única escolha de desenho (como levar
`prim`/`units` a `_registra_a_lente` sem estourar o `S107`) está na T-A2, com plano B declarado.

**Linha de base medida em 2026-08-16:** `1228 passed, 173 skipped` em **35,74 s**
(`.venv/bin/pytest -q`, gate default, sem `-m pg`) · `ruff check` no `select` de D2: **31 achados**
· Sonar `5bd9ec20`: 2 condições em ERROR, 24 `code_smells`, 95 min de débito.

---

## O que a investigação já resolveu (não repetir na execução)

Três fatos medidos antes destas tarefas encurtam a Fase A de "reconstruir o que a decomposição
perdeu" para "remover resíduo do contrato antigo":

1. ⭐ **`_run_wave` já mescla em `m.raw` sozinha.** O corpo faz `m.raw = _merge(m.raw, frag)`
   (`deliverable.py:3309`) e a docstring declara: *"Estrutura um lote de fragmentos em paralelo e
   **mescla no `m.raw`**. […] Era `nonlocal structured, raw`."* Logo, `m.raw = raw` em `:3619` é
   resíduo do tempo em que o `raw` era variável do escopo pai — **não há valor a recuperar, a linha
   sai**.
2. ⭐ **O contador já foi fotografado antes.** Em `build_deliverable`: `structured = 0` (`:3756`),
   dois `structured += _run_wave(…)` (`:3788`, `:3795`), **`estruturados_inicial = structured`
   (`:3802`)**, `synth_failed = … structured == 0` (`:3805`) e só então `_repara_headline(m)`
   (`:3812`). Depois de `:3805` **ninguém mais lê `structured`** — a acumulação de `:3611` não teria
   efeito observável nem se funcionasse. **A soma sai**, pelo mesmo motivo já documentado em
   `:3476-3478`.
3. ⭐ **`analysis, winner = m.analysis, m.winner` em `:3621` também é morto** — atribui a locais que
   a função nunca mais lê (ela termina em seguida). O Sonar **não** o reporta (reporta os dois
   `S1854` de atribuição simples, não o desempacotamento), mas o `ruff` pegaria com `RUF059`. Sai
   junto, e é evidência direta de que o `select` de D2 vale.

---

## Alvo

| Fase | O que fecha | Requisitos | Achados |
| :-: | --- | --- | ---: |
| **A** | os 2 defeitos de runtime que o Sonar não vê | SQ4-01…05 | +1 `S1481` |
| **B** | os 3 MEDIUM → `alert_status = OK` | SQ4-06…09 | 3 MEDIUM |
| **C** | os 19 LOW → `code_smells` 24→2 | SQ4-10…15 | 18 LOW |
| **D** | a guarda `ruff` | SQ4-16…20 | — |
| **E** | medição, entrega e memória | SQ4-09, SQ4-21 | — |

---

## Execution Plan

### Fase A — os defeitos (sequencial; A.1 e A.2 tocam arquivos distintos mas A.3 depende de A.1)

```
T-A1 ──→ T-A3
T-A2
```

### Fase B — o gate (sequencial: as duas tarefas tocam `deliverable.py`)

```
T-A1, T-A3 ──→ T-B1 ──→ T-B2
```

### Fase C — os LOW (paralelo: quatro arquivos disjuntos)

```
              ┌→ T-C1 [P]  corpus/parser.py
              ├→ T-C2 [P]  llm/provider.py + config.py
T-B2 ─────────┼→ T-C3 [P]  v2/engine/runner.py
              └→ T-C4 [P]  v2/engine/deliverable.py + v2/engine/verification.py
```

### Fase D — a guarda (D.1 destrava; D.2 e D.3 em paralelo; depois o wiring)

```
                    ┌→ T-D2 [P]
T-C1…T-C4 ──→ T-D1 ─┤            ──→ T-D4 ──→ T-D5
                    └→ T-D3 [P]
```

### Fase E — entrega

```
T-D5 ──→ T-E1 ──→ T-E2 ──→ T-E3
```

---

## Task Breakdown

### Fase A — os dois defeitos que o Sonar não vê

---

#### T-A1: `_repara_headline` deixa de levantar `UnboundLocalError`/`NameError`

**What:** teste de caracterização que falha com a exceção real, e então a correção das três linhas
resíduo (`:3611` soma, `:3619` `m.raw = raw`, `:3621` desempacotamento morto).
**Where:** `apps/api-ai-squad/src/v2/engine/deliverable.py` (`_repara_headline`, ~`:3587-3621`) +
`apps/api-ai-squad/tests/test_v2_deliverable_build.py` (ou arquivo novo `test_v2_repara_headline.py`)
**Depends on:** None
**Reuses:** `tests/test_v2_deliverable_build.py` (já monta `_Montagem` e roda `build_deliverable`
com `StubProvider`); o padrão de fixture de receita de `v2.config.SQUADS_DIR` → `tests/fixtures/squads`
**Requirement:** SQ4-01, SQ4-02, SQ4-04

**Tools:** MCP: NONE · Skill: NONE

**Ordem obrigatória (D4):**

1. Escrever o teste que force `headline ≠ winner` — é a **única** condição que entra no `if` de
   `:3602`. Rodá-lo **contra o código de hoje** e **observar o vermelho**, com `UnboundLocalError`
   nomeado no output. Colar a linha do erro na descrição do commit.
2. Só então corrigir.

**Done when:**

- [ ] O teste falha primeiro com `UnboundLocalError: cannot access local variable 'structured'`
      (evidência registrada no commit)
- [ ] `structured += ` de `:3611` vira chamada simples a `_run_wave(m, repair_wave, extra=…)`, sem
      acumular — justificado no código pelo mesmo argumento de `:3476-3478` e pelo fato medido de
      que `estruturados_inicial` é fotografado em `:3802`, antes de `_repara_headline(m)` em `:3812`
- [ ] `m.raw = raw` de `:3619` **removida** — `_run_wave` já faz `m.raw = _merge(m.raw, frag)`
- [ ] `analysis, winner = m.analysis, m.winner` de `:3621` removida (valores nunca lidos)
- [ ] `m.finaliza()` **permanece** e permanece **depois** de `_run_wave` — é ele que recalcula
      `m.analysis`/`m.winner` a partir de `m.raw` (`:2859`)
- [ ] O teste agora passa e **prova o reparo**, não só a ausência de exceção: `m.analysis` após a
      chamada difere do de antes, ou o `winner` passa a bater com a headline
- [ ] `ruff check src/v2/engine/deliverable.py --select=F821,F841,RUF059` não acusa mais
      `structured`/`raw`
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ 1228 + os novos, **zero falhas**, zero testes removidos

**Verify:**
```sh
cd apps/api-ai-squad
# 1. o vermelho, ANTES de tocar em deliverable.py:
.venv/bin/pytest -q tests/test_v2_repara_headline.py -x   # espera-se UnboundLocalError
# 2. depois da correção:
.venv/bin/pytest -q tests/test_v2_repara_headline.py -x   # verde
.venv/bin/pytest -q                                        # suíte inteira
```
⚠️ **Nenhum `git stash` para reproduzir o vermelho** (R5) — rode o passo 1 antes de editar, ou
reverta com `git checkout -p src/v2/engine/deliverable.py` numa cópia fora da branch.

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): _repara_headline levantava UnboundLocalError no ramo de reparo`

---

#### T-A2: `_registra_a_lente` deixa de levantar `NameError` com auditoria ligada

**What:** teste de caracterização com `audit.enabled()` verdadeiro, e a correção que leva `prim` e
`units` até o método.
**Where:** `apps/api-ai-squad/src/v2/engine/runner.py` (`CrewRunner._registra_a_lente` `:2183`, e o
call site `:2341`) + teste em `apps/api-ai-squad/tests/`
**Depends on:** None
**Reuses:** `tests/test_runner_stub.py` (roda o pipeline inteiro com `StubProvider`); o fixture de
`audit` já usado pelos testes que mencionam auditoria
**Requirement:** SQ4-03, SQ4-04

**Tools:** MCP: NONE · Skill: NONE

**Desenho — a validar na execução.** O método está **deliberadamente no limite do `python:S107`**:
a própria docstring diz que `prompt` e `material` foram agrupados em tuplas porque separados a
assinatura ia a 14 parâmetros (limite 13). Acrescentar `prim` e `units` soltos leva a 13 — passa,
mas encosta no teto e a próxima adição reabre o `S107`.

- **Plano primário:** trocar o kwarg `phase=phase` por **um** kwarg agrupado `fase=(phase, prim, units)`,
  seguindo o idioma que o próprio método já usa (`prompt`, `material`). Contagem de parâmetros
  **inalterada**.
- **Plano B (se o agrupamento piorar a leitura dos call sites):** passar os dois valores **já
  calculados** — `phase_mode=prim.mode` e `word_cap=self._phase_word_cap(prim, units, phase)`. O
  caller **já calcula** esse `_phase_word_cap` em `:2327` para o `_agent_system`, então é
  reaproveitar, não recomputar. Vai a 13 parâmetros.
- **Escalar ao usuário** se ambos deixarem a assinatura acima de 13.

**Done when:**

- [ ] O teste falha primeiro com `NameError: name 'prim' is not defined` (evidência no commit)
- [ ] `prim` e `units` chegam ao método por um dos dois planos acima; o plano escolhido fica
      **justificado em comentário** junto da assinatura
- [ ] `audit.record(...)` grava `phase_mode` e `word_cap` com os **mesmos valores** que o call site
      usa em `:2327` — conferido no teste, não por leitura
- [ ] `_phase_word_cap` continua sendo chamado **uma vez** por spawn (não duplicar o cálculo)
- [ ] A assinatura permanece **≤13 parâmetros** — conferir com
      `ruff check src/v2/engine/runner.py --select=PLR0913` ou contagem manual registrada
- [ ] `ruff check src/v2/engine/runner.py --select=F821` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ 1228 + os novos, zero falhas

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): auditoria de spawn levantava NameError em prim/units`

---

#### T-A3: o bloco de comentários órfãos de `deliverable.py:3623-3630`

**What:** decidir e registrar se o bloco descreve código que a decomposição **perdeu** ou se é prosa
que sobrou — e resolver.
**Where:** `apps/api-ai-squad/src/v2/engine/deliverable.py:3623-3630`
**Depends on:** T-A1
**Reuses:** `git show 4af693f6` e `git show 16afb5eb` (os dois commits da decomposição de
`build_deliverable`)
**Requirement:** SQ4-05

**Tools:** MCP: NONE · Skill: NONE

**Por que é tarefa e não nota de rodapé:** o bloco termina `_repara_headline` com oito linhas que
descrevem um mecanismo ("gera os cards FALTANTES um a um… o numérico de cada card é realinhado à
matriz pelo `_reconcile_conceitos`") **sem nenhum código depois**. Ou o código existe em outro lugar
e o comentário ficou órfão, ou o código sumiu junto com o `structured`/`raw` — e nesse caso há um
terceiro defeito, não dois.

**Done when:**

- [ ] Confirmado por `git show` dos dois commits da decomposição **se** o mecanismo descrito ainda
      existe no arquivo (procurar `_reconcile_conceitos` e a geração de cards faltantes)
- [ ] **Se o código existe noutro ponto:** o comentário é movido para junto dele ou reduzido ao que
      descreve `_repara_headline`
- [ ] **Se o código sumiu:** ⚠️ **PARAR e escalar ao usuário** — é defeito de comportamento, muda o
      entregável, e não cabe nesta onda sem decisão
- [ ] O resultado da apuração fica registrado neste `tasks.md`, com o `git show` que o sustenta
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ 1228, zero falhas

**Tests:** none (só comentário, **se** o achado for "prosa que sobrou"; se for código perdido, a
tarefa para e vira decisão)
**Gate:** quick
**Commit:** `docs(squad-v2): comentario orfao da decomposicao de build_deliverable`

---

### Fase B — o gate verde

---

#### T-B1: os dois `S1854` — `analysis = m.analysis` que ninguém lê

**What:** remover as duas atribuições mortas.
**Where:** `apps/api-ai-squad/src/v2/engine/deliverable.py:3489` (em `_talvez_reparar`) e `:3675`
(em `_roda_o_gate`)
**Depends on:** T-A1, T-A3
**Reuses:** —
**Requirement:** SQ4-06, SQ4-07

**Tools:** MCP: NONE · Skill: NONE

⚠️ **A armadilha desta tarefa:** existe um **terceiro** `analysis = m.analysis` em `:3646`, com o
texto **idêntico**, que **é lido três vezes** (`_matrix_integrity_defect`, `_mapa_integrity_defect`,
`_fonte_defect`) e mais uma em `_projection(meta, analysis)`. Busca-e-substitui apaga o errado.

**Done when:**

- [ ] `:3489` removida — o valor segue acessível por `m.analysis`, e `_registra_reparo` logo abaixo
      não o usa
- [ ] `:3675` removida — nada entre ela e o `return` lê `analysis`
- [ ] **`:3646` intacta** — conferido explicitamente, por leitura das 4 chamadas que a consomem
- [ ] `ruff check src/v2/engine/deliverable.py --select=F841,RUF059` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ 1228 + os de A, zero falhas

**Verify:**
```sh
grep -n "analysis = m.analysis" src/v2/engine/deliverable.py   # deve restar UMA ocorrência
```

**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): remove as duas atribuicoes mortas de analysis (S1854)`

---

#### T-B2: o `S1172` — o parâmetro `fontes_injetadas` de `_roda_o_gate`

**What:** remover o parâmetro da assinatura e o argumento do único call site.
**Where:** `apps/api-ai-squad/src/v2/engine/deliverable.py:3634` (assinatura) e `:3861` (call site)
**Depends on:** T-B1
**Reuses:** —
**Requirement:** SQ4-08

**Tools:** MCP: NONE · Skill: NONE

**Por que é seguro, medido:** o corpo de `_roda_o_gate` usa `m.fontes_injetadas` (`:3664`), nunca o
parâmetro; e `:3843` faz `m.fontes_injetadas = fontes_injetadas` **antes** da chamada de `:3859` —
são o mesmo objeto. O call site é **único** (`grep` confirmou).

**Done when:**

- [ ] `fontes_injetadas` sai da assinatura de `:3634`
- [ ] `fontes_injetadas=fontes_injetadas` sai do call site de `:3861`
- [ ] `m.fontes_injetadas = fontes_injetadas` de `:3843` **permanece** — é ele que alimenta o corpo
- [ ] `grep -n "_roda_o_gate" src/v2/engine/deliverable.py` confirma que segue havendo 1 definição e
      1 chamada
- [ ] `ruff check src/v2/engine/deliverable.py --select=ARG001` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ 1228 + os de A, zero falhas

**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): _roda_o_gate perde o parametro fontes_injetadas (S1172)`

---

### Fase C — os 19 LOW

---

#### T-C1: os 13 `S7498` de `corpus/parser.py` [P]

**What:** `dict(…)` → literal nas 13 ocorrências.
**Where:** `apps/api-ai-squad/src/corpus/parser.py` (218, 238, 257, 279, 300, 337, 359, 388, 403,
420, 465, 486, 558)
**Depends on:** T-B2
**Reuses:** —
**Requirement:** SQ4-10

**Tools:** MCP: NONE · Skill: NONE

⚠️ **Não usar `ruff --fix` cego.** O ruff marca parte destes como *hidden fixes* que só saem com
`--unsafe-fixes`; e `:279` é `AgentTension, dict(agent_slug=slug, …), origin=origin` — argumento
posicional no meio de uma chamada, onde a reescrita é mais fácil de errar.

**Done when:**

- [ ] As 13 viram literais com **as mesmas chaves e os mesmos valores**
- [ ] Nenhuma conversão feita em `dict(**algo)` ou com chave não-identificadora (se houver, a
      ocorrência **fica como está** e é registrada aqui com o motivo)
- [ ] `ruff check src/corpus/parser.py --select=C408` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ o total após a Fase B, zero falhas

**Tests:** unit (`tests/test_corpus_*.py`, per TESTING.md) · **Gate:** quick
**Commit:** `style(corpus): dict() vira literal em parser.py (S7498)`

---

#### T-C2: o `S7498` de `llm/provider.py` e o `S1481` de `config.py` [P]

**What:** uma conversão para literal e um `scheme` → `_`.
**Where:** `apps/api-ai-squad/src/llm/provider.py:917` e `apps/api-ai-squad/src/config.py:672`
**Depends on:** T-B2
**Reuses:** —
**Requirement:** SQ4-11, SQ4-12

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `provider.py:917` `kwargs = dict(…)` vira literal, mesmas chaves e valores
- [ ] `config.py:672` `scheme, sep, rest = url.partition("://")` vira `_, sep, rest = …` —
      **preservando o desempacotamento de três**, que `partition` sempre devolve
- [ ] Conferido que `sep` e `rest` seguem sendo lidos abaixo (se `sep` também não for, o `ruff`
      acusa `RUF059` e a correção o inclui)
- [ ] `ruff check src/llm/provider.py src/config.py --select=C408,RUF059,F841` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ o total após a Fase B, zero falhas

**Tests:** unit · **Gate:** quick
**Commit:** `style(squad): literal em provider.py e descarte explicito em config.py`

---

#### T-C3: o `S117` de `v2/engine/runner.py` [P]

**What:** `porUnidade` → `por_unidade`, em todas as ocorrências do escopo.
**Where:** `apps/api-ai-squad/src/v2/engine/runner.py:280` e o restante da função que a contém
**Depends on:** T-B2
**Reuses:** —
**Requirement:** SQ4-13

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] Renomeada na declaração **e** em todo uso dentro da função —
      `grep -n "porUnidade" src/` devolve **zero**
- [ ] Confirmado que o nome não vaza para fora da função (não é chave de dict nem atributo público)
- [ ] `ruff check src/v2/engine/runner.py --select=N806` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ o total após a Fase B, zero falhas

**Tests:** unit · **Gate:** quick
**Commit:** `style(squad-v2): porUnidade vira por_unidade (S117)`

---

#### T-C4: o `S5713` de `deliverable.py` e o `S7500` de `verification.py` [P]

**What:** `except` redundante e comprehension desnecessária.
**Where:** `apps/api-ai-squad/src/v2/engine/deliverable.py:272` e
`apps/api-ai-squad/src/v2/engine/verification.py:570`
**Depends on:** T-B2
**Reuses:** —
**Requirement:** SQ4-14, SQ4-15

**Tools:** MCP: NONE · Skill: NONE

⚠️ **`deliverable.py:272` está dentro do parser de JSON com prosa.** `except (json.JSONDecodeError,
ValueError)` vira `except ValueError` porque `JSONDecodeError` **deriva** de `ValueError` — o
conjunto capturado é idêntico. O `pass` que cai na varredura e a ordem `try: return
_loads_lenient(s)` → `except` → `start = s.find("{")` **não mudam**.

**Done when:**

- [ ] `:272` vira `except ValueError:`, com o `pass` e o comentário preservados
- [ ] Um teste cobre o ramo: entrada que é JSON válido seguido de prosa continua caindo na varredura
      e devolvendo o objeto (se já houver teste equivalente, referenciá-lo aqui em vez de duplicar)
- [ ] `verification.py:570` `{w for w in re.findall(r"[a-z0-9]{5,}", c)}` vira
      `set(re.findall(r"[a-z0-9]{5,}", c))`
- [ ] `ruff check src/v2/engine/deliverable.py src/v2/engine/verification.py --select=C416,C417` sai limpo
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`
- [ ] Test count: ≥ o total após a Fase B, zero falhas

**Tests:** unit · **Gate:** quick
**Commit:** `style(squad-v2): except redundante e set() direto (S5713, S7500)`

---

### Fase D — a guarda

---

#### T-D1: `ruff` fixado e configurado

**What:** `ruff==0.16.3` no `requirements-dev.txt` e um `ruff.toml` com o `select` enumerado de D2.
**Where:** `apps/api-ai-squad/requirements-dev.txt` (novo pin) e `apps/api-ai-squad/ruff.toml` (novo)
**Depends on:** T-C1, T-C2, T-C3, T-C4
**Reuses:** `scripts/venv-utils.mjs` — `requirementsFile()` já prefere `requirements-dev.txt`, e o
`.requirements.sha256` faz o venv se reinstalar sozinho quando o arquivo muda. **Nada mais a ligar.**
**Requirement:** SQ4-16, SQ4-17

**Tools:** MCP: NONE · Skill: NONE

**Por que `ruff.toml` e não `pyproject.toml`:** este serviço **não tem** `pyproject.toml` — as deps
vivem em `requirements*.txt` e o `venv-utils.mjs` conta com isso. Criar um `pyproject` só para
hospedar config do linter arrisca mudar como o pip resolve o pacote.

**Done when:**

- [ ] `ruff==0.16.3` (versão **fixada**, `==` e não `>=`) em `requirements-dev.txt`
- [ ] `ruff.toml` com `select` **enumerado**:
      `F821, F841, RUF059, ARG001, ARG002, N806, C408, C416, C417, C419` — nunca herdando o default
- [ ] Comentário no topo do `ruff.toml` registrando o número medido: default = **293** achados,
      este `select` = **31** antes desta onda
- [ ] `target-version` casando com `sonar.python.version=3.13` e o `python:3.13-alpine` do Dockerfile
- [ ] `src = ["src"]` e exclusão de `__pycache__`, espelhando `sonar-project.properties`
- [ ] `rm -rf .venv && node scripts/setup.mjs` (ou `pnpm --filter api-ai-squad run setup`) instala o
      ruff sem intervenção manual — **provado**, não presumido
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`

**Tests:** none (config; nenhuma camada de código da matriz do TESTING.md é criada ou alterada)
**Gate:** quick
**Commit:** `chore(squad): ruff 0.16.3 fixado, com select estreito e medido`

---

#### T-D2: `Recipe` sob `TYPE_CHECKING` em `engine/runner.py` [P]

**What:** eliminar os 2 `F821` benignos pelo caminho correto.
**Where:** `apps/api-ai-squad/src/engine/runner.py` (bloco de imports; usos em `:150` e `:374`)
**Depends on:** T-D1
**Reuses:** `src/corpus/entities.py` (onde vivem os `*Doc`); o import que já traz `RecipePhase` em `:31`
**Requirement:** SQ4-18

**Tools:** MCP: NONE · Skill: NONE

**Contexto medido:** o arquivo tem `from __future__ import annotations` em `:16`, então a anotação
**nunca é avaliada** e não há defeito hoje. Corrige-se assim mesmo (D3) para que `F821` — a regra
que pegou os defeitos da Fase A — não vire ruído que o time aprende a ignorar. **`# noqa` é
proibido nesta tarefa**: silenciaria a regra justamente onde ela precisa ser confiável.

⚠️ **Antes de importar, confirmar o nome real.** `grep "^class Recipe"` em `src/` devolve
`RecipeRoleDoc`, `RecipePhaseDoc` e `RecipeDoc` — **não existe** uma classe `Recipe` em
`corpus/entities.py`. Descobrir de onde `Recipe` deveria vir (talvez `loader`, talvez um alias, talvez
o nome correto seja `RecipeDoc`) **é parte da tarefa**. Se não houver origem, a anotação está
simplesmente errada e a correção é apontá-la para o tipo certo.

**Done when:**

- [ ] A origem real de `Recipe` está identificada e registrada aqui
- [ ] `if TYPE_CHECKING:` importa o nome certo; **nenhum `# noqa`** acrescentado
- [ ] `ruff check src/engine/runner.py --select=F821` sai limpo
- [ ] `python -c "import typing, engine.runner as m; typing.get_type_hints(m._montar_plano)"`
      resolve sem `NameError` — a prova de que a anotação agora é honesta
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad): anotacao Recipe sob TYPE_CHECKING (F821)`

---

#### T-D3: os 11 `ARG002` que só o ruff vê, em `ignore` datado [P]

**What:** deixar `ruff check src` em **zero** sem apagar a regra para o futuro.
**Where:** `apps/api-ai-squad/ruff.toml` (bloco `per-file-ignores`)
**Depends on:** T-D1
**Reuses:** —
**Requirement:** SQ4-17

**Tools:** MCP: NONE · Skill: NONE

**Os 11, medidos em 16/08:** `adapters/config/aws_secret_source.py:83`,
`adapters/config/exclude_fields_source.py:40`, `adapters/config/test_db_url_source.py:35` (os três
são `field` — assinatura de porta do pydantic-settings, imposta de fora);
`llm/provider.py:911,912,953,953,954` (`temperature`, `response_format`, `max_tokens` — contrato do
provider que cada implementação cumpre parcialmente); `routes/sessions.py:178` (`phase_id`, `kind`,
`delta` — assinatura de callback).

**Por que `per-file-ignores` e não tirar `ARG002` do `select`:** tirar do select apagaria a regra
para **todo arquivo futuro**; o ignore por caminho mantém a rede ligada onde ela ainda pega coisa.

**Done when:**

- [ ] `per-file-ignores` cobre **exatamente** os 3 caminhos, nunca um glob amplo como `src/**`
- [ ] Cada entrada tem comentário com **a data (2026-08-16), a contagem e o motivo** — assinatura
      imposta por biblioteca ou por contrato de callback
- [ ] `ARG001` **não** entra em nenhum ignore — foi ele que pegou o `S1172` da T-B2
- [ ] `ruff check src` sai com **0 achados e exit code 0**
- [ ] Registrado aqui que os 11 são dívida consciente, candidata a onda posterior

**Tests:** none (config) · **Gate:** quick
**Commit:** `chore(squad): per-file-ignores datado dos ARG002 de assinatura imposta`

---

#### T-D4: `ruff` entra no gate local

**What:** `pnpm --filter api-ai-squad run test` passa a rodar o linter junto dos testes.
**Where:** `apps/api-ai-squad/scripts/test.mjs`
**Depends on:** T-D2, T-D3
**Reuses:** `scripts/venv-utils.mjs` — `runInVenv`, `binDir` e `ensureVenv` já existem; o script tem
7 linhas e o padrão a seguir está nele
**Requirement:** SQ4-19

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `test.mjs` roda `ruff check src` **antes** do pytest — falha de lint aparece em 1s, não depois
      de 36s de suíte
- [ ] O binário é resolvido pelo venv (`join(binDir, 'ruff')`), **não** por `ruff` no PATH do host —
      é o que garante a versão fixada da T-D1
- [ ] Lint reprovado **falha o comando localmente** (exit code ≠ 0) — local é onde deve doer
- [ ] `pnpm --filter api-ai-squad run test` executa lint + suíte e passa
- [ ] O tempo total do gate segue **abaixo de 90 s** (hoje 35,74 s + ~1 s de ruff)
- [ ] Gate check passa: `cd apps/api-ai-squad && .venv/bin/pytest -q`

**Tests:** none (script de build; sem camada da matriz) · **Gate:** quick
**Commit:** `chore(squad): ruff roda no gate local antes da suite`

---

#### T-D5: passo não-bloqueante do `ruff` no `buildspec.yml`

**What:** aviso no CI, na mesma política dos passos vizinhos.
**Where:** `apps/api-ai-squad/buildspec.yml` (fase `pre_build`, logo após a linha 102 do
`test-coverage.mjs`)
**Depends on:** T-D4
**Reuses:** o padrão literal já usado em `:102` e `:71` —
`'<comando> || echo "[buildspec] AVISO: … isto nao derruba o build."'`
**Requirement:** SQ4-20

**Tools:** MCP: NONE · Skill: NONE

⚠️ **Este buildspec é ARQUIVO DO REPO** (não inline no CodeBuild) e quebrá-lo derruba o build inteiro
do serviço — foi assim que o front ficou 6 dias sem deploy. O venv já existe neste ponto da fase
porque `test-coverage.mjs` roda antes e chama `ensureVenv()`.

**Done when:**

- [ ] Passo acrescentado **depois** do `test-coverage.mjs`, com `|| echo "[buildspec] AVISO: …"` —
      **não** derruba o build (D2)
- [ ] A mensagem de aviso diz o que fazer (rodar `pnpm --filter api-ai-squad run test` local), no
      mesmo tom das outras
- [ ] `pnpm sonar:check-buildspec` (a guarda `scripts/dev/sonar-buildspec-check.mjs`) passa
- [ ] O YAML é válido — conferido por parse, não por leitura
- [ ] **Nenhuma** alteração em `runtime-versions`, no pin `sonarqube-scanner@4.4.0` ou na linha do
      `sonar-scanner` — fora de escopo e historicamente caro
- [ ] `sonar.qualitygate.wait` **continua ausente** (D6)

**Tests:** none (config de CI) · **Gate:** quick
**Commit:** `ci(squad): passo de ruff nao-bloqueante no buildspec`

---

### Fase E — medição e entrega

---

#### T-E1: varredura final local

**What:** provar, antes de abrir MR, que o alvo foi batido — sem depender do build de `homolog`.
**Where:** `apps/api-ai-squad/`
**Depends on:** T-D5
**Reuses:** ⭐ a cobertura local **reproduz a remota byte a byte** (medido na onda 3): o `term` do
`test:coverage` é o veredito, e a T-E2 vira confirmação, não descoberta
**Requirement:** SQ4-09 (parcial)

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] `.venv/bin/pytest -q` — verde, **< 90 s**, contagem ≥ 1228 + os novos, **zero** testes removidos
- [ ] `ruff check src` — **0 achados**, exit 0
- [ ] `pnpm --filter api-ai-squad run test:coverage` — cobertura **≥ 86,9%** (não regredir)
- [ ] `git diff develop...HEAD --stat` revisado arquivo a arquivo — **nada** fora dos 8 arquivos
      previstos (`v2/engine/{deliverable,runner,verification}.py`, `corpus/parser.py`,
      `llm/provider.py`, `config.py`, `engine/runner.py`, `ruff.toml`) mais
      `requirements-dev.txt`, `scripts/test.mjs`, `buildspec.yml` e os testes
- [ ] **A prova da guarda (SQ4-16, teste independente da spec):** revertendo a T-A1 numa cópia,
      `ruff check src` acusa os `F821` de `structured`/`raw` — e o commit da reversão **não** entra
      na branch

**Tests:** none (varredura) · **Gate:** full — `.venv/bin/pytest -q` **e** `-m pg` se houver banco
descartável disponível
**Commit:** —

---

#### T-E2: MR, merge em `homolog` e medição no `sonarlab`

**What:** entregar e **medir**; o veredito é a API, não o painel.
**Where:** GitLab + `sonarlab.mjv.com.br`
**Depends on:** T-E1
**Reuses:** o protocolo de medição da `spec.md`
**Requirement:** SQ4-09

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] MR de `fix/sonar-api-squad-onda-4` → `develop`, com o corpo listando os 22 achados por regra
- [ ] MR `develop` → **`homolog`** — sem ela **não há análise nova** (os pipelines disparam de
      `homolog`, D5)
- [ ] `project_analyses/search` confirma análise **posterior** a `5bd9ec20` (2026-08-16T16:32 UTC)
- [ ] `qualitygates/project_status` devolve `status: OK` — e as **14 condições conferidas UMA A UMA**,
      não pelo agregado (R3)
- [ ] `issues/search?resolved=false&facets=rules` devolve `code_smells = 2` e **só** os 2 `S1135`
- [ ] `coverage` ≥ 86,9%, `bugs` = 0, `reliability_rating` = A, `security_hotspots` = 0 — **nenhuma
      das 12 condições verdes regrediu**
- [ ] Achado novo que a onda não previu ⇒ **registrar antes de corrigir** (a onda 3 abriu 2 bugs
      corrigindo smells; o ciclo é medir, não prever)

**Tests:** none · **Gate:** —
**Commit:** —

---

#### T-E3: `STATE.md` e o fechamento da spec

**What:** registrar a decisão do ruff e o achado de que o Sonar publicou `bugs = 0` com dois
`NameError` vivos.
**Where:** `.specs/project/STATE.md` e `.specs/features/sonar-api-squad-onda-4/tasks.md` (placar)
**Depends on:** T-E2
**Reuses:** o formato `D-<TEMA>-NN` já usado no `STATE.md`
**Requirement:** SQ4-21

**Tools:** MCP: NONE · Skill: NONE

**Done when:**

- [ ] Decisão registrada: `ruff` com `select` estreito, por que não o default (293 × 31), e por que
      não-bloqueante no CI
- [ ] Lição registrada: **`bugs = 0` do Sonar não significa ausência de defeito** — o analisador
      Python não faz análise de fluxo de nomes, e reportou um `UnboundLocalError` como `S1481` LOW
      cujo conselho literal **mascararia** o defeito
- [ ] Placar por commit preenchido nesta `tasks.md`, no formato da onda 3
- [ ] Os 11 `ARG002` e os 262 achados do ruff fora do `select` registrados como dívida com dono

**Tests:** none · **Gate:** —
**Commit:** `docs(spec): fecha a onda 4 — gate OK e a guarda ligada`

---

## Parallel Execution Map

```
Fase A (T-A1 e T-A2 tocam arquivos distintos; T-A3 depende de T-A1)
  T-A1 ──→ T-A3
  T-A2

Fase B (sequencial — mesmo arquivo)
  T-A1, T-A3 ──→ T-B1 ──→ T-B2

Fase C (paralelo — quatro conjuntos de arquivos disjuntos)
  T-B2 ──┬── T-C1 [P]   corpus/parser.py
         ├── T-C2 [P]   llm/provider.py + config.py
         ├── T-C3 [P]   v2/engine/runner.py
         └── T-C4 [P]   v2/engine/deliverable.py + v2/engine/verification.py

Fase D
  T-C1…T-C4 ──→ T-D1 ──┬── T-D2 [P]   engine/runner.py
                       └── T-D3 [P]   ruff.toml
                            ──→ T-D4 ──→ T-D5

Fase E (sequencial)
  T-D5 ──→ T-E1 ──→ T-E2 ──→ T-E3
```

**Por que a Fase B não é paralela:** T-B1 e T-B2 editam o **mesmo arquivo** em linhas próximas
(`:3489`/`:3675` e `:3634`/`:3861`). Estado mutável compartilhado ⇒ sem `[P]`, mesmo com testes
paralelos-seguros.

**Por que T-D2 e T-D3 são `[P]`:** arquivos distintos (`engine/runner.py` × `ruff.toml`) e ambos
dependem só de T-D1. T-D4 espera os dois porque o gate local só pode exigir `ruff check` limpo
depois que ele **estiver** limpo.

⚠️ **R5 vale para toda a execução:** um commit por tarefa, `git diff` de **todos** os arquivos antes
de cada commit e **nenhum `git stash`** — a working tree deste repositório já foi capturada por
sessão concorrente.

---

## Task Granularity Check

| Tarefa | Escopo | Status |
| --- | --- | --- |
| T-A1 | 1 função + 1 teste | ✅ Granular |
| T-A2 | 1 método + 1 call site + 1 teste | ✅ Granular |
| T-A3 | 1 bloco de comentário (com porta de escalação) | ✅ Granular |
| T-B1 | 2 linhas, 1 arquivo, mesma regra | ✅ Granular (coeso) |
| T-B2 | 1 assinatura + 1 call site | ✅ Granular |
| T-C1 | 1 arquivo, 1 regra, 13 ocorrências mecânicas | ✅ Granular (coeso) |
| T-C2 | 2 arquivos, 2 linhas | ⚠️ OK — uma linha cada, mesma natureza mecânica |
| T-C3 | 1 renomeação em 1 escopo | ✅ Granular |
| T-C4 | 2 arquivos, 2 linhas | ⚠️ OK — uma linha cada, mesma natureza mecânica |
| T-D1 | 2 arquivos de config | ✅ Granular |
| T-D2 | 1 bloco de import | ✅ Granular |
| T-D3 | 1 bloco de config | ✅ Granular |
| T-D4 | 1 script de 7 linhas | ✅ Granular |
| T-D5 | 1 passo de buildspec | ✅ Granular |
| T-E1 | varredura (sem edição) | ✅ Granular |
| T-E2 | entrega + medição | ✅ Granular |
| T-E3 | 2 documentos | ✅ Granular |

Nenhuma tarefa reprovou. As duas ⚠️ agrupam **uma linha por arquivo** da mesma natureza — separá-las
geraria commits de uma linha sem ganho de isolamento.

---

## Diagram–Definition Cross-Check

| Tarefa | `Depends on` (corpo) | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T-A1 | None | raiz | ✅ |
| T-A2 | None | raiz | ✅ |
| T-A3 | T-A1 | `T-A1 → T-A3` | ✅ |
| T-B1 | T-A1, T-A3 | `T-A1, T-A3 → T-B1` | ✅ |
| T-B2 | T-B1 | `T-B1 → T-B2` | ✅ |
| T-C1 | T-B2 | `T-B2 → T-C1` | ✅ |
| T-C2 | T-B2 | `T-B2 → T-C2` | ✅ |
| T-C3 | T-B2 | `T-B2 → T-C3` | ✅ |
| T-C4 | T-B2 | `T-B2 → T-C4` | ✅ |
| T-D1 | T-C1, T-C2, T-C3, T-C4 | `T-C1…T-C4 → T-D1` | ✅ |
| T-D2 | T-D1 | `T-D1 → T-D2` | ✅ |
| T-D3 | T-D1 | `T-D1 → T-D3` | ✅ |
| T-D4 | T-D2, T-D3 | `T-D2, T-D3 → T-D4` | ✅ |
| T-D5 | T-D4 | `T-D4 → T-D5` | ✅ |
| T-E1 | T-D5 | `T-D5 → T-E1` | ✅ |
| T-E2 | T-E1 | `T-E1 → T-E2` | ✅ |
| T-E3 | T-E2 | `T-E2 → T-E3` | ✅ |

Nenhuma tarefa `[P]` depende de outra da mesma fase. Sem divergências.

---

## Test Co-location Validation

Matriz de referência: `.specs/codebase/TESTING.md` — `api-ai-squad` tem **Unit (pytest)** para
`src/corpus/*`, rotas e módulos de código; **Integration (`-m pg`)** só para migrations/ingestão.
Gate quick = `cd apps/api-ai-squad && .venv/bin/pytest -q`. Paralelismo: unit **é** seguro; `-m pg`
**não** é.

| Tarefa | Camada tocada | Matriz exige | Tarefa diz | Status |
| --- | --- | --- | --- | --- |
| T-A1 | `v2/engine/deliverable.py` (motor) | unit | unit | ✅ |
| T-A2 | `v2/engine/runner.py` (motor) | unit | unit | ✅ |
| T-A3 | comentário — nenhuma camada | none | none | ✅ |
| T-B1 | `v2/engine/deliverable.py` | unit | unit | ✅ |
| T-B2 | `v2/engine/deliverable.py` | unit | unit | ✅ |
| T-C1 | `src/corpus/*` | unit (`test_corpus_*.py`) | unit | ✅ |
| T-C2 | `llm/provider.py`, `config.py` | unit | unit | ✅ |
| T-C3 | `v2/engine/runner.py` | unit | unit | ✅ |
| T-C4 | `v2/engine/{deliverable,verification}.py` | unit | unit | ✅ |
| T-D1 | config (`ruff.toml`, `requirements-dev.txt`) | none | none | ✅ |
| T-D2 | `engine/runner.py` (import) | unit | unit | ✅ |
| T-D3 | config (`ruff.toml`) | none | none | ✅ |
| T-D4 | script de build | none | none | ✅ |
| T-D5 | config de CI | none | none | ✅ |
| T-E1 | varredura | none | none | ✅ |
| T-E2 | entrega | none | none | ✅ |
| T-E3 | documentação | none | none | ✅ |

Nenhuma violação. Nenhum `Tests: none` justificado por "coberto em outra tarefa" — os cinco `none`
são config, script ou documento, exatamente o que a matriz classifica como sem cobertura exigida.

⚠️ **Nenhuma tarefa exige `-m pg`.** Os 8 arquivos tocados não incluem migrations nem ingestão, e o
gate quick basta — o `full` só aparece na T-E1, e ali como conferência oportunista.

---

## Placar por commit

| Tarefa | Commit | Suíte | O que fechou |
| --- | --- | ---: | --- |
| — | `df3aa057` (spec) | 1228 | linha de base (2026-08-16) |
| **T-A1** ✅ | `c43c4953` | **1231** | `UnboundLocalError` de `_repara_headline` + o `S1481` de `structured` |
| **T-A2** ✅ | `769ed662` | **1234** | `NameError` de `prim`/`units` na auditoria de spawn |
| **T-A3** ✅ | `31ac7db4` | 1234 | comentário órfão realocado (o código **não** se perdeu) |
| **T-B1** ✅ | `c4f58904` | 1234 | os 2 `S1854` → **C1/C2** |
| **T-B2** ✅ | `9a221d60` | 1234 | o `S1172` → os 3 MEDIUM fechados |
| **T-C1** ✅ | `c0937822` | 1234 | 13 `S7498` do `corpus/parser.py` |
| **T-C2/3/4** ✅ | `c2f4e415` | **1235** | `S7498`, `S1481`, `S117`, `S5713`, `S7500` |
| **T-D1/D3** ✅ | `4b54f735` | 1235 | `ruff==0.16.3` + `ruff.toml` (select + ignores) |
| **T-D2** ✅ | `d1b038f0` | 1235 | os 2 `F821` — `ruff check src` → **0** |
| **T-D4** ✅ | `1d3d9021` | 1235 | `ruff` no gate local, antes da suíte |
| **T-D5** ✅ | `ed514491` | 1235 | passo não-bloqueante no `buildspec.yml` |
| **T-E1** ✅ | — | 1235 | varredura final |
| **T-E2** ✅ | `350a2b1d` (!370) · `29a3eb9b` (!371) | 1235 | entrega e medição → **gate OK** |
| **T-E3** ✅ | `f0e107bc` + esta | 1235 | `STATE.md` (D-RUFF-01) e o placar |

**Onda 4 COMPLETA — as 5 fases ✅.** Suíte **1228 → 1235** (7 testes novos, todos de
caracterização), gate em **37,9 s** com o lint incluído (teto da spec: 90 s).

---

## 🟢 Veredito — análise `9af4eb60`, 2026-08-16T18:52:04 UTC

**`alert_status: OK` — as 14 de 14 condições verdes**, conferidas uma a uma pela API, não pelo
agregado (R3).

```
code_smells 2 (só os 2 S1135/TODO, fora por D1) · sqale_index 0 MIN · bugs 0 · hotspots 0
coverage 87,3% · new_coverage 87,9% · vulnerabilities 0 · duplicação 2,3% · ncloc 13.199
reliability A · security A · maintainability A
```

O inventário por regra devolve **exatamente** os 2 `S1135` previstos — **nenhum achado novo**, e
nenhuma troca de um smell por outro (o modo como a onda 2 se enganou, R3).

### Success Criteria da spec, um a um

| Métrica | Meta | Medido | |
| --- | ---: | ---: | :-: |
| `alert_status` | OK (14 de 14) | **OK (14 de 14)** | ✅ |
| `software_quality_medium_issues` | 0 | **0** | ✅ |
| `new_software_quality_medium_issues` | 0 | **0** | ✅ |
| `code_smells` | 2 | **2** | ✅ |
| `sqale_index` | ≤ 5 min | **0 min** | ✅ |
| `F821` reais no ruff | 0 | **0** | ✅ |
| `ruff check` no `select` de D2 | 0 | **0**, exit 0 | ✅ |
| `coverage` / `new_coverage` | ≥86,9% / ≥80% | **87,3% / 87,9%** | ✅ |
| `bugs` / `reliability_rating` | 0 / A | **0 / A** | ✅ |
| suíte (gate default) | verde, < 90 s | **1235 passed, 37,9 s** | ✅ |

### A trajetória em quatro dias

| | 14/08 (`14cc41e7`) | 16/08 03:16 | 16/08 16:32 | **agora (`9af4eb60`)** |
| --- | ---: | ---: | ---: | ---: |
| condições em ERROR | 10 de 16 | 2 de 14 | 2 de 14 | **0 de 14** |
| débito (`sqale_index`) | 1.149 min | — | 95 min | **0 min** |
| cobertura | 57,2% | 86,8% | 86,9% | **87,3%** |
| HIGH / MEDIUM | 35 / 11 | 10 / 0 | 0 / 3 | **0 / 0** |
| bugs / hotspots | 1 / 22 | 0 / 0 | 0 / 0 | **0 / 0** |

⚠️ **Gate verde não é permanente.** Ele já esteve verde em 04/08 e durou **10 dias** — bastou um
merge grande sem teste (o motor v2) para voltar a 10 condições em ERROR. A diferença desta vez é
que existe uma guarda local: `ruff check src` roda antes de cada suíte e reprova.

---

## Dívida registrada, com dono

O que esta onda mediu e **deliberadamente** não fechou:

| O quê | Onde | Por quê |
| --- | --- | --- |
| 2 `S1135` (TODO) | `engine/runner.py:70`, `v2/engine/deliverable.py:324` | D1 — trabalho de produto; `INFO` não entra em condição |
| 262 achados do ruff fora do `select` | `src/` inteiro | D2 — 144 `UP045`, 34 `ISC004`, 26 `BLE001`; onda própria |
| 11 `ARG` em `per-file-ignores` | adapters, provider, routes | assinatura imposta de fora; mexer é mexer em contrato |
| `cognitive_complexity` 2.830 | `src/` | nenhuma condição do gate a cobra hoje |
| `missing, winner` sobrescrito | `v2/engine/deliverable.py:3814`→`:3817` | nem Sonar nem ruff pegam essa forma |
| `session-primitives/` ausente | `crew_data/engine/` | `prim.mode` é `''` sempre ⇒ `declare_count` nunca é `True` |
| `sonar-scanner` no buildspec do `web` | `apps/web/buildspec.yml` | pré-existente em `develop`, outro serviço |

### T-E1 — varredura final, medida

| Critério | Meta | Medido |
| --- | --- | --- |
| `pnpm --filter api-ai-squad run test` | verde, < 90 s | ✅ **1235 passed, 173 skipped, 37,9 s** |
| `ruff check src` | 0 achados, exit 0 | ✅ **`All checks passed!`, exit 0** |
| cobertura | ≥ 86,9% | ✅ **87,29%** (1.075 → **1.045** descobertas) |
| arquivos tocados | só os previstos | ✅ 8 de produção + 3 de teste + 4 de config/spec |
| `apps/web` intocado | — | ✅ `git diff develop...HEAD -- apps/web/` vazio |

**A prova da guarda (SQ4-16).** O `select` desta onda, rodado contra o código de **antes**
das correções (`c43c4953^` e `769ed662^`), acusa os quatro nomes dos dois defeitos:

```
deliverable.py:3611  F821 Undefined name `structured`   +  F841
deliverable.py:3619  F821 Undefined name `raw`
runner.py:2243-2244  F821 Undefined name `prim` (×2), `units`
```

É o que fecha o argumento: **1 segundo de linter local** contra as horas até o painel do
Sonar — e contra um `bugs = 0` que não era verdade.

### O que a execução das Fases C e D revelou

⭐ **As 13 conversões `dict()` → literal não foram feitas à mão nem por `--fix`.** Um
transform com `ast` localiza as chamadas seguras (sem `*args`, sem `**kwargs`, chave
identificadora) e reescreve por deslocamento de byte, de trás para frente — formatação e
comentários intactos, 124 linhas por 124. A verificação que **realmente** prova: retrato
semântico de `load_corpus()` sobre o corpus real, 5.397 linhas de JSON normalizado, **byte a
byte idêntico** antes e depois. A suíte sozinha não alcança os 13 parsers.

⭐ **O ramo do `except` que o `S5713` toca não tinha teste.** O caso coberto era prosa
**antes** do JSON, que nem entra ali (`s.startswith("{")` é falso). Faltava prosa **depois** —
quando `_loads_lenient` levanta e o `except` cai na varredura. Teste acrescentado.

⚠️ **`ARG001` precisou de ignore, contra a letra da T-D3.** A tarefa dizia que `ARG001` não
entraria em ignore nenhum, porque foi ele que pegou o `S1172` da T-B2. Mas
`routes/sessions.py:178` tem três `ARG001` de assinatura de callback. Resolvido **por
caminho**: o ignore vale só naquele arquivo, e a regra segue ligada em todo o resto —
inclusive em `v2/engine/deliverable.py`, onde ela fez o trabalho.

⚠️ **`_RENDERIZAVEIS` (`N806`) apareceu depois da T-C1** e o Sonar **não** o reporta — o
`S117` dele só acusou o `porUnidade`, que era camelCase de verdade. Constante local em
maiúscula é o idioma do arquivo; entrou no `per-file-ignores` com o motivo escrito.

⭐ **`runInVenv` não serve para encadear dois passos** — ele chama `process.exit` no `'exit'`
do filho, então o `ruff` antes do pytest derrubaria o script. O lint vai por `spawnSync`,
mesmo padrão do `test-coverage.mjs`.

🔴 **A guarda do buildspec sai com exit 1 — por `apps/web`, não por este serviço.** O
`api-ai-squad` passa nas **11** verificações. A falha do `web` ("nenhum comando
`sonar-scanner` no buildspec") é **pré-existente em `develop`**, e esta branch não toca
nenhum arquivo de `apps/web`. Fica registrada como dívida de outro dono.

### O que a execução da Fase A revelou

⭐ **O `NameError` de `prim` não perde só o registro — mata a sessão.** Medido: a exceção sobe
por `_spawn` → `_run_phase` → `_executa_fase` → `run`. Com `AUDIT_LOG` ligado, o motor v2 não
produz artefato nenhum. A spec dizia "a cada spawn", o que estava certo mas subestimava a
consequência.

⭐⭐ **Não existe `crew_data/engine/session-primitives/` neste checkout.** `load_primitive` é
fail-soft e devolve `Primitive(slug=…)` vazia para **toda** primitiva — `mode` é `''` e
`budget_per_unit` é `0` em `parallel-inquiry`, `synthesis`, `round-robin`, todas. Consequência
direta para o teste: a primeira versão da T-A2 comparava o registro de auditoria com o que o
loader devolve, ou seja, `''` com `''` — **passaria com o encanamento rompido**. Reescrita para
**injetar** uma primitiva conhecida (`mode="divergence"`, `budget_per_unit=137`, primo e
improvável) e afirmar que o valor registrado deriva dela. Efeito colateral a investigar noutra
onda: `declare_count = prim.mode == "divergence"` é sempre `False` hoje.

⚠️ **Havia QUATRO `analysis = m.analysis`, não três.** A T-B1 previa uma sobrevivente (`:3646`);
são duas — `_reconfere` (`:3414`) também lê a sua nas 5 linhas seguintes. A armadilha do
busca-e-substitui era maior do que a tarefa dizia.

⚠️ **Notado e NÃO corrigido** (fora de escopo, R-guardrail): `deliverable.py:3814`
`missing, winner = m.missing, m.winner` é sobrescrita em `:3817` sem ser lida entre as duas.
Nem o Sonar nem o `ruff` pegam essa forma.
