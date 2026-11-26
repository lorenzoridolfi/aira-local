---
tipo: entidade
tags: [execucao, orquestrador, v4]
aliases: [Orquestrador, Orchestrator, Facilitador, Título do orquestrador, Condução]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/convene_prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/gate_prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/convene/convene_system.v2.txt
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/generic_tasks.v1.json
  - apps/api-ai-squad/app/modules/orchestration/application/engine/client_layer.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/orchestrator_turn.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/context_builder.py
  - apps/api-ai-squad/app/modules/orchestration/domain/convocation.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py
  - apps/api-ai-squad/app/modules/orchestration/domain/decision.py
  - apps/api-ai-squad/app/modules/orchestration/domain/services/decision_validator.py
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/llm/routing.py
  - apps/api-ai-squad/docs/decisions.md (MAP-1, MAP-2, MAP-3, AD-24, AD-26, AD-30, AD-32)
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/termos.md
---

# Orquestrador

> [!abstract] Em uma frase
> O orquestrador é a voz que conduz a [[sessao|sessão]]: abre o enquadramento, escolhe quem do elenco trabalha em cada fase, junta o que os especialistas disseram, escreve a síntese e, quando a fase para, formula a pergunta para a pessoa.

## Para que serve

Num squad, os especialistas olham o desafio cada um pela sua lente e não se veem. Alguém precisa dar forma ao conjunto: dizer qual é o problema, decidir quem fala em cada fase, transformar cinco contribuições num registro só e, no fim, escrever a conclusão. Esse é o orquestrador. Ele não é um [[agente]] do acervo: é uma peça do próprio [[squad]], com título próprio ("Orquestrador" por padrão; o squad pode renomeá-lo, por exemplo "Facilitador Estratégico").

## Como funciona

O que o orquestrador faz depende do [[motor]]. Nas sessões do produto (motor `graph`), ele trabalha em seis momentos.

### No motor `graph`

| Momento | Quando | O que ele faz |
|---|---|---|
| **Enquadramento** | fase de triagem (`frame-challenge`) | lê o desafio (e o contexto dos anexos) e escreve o briefing da sessão, sozinho. O briefing é o que as consolidações seguintes leem como referência |
| **Convocação** | antes de toda fase com especialistas | escolhe quais assentos trabalham nessa fase e dispensa os outros com motivo. Vê o repertório de cada candidato, mas não escolhe método: quem escolhe o [[metodo]] é o especialista |
| **Consolidação** | depois das lentes da fase | conforme a fase pede: `synthesize` reescreve tudo num registro novo; `record` escreve um cabeçalho curto e anexa as contribuições na íntegra; `none` dispensa o orquestrador e junta as contribuições como vieram |
| **Debate** | fase em turnos (`round-robin`) | os especialistas falam em roda, cada um lendo as falas anteriores; no fim o orquestrador consolida o debate |
| **Fase sem especialistas** | fase de convergência sem ninguém sentado | consolida as fases anteriores sozinho; se a fase pede o sintetizador do squad, ele roda como a única lente e o orquestrador consolida |
| **Síntese** | fase `synthesis` | escreve a conclusão, lendo as três últimas fases inteiras e as anteriores resumidas |
| **Pergunta do gate** | quando a fase marcada para validação fecha | formula UMA pergunta com 2 a 4 opções sobre o que a fase produziu; ver [[validacao-humana]] |

Exemplo, no Comitê de Oportunidades ([[opportunity-committee]]): o "Facilitador Estratégico" escreve o Setup & Enquadramento sozinho; na Geração de Ideias convoca, digamos, três dos quatro assentos listados e dispensa o quarto por repetir um ângulo; consolida a Leitura Setorial em modo `record` (cabeçalho e as contribuições inteiras); e escreve a Síntese Executiva.

### O que ele vê e o que os especialistas não veem

| Informação | Orquestrador | Especialistas (lentes) |
|---|---|---|
| Contexto comum do squad e postura | ✅ | ✅ |
| Camada do cliente, quando o squad personaliza ([[camada-do-cliente]]) | ✅ | ✅ (entra no contexto comum) |
| Contexto estratégico e cadeia de objetivo (objetivo, decisão, verdade) | só na convocação | ❌ nunca |
| Repertório de cada candidato (métodos, descrição) | só na convocação | cada um vê o próprio |
| Persona do especialista | ❌ (na convocação vê só descrição e arquétipo) | ✅ a própria |

O contexto estratégico existe para que quem conduz saiba aonde a sessão quer chegar, e para que os especialistas não escrevam em direção a isso. Na v4 ele chega ao orquestrador apenas no momento de convocar: as consolidações, a síntese e a pergunta do gate não o recebem.

### No motor `loop`

O orquestrador é quem decide a cada volta. Ele recebe a etapa atual (objetivo, critério de conclusão, orientação), o catálogo de pares especialista e método permitidos ali, a entrada, os dossiês e o histórico, e responde uma decisão:

| Decisão | O que acontece |
|---|---|
| `DELEGATE` | um especialista executa um método com as instruções dadas |
| `ADVANCE_STEP` | passa para a etapa seguinte (depois da última, conclui) |
| `REQUEST_HUMAN` | abre uma pergunta para a pessoa e para a sessão |
| `FINISH` | encerra a sessão |

"A LLM decide, o código controla": o par precisa estar no catálogo, as delegações da etapa têm teto, e a mesma delegação repetida demais vira `loop_detected`. Resposta inválida volta ao modelo com o erro. Nenhuma tela cria sessão `loop` hoje.

## O que a pessoa vê na tela

- No Squad Studio, o bloco do orquestrador tem o **Título do orquestrador** e as orientações de condução por fase (ver [[chaves-do-squad]] e [[chaves-da-fase]]).
- Na sala, o título aparece como autor do enquadramento, das consolidações e da síntese na aba Arquivos, e a pergunta do gate aparece no card de validação.
- A convocação não aparece na tela: quem foi dispensado e por quê fica no banco, fora do alcance da sala.

## Limites de hoje

| O quê | Estado |
|---|---|
| Enquadramento, convocação, consolidação, debate, síntese e pergunta do gate (`graph`) | ✅ |
| Convocar escolhe assentos, não métodos (AD-30 revisou a AD-26) | ✅ |
| Contexto estratégico só na convocação | 🟡 a síntese não o recebe |
| Modelo próprio do orquestrador por squad | 🪦 o motor antigo tinha; na v4 todo orquestrador roda no deployment configurado do ambiente |
| Ciclo com decisão (situar, decidir, convocar, receber, conferir, registrar) no motor das sessões | 🟡 no `graph` a sequência é fixa e ele só decide quem convoca; o ciclo com decisão existe no `loop`, sem tela |
| Refazer, aprofundar ou consultar um só por decisão própria | 🎯 |
| Regra de "não dar veredito" na consolidação | 🟡 sempre aplicada: o modo da primitiva não chega ao motor |

## Relações

- [[squad]]: onde o título e a condução são declarados.
- [[fase]]: diz em que momento ele atua e com que orientação.
- [[forma-de-interacao]]: decide o caminho da fase e, com ele, o papel do orquestrador.
- [[artefato-de-fase]]: o que ele escreve ao consolidar.
- [[validacao-humana]]: a pergunta do gate.
- [[motor]]: as duas formas de conduzir.
- [[03-execucao]]: onde cada momento entra.

> [!example]- Para devs e agentes de IA
> **`graph`** (`application/engine/phases/service.py`): `run_orchestrator_phase` (enquadramento `frame-challenge`, síntese `synthesis`, fase sem membros, ou o sintetizador como lente única via `_binda_synthesizer`), `convene` (+`_ask_convocation`, `_finish_convocation`), `consolidate`, `round_robin_turn` + `consolidate_debate`, `close_phase` + `_gate_question`. Todas as chamadas de fase usam `LlmCallRole.ORCHESTRATOR` com `system = orchestrator_system(plan)` (título, idioma, contexto comum, postura) e são contadas no passo `PHASE` (`_phase_call` + `record_usage`).
>
> **Convocação** (AD-26 revista pela AD-30): esquema `phase_convocation` (`CONVENE_SCHEMA`: `convocados[].assento`, `dispensados`, `justificativa`), prompts `engine/prompts/convene/convene_system.v2.txt` e `convene_user.v2.txt`, contexto estratégico por `convene_strategic.v1.txt` (`squad_version.context_strategic`, `objective_*`). Validação em `domain/convocation.py`: só candidatos da fase, ao menos um, candidato único sempre convocado. Inválida → refeita com o erro até `SESSION_CONVENE_MAX_ATTEMPTS` (3); esgotou ou `LlmError` → todos os assentos; `LlmTerminalError` → run `FAILED` (`llm_provider_unavailable`). Gravada como passo `ORCHESTRATION` no slot 0 da fase, escolha no `orch_artifact` (formato 2). Evento `decision.made` sem justificativa. `SESSION_CONVENE=false` → todos, sem passo.
>
> **Tarefas.** `squad_phase.tasks`: chave `orchestrator` (condução), `orchestrator_auto` (modo autônomo, vence quando existe), demais chaves por assento (`expert_key` antes de `role_id`). O `graph` roda sempre com `auto=True`: fase com `gate` e sem `orchestrator_auto` recebe `auto_gate_guidance.v1.txt`. Sem tarefa autorada, valem as genéricas de `generic_tasks.v1.json` (`orchestrator_phase_tasks`, `orchestrator_phase_default`).
>
> **Contexto estratégico.** Lido para `SessionPlan.strategic` (`StrategicContext`); usado só em `ConvenePromptBuilder.system`. `orchestrator_system` e `lens_system` não o leem. A camada do cliente é anexada a `SessionPlan.context` por `PersonalizedSessionCatalog` (`engine/client_layer.py`), então chega aos dois.
>
> **Modelo.** `infrastructure/llm/routing.py`: `ORCHESTRATOR`, `AUTHORING` e `TRIAGE` rodam no deployment do orquestrador (`CREW_AZURE_OPENAI_MODEL`, AD-23); participantes no deployment de participante. Nenhum modelo por squad é lido (MAP-3).
>
> **`loop`** (`orchestrator_turn.py`, `context_builder.py`): 3 mensagens (sistema; etapa + catálogo + entrada + dossiês; histórico + delegações restantes), histórico cortado por `ORCHESTRATOR_HISTORY_MAX_CHARS` (12000). `decision_validator.py`: `DELEGATE` exige par permitido e delegações restantes; `REQUEST_HUMAN` exige a pergunta em `instructions`. Etapa sem participantes só aceita `ADVANCE_STEP`/`REQUEST_HUMAN`/`FINISH` (MAP-1). `squad_phase.hitl` no `loop` é só um sinal no prompt (MAP-4).
>
> **Vocabulário.** "Orquestrador" na tela e no código; "facilitador" só se o squad renomear o título (`aira-ux-writing`, termos, 10/09/2026).
