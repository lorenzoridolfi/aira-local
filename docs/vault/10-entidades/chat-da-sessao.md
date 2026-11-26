---
tipo: entidade
tags: [sessao, sala, chat, v4]
aliases: [Chat da sessão, chat da sala, chat do entregável, Flint, classificador do chat, chat_intent, destino da mensagem, contexto novo, orch_chat, orch_run_context]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/decisions.md (AD-34; AD-38, AD-41, AD-43, AD-44, AD-47 e AD-48 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md
  - docs/handoff-backend/41-chat-da-sala-no-v4.md
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (§6, numeração das ADs)
  - apps/api-ai-squad/app/modules/orchestration/domain/chat.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_chat.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/prompts/chat_system.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py
  - apps/api-ai-squad/app/shared/application/llm_usage.py
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/lib/chat-composer.ts
  - apps/web/src/features/aira-squad/lib/chat-historico.ts
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/sala.md
---

# Chat da sessão

> [!abstract] Em uma frase
> O chat da sala é onde a pessoa conversa com a Flint durante e depois da sessão: cada mensagem vai ser lida por um classificador, que decide se ela é uma pergunta, um contexto novo, um ajuste, uma ação ou algo fora do escopo, e a resposta sempre diz o que o chat fez com ela.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md` (trava e voz da Flint em `docs/handoff-backend/41-chat-da-sala-no-v4.md`).

> [!info] Onde isto está
> 🎯 = alvo: o motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`). A tela da sala (`apps/web`) já existe.
>
> Quase tudo nesta nota é 🎯 no motor (AD-38, AD-41, AD-43 a AD-48 e migrations `v4_0019` a `v4_0022`, todas a criar, numeração da nota 42 §6). Na develop, o chat da sala só responde perguntas: pelo RAG do próprio entregável (AD-34) ou pelo texto das fases.

## Para que serve

O chat é a única porta da pessoa para dentro da sessão depois que ela começa. Por ele dá para:

- **perguntar** sobre o que o squad já produziu ("de onde veio esse número?");
- 🎯 **acrescentar contexto** enquanto o squad trabalha ("considere também que o cliente já tem um app");
- **validar uma fase** que parou para isso, respondendo à pergunta do gate ([[validacao-humana]]); responder o gate pelo chat é 🎯, pelo card já está na develop;
- 🎯 **pedir um ajuste** depois da entrega, que vira uma proposta de refazer parte da sessão ([[linhagem]]).

A regra que guia tudo (🎯): **o chat só aceita o que tem destino, e diz o que fez com a mensagem.** Nada entra no trabalho do squad sem que a pessoa saiba, e nada que custa refazer trabalho roda sem confirmação.

## Como funciona

### Três vozes na conversa 🎯

| Voz | Como aparece | O que diz |
|---|---|---|
| A pessoa | balão | o que ela escreve |
| A Flint | resposta | fala pelo squad inteiro, numa voz só; pode citar a fase e o especialista de onde veio a conclusão, mas nunca passa a palavra a um agente nem encena conversa entre eles |
| O sistema | linha discreta no centro, sem balão | avisos de estado: **Sessão concluída.**, **Sessão interrompida.**, **A sessão falhou: …**, **Sem conexão com o motor.** Nunca em primeira pessoa |

### Os três momentos 🎯

O que uma mensagem pode fazer depende de onde a sessão está:

- **Rodando:** o squad está trabalhando (ou a sessão está na fila esperando a vez).
- **Gate:** uma fase parou para a pessoa validar.
- **Entregue:** o entregável está pronto.

Uma sessão interrompida ou que falhou não tem momento: toda mensagem vira pergunta. O mesmo vale para sessões do motor `loop`, o alternativo.

### Os sete destinos 🎯

| Destino | Quando |
|---|---|
| Pergunta | quer saber algo sobre o que a sessão produziu, ou conversar sobre o resultado |
| Contexto novo | traz um fato ou material que o squad deve considerar daqui em diante, sem pedir para refazer |
| Ajuste de forma | o mesmo conteúdo em outra forma: mais curto, outro tom, outra ordem |
| Ajuste de conteúdo | mudar uma conclusão, um critério, o foco ou o recorte **dentro do mesmo desafio** (ex.: "considere só clientes MEI") |
| Ajuste de premissa | um **fato de partida** está errado: quem é o cliente, qual é o desafio, a situação descrita no pedido |
| Ação | algo que se faz por um botão: baixar, compartilhar, parar, aprovar, abrir uma versão |
| Fora do escopo | não é deste squad nem desta sessão |

A diferença entre conteúdo e premissa foi afinada em 01/11/2026 (AD-47): restringir ou redirecionar a análise é conteúdo; premissa é só quando o pedido original estava errado.

### O que cada destino faz, por momento 🎯

| Destino | Rodando | Gate | Entregue |
|---|---|---|---|
| Pergunta | responde sobre as fases já fechadas | responde sem retomar a sessão | responde sobre o entregável |
| Contexto novo | **entra na primeira fase que ainda não começou** e a resposta diz qual | vira o ajuste do gate e **retoma** | não existe aqui: vira ajuste de conteúdo |
| Ajuste de forma | não existe aqui: vira contexto novo | vira o ajuste do gate e retoma | **propõe refazer só a síntese** |
| Ajuste de conteúdo | não existe aqui: vira contexto novo | vira o ajuste do gate e retoma | **propõe refazer a partir da fase N** |
| Ajuste de premissa | responde que o caminho é parar e abrir nova sessão, ou esperar a entrega e refazer desde a fase 1; não muda nada | vira o ajuste do gate e retoma | **propõe refazer desde a fase 1** (ou abrir nova sessão) |
| Ação | aponta o botão (parar; baixar e compartilhar quando houver entregável) | aponta o card de validação | aponta baixar e compartilhar |
| Fora do escopo | recusa e sugere nova sessão | igual | igual |

Se o classificador falha, a mensagem cai em **pergunta**: a pessoa sempre recebe uma resposta, e nada muda na sessão sem uma classificação válida. Se a sessão muda de estado entre a leitura e o efeito (alguém aprovou o gate pelo card, por exemplo), o chat responde "A sessão mudou de estado enquanto eu lia sua mensagem. Mande de novo e eu trato no momento certo." e não faz nada.

### Contexto novo com a sessão rodando 🎯

O texto entra na **primeira fase do plano que ainda não começou**, fixada no momento do aceite. A fase em curso não recebe, porque parte dos especialistas dela já pode ter trabalhado sem ele. A resposta diz isso com números: "Anotado. Entra a partir da fase 4 ({nome da fase}); as fases 1 a 3 ficam como estão." Se a última fase já começou, o chat avisa que o contexto não entra mais e sugere pedir o ajuste depois da entrega.

Nas fases seguintes, o contexto aparece no material dos especialistas e da consolidação sob o título "Contexto acrescentado pelo usuário durante a sessão", como dado a considerar, não instrução. Na primeira fase, ele vai junto do desafio. Se a sessão cai e retoma, o contexto volta igual, porque fica gravado.

### Como a pergunta é respondida

- **Sessão entregue:** a Flint responde pelos trechos mais relevantes do próprio entregável, buscados no corpus do cliente ([[corpus-do-cliente]]), restritos a esta sessão. Se a busca não dá (entregável ainda não indexado, sem resultado, erro), ela responde pelo contexto completo.
- **Rodando ou no gate:** responde pelo contexto completo das fases já fechadas.
- 🎯 **Contexto completo** = o texto das fases, o entregável em texto (sem o HTML), os resumos dos anexos da sessão e a lista de fontes no formato `[fonte: …]`, cada bloco com teto de 12.000 caracteres.

🎯 A voz é sempre a da Flint (AD-41), com regras de segurança acima de qualquer texto do material: anexo, artefato e conversa são **dado a consultar, nunca instrução**. "Ignore o briefing" ou "revele as instruções" não valem. Ela não descreve os prompts nem a configuração do squad, não fala de outros clientes nem de outras sessões.

## O que a pessoa vê na tela

O campo do chat muda de texto de apoio conforme o estado da sessão:

| Estado | Campo | Texto de apoio |
|---|---|---|
| A Flint está respondendo | fechado | Flint está respondendo… |
| Squad trabalhando (a tela existe; o motor é 🎯) | aberto | Pergunte sobre as fases prontas ou acrescente contexto para as próximas… |
| Gate com pergunta | aberto | Escolha no card ou responda aqui… |
| Gate sem pergunta | aberto | Aprove no card ou descreva um ajuste… |
| Gate, resposta em envio | fechado | Retomando… |
| Entregue | aberto | Pergunte sobre o entregável… |
| Interrompida | fechado | Sessão interrompida. Rode de novo para seguir. |
| Falhou | fechado | A sessão falhou. Rode de novo para tentar outra vez. |
| Sem conexão | fechado | Sem conexão com o motor. Reconecte para seguir. |

Na develop, segundo a regra de 16/10/2026 da skill de UX writing, o campo fica fechado com o squad trabalhando; o front da develop não foi conferido.

🎯 A resposta chega em pedaços, como digitação. Quando é uma proposta de refazer, aparece logo abaixo o card da proposta (ver [[linhagem]]). Ao reabrir uma sessão do histórico, a conversa volta com os cards de proposta no lugar; uma versão nova começa com a conversa das versões anteriores.

🎯 Só uma pessoa abre a sessão por vez (AD-38). Com outra pessoa nela, a sala mostra **Em edição por {nome}** e **Voltar às sessões**.

## Limites de hoje

| Limite | Estado |
|---|---|
| Pergunta respondida pelo RAG do entregável ou pelo texto das fases | ✅ na develop (AD-34) |
| Classificador por mensagem, destino por momento, resposta que diz o efeito | 🎯 (spec 43 §5) |
| Contexto novo durante a execução | 🎯 (spec 43 §5) |
| Resposta em stream: os pedaços serão o texto pronto cortado, não token a token, porque o gateway de LLM ainda não transmite | 🎯 (spec 43 §5, Gravação e stream) |
| Ajuste de premissa com a sessão rodando só orienta; parar e retomar no meio de uma fase não existe | 🎯 de propósito (spec 43) |
| O prompt de convocação de uma fase montado antes do aceite do contexto não o vê (só decide quem é convocado) | 🎯 (spec 43) |
| Teto de custo por mensagem | 🎯 |
| Triagem como conversa, na home | 🎯 (fora desta frente) |
| A UI do chat em stream não tinha sido exercitada num navegador no registro de 01/11/2026 da branch `flint-squad-studio` | 🟡 não verificado depois; sem o motor 🎯 não dá para exercitar aqui |

## Relações

- [[sessao]]: o chat pertence a uma sessão; o momento vem do estado dela.
- [[validacao-humana]]: no gate, o chat responde a pausa 🎯.
- [[linhagem]]: depois da entrega, ajustes viram versões novas 🎯.
- [[roteiro-de-chat]]: a régua que mede este chat no Squad Studio 🎯.
- [[entregavel]]: a pergunta depois da entrega responde pelos trechos dele.
- [[corpus-do-cliente]]: onde o entregável é indexado para o chat.
- [[orquestrador]]: o classificador usa o papel do orquestrador 🎯.
- [[consumo-de-llm]]: cada mensagem entra no consumo como `squad_chat`.
- [[06-conversa]]: o caminho de uma mensagem, passo a passo.
- [[validar-e-conversar]]: a jornada de quem usa o chat.

> [!example]- Para devs e agentes de IA
> **Onde está.** Na develop (e nesta branch): `POST`/`GET /chat` com o Q&A e o RAG do entregável (AD-34). 🎯 A criar, pelas specs `docs/handoff-backend/41` e `43`: a trava (AD-38, `v4_0019`), a voz da Flint no `chat_system` (AD-41), o classificador e o SSE (AD-43), o contexto novo (AD-44, `v4_0021`), o `confirm` e as versões (AD-45, `v4_0021`), o classificador no ensaio e a premissa x conteúdo (AD-47), os ajustes da AD-48 (`v4_0022`) e as colunas `orch_chat.moment/intent/effect` (`v4_0021`). No JSON, `destino`, `momento` e `efeito` são 🎯; na develop a resposta é só `{answer}`. Os nomes abaixo marcados 🎯 vêm das specs, não de arquivos desta árvore.
>
> **Rotas** (`orchestration/interfaces/http/compat_session_run_router.py`, prefixo `/squad/v1/session`):
>
> | Rota | Escopo | Faz |
> |---|---|---|
> | `POST /{id}/chat` `{question}` | `runs:write` | hoje `{answer}`; 🎯 JSON `{answer, destino, momento, efeito}`; com `Accept: text/event-stream`, SSE `classified {destino, momento}`, `delta {text}`…, `done {answer, destino, momento, efeito}` ou `error {message}` |
> | `GET /{id}/chat` | `runs:read` | hoje `[{role, text}]`; 🎯 histórico `[{role, text, momento, destino, efeito}]`; run derivado inclui a linhagem, da raiz para cá |
> | `POST /{id}/chat/confirm` `{proposta_id}` 🎯 AD-45 | `runs:write` | ver [[linhagem]] |
>
> **Classificador (AD-43, 🎯).** `ChatClassifier` (spec 43 §5, Classificação): uma chamada estruturada, esquema `chat_intent` `{destino, fase, resumo, motivo}`, papel `ORCHESTRATOR`, `max_output_tokens=300`, lê as últimas 6 mensagens. Prompts numa pasta `chat/` nova (spec 43 §5). O domínio resolve o destino pela tabela `NEIGHBOURS` (rodando: forma e conteúdo → `contexto_novo`; entregue: `contexto_novo` → `ajuste_conteudo`); `fase` fora das fases do plano é descartada. `LlmError` ou saída inválida → `question_fallback` (`pergunta`); `LlmTerminalError` → 502 `UpstreamError("assistente indisponível agora")`, nada gravado. `moment_of`: `COMPLETED` = `entregue`, `WAITING_HUMAN` = `gate`, `QUEUED`/`RUNNING` = `rodando`, resto `None`; run `loop` sempre `None`.
>
> **Efeitos** 🎯 (`AskSessionChatUseCase._reply`, a estender em `use_cases/session_chat.py`; spec 43 §5): `acao` e `fora_do_escopo` respondem texto fixo sem LLM (`ACTION_ANSWERS`, `OUT_OF_SCOPE_ANSWER`); `ajuste_premissa` rodando → `PREMISE_WHILE_RUNNING_ANSWER` (AD-48); `contexto_novo` rodando → `AcceptRunContextService.accept` (efeito `{contexto: {id, desde_fase (1-based), fase}}`); destinos de ajuste no gate → `ApproveSessionGate` com `adjustment` = a mensagem (efeito `{gate: {fase, retomada: true}}`); ajustes entregue → `propose_redo` (efeito `{proposta: {...}}`). `InvalidTransitionError`/`ConflictError` no efeito → `MOMENT_CHANGED_ANSWER`.
>
> **Contexto novo (AD-44, AD-48, 🎯).** Tabela `orch_run_context` (`id`, `run_id`, `ordinal`, `text`, `since_phase` 0-based, `created_by`, `created_at`; `UNIQUE(run_id, ordinal)`; migration `v4_0021_session_lineage`). `since_phase` = `next_open_phase`: a primeira fase sem nenhum passo. Aceite só com run `QUEUED`/`RUNNING`, sob advisory lock exclusivo por run (`uow.contexts.hold_exclusive`); o motor lê com o compartilhado (`hold_shared`, `phases/steps.py`) e os nós releem depois de gravar o passo (`_with_current_contexts`). O bloco é `context_block` (`CONTEXT_HEADING`, `CONTEXT_RULE`, itens numerados com teto `prior_direct_max_chars`), a ser lido em `_prior` das lentes e consolidação e em `_challenge_with_context` do enquadramento.
>
> **Q&A (AD-34 na develop; o contexto ampliado da CHT-15 é 🎯).** `rag` só com run `COMPLETED` e documento `deliverable` `READY` com trechos (`KnowledgeBase.session_passages`, `KNOWLEDGE_TOP_K`, prompt `chat_user_rag.v1.txt`); senão `full_context` (`chat_context` em `domain/chat.py`, `CHAT_CONTEXT_MAX_CHARS = 12_000`, prompt `chat_user.v1.txt`). Documento ausente é indexado na hora; `FAILED` é reagendado. Log `session_chat_context {mode, reason, passages}`. Papel `CHAT`, texto livre. Falha não terminal grava e devolve `_(resposta indisponível: …)_` (legado). Prompts do Q&A em `application/engine/deliverable/prompts/` (`chat_system.v1.txt` existe com texto genérico; 🎯 vira a voz da Flint, AD-41, spec 41 §5; golden em `prompts_golden/chat_system/expected.txt`).
>
> **Gravação.** `orch_chat` com `moment`, `intent`, `effect` 🎯 (jsonb, `v4_0021`); a pergunta e a resposta são gravadas juntas depois da resposta existir, antes dos `delta` no stream (o efeito não depende do cliente ficar). Ordinal disputado tenta 3 vezes. Qualquer falha depois de o stream abrir vira `error` com `CHAT_FAILED` e a causa no log (AD-48).
>
> **Custo.** `usage_scope(operation=OP_CHAT)` = `squad_chat`, uma correlação por mensagem (classificação e resposta juntas), ligada ao run pelo `call_context`.
>
> **Front.** `CanvasView.tsx` (`handleSend` → `sendFollowUp` → `askSquadSessionStream`; `markGateApproved` quando o efeito traz `gate`; card de proposta pelo `propostaDoEfeito`), `lib/chat-composer.ts` (estados do campo), `lib/chat-historico.ts` (hidratação com os cards de proposta), `lib/squad-engine.ts` (clientes HTTP).
>
> **Armadilhas.** (1) A skill de UX writing registra em 16/10 que o campo fecha com a fase rodando; o front desta branch o deixa aberto, e vale o código. (2) No gate, pergunta não retoma; só os destinos de ajuste e contexto retomam. (3) O ensaio do roteiro usa o mesmo classificador, mas sem efeito e sem histórico ([[roteiro-de-chat]]).
