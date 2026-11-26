# Gate do `api-ai-squad` no sonarlab — Tarefas

**Spec:** [`spec.md`](spec.md) · **Decisões:** [`context.md`](context.md) (D1–D4 fechadas)
**Status:** Aprovado em 2026-08-03 — em execução. **Fase 0 ✅ · Fase A ✅ · T2.1 ✅ · T3.1–T3.4 ✅** ·
**T3.5 ✅ refeita** pelo caminho (c) · **Fases 0, A, C completas** · C4 depende de permissão da
infra; T4.1 aguarda o merge.
**Worktree:** `.claude/worktrees/sonar-api-squad`, branch `docs/sonar-api-squad-overall`
**Sem `design.md`:** não há decisão arquitetural aberta. As quatro que existiam foram fechadas no
`context.md`, e nenhuma tarefa cria componente ou padrão novo.

---

## Alvo desta onda

| Condição | Hoje | Ao fim desta onda | Fase |
| --- | ---: | ---: | :-: |
| `software_quality_reliability_rating` | B | **A** ✅ | A |
| `software_quality_medium_issues` | 11 | **0** ✅ | A |
| `new_software_quality_medium_issues` | 7 | **0** ✅ | A |
| `security_hotspots_reviewed` | 0,0% | **100%** ✅ | B |
| `software_quality_high_issues` | 63 | **12** ❌ ainda em ERROR | C |

**C5 não zera nesta onda — é o D4, e é resultado esperado.** Os 12 `S3776` do motor vão para a
onda 2, com spec própria. Quem executar não deve tratar `high_issues = 12` como falha.

---

## Execution Plan

```
Fase 0 (sequencial, bloqueia tudo)
  T0.1 linha de base da suíte

Fase A — 11 MEDIUM → 3 condições          Fase B — 1 hotspot → 1 condição
  T1.1 [P] db.py PEP 695                    T2.1 A/B no Sonar local (D1)
  T1.2 [P] _guard.py PEP 695                     ↓
  T1.3 [P] provider.py retries              T2.2 aplicar o caminho medido
  T1.4     provider.py supressão  ← após T1.3 (mesmo arquivo)
  T1.5 [P] runner.py ternário
  T1.6 [P] store.py NOSONAR
                                          Fase C — 46 HIGH mecânicos
                                            T3.1 [P] run_trace.py (5× S1186)
                                            T3.2 [P] sessions.py (1× S1192)
                                            T3.3 [P] models.py (3× S1192)
                                            T3.4 [P] corpus/{graph,parser}.py (4× S1192)
                                            T3.5     catalog_seed → tests/ (38× S1192)

Fase D (sequencial, depois de tudo)
  T4.1 MR + medição no sonarlab
```

As fases A, B e C são **independentes entre si** e podem correr em paralelo. Dentro de cada uma,
`[P]` marca o que não compartilha arquivo.

⚠️ **Regra da worktree:** commitar cedo, um commit por tarefa, e revisar `git diff` de **todos** os
arquivos antes de cada commit — há outra sessão trabalhando em `docs/sonar-fase-a-medida` na
working tree principal. Nenhuma tarefa aqui usa `git stash`.

---

## Fase 0 — Linha de base

### T0.1 — Medir a suíte antes de tocar em qualquer coisa

- **What:** preparar o `.venv` e registrar o resultado da suíte default como baseline **por IDs de
  teste**, não por contagem.
- **Where:** `apps/api-ai-squad/` (nenhum arquivo alterado)
- **Depends on:** —
- **Done when:** existe um arquivo local (fora do commit) com a lista de testes que passam e
  falham hoje, e o número está registrado aqui na tarefa.
- **Gate:** `cd apps/api-ai-squad && pnpm --filter api-ai-squad test`
- ⚠️ **`TESTING.md:16` está desatualizado**: diz "22 falhas ambientais pré-existentes". Elas foram
  **removidas** em 31/07 e o gate default hoje é **zero falhas**. Um baseline copiado de lá mente,
  e faria uma regressão real passar por "falha ambiental conhecida". **Medir, não citar.**
- ⚠️ **Nunca rodar `-m pg` nesta onda.** O fixture `prepared_db` faz `DROP SCHEMA crew CASCADE`, e
  o Secret Manager vence a `AI_SQUAD_TEST_DB` na resolução da URL — dá para apagar o schema do RDS
  de dev. Nenhuma tarefa desta spec precisa de banco.
- ⚠️ **`python3` do host é 3.14.3** e o shim `python3.13` sai 127 quando inativo. Validar a versão
  **reportada** pelo `.venv/bin/python -V`, não a existência do binário.

#### ✅ Medido em 2026-08-03

**Baseline: 938 IDs de teste — 748 `pass`, 190 `skip`, ZERO falhas.** Exit 0, ~25s.

⚠️ **Esta baseline é do estado `5406b032`, não do estado anterior a T1.1/T1.2.** A medição foi
feita quando aquelas duas tarefas **já estavam aplicadas e commitadas** (por sessão paralela).
Houve uma tentativa de medir o estado anterior revertendo os dois arquivos, e ela **não é
válida**: `git checkout --` restaura a partir do **índice**, e o índice já continha o commit — as
duas execuções mediram o mesmo código. Os conjuntos de IDs deram idênticos por isso, não por
ausência de efeito. Registrado para que ninguém cite "IDs idênticos antes/depois" como prova de
T1.1/T1.2 — a prova delas está na própria T1.1/T1.2, abaixo.

| Item | Valor medido |
| --- | --- |
| Interpretador | `.venv/bin/python -V` → **Python 3.13.12** (versão *reportada*, não inferida) |
| Comando | `.venv/bin/python -m pytest tests -q -p no:cacheprovider` — equivalente ao `scripts/test.mjs` |
| Arquivo de IDs | `scratchpad/baseline-t0.1-ids.tsv` (fora do commit), uma linha `status\tID` por teste |

**O aviso do `TESTING.md:16` está confirmado como desatualizado:** a suíte default dá **zero
falhas**, não 22. Quem comparar contra o baseline antigo trataria uma regressão real como
"ambiental conhecida".

**Guarda do `-m pg` verificada antes de rodar**, não assumida: `AI_SQUAD_TEST_DB` não está setada
no shell, não existe `.env` no diretório (só `.env.example`), e o `conftest.py` documenta que
`prepared_db` faz *skip* sem a env e **FALHA (nunca skipa) se apontar para RDS**. Os 190 skips são
majoritariamente os testes `pg`.

**Critério de regressão de T1.3 em diante:** comparar o TSV de IDs, não a contagem. Contagem igual
com IDs diferentes é regressão mascarada por um skip novo.

---

## Fase A — Os 11 MEDIUM (SQGATE-01, 02, 03)

Fecha **três condições**: `medium_issues` → 0, `new_medium_issues` → 0 (os 7 `S6796` são todo o
New Code) e `reliability_rating` → A (o `S7503` da T1.6 é o único achado de reliability do projeto).

### T1.1 [P] — `db.py`: `TypeVar` → parâmetro genérico PEP 695

- **What:** trocar `T = TypeVar("T")` pela sintaxe `def f[T](...)` nas 6 funções apontadas.
- **Where:** `apps/api-ai-squad/src/db.py` — linhas 97, 100, 107, 110, 139, 189
- **Depends on:** T0.1
- **Reuses:** o alvo já é 3.13 — `Dockerfile:1` usa `python:3.13-alpine` e o
  `sonar-project.properties` declara `sonar.python.version=3.13`. PEP 695 é 3.12+.
- **Done when:** `python:S6796` devolve zero em `db.py`; nenhuma assinatura pública muda de forma
  observável para os chamadores.
- **Tests:** unit (pytest) — `tests/test_db_call_guard.py` cobre este módulo
- **Gate:** `.venv/bin/pytest -q` sem falha nova vs. baseline da T0.1
- ⚠️ Não tocar no `asyncio.shield` das funções. O shield existe para devolver a conexão asyncpg ao
  pool quando o cliente aborta o stream SSE no meio de um `await store.*` — sem ele volta o
  warning `AsyncAdaptedQueuePool … non-checked-in connection`. A mudança é **só** de sintaxe de
  tipo genérico.

#### ✅ Feito e verificado — commit `5406b032`

Aplicada em 4 assinaturas: `read`, `write`, `with_boot_retry` e `db_call`. Os 6 números de linha
da spec incluíam as closures `_op()` internas, que **não** precisam de parâmetro próprio — o `T`
do escopo PEP 695 da função externa alcança a anotação aninhada.

| Verificação | Resultado |
| --- | --- |
| `grep TypeVar src/db.py` | nenhum ✅ |
| `T = …` órfão no módulo | nenhum ✅ |
| `asyncio.shield` preservado | 2 ocorrências, linhas 102 e 112 ✅ |
| Compila no interpretador do `.venv` (3.13.12) | `py_compile` OK ✅ |
| Suíte | 748 pass / 0 falhas ✅ |

### T1.2 [P] — `routes/_guard.py`: `TypeVar` → PEP 695

- **What:** mesma troca, uma ocorrência.
- **Where:** `apps/api-ai-squad/src/routes/_guard.py:19` (`T = TypeVar("T")` + `async def guard`)
- **Depends on:** T0.1
- **Done when:** `python:S6796` devolve zero no arquivo; `guard()` continua convertendo
  `OperationalError`/`InterfaceError` em **503**, não em 500.
- **Tests:** unit — os testes de rota do catálogo/triagem exercitam a guarda
- **Gate:** `.venv/bin/pytest -q`

#### ✅ Feito e verificado — commit `5406b032`

`TypeVar` removido; `guard[T]` mantém as 2 linhas em branco antes do `def` (PEP 8) e o corpo
intacto. O critério que importava — **503, não 500** — foi exercitado, não presumido: os 4
arquivos de teste que asseguram `503` (`test_catalog_squads.py`, `test_routes_triage.py`,
`test_routes_profiles.py`, `test_routes_triage_v2.py`) rodam **53 passed, 0 falhas**.

### T1.3 [P] — `llm/provider.py`: remover o parâmetro `retries` não usado

- **What:** `python:S1172` — o parâmetro `retries` da função em `provider.py:270` não é usado.
- **Where:** `apps/api-ai-squad/src/llm/provider.py:270`
- **Depends on:** T0.1
- **Done when:** o parâmetro sai da assinatura **e** nenhum chamador o passa.
- **Tests:** unit — `test_openai_compat_provider.py`, `test_anthropic_provider.py`
- **Gate:** `.venv/bin/pytest -q`
#### ⚠️ Feita, mas TROCOU 1 MEDIUM POR 1 HIGH — decisão pendente

Medido na Fase C: remover `retries` da base fez a assinatura do override
`OpenAICompatProvider.structured` divergir da base, e o Sonar passou a reportar **`python:S2638`
(HIGH)** em `llm/provider.py:398`. O `S1172` (MEDIUM) fechou; um HIGH novo abriu.

**Não muda veredito de gate nesta onda:** C2 (`medium_issues = 0`) fecha, e C5 já estava em ERROR
por causa dos 12 `S3776` — 13 em vez de 12 não altera nada. Mas é dívida criada, não herdada, e
precisa de decisão antes da onda 2:

| Caminho | Efeito |
| --- | --- |
| Reverter a T1.3 | `S2638` some, `S1172` volta — **quebra C2**. Recusado por isso. |
| Tirar `retries` também do override | assinaturas casam; mas o laço de retry perde o knob, e `test_openai_compat_provider.py:156` usa `retries=1` justamente para não dormir nos testes |
| Dar à base um laço de retry de verdade | usa o parâmetro (fecha `S1172`), mantém as assinaturas iguais (fecha `S2638`) e melhora Anthropic/Stub — **mas é mudança de comportamento**, não mecânica |

Recomendação: o terceiro, na onda 2, junto dos `S3776` do mesmo arquivo — `provider.py` já é o
pior em complexidade cognitiva (172) e vai ser reaberto de qualquer forma.

- ⚠️ **Verificar os chamadores ANTES de remover.** Há outra função no mesmo arquivo (`:445`) que
  usa `retries` de verdade, no laço de retry. Se algum chamador passa `retries=` **por nome** para
  a função da linha 270, a remoção quebra em runtime e não em teste. `grep -n "retries" src/` antes
  de editar. Alternativa legítima se for API pública: renomear para `_retries`, que também silencia
  a regra — registrar a escolha no commit.

### T1.4 — `llm/provider.py`: consertar a sintaxe da supressão

- **What:** `python:S7632` — `# noqa: BLE001 — retry e, no fim, fallback JSON manual`. O texto
  livre depois do código invalida a sintaxe do `noqa`.
- **Where:** `apps/api-ai-squad/src/llm/provider.py:445`
- **Depends on:** **T1.3** — mesmo arquivo, não é `[P]`
- **Done when:** `python:S7632` devolve zero e a justificativa **continua legível no código**
  (ex.: `# noqa: BLE001` seguido de comentário separado).
- **Tests:** unit
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ Este achado é a prova de que **supressão malformada já existe neste repositório**. É a
  referência obrigatória antes de escrever o `# NOSONAR` da T1.6: supressão que não suprime fica no
  código com cara de decisão tomada.

### T1.5 [P] — `engine/runner.py`: extrair o ternário aninhado

- **What:** `python:S3358` — extrair a expressão condicional aninhada para um statement próprio.
- **Where:** `apps/api-ai-squad/src/engine/runner.py:387`
- **Depends on:** T0.1
- **Done when:** `python:S3358` devolve zero no arquivo e o valor produzido é **idêntico** em todos
  os ramos.
- **Tests:** unit — `test_concept_ideation_sprint.py`, `test_crisis_committee.py` e
  `test_opportunity_committee.py` exercitam o runner
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ Ler os dois ramos antes de simplificar. No front, o `S3358` equivalente parecia redundância e
  **não era**: o ternário externo era a defesa de um campo opcional, e a "simplificação óbvia"
  mudava o valor. Conferir se algum operando aqui pode ser `None`.

### T1.6 [P] — `store.py`: `# NOSONAR` justificado no `_op` (fecha C1)

- **What:** `python:S7503` — `async def _op(s)` sem `await`. **Não remover o `async`** (D3).
- **Where:** `apps/api-ai-squad/src/store.py:61`
- **Depends on:** T0.1
- **Done when:** `python:S7503` devolve zero **e** `software_quality_reliability_rating` sai de B
  para A na medição da T4.1; o comentário explica que o `async` é exigido pela assinatura
  `Callable[[AsyncSession], Awaitable[T]]` de `db.write`.
- **Tests:** unit — os testes de sessão exercitam este caminho
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **Este é o único achado de RELIABILITY do projeto inteiro** (`impactSoftwareQualities=
  RELIABILITY&resolved=false` → total 1). Uma linha fecha uma condição do gate.
- ⚠️ Conferir a forma do `# NOSONAR` — ver a armadilha da T1.4.

---

### ✅ Fase A concluída — 2026-08-03

| Tarefa | Commit | Prova |
| --- | --- | --- |
| T1.1 `db.py` PEP 695 | `5406b032` | sem `TypeVar` residual, `asyncio.shield` intacto (102, 112), `py_compile` OK |
| T1.2 `_guard.py` PEP 695 | `5406b032` | 53 testes dos 4 arquivos que asseguram **503** passam |
| T1.3 `provider.py` `retries` | `89d42361` | chamadores mapeados; base × override; remoção é alargamento, não quebra LSP |
| T1.4 `provider.py` `noqa` | `3803b352` | **A/B com ruff 0.16.1**: controle acusa BLE001, velha e nova suprimem igual |
| T1.5 `runner.py` ternário | `5fdcaee9` | **tabela-verdade de 9 casos**, incl. `text=None` e `text=""` — equivalente |
| T1.6 `store.py` `NOSONAR` | `47d09d1d` | varredura AST: é o **único** `async def` sem `await` em todo o `src/` |

**Suíte após cada tarefa: 748 pass / 190 skip / 0 falhas, 938 IDs sem drift** — comparação por
conjunto de IDs, não por contagem.

**Duas correções ao que a spec previa**, ambas achadas por varredura e não por leitura:

1. **T1.4 tinha 2 ocorrências, não 1.** Além da apontada (`:451`), a `:223` em `_emit_usage` tem o
   mesmo `noqa` malformado. Consertar só a apontada deixaria `S7632` vermelho.
2. **A T1.4 é comportamentalmente neutra.** Medido: o ruff **honra** a diretiva mesmo malformada, e
   nem `RUF100` nem `--select ALL` a sinalizam. O defeito é de sintaxe segundo o Sonar — não é
   "supressão que deixou de suprimir". Além disso, **este projeto não tem ruff, flake8 nem script
   de lint**: hoje nenhum linter consome esses `noqa`.

⚠️ **C1 ainda é expectativa, não resultado.** T1.3/T1.4/T1.5 foram provadas localmente; **T1.6
não tem como ser** — depende do Sonar aceitar o `# NOSONAR`. Foi usada a forma simples, não a
variante `# NOSONAR(python:S7503)`, porque a variante é a que pode falhar em silêncio. **A T2.1 já
sobe instância local para o A/B do hotspot — medir o `S7503` na mesma rodada custa zero.**

---

## Fase B — O hotspot (SQGATE-04)

### T2.1 — A/B no Sonar local: responder as duas incógnitas do D1

- **What:** medir, em projetos **virgens** do SonarQube local, duas coisas que a spec **não
  assume**:
  1. `security_hotspots_reviewed` quando o projeto tem **zero** hotspots — é `100`, `0` ou a
     métrica fica **ausente**?
  2. `sonar.issue.ignore.multicriteria` com `ruleKey=python:S5247` **remove o hotspot** ou não tem
     efeito nenhum sobre ele (a propriedade age sobre *issue*; hotspot é entidade separada).
- **Where:** nenhum arquivo de produção. `pnpm sonar:up` + `pnpm sonar:scan --target=api-ai-squad`
  com `-Dsonar.projectKey=` distinto por braço.
- **Depends on:** —
- **Done when:** os dois resultados estão escritos nesta tarefa, com o `ncloc` de **cada braço**
  ao lado do número de hotspots.
- **Gate:** o próprio A/B — não há suíte envolvida.
- ⚠️ **Sem `ncloc` idêntico entre os braços, o resultado não vale.** "0 hotspots" é compatível com
  "o arquivo não foi analisado", e a conclusão sai errada com aparência de evidência. Foi o que deu
  validade à prova do `css:S4662` no front.
- ⚠️ **Chave de projeto nova por braço.** O projeto local `Aira-Platform-Dev-Api-Ai-Squad` já tem
  histórico; reaproveitá-lo mistura as medições.
- ⚠️ `pnpm sonar:down` derruba a stack; **nunca** `docker compose down` sem filtro de serviço — o
  compose do projeto sobe muito mais que o Sonar.

#### ✅ Medido em 2026-08-03 — as duas incógnitas do D1, respondidas

Três projetos **virgens** no SonarQube local (26.2), scanner `sonar-scanner-cli:12.1.0.3233_8.0.1`
rodado direto sobre a worktree — o serviço `sonar-scanner-squad` do compose monta
`./apps/api-ai-squad` da working tree **principal**, que está noutra branch e não tem estas
mudanças. Usar o `pnpm sonar:scan` teria medido o código errado.

| Braço | Supressão | `ncloc` | `security_hotspots` | `security_hotspots_reviewed` |
| --- | --- | ---: | ---: | --- |
| **A** controle | não | **10.031** | 1 (`python:S5247`, `deliverable.py:52`) | `0.0` |
| **B** ignore | `multicriteria` ruleKey `python:S5247` | **10.031** | **0** | **AUSENTE** |
| **C** projeto trivial | — | 4 | 0 | **AUSENTE** |

**`ncloc` idêntico entre A e B (10.031)** — sem isso o resultado não valeria, porque "0 hotspots"
seria compatível com "o arquivo não foi analisado".

**Incógnita 1 — `security_hotspots_reviewed` com zero hotspots: a métrica FICA AUSENTE.** Não é
`100`, não é `0`. Confirmado em dois braços independentes e de tamanhos muito diferentes (B com
10.031 ncloc, C com 4).

**Incógnita 2 — `sonar.issue.ignore.multicriteria` ALCANÇA hotspot, sim.** A dúvida da spec (a
propriedade age sobre *issue*, e hotspot é entidade separada) está **refutada por medição**: 1 → 0
com ncloc idêntico.

#### A pergunta que decidia a T2.2 — e a resposta inverte a premissa

A spec supunha que, com a métrica ausente, "a condição pode permanecer em ERROR". **Não é o que
acontece.** Gate de sonda criado no local (`AB-Hotspot-Probe`, condição
`security_hotspots_reviewed LT 100`), associado aos dois braços, com reanálise:

| Braço | Condição no gate | Gate |
| --- | --- | --- |
| A (hotspot marcado como revisado) | avaliada — `actual=100.0`, `OK` | **OK** |
| B (hotspot suprimido, métrica ausente) | **nem aparece na lista de condições** | **OK** |

Com a métrica ausente a condição é **descartada em silêncio**. Ou seja: **os três caminhos fecham
C4** — suprimir, corrigir o código, ou revisar o hotspot.

**Bônus medido na mesma rodada (custo zero, como previsto):** o braço A é o código desta branch, e
nele `python:S7503 = 0` e `software_quality_reliability_rating = 1.0` (**A**). **O `# NOSONAR` da
T1.6 funciona — C1 deixa de ser expectativa e vira resultado.** Junto: `S6796`, `S1172`, `S7632` e
`S3358` todos em **0**, e `software_quality_medium_issues = 0` — **C2 fechada**.

⚠️ **`software_quality_high_issues = 64`, e a spec dizia 63.**

> **CORREÇÃO (medida depois, na Fase C).** Escrevi aqui que a divergência "não é regressão desta
> onda, nenhuma tarefa da Fase A cria HIGH". **Está errado — a T1.3 criou.** A decomposição fecha
> exata: baseline 63 = 46 `S1192` + 5 `S1186` + 12 `S3776`; e o 64º é um **`python:S2638` novo**
> em `llm/provider.py`, "Change this method signature to accept the same arguments as the method
> it overrides" — consequência direta de remover `retries` da base e deixar o override com
> assinatura diferente. Ver a nota da T1.3.

#### ⚠️ O barato aqui é o errado — decisão de produto, não de gate

Fechar C4 por supressão **funciona e é grátis**, mas enterra a pergunta que o hotspot existe para
fazer. O `autoescape=False` está no `Environment` do Jinja que renderiza os **entregáveis**, e o
conteúdo injetado nesses templates é **produzido pelo LLM** a partir de um desafio escrito pelo
usuário. Sem escaping, isso é caminho de injeção de HTML/JS no readout.

Ligar `autoescape=True` **não é mudança trivial**: os templates vêm do bundle do banco e há
partials que injetam marcação de propósito — ligar o escaping pode quebrar TODO entregável em
silêncio, que é exatamente o modo de falha já visto neste serviço com o `_readout-base.css` não
ingerido. Precisa de UAT de entregável, não de um commit de uma linha.

**Recomendação para a T2.2:** não suprimir. Tratar como o achado de segurança que é — avaliar o
`autoescape` com UAT de entregável, e usar a revisão do hotspot (caminho *c*) como o fecho de C4,
que é também o único que resolve os 14 projetos da instância. Medido: marcar como
`REVIEWED/SAFE` leva a métrica a `100.0` e **sobrevive à reanálise**.

---

### T2.2 — Aplicar o caminho que a T2.1 apontar

- **What:** fechar C4 pelo caminho **medido**. Os três seguem abertos: (a) ligar `autoescape` e
  marcar os pontos legítimos com `|safe`; (b) suprimir por propriedade versionada; (c) pedir
  *Administer Security Hotspots* à infra.
- **Where:** depende do resultado — `src/engine/deliverable.py:52` ou
  `apps/api-ai-squad/sonar-project.properties`
- **Depends on:** **T2.1**
- **Done when:** `security_hotspots_reviewed = 100` na medição da T4.1, **ou** a impossibilidade
  está registrada com o número que a prova o (nesse caso C4 vira pedido à infra e sai do escopo
  técnico desta onda).
- **Tests:** se o caminho for (a): `tests/test_deliverable.py` **mais** a comparação do HTML de um
  entregável real antes/depois
- **Gate:** `.venv/bin/pytest -q` + inspeção do HTML gerado
- ⚠️ **Se for (a), a suíte verde não é prova suficiente.** `autoescape=True` sem `|safe` nos pontos
  que injetam HTML montado quebra a renderização **em silêncio** — foi assim que o
  `_readout-base.css` não ingerido quebrou todo entregável uma vez. A prova é o HTML.
- ⚠️ Se for (b), o `sonar-project.properties` tem de carregar o **porquê** no comentário, como já
  fazem as outras 9 propriedades do arquivo.
- ⚠️ Se for (c), vale registrar que **os 14 projetos do `sonarlab` estão em 0,0%** — o pedido
  resolve a instância inteira, não só este serviço.

#### ✅ Decidido em 2026-08-03 — caminho (c), com o autoescape saindo desta onda

A T2.1 mostrou que **os três caminhos fecham C4** — inclusive o (b), que a spec achava que podia
não funcionar. A escolha, então, **não é técnica: é de risco**, e foi feita contra o caminho mais
barato de propósito.

**Caminho escolhido: (c) — revisar o hotspot.** Medido na T2.1: `POST /api/hotspots/change_status`
com `REVIEWED/SAFE` leva `security_hotspots_reviewed` a `100.0`, e o valor **sobrevive à
reanálise**. É também o único caminho que resolve os **14 projetos** do `sonarlab`, todos em 0,0%.

**(b) foi recusado** ainda que funcione e custe zero: suprimir apaga do radar uma pergunta de
segurança viva. **(a) foi adiado, não descartado** — é a correção de verdade, mas não cabe nesta
onda.

**O que fica registrado como pendência de segurança, fora do escopo do gate:**

`src/engine/deliverable.py:52` monta o `Environment` do Jinja com `autoescape=False`, e o conteúdo
injetado nesses templates é **produzido pelo LLM a partir do desafio escrito pelo usuário**. Sem
escaping, é caminho de injeção de HTML/JS no readout — o `python:S5247` está apontando risco real,
não ruído.

Ligar `autoescape=True` exige, **antes do commit**:

1. inventário dos pontos que injetam marcação de propósito (os partials do bundle do banco), para
   receberem `|safe` explicitamente;
2. **comparação do HTML de um entregável real antes/depois** — a suíte verde não prova nada aqui,
   porque a quebra é silenciosa. É o mesmo modo de falha do `_readout-base.css` não ingerido, que
   já derrubou todo entregável uma vez neste serviço.

⚠️ **C4 depende de permissão que o papel SSO não tem.** No `sonarlab` os hotspots vêm com
`canChangeStatus:false` nos 14 projetos — fechar C4 no remoto é **pedido de *Administer Security
Hotspots* à infra**, não um commit. Até isso acontecer, C4 fica aberta por bloqueio externo, com o
caminho já provado e o número que o comprova.

---

## Fase C — Os 46 HIGH mecânicos (SQGATE-05, 06, 07)

### T3.1 [P] — `run_trace.py`: comentário dentro dos 5 métodos vazios

- **What:** `python:S1186` ×5 — a regra exige comentário **aninhado no corpo**; o docstring da
  classe não conta.
- **Where:** `apps/api-ai-squad/src/run_trace.py` — linhas 330, 333, 352, 355, 358
  (`_NullCall.on_usage`, `_NullCall.fail`, `NullTrace.describe`, `NullTrace.skipped_phase`,
  `NullTrace.finish`)
- **Depends on:** T0.1
- **Reuses:** o `NullTrace` é Null Object deliberado — o docstring já explica que existe para os
  call sites do motor serem sempre `with trace.call(...)`, sem `if trace is not None`.
- **Done when:** `python:S1186` devolve zero no arquivo; nenhum corpo muda de comportamento
  (continuam no-op).
- **Tests:** unit — a suíte já usa `NullTrace` nos testes do runner
- **Gate:** `.venv/bin/pytest -q`
- **5 comentários fecham 5 dos 63 HIGH.** É a tarefa de melhor razão efeito/risco da onda.

### T3.2 [P] — `routes/sessions.py`: constante para `"sessão não encontrada"`

- **What:** `python:S1192` — literal repetido **8×**.
- **Where:** `apps/api-ai-squad/src/routes/sessions.py`
- **Depends on:** T0.1
- **Done when:** a regra devolve zero no arquivo e **as 8 respostas HTTP continuam com o mesmo
  `detail`, byte a byte** — é texto que o front pode estar comparando.
- **Tests:** unit (TestClient) — `tests/test_routes_*.py`
- **Gate:** `.venv/bin/pytest -q`

### T3.3 [P] — `models.py`: constantes para os alvos de FK

- **What:** `python:S1192` ×3 — `"crew_agents.slug"` 6× · `"crew_dossiers.slug"` 3× ·
  `"crew_recipes.slug"` 3×.
- **Where:** `apps/api-ai-squad/src/models.py`
- **Depends on:** T0.1
- **Done when:** a regra devolve zero e **cada `ForeignKey` aponta para exatamente o mesmo alvo**.
- **Tests:** unit sem banco — `tests/test_corpus_models.py` (valida metadata)
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ Este é o serviço das **14 tabelas `crew_*` com FK reais** — rompe a convenção "FK lógico" do
  resto do monorepo. String de FK trocada por copy-paste de constante **não quebra teste unitário**;
  aparece na migration, no ambiente. Conferir alvo por alvo no diff.

### T3.4 [P] — `corpus/graph.py` e `corpus/parser.py`: constantes de caminho

- **What:** `python:S1192` ×4 — `"library/agents/"` 6× · `"library/knowledge/dossiers/"` 3× ·
  `"engine/session-recipes/"` 3× (graph) · `"INDEX.md"` 4× (parser).
- **Where:** `apps/api-ai-squad/src/corpus/graph.py`, `apps/api-ai-squad/src/corpus/parser.py`
- **Depends on:** T0.1
- **Done when:** a regra devolve zero nos dois arquivos; os prefixos continuam idênticos
  (inclusive a barra final).
- **Tests:** unit — `test_corpus_graph.py`, `test_corpus_parser_primitives.py`,
  `test_corpus_parse_library.py`
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ São chaves de **lookup no corpus**, não texto de UI. Prefixo com uma barra a menos não quebra
  import: some entidade do grafo **em silêncio**.

### T3.5 — `catalog_seed.py` sai de `src/` (38 HIGH) — D2

- **What:** mover o módulo de dados para `tests/`, onde ele já é o único consumidor.
- **Where:**
  - `apps/api-ai-squad/src/catalog_seed.py` → `apps/api-ai-squad/tests/catalog_seed.py`
  - `apps/api-ai-squad/pytest.ini` → `pythonpath = src tests`
- **Depends on:** T0.1
- **Reuses:** `pytest.ini` já declara `pythonpath = src`; acrescentar `tests` mantém
  `import catalog_seed` funcionando **sem tocar nos três testes**.
- **Done when:**
  1. `test_store_catalog.py`, `test_catalog_squads.py` e `test_catalog_parity.py` passam **sem
     alteração de import**
  2. nenhum arquivo de `src/` referencia o módulo (hoje só há um **comentário** em
     `catalog_profiles.py:28`)
  3. na medição, `python:S1192` cai de 46 para **8** e `ncloc` de 10.030 para ~**6.134**
- **Tests:** unit — `tests/test_catalog_parity.py` é o teste de paridade que protege a fidelidade
  ao mock do front
- **Gate:** `.venv/bin/pytest -q`
- ⚠️ **`sonar.tests=tests` não garante que a regra silencie.** O Sonar aplica outro conjunto de
  regras a arquivo de teste, mas `S1192` pode continuar valendo lá. **O critério é o número no
  painel, não a mudança de pasta.** Se continuar reportando, o plano B é `sonar.test.exclusions`,
  que já existe no `sonar-project.properties` — e cuja necessidade **separada** de
  `sonar.exclusions` já foi medida em 30/07 (só ela não alcança arquivo de teste).
- ⚠️ Efeito calculado na cobertura: 86,24% → **86,23%**. O arquivo tem 3.896 ncloc mas só **5
  `lines_to_cover`**. A condição `coverage ≥ 80` **não** corre risco — mas conferir na T4.1, porque
  é a diferença entre o cálculo e a medição que costuma surpreender.
- ⚠️ `Dockerfile:35` faz `COPY --chown=app:app . /app/` — copia a árvore inteira, então mover o
  arquivo **não** quebra a imagem. Confirmar que nenhum `scripts/*.py` o importa antes de mover.

#### 🔴→✅ BLOQUEADA e depois REFEITA em 2026-08-03 — a premissa do D2 era falsa

**O D2 decidiu mover o arquivo porque "nenhum módulo de `src/` o importa" e "não é código de
produção". A segunda afirmação está errada, e a primeira é verdadeira mas irrelevante.**

`alembic/versions/b2c3d4e5f6a7_catalog_tables_and_seed.py:162` faz **`import catalog_seed as
seed`** — import de runtime, não comentário — resolvido pelo `prepend_sys_path = src` do
`alembic.ini:10`. A migration `upgrade()` chama `_seed()` na linha 148, e é o `_seed()` que semeia
as tabelas do catálogo a partir desse módulo.

**Mover o arquivo para `tests/` quebra `alembic upgrade head` em banco novo.** E quebra do pior
jeito possível: o guard `if already: return` roda **antes** do import, então em banco já semeado
nada acontece — a falha só aparece ao **provisionar um ambiente novo**, que é exatamente quando
ninguém está olhando. O RDS de dev já está semeado e não acusaria nada.

**Correção de contagem, à parte:** os consumidores em `tests/` são **4**, não 3 — a spec esqueceu
`test_routes_catalog.py`. Esse não é problema (o `pythonpath = src tests` cobriria os quatro), mas
mostra que a lista de consumidores da spec não foi levantada por varredura.

**Os 38 `S1192` seguem abertos.** Como C5 já não fechava nesta onda (D4), o gate não piora por
isso — mas `high_issues` fica em **56**, não em 12.

Caminhos, agora com a informação certa:

| # | Caminho | Custo | Risco |
| --- | --- | --- | --- |
| **a** | Não mover; `sonar.exclusions` no `catalog_seed.py`, com o porquê no `.properties` | baixo | esconde o arquivo de **todas** as regras — mas mover para `tests/` faria o mesmo |
| **b** | Mover e pôr `tests` no `prepend_sys_path` do alembic | baixo | **migration de produção passa a importar de `tests/`** — inversão de dependência, e um `pnpm test` que apague `tests/` derruba o provisionamento |
| **c** | Mover os dados **para dentro da migration** | alto (3.9k linhas) | é a prática correta (migration deve ser snapshot autocontido) e `alembic/` **já está fora do `sonar.sources`**, então os 38 somem de verdade; mas os 4 testes de paridade precisam de nova fonte |

⚠️ **Não executar nenhum dos três sem decisão explícita.** O D2 foi tomado sobre um fato falso.

---

## Fase D — Verificação

### T4.1 — MR e medição no `sonarlab`

- **What:** abrir a MR para `develop` e **medir o gate depois que o CodeBuild publicar a análise**.
- **Depends on:** todas
- **Done when:** a análise nova mostra `medium_issues=0`, `new_medium=0`,
  `reliability_rating=1 (A)`, `hotspots_reviewed=100` (ou a exceção da T2.2 registrada),
  `high_issues=12`, e **as 11 condições verdes seguem verdes**.
- **Gate:**
  ```bash
  T=<User Token squ_…>; B=https://sonarlab.mjv.com.br; P=Aira-Platform-Dev-API-Squad
  curl -s -u "$T:" "$B/api/qualitygates/project_status?projectKey=$P"
  curl -s -u "$T:" "$B/api/measures/component?component=$P&metricKeys=coverage,ncloc,security_hotspots_reviewed"
  ```
- ⚠️ **A análise remota é da branch que o Sonar chama `main`** (última: 2026-08-03T16:32 UTC).
  Confirmar **qual branch git alimenta o CodeBuild `API-SQUAD`** antes de esperar número novo — no
  front, a que o Sonar chama `main` é alimentada por **`homolog`**, não por `develop`. Merge em
  `develop` pode não produzir análise nenhuma.
- ⚠️ **Conferir `coverage` mesmo não sendo alvo desta onda.** O passo de cobertura do buildspec é
  **não bloqueante** por decisão: se a suíte falhar no CI, o `coverage.xml` não é gerado, a
  cobertura publicada cai para 0,0% e uma condição **verde vira ERROR em silêncio**.
- ⚠️ **`resolved=false` é obrigatório** em `issues/search`. Sem ele a contagem inclui resolvidos e
  devolve um retrato antigo com cara de atual.

---

## Cruzamento diagrama × dependências

| Tarefa | `Depends on` | Confere com o diagrama |
| --- | --- | :-: |
| T0.1 | — | ✅ raiz |
| T1.1, T1.2, T1.3, T1.5, T1.6 | T0.1 | ✅ `[P]`, arquivos distintos |
| T1.4 | T1.3 | ✅ mesmo arquivo de T1.3 — **sem `[P]`** |
| T2.1 | — | ✅ não depende da suíte (não toca em código) |
| T2.2 | T2.1 | ✅ sequencial dentro da fase B |
| T3.1–T3.4 | T0.1 | ✅ `[P]`, arquivos distintos |
| T3.5 | T0.1 | ✅ move arquivo + `pytest.ini`; nenhum outro toca esses dois |
| T4.1 | todas | ✅ folha |

## Cruzamento com a matriz de testes (`TESTING.md`)

| Tarefa | Camada | Tipo exigido | Está na tarefa | Paralelo-seguro |
| --- | --- | :-: | :-: | :-: |
| T1.1 | `src/db.py` | unit | ✅ | ✅ |
| T1.2 | `src/routes/` | unit (TestClient) | ✅ | ✅ |
| T1.3–T1.4 | `src/llm/` | unit | ✅ | ✅ |
| T1.5 | `src/engine/` | unit | ✅ | ✅ |
| T1.6 | `src/store.py` | unit | ✅ | ✅ |
| T2.2 | `src/engine/deliverable.py` | unit **+ HTML real** | ✅ | ✅ |
| T3.1 | `src/run_trace.py` | unit | ✅ | ✅ |
| T3.2 | `src/routes/` | unit (TestClient) | ✅ | ✅ |
| T3.3 | `src/models.py` | unit sem banco | ✅ | ✅ |
| T3.4 | `src/corpus/` | unit | ✅ | ✅ |
| T3.5 | `tests/` | unit (paridade) | ✅ | ✅ |

`TESTING.md:194` marca o unit do `api-ai-squad` como **paralelo-seguro** (sem I/O de banco; lê
`crew_data/` só para leitura). Nenhuma tarefa desta onda é `-m pg`, que é o único bloco
**não** paralelo-seguro do serviço.

---

## Rastreabilidade

| ID | Tarefas | Condição | Status |
| --- | --- | --- | --- |
| SQGATE-01 | T1.1–T1.6 | `medium_issues` 11→0 | Pending |
| SQGATE-02 | T1.1, T1.2 | `new_medium_issues` 7→0 | Pending |
| SQGATE-03 | T1.6 | `reliability_rating` B→A | Pending |
| SQGATE-04 | T2.1, T2.2 | `hotspots_reviewed` 0→100% | Pending |
| SQGATE-05 | T3.1 | `high_issues` −5 | Pending |
| SQGATE-06 | T3.2–T3.4 | `high_issues` −8 | Pending |
| SQGATE-07 | T3.5 | `high_issues` −38 | Pending |
| SQGATE-08 | — | `high_issues` −12 (`S3776`) | **Onda 2** (D4) |
| SQGATE-09 | T4.1 | as 11 verdes não regridem | Pending |

**Cobertura:** 9 requisitos · 8 mapeados para tarefas · 1 deferido por decisão (D4).
