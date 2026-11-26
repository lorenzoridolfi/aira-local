# Progresso por fase + prefetch único de banco — Specification

**Feature:** `squad-progresso-fase-e-prefetch`
**Data:** 2026-07-28
**Serviços:** `apps/api-ai-squad` (motor Crew flat) + `apps/web` (`features/aira-squad`)
**Decisões do usuário:** [context.md](./context.md)

---

## Problem Statement

Enquanto uma sessão roda, `_run_session` publica no SSE um evento `token` por fragmento de
texto que o LLM emite (`routes/sessions.py:142-147`). O front acumula esses fragmentos em
`squadLive` e os pinta no `LivePhaseCard` (`ReasoningFeed.tsx:145-171`): o usuário assiste
a texto picado, fora de ordem quando há spawn paralelo, sem markdown e sem saber quanto
falta — e só ao final da fase recebe o texto inteiro e coerente (evento `phase`). O
fragmento não é informação: é ruído com aparência de informação.

Em paralelo, a mesma thread abre uma travessia `db.db_call` por leitura de corpus:
`load_squad`, `load_recipe`, um `load_agent` **por membro**, um `load_dossier` **por
membro com dossiê**, `load_rubric`, `load_visual_bundle`, mais `get_hitl` a cada gate —
de **8 a 14 round-trips** (medido nos seis times do catálogo; média 10,5), cada um marshalando uma corrotina para o event loop do
app, abrindo sessão asyncpg e bloqueando a thread do worker. É latência antes da primeira
fase e pressão de pool que nada justifica: o corpus é imutável durante a run.

## Goals

- [ ] O front deixa de receber fragmentos de texto: durante a fase recebe **status de
      progresso**; o texto só trafega quando a fase conclui (evento `phase`, já existente).
- [ ] O usuário sabe **em que fase está e quantas faltam** ("3 de 7 · Debate"), sem abrir
      nada.
- [ ] **Uma** leitura de banco por run do worker (medida por contagem de `db_call` de
      leitura), contra as 8–14 de hoje — bundle único carregado numa sessão só.
- [ ] `PATCH /sessions/{id}/hitl` com a sessão rodando continua valendo a partir do
      próximo gate, agora sem tocar o banco na thread.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Escritas do worker (`add_artifact`, `set_status`, `set_readout`, `set_deliverable`, `set_gate`) | São o resultado incremental da run; consolidá-las numa escrita só sacrificaria durabilidade e o catch-up do SSE. O alvo do usuário são as LEITURAS. |
| Progresso por lente/agente (`2 de 5 lentes`) | Acopla o contrato SSE ao interior de `_spawn`. Deferido (D3). |
| Cache de corpus em memória entre sessões | Exige invalidação na reingestão do corpus, que hoje não avisa ninguém. Deferido (D1). |
| `apps/api-ai-squad-legacy` e `apps/web/src/features/aira-squad-legacy` | Motor LangGraph, outro contrato SSE. Não é o `_run_session` citado. |
| Reconexão automática do EventSource após queda | Comportamento atual preservado (`onError` fecha e avisa). Bug distinto. |
| Persistir progresso no banco | Progresso é transitório; o catch-up sai do estado já persistido + último valor em memória. |

---

## User Stories

### P1: Ver progresso em vez de texto picado ⭐ MVP

**User Story**: Como usuário do canvas do squad, quero ver em que fase a sessão está e
quantas faltam, e receber o texto de uma fase só quando ela terminar, para acompanhar o
trabalho sem assistir a fragmentos ilegíveis.

**Why P1**: É a dor relatada. Sem ela, nada mais importa.

**Acceptance Criteria**:

1. WHEN o worker resolve a receita da sessão THEN o sistema SHALL publicar um evento SSE
   `plan` com a lista ordenada das fases (`phase_id`, `name`, `index`) e o `total`.
2. WHEN uma fase começa THEN o sistema SHALL publicar `progress` com
   `{phase_id, index, total, status:"running", label}`.
3. WHEN uma fase conclui THEN o sistema SHALL publicar `progress` com `status:"done"` e,
   como hoje, o evento `phase` com o **texto completo** da fase.
4. WHEN o LLM emite fragmentos de texto durante uma fase THEN o sistema SHALL **não**
   publicar nenhum evento SSE contendo esse texto.
5. WHEN uma fase leva mais que `CREW_PROGRESS_HEARTBEAT_S` sem transição THEN o sistema
   SHALL republicar o `progress` da fase corrente (heartbeat), sem texto, para o front
   distinguir "trabalhando" de "travado".
6. WHEN o `plan`/`progress` é serializado THEN o payload SHALL **não** conter provider,
   modelo, endpoint ou qualquer identificador de LLM.

**Independent Test**: `GET /sessions/{id}/stream` de uma sessão em andamento; a captura de
eventos contém `plan` + `progress` e **zero** eventos `token`.

---

### P1: Uma leitura de banco por run ⭐ MVP

**User Story**: Como operador do motor, quero que a thread da sessão carregue tudo o que
precisa do banco de uma vez só, para não pagar 8 a 14 round-trips e não segurar conexões do
pool durante a run.

**Why P1**: É a segunda metade do pedido, e é o que faz a primeira fase começar antes.

**Acceptance Criteria**:

1. WHEN `_run_session` inicia THEN o sistema SHALL carregar time, receita, agentes
   (membros **e** `synthesizer`), dossiês, rubrica do quality-gate, bundle visual do
   entregável e modo HITL em **uma** chamada `db.db_call`, numa **única** sessão de banco.
2. WHEN a sessão é uma retomada (`resume=True`) THEN essa mesma chamada SHALL trazer também
   os artefatos já concluídos e os ajustes do facilitador.
3. WHEN o `CrewRunner` roda uma fase THEN ele SHALL consumir o bundle recebido e **não**
   SHALL executar nenhuma leitura de banco.
4. WHEN o motor precisa do bundle visual do entregável THEN ele SHALL usar o que veio no
   bundle, sem chamar `loader.load_visual_bundle` (`engine/deliverable.py:521`).
5. WHEN uma fase de gate é avaliada THEN o modo HITL SHALL vir do registro em memória da
   sessão, sem `db_call`.
6. WHEN `PATCH /sessions/{id}/hitl` é chamado com a sessão rodando THEN o sistema SHALL
   gravar no banco **e** atualizar o registro em memória, e o próximo gate elegível SHALL
   respeitar o novo modo.
7. WHEN um slug de corpus não existe (time, receita, agente, dossiê ou rubrica declarada)
   THEN o prefetch SHALL levantar `CorpusNotFound` — o fail-loud atual não pode virar
   fail-soft ao mudar de lugar.

**Independent Test**: teste que instrumenta `db.db_call` contando invocações de leitura
durante uma run completa com stub de LLM: exatamente **1**.

---

### P2: Checklist de fases no front

**User Story**: Como usuário, quero ver o roteiro da sessão como uma lista que vai sendo
marcada, para saber o que já saiu e o que vem.

**Why P2**: O P1 já entrega o dado; esta história é a forma visual. Dá para demonstrar o
P1 com o `ReasoningFeed` mostrando só "3 de 7 · Debate".

**Acceptance Criteria**:

1. WHEN o front recebe `plan` THEN ele SHALL renderizar todas as fases previstas, as
   pendentes em estado neutro.
2. WHEN o front recebe `progress` THEN ele SHALL marcar a fase corrente como em andamento
   e as anteriores como concluídas.
3. WHEN o front recebe `phase` THEN o card daquela fase SHALL passar a expandir o texto
   completo, como hoje.
4. WHEN a sessão termina THEN o checklist SHALL ficar inteiramente marcado, sem fase presa
   em "em andamento".

**Independent Test**: RTL sobre `ReasoningFeed` com uma sequência `plan → progress → phase`
mockada; o DOM mostra o total, a fase corrente e o texto ao expandir.

---

### P3: Rótulo amigável e tempo por fase

**User Story**: Como usuário, quero ver há quanto tempo a fase corrente está rodando, para
julgar se vale esperar.

**Acceptance Criteria**:

1. WHEN uma fase está em `running` há mais de 10s THEN o front SHALL exibir o tempo
   decorrido dela (além do tempo total, que já existe).

---

## Edge Cases

- WHEN a sessão é retomada após um gate THEN o `plan` SHALL sair de novo no stream da nova
  thread, com as fases já concluídas marcadas — a retomada não pode zerar o checklist.
- WHEN o cliente reconecta o SSE no meio da run THEN o catch-up SHALL emitir `plan` + o
  último `progress` conhecido (guardado em memória por sessão) + os `phase` já
  persistidos, para a UI reidratar sem esperar a próxima transição.
- WHEN um `progress` chega para uma fase que não está no `plan` (receita alterada entre
  deploys, sessão antiga) THEN o front SHALL exibir a fase mesmo assim, sem quebrar o
  contador.
- WHEN o worker morre no meio de uma fase THEN o watchdog do stream SHALL continuar
  emitindo `ended` a partir do store, como hoje — o progresso não pode virar spinner
  eterno.
- WHEN uma fase falha fail-soft (lente indisponível) THEN o `progress` daquela fase SHALL
  concluir normalmente; a degradação continua sendo reportada pelo `phase`/`ended`.
- WHEN o prefetch falha (banco fora, corpus ausente) THEN a sessão SHALL ir para `error`
  com a mesma mensagem de hoje e liberar a vaga do gate de concorrência.
- WHEN o front antigo (build anterior) recebe `plan`/`progress` THEN ele SHALL ignorá-los
  (EventSource descarta evento sem listener) — a troca não exige deploy sincronizado.

---

## Requirement Traceability

| ID | História | Requisito | Fase | Status |
| --- | --- | --- | --- | --- |
| PROG-01 | P1 progresso | Evento `plan` com roteiro e total | Design | Pending |
| PROG-02 | P1 progresso | Evento `progress` em cada transição de fase | Design | Pending |
| PROG-03 | P1 progresso | Nenhum evento SSE carrega fragmento de texto (`token` sai do contrato) | Design | Pending |
| PROG-04 | P1 progresso | `on_delta` segue ativo no provider (streaming interno preservado) | Design | Pending |
| PROG-05 | P1 progresso | Heartbeat de fase longa sem texto | Design | Pending |
| PROG-06 | P1 progresso | Payload sem provider/modelo/endpoint | Design | Pending |
| PROG-07 | Edge | Catch-up do SSE emite `plan` + último `progress` | Design | Pending |
| PREF-01 | P1 prefetch | Bundle único numa `db_call`, numa sessão de banco | Design | Pending |
| PREF-02 | P1 prefetch | Retomada inclui artefatos + ajustes no mesmo bundle | Design | Pending |
| PREF-03 | P1 prefetch | `CrewRunner`/`loader` sem leitura de banco durante a run | Design | Pending |
| PREF-04 | P1 prefetch | Bundle visual do entregável vem do bundle | Design | Pending |
| PREF-05 | P1 prefetch | HITL do registro em memória, atualizado pelo PATCH | Design | Pending |
| PREF-06 | P1 prefetch | `CorpusNotFound` preservado no prefetch (fail-loud) | Design | Pending |
| UI-01 | P2 checklist | Checklist renderiza o `plan` | Design | Pending |
| UI-02 | P2 checklist | Estados pendente/corrente/concluída a partir do `progress` | Design | Pending |
| UI-03 | P2 checklist | `LivePhaseCard`/`squadLive`/`SquadToken` removidos | Design | Pending |
| UI-04 | P3 | Tempo decorrido da fase corrente | - | Pending |

**Cobertura:** 17 requisitos, 0 mapeados para tarefas ainda.

---

## Success Criteria

- [ ] Numa sessão real em dev, a captura do SSE tem **0** eventos `token` e ≥1 `plan` +
      ≥1 `progress` por fase.
- [ ] Contador instrumentado de `db_call` de leitura numa run completa: **1** (hoje: 8–14,
      conforme o time; média 10,5).
- [ ] O tempo entre o `POST /sessions` e o primeiro `progress` cai (medir em dev, antes e
      depois; a expectativa é a soma dos round-trips eliminados).
- [ ] Suíte do `api-ai-squad` sem falha nova: gate = **as mesmas 22 falhas ambientais
      pré-existentes**, comparadas por ID de teste e não por contagem
      (`project_api_ai_squad_suite_22_falhas_ambientais`).
- [ ] Suíte do `apps/web` (`features/aira-squad`) verde, incluindo o `CanvasView.test.tsx`
      que hoje mocka `onToken`.
- [ ] UAT no canvas: iniciar uma sessão e acompanhar o checklist preenchendo, sem texto
      picado em nenhum momento.

---

## Riscos conhecidos

| Risco | Mitigação |
| --- | --- |
| Perder o `on_delta` derruba o modo streaming do provider (`llm/provider.py:359`) e muda o comportamento da chamada ao LLM | O `on_delta` continua sendo passado; só o destino do delta muda (D2). Teste que afirma que o provider recebe `on_delta` não-nulo numa run. |
| `db_call` chamado do event loop = deadlock permanente | O prefetch é corrotina chamada pela thread via `db_call`; a guarda de `db.py` e o `tests/test_db_call_guard.py` continuam valendo. |
| Registro de HITL em memória vaza entre sessões ou não é limpo | Chaveado por `session_id` e removido no `finally` do worker, junto com o release da vaga. |
| Bundle grande em memória por sessão concorrente | Bounded pelo teto de sessões simultâneas (`MAX_CONCURRENT_SESSIONS`) e pelos caps de dossiê já existentes (`DOSSIER_*`). |
| `apps/web` sem `strictNullChecks`: remover `SquadToken` não é verificado pelo compilador | A remoção precisa de teste (UI-03), não de confiança no `tsc` (`project_web_sem_strict_null_checks`). |
