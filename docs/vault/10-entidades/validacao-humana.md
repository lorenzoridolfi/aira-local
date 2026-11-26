---
tipo: entidade
tags: [sessao, sala, studio, v4]
aliases: [Validação humana, HITL, human in the loop, gate, pausa da fase, A fase tem validação humana (HITL)?, pergunta do gate, GateQuestion, paused_gate, pausa_obrigatoria, Manual/Auto]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/decisions.md (AD-32, AD-33)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (gate pelo chat, AD-43 a criar)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (roteiro de chat, AD-39 a criar)
  - .specs/features/api-ai-squad-v4-hitl-pausa-da-fase/spec.md
  - .specs/features/api-ai-squad-v4-hitl-pausa-da-fase/context.md
  - .specs/features/api-ai-squad-v4-hitl-pausa-da-fase/design.md
  - apps/api-ai-squad/app/modules/orchestration/domain/human.py
  - apps/api-ai-squad/app/modules/orchestration/domain/gate_question.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_text.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/gate_prompts.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/gate/gate_question.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/application/engine/context_builder.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_actions.py
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/tables.py
  - apps/api-ai-squad/app/bootstrap/settings.py
  - apps/web/src/features/aira-squad/studio/compose/sections/HumanInteractionChoice.tsx
  - apps/web/src/features/aira-squad/studio/compose/sections/PhaseSection.tsx
  - apps/web/src/features/aira-squad/studio/compose/phase-run-mode.ts
  - apps/web/src/features/aira-squad/studio/lib/validacao-humana.ts
  - apps/web/src/features/aira-squad/studio/lib/use-studio-methods.ts
  - apps/web/src/features/aira-squad/components/GateChatCard.tsx
  - apps/web/src/features/aira-squad/components/CanvasShell.tsx
  - apps/web/src/features/aira-squad/lib/gate-readout.ts
  - apps/web/src/features/aira-squad/lib/chat-composer.ts
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/lib/env.ts
  - D:/Git/aira-v1/skills/aira-ux-writing/KNOWLEDGE.md
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/sala.md
---

# Validação humana

> [!abstract] Em uma frase
> A validação humana (HITL, *human in the loop*) é a parada que o autor do squad marca numa fase: quando essa fase termina, a sessão para, o orquestrador faz uma pergunta objetiva sobre o que a fase produziu, e o squad só segue depois que a pessoa responde, aprova ou descreve um ajuste.

> [!info] Onde isto está
> 🎯 = alvo: o motor ainda não faz. O motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`).
>
> A pausa da fase, a pergunta do gate (AD-32) e a vaga presa na fila (AD-33) **já estão na develop**. É 🎯 só o que passa pelo chat novo: responder o gate escrevendo no chat com o classificador (AD-43, spec `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md` §5, "No gate") e as linhas de gate do roteiro de chat (AD-39, spec `docs/handoff-backend/41-chat-da-sala-no-v4.md`).

## Para que serve

Algumas decisões não podem ficar só com os agentes. Um exemplo: no Comitê de Oportunidades, o problema e os critérios definidos no enquadramento viram as colunas da matriz de decisão lá na frente. Se estiverem errados, todo o resto sai errado. A validação humana põe a pessoa no ponto certo do processo, antes de o erro se espalhar.

Três ideias resumem o comportamento de hoje:

- **Quem decide onde parar é o autor do squad**, no [[squad-studio|Squad Studio]], fase por fase. A pessoa que roda a sessão não liga nem desliga a pausa.
- **A pausa vem com uma pergunta.** Em vez de só "aprove para seguir", o orquestrador formula uma pergunta com 2 a 4 opções concretas, a primeira sendo a recomendada.
- **A resposta vira instrução para o resto da sessão.** O que a pessoa escolhe ou escreve entra no material das fases seguintes como um ajuste que vale acima do que a fase produziu.

> [!note] O que mudou
> Até outubro a sessão tinha um modo **Auto/Manual**: em Auto as fases opcionais não paravam. Esse modo não existe mais na v4. Hoje a pausa depende só do que está marcado na fase. O seletor saiu da tela em 16/10/2026 e a rota que o gravava não existe na v4.

## Como funciona

```mermaid
sequenceDiagram
    participant A as Autor (Squad Studio)
    participant M as Motor
    participant O as Orquestrador
    participant P as Pessoa (sala)
    A->>M: marca a fase com validação humana
    M->>M: roda a fase inteira e fecha o registro
    M->>O: pede a pergunta do gate sobre o registro
    O-->>M: pergunta com 2 a 4 opções (ou nada, se falhar)
    M->>P: sessão parada, card com a pergunta
    Note over M: a sessão segura a vaga do cliente na fila
    P->>M: escolhe opções, escreve um ajuste ou aprova
    M->>M: volta para a fila e segue da fase seguinte com o ajuste
```

1. **O autor marca a fase.** No Squad Studio, cada fase tem o cartão "A fase tem validação humana (HITL)?". Ligado, a fase passa a parar.
2. **A fase roda inteira.** A pausa acontece **depois** da fase, nunca no meio: o que se valida é o registro que ela fechou (o [[artefato-de-fase]]).
3. **O orquestrador formula a pergunta.** Uma chamada ao [[orquestrador]] lê o desafio, a condução da fase (quando o autor escreveu uma) e o registro, e devolve UMA pergunta com 2 a 4 opções. Cada opção tem um rótulo curto e uma frase sobre o que muda se for escolhida. A primeira é a recomendada. Quando faz sentido marcar várias, a pergunta é de escolha múltipla. "Outro" nunca é opção: a pessoa sempre pode responder em texto.
4. **A sessão espera.** Ela fica "aguardando" na biblioteca, a fase seguinte aparece como pendente no plano, e nada mais roda. Enquanto espera, a sessão **ocupa a vaga do cliente na fila**: outra sessão do mesmo cliente só começa depois que esta for respondida ou interrompida.
5. **A pessoa responde.** Ela pode clicar numa opção, marcar várias e continuar, escrever no chat ou só aprovar. 🎯 O que escreve no chat vai passar pelo classificador do [[chat-da-sessao]] (AD-43, spec 43): uma pergunta é respondida sem retomar a sessão; um ajuste ou um contexto novo vira o ajuste do gate e retoma. Hoje o gate se responde pelo card.
6. **O ajuste entra nas fases seguintes.** O texto aprovado é acrescentado logo depois do registro da fase pausada, sob o título "Ajuste do facilitador (substitui o acima)". Ele nunca é resumido junto com a fase antiga, então continua visível para todas as fases seguintes, para o enquadramento e para o [[entregavel]]. Aprovar sem texto não acrescenta nada.
7. **A sessão volta para a fila** e segue da fase seguinte à pausada. A fase pausada não roda de novo nem pausa de novo.

### Exemplo: Comitê de Oportunidades

Segundo a spec de 15/10/2026 (banco local daquele dia), o [[opportunity-committee|Comitê de Oportunidades]] tem a fase *Setup & Enquadramento* marcada para pausar. A sessão fecha o enquadramento e para com uma pergunta sobre o problema e os critérios. A *Priorização*, que tem o marco de "vencedora", **não** pausa enquanto o autor não ligar a validação nela: só o dado da fase manda.

### Regras de borda

| Situação | O que acontece | Estado |
|---|---|---|
| Fase marcada que fecha normalmente | pausa depois de fechar | ✅ |
| Última fase marcada | pausa também (revisão de 22/10/2026); aprovada, a sessão vai direto ao entregável | ✅ |
| Fase pulada | não pausa (não tem registro para validar) | ✅ |
| O orquestrador falha ao formular a pergunta, ou responde fora do formato | a sessão pausa sem pergunta, com o card "Aprovar e continuar"; nunca cai por isso | ✅ |
| O provedor de LLM recusa de vez (chave, cota) na hora da pergunta | a sessão falha, como em qualquer chamada do motor | ✅ |
| A pessoa interrompe a sessão parada no gate | a sessão é interrompida e o pedido aberto se fecha; a vaga da fila é liberada | ✅ |
| Ninguém responde | a sessão espera indefinidamente, segurando a vaga | 🟡 sem prazo de expiração |
| Recarregar a página ou chegar no meio | a sala reabre o mesmo card | ✅ |

### Os três tipos de pausa

O card sem pergunta muda de título conforme o marco da fase (`gate` no banco):

| Marco da fase | Título do card | Linha de apoio |
|---|---|---|
| `framing` | Valide o problema e os critérios | Os critérios viram as colunas da matriz de decisão mais adiante. Ajuste antes de o squad divergir. |
| `winner` | Confirme a ideia vencedora | O squad recomendou uma vencedora. Confirme ou escolha outra antes da etapa final. |
| qualquer outro, ou nenhum | Revise a fase antes de seguir | O squad pausou nesta fase para sua validação. Aprove ou descreva um ajuste. |

O marco só muda o texto. Quem decide se a fase pausa é a marcação de validação humana.

## O que a pessoa vê na tela

### No Squad Studio (quem monta o squad)

No painel de cada fase, depois de "Quem participa" e da forma de interação, fica o cartão com o interruptor **"A fase tem validação humana (HITL)?"**, desligado por padrão. O nome acessível do cartão é "HITL da fase N · nome da fase".

- Ligado, a fase grava `manual` e passa a pausar.
- O checkbox **"A validação é obrigatória para o usuário"** (que gravaria `sempre`) está **escondido na V1**: ele só existia para diferenciar do modo Auto, que saiu. Uma fase que já tem `sempre` gravado continua pausando, igual a `manual`.
- O cartão tem código para **sugerir** ligar a validação quando alguém na fase pode usar um [[metodo]] que pede o usuário ("{Agente} pode usar {Método}, que pede validação do usuário." e o botão **Ligar validação**). Na v4 essa sugestão **não aparece**: a estante de métodos que o Studio carrega da API não traz o campo de validação do método. Ver Limites.

### Na sala da sessão (quem roda)

- **O véu.** A janela de arquivos escurece e mostra o aviso **"O squad precisa da sua validação no chat."** com o botão **Responder**, que leva ao chat e foca a pergunta. O X (**Fechar aviso**) tira o véu para ler o documento em validação.
- **O card no chat, com pergunta.** A pergunta como título e uma linha por opção (rótulo e o que muda). Em escolha única, o clique já responde. Em escolha múltipla, as opções acumulam e o botão é **Continuar** (**Retomando…** enquanto envia). Respondido, o card vira o registro **"Respondido · rótulo"** (vários rótulos separados por "; ").
- **O card no chat, sem pergunta.** O título do tipo de pausa, a linha de apoio e **Aprovar e continuar**. Respondido, vira **"Aprovado"** ou **"Aprovado · nota"**.
- **O campo do chat** diz o que fazer: **"Escolha no card ou responda aqui…"** (com pergunta) ou **"Aprove no card ou descreva um ajuste…"** (sem pergunta), e fecha com **"Retomando…"** enquanto a resposta vai.
- 🎯 **Um ajuste escrito no chat** (a tela existe; o motor é 🎯) vai receber a resposta "Ajuste registrado na fase {nome}. O squad segue daqui com ele." e o card vira registro.

## Limites de hoje

| Limite | Estado |
|---|---|
| Sem prazo: uma sessão esquecida no gate segura a vaga do cliente na fila até alguém responder ou interromper | 🟡 |
| `manual` e `sempre` pausam igual; o checkbox da obrigatória está escondido | 💤 `sempre` existe no banco e não muda nada |
| Sugestão de validação pelo método (`validacao-humana` do método): o banco e a ficha do método guardam o campo, mas o Studio não o lê da API, e o motor nunca o leu | 💤 |
| A vencedora (`winner`) da rota de aprovação existe, mas a sala não a usa: as opções marcadas vão como texto do ajuste | 💤 |
| No motor `loop` (o alternativo) a marcação da fase é só uma dica no prompt do orquestrador; quem pausa de verdade é o motor `graph`, o padrão | 🟡 |
| A pergunta é gerada uma vez; não há "pergunte de novo" | 🎯 |
| Modo Auto/Manual da sessão | 🪦 |

## Relações

- [[fase]]: a marcação mora na fase; é um campo dela.
- [[squad-studio]]: onde o autor liga a validação.
- [[orquestrador]]: quem formula a pergunta.
- [[sessao]]: o estado "aguardando" e a retomada são estados da sessão.
- [[chat-da-sessao]]: no gate, o chat também conversa e pode responder o gate 🎯.
- [[03-execucao]]: onde a pausa entra no fluxo do motor.
- [[04-injecao]]: como o ajuste entra no material das fases seguintes.
- [[roteiro-de-chat]]: as linhas de gate do roteiro testam o chat neste momento 🎯.
- [[validar-e-conversar]]: a jornada de quem valida.
- [[chaves-da-fase]]: a tabela de campos da fase.

> [!example]- Para devs e agentes de IA
> **Onde está.** Na develop (e nesta branch): a spec `api-ai-squad-v4-hitl-pausa-da-fase`, a pergunta do gate (AD-32) e a fila por tenant (AD-33, `v4_0016`). 🎯 A criar no motor: o `_adjust_gate` do chat (AD-43, spec 43 §5) e o `validacao_humana` do pedido do roteiro (AD-39, spec 41 §3.6). O `fasesDoRoteiro` é do front e existe.
>
> **Dado.** `ai_crew.squad_phase.hitl` = `nunca` | `manual` | `sempre` (enum `HumanReview`). O Studio grava pelo `PUT /squad/studio/squads/{slug}`: o corpo da fase traz `hitl: bool` e `gate_required: bool`, e `PanelPhaseIn._human_review()` (`admin/interfaces/http/compat/schemas.py`) traduz em `sempre` se `gate_required`, senão `manual` se `hitl`, senão `nunca`. Valor desconhecido no banco lê como `nunca` (`session_catalog._human_review`). O marco é `squad_phase.gate` (`framing`, `winner` ou outro).
>
> **Motor `graph`.** `PhaseSpec.human_review` e `PhaseSpec.pauses` (`domain/session_plan.py`); o cache do plano (`infrastructure/cache/session_codec.py`, versão `s5`) carrega o campo com default `nunca`. `SessionPhaseService.close_phase` (`application/engine/phases/service.py`) decide a pausa (inclusive a última fase, HITL-03 revista em 22/10) e chama `_gate_question` antes de `steps.succeed(..., pause_question=...)`. Na mesma transação: passo `PHASE` `SUCCEEDED`, índice avança, abre `orch_human_request` (`OPEN`, ligado ao passo da fase) e o run vai `RUNNING → WAITING_HUMAN`. O grafo termina (`close_phase → END`) e o executor solta a lease.
>
> **Pergunta do gate (AD-32).** Prompt `engine/prompts/gate/gate_question.v1.txt`, montado por `GatePromptBuilder` (`phases/gate_prompts.py`) com o system do orquestrador da sessão. Esquema estrito `pergunta_do_gate` (`domain/gate_question.py`): `{prompt, multi, options[{id, label, description}]}`, 2 a 4 opções conferidas no parse (o modo estrito recusa `minItems`), ids únicos. Papel `ORCHESTRATOR`, `max_output_tokens=600`. Gravada como passo `ORCHESTRATION` no slot `GATE_QUESTION_SLOT = PHASE_SLOT - 1` da fase (`phases/steps.py`), relida na retomada sem nova chamada. Erro não terminal ou saída fora do contrato grava `question: None` e o gate pausa sem pergunta; `LlmTerminalError` falha o run (LG-06). O texto do pedido humano é o `prompt` da pergunta, ou `"Revise a fase {nome} antes de seguir."` (`domain/human.gate_question`). Flag `SESSION_GATE_QUESTION` (padrão `true`; desligada, gate só com aprovar).
>
> **Stream e detalhe.** `GET /squad/v1/session/{id}/stream` emite `gate {kind, phase_id, question?}` uma vez por `request_id`, depois dos `phase`/`progress`, sem `ended`, e mantém o stream aberto (ping de 15 s). `kind = gate se em {framing, winner}, senão review` (`domain/human.gate_kind`). `GET /squad/v1/session/{id}` devolve `status: "awaiting"` e `paused_gate` (`SessionGate.to_json`). Com o run esperando, a fase do índice corrente é `pending` no plano (HITL-15). Nada de provider, modelo ou tokens nos frames.
>
> **Aprovação.** `POST /squad/v1/session/{id}/approve` `{adjustment?, winner?}` (`extra=forbid`, cada um até 20000 caracteres, escopo `runs:write`) → `{session_id, status: "running"}`. `ApproveSessionGateUseCase` (`use_cases/session_actions.py`): outro tenant ou inexistente 404; sem gate aberto 409; corrida perde na versão otimista do run (409). Grava a resposta com `compose_gate_answer`: `"Vencedora confirmada pelo facilitador: X."` e depois o ajuste; sem nada, a constante `GATE_APPROVED = "Aprovado sem ajuste."`, que o prior ignora. Run `WAITING_HUMAN → QUEUED` e `notify_quietly`. O front (`CanvasView.tsx`, `onAnswerGate`) manda só `adjustment` com os rótulos marcados juntos por `"; "`; nunca manda `winner`.
>
> **Onde o ajuste entra (HITL-05).** `domain/session_text.py`: `ADJUSTMENT_HEADING = "## Ajuste do facilitador (substitui o acima)"`, aplicado por `with_adjustment` e por `compose_prior(..., adjustments=...)` depois do corpo do bloco (direto ou resumido), com teto `prior_direct_max_chars`. Vale no prior das fases seguintes, no briefing e no entregável (`deliverable/inputs.py`). O chat do entregável indexado depois (`index_session` pelo detalhe) não leva o ajuste (TD-2a da AD-34).
>
> **Fila (AD-33).** `WAITING_HUMAN` conta como "em andamento": o índice único parcial `uq_orch_run_tenant_em_andamento` (`v4_0016`) impede outra run do tenant de começar. O cancelamento de run `WAITING_HUMAN` fecha o pedido (`HumanRequest.cancel`) e acorda o worker.
>
> **Motor `loop`.** `context_builder.py` (MAP-4) só põe um sinal no prompt ("esta etapa admite revisão humana; use REQUEST_HUMAN…"); a pausa depende de o orquestrador pedir. `/api/v1/runs/{id}/human-requests` continua listando o gate como pedido aberto.
>
> **Front.** Studio: `studio/compose/sections/HumanInteractionChoice.tsx` (título do interruptor, checkbox atrás de `RUN_MODE_TOGGLE_ENABLED = false` em `src/lib/env.ts`), `studio/compose/phase-run-mode.ts` (`PausaDaFase`, `setPausa`; o comentário do arquivo ainda fala do modo Auto). A sugestão por método está em `studio/lib/validacao-humana.ts` e depende de `StudioMethod.humanValidation`, que `metodosDaEstante` (`studio/lib/use-studio-methods.ts`) não preenche. Sala: `components/GateChatCard.tsx`, `lib/gate-readout.ts` (títulos), `components/CanvasShell.tsx` (`VeuDeValidacao`), `lib/chat-composer.ts` (placeholders).
>
> **Armadilhas.** (1) Não reintroduza o modo da sessão: o `POST /squad/v1/session` não tem campo `hitl`. (2) O `gate` da fase não pausa sozinho; quem pausa é o `hitl`. O `fasesDoRoteiro` do Studio (`studio/lib/roteiro-de-chat.ts`) conta `gate` como "para para validar", o que pode divergir do motor. (3) A pergunta é passo do run: entra no custo da sessão e no relatório de LLM.
