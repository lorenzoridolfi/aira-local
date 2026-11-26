# Contexto — decisões do usuário (fase Discuss)

**Feature:** `squad-progresso-fase-e-prefetch`
**Data:** 2026-07-28
**Serviços:** `apps/api-ai-squad` (motor Crew flat) + `apps/web` (`features/aira-squad`)

---

## D1 — Prefetch: UMA travessia dentro da thread

**Escolhido:** a thread do worker faz **um** `db.db_call(...)` com uma corrotina agregadora
que carrega tudo o que a run precisa (time, receita, agentes, dossiês, rubrica, template
do entregável, modo HITL e — na retomada — artefatos e ajustes) numa **única sessão de
banco**, e passa o bundle pronto ao `CrewRunner`.

**Rejeitado:** prefetch na rota `async` antes de abrir a thread. É a leitura literal de
"passar os dados para a thread", mas move o custo do carregamento para dentro do
`POST /sessions`: hoje o POST responde em ~1 travessia (`load_squad`) e passaria a pagar
o corpus inteiro antes do 200 — o usuário fica olhando o spinner do envio em vez do
progresso da sessão.

**Rejeitado:** cache em memória do corpus por processo. Ganho real na 2ª sessão do mesmo
time, mas cria um estado que precisa de invalidação quando o corpus é reingerido — e a
reingestão hoje não avisa ninguém. Fica como ideia deferida.

**Consequência:** o alvo mensurável é **1 leitura de banco por run**, não "menos
leituras". As ESCRITAS (artefato por fase, status, entregável) continuam onde estão.

---

## D2 — Evento `token`: para de publicar, streaming interno preservado

**Escolhido:** o runner continua passando `on_delta` ao provider, então a chamada ao LLM
segue em **modo streaming** — o delta apenas deixa de virar evento SSE e passa a alimentar
só o heartbeat de progresso. O evento `token` sai do contrato público.

**Rejeitado:** remover `on_delta` por completo. `llm/provider.py` cai no caminho
NÃO-streaming quando `on_delta is None` (`complete()`, linha 359): a chamada HTTP ao
provider vira uma requisição única que fica ociosa até a resposta inteira. Mudaria o modo
de chamada ao LLM junto com uma mudança de UI — dois riscos num commit só, e o de LLM é o
que não se enxerga em teste local.

**Rejeitado:** manter atrás de env desligada. Flag de depuração que ninguém liga vira
código morto com contrato vivo.

---

## D3 — Progresso: roteiro prévio + fase corrente

**Escolhido:** um evento inicial com o **roteiro** (lista de fases da receita: id, nome,
ordem, total) e, a cada transição, um `progress` com fase corrente, índice/total e estado.
O front vira um checklist que preenche — dá barra de progresso real.

**Rejeitado:** progresso por lente/agente (`2 de 5 lentes`). Mais informativo no spawn
paralelo, mas acopla o contrato SSE ao interior do `_spawn` e multiplica os eventos.
Fica deferido: o roteiro já resolve a dor relatada.

**Rejeitado:** só a fase corrente, sem roteiro. Sem o total, o front não consegue mostrar
"3 de 7" — que é exatamente o "status de progresso" pedido.

**Restrição herdada (não negociável):** nenhum campo do `plan`/`progress` pode revelar
provider, modelo ou endpoint de LLM (ver `feedback_nunca_expor_llm_ao_cliente`). Rótulo de
fase vem do corpus (`recipe.phases[].name`), que é conteúdo de negócio.

---

## D4 — HITL ao vivo: snapshot em memória atualizado pelo PATCH

**Escolhido:** o modo (`hitl`) entra no bundle e passa a viver num registro em memória por
sessão; `PATCH /sessions/{id}/hitl` grava no banco **e** atualiza o registro. A thread lê
memória, nunca banco — e a troca de modo com a sessão rodando continua valendo a partir do
próximo gate elegível.

**Rejeitado:** manter `get_hitl` no gate como exceção documentada. Deixaria o alvo "1
leitura por run" falso para toda sessão com gate — justamente as sessões longas.

**Rejeitado:** congelar o modo no início da run. Aderente à regra, mas mata um
comportamento que existe hoje (`PATCH /hitl` ao vivo) sem que ninguém tenha pedido isso.

---

## Premissas que a implementação NÃO pode inverter sem voltar aqui

1. `db_call` só existe para contexto síncrono; chamá-lo de rota `async` é deadlock
   (guarda em `db.py:207-218`, teste `tests/test_db_call_guard.py`). O prefetch agregador
   é uma corrotina em `store_corpus`/`store`, chamada por `db_call` da thread.
2. O `parallel_ratio` do histórico de execução (`run_trace`) mede a cauda do entregável;
   nada aqui pode mudar a semântica das fases sintéticas `__deliverable__`/`__quality_gate__`.
3. `apps/web` **não** tem `strictNullChecks` — afrouxar um tipo lá é documentação, não
   verificação. Remoção do `SquadToken` precisa de teste, não de confiança no `tsc`.
