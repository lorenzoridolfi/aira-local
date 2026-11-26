# 48. Pausa com tolerância, fila que se explica e trava da sessão (motor v4)

19/11/2026. O que o motor (`apps/api-ai-squad`) precisa fazer para fechar o teste de usabilidade
da entrega `feat/api-ai-squad-v4-pausar-sessao` (`64592b789`, na develop em `9d5077ab5`). A parte
de front mora na branch `feat/web-controle-unico-da-sessao` (§2). Esta nota só traz o que depende
do motor.

Caminhos do motor relativos a `apps/api-ai-squad/app/modules/orchestration/`; os do front, a
`apps/web/src/features/aira-squad/`. Spec de origem: `.specs/features/api-ai-squad-v4-pausar-sessao/spec.md`
(requisitos PAU, CAN e CTX). Os textos de interface vêm de
[`docs/review/textos-pausa-e-fila.md`](../review/textos-pausa-e-fila.md), a fonte de verdade
(§6). A proposta para a v2, que troca a vaga por cliente por uma cota de chamadas ao modelo, é a
nota [49](49-cota-por-cliente-no-semaforo-do-llm.md) e não é pedido desta nota.

Resumo do que se pede ao motor:

- o que já estava planejado segue igual: a pausa segura a vaga por 10 minutos (§3.1);
- dois pedidos pequenos e novos: **A**, o `created_by_name` na lista e no detalhe (§3.2), e
  **B**, o gate na mesma regra dos 10 minutos (§3.11);
- o restante (§3.3 a §3.10) são correções e portes vistos no teste.

## 1. O que mudou nas decisões

A revisão da spec fechou assim:

| Decisão da spec | Como fica |
|---|---|
| D-2 e D-6: a pausada segura a vaga do cliente sem prazo | Segura por **10 minutos**. Passado esse tempo, com alguém esperando, a sessão **continua pausada**, mas deixa de segurar a vaga, e a próxima da fila começa sozinha. Quem retoma sem vaga entra no fim da fila. |
| D-3: Pausar e Interromper lado a lado | **Um controle só**, no lugar do enviar: ❚❚ rodando; pausada, a seta do enviar ativa com o campo vazio, e enviar sem texto retoma; escrever na pausa também retoma (§3.10). O encerrar **sai da sala**: Encerrar sessão e Sair da fila moram só no menu ⋯ da sessão na biblioteca, ao lado de Excluir. |
| D-8: o botão final se chama Cancelar | Passa a **Encerrar sessão**, e o selo vira **Encerrada**. "Cancelar" é o botão que fecha o diálogo, e os dois lidos juntos confundiam. O status no front segue `interrupted`, e no motor segue `CANCELLED`. |
| D-1 da fila (AD-33): o gate segura a vaga até a aprovação | O gate (`WAITING_HUMAN`) entra na mesma tolerância de 10 minutos da pausa (§3.11). |

Ficam como estão: D-1 (para no próximo ponto seguro), D-4 (chat aberto na pausa), D-5 (encerrada
não volta) e D-7 (só o encerrar confirma). A V1 mantém **uma sessão em andamento por cliente**.
A fila deixa de ser escondida: o front a antecipa na home e a explica na sala e na biblioteca
(§2.2). Permissão por departamento fica para depois.

## 2. O que o front fez e o que está fazendo (sem mudar contrato)

### 2.1 Já na branch

- O lugar do enviar mostra ❚❚ rodando e, pausada, a seta do enviar ativa com o campo vazio:
  enviar sem texto retoma, e mandar uma mensagem na pausa também retoma.
- O modal de encerrar ganhou o X, o botão vermelho e o texto "O que o squad já produziu fica
  salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada."
- A sala inteira lê o mesmo estado: faixa, linha da fase no chat (o cronômetro para), aba
  Arquivos e campo. A aba Arquivos recebia o roteiro errado (sempre "Montando o roteiro"): o
  `SquadSessionCanvas` não repassava `plan` e `progress`.
- Avisos do sistema no chat ao pausar, retomar e entrar na fila; a faixa da pausa diz onde o
  squad parou e, com refazer pedido, que ele refaz **ao retomar**.
- O card de contexto acompanha a fase: a "fase atual" é a que roda agora (é ela que vai no
  `desde_fase`), e o card fecha sozinho quando a sessão sai de curso.
- Encerrada sem fase salva não promete arquivos; o Baixar fica desligado sem arquivos.
- Todo 423 das ações (chat, aprovar, pausar, retomar, encerrar, escolha do card, confirmar
  proposta, renomear, excluir) vira o aviso "Em edição por `<nome>`" (helper `comTrava` em
  `lib/squad-engine.ts`). Hoje o motor da develop não devolve 423 em nenhuma delas (§3.7).

### 2.2 O front antecipa e explica a fila (sete itens, feitos na mesma branch)

O front para de esconder a fila. Os sete itens abaixo saem de dados que ele **já recebe**: o
`status` e o `queue_position` da lista (`GET /squad/v1/session`) e os frames `queue` e `pause`
do stream. Os campos `created_by_name` (pedido A), `holds_slot` e `paused_at` (§3.1) são
opcionais: sem eles, cada texto tem a versão sem nome e sem prazo. O front não inventa campo nem
rota.

| # | Onde | O que muda | Textos |
|---|---|---|---|
| 1 | Home, antes de enviar | Se o cliente já tem sessão em andamento, um aviso acima do campo do desafio diz que o squad entra na fila e começa quando a outra terminar. Não bloqueia: enviar continua enfileirando. | H1 a H4 |
| 2 | Home, com pausada própria | O aviso sugere retomar a pausada; a nova começa em até 10 min. | H5 a H9 |
| 3 | Sala, na fila | Saem "Iniciando sessão" e "Montando o roteiro"; entra o estado real de fila, com o nome de quem está à frente quando A existir. Quando a sessão começa: aviso do sistema, toast e título da aba; notificação do navegador só para quem aderir. | F1 a F13, C1 a C4 |
| 4 | Sala, no gate | Com alguém do cliente na fila, o véu do gate diz que há uma pessoa do time esperando a validação. | G1 a G4 |
| 5 | Sala, retomar | Se a vaga já saiu, a faixa avisa **antes do clique** que retomar volta para a fila. | P5, P6, R1 a R4 |
| 6 | Sala, encerrar | Sai da sala o ícone de encerrar do canto do chat. Encerrar e Sair da fila moram só no menu ⋯ da biblioteca, como Excluir. | M1 a M8 |
| 7 | Biblioteca | Faixa no topo ("Agora: 1 em andamento · 2 na fila", com nomes quando A existir); o selo de cada sessão na fila diz o motivo. | B1 a B18 |

Os códigos são os da tabela de textos (§6).

## 3. O que o motor precisa fazer

### 3.1 A pausa segura a vaga por 10 minutos (D-2/D-6 revistas)

Hoje: `PAUSED` entra no índice único `uq_orch_run_tenant_em_andamento` (criado na `v4_0016`,
estendido na `v4_0019` e na `v4_0020`) e em `IN_PROGRESS_STATUSES` (`domain/run.py`), sem prazo.
`infrastructure/persistence/lease.py` (`_takeable`) não deixa nada do cliente começar enquanto
houver uma pausada.

O que fazer:

- Gravar quando a sessão parou: `orch_run.paused_at` (migration nova, depois da `v4_0020`).
- Uma pausada **só conta como em andamento** enquanto `paused_at + tolerância > now()`. Como
  um índice parcial não depende do relógio, sugestão: a coluna `holds_slot boolean` (verdadeira
  ao pausar), o índice passa a cobrir os status em andamento de hoje menos `PAUSED`, mais
  `(status = 'PAUSED' AND holds_slot)`, e o tique do worker que já faz o `claim`
  (`application/engine/scheduler.py`, `_claim`) solta as vencidas (`UPDATE … SET holds_slot =
  false WHERE status = 'PAUSED' AND holds_slot AND paused_at < now() - :tolerancia`) antes de
  escolher a próxima. O `_takeable` passa a ler a mesma regra.
- A vaga só sai **com alguém esperando**: sem `QUEUED` do cliente, o tique não mexe na pausada.
- A tolerância é configuração (`PAUSE_HOLD_MINUTES`, padrão 10).
- **Retomar com a vaga livre**: volta a rodar na hora, como hoje. **Retomar depois de perder a
  vaga com outra sessão do cliente em andamento**: a sessão volta para a fila, **no fim**, e
  `DELETE …/pause` responde `queued` com a posição. O front já trata essa resposta
  (`unpauseSquadSession` → `queue_position`).
- "No fim" pede uma ordem que hoje não existe: a fila é ordenada por `created_at` e `id`
  (`_takeable` em `lease.py` e `queue_positions` em `infrastructure/persistence/repositories.py`),
  e uma sessão antiga que volta para `QUEUED` seria a cabeça. Sugestão: a coluna
  `orch_run.queued_at` (igual a `created_at` na criação, `now()` ao voltar para a fila), usada
  nos dois lugares.
- Sem ninguém na fila, nada muda para quem pausou: soltar a vaga não aparece em lugar nenhum.

Contrato que o front vai ler (campos novos, todos opcionais para o motor anterior):

| Onde | Campo | Para quê |
|---|---|---|
| `GET /session/{id}` (detalhe) e item da lista | `paused_at` (ISO) | "Pausada há 12 min" no selo da biblioteca (B9) e o cronômetro parado depois de recarregar |
| idem | `holds_slot` (bool) | saber se a pausada ainda segura a vaga (H5, H7, F5, F6, P5, B10) |
| frame `pause` do stream | `{"status": "paused", "holds_slot": false}` quando a vaga sai | a faixa troca para o texto P5 e o chat ganha o aviso P6 |
| detalhe da sessão **na fila** | `queue_hold_until` (ISO ou null) | opcional e ainda não lido pelo front: hoje a fila diz "em até 10 min" a partir do `holds_slot` da sessão à frente |

Textos que o front mostra (copiados da tabela de textos; a lista completa está na §6):

| Momento | # | Texto |
|---|---|---|
| Pausada, guardando a vez | P2 | "Pausada na fase 1 · Análise. Ao mandar uma mensagem, o squad retoma." |
| A vez passou | P5 | "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila." |
| Retomou sem a vez, sem nome | R1 | "Na fila para retomar: 1 sessão do seu time à frente." |
| Retomou sem a vez, com nome | R2 | "Na fila para retomar: a sessão de `<nome>` está à frente." |
| Na fila, à frente uma pausada, com nome | F5 | "Na fila: a sessão de `<nome>` está pausada. A sua começa em até 10 min." |
| Na fila, à frente uma pausada, sem nome | F6 | "Na fila: começa em até 10 min ou quando a sessão à frente terminar." |

Resolvido: a ociosidade de 10 minutos **não encerra** a sessão. Ela só perde a vaga, e a sessão
segue pausada; encerrar é sempre um gesto da pessoa, pelo menu ⋯ da biblioteca.

Pronto quando: teste de unidade do `lease` (pausada dentro da tolerância bloqueia; vencida com
fila solta; vencida sem fila não muda nada; retomar sem vaga volta `QUEUED` no fim) e o teste
de integração de `tests/integration/runs/test_in_progress_statuses.py` estendido.

### 3.2 Pedido A: `created_by_name` na lista e no detalhe

Quem entra na fila precisa saber por quê e de quem é a sessão à frente. O front deriva isso
**cruzando a lista**: a sessão em andamento do cliente e as `queued` com `queue_position` menor
são as que estão à frente. Só falta o nome de quem criou cada sessão.

O run já guarda o nome: `RunModel.created_by_name` (`infrastructure/persistence/own_models.py`,
coluna da `v4_0005_llm_call_log`), gravado em `application/use_cases/start_run.py` a partir de
`principal.name` e lido pelo mapper (`infrastructure/persistence/mappers.py`). Hoje ele não sai
em nenhuma das duas respostas:

| Resposta | Onde é montada | O que falta |
|---|---|---|
| Lista, `GET /squad/v1/session` | `SqlAlchemySessionSummaryReader.for_tenant` (`infrastructure/persistence/session_summaries.py`) seleciona as colunas; `SessionSummary` (`domain/session_summary.py`) é o item; `SessionSummaryOut` (`interfaces/http/compat_sessions_router.py`) é o corpo | selecionar `RUNS.c.created_by_name`, levar no `SessionSummary` e no `SessionSummaryOut` |
| Detalhe, `GET /squad/v1/session/{id}` | `build_detail` e `SessionDetail` (`domain/session_stream.py`), a partir do `Run` que já traz o campo; `_detail_body` (`interfaces/http/compat_session_run_router.py`) é o corpo | levar no `SessionDetail` e no `_detail_body` |

Contrato: `created_by_name: string | null` em cada item da lista e no detalhe. Opcional para o
front: sem o campo (ou com `null`, em sessão antiga), valem os textos sem nome. A lista já é
recortada pelo cliente (`tenant_id`), então o nome só aparece para quem é do mesmo cliente. O
front mostra só o primeiro nome.

O `ahead` no frame `queue` **deixa de ser pedido**: o frame segue como está (`status` e
`position`).

Resolvido: a home não bloqueia a criação nem oferece agendar. A V1 segue com a fila e avisa
antes de enviar (§2.2, itens 1 e 2).

Pronto quando: teste de unidade do `SessionSummaryOut` e do `_detail_body` com e sem nome, e o
teste de integração da lista com duas sessões de pessoas diferentes do mesmo cliente.

### 3.3 Refazer a fase na pausa não gera o documento (bug reconhecido)

Visto no teste: pausar, mandar contexto, escolher **Refazer a fase atual** e retomar refaz a
fase, mas o resultado só aparece no chat, sem o `.md` da fase em Arquivos. Pronto quando: depois
do Retomar, o `orch_artifact` da fase refeita existe e o frame `phase` chega ao stream (o front
já o desenha).

### 3.4 O contexto aceito precisa entrar no entregável (CTX-16, a confirmar)

Dois contextos aceitos com destino "entregável" (público de 25 a 35 anos; orçamento de 800 mil)
não apareceram no entregável nem nos artefatos gravados depois do aceite. O entregável fechou 4 s
depois do segundo aceite, então pode ser corrida. Repetir com folga. Se confirmar: o aceite com
a síntese já começada fecha o card como expirado ("O contexto não entrou: a sessão mudou de
estado enquanto você escolhia.", que o front já tem), em vez de dizer "Entra no entregável".

### 3.5 Textos fixos do motor

`domain/chat.py` monta as confirmações do card. Duas precisam mudar:

| Linha | Hoje | Proposto |
|---|---|---|
| `chat.py:114`, refazer com a sessão **pausada** | "Refazendo desde a fase 1 (Análise) com o contexto novo." | "Anotado. Ao retomar, o squad refaz desde a fase 1 (Análise) com o contexto novo." O refazer só começa no Retomar (D-12, CTX-11); o presente dizia que já estava rodando. |
| `chat.py:114`, refazer com a sessão rodando | igual | fica como está |

Os avisos do sistema que o motor escreve no chat não usam primeira pessoa (regra de voz da Flint:
a pessoa, a Flint e o sistema).

### 3.6 O papel do chat na pausa e depois do entregável

Visto no teste: na pausa, "o squad já produziu?" recebeu "O resultado da sessão está vazio…",
uma lista de cinco passos e "posso estruturar isso agora em formato executivo"; depois do
entregável, "quero faça" virou uma "leitura consolidada" dentro do chat, sem arquivo e sem
versão. O chat virou uma segunda fonte de resultado, concorrente do squad.

- **Prompt da pausa**: situar onde o squad parou ("A pausa pegou a fase 1, Análise, em
  andamento; ao retomar, o squad continua dali") em até três frases, falar do que já saiu e
  nunca oferecer produzir o entregável.
- **Pedido de produzir conteúdo**, em qualquer momento: responder com uma proposta de ação
  (contexto novo, refazer, nova sessão), nunca com o texto pronto. O card de proposta já existe
  (`efeito.proposta`).
- **Sessão concluída**: hoje o chat não classifica fora de curso (`domain/chat.py:88`, o
  `chat_moment` volta vazio) e tudo vira pergunta. Decidido: escopo novo depois do entregável é
  **sessão nova**. O motor passa a classificar a concluída e, quando é contexto novo, devolve a
  proposta "Isso muda o que o squad entregou. Abrir uma nova sessão com este contexto?". A rota
  cria a sessão a partir da outra (mesmo squad, desafio de origem mais o contexto), e a de
  origem fica como está.
- **Histórico de versões**: a develop não tem a linhagem (`/versions` não existe no motor; o
  front chama `squad-engine.ts`, `listSquadSessionVersions`). Até ela vir com o porte da
  flint-v1, o front deixa de prometer "Peça um ajuste no chat para criar outra".

### 3.7 A trava da sessão não existe no motor da develop

O front da develop toma a trava (`POST /session/{id}/lock`, `lib/trava-da-sessao.ts`) e, como o
motor responde 404, segue aberto por desenho. A trava (rotas, `SessionLockStore`, migration)
só existe na flint-v1. O que fazer, nesta ordem:

1. Portar da flint-v1 `domain/session_lock.py`, `infrastructure/persistence/session_lock.py`,
   as rotas `POST`/`DELETE …/lock`, o campo `lock` do detalhe e da lista, e a migration
   (renumerada depois da `v4_0020`: na flint-v1 ela é `v4_0019`, número que na develop é o
   `run_paused`).
2. Conferir a trava nas ações, que é o furo provado na flint-v1 (deck "Trava da sessão: de
   aviso a regra"): antes de agir, ler `SessionLockStore.current(run_id)`; trava valendo de
   outro `sub` vira `SessionLockedError` (423 `session_locked`, o mesmo corpo do lock). Entra em
   rename, delete, rerun, approve, cancel, pause, unpause, chat, escolha do card e
   `chat/confirm`. O worker fica de fora; os GET seguem livres; trava ausente, vencida ou
   própria deixa a ação seguir.

Pronto quando: teste de unidade por ação (trava de outro `sub` dá 423; própria, vencida ou
ausente segue) e o e2e da trava com o rename e o chat de um segundo usuário. O front já trata o
423 em todas essas ações.

### 3.8 O histórico do chat sem horário

`GET /session/{id}/chat` não devolve quando cada fala foi gravada, então o front usa a hora em
que abre a sala: mensagens gravadas em minutos diferentes aparecem todas com a hora da recarga.
A tabela já tem `created_at` (`v4_0003_deliverable_chat`). Mandar `created_at` em cada item de
`SquadChatMessage`; o front passa a usá-lo.

### 3.9 O cronômetro zera ao recarregar

O cronômetro da linha da fase conta a partir de quando a sala abriu. Para sobreviver ao F5, o
detalhe da sessão precisa trazer quanto ela já trabalhou: `worked_s` (segundos em `RUNNING`,
sem a pausa e a fila) ou o `started_at` da fase corrente no `progress`.

### 3.10 Escrever na pausa retoma o squad (revê D-4 e PAU-20)

Decidido: na pausa não há botão de texto Retomar, porque mandar uma mensagem já é o gesto de
seguir. O lugar do enviar mostra ❚❚ rodando e, pausada, a seta do enviar ativa com o campo
vazio, para quem quer seguir sem escrever (o ▶ saiu na revisão: não fazia sentido no chat).
Hoje o front faz isso em duas chamadas: `POST /chat` e, com a resposta, `DELETE /pause`; com o
card de contexto aberto, o `DELETE /pause` vai depois da escolha aplicada, para o refazer entrar
antes de o squad seguir.

O que o motor pode fazer para fechar isso numa chamada só:

- `POST /chat` com a sessão `PAUSED` aceita `{"question": "...", "retomar": true}` e retoma no
  mesmo trabalho, depois de gravar a fala (sem corrida entre as duas chamadas);
- se o chat abrir o card de contexto, a retomada espera a escolha (o `POST …/context/{id}` com
  a sessão pausada retoma depois de aplicar), como o front faz hoje;
- PAU-20 ("perguntar não move o motor") deixa de valer para a sessão pausada.

### 3.11 Pedido B: o gate entra na tolerância de 10 minutos

Hoje (AD-33, `apps/api-ai-squad/docs/decisions.md`): "em andamento" inclui `WAITING_HUMAN`, e a
sessão parada no gate segura a vaga **até a aprovação ou o cancelamento** (D-1 da spec
`api-ai-squad-v4-fila-por-tenant`; o timeout do gate esquecido ficou em Deferred). Um gate sem
resposta trava a fila do cliente do mesmo jeito que a pausa sem prazo travava.

O que fazer, com as mesmas peças da §3.1:

- **Mesma coluna**: `holds_slot` vale também para `WAITING_HUMAN` (verdadeira quando o gate
  abre). O índice `uq_orch_run_tenant_em_andamento` passa a cobrir `RUNNING` e `REWINDING`
  sempre, e `PAUSED` e `WAITING_HUMAN` só com `holds_slot`.
- **Mesmo tique do worker**: o `UPDATE` que solta as pausadas vencidas solta também os gates
  vencidos, com a mesma condição de haver alguém na fila e a mesma tolerância
  (`PAUSE_HOLD_MINUTES`; se for preciso separar, uma segunda configuração com o mesmo padrão).
- **O relógio do gate conta de quando o gate abriu**: a hora em que a sessão entrou em
  `WAITING_HUMAN`. Sugestão: gravar essa hora no run (uma coluna própria, ou uma só coluna
  `slot_hold_since` para a pausa e o gate, com o `paused_at` do contrato derivado dela).
- **Respondido depois de perder a vaga**: a resposta do gate (aprovar, ajustar, escolher) é
  gravada como hoje. Com outra sessão do cliente em andamento, a sessão vai para `QUEUED` **no
  fim da fila** (mesma ordem da §3.1) e continua da fase seguinte quando chegar a vez. Sem outra
  sessão em andamento, retoma na hora. O front não depende da resposta do `POST …/approve`
  (`approve_session_gate` em `interfaces/http/compat_session_run_router.py`, que hoje devolve
  `{session_id, status}`): ele lê a fila pelo frame `queue` e pela lista. Devolver `queued`
  com `queue_position` nesse caso, como o `DELETE …/pause`, é opcional.
- **O gate segue aberto**: perder a vaga não expira o gate, não cancela a sessão e não responde
  por ninguém. A validação continua esperando a pessoa.
- **Contrato**: o mesmo `holds_slot` no detalhe e no item da lista; o frame que hoje avisa o
  gate ganha `holds_slot: false` quando a vaga sai (ou um frame `pause` equivalente, à escolha
  do motor, desde que o detalhe traga o campo).

Texto que o front mostra (G5 da tabela de textos), na faixa da sala: "A vez passou para outra
sessão do seu time. Depois da validação, esta entra na fila." Sem o campo, o front não mostra
G5 e a sala segue com G1 a G4.

O que muda na AD-33, a registrar ao implementar (emenda ou AD nova): "em andamento" passa a ser
`RUNNING`, `REWINDING` e, **enquanto guardam a vaga**, `PAUSED` e `WAITING_HUMAN`; o item
"Timeout que expira um `WAITING_HUMAN` esquecido" sai de Deferred com outra resposta: nada
expira, o gate só deixa de segurar a vaga; a cabeça da fila passa a ser ordenada pela hora de
entrada na fila, não por `created_at`.

Pronto quando: os mesmos testes da §3.1 com `WAITING_HUMAN` no lugar de `PAUSED` (gate dentro da
tolerância bloqueia; vencido com fila solta; vencido sem fila não muda nada; respondido sem vaga
volta `QUEUED` no fim com a resposta gravada).

## 4. Fora desta nota

- Erro 422 e o orçamento de homologação estourado (pedido de aumento de US$ 10 para US$ 50).
- Permissão por departamento dentro do cliente (adiada).
- Versões do entregável: vêm com a linhagem, no porte da flint-v1.
- Mais de uma sessão em andamento por cliente: é a proposta da v2, na nota
  [49](49-cota-por-cliente-no-semaforo-do-llm.md).

## 5. Ordem sugerida

1. §3.2 (pedido A): só leitura, sem migration, e destrava os textos com nome.
2. §3.3 e §3.5 (bug e texto): pequenos, e o teste da pausa depende deles.
3. §3.1 e §3.11 (a tolerância da pausa e o pedido B), juntos: mesma coluna, mesmo índice, mesmo
   tique e mesmo `lease`.
4. §3.7: a trava, antes de abrir a sessão para mais de uma pessoa do cliente.
5. §3.6, §3.8, §3.9 e §3.10: chat, horário, cronômetro e o retomar numa chamada só.

Depois do front e de §3.1, o protocolo de teste (tarefas 1 a 4: pausar, conversar na pausa,
sair e voltar, retomar) precisa ser repetido do zero, agora com duas pessoas do mesmo cliente.

## 6. Textos

A fonte de verdade é [`docs/review/textos-pausa-e-fila.md`](../review/textos-pausa-e-fila.md):
o código, esta nota e os decks copiam de lá, e um texto muda lá primeiro. "Vez" é a palavra de
tela; "vaga" só aparece na descrição técnica do motor.

Textos que dependem de campo do motor. Sem o campo, a tela usa a versão de reserva, que não cita
nome nem prazo:

| Campo | # | Texto com o campo | Reserva sem o campo |
|---|---|---|---|
| `created_by_name` (A) | H1 | "A sessão de `<nome>` está em andamento. Ao enviar um desafio agora, você entra na fila de espera." | H2: "Seu time já tem uma sessão em andamento. Ao enviar um desafio agora, você entra na fila de espera." |
| `created_by_name` (A) | H4 | "Você já tem uma sessão em andamento. Ao enviar um novo desafio, ele entra na fila de espera." | H2 |
| `created_by_name` (A) | F1 | "Sua sessão entrou na fila: a sessão de `<nome>` está à frente. A sua começa sozinha quando chegar a vez." | F2: "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez." |
| `created_by_name` (A) | F3 | "Na fila: a sessão de `<nome>` está à frente." | F4: "Na fila: 1 sessão do seu time à frente." |
| `created_by_name` (A) | F7 | "Na fila: a sessão de `<nome>` espera uma validação." | F8: "Na fila: a sessão à frente espera uma validação." |
| `created_by_name` (A) | R2 | "Na fila para retomar: a sessão de `<nome>` está à frente." | R1: "Na fila para retomar: 1 sessão do seu time à frente." |
| `created_by_name` (A) | G3 | "`<nome>` espera esta validação para começar." | G2: "Uma pessoa do seu time espera esta validação para começar." |
| `created_by_name` (A) | B2 | "Agora: sessão de `<nome>` em andamento · 2 na fila" | B1: "Agora: 1 em andamento · 2 na fila" |
| `created_by_name` (A) | B11 | "Na fila · atrás da sessão de `<nome>`" | B12: "Na fila · espera a sessão em andamento" |
| `created_by_name` (A) e `holds_slot` | H5 | "Você tem uma sessão pausada. Ao enviar um novo desafio, ele começa em até 10 min." | H6: "Você tem uma sessão pausada. Ao enviar um novo desafio, ele entra na fila de espera." |
| `holds_slot` | H7 | "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera e começa em até 10 min." | H8: "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera." |
| `created_by_name` (A) e `holds_slot` | F5 | "Na fila: a sessão de `<nome>` está pausada. A sua começa em até 10 min." | F3 ou F4 |
| `holds_slot` | F6 | "Na fila: começa em até 10 min ou quando a sessão à frente terminar." | F4 |
| `holds_slot: false` | P5 | "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila." | o mesmo texto, deduzido de outra sessão do cliente em andamento na lista |
| `holds_slot: false` no frame `pause` | P6 | "A sessão ficou pausada por mais de 10 min e a vez passou para a próxima da fila. Ela segue pausada." | sem aviso |
| `holds_slot: false` | B10 | "Pausada · volta pela fila" | o mesmo selo, deduzido de outra sessão do cliente em andamento |
| `holds_slot: false` no gate (B) | G5 | "A vez passou para outra sessão do seu time. Depois da validação, esta entra na fila." | sem a faixa |
| `paused_at` | B9 | "Pausada há 12 min" | B8: "Pausada" |

## 7. O que deixou de valer

- **O encerrar no canto do chat.** O ícone de encerrar (e o Sair da fila) saiu da sala. Os dois
  moram só no menu ⋯ da sessão na biblioteca (§2.2, item 6).
- **O X de encerrar no card da biblioteca.** Substituído pelos itens do menu ⋯ (M1 e M2 da
  tabela de textos).
- **O `ahead` no frame `queue`.** Não é mais pedido: o front deriva quem está à frente da lista,
  com o `created_by_name` (§3.2).
- **A ociosidade que encerra.** Dez minutos de pausa não encerram a sessão em nenhuma leitura:
  só a vaga sai (§3.1).
- **Os textos antigos da faixa**: "Pausada na fase 1 · Análise. Retome quando quiser." (agora
  P2) e "Sua sessão saiu da vez para não segurar o time. Ao retomar, ela volta para a fila."
  (agora P5).
- **Bloquear a home ou agendar** quando o cliente já tem sessão em andamento: resolvido pelo
  aviso da home, que não bloqueia.
