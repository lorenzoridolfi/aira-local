# T0 — Baseline dos portões

**Medida em**: 2026-09-24, noite
**Branch**: `feat/squad_studio_crud`
**HEAD**: `407c5858` — *"feat(api-ai-squad): o agente do ai_crew pode ser arquivado"*
**Árvore**: limpa, exceto `README.md` modificado (pré-existente, não desta entrega) e
`.specs/features/studio-dossies-crud/` (documentos — não entra em suíte nenhuma)
**Máquina**: Windows 11, venv em `.venv/Scripts/`, Postgres local `aira-postgres`
(container, `Up 33 hours (healthy)`, porta 5432) — **`-m pg` disponível**

> **Para que serve**: separar falha nova de falha herdada. Os dois portões do backend têm
> baseline VERMELHO e ele é estável.

---

## ⚠ A premissa da T0 mudou entre o planejamento e a medição

Quando o `tasks.md` foi escrito, a T1/T2 da entrega **de agentes** estava na árvore **sem
commit** (`d1a4b7e92c05` não rastreado, `models.py` e `test_pg_ai_crew_schema.py`
modificados). A T0 previa medir "por cima" desse trabalho não commitado e nomear o delta.

**Entre o planejamento e a medição, dois commits entraram:**

```
407c5858 feat(api-ai-squad): o agente do ai_crew pode ser arquivado
9d99eecc docs(specs): spec, design e tarefas do CRUD de agentes do Estúdio
```

**Consequência boa, e ela é material**: o `down_revision = "d1a4b7e92c05"` desta entrega
passa a apontar para uma revisão **commitada**, não para um arquivo não rastreado. O
**R-4** da spec (dois heads no alembic) cai de "risco ativo" para "conferência de rotina".

**Consequência a lembrar**: esta baseline já **inclui** o trabalho de agentes. Comparar com
`studio-agentes-crud/baseline.md` (medido antes dele) mostra o delta daquela entrega, não
desta.

---

## Resumo

| Portão | Resultado | Duração |
|---|---|---|
| `alembic heads` | ✅ **um head**: `d1a4b7e92c05` | — |
| `web typecheck` | ✅ **exit 0**, zero erros | — |
| `back-rapido` | 🔴 **17 failed / 1640 passed / 353 skipped** | 101s |
| `web test` (isolado) | 🔴 **4 failed / 1607 passed (1611)** · 2 arquivos de 127 · 2 timeouts + 2 asserções | 327s |
| `back-pg` | 🔴 **59 failed / 295 passed / 1656 deselected** — conjunto **idêntico** ao da irmã | 506s |

### Delta contra a baseline irmã (medida antes do commit de agentes)

| Portão | Irmã (24/09, antes) | Agora (24/09, depois) | Leitura |
|---|---|---|---|
| `back-rapido` | 17 / 1640 / **348** | 17 / 1640 / **353** | **mesmos 17 IDs**; +5 *skipped* são os testes `-m pg` que `407c5858` acrescentou a `test_pg_ai_crew_schema.py` e que o gate default pula |
| `back-pg` | 59 / **290** / 1656 | 59 / **295** / 1656 | **mesmos 59 IDs** (provado por `comm`); +5 *passed* são os mesmos cinco testes, do outro lado do marcador |
| `web test` | 6 failed, conjunto instável | **4 failed**, conjunto estável em 2 rodadas | oscilação — ver o critério abaixo |
| `web typecheck` | exit 0 | exit 0 | idêntico |

---

## `alembic heads`

```bash
cd apps/api-ai-squad
CREW_DB_SCHEMA=crew AI_CREW_DB_SCHEMA=ai_crew AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m alembic heads
# → d1a4b7e92c05 (head)
```

⚠ **`CREW_DB_SCHEMA` e `AI_CREW_DB_SCHEMA` são obrigatórias para qualquer comando do
alembic**, e não estavam no comando registrado pela entrega irmã. Sem elas as migrations
`a1b2c3d4e5f6` e `707c3224e148` **falham alto no import**, antes de qualquer conexão:

```
RuntimeError: AI_CREW_DB_SCHEMA não definida: esta migration não assume um schema
```

É o comportamento desejado (o banco é compartilhado com `crew`, `ai_squad` e `personas`),
mas custa uma rodada para descobrir. Valores em `.env.example`: `crew` e `ai_crew`.

---

## `back-rapido` — 17 falhas, 3 arquivos

```bash
pnpm --filter api-ai-squad test    # ruff check src + pytest tests -q
# → 17 failed, 1640 passed, 353 skipped, 15 warnings in 101.33s
```

`ruff` passou (a suíte chegou a rodar — ele aborta antes quando reprova).

**Nenhuma toca `ai_crew`, que é a área desta entrega.** O conjunto é **idêntico** ao da
baseline irmã.

### ⚠ O `back-rapido` também oscila — descoberto na T1, não na T0

A baseline (T0) mediu o gate **uma vez** e o conjunto bateu com o da irmã, o que sugeria
estabilidade. Na verificação da T1 apareceu uma **18ª** falha:

```
tests/test_stream_protocolo.py::test_unsubscribe_acontece_no_finally
```

Evidência de que é ruído, não regressão, nesta ordem:

1. roda **isolada** → `12 passed` no arquivo inteiro;
2. a suíte completa rodada **de novo, na mesma árvore, sem editar nada** → a falha
   **sumiu** (17 failed / 1640 passed);
3. a mudança da T1 é migration + duas colunas + testes de schema — não há caminho por onde
   ela alcance o *unsubscribe* de um stream SSE.

**Consequência para as próximas tarefas**: o `back-rapido` **não** é um conjunto fechado de
17. Uma 18ª falha em `test_stream_protocolo.py` é ruído conhecido; qualquer outra, não.
Antes de chamar qualquer falha de "nova", rode o arquivo isolado e a suíte de novo — os
dois passos acima, nesta ordem.

| Arquivo | Falhas |
|---|---|
| `tests/test_llm_usage_triagem.py` | 14 (7 testes × 2 parâmetros `v1`/`v2`) |
| `tests/v2/test_config_ancoras.py` | 2 |
| `tests/test_corpus_load.py` | 1 |

```
tests/test_corpus_load.py::test_source_path_e_relativo_e_aponta_para_arquivo_existente
tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v1]
tests/test_llm_usage_triagem.py::test_catalogo_vazio_e_502_sem_gastar_llm_nem_publicar[v2]
tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v1]
tests/test_llm_usage_triagem.py::test_coleta_desligada_nao_muda_a_resposta[v2]
tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v1]
tests/test_llm_usage_triagem.py::test_correlation_e_proprio_de_cada_chamada[v2]
tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v1]
tests/test_llm_usage_triagem.py::test_o_escopo_vive_na_thread_do_pool[v2]
tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v1]
tests/test_llm_usage_triagem.py::test_provider_fora_e_502_com_mensagem_opaca_e_zero_eventos[v2]
tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v1]
tests/test_llm_usage_triagem.py::test_sub_fora_do_formato_publica_o_evento_sem_autor[v2]
tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v1]
tests/test_llm_usage_triagem.py::test_triagem_publica_um_evento[v2]
tests/v2/test_config_ancoras.py::test_as_ancoras_de_diretorio_resolvem_na_raiz_do_app
tests/v2/test_config_ancoras.py::test_o_timing_grava_em_data_do_app
```

---

## `web test` (isolado em `src/features/aira-squad`)

```bash
pnpm --filter web test -- --run src/features/aira-squad
# → Test Files 2 failed | 125 passed (127)
#        Tests  4 failed | 1607 passed (1611)   em 326.71s
```

**Rodado DUAS vezes, sozinho, sem edição entre as execuções — mesmo resultado nas duas:**
4 falhas, 2 arquivos. Desta vez o conjunto foi **estável**.

**São 2 timeouts + 2 asserções** — não 4 timeouts, como a primeira leitura (por `tail`
truncado) sugeriu.

| # | Teste | Erro |
|---|---|---|
| 1 | `library/SquadSessionCard.test.tsx > mostra a receita como subtítulo, em forma legível` | `TestingLibraryElementError: Unable to find an element with the text: Ideation workshop` |
| 2 | `library/SquadSessionCard.test.tsx > status em sentence case (R-08) > o subtítulo com a receita continua na tela` | idem |
| 3 | `studio/compose/ComposeView.test.tsx > a ficha edita e grava o ponto de vista e o raciocínio do card, só em edição` | timeout 15000ms |
| 4 | `studio/compose/ComposeView.test.tsx > salvar um agente avisa que salvou; cancelar não avisa nada` | timeout 15000ms |

As duas de `SquadSessionCard.test.tsx` **não são timeout e não são de área desta entrega** —
são dívida herdada, já registrada como tal pela entrega irmã. Estão aqui para não serem
confundidas com efeito colateral mais adiante.

### ⚠ O conjunto de IDs deste portão NÃO é estável — só o total é

Herdado e confirmado: a entrega irmã rodou o **mesmo commit duas vezes, sem edição entre
elas**, e obteve 6 falhas em cada execução com **conjuntos diferentes** (uma vez 2
arquivos, outra 3; uma vez só timeout, outra 4 timeouts + 2 asserções).

**Critério de comparação deste portão** (não é `comm` sobre IDs — ele acusaria oscilação
como regressão):

1. o **total** não pode subir de **4**, e
2. nenhuma falha pode estar em arquivo que a entrega tocou **com erro que não seja
   timeout** — timeout é ruído de máquina; asserção é regressão.

### ⚠ Atenção para a T15 e a T16

`ComposeView.test.tsx` é tocado pela **T16**, e é justamente onde a instabilidade se
concentra nas duas medições. Por serem instáveis **antes** da entrega, esses testes **não
servem de prova sozinhos**. A T16 precisa rodar `ComposeView.test.tsx` **isolado e
repetido** para distinguir regressão de oscilação.

`KnowledgeExplorer.test.tsx` (a T15, o arquivo pesado) **não** aparece em nenhuma das
medições — a área central desta entrega está verde e estável.

---

## `back-pg` — 59 falhas, 6 arquivos

```bash
cd apps/api-ai-squad
AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/Scripts/python.exe -m pytest -m pg -q
# → 59 failed, 295 passed, 1656 deselected, 3 warnings in 505.98s (0:08:25)
```

**Conjunto de IDs IDÊNTICO ao da baseline irmã — zero falha nova**, provado por `comm`:

```
comm -13 irma.txt agora.txt   → vazio          (nenhuma falha nova)
comm -23 irma.txt agora.txt   → os 17 do back-rapido, que não participam do -m pg
```

| Arquivo | Falhas |
|---|---|
| `tests/test_pg_corpus_paridade.py` | 25 (5 testes × 5 squads — corpus de julho cravado em contador) |
| `tests/test_api_flow.py` | 13 |
| `tests/test_pg_loader.py` | 9 |
| `tests/test_pg_corpus_ingest.py` | 6 |
| `tests/test_pg_store_corpus.py` | 3 |
| `tests/test_create_idempotency.py` | 3 |

✅ **Nenhum arquivo `test_pg_ai_crew_*` falha.** É exatamente a área que esta entrega toca
(T1 a T5 e T7 a T9), e ela está **verde**.

✅ **+5 `passed` (290 → 295)**: são os cinco testes que `407c5858` acrescentou a
`test_pg_ai_crew_schema.py`, e eles **passam**. Casa com os +5 `skipped` do `back-rapido`,
que é o mesmo conjunto visto do outro lado do marcador `pg`.

A lista completa dos 59 IDs, no formato de comparação, está em
`studio-agentes-crud/baseline.md` — não a duplico aqui de propósito: duas cópias do mesmo
conjunto divergem na primeira atualização.

---

## Como comparar ao fim da entrega

```bash
# back-rapido e back-pg: comparação por CONJUNTO DE IDs
<comando do portão> 2>&1 | grep -E "^FAILED " | sed 's/ - .*//;s/^FAILED //' | sort > novo.txt
comm -13 baseline.txt novo.txt   # falhas NOVAS — precisa estar VAZIO
comm -23 baseline.txt novo.txt   # falhas que sumiram — bônus, não obrigação

# web test: NÃO use comm. Use o critério de duas regras acima.
```

---

## Armadilhas confirmadas nesta medição

1. **`CREW_DB_SCHEMA` e `AI_CREW_DB_SCHEMA` são obrigatórias no alembic** — descoberta
   nesta rodada, não estava no registro da entrega irmã. Ver acima.
2. **`AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` zerados não são opcionais no `-m pg`** — a
   precedência é `init > AwsSecretSource > TestDbUrlSource > env > .env`, e com o ponteiro
   ativo o Alembic aplica no banco de **desenvolvimento** (`aira_app`). Aconteceu na T2 da
   entrega irmã.
3. **Nunca medir dois portões pesados ao mesmo tempo** — a primeira medição de `web test`
   da irmã rodou junto com o `-m pg` e deu 6 falhas, **todas** timeout.
4. **No Windows o interpretador é `.venv/Scripts/python.exe -m pytest`.**
