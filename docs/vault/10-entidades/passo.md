---
tipo: entidade
tags: [execucao, passo, v4]
aliases: [Passo, Passos, Passo executado, Diário de passos, RunStep, orch_run_step, Checkpoint]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/step.py
  - apps/api-ai-squad/app/modules/orchestration/domain/artifact.py
  - apps/api-ai-squad/app/modules/orchestration/domain/services/run_limits.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/steps.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/run_engine.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_actions.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py
  - apps/api-ai-squad/migrations/versions/20261009_v4_0002_graph_engine.py
  - apps/api-ai-squad/docs/decisions.md (T16 a T17, AD-24, AD-25, AD-26, AD-30, AD-32)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (refazer, AD-45 a criar)
---

# Passo

> [!abstract] Em uma frase
> O passo é a menor unidade de trabalho que a [[sessao|sessão]] grava: a contribuição de um especialista, um turno de debate, o fechamento de uma fase, o entregável. Cada um é gravado antes de rodar e fechado quando termina, e é por eles que a sessão retoma de onde parou.

## Para que serve

O passo é o diário da sessão. Ele responde três perguntas:

- **Onde a sessão parou?** Se o processo cai no meio de uma fase com cinco especialistas e três já tinham respondido, a retomada encontra os três passos fechados e só chama os dois que faltam.
- **O que já foi feito não roda de novo?** Um passo fechado com sucesso nunca é executado outra vez. Isso evita pagar duas vezes pela mesma resposta e evita que a resposta mude entre uma tentativa e outra.
- **Quanto custou cada coisa?** Cada passo guarda os tokens e o custo da sua parte, e o limite da sessão é conferido somando passos.

Na tela não existe a palavra "passo": a pessoa vê fases surgindo na aba Arquivos. Na conversa técnica se diz "passo executado", para não confundir com os passos do ciclo do [[orquestrador]] (ver [[glossario]]).

## Como funciona

> [!info] Legenda de branch
> 🎯 = alvo: o motor ainda não faz; o motor desta branch é o da `develop` (até a AD-35 e a migration `v4_0017`).

### Os tipos

| Tipo | Motor | O que é | O que guarda |
|---|---|---|---|
| `LENS` | `graph` | a contribuição de um especialista numa fase | o texto, se deu certo, quem falou, os [[metodo|métodos]] que abriu e as fontes que recebeu |
| `TURN` | `graph` | uma fala num debate em roda | o texto, a rodada, quem falou |
| `PHASE` | `graph` | o fechamento da fase | o [[artefato-de-fase]] consolidado |
| `ORCHESTRATION` | `graph` | a convocação da fase e a pergunta do gate | quem foi convocado; a pergunta e as opções |
| `DELIVERABLE` | `graph` | o [[entregavel|entregável]] da sessão | o documento, o HTML quando há template, a [[verificacao]] e a degradação |
| `ORCHESTRATION` | `loop` | uma decisão do orquestrador | a decisão (`DELEGATE`, `ADVANCE_STEP`, `REQUEST_HUMAN`, `FINISH`) |
| `TASK` | `loop` | a tarefa de um especialista com um método | o resultado, as citações |

### Como um passo é gravado

1. **Abre.** O passo é gravado como `RUNNING` e confirmado no banco antes de qualquer chamada ao modelo. Nessa mesma gravação o run é salvo com o dono da posse: se outro processo tomou a sessão ou alguém a interrompeu, isso aparece aqui.
2. **Confere.** Antes de cada chamada ao modelo, o motor relê o run: interrompido, para; limite de passos, tokens ou custo atingido, falha a sessão.
3. **Chama o modelo**, fora de qualquer transação.
4. **Fecha.** Numa transação só: o conteúdo vai para a tabela de artefatos, o passo vira `SUCCEEDED` (ou `FAILED`) e o run soma o uso. Se a sessão foi interrompida durante a chamada, o resultado é descartado.

### Lugares fixos por fase (motor `graph`)

Cada fase tem um bloco de 10.000 posições na sequência, e cada coisa tem lugar fixo dentro do bloco:

| Posição no bloco | O quê |
|---|---|
| 0 | a convocação |
| 1 a 999 | as lentes, uma por assento |
| 1.000 a 9.997 | os turnos de debate |
| 9.998 | a pergunta do gate (só na fase que pausa) |
| 9.999 | o fechamento da fase |

O entregável fica na primeira posição depois do último bloco. Como as lentes rodam em paralelo e cada uma grava o seu passo, os lugares fixos garantem que duas nunca disputem a mesma posição. Além da posição, cada passo tem uma chave legível, como `<run>:<fase>:lens:<assento>/<agente>`, e é por ela que a retomada o encontra.

### Tentativas

Um passo deixado `RUNNING` por um processo que caiu é refeito, e cada refação soma uma tentativa. O teto é `MAX_STEP_ATTEMPTS` (3). Passado o teto:

- no `graph`, a lente vira uma contribuição "indisponível" e a fase segue degradada; a convocação cai em "todos os assentos"; a pergunta do gate fica em branco;
- no `loop`, a sessão falha com `max_step_attempts_exceeded`.

### O que fica no passo e o que vai para o artefato

O passo guarda o recibo: tipo, fase, quem falou, estado, tentativas, tokens e custo, versão do prompt, um resumo de até 800 caracteres e as citações. O conteúdo inteiro (o texto da lente, a fase consolidada, o entregável, a convocação) vai para `orch_artifact`, e o passo aponta para ele. No `loop`, a decisão do orquestrador fica no próprio passo.

### Retomar é reler o banco

O motor `graph` usa o LangGraph só para desenhar o caminho; não usa o checkpointer dele. Ao retomar, o motor relê os passos fechados: as fases com `PHASE` fechado entram como fases prontas, e as lentes e turnos já fechados da fase corrente entram como feitos. O grafo recomeça dali.

### Rodar de novo e refazer

- **Rodar de novo** (sessão com erro ou interrompida) mantém os passos. No `graph`, os passos que a parada deixou `FAILED` numa fase ainda aberta voltam a `RUNNING` para serem refeitos; os de fases fechadas ficam.
- **Refazer** 🎯 (depois da entrega; spec `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`) vai criar outra sessão e copiar para ela os passos das fases anteriores, com chave nova e a marca de qual passo original copiou. Passo copiado não conta no limite nem no custo da nova versão. Ver [[linhagem]].

## Limites de hoje

| O quê | Estado |
|---|---|
| Retomada pelos passos, sem reexecutar o que fechou | ✅ |
| Tokens e custo por passo | ✅ |
| Passo por especialista, com métodos abertos e fontes recebidas | ✅ no `graph` |
| Tokens de uma chamada em voo quando o processo cai | 🟡 não entram no uso do run: o passo é refeito e só a nova chamada é somada |
| `max_steps` conta todo passo do `graph` (convocação, lentes, pergunta, fase) | 🟡 squads grandes chegam perto de 50; não há aviso antes |
| Recibo nomeado por contribuição para o cliente | 🎯 |

## Relações

- [[sessao]]: o run a que o passo pertence.
- [[executor]]: quem roda e retoma pelos passos.
- [[motor]]: cada motor grava tipos diferentes.
- [[artefato-de-fase]]: o conteúdo do passo `PHASE`.
- [[chaves-da-sessao]]: limites e uso que os passos somam.
- [[05-procedencia]]: o passo é parte do rastro de quem disse o quê.

> [!example]- Para devs e agentes de IA
> **Tabela** `ai_crew.orch_run_step`: `id`, `run_id`, `sequence` (UNIQUE com `run_id`), `kind` (CHECK `ck_orch_run_step_kind`), `workflow_step_key` (a fase, ou `__deliverable__`), `status` (`RUNNING`/`SUCCEEDED`/`FAILED`), `idempotency_key` (unique global), `decision` (JSONB, só `loop`), `participant_key`, `participant_version`, `method_key`, `result_summary` (≤ 800), `citations` (text[]), `artifact_id` (FK para `orch_artifact`, `use_alter`), `usage` (JSONB), `attempts`, `error`, `prompt_version`, 🎯 `copied_from_step_id` (`v4_0021`, AD-45, a criar; spec 43 §4.1), `started_at`, `finished_at`.
>
> **Chaves.** `loop`: `"{run}:{sequence}"` (`idempotency_key_for`). `graph`: `phase_idempotency_key` → `"{run}:{fase}:{lens|turn|phase|deliverable|orchestration}[:partes]"`. Partes: `LENS` = `role_id, expert_key`; `TURN` = `rodada, role_id, expert_key`; `ORCHESTRATION` = `convene` ou `gate_question`; `PHASE` e `DELIVERABLE` sem partes (`DELIVERABLE` usa a fase `__deliverable__`).
>
> **Sequências** (`phases/steps.py`): `PHASE_SEQUENCE_BLOCK=10_000`, `CONVENE_SLOT=0`, `LENS_SLOT_BASE=1`, `TURN_SLOT_BASE=1_000`, `GATE_QUESTION_SLOT=9_998`, `PHASE_SLOT=9_999`; `deliverable_sequence(n)=n×10_000`.
>
> **Ciclo** `PhaseSteps.begin` (acha pela chave; `SUCCEEDED` → `cached`; `RUNNING` → `retry()` ou `exhausted`; ausente → insere) → `guard` (relê o run; `RunStopped` se não `RUNNING`; `check_limits` com o uso em voo; `enforce_limits=False` no entregável) → chamada → `succeed`/`record_usage`/`fail_run`. Transações retentadas até 20 vezes em `ConcurrentModificationError`, porque lentes paralelas gravam a mesma linha de run.
>
> **Limites** (`domain/services/run_limits.py`): `steps_executed` conta passos terminados (🎯 sem os de `copied_from_step_id`: o desconto da cópia é da AD-45, a criar, spec 43); `attempts_exhausted` usa `MAX_STEP_ATTEMPTS`; `count_delegations` e `detect_loop` só no `loop`.
>
> **Rerun** (`session_actions._reopen_cut_steps`): `FAILED` de fase não fechada → `reopen_for_rerun()` (mantém `attempts`). `resumed_from_phases` = número de `PHASE` fechados (`graph`) ou `current_step_index` (`loop`).
>
> **Armadilhas.** A convocação e a pergunta do gate são `ORCHESTRATION` por fase, mas ficam fora de `PHASE_SCOPED_KINDS`: o `loop` ainda abre `ORCHESTRATION` por `sequence`. A escolha da convocação mora no artefato, não em `decision`, porque `decision` é tipada como a decisão do `loop` e entra em `run_limits` (AD-26). Kinds do `graph` vieram em `v4_0002` (`LENS`, `PHASE`, `TURN`); `DELIVERABLE` em `v4_0003_deliverable_chat`, na onda do entregável.
