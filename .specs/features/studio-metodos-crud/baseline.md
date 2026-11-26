# T0 — Baseline dos portões

**Medida em**: 2026-09-25
**Branch**: `feat/squad_studio_crud`
**HEAD**: `407c5858` — *"feat(api-ai-squad): o agente do ai_crew pode ser arquivado"*
**Máquina**: Windows 11, venv em `.venv/Scripts/`, Postgres local `aira-postgres`
(container, `Up 2 days (healthy)`, porta 5432) — **`-m pg` disponível**

> **Para que serve**: separar falha nova de falha herdada. Três dos quatro portões têm
> baseline **vermelha**, e a T17 compara contra estes números, não contra zero.

---

## ⚠ A árvore NÃO está limpa — a entrega de dossiês está nela, sem commit

`git status` traz **38 entradas**. O `HEAD` é `407c5858` (agentes), mas a entrega
`studio-dossies-crud` inteira — migrations, rotas, escritor, front — está na árvore de
trabalho **não commitada**.

Isto é o **R-6 da spec** em estado concreto, e tem duas consequências materiais:

1. **O portão de parada da T0 passa.** Os três artefatos de que esta entrega depende estão
   presentes:

   | Artefato | Onde | Estado |
   |---|---|---|
   | `require_mjv_admin` | `src/tenant.py:202` | presente (arquivo `M`) |
   | `routes/_contratos.py` | 1.494 B | presente (`??` — não rastreado) |
   | `routes/studio_dossiers.py` | 28.046 B | presente (`??` — não rastreado) |

2. **Presentes não é o mesmo que seguros.** Sendo não rastreados, um `git checkout`, um
   `stash` ou um `clean` os leva junto — e com eles as T7, T8 e T12 desta entrega, que os
   usam como molde e como dependência. **Não rodar `git clean` nesta árvore.**

---

## Resumo

| Portão | Resultado | Tempo |
|---|---|---|
| `alembic heads` | ✅ **um head: `f2b8c5a91d47`** | — |
| `back-rapido` | 🔴 **17 failed / 1653 passed / 472 skipped** | 147 s |
| `back-pg` | 🔴 **59 failed / 414 passed / 1669 deselected** | 1.279 s (21 min) |
| `web typecheck` | 🔴 **3 erros** — a tabela de portões dizia ✅. Ver abaixo | — |
| `web test` | 🔴 **2 failed / 1681 passed (131 arquivos)** — e o **comando do portão mudou** | 327 s |

### Delta contra a baseline irmã (`studio-dossies-crud`, medida em 24/09)

| Portão | Irmã | Aqui | Leitura |
|---|---|---|---|
| `back-rapido` | 17 F / 1640 P / 353 S | 17 F / **1653** P / **472** S | **mesmas 17 falhas**; +13 passed e +119 skipped são os testes que a entrega de dossiês acrescentou |
| `back-pg` | 59 F | **59 F** / 414 P | idêntico |
| `alembic` | `f2b8c5a91d47` | `f2b8c5a91d47` | idêntico |
| `web typecheck` | ✅ exit 0 | 🔴 **3 erros** | **regrediu depois da medição da irmã** |
| `web test` | 4 F / 1607 P (127 arq.) | **2 F** / 1681 P (**131** arq.) | melhor, e com 4 arquivos a mais rodando — mas só com `--maxWorkers=4` |

---

## `alembic heads` — um head

```bash
cd apps/api-ai-squad
CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m alembic heads
# → f2b8c5a91d47 (head)
```

**`f2b8c5a91d47` é o `down_revision` da T1.** É a migration
`ai_crew_dossie_do_painel_sem_arquivo`, não rastreada no git — o mesmo aviso da seção
anterior vale: se ela sumir da árvore, a T1 fica pendurada.

---

## `back-rapido` — 17 falhas, 3 arquivos

```bash
pnpm --filter api-ai-squad test
# → All checks passed!   (ruff)
# → 17 failed, 1653 passed, 472 skipped, 15 warnings in 147.35s
```

`ruff check src` passa. A suíte roda.

| Arquivo | Falhas |
|---|---|
| `tests/test_llm_usage_triagem.py` | 14 (7 testes × `[v1]`/`[v2]`) |
| `tests/v2/test_config_ancoras.py` | 2 |
| `tests/test_corpus_load.py` | 1 |

**Node-ids**: `baseline-back-rapido-ids.txt`, ao lado deste arquivo (o scratchpad é da sessão e some). Nenhuma toca `ai_crew`,
`routes/studio*` nem a família `method`.

### ⚠ Uma delas fica no terreno desta entrega

`test_corpus_load.py::test_source_path_e_relativo_e_aponta_para_arquivo_existente` falha
hoje, herdada. Ela afirma que todo `source_path` aponta para arquivo existente — e a **T1
torna `method_version.source_path` anulável de propósito** (R2).

Não é falha nossa e não vira nossa. Mas se a T1 a fizer falhar por **outro motivo**, o
`comm` sobre IDs não acusa nada, porque o ID já está na baseline. **A T1 confere a mensagem
desta falha, não só a presença do ID.**

---

## `back-pg` — 59 falhas, 6 arquivos

```bash
cd apps/api-ai-squad
AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m pytest -m pg -q
# → 59 failed, 414 passed, 1669 deselected, 3 warnings in 1279.42s (0:21:19)
```

| Arquivo | Falhas |
|---|---|
| `tests/test_pg_corpus_paridade.py` | 25 |
| `tests/test_api_flow.py` | 13 |
| `tests/test_pg_loader.py` | 9 |
| `tests/test_pg_corpus_ingest.py` | 6 |
| `tests/test_pg_store_corpus.py` | 3 |
| `tests/test_create_idempotency.py` | 3 |

**Node-ids**: `baseline-back-pg-ids.txt`, ao lado deste arquivo.

### O fato que mais importa para esta entrega

**Nenhuma das 59 está na família `ai_crew`.** Os arquivos que as T1–T9 vão tocar ou criar
estão **verdes**:

- `test_pg_ai_crew_schema.py` (T1) — verde
- `test_pg_ai_crew_scoping.py` (T6) — verde
- `test_pg_ai_crew_gravar_squad.py` / `_dossier.py` — verdes
- `test_pg_routes_studio_dossiers.py` (o molde da T7/T8) — verde
- `test_pg_ai_crew_ingest.py` (T9) — verde

Ou seja: **toda falha nova em `-m pg` que aparecer da T1 em diante é nossa.** O ruído de 59
está concentrado em corpus/loader/API antigos, que esta entrega não toca.

⚠ **`test_pg_corpus_ingest.py` é exceção parcial.** Ele está entre os 59 (6 falhas) **e** é
tocado pela **T9**. Lá vale a mesma regra do `test_corpus_load.py`: conferir a **mensagem**,
não só o ID.

---

## `web typecheck` — 🔴 3 erros, e isto contradiz o `tasks.md`

```bash
pnpm --filter web typecheck    # tsc --noEmit
# → exit 2
```

A tabela de portões do `tasks.md` registrava **`typecheck ✅ exit 0`**, herdado da medição
da irmã em 24/09. **Não é mais verdade.** São três erros, todos em arquivos `.test.tsx`,
todos causados pelas mudanças de contrato que a entrega de dossiês deixou na árvore sem
atualizar os testes:

| # | Arquivo | Erro |
|---|---|---|
| 1 | `studio/lib/studio-store.test.tsx:34` | `TS2741` — falta `dossiersCarregados` no `StudioState` literal |
| 2 | `studio/agent/AgentEditorView.test.tsx:153` | `TS2345` — idem, no objeto passado como `StudioState` |
| 3 | `studio/knowledge/KnowledgeExplorer.test.tsx:82` | `TS2741` — falta a prop `acervo`, agora obrigatória |

### Por que isto é relevante para esta entrega, e não só para a irmã

**A T10 toca `studio-store.test.tsx` e `studio-types.ts` — os dois lados do erro nº 1.**
A T10 vai acrescentar campos a `StudioMethod` e ações ao store, e o `typecheck` já está
vermelho **naquele mesmo arquivo**. Se a T10 rodar o portão e vir "3 erros", não dá para
saber se são os três herdados ou três novos.

**Critério de comparação deste portão** (fica valendo da T10 em diante):

1. comparar por **par `arquivo:linha` + código TS**, não por contagem;
2. os três acima são baseline; **qualquer quarto par é regressão**;
3. se a T10 corrigir o nº 1 de passagem (é provável — ela reescreve aquele literal), o
   portão passa a ter **2** erros, e é melhoria, não regressão.

⚠ **Não corrigir os erros nº 2 e nº 3 nesta entrega.** São de `AgentEditorView` e
`KnowledgeExplorer` — nenhum dos dois está nos 20 arquivos da spec. Arrumá-los aqui
misturaria o diff de duas entregas.

---

## `web test` — e a descoberta que muda o comando do portão

### ⚠ O comando do `tasks.md` não é executável nesta máquina

O portão registrado era:

```bash
pnpm --filter web test -- --run src/features/aira-squad
```

Rodado assim, **sozinho**, sem nada concorrente, ele produziu isto:

```
Test Files  6 failed | 120 passed (126)
     Tests  16 failed | 1574 passed (1590)
    Errors  5 errors
  Duration  4012.54s   (67 minutos)
```

**Os cinco "errors" são cinco arquivos de teste que nunca rodaram:**

```
[vitest-pool]: Failed to start forks worker for test files …/studio/lib/studio-fixture.test.ts
[vitest-pool]: Failed to start forks worker for test files …/studio/plan/aplicar-proposta.test.ts
[vitest-pool]: Failed to start forks worker for test files …/studio/plan/propor-do-motor.test.ts
[vitest-pool]: Failed to start forks worker for test files …/lib/triage-agent.test.ts
[vitest-pool]: Failed to start forks worker for test files …/lib/expert-avatar.test.ts
```

**`studio-fixture.test.ts` é tocado pela T10.** Um portão que silenciosamente não roda o
arquivo da tarefa não é portão nenhum.

**A causa é memória, e ela é mensurável.** A máquina tem **15,7 GB** e 12 CPUs lógicas. O
pool `forks` do vitest dimensiona pelos núcleos e sobe ~11 workers jsdom; cada um foi medido
em **1,1–1,2 GB** (`Get-Process node`). São ~13 GB pedidos numa máquina que já roda Docker
(`vmmemWSL`), Chrome e VS Code. Durante a execução, a RAM livre estava em **3,5 GB**. Os
workers que não couberam falharam ao subir; os que subiram passaram o tempo em swap — daí
dois testes marcarem **3.390.608 ms** e **3.399.182 ms** sem serem mortos pelo `testTimeout`
de 15.000 ms.

### O comando que esta entrega usa

```bash
pnpm --filter web test -- --run --maxWorkers=4 src/features/aira-squad
```

⚠ **É `--maxWorkers`, não `--poolOptions.forks.maxForks`.** O vitest 4.1.5 **removeu** o
segundo — ele sai com `CACError: Unknown option --poolOptions` antes de rodar qualquer teste.

Rodado **duas vezes, sem edição entre elas**:

| | Arquivos | Testes | Tempo | Unhandled |
|---|---|---|---|---|
| 1ª | 3 failed / 128 passed (**131**) | 6 failed / 1677 passed | 440 s | **0** |
| 2ª | 1 failed / 130 passed (**131**) | **2 failed** / 1681 passed | 327 s | **0** |

**131 arquivos contra 126** — os cinco que não subiam agora rodam. **9× mais rápido.** Zero
unhandled errors.

### A baseline: 2 falhas estáveis

| # | Teste | Erro | Estável? |
|---|---|---|---|
| 1 | `library/SquadSessionCard.test.tsx > mostra a receita como subtítulo, em forma legível` | asserção (17–29 ms) | **sim**, nas 2 execuções |
| 2 | `library/SquadSessionCard.test.tsx > status em sentence case (R-08) > o subtítulo com a receita continua na tela` | asserção (10–11 ms) | **sim**, nas 2 execuções |

As duas são **dívida herdada, já registrada como tal pela entrega irmã**, e `SquadSessionCard`
não está nos 20 arquivos da spec. Falham por asserção em milissegundos — não são timeout,
não são ruído.

**As quatro falhas a mais da 1ª execução eram todas timeout sob carga**, e sumiram na 2ª:

| Teste | 1ª | 2ª |
|---|---|---|
| `compose/sections/CastSection.level.test.tsx > cada assento E o orquestrador têm o ⋮ do nível…` | timeout 17.421 ms | passou |
| `compose/ComposeView.test.tsx > não oferece Criar squad nem Duplicar…` | timeout 16.931 ms | passou |
| `compose/ComposeView.test.tsx > a aba Squads é a lista dos autorados…` | timeout 19.892 ms | passou |
| `compose/ComposeView.test.tsx > com squad aberto, a aba Squads mantém o slug…` | timeout 19.025 ms | passou |

**Critério de comparação deste portão:**

1. as **2 asserções** de `SquadSessionCard.test.tsx` são o teto do que é herdado;
2. **131 arquivos** têm de aparecer — menos que isso é worker que não subiu, e a execução
   se descarta;
3. **`Errors 0`** — qualquer unhandled error invalida a medição;
4. timeout em arquivo que a entrega tocou **não é regressão por si**: repetir isolado. Falha
   por **asserção** em arquivo tocado **é** regressão.

### ⚠ Atenção para a T16

`ComposeView.test.tsx` é o arquivo da **T16**, tem **88 testes**, e é onde a oscilação se
concentra — aqui e nas duas medições da entrega irmã. Ele **não serve de prova sozinho**: a
T16 roda `ComposeView.test.tsx` **isolado e repetido**.

`MethodShelf.test.tsx` (T14) e `MethodDetailPanel.test.tsx` (T15) **não aparecem em nenhuma
das medições** — a área central desta entrega está verde e estável.

---

## Como comparar ao fim da entrega (T17)

| Portão | Critério |
|---|---|
| `back-rapido` | `comm` sobre os 17 IDs — zero ID novo. **Mais** a mensagem de `test_corpus_load.py` conferida à mão |
| `back-pg` | `comm` sobre os 59 IDs — zero ID novo. **Mais** as mensagens de `test_pg_corpus_ingest.py` |
| `web typecheck` | por par `arquivo:linha` + código TS — os 3 são o teto; menos é melhoria |
| `web test` | com `--maxWorkers=4`: **131** arquivos, `Errors 0`, e as 2 asserções de `SquadSessionCard` como teto do herdado. Timeout em arquivo tocado → repetir isolado; asserção → regressão |
| `alembic` | **um** head, e ele é o da T1 |

---

## Armadilhas confirmadas nesta medição

**1. O caminho curto do scratchpad não resolve no git bash.** `C:\Users\LUCAS~1.HEN\...`
(nome 8.3) falha com *"No such file or directory"* ao ser usado como destino de `>`. Usar
`$TEMP/claude/...`, que o shell expande para a forma que ele entende.

**2. Os dois portões pesados estouram o timeout de 600 s da ferramenta.** O `back-pg` leva
21 min e o `web test` mais. Ambos precisam ir para segundo plano — o que **não** é o mesmo
que rodá-los em paralelo, e não deve virar isso.

**3. `pnpm --filter api-ai-squad test` fecha com `ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL` e um
`WARN Local package.json exists, but node_modules missing`.** O `WARN` é ruído do pnpm sobre
o pacote Python; a suíte rodou. Ler a linha de resumo do pytest, não o exit code do pnpm.

**4. ⭐ A suíte `web` precisa de `--maxWorkers=4` nesta máquina, e isto não é preferência.**
Sem o limite, cinco arquivos de teste **não rodam** e a execução leva 67 min em vez de 5.
O modo de falha é traiçoeiro porque o vitest **não** chama isso de falha: reporta
`Errors 5` separado de `Tests 16 failed`, e quem olha a linha `Tests` conclui que a suíte
rodou inteira. Conferir **`Test Files … (131)`** e **`Errors 0`** em toda execução.

**5. `--poolOptions.forks.maxForks` não existe mais no vitest 4.1.5.** Sai com
`CACError: Unknown option --poolOptions` **antes** de rodar teste nenhum — e, pelo `pnpm`, o
erro aparece como um `Exit status 1` fácil de confundir com suíte vermelha.

**6. Dois testes podem exceder o `testTimeout` de 15.000 ms em MUITO e não serem mortos.**
Sob swap, um marcou **3.390.608 ms**. Duração absurda numa linha `×` é sintoma de máquina,
não de teste — e é sinal para repetir a medição com o pool limitado, não para investigar o
teste.
