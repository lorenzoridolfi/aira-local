# Retomar sessão interrompida na v2 (`POST /squad/v2/sessions/{sid}/rerun`)

**Serviços:** `apps/api-ai-squad` (v2) + `apps/web`
**Data:** 2026-08-19
**Status:** ✅ implementada e verificada (2026-08-19) — ver §7
**Depende de:** `squad-v2-cancelar-sessao` (o `interrupted` que esta feature consome)

---

## 1. Problema

"Rodar novamente" recria a sessão **do zero**: novo id, todas as fases outra vez, do
começo. Para uma sessão interrompida isso joga fora exatamente o trabalho que o
cancelamento se deu ao trabalho de preservar — as fases já concluídas ficam persistidas e
são ignoradas na reexecução. O usuário paga de novo por chamadas de LLM que já pagou, e o
histórico ganha um segundo card para o mesmo desafio.

O que se quer: **o entregável nasce em cima da sessão que parou**, na mesma sessão, com o
motor rodando só o que falta.

## 2. Estado atual (verificado no código)

| Peça | Existe? | Onde |
|---|---|---|
| Runner resumível (`done_artifacts` semeia e pula as fases feitas) | ✅ | `v2/engine/runner.py:1147,1187-1199` |
| `prior` reconstruído das fases feitas | ✅ | `runner._prior_das_feitas` |
| Artefatos persistidos fase a fase | ✅ | `_run_session_v2.on_phase` |
| Leitura dos artefatos por sessão | ✅ | `store.get_session()` → `SessionResult.artifacts` |
| `set_status(sid, "running")` limpa o `error` | ✅ | `store.py:174-177` (`error=None`) |
| **Worker passa `done_artifacts`** | ❌ | `_run_session_v2` chama `run()` sem o argumento |
| **Rota de retomada** | ❌ | — |
| **Conversão banco → artefato da v2** | ❌ | só existe a ida (`_para_v1`) |
| **Plano marca as fases já feitas** | ❌ | `_montar_plano` nasce tudo `pending` |
| **Front chama retomada** | ❌ | `rerun` cria sessão nova |

O motor já sabe retomar. O que falta é o caminho até ele.

## 3. A perda de campos na ida ao banco (decisão de desenho)

`_para_v1` descarta dois campos do artefato da v2 — não há coluna para eles (RN-5 da spec
`squad-endpoints-v2`, que decidiu não fazer DDL):

- `contributions` — contribuições cruas por agente.
- `artifact` — o **nome do trilho** da fase (ex.: `04-refinamento`).

**`artifact` importa e não pode ser perdido na volta.** `_corpus_do_grounding`
(`runner.py:779`) monta os cabeçalhos do corpus com `a.artifact or a.phase_id`, e o
comentário local registra por quê: a rubrica `readout-workshop` cobra "cada afirmação-chave
tem origem num artefato `NN-*.md` da sessão"; sem o nome do trilho o juiz responde "Não
avaliado", **que conta como reprovação**. Retomar cru do banco faria as fases antigas
voltarem com `artifact=""` e o entregável nasceria degradado — pela retomada, não pelo
conteúdo.

**Solução sem DDL:** `artifact` é dado da RECEITA, não da execução. `recipe.phases[].artifact`
casa com o artefato por `phase_id`, de forma determinística. A conversão de volta o
reconstrói da receita. `contributions` continua perdido — ele não entra no entregável, só
no rastro de auditoria daquela execução, e nada o lê na retomada.

## 4. Requisitos

### Funcionais

| ID | Requisito |
|---|---|
| **RF-1** | `POST /squad/v2/sessions/{sid}/rerun` retoma a sessão **no mesmo id** e responde `200 {"session_id", "status": "running", "resumed_from_phases": N}`. |
| **RF-2** | Vale para `interrupted` **e** `error` (decisão do usuário, 19/08). Qualquer outro status → `409`. |
| **RF-3** | `404` fora do tenant — mesma razão do `cancel`/`approve`: sessão de outro balde é indistinguível de inexistente. |
| **RF-4** | `429` quando o teto de sessões simultâneas está cheio, com a mesma mensagem do `POST /sessions`. |
| **RF-5** | O worker aceita `done_artifacts` e os repassa a `runner.run()`. |
| **RF-6** | A conversão banco → artefato da v2 reconstrói `artifact` a partir da receita, por `phase_id`. |
| **RF-7** | O plano publicado no SSE nasce com as fases já concluídas em `done` e a primeira pendente em `running`. |
| **RF-8** | O front chama a retomada e abre a sessão **existente**; nenhum card novo aparece na lista. |

### Regras de negócio

| ID | Regra |
|---|---|
| **RN-1** | Os artefatos persistidos NÃO são apagados nem regravados: o runner os semeia via `done_artifacts` e o `on_phase` só grava as fases novas. |
| **RN-2** | Sem DDL. Nenhuma coluna nova (RN-5 da spec da v2 segue valendo). |
| **RN-3** | Sessão sem nenhuma fase concluída retoma igual — é uma execução do zero na mesma sessão, não um erro. |
| **RN-4** | Autônoma, como toda sessão da v2: `gate_pause=None`. |
| **RN-5** | O cancelamento vale na sessão retomada: `should_cancel` é religado, e `cancel.clear()` no `finally` continua valendo. |

## 5. Tasks

| # | Task | Onde | Depende |
|---|---|---|---|
| T1 | `_para_v2(artefato_v1, trilhos)` — conversão de volta, com `artifact` reconstruído | `v2/routes/sessions.py` | — |
| T2 | `_montar_plano(sid, slug, done_ids)` — fases feitas nascem `done` | `v2/routes/sessions.py` | — |
| T3 | `_run_session_v2(..., done_artifacts)` repassa ao runner | `v2/routes/sessions.py` | T1, T2 |
| T4 | Rota `POST /sessions/{sid}/rerun` | `v2/routes/sessions.py` | T3 |
| T5 | Testes de backend | `tests/v2/` | T4 |
| T6 | `rerunSquadSession()` no cliente | `web/…/lib/squad-engine.ts` | T4 |
| T7 | Card usa a retomada e abre a sessão existente | `web/…/library/SquadSessionsActivity.tsx` | T6 |
| T8 | Testes de front | `web/…/library/` | T7 |

## 6. Critérios de aceite

Cada um verificado por **mutação** — reverter o comportamento tem de derrubar o teste que
o nomeia.

| ID | Critério | Prova |
|---|---|---|
Todos em `tests/v2/test_retomar_sessao.py`, salvo onde indicado.

| ID | Critério | Teste que prova |
|---|---|---|
| **CA-1** | As fases do banco chegam ao worker como `done_artifacts` (é o que faz o runner pulá-las) | `test_rerun_entrega_ao_worker_as_fases_ja_concluidas` |
| **CA-2** | O trilho volta reconstruído da receita, não vazio | `test_para_v2_reconstroi_o_trilho_a_partir_da_receita` · `test_ida_e_volta_preserva_os_oito_campos_que_o_banco_guarda` |
| **CA-3** | Mesma sessão, mesmo id, com a contagem do que foi retomado | `test_rerun_roda_na_mesma_sessao_e_relata_de_quantas_fases_retomou` |
| **CA-4** | `error` também retoma, e o motivo do erro é limpo | `test_rerun_aceita_interrompida_e_com_erro` · `test_rerun_limpa_o_motivo_do_erro_ao_voltar_a_rodar` |
| **CA-5** | `done`/`running`/`awaiting` → 409, sem efeito colateral | `test_rerun_409_quando_o_status_nao_permite` |
| **CA-6** | Fora do tenant → 404, indistinguível de inexistente | `test_rerun_404_sessao_inexistente_ou_de_outro_tenant` |
| **CA-7** | O plano nasce com as feitas em `done`; sem retomada segue tudo `pending` | `test_plano_da_retomada_marca_as_fases_ja_feitas_como_done` · `test_plano_sem_retomada_continua_todo_pendente` |
| **CA-8** | O front retoma e NÃO cria sessão nova; abre o id existente | `SquadSessionsActivity.rerun.test.tsx` → "NÃO cria sessão nova" · "abre a sessão RETOMADA, não uma nova" |
| **CA-9** | A rota do front é a da v2 e não manda o time no corpo | `squad-engine.rotas.test.ts` → "retoma em /squad/v2/sessions/{id}/rerun" |

## 7. Verificação (2026-08-19)

**Mutação: 10 mutantes, 10 mortos.** Backend (6): worker sem `done_artifacts`; trilho não
reconstruído; sem o 409 de status; só `interrupted` (recusando `error`); sem `cancel.clear`;
plano ignorando `done_ids`. Front (4): voltar a criar sessão; navegar para outro id; rota do
rerun sem versão; rerun sem token/tenant.

**Suítes.** api-ai-squad: gate default **1326 passed**, 233 skipped (era 1309 antes desta
feature); `-m pg` com 59 falhas, o baseline conhecido (`test_pg_loader`/`test_pg_store_corpus`,
corpus de julho) — inalterado. Web: `tsc` **0 erros**, suíte `aira-squad` **770/771**, com a
única falha (`CanvasHeader.test.tsx`) já reproduzida em worktree limpo no HEAD.

**Um achado dos testes, não do produto.** O `_session_gate` é um `BoundedSemaphore` global do
processo, e cada retomada aceita consome uma vaga que só o `finally` do worker devolve. Com a
thread dublê, o quinto caso do arquivo passou a receber 429 — três testes falharam, nenhum
pelo motivo que investigava, e o sintoma migrava com a ordem de coleta. A fixture passou a
devolver por contagem no teardown.

**Fora de escopo, deliberado.** `contributions` (contribuições cruas por agente) não volta na
retomada: não há coluna, nada o lê no `prior` nem no entregável, e é o rastro de auditoria
*daquela execução* que se perde — declarado no teste de ida e volta em vez de descoberto
depois. O `readout`/`deliverable` antigos não são apagados na retomada; são sobrescritos ao
final, quando o novo sai.
