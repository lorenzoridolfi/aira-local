---
tipo: jornada
tags: [jornada, sessao, negocio, v4]
aliases: [Rodar uma sessão, Do desafio ao entregável, Usar um squad, Jornada da sessão]
data: 2026-11-03
versao: v4
fontes:
  - apps/web/src/features/home/HomeView.tsx
  - apps/web/src/features/home/use-home-attachments.ts
  - apps/web/src/features/aira-squad/TriageView.tsx
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/lib/chat-composer.ts
  - apps/web/src/features/aira-squad/components/CanvasShell.tsx
  - apps/web/src/features/aira-squad/components/GateChatCard.tsx
  - apps/web/src/features/aira-squad/components/ProposalChatCard.tsx
  - apps/web/src/features/aira-squad/components/JanelaDaSessao.tsx
  - apps/web/src/features/aira-squad/components/HeaderDaSessao.tsx
  - apps/web/src/features/aira-squad/components/StopSessionButton.tsx
  - apps/web/src/features/aira-squad/library/SquadSessionsActivity.tsx
  - apps/web/src/App.tsx
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (trava, AD-38 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-43, AD-44, AD-45 a criar)
  - D:/Git/aira-v1/skills/aira-ux-writing/knowledge/sala.md
---

# Rodar uma sessão

> [!abstract] Em uma frase
> A pessoa descreve um desafio de negócio, a Flint sugere o squad certo, o squad trabalha em fases e entrega um documento, e a pessoa acompanha, valida quando pedem, conversa sobre o resultado e volta a ele depois.

> [!info] Legenda de branch
> 🎯 = alvo: a tela existe, mas o motor ainda não faz. O motor desta branch é o da develop (até a AD-35 e a migration `v4_0017`); as specs estão em `docs/handoff-backend/`. Os passos sem o selo já estão na develop.

## A pessoa e o objetivo

**Quem:** alguém do cliente (ou da MJV, em nome de um cliente) com um problema para resolver. Exemplo: a área de crédito de um banco quer saber quais oportunidades do Open Finance e do Pix Automático valem investimento para pequenas empresas.

**Objetivo:** sair com um [[entregavel]] que dá para levar à reunião: análise, priorização, plano, com as fontes citadas.

## Os passos

| # | Na tela | O que acontece por trás |
|---|---|---|
| 0 | A pessoa da MJV escolhe o cliente no seletor. Sem cliente, a home não mostra a barra do pedido. | Tudo o que vem depois fica preso a esse cliente: squads, anexos, sessões. |
| 1 | Na home, sob "Especialistas a postos para te ajudar", escreve o desafio na barra **Qual desafio vamos trabalhar?** | Nada ainda. |
| 2 | Anexa documentos pela barra (PDF, DOCX, MD ou TXT, até 20). Cada anexo mostra o progresso; enquanto algum processa, o envio fica travado com "Aguarde os anexos terminarem de processar". | Cada arquivo sobe, tem o texto extraído, indexado e resumido. Ver [[anexo]] e [[corpus-do-cliente]]. |
| 3 | Envia. A tela de [[triagem]] abre e pergunta "Pelo que entendi, o desafio é: ... Posso seguir com essa leitura para selecionar o squad?". A pessoa clica **Continuar** ou **Reformular**. | Nada é gasto até aqui. |
| 4 | Em **Seleção do squad**, aparece o cartão do squad sugerido. **Alternar time** mostra o próximo da lista. | O modelo escolhe, entre os squads associados ao cliente, os mais aderentes ao desafio e aos resumos dos anexos. |
| 5 | Clica **Executar**. | A [[sessao]] é criada com o desafio, os anexos e o squad, e entra na fila do cliente. |
| 6 | A sala abre: chat à esquerda, janela com as abas **Arquivos** e **Entregável** à direita. A primeira mensagem diz o estado: "Squad em ação. As fases vão surgindo na aba Arquivos; quando consolidar, abro o Entregável." | O [[motor]] começa a primeira fase. |
| 7 | Se outra sessão do mesmo cliente está rodando, a sala avisa "Squad na fila: outra sessão deste cliente está rodando. Esta começa sozinha quando chegar a vez" e mostra quantas estão à frente. | Cada cliente roda uma sessão por vez; a próxima começa sozinha. |
| 8 | As fases aparecem na aba **Arquivos**, uma a uma, e o raciocínio aparece no chat. A barra tem **Interromper** (confirma em "Interromper esta sessão?"). | O [[orquestrador]] convoca os especialistas de cada fase, eles trabalham e o orquestrador consolida. |
| 9 | 🎯 Enquanto o squad trabalha, a pessoa pode perguntar sobre as fases prontas ou acrescentar contexto: "Pergunte sobre as fases prontas ou acrescente contexto para as próximas…". | Um classificador vai decidir o destino da mensagem; contexto novo vai entrar na primeira fase que ainda não começou (AD-43, AD-44, a criar; spec `docs/handoff-backend/43`). |
| 10 | Se a fase pede validação, a janela escurece com o cartão **O squad precisa da sua validação no chat.** e o botão **Responder**. No chat, o cartão da fase traz a pergunta com opções, ou **Aprovar e continuar**. | A sessão pausa até a resposta. A pausa vem da configuração da fase, não de um modo escolhido pela pessoa. Ver [[validar-e-conversar]] e [[validacao-humana]]. |
| 11 | Ao final, a aba **Entregável** abre sozinha com o documento, e o chat diz "Sessão concluída." | O entregável é montado pelo template do squad (🎯 pelos componentes, spec `docs/handoff-backend/39`) e, se o squad pede, passa pelo juiz da [[verificacao]]. |
| 12 | A pessoa conversa: **Pergunte sobre o entregável…**. A Flint responde citando fase e especialista. | O [[chat-da-sessao]] responde a partir do que a sessão produziu. |
| 13 | 🎯 Se a pessoa pede um ajuste ("refaça considerando só clientes MEI"), a Flint propõe refazer desde uma fase ou só a síntese, com **Confirmar e começar a versão nova**. As versões ficam no **Histórico de versões**, no cabeçalho da sessão. | Cada ajuste confirmado vai ser uma sessão derivada, com as fases anteriores copiadas (AD-45, a criar; spec `docs/handoff-backend/43`). Ver [[linhagem]]. |
| 14 | **Baixar**, na janela, oferece **Baixar .md** e **Baixar PDF**. | O PDF é gerado pelo navegador ("Salvar como PDF"). |
| 15 | Para voltar depois, a pessoa abre **Sessões** na sidebar. Cada card mostra o squad, o estado (**Na fila**, **Em andamento**, erro, interrompida) e a data. Abrir leva de volta à sala. | A lista se atualiza sozinha a cada 10 s enquanto a página está aberta. |

O que não existe hoje: **compartilhar** a sessão ou o entregável. O botão saiu da sala em 23/10/2026; o caminho é baixar e enviar.

## Na lista de Sessões

| Ação | Onde | Para quê |
|---|---|---|
| Abrir | clique no card | volta à sala; sessão em andamento abre em Arquivos, concluída em Entregável |
| **Editar nome** | menu ⋮ | renomeia o desafio exibido |
| **Rodar novamente** | menu ⋮, só em sessão com erro ou interrompida | retoma de onde parou, na mesma sessão |
| **Interromper sessão** | no card em andamento | para antes do próximo passo |
| **Excluir** | menu ⋮ | apaga a sessão, as fases, o entregável e o chat |
| **Exportar relatório de LLM** | menu ⋮, só MJV | ver [[consumo-de-llm]] |
| 🎯 **Em edição por <nome>** | no card | outra pessoa está com a sessão aberta; o card fica desabilitado até ela sair (AD-38, a criar; spec `docs/handoff-backend/41`) |

## O que pode dar errado

| Situação | O que a pessoa vê | O que fazer |
|---|---|---|
| O cliente não tem squad associado | "Nenhum time associado a este cliente para esse desafio." | a MJV associa um squad ao cliente no Squad Studio |
| Um anexo não pôde ser lido | o anexo fica com falha e não segue | remover e anexar outro formato |
| O motor está cheio | "O motor está com todas as vagas de sessão ocupadas. Aguarde uma sessão em andamento terminar e envie o desafio de novo." | esperar e reenviar |
| A conexão caiu | "Sem conexão com o motor. Reconecte para seguir." | reconectar; a sessão pode seguir rodando no servidor |
| A sessão falhou ou foi interrompida | "A sessão falhou. Rode de novo para tentar outra vez." ou "Sessão interrompida. Rode de novo para seguir." | **Rodar novamente** em Sessões |
| A sessão bateu o teto de custo, passos ou tokens | a sessão termina com erro | ver [[chaves-da-sessao]] |
| 🎯 Outra pessoa está na sessão | "Em edição por <nome>" e **Voltar às sessões** | esperar ela sair |

## Relações

- [[triagem]]: os passos 3 a 5.
- [[sessao]] e [[motor]]: o que roda por trás.
- [[validar-e-conversar]]: os passos 10, 12 e 13 em detalhe.
- [[entregavel]]: o que sai no passo 11.
- [[anexo]]: o passo 2.
- [[preparar-um-cliente]] e [[criar-um-squad]]: o que precisa existir antes desta jornada.

> [!example]- Para devs e agentes de IA
> Rotas do front em `apps/web/src/App.tsx`: home `/`, triagem `/canvas/triage`, sala `/canvas/:sessionId/:tab` (`entregavel` ou `arquivos`, a URL é a única fonte do id), Sessões `/canvas/library/sessions`. A sala é `CanvasView.tsx`; a janela, `components/JanelaDaSessao.tsx`; o cabeçalho com nome e versões, `components/HeaderDaSessao.tsx`; o véu do gate, `components/CanvasShell.tsx` (`VeuDeValidacao`); o estado do campo do chat, `lib/chat-composer.ts`; a lista, `library/SquadSessionsActivity.tsx`.
>
> Chamadas: `POST /squad/v1/rag/attachments` (anexo), `POST /squad/v1/session/suggestions` (triagem), `POST /squad/v1/session` (criar; o campo `hitl` não vai, o contrato recusa campo desconhecido), stream por ticket em `/squad/v1/session/{id}/stream`, `POST …/approve` (gate), `POST …/chat`, `POST …/rerun`, `POST …/cancel`. 🎯 (o front já chama, o motor não tem): `POST …/chat/confirm` e `GET …/versions` (AD-45, spec 43), `POST/DELETE …/lock` (AD-38, spec 41).
>
> Divergências: (1) a `knowledge/sala.md` da skill de UX writing (16/10) diz que o campo do chat fecha com a fase rodando; no front desta branch ele abre com "Pergunte sobre as fases prontas ou acrescente contexto para as próximas…" (CHT-05, AD-44; o motor que trata a mensagem é 🎯). (2) A mensagem de conclusão diz "os atalhos abaixo reabrem o readout", e a skill proíbe "readout" na tela. (3) O aviso de fila (`textoDaFila` em `CanvasView.tsx`) e a mensagem de conclusão usam travessão no texto da tela.
