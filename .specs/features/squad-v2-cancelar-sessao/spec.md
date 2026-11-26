# Cancelar sessão em execução na v2 (`POST /squad/v2/sessions/{sid}/cancel`)

**Serviço:** `apps/api-ai-squad`
**Escopo:** backend, motor v2 (`src/v2/`) apenas
**Referência:** `aira-demo-febraban/backend` — `engine/cancel.py`, `routes/sessions.py`, `tests/test_cancel_session.py`
**Data:** 2026-08-18
**Status:** ✅ implementada e verificada (2026-08-18) — ver §8

---

## 1. Problema

Uma sessão da v2 disparada por engano (desafio errado, time errado, custo alto) **não tem
como ser parada**. O usuário fecha a aba e a thread segue queimando chamadas de LLM até o
fim da receita, segurando uma das `CREW_MAX_CONCURRENT_SESSIONS` vagas do processo. A única
saída hoje é esperar ou reiniciar o serviço — e reiniciar mata **todas** as sessões, não a
que se quer parar.

O `aira-demo-febraban` resolve isso com cancelamento **cooperativo**. E metade dessa
solução **já está portada** no api-ai-squad, mas desligada.

## 2. Estado atual (verificado no código)

| Peça | v2 do api-ai-squad | Demo |
|---|---|---|
| `engine/cancel.py` (registro em memória + `SessionCancelled`) | ✅ `src/v2/engine/cancel.py` — idêntico, byte a byte | ✅ |
| `runner._raise_if_cancelled()` | ✅ `src/v2/engine/runner.py:1976` | ✅ |
| Checkpoint entre fases | ✅ `runner.py:1200` (dentro do laço de `recipe.phases`) | ✅ |
| Checkpoint por membro | ✅ `runner.py:2299` (1ª linha de `_uma_lente`) | ✅ |
| `run(should_cancel=...)` no runner | ✅ `runner.py:1147` | ✅ |
| **Worker passa `should_cancel`** | ❌ `v2/routes/sessions.py` não passa | ✅ |
| **`except SessionCancelled` no worker** | ❌ | ✅ |
| **Endpoint `POST .../cancel`** | ❌ | ✅ |
| **`cancel.clear()` no `finally`** | ❌ | ✅ |
| Stream encerra em `interrupted` | ❌ só `("done", "error")` | ✅ |

Ou seja: `src/v2/engine/cancel.py` é **código morto hoje** — `should_cancel` chega `None` ao
runner, então `_raise_if_cancelled()` nunca dispara. O trabalho aqui é ligar o que já existe,
não reimplementar.

**Fora de escopo (decidido com o usuário):**
- A **v1** (`src/routes/sessions.py` + `src/engine/runner.py`) não recebe cancelamento. Ela
  não tem `cancel.py` nem checkpoints, e nenhum cliente do produto cria sessão por ela hoje
  (`SQUAD_RUN_BASE = '/squad/v2'` em `apps/web/src/lib/env.ts:53`).
- O **front** (`apps/web`) não ganha botão. O endpoint fica pronto e testado, sem chamador.

## 3. Requisitos

### Funcionais

| ID | Requisito |
|---|---|
| **RF-1** | `POST /squad/v2/sessions/{sid}/cancel` marca a sessão para parar e responde `200 {"session_id": sid, "status": "cancelling"}`. |
| **RF-2** | O worker da v2 passa `should_cancel=lambda: cancel.is_requested(sid)` ao `runner.run()`. |
| **RF-3** | O worker trata `cancel.SessionCancelled` **antes** do `except ProviderUnavailable` e do `except Exception`: persiste `status="interrupted"` com o motivo `"sessão interrompida pelo usuário"` e publica `ended {"status": "interrupted"}`. |
| **RF-4** | O `finally` do worker chama `cancel.clear(sid)` — sempre, em qualquer desfecho. |
| **RF-5** | O gerador SSE da v2 encerra também em `interrupted`, nos **dois** pontos de saída: o catch-up (`v2/routes/sessions.py:475`) e o watchdog do laço ao vivo (`:431`). |

### Regras de negócio

| ID | Regra |
|---|---|
| **RN-1** | **Cooperativo, nunca forçado.** A rota só MARCA. A thread do runner é daemon; matá-la de fora exigiria derrubar o processo, e junto as OUTRAS sessões. A parada acontece no próximo checkpoint — entre fases ou antes do próximo membro —, tipicamente em segundos. |
| **RN-2** | **404 fora do tenant.** A rota resolve tenant por `Depends(get_resolved_tenant_id)` e lê com `await store.get_session(sid, tenant_id)`; `None` → `404 "sessão não encontrada"` (a MESMA string do resto do serviço — é contrato com o front, que compara texto). Sessão de outro tenant é indistinguível de inexistente, como no `approve` e no `hitl`. |
| **RN-3** | **409 se não está rodando.** `status != "running"` → `409 "sessão não está em execução"`. Cancelar o que já terminou não é no-op silencioso: o cliente precisa saber que não houve efeito. |
| **RN-4** | **Idempotente enquanto roda.** Dois POSTs seguidos numa sessão `running` devolvem 200 os dois (`cancel.request` é `set.add`). |
| **RN-5** | **`interrupted` não é erro.** As fases já concluídas seguem persistidas (gravadas por `on_phase` à medida que saem). **Não há entregável** — ele só é construído ao concluir a receita inteira. |
| **RN-6** | **Estado em memória, de propósito.** Nada de coluna nova, nada de DDL — a v2 mantém "Zero DDL" (spec `squad-endpoints-v2`, RN-5). Uma sessão não sobrevive ao restart do processo (a thread morre junto), então persistir a marca não compraria nada: `store.reconcile_interrupted()` já cuida das órfãs no boot. |
| **RN-7** | **Quinta rota versionada.** O módulo diz "TRÊS rotas, e só três"; a quarta (`GET /squad/v2/knowledge/...`) já entrou por spec própria. Esta é a quinta, e o docstring do módulo **e** o `ROTAS_V2` de `tests/v2/test_boot.py` têm de registrar isso — aquele teste é o contrato e falha primeiro, que é o comportamento desejado. |
| **RN-8** | **A vaga volta.** O `_session_gate.release()` já está no `finally` e vale para o cancelamento sem alteração — é metade do valor da feature (liberar a vaga presa). |

### Não-requisitos (deliberados)

- **Não** persistir a marca de cancelamento (RN-6).
- **Não** mexer em `store.reconcile_interrupted()`, que hoje marca as órfãs do boot como
  `"error"` e não `"interrupted"`. Mudar isso alteraria o comportamento da v1 sem ganho: o
  front dá `canRerun` aos dois estados (`SquadSessionsActivity.tsx:549`).
- **Não** adicionar `"cancelling"` ao tipo `SquadStatus` do front — é estado de resposta da
  rota, nunca persistido no banco.
- **Não** cancelar uma sessão `awaiting`: a v2 roda autônoma (`gate_pause=None`) e nunca
  chega nesse estado.

## 4. Riscos e detalhes que o código impõe

1. **`interrupted` no SSE (RF-5) não é cosmético.** Sem ele, um cliente que abra o stream de
   uma sessão já cancelada cai no `_ao_vivo`, o watchdog nunca reconhece o estado terminal e
   ele fica em `: keepalive` **para sempre**. O evento `ended` publicado pelo worker só
   alcança quem já estava conectado.
2. **O front já sabe exibir `interrupted`.** `SquadStatus` em
   `apps/web/src/features/aira-squad/lib/squad-engine.ts:839` inclui o estado, e o card da
   biblioteca renderiza com botão de reexecutar. Nenhuma regressão de UI.
3. **`find_alive_by_client_key` filtra `("running", "awaiting")`** — uma sessão cancelada
   não é reaproveitada pela idempotência de `client_key`. Correto: reenviar o mesmo desafio
   depois de cancelar deve criar sessão nova.
4. **Corrida aceita (mesma do demo):** se o POST chegar entre o `set_status("done")` e o
   `finally`, a marca entra depois do `clear` e fica órfã no set. É um `str` de 12 chars por
   ocorrência, e a janela é de milissegundos. Não vale máquina de estado para isso.
5. **`SessionCancelled` propaga pelo `ThreadPoolExecutor`.** `_uma_lente` chama
   `_raise_if_cancelled()` como **primeira** instrução, antes de qualquer `try`, e o
   `list(ex.map(...))` do `_spawn` relança na thread do worker. Verificado: nem `_run_phase`
   nem `_executa_fase` têm `except Exception` que engoliria a exceção no caminho.
6. **Exposição.** `/squad/*` é publicado pelo ALB por uma regra de prioridade 10 que desvia
   do gateway, então esta rota nasce alcançável sem JWT como todas as outras do serviço
   (`project_squad_alb_bypassa_gateway_sem_auth`). Não é regressão introduzida aqui e não é
   consertada aqui; o atenuante é que cancelar exige **saber o `sid`** (uuid4 truncado em 12
   hex) e o `get_resolved_tenant_id` continua sendo a barreira lógica.

## 5. Arquivos

| Arquivo | Mudança |
|---|---|
| `src/v2/routes/sessions.py` | Import de `cancel`; `should_cancel` no `run()`; `except SessionCancelled`; `cancel.clear()` no `finally`; `interrupted` nos 2 checks de status do SSE; novo endpoint; docstring do módulo (RN-7). |
| `tests/v2/test_boot.py` | +1 linha em `ROTAS_V2`, com a referência a esta spec ao lado. |
| `tests/v2/test_cancelar_sessao.py` | **Novo** — 20 testes. |
| `tests/v2/test_v2_tenant.py` | +1 caso na enumeração de rotas que exigem identidade (RN-2). |
| `src/v2/engine/cancel.py` | **Nenhuma** — já está portado e correto. |
| `src/v2/engine/runner.py` | **Nenhuma** — checkpoints e parâmetro já existem. |

Nenhuma migration. Nenhuma env nova. Nenhuma mudança no gateway (só o `/stream` é
`isPublicPath`; o cancel vai por `fetch` com Bearer, como o `ticket`).

## 6. Critérios de aceite

Todos verificáveis por teste nomeado em `tests/v2/test_cancelar_sessao.py`, salvo indicação.

| ID | Critério | Prova |
|---|---|---|
| **CA-1** | O worker passa um `should_cancel` **callable** que reflete o registro do `sid`. | `test_o_worker_passa_should_cancel_do_sid` — runner-espião (padrão de `test_sem_gate.py`); avalia o callable com e sem `cancel.request(sid)`. |
| **CA-2** | Cancelamento de uma sessão isola-se por `sid`. | `test_marca_de_uma_sessao_nao_afeta_outra` |
| **CA-3** | O runner para **no meio da fase**, não no fim dela. | `test_runner_para_antes_do_proximo_membro` — provider stub contador, `should_cancel` verdadeiro a partir da 2ª chamada; asserta menos chamadas do que a receita inteira consome. |
| **CA-4** | Sessão inexistente (ou de outro tenant) → **404** com a string `"sessão não encontrada"`. | `test_cancel_404_sessao_inexistente` |
| **CA-5** | Sessão `done`/`error` → **409**. | `test_cancel_409_sessao_nao_esta_rodando` |
| **CA-6** | Sessão `running` → **200** com `{"session_id": …, "status": "cancelling"}` e a marca registrada. | `test_cancel_200_marca_a_sessao` |
| **CA-7** | Dois POSTs seguidos → 200 nos dois (RN-4). | `test_cancel_e_idempotente_enquanto_roda` |
| **CA-8** | `SessionCancelled` no worker → `set_status(sid, "interrupted", …)` + `ended {"status": "interrupted"}`, **sem** `set_deliverable` e **sem** `set_readout`. | `test_worker_encerra_como_interrupted_sem_entregavel` |
| **CA-9** | O `finally` limpa a marca em qualquer desfecho (cancelada, `done` e erro). | `test_finally_limpa_a_marca_em_todo_desfecho` |
| **CA-10** | O SSE encerra numa sessão `interrupted` — no catch-up e no watchdog. | `test_stream_encerra_em_interrupted` (os dois caminhos). |
| **CA-11** | A quinta rota está registrada e o contrato de rotas foi atualizado conscientemente. | `tests/v2/test_boot.py::test_o_app_registra_as_rotas_da_v2` verde **com** a nova linha em `ROTAS_V2`. |
| **CA-12** | Nenhuma regressão nos testes da v2. | `.venv/bin/pytest tests/v2/ -q` sem falha nova em relação ao baseline medido antes da 1ª edição. |
| **CA-13** | Sem DDL: nenhum arquivo novo em `alembic/versions/`. | `tests/v2/test_sem_ddl.py` verde. |

## 7. Gate

```
cd apps/api-ai-squad
.venv/bin/pytest tests/v2/ -q            # suíte da v2, incluindo os novos
.venv/bin/ruff check src/v2/routes/sessions.py
```

⚠ Baseline obrigatório **antes** da primeira edição: o gate default deste serviço não é
verde (`project_api_ai_squad_suite_22_falhas_ambientais` — hoje ~65 falhas ambientais no
default, 59 pré-existentes em `-m pg`). Rodar `tests/v2/` antes e depois e comparar por
`comm`, não por "passou/não passou".

⚠ `ruff` é guarda obrigatória neste repo (D-RUFF-01): o Sonar publica `bugs=0` sem análise
de fluxo de nomes e já deixou passar dois `NameError` vivos.

---

## Anexo — o desenho do demo, para conferência

```python
# routes/sessions.py (aira-demo-febraban)
try:
    result = runner.run(..., should_cancel=lambda: cancel.is_requested(sid))
    ...
except cancel.SessionCancelled:
    store.set_status(sid, "interrupted", "sessão interrompida pelo usuário")
    broker.publish(sid, {"type": "ended", "data": {"status": "interrupted"}})
except ProviderUnavailable as exc:
    ...
except Exception as exc:
    ...
finally:
    cancel.clear(sid)
    _session_gate.release()


@router.post("/sessions/{sid}/cancel")
def cancel_session(sid: str):
    s = store.get_session(sid)
    if s is None:
        raise HTTPException(status_code=404, detail="sessão não encontrada")
    if s.status != "running":
        raise HTTPException(status_code=409, detail="sessão não está em execução")
    cancel.request(sid)
    return {"session_id": sid, "status": "cancelling"}
```

Diferenças que a v2 impõe sobre esse molde: a rota é `async def` e fala com o store por
`await` (o demo é síncrono e SQLite); o worker fala pela ponte `db.db_call`; e a leitura da
sessão é escopada por tenant (`store.get_session(sid, tenant_id)`), que no demo não existe.


---

## 8. Resultado da execução (2026-08-18)

**Suíte da v2: 94 → 115 passed, 7 skipped.** Baseline medido antes da primeira edição
(94/7, verde), então a comparação foi direta e não precisou de `comm`. `ruff check` limpo em
`src/v2/routes/sessions.py` e no arquivo de teste novo.

Os 13 critérios de aceite estão cobertos. E cada um foi verificado por **mutação** — não
basta o teste passar com o fix, ele tem de falhar sem:

| Mutação aplicada ao fix | Quem pegou |
|---|---|
| `should_cancel=lambda: False` (o callable congelado) | `test_o_worker_passa_um_should_cancel_ligado_ao_sid` |
| `except cancel.SessionCancelled` desviado para uma exceção que nunca ocorre | `test_cancelada_encerra_como_interrupted_sem_entregavel`, `test_cancelada_nao_e_registrada_como_erro` |
| `cancel.clear(sid)` removido do `finally` | `test_a_marca_e_limpa_em_qualquer_desfecho` (3 desfechos) |
| tupla inline no catch-up do SSE | `test_catchup_encerra_numa_sessao_interrompida` |
| tupla inline no watchdog do SSE | `test_watchdog_encerra_numa_sessao_interrompida` |
| guarda de 409 removida | `test_cancel_409_quando_nao_esta_rodando` |
| linha removida de `ROTAS_V2` | `test_boot.py::test_o_app_registra_as_rotas_da_v2` **e** `::test_a_v2_nao_tem_nenhuma_outra_rota` |

⚠ **A rodada de mutação pagou por si.** A primeira versão de
`test_catchup_encerra_numa_sessao_interrompida` passava COM a mutação aplicada: com a fila
do broker vazia, um catch-up que não encerrasse caía no laço ao vivo, cujo watchdog relê o
mesmo store e emite o mesmo `ended`. O teste media o watchdog e afirmava o catch-up. A
correção foi plantar um evento na fila: pelo caminho errado, o primeiro frame vira
`progress` e a asserção quebra. **Dois pontos de saída que emitem a mesma coisa não se
distinguem por asserção de saída — só por asserção de caminho.**

### Suíte completa (`pytest -q`): **1309 passed, 231 skipped, 0 failed**

Durante a implementação esta suíte acusou 9 falhas, todas com uma causa única e ALHEIA à
feature: `crew_data/squads/simulacao-de-impactos.yaml` estava removido da working tree e um
`crisis-committee.yaml` acrescentado, por uma sessão concorrente — o sintoma era
`FileNotFoundError` no slug em `test_corpus_parse_engine`, `test_crisis_committee`,
`test_runner_stub`, `test_v2_runner_execucao` e nos 5 de `test_trace_parallel_ratio`.

Aquele trabalho assentou (o manifesto voltou) e a suíte fechou verde. Fica o registro
porque a lição não é sobre o arquivo: **num monorepo com sessão concorrente, uma suíte
vermelha pode não ser sua, e uma suíte verde pode ser de uma árvore que você não escreveu.**
A defesa é medir baseline antes de editar e reler o `git status` antes de concluir — foi o
que separou "9 regressões" de "zero".
