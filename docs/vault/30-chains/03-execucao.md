---
tipo: chain
tags: [chain, execucao, sessao, v4]
aliases: [Chain de execução, Execução, O que roda, Do pedido ao entregável]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_session.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_run.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/scheduler.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/dispatcher.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/topology.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/executor.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/steps.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_actions.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/lease.py
  - apps/api-ai-squad/docs/decisions.md (AD-24 a AD-26, AD-30 a AD-33, AD-35)
  - docs/handoff-backend/39-contrato-por-componente-no-v4.md (AD-36 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-43 a AD-45 a criar)
  - apps/web/src/features/aira-squad/CanvasView.tsx
---

# Chain 3 · Execução: do pedido ao entregável

> [!abstract] Em uma frase
> Esta chain conta o que acontece entre a pessoa pedir uma [[sessao|sessão]] e receber o [[entregavel|entregável]]: a fila, o [[executor]], as fases do [[squad]] rodando no [[motor]] `graph`, as pausas de validação e a montagem final com [[verificacao]].

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da `develop` (até a AD-35 e a migration `v4_0017`). O encadeamento principal (fila, executor, fases, pausa, entregável e verificação) já está na `develop`.

## O encadeamento

```mermaid
flowchart TB
  P([pedido na home ou na triagem<br/>desafio + squad + anexos]) --> Q[sessão criada na fila<br/>QUEUED]
  Q --> W{o cliente já tem<br/>sessão em andamento?}
  W -->|sim| Q
  W -->|não, e esta é a mais antiga| X[executor pega a sessão<br/>RUNNING, com posse]
  X --> R[motor graph relê o banco<br/>fases fechadas, lentes feitas]
  R --> F{próxima fase}
  F -->|triagem| EN[orquestrador enquadra o desafio]
  F -->|com especialistas| CV[orquestrador convoca assentos]
  CV --> LN[lentes em paralelo<br/>cada uma abre dossiê, método, anexos]
  LN --> CO[orquestrador consolida]
  F -->|em turnos| RR[debate em roda] --> CO
  F -->|síntese| SY[orquestrador escreve a síntese]
  EN --> FE[fase fechada<br/>artefato gravado]
  CO --> FE
  SY --> FE
  FE --> HP{fase marcada<br/>para validação?}
  HP -->|sim| GQ[orquestrador formula a pergunta<br/>WAITING_HUMAN, solta a posse]
  GQ --> AP[pessoa aprova ou ajusta] --> Q
  HP -->|não| F
  F -->|acabaram as fases| DL[entregável estruturado]
  DL --> VE[verificação: dentes, juiz,<br/>ancoragem, um reparo]
  VE --> FI([COMPLETED<br/>entregável na sala])
```

## Os passos

1. **O pedido.** Na home ou na triagem, a pessoa escreve o desafio, escolhe o squad e, se quiser, anexa documentos. Os anexos precisam estar prontos; o resumo deles vira um contexto fixo, guardado junto do desafio. A sessão nasce na fila e a resposta volta na hora, com a posição na fila.
2. **A fila.** Cada cliente tem uma sessão em andamento por vez. Se outra está rodando (ou parada esperando validação), esta espera: a sala avisa e mostra quantas estão à frente.
3. **O executor pega.** Um executor livre pega a sessão mais antiga do cliente sem nada em andamento, toma a posse e a entrega ao motor gravado nela (o `graph`, nas sessões do produto). Enquanto a sessão roda, a posse é renovada; se o processo cai, a sessão volta à fila e outro executor continua.
4. **O motor relê o banco.** Antes de qualquer coisa, o motor lê o que já existe: fases fechadas, lentes já respondidas na fase corrente, ajustes aprovados e (🎯) o contexto acrescentado. Nada que fechou roda de novo.
5. **Enquadramento.** Na fase de triagem, o [[orquestrador]] lê o desafio (com o contexto dos anexos) e escreve o briefing da sessão.
6. **Convocação.** Antes de cada fase com especialistas, o orquestrador escolhe quem trabalha nela e dispensa os outros. Ele vê o contexto estratégico do squad e o repertório de cada um; quem escolhe o método é o especialista.
7. **Lentes.** Os especialistas convocados trabalham ao mesmo tempo, sem ver uns aos outros. Cada um recebe a persona, o contexto comum, o desafio, as fases anteriores e a tarefa; abre por ferramenta as fatias do [[dossie|dossiê]], os [[metodo|métodos]] e busca nos anexos da sessão e nos dossiês do squad ([[corpus-do-cliente]]).
8. **Consolidação.** O orquestrador junta as contribuições conforme a fase pede (reescrever, cabeçalho com as contribuições inteiras, ou juntar como vieram). Numa fase em turnos, os especialistas falam em roda e o orquestrador consolida o debate. Na síntese, o orquestrador escreve a conclusão.
9. **Fase fechada.** O [[artefato-de-fase]] é gravado e aparece na aba Arquivos da sala.
10. **Pausa, quando a fase pede.** Se o autor marcou a fase para validação, o orquestrador formula uma pergunta com opções e a sessão para, soltando o executor (mas segurando a vaga do cliente). A pessoa responde no card (🎯 ou no chat); a aprovação devolve a sessão à fila, e as fases seguintes leem o ajuste. Ver [[validacao-humana]].
11. **Contexto novo, durante a execução** 🎯. Uma mensagem no chat que o classificador entende como contexto vai ser aceita e entrar na primeira fase que ainda não começou. Spec em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`. Ver [[chat-da-sessao]].
12. **Entregável.** Depois da última fase, o motor estrutura o entregável a partir das fases, pelo template do squad ou, 🎯, pelas abas de componentes que o squad declarou (spec `docs/handoff-backend/39-contrato-por-componente-no-v4.md`). O entregável não é cortado por limite: uma vez fechadas as fases, ele vai até o fim.
13. **Verificação.** Com a verificação ligada, os dentes, o juiz e a ancoragem conferem o entregável; o que reprovou é consertado uma vez e julgado de novo. O [[veredito]] fica no entregável.
14. **Fim.** A sessão vira concluída, o entregável abre na aba Entregável e é indexado no corpus do cliente para o chat. A partir daí, 🎯 um ajuste pedido no chat vai poder virar uma nova versão (refazer), que copia as fases anteriores e roda só o que muda. Ver [[linhagem]].

### O que pode dar errado

| Situação | O que acontece |
|---|---|
| A pessoa interrompe | a sessão vira interrompida na hora; o que estava em voo termina e é descartado. **Rodar de novo** retoma das fases fechadas |
| Um especialista falha 3 vezes | a contribuição dele vira "indisponível" e a fase segue degradada |
| A consolidação falha | a fase fecha marcada como não ok; o entregável sai com aviso de degradação |
| Passos, tokens ou custo passam do limite | a sessão falha com o motivo (50 passos, 500 mil tokens, US$ 5 por padrão) |
| O provedor do modelo recusa de vez (credencial, crédito) | a sessão falha (`llm_provider_unavailable`); no juiz, só a amostra se perde |
| O processo cai | a posse vence, a sessão volta à fila e outro executor a retoma do último passo |
| O squad deixou de existir ou ficou invisível | a sessão falha (`workflow_unavailable`) |

### Um exemplo de ponta a ponta

Comitê de Oportunidades ([[opportunity-committee]]), como está no acervo: Setup & Enquadramento (triagem, só o orquestrador, com pausa) → Leitura Setorial e Voz do Cliente (2 especialistas, consolidação `record`) → Geração de Ideias (4 especialistas) → Clustering de Ideias (1 analisador, `none`) → Refinamento e Viabilidade (4 especialistas; `transpose`, que a v4 roda como `synthesize`) → Priorização (5 especialistas, matriz de decisão, com pausa) → Síntese Executiva (só o orquestrador). A sessão para duas vezes para validação. Pela conta de passos: 30 passos gravados (convocações, lentes, perguntas do gate e fechamentos), mais o entregável; o limite padrão é 50. Os dados vêm de `40-acervo` (gerado do corpus em 21/09/2026); o squad gravado no banco da v4 pode diferir.

## Relações

- [[sessao]], [[chaves-da-sessao]]: o que é criado e o que o run guarda.
- [[executor]], [[motor]], [[passo]]: quem roda, como, e o que fica gravado.
- [[orquestrador]], [[forma-de-interacao]], [[artefato-de-fase]]: o que acontece dentro de cada fase.
- [[validacao-humana]], [[chat-da-sessao]], [[linhagem]]: a pausa, a conversa e as versões.
- [[entregavel]], [[verificacao]], [[veredito]]: o fim.
- [[01-autoria]] (como o squad é escrito), [[04-injecao]] (o que entra em cada prompt), [[05-procedencia]] (o rastro), [[06-conversa]] (o chat).
- Jornada: [[rodar-uma-sessao]].

> [!example]- Para devs e agentes de IA
> **Entrada.** `POST /squad/v1/session` → `StartSessionUseCase` (anexos: `check_attachments`, `require_ready`, `compose_context`) → `StartRunUseCase` (`engine = RUN_ENGINE_DEFAULT`, `limits` default, `client_request_id`) → `orch_run` `QUEUED` → `WorkNotifier.notify`. Resposta com `legacy_status` e `queue_position`.
>
> **Fila e posse.** `RunScheduler._claim` → `PostgresRunLeaseManager.claim` (cabeça da fila por tenant, `SKIP LOCKED`, índice `uq_orch_run_tenant_em_andamento`, AD-33) → `_run_one` com `_heartbeat` → `EngineDispatcher.execute` → `LangGraphRunExecutor.execute` (lease, `resume_state`, `ainvoke` com `recursion_limit` e `max_concurrency`, renovação em segundo plano, release no fim).
>
> **Grafo.** `resume → route → {orchestrator_phase | convene → fan_out → lens×N → consolidate | round_robin | skip_phase} → close_phase → (END se pausou) → … → deliverable → finish`. Métodos do `SessionPhaseService`: `resume_state`, `run_orchestrator_phase`, `convene`, `run_lens`, `consolidate`, `round_robin_turn`, `consolidate_debate`, `close_phase` (`_gate_question` antes do `PHASE`, AD-32), `skip_phase`, `build_deliverable` (`DeliverableService.build`, AD-25), `finish` (completa e indexa a sessão no corpus, RAG-04).
>
> **Checkpoint.** `PhaseSteps.begin/guard/succeed/record_usage/fail_run` (`phases/steps.py`); sequência por bloco de 10.000 por fase. Sem checkpointer do LangGraph (AD-24).
>
> **Material da lente.** `SESSION_SPAWN_TOOLS=true` (default): ferramentas `abrir_dossie`, `abrir_metodo`, `buscar_conhecimento` (esta com `KNOWLEDGE_SEARCHES_PER_LENS`=3 e `KNOWLEDGE_TOP_K`=6; duas buscas separadas, anexos da sessão e dossiês do squad, AD-35), primeira rodada forçada, até `SESSION_TOOL_ROUNDS`=4. Corte de métodos por fase: `orch_phase_settings.inject_methods` (AD-30). Desligado: material pré-injetado.
>
> **Pausa.** `close_phase` com `phase.pauses` (`squad_phase.hitl` `manual`/`sempre`) abre `orch_human_request` e `run.wait_for_human` na mesma transação do `PHASE`; `POST …/approve` → `ApproveSessionGateUseCase` → `resume_after_human` (`QUEUED`) + notify.
>
> **Contexto novo** 🎯 (AD-44, AD-48, a criar; spec 43 §5): `orch_run_context`; a ser lido por `_added_context` no prior das lentes e da consolidação e junto do desafio no enquadramento; os nós releem os contextos depois de gravar o passo (`_with_current_contexts`).
>
> **Acompanhamento.** `POST …/stream/ticket` + `GET …/stream`: `SessionStreamUseCase.frames` relê o snapshot do banco e o `FrameTracker` emite `queue`, `plan`, `progress`, `phase`, `gate`, `ended`. Detalhe: `GET /squad/v1/session/{id}`.
>
> **Saídas por erro.** `RunStopped` (cancelado, limite, `llm_provider_unavailable`, `workflow_unavailable`), `LeaseLostError`, `CancelledError` (volta à fila), outra exceção → `unrecoverable_error`.
>
> **Refazer** 🎯 (AD-45, a criar; spec 43 §5): `POST …/chat/confirm` → `Run.derive` + `RunStep.copy_for` das fases `< N` → nova linha `QUEUED` na mesma fila. Só de run `graph` `COMPLETED`.
