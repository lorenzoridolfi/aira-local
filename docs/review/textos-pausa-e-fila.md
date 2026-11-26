# Pausa e fila da sessão: tabela de textos

Fonte de verdade dos textos de pausa, fila e trava da sessão do squad. O código
(`apps/web/src/features/aira-squad`, `apps/web/src/features/home`), a nota
[48](../handoff-backend/48-pausa-fila-e-trava-da-sessao.md) e os decks de handoff copiam daqui.
Mudou um texto, muda aqui primeiro.

## Regras desta tabela

- Sentence case, sem caixa alta, sem travessão. Reticências são `…`.
- Três vozes: a pessoa (balão), a Flint (resposta) e o sistema. O aviso do sistema nunca usa
  primeira pessoa.
- A palavra para o direito de rodar é **vez** ("chegar a vez", "a vez passou"). "Vaga", "slot" e
  "tenant" não aparecem na tela. O grupo é **seu time**.
- A lista da biblioteca é do time inteiro: selo e faixa não dizem "você".
- `<nome>` é o primeiro nome de quem criou a sessão. Sem o campo, vale a versão sem nome.
- Sessão que conta como **em andamento**: rodando, no gate ou pausada que ainda guarda a vez.
- Uma sessão é **da própria pessoa** quando o `created_by_name` é o nome de quem está logado. Sem
  o campo, a tela usa a versão do time.

Coluna **Dispara**: de onde a tela sabe. `lista` é `GET /squad/v1/session` (`status`,
`queue_position`); `frame` é o stream da sessão (`queue`, `pause`); `opcional` é campo que o motor
ainda pode não mandar (`created_by_name`, `holds_slot`, `paused_at`), sempre com a versão de
reserva na linha de baixo.

## 1. Home, antes de enviar

Aviso acima do campo do desafio. Não bloqueia: enviar continua criando a sessão, que entra na fila.
Sem sessão em andamento no cliente, não há aviso.

| # | Estado | Texto | Dispara |
|---|---|---|---|
| H1 | Uma sessão do time em andamento, com nome | "A sessão de `<nome>` está em andamento. Ao enviar um desafio agora, você entra na fila de espera." | lista + opcional `created_by_name` |
| H2 | Uma sessão do time em andamento, sem nome | "Seu time já tem uma sessão em andamento. Ao enviar um desafio agora, você entra na fila de espera." | lista |
| H3 | Em andamento e mais sessões na fila | "Seu time tem 1 sessão em andamento e `<n>` na fila. Ao enviar um desafio agora, você entra no fim da fila." | lista |
| H4 | A sessão em andamento é da própria pessoa | "Você já tem uma sessão em andamento. Ao enviar um novo desafio, ele entra na fila de espera." | lista + opcional `created_by_name` |
| H5 | Pausada própria que guarda a vez, com prazo | "Você tem uma sessão pausada. Ao enviar um novo desafio, ele começa em até 10 min." | lista + opcionais `created_by_name` e `holds_slot` |
| H6 | Pausada própria, sem prazo | "Você tem uma sessão pausada. Ao enviar um novo desafio, ele entra na fila de espera." | lista + opcional `created_by_name` |
| H7 | Pausada do time que guarda a vez, com prazo | "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera e começa em até 10 min." | lista + opcional `holds_slot` |
| H8 | Pausada do time, sem prazo | "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera." | lista |
| H9 | Ação do aviso em H5 e H6 | Botão "Abrir sessão pausada" | front |

## 2. Sala, na fila

Saem "Iniciando sessão" e "Montando o roteiro" enquanto a sessão espera: a sala diz que é fila.

| # | Onde | Estado | Texto | Dispara |
|---|---|---|---|---|
| F1 | Aviso do sistema no chat | Entrou na fila, com nome | "Sua sessão entrou na fila: a sessão de `<nome>` está à frente. A sua começa sozinha quando chegar a vez." | frame `queue` + opcional `created_by_name` |
| F2 | Aviso do sistema no chat | Entrou na fila, sem nome | "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez." | frame `queue` |
| F3 | Faixa | Uma à frente, com nome | "Na fila: a sessão de `<nome>` está à frente." | frame `queue` + opcional `created_by_name` |
| F4 | Faixa | Uma ou mais à frente, sem nome | "Na fila: 1 sessão do seu time à frente." / "Na fila: `<n>` sessões do seu time à frente." | frame `queue` |
| F5 | Faixa | À frente uma pausada que guarda a vez, com nome | "Na fila: a sessão de `<nome>` está pausada. A sua começa em até 10 min." | lista + opcionais `created_by_name` e `holds_slot` |
| F6 | Faixa | À frente uma pausada que guarda a vez, sem nome | "Na fila: começa em até 10 min ou quando a sessão à frente terminar." | lista + opcional `holds_slot` |
| F7 | Faixa | À frente uma sessão no gate, com nome | "Na fila: a sessão de `<nome>` espera uma validação." | lista + opcional `created_by_name` |
| F8 | Faixa | À frente uma sessão no gate, sem nome | "Na fila: a sessão à frente espera uma validação." | lista |
| F9 | Faixa | Motor sem a posição | "Na fila: aguardando a vez." | frame `queue` |
| F10 | Linha da fase no chat | Na fila | "Na fila · aguardando a vez" (sem cronômetro) | frame `queue` |
| F11 | Aba Arquivos | Na fila | Título "Na fila", detalhe "Começa sozinha quando chegar a vez" | frame `queue` |
| F12 | Campo do chat | Na fila | "Traga um contexto novo; ele entra desde a fase 1…" | frame `queue` |
| F13 | Faixa, ação | Aviso do navegador ainda não pedido | Botão "Avisar quando começar"; depois de aceito, "Aviso ativado" | front |

Sem `holds_slot`, F5 e F6 caem em F3 e F4: a tela não promete prazo que não conhece.

## 3. Sala, a sessão começou

| # | Onde | Texto | Dispara |
|---|---|---|---|
| C1 | Aviso do sistema no chat | "Chegou a vez: o squad começou a trabalhar." | frame `queue` (`running`, `position: 0`) |
| C2 | Toast | "Sua sessão começou" | frame `queue` |
| C3 | Título da aba do navegador | "Começou · `<nome da sessão>`" até a pessoa voltar para a aba | frame `queue` |
| C4 | Notificação do navegador, só para quem aceitou em F13 | Título "Sua sessão começou", corpo "O squad saiu da fila e está trabalhando." | frame `queue` |

## 4. Sala, pausa

| # | Onde | Estado | Texto | Dispara |
|---|---|---|---|---|
| P1 | Faixa | Pausando | "Pausando. O squad termina o passo atual e para." | front |
| P2 | Faixa | Pausada, guardando a vez | "Pausada na fase 1 · Análise. Ao mandar uma mensagem, o squad retoma." | frame `pause` |
| P3 | Faixa | Pausada, guardando a vez, com alguém na fila | "Pausada na fase 1 · Análise. Uma pessoa do seu time espera na fila." / "Pausada na fase 1 · Análise. `<n>` pessoas do seu time esperam na fila." | frame `pause` + lista |
| P4 | Faixa | Pausada com refazer pedido | "Pausada. Ao retomar, o squad refaz desde a fase 1 (Análise)." | frame `pause` |
| P5 | Faixa | A vez passou (vence P3 e P4; sem a fase conhecida, começa por "Sessão pausada.") | "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila." | opcional `holds_slot: false` (frame `pause` ou detalhe); sem o campo, outra sessão do cliente em andamento na lista |
| P6 | Aviso do sistema no chat | A vez passou | "A sessão ficou pausada por mais de 10 min e a vez passou para a próxima da fila. Ela segue pausada." | opcional `holds_slot: false` no frame `pause` |
| P7 | Aviso do sistema no chat | Pausou / retomou | "Sessão pausada." / "Sessão retomada." | frame `pause` |
| P8 | Campo do chat | Pausada | "Pergunte ou traga um contexto para retomar…" | frame `pause` |
| P9 | Controle no lugar do enviar | Rodando / pausada | "Pausar o squad" / "Retomar o squad" (a seta do enviar, ativa com o campo vazio) | front |

## 5. Sala, retomar sem a vez

| # | Onde | Estado | Texto | Dispara |
|---|---|---|---|---|
| R1 | Faixa | Retomou e entrou na fila, sem nome | "Na fila para retomar: 1 sessão do seu time à frente." / "Na fila para retomar: `<n>` sessões do seu time à frente." | resposta do retomar (`queued`, `queue_position`) |
| R2 | Faixa | Retomou e entrou na fila, com nome | "Na fila para retomar: a sessão de `<nome>` está à frente." | idem + opcional `created_by_name` |
| R3 | Aviso do sistema no chat | Retomou e entrou na fila (sem a fase conhecida: "Sessão na fila para retomar. O squad continua quando chegar a vez.") | "Sessão na fila para retomar. O squad continua da fase 1 · Análise quando chegar a vez." | resposta do retomar |
| R4 | Linha da fase e Arquivos | Na fila para retomar | Linha da fase igual a F10. Arquivos: título "Na fila", detalhe "Continua de onde parou quando chegar a vez" | idem |
| R5 | Campo do chat | Na fila para retomar | "Pergunte ou traga um contexto novo…" | idem |

Na fila para retomar, a sessão já tem fases salvas: Arquivos e o campo não repetem F11 e F12, que
são da sessão que ainda não começou.

## 6. Sala, gate

| # | Onde | Estado | Texto | Dispara |
|---|---|---|---|---|
| G1 | Véu do gate | Ninguém na fila | "O squad precisa da sua validação no chat." | front |
| G2 | Véu do gate, segunda linha | Uma pessoa do cliente na fila, sem nome | "Uma pessoa do seu time espera esta validação para começar." | lista |
| G3 | Véu do gate, segunda linha | Uma pessoa na fila, com nome | "`<nome>` espera esta validação para começar." | lista + opcional `created_by_name` |
| G4 | Véu do gate, segunda linha | Mais de uma na fila | "`<n>` pessoas do seu time esperam esta validação para começar." | lista |
| G5 | Faixa | A vez passou no gate (depende do pedido B ao motor) | "A vez passou para outra sessão do seu time. Depois da validação, esta entra na fila." | opcional `holds_slot: false` |

## 7. Biblioteca

| # | Onde | Estado | Texto | Dispara |
|---|---|---|---|---|
| B1 | Faixa no topo | Em andamento e fila, sem nome | "Agora: 1 em andamento · 2 na fila" | lista |
| B2 | Faixa no topo | Com nome | "Agora: sessão de `<nome>` em andamento · 2 na fila" | lista + opcional `created_by_name` |
| B3 | Faixa no topo | Só uma em andamento | "Agora: 1 em andamento" (com nome: "Agora: sessão de `<nome>` em andamento") | lista |
| B4 | Faixa no topo | Pausada guardando a vez, com fila | "Agora: 1 pausada · 1 na fila" (só a pausada: "Agora: 1 pausada"; só a fila: "Agora: 2 na fila") | lista |
| B5 | Faixa no topo | Nada em andamento nem na fila | sem faixa | lista |
| B6 | Selo | Rodando | "Em andamento" | lista |
| B7 | Selo | No gate | "Em andamento · aguardando resposta" | lista |
| B8 | Selo | Pausada | "Pausada" | lista |
| B9 | Selo | Pausada, com o horário | "Pausada há 12 min" (de 60 min em diante, "Pausada há 2 h"; abaixo de 1 min, só "Pausada") | opcional `paused_at` |
| B10 | Selo | Pausada, a vez passou | "Pausada · volta pela fila" | opcional `holds_slot: false`; sem o campo, outra sessão do cliente em andamento |
| B11 | Selo | Na fila, à frente uma rodando, com nome | "Na fila · atrás da sessão de `<nome>`" | lista + opcional `created_by_name` |
| B12 | Selo | Na fila, à frente uma rodando | "Na fila · espera a sessão em andamento" | lista |
| B13 | Selo | Na fila, à frente uma no gate | "Na fila · espera uma validação" | lista |
| B14 | Selo | Na fila, à frente uma pausada | "Na fila · espera uma sessão pausada" | lista |
| B15 | Selo | Na fila, mais de uma à frente | "Na fila · `<n>` à frente" | lista (`queue_position`) |
| B16 | Selo | Na fila, motor sem a posição | "Na fila" | lista |
| B17 | Selo | Saindo / encerrando | "Saindo da fila…" / "Encerrando…" | front |
| B18 | Selo | Encerrada | "Encerrada" | lista |

## 8. Menu ⋯ da sessão na biblioteca

Encerrar e sair da fila moram só aqui, ao lado de Excluir. A sala não tem mais o ícone de encerrar.
A sessão parada tem o mesmo desenho de menu da terminada: "Editar nome" em cima, um separador e o
item destrutivo embaixo. O motor renomeia a sessão em qualquer estado.

| # | Estado da sessão | Item | Dispara |
|---|---|---|---|
| M1 | Pausada ou no gate | "Editar nome", separador, "Encerrar sessão" (destrutivo) | lista |
| M2 | Na fila | "Editar nome", separador, "Sair da fila" (destrutivo) | lista |
| M3 | Rodando | sem menu: pausa primeiro, na sala | lista |
| M4 | Encerrada, concluída ou com falha | "Excluir sessão" e os itens de sempre | lista |
| M5 | Diálogo de encerrar | Título "Encerrar esta sessão?"; texto "O que o squad já produziu fica salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada."; botões "Encerrar sessão" e "Cancelar" | front |
| M6 | Diálogo de sair da fila | Título "Sair da fila?"; texto "A sessão ainda não começou e não volta para a fila depois. Para rodar o desafio, comece uma sessão nova."; botões "Sair da fila" e "Cancelar" | front |
| M7 | Falha ao encerrar | Toast "Não foi possível encerrar a sessão. Tente novamente." | front |
| M8 | Falha ao sair da fila | Toast "Não foi possível sair da fila. Tente novamente." | front |

## 9. Trava da sessão

| # | Onde | Texto | Dispara |
|---|---|---|---|
| T1 | Qualquer ação recusada com 423 | "Em edição por `<nome>`" | resposta 423 `session_locked` |
| T2 | Sala aberta por outra pessoa | "Só uma pessoa abre a sessão por vez…" e o botão "Voltar às sessões" (ficam como estão) | campo `lock` |

## Os quatro textos que mudam na nota 48 (§3.1)

| Momento | Antes | Agora |
|---|---|---|
| Pausada, guardando a vez | "Pausada na fase 1 · Análise. Retome quando quiser." | P2 |
| A vez passou | "Sua sessão saiu da vez para não segurar o time. Ao retomar, ela volta para a fila." | P5 |
| Retomou sem a vez | "Na fila para retomar: 1 sessão do seu time à frente." | R1 (fica) e R2 com nome |
| Na fila, à frente uma pausada | "Na fila: começa em até 10 min ou quando a sessão à frente terminar." | F6 (fica) e F5 com nome |

## Coerência entre estados

- Quem está na fila lê "à frente"; quem está em andamento lê "espera na fila" ou "espera esta
  validação". Os dois lados contam a mesma história.
- "Até 10 min" só aparece quando a tela sabe que a pausada guarda a vez (`holds_slot`) e não há
  mais ninguém na fila. Na home, com fila, vale H3; com pausada e fila, H6 ou H8.
- A biblioteca diz "em andamento" na faixa e no selo. "Rodando" não é rótulo de tela.
- "Encerrar sessão" é o gesto sem volta; "Cancelar" só fecha diálogo.
