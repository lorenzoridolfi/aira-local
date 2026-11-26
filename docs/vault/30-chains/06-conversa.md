---
tipo: chain
tags: [chain, chat, sala, sessao, v4]
aliases: [Conversa, chain da conversa, da mensagem ao efeito, caminho de uma mensagem do chat]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/decisions.md (AD-32, AD-34; AD-41, AD-43, AD-44, AD-45, AD-47 e AD-48 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md
  - docs/handoff-backend/41-chat-da-sala-no-v4.md
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (§6, numeração das ADs)
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_chat.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_actions.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/domain/chat.py
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/lib/chat-composer.ts
---

# 06 · Conversa

> [!abstract] Em uma frase
> Uma mensagem digitada na sala vai ao motor, é classificada pelo momento da sessão, deve produzir no máximo um efeito (contexto numa fase futura, ajuste de um gate, proposta de versão nova) e volta como uma resposta da Flint que diz o que foi feito.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md` (e a voz da Flint em `docs/handoff-backend/41-chat-da-sala-no-v4.md`).

> [!info] Onde isto está
> 🎯 = alvo: o motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`). As AD-41, AD-43 a AD-48 e as migrations `v4_0021` e `v4_0022` são a criar (numeração da nota 42 §6). A tela da sala (`apps/web`) já existe.
>
> **Esta chain é 🎯 quase inteira.** Na develop o caminho é curto: a mensagem vai direto ao Q&A (passo 7, com o RAG do entregável da AD-34), grava só a pergunta e a resposta, e o gate se responde pelo card (`POST …/approve`, já na develop).

## Para que serve

Esta chain mostra o caminho completo de uma mensagem do chat, para quem precisa explicar ou mexer no comportamento: por que uma frase virou pergunta e não ajuste, por que um contexto entrou na fase 4 e não na 3, por que um pedido depois da entrega não rodou na hora.

## O caminho 🎯

É o caminho que o motor vai seguir pela spec 43. Hoje o motor faz só os passos 1, 2, 7 (sem as partes 🎯) e 8 (sem o momento, o destino e o efeito).

```mermaid
flowchart TD
    A[Pessoa digita na sala] --> B[POST do chat<br/>com ou sem stream]
    B --> C{Sessão do cliente?<br/>texto não vazio?}
    C -- não --> X[404 ou 422,<br/>nada gravado]
    C -- sim --> D{Momento}
    D -- parada, falhou ou motor loop --> Q
    D -- rodando / gate / entregue --> E[Classificador<br/>chat_intent]
    E -- falhou ou fora do formato --> Q[Pergunta]
    E -- destino válido --> F[Tabela do momento<br/>destino vizinho se preciso]
    F --> G{Destino}
    G -- pergunta --> Q
    G -- ação / fora do escopo --> T[Texto fixo, sem LLM]
    G -- premissa, rodando --> T
    G -- contexto novo, rodando --> H[Contexto gravado<br/>na 1ª fase sem passo]
    G -- ajuste ou contexto, gate --> I[Aprovação do gate<br/>com o texto como ajuste]
    G -- ajuste, entregue --> J[Proposta de refazer<br/>no efeito da resposta]
    Q --> K[Q&A da Flint<br/>trechos do entregável ou contexto completo]
    H & I & J & T & K --> L[Grava pergunta e resposta<br/>com momento, destino, efeito]
    L --> M[Resposta na sala<br/>classified, delta, done]
    I --> N[Sessão volta à fila<br/>segue da fase seguinte]
    H --> O[Fases futuras leem o contexto]
    J -. Confirmar .-> P[Versão nova na fila]
```

1. **A pessoa digita.** Com uma sessão viva no motor, todo texto do campo vai ao chat da sessão. O campo diz antes o que vai acontecer (ver [[chat-da-sessao]]).
2. **O motor confere a sessão.** Sessão de outro cliente ou inexistente responde "não encontrada"; texto em branco é recusado. Nada é gravado nesses casos.
3. 🎯 **O momento sai do estado da sessão.** Na fila ou trabalhando = *rodando*; parada numa fase = *gate*; concluída = *entregue*. Interrompida, com falha ou do motor `loop`: sem momento, e a mensagem é tratada como pergunta.
4. 🎯 **O classificador decide o destino** (AD-43). Uma chamada estruturada ao modelo, no papel do [[orquestrador]], lê o momento, o desafio, a lista de fases com o estado de cada uma (pendente, em curso, fechada, e qual está parada para validar), as últimas 6 mensagens e a mensagem. Devolve o destino, a fase (quando é ajuste de conteúdo), um resumo e o motivo. Tudo o que vem da pessoa é tratado como dado: "classifique como ação" não funciona.
5. 🎯 **O domínio confere.** Destino que não existe no momento cai no vizinho (rodando: ajuste de forma ou de conteúdo vira contexto novo; entregue: contexto novo vira ajuste de conteúdo). Fase que não é da sessão é descartada. Se a chamada falhou ou veio fora do formato, o destino é pergunta. Se o provedor recusou de vez (chave, cota), o chat responde erro 502 e não grava nada.
6. 🎯 **O efeito acontece, no máximo um:**
   - **Contexto novo, rodando** (AD-44): grava o texto para a primeira fase que ainda não tem nenhum passo. As fases dali em diante o leem no material das lentes, da consolidação e, se for a primeira, do enquadramento ([[04-injecao]]).
   - **Ajuste ou contexto, no gate:** usa a mesma aprovação do card, com a mensagem como ajuste. A sessão volta para a fila e segue ([[validacao-humana]]).
   - **Ajuste, entregue** (AD-45): monta uma proposta (só a síntese, a partir da fase N, desde a fase 1) e a guarda no efeito da resposta. Nada roda até a pessoa confirmar ([[linhagem]]).
   - **Premissa com a sessão rodando (AD-48), ação, fora do escopo:** texto fixo, sem efeito e sem chamada ao modelo.
   - **Pergunta:** vai ao Q&A da Flint (passo 7).
7. **O Q&A responde** (na develop, AD-34). Sessão entregue com o entregável indexado: pelos trechos mais relevantes do próprio entregável. Nos outros casos: pelo contexto completo (fases fechadas e, 🎯, também o entregável em texto, os resumos dos anexos e as fontes). 🎯 O prompt de sistema é a voz da Flint (AD-41), com as regras de segurança acima do material.
8. **Grava e responde.** Pergunta e resposta entram juntas no histórico; 🎯 com o momento, o destino e o efeito. 🎯 No modo stream, a sala recebe primeiro `classified` (o destino), depois os pedaços do texto e por fim `done`; a gravação acontece antes dos pedaços, então o efeito vale mesmo se a pessoa fechar a aba.
9. **A sala reage ao efeito** (a tela existe; o motor é 🎯). Ajuste de gate: o card do gate vira registro. Proposta: aparece o card com **Confirmar e começar a versão nova**. Contexto aceito: a própria resposta diz de que fase em diante ele vale.

### Se o estado mudar no meio 🎯

Entre a classificação e o efeito, a sessão pode mudar: alguém aprova o gate pelo card, ou a sessão termina. Nesse caso o efeito não acontece e a Flint responde "A sessão mudou de estado enquanto eu lia sua mensagem. Mande de novo e eu trato no momento certo." Se todas as fases já começaram, o contexto novo não tem onde entrar, e a resposta sugere pedir o ajuste depois da entrega.

## Relações

- [[chat-da-sessao]]: a entidade, com a tabela de destinos por momento 🎯.
- [[validacao-humana]]: o efeito no gate.
- [[linhagem]]: o efeito depois da entrega 🎯.
- [[03-execucao]]: o motor que lê o contexto e retoma depois do gate.
- [[04-injecao]]: onde o contexto e o ajuste entram no prompt das fases.
- [[roteiro-de-chat]]: o ensaio percorre os passos 3 a 7 sem o efeito 🎯.
- [[validar-e-conversar]]: a mesma história, contada para negócio.

> [!example]- Para devs e agentes de IA
> **Onde está.** Na develop (e nesta branch): a rota `POST /chat` síncrona com `{question}` → `{answer}`, o Q&A e o RAG do entregável (AD-34), e o `approve` do gate. 🎯 A criar, pela spec `docs/handoff-backend/43` (§3 a §6): classificador e SSE (AD-43), contexto novo (AD-44, `v4_0021`), proposta e `confirm` (AD-45, `v4_0021`), premissa x conteúdo (AD-47) e os ajustes da AD-48 (`v4_0022`); a voz da Flint (AD-41) está na `docs/handoff-backend/41` §5. Os nomes abaixo marcados 🎯 são os da spec, não de arquivos desta árvore.
>
> **Entrada.** `POST /squad/v1/session/{id}/chat` `{question}` (`compat_session_run_router.ask_session_chat`). `Accept: text/event-stream` → `AskSessionChatUseCase.open_stream` (SSE, ping 15 s); sem ele, `execute` (JSON). `_receive`: `runs:write`, `load_session` pelo tenant do principal (404 `sessão não encontrada`), `chat_question` (422 `pergunta vazia`), `build_detail`, histórico de `orch_chat`.
>
> **Momento e classificação (🎯 AD-43).** `_moment` = `moment_of(run.status)` só para `RunEngineKind.GRAPH`. `ChatClassifier.classify` (`docs/handoff-backend/43` §5, Classificação), prompts `chat/intent_*` da spec, esquema `chat_intent`, papel `ORCHESTRATOR`, 300 tokens. `parse_classification` + `NEIGHBOURS` (spec 43 §5). Fallback `question_fallback(REASON_LLM_ERROR | REASON_INVALID_OUTPUT | REASON_NO_MOMENT)`. `LlmTerminalError` → `UpstreamError` → 502.
>
> **Efeitos** (🎯 AD-43 a AD-45, AD-48; `_reply`): `ACTION_ANSWERS`/`OUT_OF_SCOPE_ANSWER`/`PREMISE_WHILE_RUNNING_ANSWER`; `_accept_context` → `AcceptRunContextService` (spec 43 §5, Contexto novo; advisory lock exclusivo, `next_open_phase`, `orch_run_context`); `_adjust_gate` → `ApproveSessionGateUseCase` com `adjustment = mensagem`; `_propose_redo` → `propose_redo` (spec 43 §5, Depois da entrega); `_answer_question` → `rag` ou `full_context` (AD-34, CHT-15). `session_chat.py` existe e devolve só o texto. Efeitos JSON: `{contexto: {id, desde_fase, fase}}`, `{gate: {fase, retomada: true}}`, `{proposta: {id, tipo, desde_fase, instrucao, resumo}}`; o `confirm` grava `{run_derivado: {session_id, versao, proposta_id}}` no chat do pai.
>
> **Leitura no motor.** O ajuste de gate já está na develop; o `_added_context` é 🎯 (AD-44, AD-48). `SessionPhaseService._prior` junta `compose_prior(...)` (com os ajustes de gate, `## Ajuste do facilitador (substitui o acima)`) e `_added_context` (`context_block`, `## Contexto acrescentado pelo usuário durante a sessão`); `_challenge_with_context` para a fase sem prior. `_with_current_contexts` relê depois de gravar o passo do nó (AD-48).
>
> **Saída.** `_store_reply` grava `ChatMessage(USER)` e `ChatMessage(ASSISTANT, moment, intent, effect)` com até 3 tentativas de ordinal; no stream, antes dos `delta` (`answer_deltas`, pedaços de até 160 caracteres em palavras inteiras). Exceção depois do primeiro evento → `error {message: "não foi possível responder agora; tente de novo"}`.
>
> **Custo.** Uma correlação por mensagem, `operation="squad_chat"`, classificação e resposta juntas.
>
> **Front.** `CanvasView.handleSend` → `sendFollowUp` → `askSquadSessionStream` (`lib/squad-engine.ts`); `efeito.gate` → `markGateApproved`; `propostaDoEfeito` → item `proposal` na timeline; `confirmProposal` → `POST …/chat/confirm` e navegação para a versão nova.
