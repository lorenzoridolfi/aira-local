---
tipo: jornada
tags: [jornada, sala, chat, sessao, v4]
aliases: [Validar e conversar, acompanhar a sessão, validar uma fase, pedir um ajuste, refazer depois da entrega]
data: 2026-11-03
versao: v4
fontes:
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/components/GateChatCard.tsx
  - apps/web/src/features/aira-squad/components/CanvasShell.tsx
  - apps/web/src/features/aira-squad/components/ProposalChatCard.tsx
  - apps/web/src/features/aira-squad/components/HeaderDaSessao.tsx
  - apps/web/src/features/aira-squad/components/SessaoEmEdicao.tsx
  - apps/web/src/features/aira-squad/lib/chat-composer.ts
  - apps/web/src/features/aira-squad/lib/gate-readout.ts
  - apps/api-ai-squad/docs/decisions.md (AD-32, AD-33)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (trava, AD-38 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-43, AD-44, AD-45 a criar)
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/sala.md
---

# Validar e conversar

> [!abstract] Em uma frase
> Depois de pedir uma sessão, a pessoa acompanha o squad trabalhando, valida as fases que o autor marcou, conversa com a Flint sobre o resultado e, se quiser mudar algo depois da entrega, confirma uma versão nova sem perder a anterior.

> [!info] Onde isto está
> 🎯 = alvo: o motor ainda não faz. O motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`); as telas da sala já existem.
>
> Nesta jornada, acompanhar, validar a fase pelo card e perguntar sobre o entregável já estão na develop. Conversar com o squad trabalhando, responder o gate escrevendo no chat, pedir ajuste depois da entrega e versões são 🎯 (spec `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`); a trava de uma pessoa por vez e a voz da Flint também (spec `docs/handoff-backend/41-chat-da-sala-no-v4.md`).

## Quem e para quê

**A pessoa:** quem roda a sessão. Pode ser alguém da MJV conduzindo para um cliente ou o próprio cliente.

**O objetivo:** chegar a um entregável em que confia. Para isso ela precisa ver o trabalho acontecer, corrigir o rumo nos pontos que importam e ajustar o resultado sem começar do zero.

Esta jornada começa com a sessão já criada (ver [[rodar-uma-sessao]]) e acontece toda na sala da sessão.

## Passo a passo

### 1. Acompanhar a sessão

**Na tela:** a janela de arquivos mostra as fases à medida que fecham; o plano mostra qual está em curso. 🎯 O campo do chat fica aberto com "Pergunte sobre as fases prontas ou acrescente contexto para as próximas…". Se outra sessão do mesmo cliente estiver rodando, aparece o aviso de fila, e a sessão começa quando chegar a vez.

**Por trás:** o motor roda uma fase por vez e grava cada uma; a sessão sobrevive a fechar a aba.

**O que a pessoa pode fazer:**
- 🎯 **Perguntar** sobre as fases já prontas: a Flint responde só sobre o que já fechou.
- 🎯 **Acrescentar contexto** ("considere também que o cliente já opera no Nordeste"): a Flint responde "Anotado. Entra a partir da fase N (nome); as fases 1 a N-1 ficam como estão." O que já rodou não muda.
- **Interromper** a sessão pelo botão da barra.

### 2. Validar uma fase

**Na tela:** quando o squad chega a uma fase que o autor marcou com validação humana, a janela de arquivos escurece com **"O squad precisa da sua validação no chat."** e o botão **Responder**. No chat aparece um card com a pergunta do orquestrador e de 2 a 4 opções, a primeira recomendada. O documento da fase fica aberto ao lado para leitura (o X **Fechar aviso** tira o véu).

**Por trás:** a sessão parou depois da fase, guardando o que ela produziu, e espera. Enquanto espera, ela segura a vaga do cliente na fila.

**O que a pessoa pode fazer:**
- **Escolher uma opção** (escolha única responde no clique) ou **marcar várias e clicar em Continuar** (escolha múltipla). O card vira "Respondido · rótulo".
- 🎯 **Escrever no chat** uma resposta própria ou um ajuste ("troque o critério de custo por tempo de implantação"). A Flint responde "Ajuste registrado na fase {nome}. O squad segue daqui com ele." e a sessão retoma.
- 🎯 **Perguntar** algo antes de decidir ("por que a primeira opção é a recomendada?"). A Flint responde e a sessão continua parada.
- Se não veio pergunta, **Aprovar e continuar** ou escrever o ajuste.

**Por trás:** o que a pessoa escolheu ou escreveu vira um ajuste que as fases seguintes leem como prioritário em relação ao que a fase tinha produzido. A sessão volta para a fila e segue da fase seguinte.

### 3. Conversar sobre o entregável

**Na tela:** com a sessão entregue, o campo diz "Pergunte sobre o entregável…". O sistema registra **Sessão concluída.** numa linha discreta no centro.

**O que a pessoa pode fazer:** perguntar de onde veio um número, pedir que a Flint explique uma recomendação, perguntar qual especialista sustentou uma conclusão. A Flint responde pelo próprio entregável e pode citar a fase e o especialista. 🎯 Pedidos como baixar ou compartilhar recebem a indicação do botão. Pedidos fora do escopo do squad recebem a sugestão de abrir outra sessão.

### 4. Pedir um ajuste depois da entrega 🎯

**Na tela:** a pessoa escreve o ajuste no chat, por exemplo "deixe o resumo executivo mais curto" ou "considere só clientes MEI". A Flint responde com uma proposta e um card logo abaixo:

| Pedido | Card | O que fica |
|---|---|---|
| Mudar a forma (mais curto, outro tom, outra ordem) | Refazer só a síntese do entregável | As fases ficam como estão; só o entregável muda. |
| Mudar o conteúdo dentro do mesmo desafio | Refazer a partir da fase N | As fases antes de N ficam como estão. |
| Corrigir uma premissa errada (outro cliente, outro desafio) | Refazer desde a fase 1 | Nada do que foi feito fica; a alternativa é abrir uma sessão nova. |

**O que a pessoa faz:** lê o card e clica em **Confirmar e começar a versão nova**, ou simplesmente não confirma.

**Por trás:** só a confirmação cria a versão. A versão nova copia prontas as fases que não mudam (sem custo de novo), recebe o ajuste como instrução, entra na fila e roda o resto. Se uma fase refeita tem validação humana, ela pede validação de novo.

### 5. Navegar entre versões 🎯

**Na tela:** a sala abre a versão nova. O ícone de relógio do header abre o **Histórico de versões**: cada versão com a origem ("primeira execução", "só a síntese refeita", "refeita a partir da fase N"), o estado e a data. Clicar abre a versão escolhida. Na lista de sessões aparece uma linha por sessão, com a versão mais nova.

**Por trás:** cada versão é uma sessão própria, com o seu entregável, o seu custo e o seu relatório. A anterior nunca muda.

## O que pode dar errado

| Situação | O que a pessoa vê | O que fazer |
|---|---|---|
| 🎯 Outra pessoa está com a sessão aberta | **Em edição por {nome}**, "Só uma pessoa abre a sessão por vez…" e **Voltar às sessões** | esperar; a trava se solta sozinha quando a outra pessoa sai |
| A sessão ficou parada no gate e ninguém respondeu | outras sessões do mesmo cliente ficam na fila | responder o gate ou interromper a sessão; não há prazo automático |
| 🎯 O contexto chegou tarde demais (a última fase já começou) | a Flint avisa que o contexto não entra mais nesta sessão | esperar a entrega e pedir o ajuste |
| 🎯 A pessoa mudou de ideia sobre a premissa com a sessão rodando | a Flint explica que o caminho é parar e abrir sessão nova, ou esperar a entrega e refazer desde a fase 1 | interromper ou esperar |
| 🎯 Alguém aprovou o gate pelo card enquanto a mensagem era lida | "A sessão mudou de estado enquanto eu lia sua mensagem. Mande de novo…" | mandar de novo |
| 🎯 A Flint entendeu um ajuste como pergunta (ou o contrário) | a resposta diz o que foi feito, então dá para perceber | reescrever deixando claro o pedido; nada roda sem confirmação depois da entrega |
| O provedor de IA está fora | a mensagem não é respondida e nada é gravado | tentar de novo depois |
| Conexão caiu | **Sem conexão com o motor.** na linha do sistema, e o campo fecha com "Reconecte para seguir." | reabrir a sessão pelo histórico; ela pode ter continuado no servidor |

## Relações

- [[rodar-uma-sessao]]: a jornada anterior, de pedir a sessão.
- [[validacao-humana]], [[chat-da-sessao]], [[linhagem]]: as três peças desta jornada.
- [[06-conversa]]: o mesmo caminho, contado com o técnico.
- [[criar-um-squad]]: onde o autor decide quais fases param e escreve o [[roteiro-de-chat]].

> [!example]- Para devs e agentes de IA
> Na develop (e nesta branch): gate pelo card (`/approve`, spec `api-ai-squad-v4-hitl-pausa-da-fase`, AD-32, AD-33) e chat de perguntas (AD-34). 🎯 A criar no motor: chat com classificador e stream (AD-43), contexto novo (AD-44), versões (AD-45, AD-48), pela spec `docs/handoff-backend/43`; trava (AD-38), pela `docs/handoff-backend/41`. O front abaixo existe.
>
> A sala é `apps/web/src/features/aira-squad/CanvasView.tsx`. Gate: `GateChatCard.tsx`, `CanvasShell.tsx` (`VeuDeValidacao`), `lib/gate-readout.ts`; aprovação por `POST /squad/v1/session/{id}/approve`. Chat: `lib/chat-composer.ts` (estados do campo), `POST /squad/v1/session/{id}/chat` (o stream é 🎯). Versões: `ProposalChatCard.tsx`, `HeaderDaSessao.tsx` (`HistoricoDeVersoes`), `POST …/chat/confirm`, `GET …/versions` (🎯). Trava: `SessaoEmEdicao.tsx`, `POST`/`DELETE …/lock` (🎯, AD-38). Detalhes em [[validacao-humana]], [[chat-da-sessao]] e [[linhagem]].
