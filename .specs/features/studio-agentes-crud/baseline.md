# T0 — Baseline dos portões

**Medida em**: 2026-09-24
**Branch**: `feat/squad_studio_crud`
**Árvore**: limpa, exceto `README.md` modificado (pré-existente, não desta entrega) e
`.specs/features/studio-agentes-crud/` (documentos — não entra em suíte nenhuma)
**Máquina**: Windows 11, venv em `.venv/Scripts/`, Postgres local em `aira-postgres`
(container, porta 5432) — **`-m pg` está disponível**

> **Para que serve**: separar falha nova de falha herdada. Os dois portões do backend têm
> baseline VERMELHO e ele é estável. A comparação ao fim da entrega é por **conjunto de
> IDs**, nunca por total.

---

## Resumo

| Portão | Comando | Resultado | Duração |
|---|---|---|---|
| `web typecheck` | `pnpm --filter web typecheck` | ✅ **exit 0**, zero erros | — |
| `back-rapido` | `.venv/Scripts/python.exe -m pytest tests -q` | 🔴 **17 failed / 1640 passed / 348 skipped** | 112s |
| `back-pg` | `AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… -m pytest -m pg -q` | 🔴 **59 failed / 290 passed / 1656 deselected** | 893s |
| `web test` (isolado) | `pnpm --filter web test -- --run src/features/aira-squad` | *(preenchido abaixo)* | — |

### ⚠ O `TESTING.md` está desatualizado para o `back-rapido`

`.specs/codebase/TESTING.md` registra **"2 failed / 1366 passed / 275 skipped"**, medido em
2026-09-01. O medido hoje é **17 failed / 1640 passed / 348 skipped** — ~280 testes a mais e
15 falhas a mais. As 59 do `-m pg`, essas sim, batem exatamente com o documento.

O próprio `TESTING.md` manda confiar na medição (*"Se um número aqui divergir do que você
medir, confie na medição e **atualize esta tabela**"*). **Pendência**: atualizar a linha do
`api-ai-squad` lá, em entrega própria — mexer nela agora misturaria assuntos.

### ⚠ Carga concorrente invalida a medição do `web`

A primeira execução do `web test` rodou **em paralelo** com o `-m pg` e fechou com 6 falhas,
**todas** `Test timed out in 15000ms`. Rodada sozinha, ver abaixo. Registrado porque é a
armadilha que o `TESTING.md` já descreve para o `api-app` e que vale igual aqui: **nunca
medir dois portões pesados ao mesmo tempo**.

---

## `back-rapido` — 17 falhas, 3 arquivos

Nenhuma toca `ai_crew`, que é a área desta entrega.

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

## `back-pg` — 59 falhas, 6 arquivos

**Nenhum arquivo `test_pg_ai_crew_*` falha.** Os nove — `_schema`, `_ingest`, `_posse`,
`_publish`, `_scoping`, `_inversa`, `_gravar_squad` e vizinhos — passam inteiros. É
exatamente a área que a entrega toca, e ela está verde.

| Arquivo | Falhas |
|---|---|
| `tests/test_pg_corpus_paridade.py` | 25 (5 testes × 5 squads — corpus de julho cravado em contador) |
| `tests/test_api_flow.py` | 13 |
| `tests/test_pg_loader.py` | 9 |
| `tests/test_pg_corpus_ingest.py` | 6 |
| `tests/test_pg_store_corpus.py` | 3 |
| `tests/test_create_idempotency.py` | 3 |

<details>
<summary>Lista completa dos 59 IDs</summary>

```
tests/test_api_flow.py::test_approve_requires_awaiting
tests/test_api_flow.py::test_async_session_flow_and_sse
tests/test_api_flow.py::test_chat_about_session
tests/test_api_flow.py::test_create_session_429_when_full
tests/test_api_flow.py::test_create_threads_run_mode_to_runner
tests/test_api_flow.py::test_gate_event_published_to_stream
tests/test_api_flow.py::test_hitl_two_gates_flow
tests/test_api_flow.py::test_live_switch_auto_to_manual_pauses_next_gate
tests/test_api_flow.py::test_live_switch_manual_to_auto_runs_through
tests/test_api_flow.py::test_patch_hitl_toggles_mode
tests/test_api_flow.py::test_rename_and_delete_session
tests/test_api_flow.py::test_sessions_list_shape
tests/test_api_flow.py::test_v3_quality_gate_verdict_in_api_payload
tests/test_create_idempotency.py::test_same_client_key_reuses_alive_session
tests/test_create_idempotency.py::test_same_key_after_done_creates_new_session
tests/test_create_idempotency.py::test_without_client_key_behavior_unchanged
tests/test_pg_corpus_ingest.py::test_arquivo_removido_da_fonte_some_do_banco
tests/test_pg_corpus_ingest.py::test_auditoria_registra_execucao_bem_sucedida
tests/test_pg_corpus_ingest.py::test_cli_completa_e_idempotente
tests/test_pg_corpus_ingest.py::test_mudanca_em_um_arquivo_atualiza_so_aquela_linha
tests/test_pg_corpus_ingest.py::test_plano_contra_banco_vazio_insere_o_corpus_inteiro
tests/test_pg_corpus_ingest.py::test_primeira_ingestao_popula_o_corpus_inteiro
tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-pensadores]
tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[comite-de-crise-risco]
tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[innovation-crew-v3]
tests/test_pg_corpus_paridade.py::test_dossies_identicos_nas_duas_origens[squad-inteligencia-estrategica-claro]
tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-comportamento-do-consumidor]
tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-pensadores]
tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[comite-de-crise-risco]
tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[innovation-crew-v3]
tests/test_pg_corpus_paridade.py::test_nenhuma_origem_carrega_identificador_de_llm[squad-inteligencia-estrategica-claro]
tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-pensadores]
tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[comite-de-crise-risco]
tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[innovation-crew-v3]
tests/test_pg_corpus_paridade.py::test_o_bundle_inteiro_e_identico_nas_duas_origens[squad-inteligencia-estrategica-claro]
tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-pensadores]
tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[comite-de-crise-risco]
tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[innovation-crew-v3]
tests/test_pg_corpus_paridade.py::test_o_readout_do_bundle_e_identico_nas_duas_origens[squad-inteligencia-estrategica-claro]
tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-comportamento-do-consumidor]
tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-pensadores]
tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[comite-de-crise-risco]
tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[innovation-crew-v3]
tests/test_pg_corpus_paridade.py::test_rubricas_identicas_nas_duas_origens[squad-inteligencia-estrategica-claro]
tests/test_pg_loader.py::test_o_agente_avaliador_mantem_arquetipo_e_persona
tests/test_pg_loader.py::test_o_bundle_traz_receita_agentes_e_manifesto_de_uma_vez
tests/test_pg_loader.py::test_o_synthesizer_do_manifesto_entra_no_bundle
tests/test_pg_loader.py::test_o_template_do_readout_vem_no_bundle
tests/test_pg_loader.py::test_recipe_declares_gates
tests/test_pg_loader.py::test_squad_without_quality_gate_defaults_none
tests/test_pg_loader.py::test_uma_run_nova_nao_consulta_sessao
tests/test_pg_loader.py::test_v3_recipe_has_gates_and_hardened_tasks
tests/test_pg_loader.py::test_v3_squad_enables_quality_gate_e_carrega_a_rubrica
tests/test_pg_store_corpus.py::test_manifesto_com_papel_repetido_mantem_todas_as_ocorrencias
tests/test_pg_store_corpus.py::test_manifesto_preserva_a_ordem_dos_membros
tests/test_pg_store_corpus.py::test_time_sem_quality_gate_fica_none
```
</details>

---

## `web test` (isolado em `src/features/aira-squad`)

**6 failed / 1605 passed (1611) · 3 arquivos de 127 · 407s**

⚠ **O CONJUNTO DE IDs NÃO É ESTÁVEL — só o total é.** Duas execuções do MESMO commit, sem
edição nenhuma entre elas, deram 6 falhas cada uma e **conjuntos diferentes**:

| Execução | Contexto | Falhas |
|---|---|---|
| 1ª | sob carga (`-m pg` em paralelo) | 6, em **2** arquivos — todas `Test timed out in 15000ms` |
| 2ª | sozinha | 6, em **3** arquivos — 4 timeouts + 2 de asserção |

Isto confirma o Risco R-5 da spec e **obriga a mudar o critério de comparação neste
portão**: `comm` sobre IDs acusaria "falha nova" que é só oscilação. O critério aqui é:

1. o **total** não pode subir de 6, e
2. nenhuma falha pode estar em arquivo que a entrega tocou **com erro que não seja
   timeout** — timeout é ruído da máquina; asserção é regressão.

### Os 6 da execução sozinha

| # | Teste | Erro |
|---|---|---|
| 1 | `library/SquadSessionCard.test.tsx > mostra a receita como subtítulo, em forma legível` | `TestingLibraryElementError: Unable to find an element with the text: Ideation workshop` |
| 2 | `library/SquadSessionCard.test.tsx > status em sentence case (R-08) > o subtítulo com a receita continua na tela` | idem |
| 3 | `studio/compose/ComposeView.test.tsx > adicionar fase pede só o nome e abre a fase nova na fila` | timeout 15000ms |
| 4 | `studio/compose/ComposeView.test.tsx > a ficha edita e grava o ponto de vista e o raciocínio do card, só em edição` | timeout 15000ms |
| 5 | `studio/plan/PlanContent.test.tsx > a decisão escreve o elo e o texto que o motor lê` | timeout 15000ms |
| 6 | `studio/plan/PlanContent.test.tsx > o bloco 1 edita o contexto, com a dica de quem lê, e não pede a descrição` | `AssertionError: expected false to be true` (`PlanContent.test.tsx:351`) |

⚠ **Atenção para a entrega**: `ComposeView.test.tsx` é tocado pela **T13**, e na 1ª execução
ele acusou justamente os três testes de agente (`salvar um agente avisa que salvou`, `o
avatar escolhido na biblioteca sobrevive ao Salvar`, `a ficha edita e grava o ponto de
vista`). São os testes que a T13 vai reescrever de qualquer forma — mas, por serem
instáveis **antes** da entrega, não servirão de prova sozinhos. A T13 precisa rodar
`ComposeView.test.tsx` **isolado e repetido** para distinguir regressão de oscilação.

As duas falhas de `SquadSessionCard.test.tsx` não são timeout e não são de área desta
entrega — são dívida herdada, registradas aqui para não serem confundidas com efeito
colateral mais adiante.

---

## Como comparar ao fim da entrega

```bash
# gerar a lista nova no mesmo formato e comparar
<comando do portão> | grep -E "^FAILED " | sed 's/ - .*//;s/^FAILED //' | sort > novo.txt
comm -13 baseline.txt novo.txt   # falhas NOVAS — é isto que precisa estar vazio
comm -23 baseline.txt novo.txt   # falhas que sumiram — bônus, não obrigação
```

---

## Armadilha encontrada na T2 — o secret vence `AI_SQUAD_TEST_DB`

A precedência de fontes do `Settings` é
`init > AwsSecretSource > TestDbUrlSource > env(filtrado) > .env(filtrado)`
(`config.settings_customise_sources`). O `ExcludeFieldsSource` tira `database_url` das
fontes de env e `.env`, então quem a fornece é o secret **ou** `AI_SQUAD_TEST_DB` — nessa
ordem.

Consequência: rodar Alembic **com o ponteiro do secret ativo** faz `alembic/env.py`
(`settings.sync_database_url`) resolver para a `DATABASE_URL` do secret do LocalStack, que
aponta para o banco de DESENVOLVIMENTO `aira_app` — não para o descartável. Foi o que
aconteceu aqui ao rodar a prova de `downgrade` sem `AWS_SECRET_ARN= AWS_SECRET_NAME=`:
a migration `d1a4b7e92c05` foi aplicada em `aira_app`.

**Efeito real**: nenhum dado perdido — `ai_crew.expert` no `aira_app` tem 0 linhas, e a
migration é DDL aditiva. O banco ficou em `d1a4b7e92c05`.

**Para reverter, se quiser o estado anterior**:

```bash
cd apps/api-ai-squad
AWS_SECRET_ARN=<ponteiro do localstack> .venv/Scripts/python.exe -m alembic downgrade -1
```

O `conftest.py` já documenta a regra (*"o secret vence `AI_SQUAD_TEST_DB` na precedência,
por isso o ponteiro tem de estar zerado"*). Passou batido por ter sido usada para
contornar um `ConfigError` — que tinha outra causa (`_inject_secret_env` é no-op só quando
`pytest` está em `sys.modules`).

## Prova da T2 — `downgrade` e upgrade sobre banco populado

O `prepared_db` só cobre "banco vazio → `upgrade head`". O resto foi provado por script
(`scratchpad/prova_migration.py`), contra `aira_ai_squad_test`:

```
1. upgrade head em banco vazio: OK
2. expert 1 gravado, versao 1 publicada, expert arquivado: OK
3. downgrade -1: colunas e indice sumiram, linha e versao intactas: OK
4. upgrade head sobre banco POPULADO: colunas de volta, dado intacto: OK
```
