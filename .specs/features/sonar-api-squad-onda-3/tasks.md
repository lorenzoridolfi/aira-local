# Onda 3 — o motor v2 no sonarlab — Tarefas

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md) (D1–D8 fechadas)
**Status:** ✅ **FASE E COMPLETA — os 35 HIGH fechados.**
MRs !357 → develop · !358/!359 → homolog · !360/!361 (2 bugs que a onda introduziu) ·
!362/!363 (supressão por linha) · !364/!365 (marcador na prosa) · e esta.
Medido na análise `30426dce`: de **10 condições em ERROR para 2**, e as 2 são as de
`high_issues` — que esta última leva a zero.
**Base:** `develop` (`7ddaa72e`) · **branch:** `fix/sonar-api-squad-onda-3`
**Sem `design.md`:** nenhuma decisão arquitetural aberta. As duas propostas de desenho (o
*template method* da T5.9 e a fatia de `_spawn` na T5.12) estão marcadas como *a validar na
execução*, com plano B declarado na própria tarefa.

**Linha de base medida em 2026-08-15:** `870 passed, 173 skipped` em 32,78 s
(`.venv/bin/pytest -q`, gate default, sem `-m pg`).

---

## Resultados da execução

### Placar por commit

| Tarefa | Commit | Suíte | O que fechou |
| --- | --- | ---: | --- |
| T0.1, T0.2 | `40830b64` (spec) | 870 | linha de base |
| T1.1 | `39bfab62` | **874** | `bugs` 1→0 · reliability D→A (**C1, C2**) |
| T2.1 | `9efbcfd4` | 874 | 1× `S7632` + 4× `S1172` |
| T2.2 | `8c2fc576` | 874 | 1× `S7632` |
| T2.3 | `d672f273` | **885** | 2× `S6395` (os 2 `S6019` são falso positivo) |
| T2.4 | `028777a6` | 885 | 1× `S3358` → **C3, C4** menos os 2 falsos positivos |
| T3.1 | `cde32c1f` | **910** | 6 hotspots (v1+v2) |
| T3.2 | `ea875d43` | **924** | 6 hotspots |
| T3.3 | `476cc7b3` | **935** | 4 hotspots |
| T3.4–T3.7 | `cb9568a3` | **949** | 6 hotspots → **C5, C6** (22→0) |
| T4.1 | `2e0132cf` | **995** | `audit_render` 0,0% → **95%** |
| T4.2 | `600595ab` | 1015 | `deliverable` 11% → 16% |
| T4.3 | `c1ddb098` | 1048 | `deliverable` → 32% |
| T4.4 | `45d397f3` | 1095 | **`deliverable` → 82%** |
| T4.5–T4.6 | `e865d7c9` | 1119 | **`runner` 17% → 80%** |
| T4.7–T4.13 | `ce1ee374` | **1223** | os 6 módulos restantes → **C7, C8** |
| T5.1 | `b82b3650` | 1223 | `_secao_gate` 62→≤9 · `_secao_fases` 59→8 · `S1192` |
| T5.2 | `3de2147e` | 1223 | os 4 restantes do `audit_render` — **arquivo inteiro ≤15** |
| T5.3 | `683bb694` | 1223 | `_extract_json` 20→6 · `_coerce` 25→11 |
| T5.4 | `ea949c36` | 1223 | `_reconcile_decisao` 57→≤12 · `_winner_name` 20→8 |
| T5.5 | `3e85beb4` | 1223 | `_reconcile_conceitos` 37→9 · `_reconcile_recomendacao` 36→8 |
| T5.6 | `0c4d6bef` | 1223 | `_apply_cluster_legend` 61→10 · `_cluster_legend` 16→1 |
| T5.7 | `953148da` | 1223 | os 4 dentes determinísticos |
| T5.8 | `e778c22d` | 1223 | `_extract_claims` 76→0 · `_inventario_de_fontes` 35→≤9 |
| T5.14–T5.15 | `e76f3b38` | 1223 | `render_matrix` 32→14 · `parse_declared` 26→12 · `_merge_transpose` 16→6 |
| T5.13/16/17 | `ce9add42` | 1226 | `toolbox.build` 27→6 · `complete_tools` 23→13 · `verify_deliverable` 61→10 |
| T5.10–T5.11 | `b13e5ef0` | 1226 | 4 do runner: round-robin, verify_fn, contrato, `_run_phase` |
| T5.12 | `a172a027` | 1226 | **`_spawn` 75→11** — a closure de 247 linhas virou 6 métodos |
| T5.10 (run) | `756b0e9c` | 1226 | **`run` 50→11** — `runner.py` inteiro abaixo de 15 |
| T5.9 (1/3) | `16afb5eb` | 1226 | `_Montagem`: estado explícito · **297→127** |
| T5.9 (fix) | `d8429ac5` | **1228** | 🔴 2 defeitos que a promoção introduziu |
| T5.9 (2/3) | `035b5835` | 1228 | os 3 reparos promovidos: 72/49/37 → ≤16 |
| T5.9 (3/3) | `4af693f6` | 1228 | **`build_deliverable` 297→15** ✅

**353 testes novos, todos de caracterização.** Gate em **35,2 s** (teto da spec: 90 s).

### Fase D ✅ — cobertura por módulo, medida

| Módulo | antes | depois | | Módulo | antes | depois |
| --- | ---: | ---: | --- | --- | ---: | ---: |
| `audit_render.py` | **0,0%** | **95%** | | `structured.py` | 20% | **95%** |
| `deliverable.py` | 11% | **82%** | | `toolbox.py` | 26% | **83%** |
| `runner.py` | 15% | **80%** | | `audit.py` | 29% | **87%** |
| `verification.py` | 17% | **81%** | | `cancel.py` | 57% | **100%** |
| `dossier.py` | 27% | **88%** | | `loader.py` | 60% | **89%** |
| `methods.py` | 29% | **83%** | | `routes/sessions.py` | 84% | **84%** |

**TOTAL do serviço: 57,2% → 86%** (`7923` linhas, `1081` descobertas contra 3.388).

⭐ **O que mais rendeu não foi escrever teste — foi encontrar o interruptor certo.** Três
descobertas responderam por metade do salto:

1. **A v2 tem um módulo de configuração PRÓPRIO** (`src/v2/config.py`), separado de
   `src/config.py` e com os mesmos nomes de constante. Apontando `v2.config.SQUADS_DIR`
   para `tests/fixtures/squads`, as receitas aposentadas voltam a rodar — e
   `structured-debate` é a **única** com `round-robin`, `decision-council` a única com
   `anonymous-peer-review`. Nenhum squad do catálogo do produto aciona esses dois blocos,
   que somam ~180 linhas do runner.
2. **Parametrizar `build_deliverable` sobre TODA receita com template** levou o
   `deliverable.py` de 61% a 73% num teste só. A lista sai do disco, então receita nova
   entra na suíte sozinha.
3. **A suíte da v1 é molde direto:** 21 nomes de função são comuns aos dois módulos de
   `deliverable`, e `test_runner_stub.py` já roda o pipeline inteiro com `StubProvider`.

### Fase 0 ✅ — o que a medição mudou no plano

⭐ **A cobertura local reproduz o remoto BYTE A BYTE.** `pnpm --filter api-ai-squad run
test:coverage` devolve `TOTAL 7922 3388 57%` — os mesmos `lines_to_cover`, `uncovered_lines` e
percentual que a API do `sonarlab` publica para a análise `14cc41e7`. Módulo a módulo também bate
(`deliverable.py` 1271/1137/11%, `runner.py` 755/638/15%, `audit_render.py` 321/321/0%…).
**Consequência para a Fase D:** não é preciso esperar o build de `homolog` para saber se a meta foi
atingida — o `term` local é o veredito, e a T6.2 vira confirmação, não descoberta.

⭐ **O hotspot `S5247` foi RESOLVIDO, não deslocado.** `engine/deliverable.py:133` e
`v2/engine/deliverable.py:126` trazem `autoescape=True`, com comentário explicando por quê. A
pendência que estava aberta no `STATE.md` desde a onda 2 **está fechada** — e é por isso que ele
sumiu do inventário.

⚠️ **`develop` e `homolog` são IDÊNTICOS em `apps/api-ai-squad/src`** (`git diff --stat
develop...origin/homolog` vazio). A árvore analisada é a que está aqui: nenhum achado desta spec é
artefato de branch defasada.

🔴 **Os 2 `S6019` do `runner.py` são FALSO POSITIVO — medido, não suposto.** O Sonar afirma que o
`.*?` "só casará 0 repetições". Executado contra entrada real, o `_RESUMO_RE` captura
`'linha um\nlinha dois\n\n'` e o `_DECLARACOES_RE` captura a seção inteira até o próximo `##`. As
duas regex fazem exatamente o que o autor quis. A hipótese mais provável é o analisador tratar o
*lookahead* `(?=(?:^##+\s)|\Z)` como "casa vazio ⇒ casa sempre".
**Isto reescreve a T2.3:** não há defeito de comportamento a corrigir. O caminho passa a ser fechar
o `S6395` (o grupo `(?:…)` realmente é desnecessário) e verificar se remover esse grupo também
apaga o `S6019` — se não apagar, a decisão sobe para o usuário, porque aí a única saída seria
suprimir um achado que não descreve defeito nenhum.

---

## Alvo

| Condição | Hoje | Ao fim | Fase |
| --- | ---: | ---: | :-: |
| `software_quality_reliability_rating` / `new_reliability_rating` | **D** | **A** | A |
| `software_quality_medium_issues` / `new_…` | **11** | **0** | B |
| `security_hotspots_reviewed` / `new_…` | **0,0%** | **100%** | C |
| `coverage` | **57,2%** | **≥80%** | D |
| `new_coverage` | **35,0%** | **≥80%** | D |
| `software_quality_high_issues` / `new_…` | **35** | **0** | A + E |

---

## Execution Plan

```
Fase 0 — linha de base (sequencial, bloqueia tudo)
  T0.1 medir  →  T0.2 confirmar os 46 achados no código de hoje

Fase A — o bug (sequencial, bloqueia B, D e E)
  T1.1 medindo(): a exceção volta a propagar        (S1143 · fecha 2 condições)

Fase B — os 11 MEDIUM                    Fase C — os 22 hotspots S5852
  T2.1 provider.py (S7632 + 4×S1172)       T3.1 deliverable v1+v2, cabeçalho (6)
  T2.2 [P] v2/routes/sessions.py (S7632)   T3.2 v2/deliverable, corpo (6)
  T2.3 v2/runner regex (S6019+S6395 ×2)    T3.3 v2/runner (4)
        ↓ (mesmo arquivo)                  T3.4 [P] v2/dossier (2)
  T2.4 v2/runner ternário (S3358)          T3.5 [P] v2/verification (2)
                                           T3.6 [P] v2/methods (1)
                                           T3.7 [P] v2/structured (1)

Fase D — cobertura (13 tarefas [P] entre si, 1 arquivo de teste cada) + checkpoint
  T4.1 … T4.13   →   T4.14 checkpoint: agregado ≥80% local

Fase E — os 33 S3776 + 1 S1192 (paralelo ENTRE arquivos, sequencial DENTRO de cada um)
  audit_render:  T5.1 → T5.2
  deliverable:   T5.3 → T5.4 → T5.5 → T5.6 → T5.7 → T5.8 → T5.9 (build_deliverable, isolada)
  runner:        T5.10 → T5.11 → T5.12
  T5.13 [P] verification · T5.14 [P] structured · T5.15 [P] dossier
  T5.16 [P] toolbox      · T5.17 [P] provider

Fase F — fechamento (sequencial)
  T6.1 varredura final  →  T6.2 MR, merge em homolog e medição no sonarlab
```

**A ordem D antes de E é obrigatória e não é preferência** (D4): com `sonar.scm.disabled=true`
arquivo reescrito em bloco é marcado **inteiro** como novo; refatorar antes de cobrir afunda
`new_coverage`.

---

## Regras desta onda

- **Um commit por tarefa.** Revisar `git diff` de **todos** os arquivos antes de cada commit —
  este repositório já teve sessão concorrente capturando trabalho alheio. **Nenhuma tarefa usa
  `git stash`.**
- **Gate de toda tarefa:** `cd apps/api-ai-squad && .venv/bin/pytest -q` (gate default, **sem**
  `-m pg`). Equivalente: `pnpm --filter api-ai-squad test`.
- **O número de testes só sobe.** Toda tarefa declara a contagem esperada; queda é falha, mesmo
  com a suíte verde — teste apagado em merge é invisível na saída do pytest.
- **Cobertura:** `pnpm --filter api-ai-squad run test:coverage` (roda `pytest --cov=src` e gera
  `coverage.xml` + relatório `term`). O número por módulo sai do `term`; **nunca** usar a média do
  serviço para aprovar uma tarefa de módulo.
- ⛔ **Nunca rodar `-m pg` no caminho de cobertura** — o fixture faz `DROP SCHEMA crew CASCADE` e o
  secret vence a `AI_SQUAD_TEST_DB`.
- **Sem rede em teste:** usar o `StubProvider` já existente (`llm/provider.py`). Teste que chama
  LLM de verdade não entra.
- **Fase E, regra de ouro:** o teste de caracterização que a Fase D escreveu **não pode ser
  editado** junto com o refactor. Teste ajustado no mesmo commit não é rede, é eco.

---

## Task Breakdown

### Fase 0 — Linha de base

#### T0.1 — Medir a linha de base local

**What:** registrar, em números, o estado de partida da suíte e da cobertura por módulo.
**Where:** nenhum arquivo de produção — a saída vai para o topo deste `tasks.md`.
**Depends on:** None · **Requirement:** SQ3-01…05 (todas)
**Reuses:** `scripts/test-coverage.mjs`, `.coveragerc`

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `.venv/bin/pytest -q` registrado (esperado: **870 passed, 173 skipped**)
- [ ] `pnpm --filter api-ai-squad run test:coverage` roda e o `term` é colado aqui, com a linha de
      **cada um dos 12 módulos da v2**
- [ ] `grep -c 'filename="' coverage.xml` > 0 e `grep -c 'filename="/Users' coverage.xml` == 0
      (a armadilha do `relative_files`: sem isso o Sonar publica 0,0% com o arquivo presente)
- [ ] O total local é comparado com os 57,2% do remoto e a diferença, se houver, é explicada
      (o CI roda o mesmo comando; divergência grande significa que o CI mede outra coisa)

**Tests:** none (tarefa de medição) · **Gate:** quick

---

#### T0.2 — Confirmar os 46 achados e os 22 hotspots no código de hoje

**What:** provar que cada achado do retrato de 14/08 ainda existe na linha e na função que a spec
diz — e corrigir a spec onde não existir.
**Where:** `.specs/features/sonar-api-squad-onda-3/spec.md` (só se houver divergência)
**Depends on:** T0.1 · **Requirement:** SQ3-01…05
**Reuses:** as tabelas da spec

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] Os 35 HIGH conferidos por arquivo:linha:função — a spec nomeia todas as 33 funções `S3776`
- [ ] Os 11 MEDIUM conferidos
- [ ] Os 22 hotspots conferidos (`S5852`, linha a linha)
- [ ] ⚠️ Confirmado se o hotspot `S5247` (autoescape do Jinja, aberto desde a onda 2) foi
      **resolvido** ou apenas **deslocado** — ele sumiu do inventário e ninguém sabe por quê
- [ ] Divergência entre `develop` e a árvore analisada (que veio de `homolog`) registrada — ⚠️ usar
      diff de **três pontos** (`develop...homolog`); `..` mostra arquivo novo como `D`

**Tests:** none · **Gate:** none

---

### Fase A — O bug

#### T1.1 — `medindo()` volta a deixar a exceção subir (`S1143`)

**What:** remover o `return` de dentro do `finally` do `@contextmanager` `medindo()`, sem perder a
gravação do `timing`.
**Where:** `src/llm/provider.py:340-367`
**Depends on:** T0.2 · **Requirement:** SQ3-01
**Reuses:** `tests/test_openai_compat_provider.py` (padrão de teste do provider)

**Tools:** MCP: NONE · Skill: NONE

**O defeito:** com `rodadas == 0`, o `return` faz o gerador retornar em vez de relevantar; o
`_GeneratorContextManager.__exit__` devolve `True` e **a exceção some**. `medindo()` embrulha os 4
pontos onde a v2 fala com o LLM (`v2/engine/deliverable.py:2294`, `v2/engine/runner.py:2107` e
`:2652`, `v2/engine/verification.py:477`).

**Forma esperada da correção:** trocar o `return` por um `if` que **envolve** a gravação, não que
salta do bloco — a saída natural do `finally` relevanta sozinha.

**Done when:**
- [ ] Teste novo prova que `with medindo(...): raise RuntimeError(...)` **propaga**, com
      `rodadas == 0` — e ⚠️ **esse teste falha contra o código de hoje** (rodar antes de corrigir e
      registrar a falha; teste de regressão que já passa não prova nada)
- [ ] Teste novo prova que com rodadas medidas a exceção **também** propaga **e** o evento de
      `timing` continua sendo gravado
- [ ] Teste novo prova que sem exceção e sem rodadas **nenhum** evento é gravado (comportamento
      idêntico ao de hoje)
- [ ] `.venv/bin/pytest -q` verde — esperado **≥873 passed** (870 + 3), 173 skipped
- [ ] `bugs` some do inventário na análise da T6.2

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad): medindo() para de engolir excecao do bloco (S1143)`

---

### Fase B — Os 11 MEDIUM

#### T2.1 — `provider.py`: a supressão inválida e os 4 parâmetros mortos

**What:** corrigir o `# noqa` malformado da linha 365 e os 4 `S1172` de `complete_tools`.
**Where:** `src/llm/provider.py:365, 429-434`
**Depends on:** T1.1 (mesmo arquivo) · **Requirement:** SQ3-02
**Reuses:** as assinaturas dos overrides em `OpenAICompatProvider` e `AnthropicProvider`

**Tools:** MCP: NONE · Skill: NONE

⚠️ **A armadilha desta tarefa já custou uma condição verde na onda 2:** mexer em assinatura da base
sem conferir override abre `S2638`. `complete_tools` da base **degrada** para `complete()` de
propósito — o contrato tem de continuar aceitando os 4 parâmetros.

**Done when:**
- [ ] O `S7632` da linha 365 resolvido: **ou** o comentário passa a ter sintaxe válida, **ou** é
      removido — e a escolha é justificada por *o que ele silenciava ainda existe?*
- [ ] Os 4 `S1172` fechados sem quebrar contrato: cada override de `complete_tools` conferido um a
      um (`grep -n "def complete_tools" src/llm/provider.py`)
- [ ] Nenhum `S2638` novo: base e overrides com a **mesma** assinatura
- [ ] `.venv/bin/pytest -q` verde, contagem ≥ a da T1.1

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad): supressao invalida e parametros mortos em complete_tools`

---

#### T2.2 [P] — `v2/routes/sessions.py`: supressão inválida

**What:** corrigir (ou remover) o comentário de supressão da linha 250.
**Where:** `src/v2/routes/sessions.py:250`
**Depends on:** T1.1 · **Requirement:** SQ3-02
**Reuses:** a decisão tomada na T2.1 para o caso gêmeo

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `S7632` fechado, com a mesma justificativa da T2.1
- [ ] Se a supressão passar a **valer**, o que ela silenciava aparece: conferir se surgiu achado
      novo e tratá-lo aqui
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): supressao invalida em routes/sessions`

---

#### T2.3 — `v2/engine/runner.py`: as duas regex que só casam vazio

**What:** corrigir os 2 `S6019` (quantificador reluctant que só casa 0 repetições) e os 2 `S6395`
(grupo desnecessário) das linhas 69 e 580.
**Where:** `src/v2/engine/runner.py:69, 580`
**Depends on:** T1.1 · **Requirement:** SQ3-02
**Reuses:** `tests/test_runner_stub.py` (padrão de teste do runner da v1)

**Tools:** MCP: NONE · Skill: NONE

🔴 **REESCRITA PELA T0.2 — os `S6019` são falso positivo, medido.** As duas regex **funcionam**:
`_RESUMO_RE` captura `'linha um\nlinha dois\n\n'` e `_DECLARACOES_RE` captura a seção até o próximo
`##`. Não há comportamento a consertar. O que sobra é o `S6395` (o grupo `(?:^##+\s)` dentro do
lookahead é de fato desnecessário) e a hipótese de que é justamente esse grupo que confunde o
analisador.

**Done when:**
- [ ] Teste que fixa o casamento **atual** das duas regex (caracterização) — é a rede que prova que
      remover o grupo não muda nada
- [ ] `(?=(?:^##+\s)|\Z)` → `(?=^##+\s|\Z)` nas duas, fechando os 2 `S6395`
- [ ] Os testes de caracterização passam **sem alteração** depois da mudança
- [ ] ⚠️ Se a análise da T6.2 mostrar que os 2 `S6019` **sobreviveram**, a tarefa NÃO tenta
      "consertar" uma regex que funciona: a decisão sobe para o usuário (suprimir um achado que não
      descreve defeito exige D3 revisada)
- [ ] `.venv/bin/pytest -q` verde, contagem ≥ anterior + 2

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): regex do runner deixa de casar vazio (S6019/S6395)`

---

#### T2.4 — `v2/engine/runner.py`: ternário aninhado

**What:** extrair o condicional aninhado da linha 1041 para uma sentença independente.
**Where:** `src/v2/engine/runner.py:1041`
**Depends on:** T2.3 (mesmo arquivo) · **Requirement:** SQ3-02

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `S3358` fechado, sem mudar o valor resultante em nenhum dos ramos
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): extrai ternario aninhado do runner (S3358)`

---

### Fase C — Os 22 hotspots `S5852`

**Regra da fase:** cada regex reescrita precisa de teste que prove **o mesmo casamento de antes**
sobre as entradas legítimas (D4). E se alguma não ceder, a exceção é **registrada com o caso
concreto**, não silenciada por `ignore.multicriteria` — isso exigiria nova decisão do usuário (D3).

#### T3.1 — O cabeçalho duplicado: `deliverable.py` da v1 **e** da v2

**What:** reescrever as 3 regex do topo de `engine/deliverable.py` e as 3 gêmeas de
`v2/engine/deliverable.py`, **no mesmo commit**.
**Where:** `src/engine/deliverable.py:78-80` **+** `src/v2/engine/deliverable.py:65-67`
**Depends on:** T0.2 · **Requirement:** SQ3-03
**Reuses:** `tests/test_deliverable.py` (a suíte da v1 já exercita esse caminho)

**Tools:** MCP: NONE · Skill: NONE

⚠️ **D2 em ato:** são o mesmo bloco nos dois motores. Corrigir um lado só deixa 3 hotspots vivos e a
condição **não fecha**.

**Done when:**
- [ ] 6 hotspots fechados (3 na v1, 3 na v2)
- [ ] Teste prova casamento idêntico ao anterior nas entradas legítimas conhecidas — **nos dois
      módulos**
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad): regex de deliverable sem backtracking patologico (S5852)`

---

#### T3.2 — `v2/engine/deliverable.py`: as 6 regex do corpo

**What:** reescrever as regex das linhas 835, 836, 988, 989, 1247, 1652.
**Where:** `src/v2/engine/deliverable.py`
**Depends on:** T3.1 (mesmo arquivo) · **Requirement:** SQ3-03

**Done when:**
- [ ] 6 hotspots fechados · [ ] teste de casamento idêntico por regex
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): regex do corpo de deliverable (S5852)`

---

#### T3.3 — `v2/engine/runner.py`: 4 regex

**What:** reescrever as regex das linhas 177, 180, 285, 589.
**Where:** `src/v2/engine/runner.py`
**Depends on:** T2.4 (mesmo arquivo) · **Requirement:** SQ3-03

**Done when:**
- [ ] 4 hotspots fechados · [ ] teste de casamento idêntico por regex
- [ ] ⚠️ a regex da linha 589 é vizinha da que a T2.3 corrigiu (580): conferir que as duas
      correções não se desfazem
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `fix(squad-v2): regex do runner sem backtracking patologico (S5852)`

---

#### T3.4 [P] — `v2/engine/dossier.py`: 2 regex (linhas 128, 210)

**Depends on:** T0.2 · **Requirement:** SQ3-03 · **Tests:** unit · **Gate:** quick
**Done when:** 2 hotspots fechados · teste de casamento idêntico · suíte verde
**Commit:** `fix(squad-v2): regex do dossier (S5852)`

---

#### T3.5 [P] — `v2/engine/verification.py`: 2 regex (linhas 84, 259)

**Depends on:** T0.2 · **Requirement:** SQ3-03 · **Tests:** unit · **Gate:** quick
**Done when:** 2 hotspots fechados · teste de casamento idêntico · suíte verde
**Commit:** `fix(squad-v2): regex da verificacao (S5852)`

---

#### T3.6 [P] — `v2/engine/methods.py`: 1 regex (linha 150)

**Depends on:** T0.2 · **Requirement:** SQ3-03 · **Tests:** unit · **Gate:** quick
**Done when:** 1 hotspot fechado · teste de casamento idêntico · suíte verde
**Commit:** `fix(squad-v2): regex de methods (S5852)`

---

#### T3.7 [P] — `v2/engine/structured.py`: 1 regex (linha 41)

**Depends on:** T0.2 · **Requirement:** SQ3-03 · **Tests:** unit · **Gate:** quick
**Done when:** 1 hotspot fechado · teste de casamento idêntico · suíte verde
**Commit:** `fix(squad-v2): regex de structured (S5852)`

---

### Fase D — Cobertura da v2

**Regra da fase:** todo teste desta fase é **caracterização** — passa contra o código de hoje, sem
alterar produção. Cada tarefa cria **um arquivo de teste próprio**, e é por isso que são `[P]`
entre si: não há arquivo compartilhado. Todas dependem de **T1.1** — enquanto `medindo()` engolir
exceção, teste que espera erro passa por engano.

| Tarefa | Módulo | descobertas hoje | alvo |
| --- | --- | ---: | ---: |
| T4.1 | `v2/engine/audit_render.py` (**0,0%**) | 321 | ≥80% |
| T4.2 | `v2/engine/deliverable.py` — coerção/extração | — | parte de ≥80% |
| T4.3 | `v2/engine/deliverable.py` — reconciliação/integridade | — | parte de ≥80% |
| T4.4 | `v2/engine/deliverable.py` — `build_deliverable` e render | — | fecha ≥80% (1.137 no total) |
| T4.5 | `v2/engine/runner.py` — helpers | — | parte de ≥80% |
| T4.6 | `v2/engine/runner.py` — execução com `StubProvider` | — | fecha ≥80% (638 no total) |
| T4.7 | `v2/engine/verification.py` | 221 | ≥80% |
| T4.8 | `v2/engine/dossier.py` | 122 | ≥80% |
| T4.9 | `v2/engine/toolbox.py` | 94 | ≥80% |
| T4.10 | `v2/engine/structured.py` | 92 | ≥80% |
| T4.11 | `v2/engine/methods.py` | 90 | ≥80% |
| T4.12 | `v2/engine/loader.py` | 86 | ≥80% |
| T4.13 | `v2/engine/audit.py` + `cancel.py` | 51 | ≥80% |

#### T4.1 [P] — Cobrir `audit_render.py`, hoje em **0,0%**

**What:** suíte de caracterização do relatório de auditoria em markdown.
**Where:** `tests/test_v2_audit_render.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04
**Reuses:** `tests/fixtures/`, o padrão de fixture de `tests/test_deliverable.py`

**Por que é a primeira:** é o único módulo em **zero** e o mais barato por linha — a superfície é
um punhado de funções puras `_secao_*(eventos: list[dict]) -> list[str]` e uma entrada pública
`render_markdown(session, eventos)`. Não precisa de LLM, banco nem rota.

**Done when:**
- [ ] Teste por seção: `_cabecalho`, `_secao_degradacoes`, `_secao_usage`, `_secao_tempo`,
      `_secao_dossies`, `_secao_fases`, `_secao_sintese`, `_secao_prompt_do_juiz`, `_secao_gate`
- [ ] Teste de `render_markdown` que fixa o **texto renderizado** de uma sessão completa (SQ3-04.3)
- [ ] Cobertura do módulo **≥80%** no `term` do `test:coverage` (de 0,0%)
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza o render do relatorio de auditoria`

---

#### T4.2 [P] — Cobrir `deliverable.py`: coerção e extração

**What:** caracterizar `_extract_json`, `_coerce`, `_coerce_num`, `_winner_name`.
**Where:** `tests/test_v2_deliverable_coercao.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04
**Reuses:** ⭐ `tests/test_deliverable.py` — a suíte da **v1** já cobre `_coerce`/`_coerce_num` com
os mesmos nomes de função; adaptar é mais barato que escrever do zero (21 nomes de função são
comuns aos dois módulos)

**Done when:**
- [ ] JSON válido, JSON quebrado, JSON com eco de schema, item único embrulhado em lista, lista
      totalmente vazia — os casos que a v1 já exercita
- [ ] As funções alvo aparecem cobertas no `term`
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza coercao e extracao do entregavel`

---

#### T4.3 [P] — Cobrir `deliverable.py`: reconciliação e integridade

**What:** caracterizar `_reconcile_decisao`, `_reconcile_conceitos`, `_reconcile_recomendacao`,
`_cluster_legend`, `_apply_cluster_legend`, `_matrix_integrity_defect`, `_mapa_integrity_defect`,
`_sizing_premissa_avisos`, `_fonte_defect`.
**Where:** `tests/test_v2_deliverable_reconcile.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04

**Done when:**
- [ ] Cada função com, no mínimo, o caso íntegro e o caso defeituoso que ela existe para detectar
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza reconciliacao e defeitos de integridade`

---

#### T4.4 [P] — Cobrir `deliverable.py`: `build_deliverable`, claims e fontes

**What:** caracterizar `build_deliverable`, `_extract_claims`, `_inventario_de_fontes` — a saída
que o receptor vê.
**Where:** `tests/test_v2_deliverable_build.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04
**Reuses:** `StubProvider`, `PhaseArtifact`/`Recipe`/`Squad` de `v2/engine/models.py`

**Por que separada da T5.9:** é a **rede** que a T5.9 vai usar. Escrita aqui, com o código intacto.

**Done when:**
- [ ] Receita sem template retorna `None` (o chamador cai no fallback markdown)
- [ ] Entregável completo renderizado é fixado como texto
- [ ] `verify_fn` com veredito `fail` dispara **uma** rodada de reparo — o contrato descrito na
      própria docstring
- [ ] Cobertura de `v2/engine/deliverable.py` **≥80%** no `term` somando T4.2+T4.3+T4.4
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza build_deliverable ponta a ponta`

---

#### T4.5 [P] — Cobrir `runner.py`: helpers

**What:** caracterizar `_merge_transpose`, `_output_contract`, `_build_verify_fn`.
**Where:** `tests/test_v2_runner_helpers.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04

**Done when:**
- [ ] Uma tabela transposta, um contrato de saída por tipo de fase, um `verify_fn` construído e
      chamado
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza os helpers do runner`

---

#### T4.6 [P] — Cobrir `runner.py`: execução com `StubProvider`

**What:** caracterizar `CrewRunner.run`, `_run_phase`, `_spawn`, `_run_round_robin`.
**Where:** `tests/test_v2_runner_execucao.py` (novo)
**Depends on:** T1.1 · **Requirement:** SQ3-04
**Reuses:** ⭐ `tests/test_runner_stub.py` — a suíte da v1 roda o pipeline inteiro com
`StubProvider` e é o molde direto para este arquivo

**Done when:**
- [ ] Pipeline completo com `StubProvider`, sem rede
- [ ] Fase com gate automático, fase manual e round-robin exercitados
- [ ] Cancelamento (`v2/engine/cancel.py`) exercitado no meio da execução
- [ ] Cobertura de `v2/engine/runner.py` **≥80%** somando T4.5+T4.6
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza a execucao do runner com StubProvider`

---

#### T4.7 [P] — Cobrir `verification.py`

**Where:** `tests/test_v2_verification.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `derive_verdict`, `_majority`, `ground_claims`, `_citacao_confere`,
`_rebaixa_acusacao_sem_lastro` e `verify_deliverable` caracterizados · módulo **≥80%** · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza a verificacao e o grounding`

---

#### T4.8 [P] — Cobrir `dossier.py`

**Where:** `tests/test_v2_dossier.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `parse_declared`, `read_slice`, `slice_title`, `read_slice_for_reader`, `_cap` e
`_strip_noise` caracterizados · módulo **≥80%** · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza o dossie e suas fatias`

---

#### T4.9 [P] — Cobrir `toolbox.py`

**Where:** `tests/test_v2_toolbox.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `SpawnTools.build` e `_tool` caracterizados, incluindo o formato do schema de
ferramenta entregue ao provider · módulo **≥80%** · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza a toolbox do spawn`

---

#### T4.10 [P] — Cobrir `structured.py`

**Where:** `tests/test_v2_structured.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `build_matrix_ctx`, `render_matrix`, `_parse_json`, `_inteiro` (limites lo/hi)
caracterizados · módulo **≥80%** · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza a matriz estruturada`

---

#### T4.11 [P] — Cobrir `methods.py`

**Where:** `tests/test_v2_methods.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `parse_declared`, `parse_used`, `read_card`, `resolve` e o `_cap` caracterizados ·
módulo **≥80%** · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza a injecao de metodos`

---

#### T4.12 [P] — Cobrir `loader.py`

**Where:** `tests/test_v2_loader.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Reuses:** `tests/test_loader_dispatch.py` (a v1)
**Done when:** `_split_frontmatter`, os 5 `_inject_*`, `_units`/`_per_unit`/`_example`
caracterizados · módulo **≥80%** (de 60,4%) · suíte verde
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza o loader da receita`

---

#### T4.13 [P] — Cobrir `audit.py` e `cancel.py`

**Where:** `tests/test_v2_audit_e_cancel.py` (novo) · **Depends on:** T1.1 · **Requirement:** SQ3-04
**Done when:** `enabled`/`safe_id`/`log_path`/`purge`/`record`/`read` e o par
`request`/`is_requested`/`clear` caracterizados · os dois módulos **≥80%** · suíte verde
⚠️ `audit.record` escreve em disco: usar `tmp_path`, nunca o diretório real de sessão.
**Tests:** unit · **Gate:** quick
**Commit:** `test(squad-v2): caracteriza o log de auditoria e o cancelamento`

---

#### T4.14 — Checkpoint da cobertura

**What:** provar, **antes de a Fase E começar**, que o alvo de cobertura foi atingido localmente.
**Where:** nenhum arquivo de produção
**Depends on:** T4.1…T4.13 · **Requirement:** SQ3-04

**Done when:**
- [ ] `pnpm --filter api-ai-squad run test:coverage` com **cada um dos 12 módulos da v2 ≥80%** no
      `term` — módulo a módulo, **não** pela média
- [ ] Total do serviço **≥80%** (de 57,2%)
- [ ] Tempo do gate default **<90 s** (linha de base: 32,78 s) — SQ3-04.4
- [ ] Nenhum teste novo marcado `-m pg` entrou no caminho de cobertura
- [ ] Contagem de testes registrada; nenhuma queda contra T0.1

**Tests:** none (verificação) · **Gate:** quick
**Commit:** `test(squad-v2): checkpoint — cobertura do motor v2 acima de 80%`

---

### Fase E — Os 33 `S3776` + 1 `S1192`

**Regra da fase, repetida porque é o que faz a onda valer:** o teste de caracterização da Fase D
**não pode ser editado** no commit do refactor. Se o teste precisar mudar, o refactor mudou
comportamento — pare e reavalie.

**Verificação por tarefa:** rodar o gate **e** conferir que a cobertura do módulo continua ≥80%
(SQ3-05.4) — refactor que derruba a cobertura do próprio arquivo desfaz a Fase D.

#### T5.1 — `audit_render.py`: as duas seções gigantes

**What:** `_secao_gate` (62) e `_secao_fases` (59) abaixo de 15.
**Where:** `src/v2/engine/audit_render.py:739, 455`
**Depends on:** T4.14 (o `audit_render.py` **não** tem hotspot `S5852`, então não depende da Fase C)
**Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe as secoes de gate e de fases do relatorio`

#### T5.2 — `audit_render.py`: as quatro restantes + o literal repetido

**What:** `_degradacoes_da_sessao` (23), `_secao_sintese` (20), `_secao_prompt_do_juiz` (17),
`_secao_usage` (16) e o `S1192` da linha 493 (`" · **falhou**"` 3×) como constante.
**Where:** `src/v2/engine/audit_render.py` · **Depends on:** T5.1 (mesmo arquivo)
**Requirement:** SQ3-05 · **Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe as secoes restantes do relatorio (S3776/S1192)`

#### T5.3 — `deliverable.py`: `_extract_json` (20) e `_coerce` (25)

**Where:** `src/v2/engine/deliverable.py:183, 377` · **Depends on:** T4.14
**Reuses:** a decomposição equivalente já feita na v1 pela onda 2
**Requirement:** SQ3-05 · **Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe extracao de JSON e coercao`

#### T5.4 — `deliverable.py`: `_winner_name` (20) e `_reconcile_decisao` (57)

**Where:** `:565, 591` · **Depends on:** T5.3 (mesmo arquivo) · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe a reconciliacao da decisao`

#### T5.5 — `deliverable.py`: `_reconcile_conceitos` (37) e `_reconcile_recomendacao` (36)

**Where:** `:682, 762` · **Depends on:** T5.4 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe reconciliacao de conceitos e recomendacao`

#### T5.6 — `deliverable.py`: `_cluster_legend` (16) e `_apply_cluster_legend` (61)

**Where:** `:839, 860` · **Depends on:** T5.5 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe a legenda de clusters`

#### T5.7 — `deliverable.py`: os quatro detectores de defeito

**What:** `_matrix_integrity_defect` (27), `_sizing_premissa_avisos` (32),
`_mapa_integrity_defect` (17), `_fonte_defect` (18).
**Where:** `:923, 1018, 1106, 1280` · **Depends on:** T5.6 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe os detectores de defeito do entregavel`

#### T5.8 — `deliverable.py`: `_extract_claims` (76) e `_inventario_de_fontes` (35)

**Where:** `:1425, 1727` · **Depends on:** T5.7 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe a extracao de claims e o inventario de fontes`

#### T5.9 — `deliverable.py`: `build_deliverable` (**297**) — tarefa isolada

**What:** levar a maior função do serviço de 297 para ≤15.
**Where:** `src/v2/engine/deliverable.py:2500` (600+ linhas)
**Depends on:** T5.8 (mesmo arquivo) e **T4.4** (a rede) · **Requirement:** SQ3-05
**Reuses:** `build_deliverable` da v1 (`engine/deliverable.py`), que a onda 2 já decompôs de 16
para ≤15 — o desenho de lá é ponto de partida, **não** cópia: a v2 tem `verify_fn`, reparo e
inventário de fontes que a v1 não tem

**Tools:** MCP: NONE · Skill: NONE

⚠️ **Nada mais pode estar em voo neste arquivo.** 287 min de `effort` num símbolo só — 26% do
débito HIGH+MEDIUM da onda inteira.

**Abordagem proposta (a validar na execução, não é decisão fechada):** separar as 4 etapas que a
docstring já nomeia — montar contexto → estruturar → projetar o que o receptor vê → rodar
`verify_fn` e, no veredito `fail`, **uma** rodada de reparo. **Plano B**, se a fatia não couber:
extrair primeiro só o laço de reparo (que é o aninhamento mais profundo), medir a complexidade
restante e decidir o segundo corte com o número na mão.

**Done when:**
- [ ] `S3776` de `:2500` fechado (complexidade ≤15 na análise da T6.2)
- [ ] **Os testes da T4.4 passam sem uma linha de alteração**
- [ ] O contrato do `verify_fn` preservado: roda **depois** da estruturação, sobre a projeção
      final, nunca sobre o prior bruto; veredito `fail` dispara **uma** rodada de reparo
- [ ] Cobertura de `v2/engine/deliverable.py` continua **≥80%**
- [ ] `duplicated_lines_density` local não sobe (a extração não pode criar bloco duplicado)
- [ ] `.venv/bin/pytest -q` verde

**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe build_deliverable (297 -> <=15)`

---

#### T5.10 — `runner.py`: os quatro menores

**What:** `_merge_transpose` (16), `_build_verify_fn` (16), `_output_contract` (17),
`_run_round_robin` (16).
**Where:** `src/v2/engine/runner.py:317, 1078, 1546, 2116` · **Depends on:** T4.14, T3.3
**Requirement:** SQ3-05 · **Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe os quatro helpers do runner`

#### T5.11 — `runner.py`: `_run_phase` (23) e `run` (49)

**Where:** `:1287, 774` · **Depends on:** T5.10 (mesmo arquivo) · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe run e _run_phase do CrewRunner`

#### T5.12 — `runner.py`: `_spawn` (69)

**Where:** `:1837` · **Depends on:** T5.11 · **Requirement:** SQ3-05
**Abordagem proposta (a validar):** separar montagem do prompt, laço de ferramenta e coleta do
resultado. **Plano B:** extrair só o laço de ferramenta e remedir.
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe o _spawn do runner`

#### T5.13 [P] — `verification.py`: `verify_deliverable` (53)

**Where:** `:666` · **Depends on:** T4.14, T3.5 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe verify_deliverable`

#### T5.14 [P] — `structured.py`: `render_matrix` (32)

**Where:** `:212` · **Depends on:** T4.14, T3.7 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe render_matrix`

#### T5.15 [P] — `dossier.py`: `SliceRef.parse_declared` (26)

**Where:** `:58` · **Depends on:** T4.14, T3.4 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe o parse de fatias declaradas`

#### T5.16 [P] — `toolbox.py`: `SpawnTools.build` (22)

**Where:** `:195` · **Depends on:** T4.14 · **Requirement:** SQ3-05
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe SpawnTools.build`

#### T5.17 [P] — `llm/provider.py`: `OpenAICompatProvider.complete_tools` (23)

**Where:** `:661` · **Depends on:** T2.1 (mesmo arquivo) · **Requirement:** SQ3-05
⚠️ **O arquivo onde a onda 2 se machucou.** Base e override têm de continuar com a **mesma**
assinatura ao fim (`S2638`).
**Tests:** unit · **Gate:** quick
**Commit:** `refactor(squad-v2): decompoe complete_tools do provider compativel`

---

### Fase F — Fechamento

#### T6.1 — Varredura final antes da MR

**What:** provar o conjunto, não as partes.
**Where:** nenhum arquivo de produção
**Depends on:** T5.1…T5.17 · **Requirement:** SQ3-01…05

**Done when:**
- [ ] `.venv/bin/pytest -q` verde; contagem **≥** a de T4.14 (nenhum teste sumiu nos refactors) —
      ⚠️ auditar por **símbolo**, não pela suíte: merge conflitado apaga teste e o pytest não avisa
- [ ] `pnpm --filter api-ai-squad run test:coverage`: total **≥80%**, cada módulo v2 **≥80%**
- [ ] Gate default **<90 s**
- [ ] `git diff develop...` revisado arquivo a arquivo
- [ ] Nenhuma alteração fora de `apps/api-ai-squad/` e `.specs/features/sonar-api-squad-onda-3/`

**Tests:** none · **Gate:** quick

---

#### T6.2 — MR, merge em `homolog` e medição no `sonarlab`

**What:** levar a onda ao lugar onde ela é medida e ler o resultado.
**Where:** GitLab + `sonarlab.mjv.com.br`
**Depends on:** T6.1 · **Requirement:** SQ3-01…05

⚠️ **A análise vem de `homolog`** (D7). Merge em `develop` **não** gera número novo. O ciclo é:
MR → `develop` → `homolog` → build do `API-SQUAD` → análise.

**Done when:**
- [ ] MR aberta para `develop` com o retrato antes/depois no corpo
- [ ] Merge `develop` → `homolog` e build do `API-SQUAD` **verde** (⚠️ conferir no log a linha
      `[INFO] Bootstrapper: Version:` — o pin `sonarqube-scanner@4.4.0` já derrubou o deploy uma vez)
- [ ] Análise nova confirmada por `api/project_analyses/search` (data posterior a `14cc41e7`)
- [ ] `api/qualitygates/project_status`: as 10 condições em **OK**
- [ ] **Inventário por regra** comparado com o de T0.2 — ⚠️ conferir que nenhum achado **novo**
      apareceu por causa dos refactors (SQ3-05.6); a onda 2 fechou uma condição e abriu outra
- [ ] `coverage` e `software_quality_high_issues` **overall** conferidos — condição `new_*` verde
      **não** conta como prova (D8)
- [ ] Resultado registrado em `.specs/project/STATE.md` e na memória

**Tests:** none · **Gate:** none (verificação remota)

---

## Parallel Execution Map

```
Fase 0 (sequencial)    T0.1 → T0.2
Fase A (sequencial)    T1.1                       ← bloqueia B, D e E

Fase B                 T2.1 ──┐   (provider.py, depois de T1.1)
                       T2.2 [P]│
                       T2.3 → T2.4  (runner.py, sequencial entre si)

Fase C                 T3.1 → T3.2        (deliverable v1+v2)
                       T3.3               (runner, depois de T2.4)
                       T3.4 [P] · T3.5 [P] · T3.6 [P] · T3.7 [P]

Fase D (13 em paralelo — 1 arquivo de teste novo cada)
                       T4.1 [P] … T4.13 [P]  →  T4.14 checkpoint

Fase E (paralelo ENTRE arquivos, sequencial DENTRO)
                       T5.1 → T5.2                              (audit_render)
                       T5.3 → T5.4 → T5.5 → T5.6 → T5.7 → T5.8 → T5.9  (deliverable)
                       T5.10 → T5.11 → T5.12                    (runner)
                       T5.13 [P] · T5.14 [P] · T5.15 [P] · T5.16 [P] · T5.17 [P]

Fase F (sequencial)    T6.1 → T6.2
```

**Restrição de paralelismo aplicada:** todo teste desta onda é `unit`, que a `TESTING.md` marca
como **Parallel-Safe: Sim** para o `api-ai-squad` (sem I/O de banco). Nenhuma tarefa usa `-m pg`,
que é o caso **não** paralelizável (`DROP SCHEMA crew CASCADE` em banco compartilhado). Onde o `[P]`
foi retirado, a razão é **arquivo compartilhado**, nunca teste.

---

## Check 1 — Granularidade

| Faixa | Escopo por tarefa | Status |
| --- | --- | --- |
| T0.1–T0.2 | medição / conferência | ✅ |
| T1.1 | 1 função (`medindo`) | ✅ |
| T2.1–T2.4 | 1 arquivo cada, achados coesos do mesmo símbolo | ✅ |
| T3.1–T3.7 | 1 arquivo cada (T3.1 são 2 arquivos **de propósito**: o mesmo bloco espelhado, D2) | ✅ |
| T4.1–T4.13 | 1 arquivo de teste novo cada, 1 módulo alvo | ✅ |
| T4.14 | verificação agregada | ✅ |
| T5.1–T5.17 | 1–4 funções do mesmo arquivo, sempre coesas | ✅ |
| T5.9 | 1 função (297) | ✅ isolada |
| T6.1–T6.2 | verificação / entrega | ✅ |

Nenhuma tarefa toca mais de um arquivo de produção, com a única exceção declarada da T3.1.

---

## Check 2 — Cross-check diagrama × definição

| Tarefa | `Depends on` (corpo) | Diagrama | Status |
| --- | --- | --- | :-: |
| T0.1 | None | raiz | ✅ |
| T0.2 | T0.1 | T0.1 → T0.2 | ✅ |
| T1.1 | T0.2 | Fase 0 → Fase A | ✅ |
| T2.1 | T1.1 | A → T2.1 | ✅ |
| T2.2 | T1.1 | A → T2.2 `[P]` | ✅ |
| T2.3 | T1.1 | A → T2.3 | ✅ |
| T2.4 | T2.3 | T2.3 → T2.4 | ✅ |
| T3.1 | T0.2 | Fase 0 → T3.1 | ✅ |
| T3.2 | T3.1 | T3.1 → T3.2 | ✅ |
| T3.3 | T2.4 | T2.4 → T3.3 | ✅ |
| T3.4–T3.7 | T0.2 | Fase 0 → `[P]` | ✅ |
| T4.1–T4.13 | T1.1 | A → Fase D `[P]` | ✅ |
| T4.14 | T4.1…T4.13 | convergência | ✅ |
| T5.1 | T4.14 | T4.14 → T5.1 | ✅ |
| T5.2 | T5.1 | T5.1 → T5.2 | ✅ |
| T5.3 | T4.14 | T4.14 → T5.3 | ✅ |
| T5.4–T5.8 | a anterior da cadeia | cadeia deliverable | ✅ |
| T5.9 | T5.8 **e** T4.4 | T5.8 → T5.9 | ✅ (T4.4 ⊂ T4.14) |
| T5.10 | T4.14, T3.3 | T4.14 → T5.10 | ✅ |
| T5.11 | T5.10 | T5.10 → T5.11 | ✅ |
| T5.12 | T5.11 | T5.11 → T5.12 | ✅ |
| T5.13 | T4.14, T3.5 | `[P]` | ✅ |
| T5.14 | T4.14, T3.7 | `[P]` | ✅ |
| T5.15 | T4.14, T3.4 | `[P]` | ✅ |
| T5.16 | T4.14 | `[P]` | ✅ |
| T5.17 | T2.1 **e** T4.14 | `[P]` | ✅ |
| T6.1 | T5.1…T5.17 | convergência | ✅ |
| T6.2 | T6.1 | T6.1 → T6.2 | ✅ |

Nenhuma tarefa marcada `[P]` depende de outra `[P]` da mesma fase.

---

## Check 3 — Co-locação de teste (contra a `TESTING.md`)

A matriz da `TESTING.md` para o `api-ai-squad`: `src/corpus/*` → unit · `src/models.py` → unit ·
rotas → unit (TestClient) · migrations/ingestão → `-m pg`. O motor (`src/engine`, `src/v2/engine`)
não estava na matriz — **esta onda o coloca lá**, com `unit` e `StubProvider`.

| Tarefa | Camada tocada | Matriz exige | Tarefa declara | Status |
| --- | --- | --- | --- | :-: |
| T0.1, T0.2 | nenhuma (medição) | — | none | ✅ |
| T1.1 | `src/llm/provider.py` (motor) | unit | unit | ✅ |
| T2.1, T2.3, T2.4 | motor | unit | unit | ✅ |
| T2.2 | rota v2 | unit (TestClient) | unit | ✅ |
| T3.1–T3.7 | motor v1+v2 | unit | unit | ✅ |
| T4.1–T4.13 | motor v2 (só testes) | unit | unit | ✅ |
| T4.14 | nenhuma (verificação) | — | none | ✅ |
| T5.1–T5.17 | motor v1+v2 | unit | unit | ✅ |
| T6.1, T6.2 | nenhuma (entrega) | — | none | ✅ |

**Nenhum `Tests: none` foi usado para adiar teste.** Os quatro casos são tarefas que não produzem
código de produção. As tarefas da Fase E não escrevem teste novo **porque a Fase D já escreveu o
teste daquele exato símbolo** — e a co-locação está garantida pelo critério "os testes da Fase D
passam sem uma linha de alteração", que é mais forte que escrever teste junto.

---

## Antes de executar — MCPs e Skills

Nenhuma tarefa desta onda precisa de MCP: é tudo Python local, `pytest` e `curl` para o Sonar.

Duas skills do ambiente **poderiam** entrar, e a escolha é sua:

| Skill | Onde caberia | Vale? |
| --- | --- | --- |
| `codenavi` | Fases D e E — mapear o motor v2 antes de cobrir/refatorar | Provável ganho: 12 módulos desconhecidos, 90 defs só em `deliverable.py` |
| `coding-guidelines` | Fase E — as 17 tarefas de refactor | Provável ganho: é literalmente uma onda de refactor |
| `dev-bug` | T1.1 | Opcional — o defeito já está diagnosticado nesta spec |

**Execução por sub-agente:** as 13 tarefas `[P]` da Fase D são o bloco que mais ganha com
paralelismo (arquivos de teste independentes). ⚠️ Sub-agentes paralelos neste repositório já
tiveram problema com working tree contestada — a regra "um commit por tarefa, sem `git stash`" vale
**especialmente** aí.

---

## Fase E — o que falta, com o número na mão

**25 dos 35 HIGH fechados.** Os 10 restantes, medidos pelo medidor local
(limite superior conservador — ver o commit `3de2147e` para a calibração):

| Onde | Função | local | por que ficou |
| --- | --- | ---: | --- |
| `v2/engine/deliverable.py` | `build_deliverable` | **353** | ⚠ 770 linhas. **Promover as closures não basta:** o corpo próprio dela é ~177 mesmo tirando as três aninhadas (`_ensure_decisao` 72, `_ensure_parity` 49, `_ensure_matriz_parity` 37). Exige decompor em fases — e as três closures mutam **quatro** variáveis do escopo pai (`raw`, `analysis`, `missing`, `winner`), então promovê-las pede um objeto de estado explícito. Medido, não estimado. |
| `v2/engine/runner.py` | `_spawn` | 75 | 52 dos 75 estão na closure `one`, de 247 linhas |
| `v2/engine/runner.py` | `run` | 50 | 302 linhas, sem função aninhada — é decomposição por fase |
| `v2/engine/runner.py` | `_run_phase` | 24 | 108 linhas |
| `v2/engine/runner.py` | `_output_contract` | 17 | 154 linhas, quase todo texto de contrato |
| `v2/engine/runner.py` | `_build_verify_fn` | 17 | 148 linhas; a closure `_verify` já está em 5 |
| `v2/engine/runner.py` | `_run_round_robin` | 16 | 77 linhas — o mais barato dos que sobraram |
| `v2/engine/verification.py` | `verify_deliverable` | 61 | o laço de amostras + grounding |
| `v2/engine/toolbox.py` | `build` | 27 | leitura de persona + montagem do schema |
| `llm/provider.py` | `complete_tools` | 27 | ⚠ base e override têm de casar (`S2638`) |

⭐ **A rede para todos eles já existe** — a Fase D cobriu cada um desses módulos acima de
80%, com os testes escritos contra o código intacto. É o que a D4 comprou.
