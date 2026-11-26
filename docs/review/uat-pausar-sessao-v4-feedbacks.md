# Pausar, encerrar e contexto novo: o que cada feedback virou

19/11/2026. Mapa de todos os feedbacks do teste de usabilidade da entrega
`feat/api-ai-squad-v4-pausar-sessao` (`64592b789`) e da revisão que veio depois, com o que foi
feito em cada um. Front: branch `feat/web-controle-unico-da-sessao`. Motor: nota
[48](../handoff-backend/48-pausa-fila-e-trava-da-sessao.md). Textos de interface:
[tabela de textos](textos-pausa-e-fila.md), a fonte de verdade.

Origem: **teste** é o que foi visto no teste de usabilidade e conferido no código; **revisão** é o
que saiu da revisão da entrega. Os números são os do documento de teste (tarefas 1 a 9).

## Controle da sessão e encerrar

| # | Feedback | Origem | O que foi feito | Onde |
|---|---|---|---|---|
| 1.1 | Pausar e cancelar lado a lado, com o mesmo peso | revisão | Um controle só no lugar do enviar: ❚❚ rodando; pausada, a seta do enviar ativa com o campo vazio. | front: `SessionRunControls.tsx`, `PromptBar.tsx` (`stopAction`) |
| 1.1b | Retomar ao lado era redundante: escrever no chat já é seguir | revisão | O botão de texto Retomar saiu. Mandar uma mensagem na pausa retoma depois da resposta (com o card de contexto, depois da escolha); para quem segue sem escrever, a seta do enviar fica ativa com o campo vazio e retoma (o ▶ saiu: não fazia sentido no chat). | front: `CanvasView.tsx` (`sendFollowUp`, `chooseContext`); motor: nota 48 §3.10 |
| 1.1c | O "Encerrar sessão" vermelho na barra gritava | revisão | O encerrar **saiu da sala**: nem botão na barra, nem ícone no canto do chat. Encerrar sessão e Sair da fila passam a morar só no menu ⋯ da sessão na biblioteca, ao lado de Excluir (em implementação). A ociosidade de 10 min **não encerra** a sessão: ela só perde a vez e segue pausada. | front: `StopSessionButton.tsx`, `CanvasView.tsx` (header), `SquadSessionsActivity.tsx`; motor: nota 48 §3.1 |
| 1.2 | O quadrado (stop) era o cancelar sem volta | revisão | O quadrado saiu; o ícone é o de pausa. Encerrar é item com texto, destrutivo, no menu ⋯. | front: `SessionRunControls.tsx`, `StopSessionButton.tsx` |
| 1.5 | Modal de cancelar sem X e com o botão roxo | revisão, teste | X no canto, botão destrutivo vermelho, Cancelar para fechar. | front: `StopSessionButton.tsx` |
| D-8 | "Cancelar sessão" confundia com o Cancelar do diálogo | teste | O nome passa a **Encerrar sessão** em todo o produto; o selo é **Encerrada**. Na fila, **Sair da fila**. | front |
| 9.3 | "Exportar relatório de LLM" no menu da sessão | teste | Já aparece só para o mjv-admin (`useIsMjvAdmin`). Nada a mudar. | sem mudança |

## Pausa, vaga e fila

O motor fica como planejado: uma sessão em andamento por cliente; a pausada guarda a vaga por 10
minutos; passado esse tempo, com alguém esperando, a pausada perde a vaga e continua pausada;
quem retoma sem vaga entra no fim da fila. O front para de esconder a fila e passa a antecipá-la
e explicá-la. Na tela a palavra é **vez**; "vaga" é só a descrição técnica do motor.

| # | Feedback | Origem | O que foi feito | Onde |
|---|---|---|---|---|
| 1.3 | O aviso da pausa falava com o admin ("as outras sessões deste cliente esperam…") | revisão | A faixa diz onde o squad parou e o que fazer: "Pausada na fase 1 · Análise. Ao mandar uma mensagem, o squad retoma." (P2). | front: `CanvasView.tsx` (`textoDaPausa`) |
| D-2 | A pausada segura a vaga sem prazo; quem pausa e sai trava o time | revisão | Decidido: 10 minutos de tolerância; depois, a sessão segue pausada e a próxima da fila começa. | motor: nota 48 §3.1 |
| 3.2 | Quem entra na fila não sabe por quê, nem quem está na frente | revisão | O chat avisa na hora (F2: "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez."). O nome de quem está à frente vem do pedido A. | front: `CanvasView.tsx`; motor: nota 48 §3.2 |
| 3.3 | Na fila, o chat dizia "O squad começou a trabalhar" e o cronômetro corria | teste | A abertura diz "Desafio recebido…"; na fila, a linha da fase diz "Na fila · aguardando a vez" sem cronômetro, e Arquivos diz "Na fila". | front: `CanvasView.tsx`, `ReasoningFeed.tsx`, `session-activity.ts` |
| fila | O texto da fila usava travessão ("Aguardando", travessão, "1 à frente") | teste | "Na fila: 1 sessão do seu time à frente." | front: `textoDaFila` |
| home | Bloquear a home quando há sessão em andamento × oferecer agendar | revisão | **Resolvido pelo aviso da home**: não bloqueia nem agenda. A V1 segue com a fila e avisa antes de enviar (itens 1 e 2 abaixo). | nota 48 §3.2 |

### O front antecipa e explica a fila (sete itens)

Feitos na branch. Tudo sai de dados que o front já recebe (`status` e `queue_position`
da lista, frames `queue` e `pause` do stream); os campos do motor são opcionais e cada texto tem
a versão sem nome e sem prazo. Os códigos são os da tabela de textos.

| # | Onde | O que muda | Textos |
|---|---|---|---|
| 1 | Home, antes de enviar | Com sessão em andamento no cliente, um aviso acima do campo do desafio diz que o squad entra na fila e começa quando a outra terminar. Enviar continua enfileirando. | H1 a H4 |
| 2 | Home, com pausada própria | O aviso sugere retomar a pausada; a nova começa em até 10 min. | H5 a H9 |
| 3 | Sala, na fila | Saem "Iniciando sessão" e "Montando o roteiro"; entra o estado real de fila, com o nome de quem está à frente quando o pedido A existir. Quando a sessão começa: aviso do sistema, toast e título da aba; notificação do navegador só para quem aderir. | F1 a F13, C1 a C4 |
| 4 | Sala, no gate | Com alguém do cliente na fila, o véu do gate diz que há uma pessoa do time esperando a validação. | G1 a G4 |
| 5 | Sala, retomar | Se a vez já passou, a faixa avisa antes do clique que retomar volta para a fila. | P5, P6, R1 a R4 |
| 6 | Sala, encerrar | Sai da sala o ícone de encerrar do canto do chat. Encerrar e Sair da fila moram só no menu ⋯ da biblioteca, como Excluir. | M1 a M8 |
| 7 | Biblioteca | Faixa no topo ("Agora: 1 em andamento · 2 na fila", com nomes quando o pedido A existir); o selo de cada sessão na fila diz o motivo. | B1 a B18 |

Já feito e fica: no lugar do enviar, ❚❚ rodando; pausada, a seta do enviar ativa com o campo
vazio, e enviar sem texto retoma.

### O que se pede ao motor

| Pedido | O que é | Onde |
|---|---|---|
| A | `created_by_name` na lista de sessões (`GET /squad/v1/session`) e no detalhe. O front deriva quem está à frente cruzando a lista. | nota 48 §3.2 |
| B | O gate (`WAITING_HUMAN`) entra na mesma regra dos 10 minutos da pausa. Respondido depois de perder a vez, a sessão entra no fim da fila (texto G5). | nota 48 §3.11 |

A proposta de trocar a vaga por cliente por uma cota de chamadas ao modelo é assunto da v2:
nota [49](../handoff-backend/49-cota-por-cliente-no-semaforo-do-llm.md).

## A sala inteira no mesmo estado

| # | Feedback | Origem | O que foi feito | Onde |
|---|---|---|---|---|
| 1.6, 2.4 | Pausada, o chat, a linha da fase e Arquivos diziam "trabalhando" | teste | Um momento só (`pausada` ou `na-fila`) lido pela faixa, pela linha da fase, por Arquivos e pelo campo. Arquivos recebia o roteiro errado porque o `SquadSessionCanvas` não repassava `plan` e `progress`. | front: `CanvasView.tsx`, `SquadSessionCanvas.tsx`, `SquadFilesView.tsx`, `ReasoningFeed.tsx` |
| 1.4 | Mensagens do sistema estranhas | revisão | Revistas as falas de abertura, de fim e de falha (sem "abro o Entregável", sem endereço do motor, sem erro cru). Avisos do sistema ao pausar e retomar. | front: `CanvasView.tsx` |
| 1.7, 2.3, 5.5 | O campo dizia "Qual desafio vamos trabalhar?" com a sessão rodando | teste | O texto do campo vem do estado da sessão: rodando, "Pergunte ou traga um contexto novo para o squad…"; pausada, "Pergunte ou traga um contexto para retomar…" (P8); na fila, "Traga um contexto novo; ele entra desde a fase 1…" (F12); entregue, "Pergunte sobre o entregável…". | front: `chatPlaceholderFor` |
| 7.1 | Pausada e refazendo, com duas faixas | teste | Uma faixa só: "Pausada. Ao retomar, o squad refaz desde a fase 1 (Análise)." (P4) | front: `CanvasView.tsx` |
| 7.3 | O cronômetro não parava na pausa | teste | Para na pausa e na fila, e retomar não dá salto. Zerar ao recarregar depende do motor. | front: `ReasoningFeed.tsx`; motor: nota 48 §3.9 |
| 7.2 | "Pausando…" demora uns 20 s | teste | Decidido: esperar o passo e dizer o porquê ("Pausando. O squad termina o passo atual e para.", P1). | front |
| 9.1 | Sem "Cancelando…" | teste | O botão diz "Encerrando…" até o `ended`. Em local o encerramento é rápido demais para ver. | front |
| 9.2 | Encerrada apontava para arquivos que não existem | teste | "Sessão encerrada antes de concluir alguma fase." quando nada ficou; com fases, diz quantas ficaram salvas. O Baixar fica desligado sem arquivos. | front: `mensagemDoFim`, `downloadDisabled` |
| 7.4 | O cabeçalho some e o composer sobe depois de refazer | teste | **Não feito**: não se reproduz sem o motor rodando. Fica para o reteste. | pendente |
| 3.4 | Os horários das mensagens mudam ao recarregar | teste | Depende do motor mandar `created_at` no histórico. | motor: nota 48 §3.8 |

## Card de contexto novo

| # | Feedback | Origem | O que foi feito | Onde |
|---|---|---|---|---|
| 6.1, 8.1 | O card não acompanhava a fase: "fase atual" seguia a 1 com a 2 rodando, e refazia a 1 | teste | A fase atual é a que roda agora (do `progress`), e é ela que vai no `desde_fase`; as fases passadas viram anteriores; na última fase, "Entra no entregável". | front: `ContextChoiceChatCard.tsx` (`contextoNaFaseCorrente`) |
| 6.2 | O card seguia escolhível com a sessão concluída | teste | Fora de curso, o card fecha com "O contexto não entrou: a sessão terminou antes da escolha." | front |
| 6.3 | O erro do card tinha ícone de sucesso e mandava "mande de novo" | teste | Ícone de alerta; o texto diz o que aconteceu, sem mandar a um beco. | front |
| 6.4 | O Aplicar mudava de lugar embaixo do clique | teste | O aviso de descarte tem o lugar reservado. A rolagem quando a fase fecha segue igual. | front |
| 8.2 | O entregável não trouxe os contextos aceitos | teste | A confirmar: repetir com folga. | motor: nota 48 §3.4 |
| refazer | Refazer a fase na pausa não gera o `.md` | revisão | Bug reconhecido, no motor. | motor: nota 48 §3.3 |
| CTX-11 | A confirmação do refazer na pausa diz "Refazendo…" no presente | teste | Texto proposto no futuro. | motor: nota 48 §3.5 |

## Chat e escopo depois do entregável

| # | Feedback | Origem | O que foi feito | Onde |
|---|---|---|---|---|
| 2.2, 5.4, 5.6 | O chat fala como sistema, responde longo e se oferece para fazer o trabalho do squad | revisão, teste | Prompt da pausa e regra de propor ação, nunca conteúdo. | motor: nota 48 §3.6 |
| 5.1 | Mudar o escopo depois do entregável não criou nada | revisão | Decidido: escopo novo é sessão nova ("Nova sessão a partir desta"). | motor: nota 48 §3.6 |
| 5.3 | O histórico prometia "Peça um ajuste no chat para criar outra" | teste | A dica saiu do histórico de versões; o campo da sessão entregue diz "Pergunte sobre o entregável…". | front: `HeaderDaSessao.tsx` |

## Trava da sessão (deck "Trava da sessão: de aviso a regra")

| Feedback | O que foi feito | Onde |
|---|---|---|
| As ações não conferem a trava | O front trata o 423 de todas as ações como "Em edição por `<nome>`" (T1). | front: `squad-engine.ts` (`comTrava`), `CanvasView.tsx` |
| O motor da develop não tem a trava | Portar da flint-v1 e conferir nas ações. | motor: nota 48 §3.7 |

## Boas práticas de UI aplicadas junto

- O enviar ganhou nome acessível ("Enviar mensagem"); o Pausar tem tooltip e nome.
- Selos sem cor literal (`text-amber-600` → `text-warning`) e no tamanho da escala (`text-tiny`).
- Selos da biblioteca sem "você" ("Pausada", "aguardando resposta"): a lista é do time inteiro.
- Toasts no formato "[o que falhou]. [o que fazer]." e sem o erro técnico.

## O que deixou de valer

- O ícone de encerrar no canto do chat e o X de encerrar no card da biblioteca: os dois dão
  lugar aos itens do menu ⋯.
- A ociosidade de 10 min encerrar a sessão: não encerra em nenhum caso.
- O nome de quem está à frente vindo no frame `queue` (`ahead`): o front deriva da lista.
- Os textos antigos da faixa da pausa ("Retome quando quiser." e "Sua sessão saiu da vez para não
  segurar o time…"): agora P2 e P5.

## O que ficou de fora

- 7.4 (cabeçalho depois de refazer): precisa do motor rodando para reproduzir.
- O `window.confirm` do **excluir** na biblioteca (`library/SquadSessionsActivity.tsx`): segue
  como está e deveria ser o diálogo do DS. O do encerrar e o do sair da fila já saíram: o menu ⋯
  abre o `EncerrarSessaoDialog`, com os textos M5 e M6 da tabela.
- Entre criar a sessão na própria sala e o primeiro frame `queue`, a sala ainda pode mostrar
  "Montando o roteiro" por um instante: não há outro sinal sem campo novo.
- Permissão por departamento: adiada.
