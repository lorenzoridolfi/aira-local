---
tipo: entidade
tags: [execucao, motor, v4]
aliases: [Motor, Motores, Engine, Motor graph, Motor loop, LangGraph, RunEngine, LangGraphRunExecutor]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/api-ai-squad/app/modules/orchestration/domain/run.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/dispatcher.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/run_engine.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/orchestrator_turn.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/topology.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/engine/graph/executor.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_session.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/start_run.py
  - apps/api-ai-squad/migrations/versions/20261009_v4_0002_graph_engine.py
  - apps/api-ai-squad/docs/decisions.md (AD-24, AD-25, AD-26, AD-30, MAP-1, MAP-4)
  - apps/api-ai-squad/README.md
  - apps/api-ai-squad/.env.example
  - .specs/features/api-ai-squad-v4-motor-langgraph/
  - .specs/features/api-ai-squad-v4-hitl-pausa-da-fase/spec.md
---

# Motor

> [!abstract] Em uma frase
> O motor é a parte do serviço que executa uma [[sessao|sessão]]. A v4 tem dois: o `graph`, que percorre as fases do [[squad]] na ordem em que o autor as desenhou, e o `loop`, em que o [[orquestrador]] decide a cada volta o que fazer. As sessões do produto rodam no `graph`.

## Para que serve

Um squad é um desenho: quem participa, em que fases, com que forma de trabalho. O motor é quem pega esse desenho e um desafio e faz a coisa acontecer: chama o modelo para cada especialista, junta o que eles disseram, para quando a fase pede validação, monta o [[entregavel|entregável]] e o confere.

Existem dois motores porque a v4 nasceu com um (o `loop`, desenhado do zero na especificação de 03/10/2026) e ganhou o segundo (o `graph`, de 09/10/2026) para reproduzir o fluxo e os prompts do motor antigo, que era o que os squads do acervo esperavam. Hoje tudo o que a sala de sessão mostra (fases, pausa com pergunta, entregável, verificação) só existe no `graph`. O entregável por abas de componentes, o chat que muda a sessão e o refazer são 🎯 e também vão ser só do `graph`.

> [!info] Legenda de branch
> Nesta branch o motor é o da `develop` (até a AD-35 e a migration `v4_0017`): os dois motores, a convocação e a pergunta do gate existem. 🎯 marca o que depende do backend da Flint, que ainda não existe aqui; a spec está em `docs/handoff-backend/` (comece pela 42).

## Como funciona

### Os dois motores lado a lado

| | `graph` | `loop` |
|---|---|---|
| Ideia | fluxo: as fases rodam na ordem do squad | decisão: a cada volta o orquestrador escolhe o próximo movimento |
| Quem decide o que roda | o desenho do squad (fase, [[forma-de-interacao]], quem senta) | o orquestrador, entre `DELEGATE`, `ADVANCE_STEP`, `REQUEST_HUMAN` e `FINISH` |
| Unidade de trabalho | lente de um especialista, turno de debate, consolidação da fase | tarefa: um par especialista e [[metodo]] |
| Pausa para a pessoa | depois da fase marcada para validação, com pergunta do orquestrador ([[validacao-humana]]) | quando o orquestrador pede (`REQUEST_HUMAN`) |
| Entregável e [[verificacao]] | sim, depois da última fase | não: a sessão termina com o texto das tarefas |
| Chat que muda a sessão, refazer 🎯 | vai ser só no `graph` (nota 43; [[chat-da-sessao]], [[linhagem]]) | não: toda mensagem vira pergunta |
| Estado | ✅ é o motor das sessões do produto | 💤 funciona e tem testes, mas nenhuma tela cria sessão nele hoje |

### Como se escolhe

O motor é gravado no run na criação, a partir da variável `RUN_ENGINE_DEFAULT`, e nunca muda: um run retomado depois de um reinício volta ao motor que o começou. Não há escolha por pedido. Os dois caminhos que criam run, a home e a triagem (`POST /squad/v1/session`) e a API direta (`POST /api/v1/runs`), passam pelo mesmo caso de uso e gravam o mesmo default.

O default real, no código, é `graph`. Alguns documentos dizem `loop` (ver o callout de devs).

### O motor `graph`, em uma figura

```mermaid
flowchart LR
  R([retomar do banco]) --> Q{tipo da fase}
  Q -->|enquadramento ou síntese| O[orquestrador escreve a fase]
  Q -->|fase com especialistas| C[convocar assentos] --> L[lentes em paralelo] --> K[consolidar]
  Q -->|debate| T[turnos em roda] --> K
  Q -->|debate sem ninguém| S[pular fase]
  O --> F[fechar fase]
  K --> F
  F -->|fase marcada para validação| P([pausa: espera a pessoa])
  F --> Q
  S --> Q
  Q -->|acabaram as fases| E[entregável e verificação] --> Z([fim])
```

Cada caixa grava um [[passo]] no banco antes de seguir. Se o processo cai no meio, outro [[executor]] pega o run e retoma do último passo gravado: o que já terminou nunca roda de novo.

### O motor `loop`, em uma frase por volta

O orquestrador lê a etapa atual, o catálogo de pares especialista e método permitidos nela, a entrada e o histórico, e responde uma decisão estruturada. `DELEGATE` manda um especialista executar um método (vira um passo `TASK`); `ADVANCE_STEP` passa para a etapa seguinte; `REQUEST_HUMAN` abre uma pergunta e para; `FINISH` encerra. O código valida a decisão: par fora do catálogo, delegações da etapa esgotadas ou a mesma delegação repetida demais voltam ao modelo ou falham o run.

## Limites de hoje

| O quê | Estado |
|---|---|
| O `graph` não lê `squad_phase.task` (a tarefa da fase inteira): cada lente recebe a tarefa do seu assento ou a genérica da forma de interação | 🟡 |
| O `graph` ignora `squad_phase.budget` e o critério de conclusão da fase (só o `loop` os usa) | 🟡 |
| O modo da primitiva (abrir, convergir) não chega ao motor: toda consolidação recebe a regra de não dar veredito | 🟡 |
| Consolidação `transpose` roda como `synthesize` | 🟡 |
| Formas `pipeline` e `consult` não existem em nenhum dos dois motores | 🎯 |
| O `loop` não monta entregável, não pausa por fase e não aceita refazer | 💤 |
| Os motores não usam o checkpointer do LangGraph: o banco é o checkpoint | ✅ por decisão |

## Relações

- [[sessao]]: o que o motor executa.
- [[executor]]: quem chama o motor, com posse e fila.
- [[passo]]: o que o motor grava a cada unidade de trabalho.
- [[orquestrador]]: a voz que conduz, diferente em cada motor.
- [[forma-de-interacao]]: decide o caminho da fase no `graph`.
- [[03-execucao]]: a sessão de ponta a ponta.

> [!example]- Para devs e agentes de IA
> **Onde mora.** `apps/api-ai-squad/app/modules/orchestration/`:
> - despacho: `application/engine/dispatcher.py` (`EngineDispatcher` lê `run.engine` e chama o executor certo; não toma a lease, quem toma é o executor);
> - `loop`: `application/engine/run_engine.py` (`RunEngine`), `orchestrator_turn.py`, `participant_turn.py`, `context_builder.py`, `domain/decision.py`, `domain/services/decision_validator.py`, `domain/services/run_limits.py`;
> - `graph`: topologia em `infrastructure/engine/graph/topology.py` (único importador de `langgraph`, contrato `protected` do import-linter), executor em `infrastructure/engine/graph/executor.py` (`LangGraphRunExecutor`), comportamento em `application/engine/phases/service.py` (`SessionPhaseService`, implementa a porta `PhaseExecutionApi`), checkpoints em `phases/steps.py`, entregável em `application/engine/deliverable/`.
>
> **Escolha do motor.** `orch_run.engine` (`text NOT NULL DEFAULT 'loop'`, CHECK `loop|graph`, migration `v4_0002_graph_engine`). `StartRunUseCase` grava `settings.run_engine_default`; `StartSessionUseCase` (rota `POST /squad/v1/session`) delega ao `StartRun`, então usa o mesmo default. Não há campo de motor no corpo de nenhuma rota.
>
> **Divergência do default.** `app/bootstrap/settings.py`: `run_engine_default: RunEngineKind = RunEngineKind.GRAPH` (o comentário ao lado ainda diz "`loop` until the graph engine's sign-off"). Dizem `loop`: AD-24, `README.md` (tabela de env), `.env.example` (`RUN_ENGINE_DEFAULT=loop`), e o `design.md` do motor LangGraph. Diz `graph` a spec do HITL (`api-ai-squad-v4-hitl-pausa-da-fase/spec.md`). Nesta árvore o teste `tests/unit/bootstrap/test_settings.py::test_run_engine_default_is_loop_and_accepts_graph` ainda afirma `loop` e falha; a correção (`9e7b0d10a`, 02/11/2026) ficou na `flint-squad-studio`. Vale o código: sem a env, `graph`. Quem sobe com o `.env.example` copiado roda `loop`.
>
> **Topologia do `graph`.** `START → resume → route`; `route` por `phase_route(phase)`: `frame-challenge` e `synthesis` → `orchestrator_phase`; `round-robin` com membros → `round_robin`, sem membros → `skip_phase`; qualquer outra primitiva com membros → `convene → fan_out → Send(lens)×N → consolidate`; sem membros → `orchestrator_phase` (que pode ligar o sintetizador do squad, `_binda_synthesizer`). Tudo converge em `close_phase`, que devolve `paused`; pausada → `END`. Passado da última fase → `deliverable → finish → END`. `recursion_limit` = soma por fase de `3 + membros × rodadas` (+1 por fase de lentes) + 10. `max_concurrency` = `SESSION_LENS_CONCURRENCY` (default 4). Um grafo compilado serve todos os runs.
>
> **Saídas do executor `graph`.** chegou ao `finish` → `STOPPED`; `RunStopped` (cancelado, limite, erro terminal do provedor) → `STOPPED`; `LeaseLostError` → `LEASE_LOST`; `ConcurrentModificationError` → reinicia o grafo do banco; `CancelledError` (desligamento) não é engolido, o scheduler devolve à fila; qualquer outra exceção → `FAILED` (`unrecoverable_error`).
>
> **Modo autônomo fixo.** Os prompts do `graph` usam `auto=True` (`phases/prompts.py`): fase com `gate` e sem `tasks.orchestrator_auto` recebe `auto_gate_guidance`. A pergunta do gate usa `auto=False` (lê `tasks.orchestrator`).
>
> **Só no `graph`:** pausa por fase e pergunta do gate (AD-32), convocação (AD-26/AD-30), entregável e verificação (AD-25), reabertura de passos no `rerun`. Vão ser só do `graph` (🎯, nota 43): o momento do chat (AD-43), o refazer (AD-45) e o contexto novo (AD-44), todas a criar.
>
> **Armadilhas.** `RUN_ENGINE_DEFAULT` só vale para runs novos; runs antigos seguem no motor gravado. O downgrade da `v4_0002` apaga os runs `graph`. O `loop` com `LLM_PROVIDER=fake` delega uma vez por etapa e avança.
