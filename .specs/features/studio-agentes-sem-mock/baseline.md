# Baseline dos portões — 28/09 · **T0 COMPLETA** ✅

**Spec**: `.specs/features/studio-agentes-sem-mock/spec.md` · **Tarefa**: T0
**Árvore**: `ea0df184`, sem alteração desta entrega (só `.specs/features/studio-agentes-sem-mock/` não rastreada)
**Máquina**: Windows 11, `.venv/Scripts/python.exe`, Postgres local em `localhost:5432`

⚠ **Não é cópia da baseline irmã.** A dela foi medida antes do merge de develop
(`08aa9012`). Os deltas estão nomeados abaixo.

---

## Resumo

| Portão | Resultado | Baseline irmã (pré-merge) | Delta |
| --- | --- | --- | --- |
| `back-rapido` | 18 failed · 1740 passed · 540 skipped | 17 / 1640 / 353 | +1 falha, +100 passes, +187 skips |
| `back-pg` | 🔴 **INOPERANTE** — 10 passed / 531 errors | — | bifurcação nasceu no merge `08aa9012` |
| `web typecheck` | ✅ limpo | ✅ | igual |
| `web test` | 2 failed / 1714 passed | oscila, 2-4 falhas | agora **determinístico** |
| `alembic heads` | 🔴 **2 heads** | 2 | igual |
| `sem-mock` | 🔴 **23 não-teste** (75 com testes) | — | confirma o previsto |

---

## `alembic heads`

```
a7c3e9f1b2d4 (head)
f2b8c5a91d47 (head)
```

Dois heads, exatamente como a F-1 do design previu. É o que a T1 existe para zerar.

## `alembic current` — a pré-condição da T1

Lido **direto do Postgres** (`select version_num from "<schema>".alembic_version`),
não pelo CLI — ver o achado B-1 abaixo.

| Banco | Schema | Revisão | Leitura |
| --- | --- | --- | --- |
| `aira_ai_squad_test` | `crew` | `f2b8c5a91d47` | descartável — o `-m pg` recria |
| `aira_app` | `crew` | `f2b8c5a91d47` | **banco de desenvolvimento local** |
| `aira_app` | `personas` | `p6i7d8e9f0a1` | outra cadeia, não afetada |
| `aira_app_test` | `crew` | `e5f6a7b8c9d0` | revisão antiga, anterior à bifurcação |
| `aira` | — | sem `alembic_version` | — |

**Veredito da pré-condição: parcial.**

- ✅ Nenhum ambiente **local** está num estado que impeça a T1: `aira_ai_squad_test` é
  descartável por contrato e `aira_app_test` está antes da bifurcação.
- ⚠ `aira_app` (desenvolvimento local) está em `f2b8c5a91d47`, que a T1 **apaga**. Depois
  da T1, `alembic current` nesse banco falha com "Can't locate revision". Recuperação é
  recriar o banco local — barato, mas precisa ser avisado a quem usa a máquina.
- 🔴 **`dev` e `homolog` não são alcançáveis desta sessão** e não foram verificados. A T1
  continua bloqueada até alguém rodar a consulta acima contra eles. Se qualquer um estiver
  em `d1a4b7e92c05`, `e3c6d9a15b28` ou `f2b8c5a91d47`, vale o STOP da T1: muda de forma,
  precisa de migration de reparo, e isso é replanejamento.

## `sem-mock`

**23 ocorrências não-teste** (75 contando `*.test.*`) — bate com o previsto. Distribuição:

| Arquivo | Ocorrências | Desta entrega? |
| --- | --- | --- |
| `studio/compose/ComposeView.tsx` | 5 | sim (T14, T16, T18) |
| `lib/expert-avatar.ts` | 4 | sim (T7) |
| `studio/lib/studio-store.tsx` | 3 | sim (T9) |
| `lib/agent-repertoire.ts` | 2 | sim (T18) |
| `studio/lib/studio-to-vitrine.ts` | 2 | sim (T18) |
| `studio/lib/studio-fixture.ts` | 1 | sim — é a definição de `loadStudioCorpus` |
| `studio/lib/use-squad-do-banco.ts` | 2 | **não** — squads |
| `studio/lib/use-studio-squads-v3.ts` | 2 | **não** — squads |
| `studio/lib/studio-types.ts` | 1 | comentário |
| `lib/persona-profile.ts` | 1 | comentário |

⚠ **O alvo "zero" da T18 não é alcançável só com as tarefas desta entrega.** Quatro
ocorrências são da superfície de **squads** (`use-squad-do-banco.ts`,
`use-studio-squads-v3.ts`), que esta spec declara fora de escopo, e duas são comentários em
prosa. O portão precisa ou excluir esses arquivos, ou a T18 precisa aceitar **6** em vez de
0. Recomendo excluir: mudar o alvo esconderia uma regressão real.

---

## `back-rapido` — `pnpm --filter api-ai-squad test`

```
18 failed, 1740 passed, 540 skipped, 15 warnings in 380.80s
```

Conjunto de IDs que falham (é isso que se compara depois, não o total):

| Família | Qtd | Causa verificada | Toca esta entrega? |
| --- | --- | --- | --- |
| `test_llm_usage_triagem.py` (todos os 15, `[v1]`+`[v2]`) | 15 | `401 == 200` — depende de auth/env que a máquina não tem | não |
| `tests/v2/test_config_ancoras.py` (2) | 2 | âncora de diretório resolve no `tmp_path` do pytest, não na raiz do app | não |
| `tests/test_corpus_load.py::test_source_path_e_relativo...` | 1 | **só Windows**: o código emite `crew_data/squads/...` com `/`, o teste afirma `os.sep` (`\`) | não |
| `tests/test_stream_protocolo.py::test_unsubscribe_acontece_no_finally` | 1 | `unsubscribes == []` — corrida no `finally` do stream | não |

**Nenhuma das 18 toca `ai_crew`, `v3` ou agentes.** A superfície desta entrega está verde
hoje, e qualquer falha nova nela é regressão nossa.

Delta contra a baseline irmã (17/1640/353, pré-merge `08aa9012`): **+1 falha** — a do
`test_corpus_load`, que é ruído de Windows, não do merge.

---

## Achados da T0

### B-1 — o comando de portão `alembic` do `tasks.md` não roda 🔴

O `tasks.md` manda zerar `AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` em **qualquer** comando do
alembic. Para `heads` funciona. Para `current`, `upgrade` ou `downgrade`, **não**:

```
config.ConfigError: AWS_SECRET_ARN (ou AWS_SECRET_NAME) não definida. Este serviço lê a
config de LLM/infra do secret compartilhado da plataforma e não tem defaults para cair;
sem o ponteiro do secret não há de onde ler.
```

Por quê: `alembic heads` só lê o diretório de versões e nunca importa o `env.py`. Todo
comando que **conecta** importa `env.py` → `config.get_settings` → `_inject_secret_env`,
que é **fail-loud** (`config.py:252-258`) e trata string vazia como ausente.

E a saída óbvia não serve. Com o ponteiro do secret definido, a precedência de
`settings_customise_sources` (`config.py:686-704`) é:

```
init > AwsSecretSource > TestDbUrlSource(AI_SQUAD_TEST_DB) > env(filtrado) > .env(filtrado)
```

`database_url` está em `filtrados`, então env e `.env` **não** alimentam a URL — e o
`AwsSecretSource` fica **acima** do `AI_SQUAD_TEST_DB`. Ou seja: com o ponteiro ativo, o
secret do LocalStack vence e o Alembic aplica no banco de **desenvolvimento**. É
exatamente o acidente que a entrega irmã registrou na T2 — e agora está explicado, não só
observado.

**Consequência**: não existe forma suportada de rodar `alembic upgrade`/`downgrade` pelo
CLI contra banco descartável. A única porta é o **pytest**, onde `_inject_secret_env` é
no-op (`if "pytest" in sys.modules: return`, `config.py:252`) e o `TestDbUrlSource` passa a
valer. É o que o `prepared_db` faz (`conftest.py:406-436`): `DROP SCHEMA crew CASCADE` +
`DROP SCHEMA ai_crew CASCADE` + `command.upgrade(cfg, "head")` em processo.

**Correções necessárias no `tasks.md`**:

1. A linha `alembic` da tabela de portões vira: `heads` com as vars zeradas (funciona);
   qualquer outro subcomando **não tem receita por CLI**.
2. O critério da T1 *"`alembic upgrade head` → `downgrade -1` → `upgrade head` limpo em
   banco descartável"* precisa virar um teste sob pytest, ou ser reescrito como
   "`back-pg` verde prova o `upgrade head`" + um teste dedicado para o `downgrade`.
3. O aviso *"`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados não são opcionais"* está
   incompleto: zerar é obrigatório **sob pytest** e impossível fora dele.

### B-2 — `aira_app` local fica órfão depois da T1 ⚠

O banco de desenvolvimento local está em `f2b8c5a91d47`, que a T1 apaga. Não bloqueia
(é local e recriável), mas quem rodar `alembic current` ali depois da T1 vai ver
"Can't locate revision". Registrar no commit da T1.

### B-3 — o alvo "zero" do `sem-mock` não é alcançável nesta entrega ⚠

Ver a tabela de distribuição acima: 4 das 23 ocorrências são da superfície de **squads**,
fora de escopo por decisão da spec, e 2 são prosa em comentário. O portão precisa excluir
esses arquivos; mudar o alvo de 0 para 6 esconderia regressão.

---

## `back-pg` — medido, e o resultado muda o plano 🔴

Rodado em 28/09 às 20:00, com o resto da máquina como estava.

```
10 passed, 1757 deselected, 531 errors in 154.94s (0:02:34)
```

**As 531 têm uma causa só**, e é sempre a mesma linha:

```
alembic.util.exc.CommandError: Multiple head revisions are present for given
argument 'head'; please specify a specific target revision, '<branchname>@head'
to narrow to a specific head, or 'heads' for all heads
```

O `prepared_db` (`conftest.py:406-436`) faz `DROP SCHEMA crew CASCADE` + `DROP SCHEMA
ai_crew CASCADE` e depois chama `command.upgrade(cfg, "head")`. Com **dois heads**, o
upgrade morre — e como `prepared_db` é fixture de setup, todo teste que depende de banco
**erra no setup**, sem sequer executar. Os 10 que passam são os que não tocam o banco.

Confirmado no estado do banco depois da rodada: `aira_ai_squad_test` ficou **sem
`alembic_version`** — os schemas foram dropados e nada foi recriado. (`aira_app` não foi
tocado: o `AI_SQUAD_TEST_DB` prevaleceu, como devia.)

### O que isso inverte no plano ⚠

A T1 estava listada como "bloqueada até existir baseline do `back-pg`". **É o contrário.**

- Não existe baseline de `back-pg` para medir hoje, e não vai existir enquanto houver dois
  heads. O portão não está "vermelho com N falhas conhecidas": ele está **inoperante**.
- Logo o `back-pg` não pode servir de rede de proteção *para* a T1. Ele é a **prova de que
  a T1 funcionou**: a primeira medição real do portão é o checkpoint C1.
- O critério da T1 *"`back-pg` sem falha nova contra a baseline da T0"* não tem como ser
  lido assim. Vira: **`back-pg` passa a rodar** — de 531 erros de setup para uma suíte que
  de fato executa.
- Some um dos quatro bloqueios da T1. Restam três: o `alembic current` de dev/homolog, o
  alinhamento com quem entregou os dossiês, e a reescrita do critério de
  `upgrade`/`downgrade` (B-1).

Isso também explica por que a entrega irmã conseguia rodar o `-m pg` e nós não: a
bifurcação nasceu no merge `08aa9012`, **depois** da baseline dela.

---

## A memória — o que de fato estava pesando

Medido com amostragem a cada 2 s durante a rodada (28 amostras, 20:00:26 → 20:01:29):

| Processo | Mín | Máx | Média |
| --- | --- | --- | --- |
| **pytest (`python*`)** | 0,00 | **0,20 GB** | 0,18 GB |
| Chrome (21 processos) | 2,68 | 2,76 GB | 2,70 GB |
| VS Code (17 processos) | 2,08 | 2,08 GB | 2,08 GB |
| Memory Compression | 0,88 | 0,92 GB | 0,90 GB |
| WSL (`vmmem*`) | 0,64 | 0,67 GB | 0,65 GB |
| **Livre no sistema** | **3,32** | 3,51 GB | 3,39 GB |

Máquina: **15,7 GB no total**.

**A suíte não é a vilã.** O pico dela foi **0,20 GB** — cerca de 1,3% da RAM. A memória
livre ficou plana entre 3,32 e 3,51 GB do começo ao fim: a rodada não moveu o ponteiro.

O que consome é o ambiente de trabalho: Chrome e VS Code somam **~4,8 GB**, e o
`Memory Compression` em 0,9 GB é sintoma de que o Windows já vinha comprimindo páginas —
ou seja, a máquina estava sob pressão **antes** de qualquer teste começar. Foi esse estado,
não a suíte, que disparou o kill da primeira tentativa.

⚠ **Ressalva importante, e ela pesa**: esta rodada **errou no setup de 531 testes**. A
suíte nunca chegou a exercitar o banco de verdade. Então 0,20 GB é **piso, não o custo de
uma rodada saudável**. O custo real só dá para medir depois da T1 — e é exatamente o que o
checkpoint C1 vai revelar. Fechar Chrome e VS Code libera ~4,8 GB e continua sendo a
precaução barata para o C1.

---

## `web` — medido

### `pnpm --filter web typecheck`

✅ **Limpo.** `tsc --noEmit` sem nenhuma saída.

### `pnpm --filter web test -- --run src/features/aira-squad`

```
Test Files  1 failed | 133 passed (134)
     Tests  2 failed | 1714 passed (1716)
  Duration  262.53s
```

As duas falhas são o conjunto de IDs a comparar depois:

| Teste | Causa |
| --- | --- |
| `library/SquadSessionCard.test.tsx > SquadSessionCard > mostra a receita como subtítulo, em forma legível` | `Unable to find an element with the text: Ideation workshop` |
| `library/SquadSessionCard.test.tsx > SquadSessionCard — status em sentence case (R-08) > o subtítulo com a receita continua na tela` | idem |

**São determinísticas, não flakes.** Rodei o arquivo isolado: reproduz igual (2 failed / 23
passed). Isso é melhor que a baseline irmã, que oscilava entre 2 e 4 falhas — aqui o
conjunto de IDs é estável e a comparação do C3 vale de verdade.

**Ficam fora da superfície desta entrega**: `library/SquadSessionCard` é o card de sessão da
biblioteca, não a aba de agentes. Como no `back-rapido`, qualquer falha nova em
`studio/**` ou `components/Agent*` é regressão nossa.

---

## Decisão de 28/09 — portões em quatro checkpoints

Escolhida pelo usuário depois da T0 parcial. Em vez de rodar os cinco portões em cada uma
das 20 tarefas (~20 rodadas do `-m pg`, que passa de 10 min e já derrubou a máquina):

- **portão barato por tarefa** — `ruff check src` no backend, `typecheck` no front, mais o
  arquivo de teste da própria tarefa;
- **portões caros em C1 (pós-T2), C2 (pós-T6), C3 (pós-T13) e C4 (pós-T18)**.

Alternativas recusadas: rodar tudo em toda tarefa (caro demais para esta máquina) e deixar
tudo para o fim (trocaria espera barata por depuração cara — 20 suspeitos em vez de 5).

Registrado em `tasks.md`, seção *Estratégia de portões*.

---

## B-4 — a entrega `studio-metodos-crud` encadeia numa revisão que deixou de existir ⚠

Descoberto na T1, ao procurar quem referencia as revisões apagadas.

A spec `studio-metodos-crud` planeja a migration dela com
`down_revision` = **`f2b8c5a91d47`** — registrado em três lugares:

- `tasks.md:23` e `:149` — "✅ **um head: `f2b8c5a91d47`** — o `down_revision` da T1"
- `tasks.md:181` — "`down_revision` = o head medido na T0 (hoje `f2b8c5a91d47`)"
- `design.md:456` e `baseline.md:69` — idem

**Ainda não foi executada**: não existe migration de `method` em
`alembic/versions/`. Então não há nada quebrado — só um plano que ficou desatualizado.

**O que precisa acontecer**: quando aquela entrega for executada, o `down_revision` dela é
o head corrente (**`e3c6d9a15b28`**), não `f2b8c5a91d47`. E a T0 dela precisa remedir o
head em vez de confiar no valor anotado.

⚠ Ela também cita `e3c6d9a15b28` e `f2b8c5a91d47` como **moldes** de estilo
(`tasks.md:169-170`). O primeiro continua existindo, com outro corpo; o segundo não. O
molde equivalente hoje é `a7c3e9f1b2d4`, que faz `source_path` anulável nas três tabelas.

Não toquei nos documentos daquela entrega — é decisão de quem a conduz.

---

## B-5 — dois testes do `ai_crew` mudaram de resposta no merge, não nesta entrega

Ambos em `tests/test_pg_ai_crew_schema.py`, ambos invisíveis até agora porque os dois heads
derrubavam a suíte inteira no setup.

**`test_o_arquivamento_alcanca_expert_dossier_e_slice_e_mais_ninguem`** afirmava
`{"expert", "dossier", "dossier_slice"}`. `a7c3e9f1b2d4` (que veio no merge `08aa9012`) dá
arquivamento às **quatro** identidades com posse, então a resposta certa é
`{"expert", "method", "dossier", "squad", "dossier_slice"}`. Renomeado para
`test_o_arquivamento_alcanca_as_quatro_identidades_e_a_slice`, com o docstring explicando
que a mudança veio do merge.

**`test_o_downgrade_devolve_o_schema_e_preserva_o_dado`** descia para `d1a4b7e92c05`, que
não existe mais. Alvo novo: **`c9f2a7d31b04`**, que é o que vem antes de `a7c3e9f1b2d4`.
Parar em `a7c3e9f1b2d4` desfaria só a slice e deixaria as colunas de `dossier` de pé —
testaria metade. Descendo até `c9f2a7d31b04`, **todas as asserções originais continuam
válidas** palavra por palavra.

---

## C1 — a primeira medição útil do `back-pg` (pós-T1)

```
59 failed, 482 passed, 1757 deselected, 3 warnings in 991.44s (0:16:31)
```

**Comparação por conjunto de IDs**, contra a lista dos 59 de
`studio-agentes-crud/baseline.md`, pelo procedimento que a entrega irmã prescreve:

```
comm -13 irma.txt agora.txt   → vazio    (nenhuma falha NOVA)
comm -23 irma.txt agora.txt   → vazio    (nenhuma falha sumiu)
```

**Conjuntos idênticos: 59 e 59.** Distribuição igual à da irmã, arquivo por arquivo:

| Arquivo | Irmã (24/09) | Agora (28/09) |
| --- | --- | --- |
| `test_pg_corpus_paridade.py` | 25 | 25 |
| `test_api_flow.py` | 13 | 13 |
| `test_pg_loader.py` | 9 | 9 |
| `test_pg_corpus_ingest.py` | 6 | 6 |
| `test_pg_store_corpus.py` | 3 | 3 |
| `test_create_idempotency.py` | 3 | 3 |

✅ **Zero falha em `test_pg_ai_crew_*`** — é a área que a T1 toca, e ela está verde.

O `passed` subiu de 295 (irmã) para 482 porque o merge `08aa9012` trouxe ~100 testes da v3,
e eles passam. O `deselected` subiu de 1656 para 1757 pelo mesmo motivo.

**Esta é a baseline do `back-pg` daqui em diante** — do C2 ao C4, a comparação é contra
estes 59 IDs.

### A falha que a T1 causou, e que já não existe

A primeira rodada pós-linearização deu **60**. A 60ª era
`test_pg_ai_crew_arquivamento_schema.py::test_downgrade_remove_sem_tocar_linhas`, que usava
`command.downgrade(cfg, "-1")`. Inserir `e3c6d9a15b28` acima de `a7c3e9f1b2d4` fez o `-1`
deixar de significar "desfaz o arquivamento das identidades" e passar a significar "desfaz o
arquivamento da slice" — calado, testando outra coisa.

Corrigido para `command.downgrade(cfg, "c9f2a7d31b04")`, com o porquê no docstring do
próprio teste. É literalmente a lição que o teste vizinho já trazia escrita
(*"Desce para uma revisão NOMEADA, nunca `-1`"*); aqui ela custou uma falha.

---

## C1 — `back-rapido` pós-T1, e uma correção na baseline da T0

```
17 failed, 1741 passed, 540 skipped in 120.35s
```

Contra a T0 (18 / 1740 / 540): **nenhuma falha nova**, e uma sumiu —
`test_stream_protocolo.py::test_unsubscribe_acontece_no_finally`, que a T0 classificou como
"corrida no `finally` do stream". Ela passou desta vez.

⚠ **Isso a promove a FLAKY, e a baseline da T0 precisa ser lida assim**: das 18, **17 são
determinísticas** e 1 oscila. Comparação de conjunto daqui em diante usa as 17; o
`test_unsubscribe_acontece_no_finally` aparecendo ou não é ruído, não sinal.

O `ruff check src` passou — é o que deixa a suíte rodar (`scripts/test.mjs` aborta antes
se o lint reprovar), e os três arquivos de teste que a T1 editou não o quebraram.

---

## C2 — pós T2..T6 (29/09)

| Portão | Resultado |
| --- | --- |
| `back-pg` | ✅ **58 failed + 1 error / 494 passed** — conjunto de IDs **idêntico** aos 59 da C1 |
| `back-rapido` | ✅ **17 failed / 1741 passed / 552 skipped** — conjunto idêntico; +6 skipped são os testes `-m pg` da T5 |
| `ruff check src` | ✅ limpo |

### B-6 — o procedimento de comparação herdado tem um furo 🔴

A entrega irmã prescreve:

```bash
<portão> 2>&1 | grep -E "^FAILED " | sed 's/ - .*//;s/^FAILED //' | sort > novo.txt
comm -13 baseline.txt novo.txt
```

**Ele não enxerga `ERROR`.** E a diferença não é teórica: nesta rodada
`test_pg_loader.py::test_squad_without_quality_gate_defaults_none` passou de `FAILED` para
`ERROR` (o Postgres derrubou a conexão no setup — *"server closed the connection
unexpectedly"*, infraestrutura, não código). Pelo comando herdado a leitura seria
**"uma falha sumiu"**, o que é otimismo: o teste não passou, ele nem rodou.

Pior no sentido inverso: um teste que erra no setup some da contagem de `FAILED`. Foi
exatamente essa cegueira que deixou os **531 erros** do `back-pg` invisíveis até a T0 —
eram todos `ERROR`, nenhum `FAILED`.

**Comando corrigido**, e é o que vale desta entrega em diante:

```bash
<portão> 2>&1 | grep -E "^(FAILED|ERROR) " | sed 's/ - .*//;s/^FAILED //;s/^ERROR //'   | sort -u > novo.txt
comm -13 baseline.txt novo.txt   # NOVAS — precisa estar vazio
comm -23 baseline.txt novo.txt   # sumiram — bônus, não obrigação
```

Com ele, a C2 fecha em 59 e 59, zero dos dois lados.
