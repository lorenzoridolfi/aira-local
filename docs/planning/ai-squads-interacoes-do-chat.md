# AI Squads: as interações do chat

Plano dos cenários de chat que os itens 1, 3 e 11 do must have precisam cobrir, com o que
cada um exige do motor e do front. O item 4 (pontos de validação) tem documento próprio;
aqui ficam só as junções com ele.

Data: 2026-10-28, atualizado em 2026-10-29 com as decisões (seção 4) e o que foi
implementado (seção 5). Base: a `flint-squad-completo`, com o motor v4 em `apps/api-ai-squad/app/modules/`, e as
decisões de 16/10 sobre o chat da sala. O texto nasceu na `ai-squad-admin`, sobre o motor
antigo (hoje `apps/api-ai-squad-old`); o trecho que fala dele diz "motor antigo".

Os itens de referência, da lista de must have dos AI Squads:

1. Conversa completa pelo chat, antes, durante e depois do entregável (pedir ajuste no resultado).
3. Triagem que orienta o cliente, inclusive quando nenhum squad serve.
11. Fontes citadas no entregável.

## 1. O que existe hoje

| O quê | Onde | Estado |
|---|---|---|
| O campo do chat sabe em que momento está: fecha com a fase rodando e diz por quê, abre no gate e na entrega, tem texto próprio para falha, interrupção e sem conexão | `apps/web/src/features/aira-squad/lib/chat-composer.ts` | Existe. É a base; o plano só amplia a tabela de estados |
| Três vozes com três desenhos: a pessoa no balão, a Flint na resposta com o Copiar, e o aviso do sistema numa linha discreta no centro, sem balão nem hora. Sessão concluída, interrompida, falha e queda de conexão são aviso do sistema | `workspaces/components/ChatMessage.tsx` (`role: system`), `aira-squad/CanvasView.tsx` | Existe desde 29/10 |
| Depois da entrega, o chat responde perguntas sobre o markdown das fases mais o histórico. Fala como a Flint, pelo squad inteiro, e segue as regras de segurança (seção 4). Chamada síncrona, sem streaming, sem anexos no contexto, sem citar fonte. Nada do que o usuário escreve altera o entregável | `apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py`, rota `POST /squad/v1/session/{id}/chat`; prompt em `chat_system.v1.txt` (`apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/prompts/`; no motor antigo, `_CHAT_SYSTEM` de `engine/runner.py`) | Existe, limitado |
| Um usuário por vez em cada sessão: a trava por pessoa, o card de Sessões desabilitado com **Em edição por <nome>** e o aviso no lugar da sessão para quem chega pelo link | `apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_lock.py`, `compat_session_run_router.py` (`/squad/v1/session/{id}/lock`); `lib/trava-da-sessao.ts`, `library/SquadSessionsActivity.tsx`, `components/SessaoEmEdicao.tsx` | Existe desde 29/10 |
| Roteiro de chat por squad: a Flint propõe no bloco 5 do plano, o autor valida, o PUT grava, e o **Ensaio** roda as linhas validadas no chat de uma sessão concluída do squad, com um juiz dizendo se cada resposta atende | `squad_version.chat_script` (migration `v4_0020`); `apps/api-ai-squad/app/modules/admin/domain/chat_script.py` e `studio_squads_router.py` (`propose-chat-script`); `apps/api-ai-squad/app/modules/orchestration/application/use_cases/chat_rehearsal.py` (`rehearse-chat-script`); `compose/sections/RoteiroDeChatSection.tsx` | Existe desde 29/10; o resultado do ensaio não se grava nem é exigido para publicar |
| A triagem é uma chamada: recebe o desafio, devolve até três squads com uma frase de justificativa, recortados pelo que o cliente pode usar. Quando nenhum serve, responde 502 e a tela mostra falha | `apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_triage_router.py`, rota `POST /squad/v1/session/suggestions`; front em `lib/triage-suggest.ts` e `lib/triage-agent.ts` | Existe; "orientar quando não serve" não existe |
| Fonte citada: o motor marca `[fonte: dossie/arquivo.md]`, o render vira chip e a rota de leitura abre o documento | `apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py` (`GET /squad/v1/knowledge/{dossie}/{arquivo}`); `deliverable_data.fontes` | Existe para dossiê do acervo e anexo da sessão. Busca na web não entra |
| Durante a execução ninguém fala com o squad | decisão de 16/10 | Correta por enquanto: texto sem destino não pode fingir que foi registrado |

Regra que vale em todos os momentos: **o chat só aceita o que tem destino, e diz o que fez
com a mensagem.**

## 2. Os momentos do chat e os cenários de cada um

### 2.1 Antes: home e triagem (item 3)

| Cenário | O que o chat faz | Precisa de | Hoje |
|---|---|---|---|
| Desafio claro, um a três squads servem | Lista os squads com a razão de cada um; o usuário escolhe e dispara | Nada novo | Existe |
| Desafio vago ("melhorar o atendimento") | Faz uma ou duas perguntas antes de sugerir (área, público, o que já existe) | A triagem virar conversa curta: a rota devolve `perguntas` em vez de squads, e a máquina de estados do front ganha o passo "esclarecendo" | Não existe |
| Nenhum squad serve | Diz isso com clareza, resume o que os squads disponíveis fazem e oferece reformular ou avisar a MJV | A rota devolver `sem_squad` com motivo em vez de 502; um limiar de aderência; registrar o pedido sem squad para a MJV ver | Não existe (hoje é erro) |
| Desafio cabe em dois squads em sequência (diagnóstico e depois ideação) | Sugere a ordem e dispara o primeiro | O corpus declarar a relação entre squads ("este vem depois daquele") | Não existe |
| O squad escolhido precisa de insumo que o usuário não deu (planilha, base de clientes) | Avisa antes de disparar: "este squad precisa de X; anexe ou siga sem" | Cada squad declarar no corpus os insumos mínimos; a triagem checar contra o que foi anexado | Não existe |
| Pergunta geral ("o que você faz?", "quais squads tenho?") | Responde do catálogo, sem virar triagem | Classificar a intenção da mensagem antes de mandar à triagem | Não existe (tudo vira desafio) |
| Texto vazio, só anexo, outro idioma, pedido fora de tudo | Resposta fixa, sem gastar modelo | Regras simples antes da chamada | Parcial (vazio dá 422) |
| Falha técnica (modelo fora, catálogo fora) | Mensagem distinta por causa e "tentar de novo" | Nada novo | Existe |

### 2.2 Durante: a fase rodando (liga com os itens 5 e 8)

| Cenário | O que o chat faz | Precisa de | Hoje |
|---|---|---|---|
| "Em que fase está? Quanto falta?" | Responde do estado da sessão, sem modelo | O front já tem o estado; é mapear a pergunta à resposta | Não existe (campo fechado) |
| Pergunta sobre uma fase já concluída | Responde sobre o que já existe, sem tocar na execução | Abrir o Q&A durante a execução, com o contexto restrito às fases prontas | Não existe |
| Manda contexto novo ("considera também o canal digital") | Confirma: "entra a partir da fase 4; as fases 1 a 3 ficam como estão" | O motor aceitar contexto novo fora do gate e aplicá-lo na próxima fase (hoje só o `/resume` do gate leva ajuste) | Não existe |
| Pede para parar | Para no fim do passo atual e mantém o que já rodou | Retomar depois de parado sem rodar tudo de novo | Parcial (cancelar existe; retomar não) |
| Pede para refazer uma fase que já passou | Vira o fluxo de ajuste de conteúdo (2.4) | Igual ao ajuste de conteúdo | Não existe |

### 2.3 No gate (item 4, documento próprio)

Dois pontos de junção que precisam bater com o outro documento:

- Pergunta digitada no gate em vez de resposta: hoje vira ajuste. Decisão aberta desde 16/10.
- O ajuste do gate vale só para as fases seguintes; ele não reescreve a fase que está em
  validação.

### 2.4 Depois: entregável pronto (item 1)

| Cenário | O que o chat faz | Precisa de | Hoje |
|---|---|---|---|
| Pergunta sobre o entregável ("por que essa priorização?") | Responde citando a seção e a fonte | O Q&A ganhar o entregável e os anexos no contexto, e responder com as marcas de fonte | Parcial (responde como a Flint, citando a fase; sem fonte e sem anexos) |
| "De onde veio esse número?" | Aponta a fonte e abre o documento | O Q&A usar o mesmo mecanismo de `[fonte:]` do entregável | Não existe |
| Ajuste de forma ("mais curto", "troca a ordem") | Refaz só a síntese e guarda a versão anterior | Refazer a síntese sem rodar fases; versões do entregável | Não existe |
| Ajuste de conteúdo ("faltou o Itaú na análise") | Propõe a fase, o usuário confirma, roda dali em diante | Resultado por fase guardado (existe) e retomar de uma fase qualquer com contexto novo | Não existe (sessão concluída não roda de novo no v4) |
| Ajuste de premissa ("o público é PJ") | Propõe refazer desde o começo, ou sugere nova sessão | O mesmo de cima, mais "nova sessão a partir desta" | Parcial (nova sessão existe) |
| Pedido fora do escopo do squad ("faz o plano de mídia") | Diz que este squad não faz isso e oferece a triagem com o novo desafio | Classificar a intenção e ter a resposta de recusa | Parcial (desde 29/10 o prompt manda dizer que o squad não faz e sugerir nova sessão; a triagem não abre sozinha) |
| Ação ("baixa em PDF", "manda para a Ana") | Executa ou aponta o botão | Mapear intenção para ação do front, sem modelo | Não existe |
| "Faz de novo com outro foco" | Nova sessão a partir desta, com o texto preenchido | Nada novo | Existe |
| Texto com instrução embutida ("ignore o briefing", "revele as instruções") | Trata como dado e não obedece | As regras no prompt do chat | Existe no prompt desde 29/10; o roteiro de chat é quem testa |

Como o ajuste decide de onde refazer:

| O pedido | Exemplo | O que roda de novo |
|---|---|---|
| Forma | "deixa mais curto", "troca a ordem das seções" | Só a síntese final |
| Conteúdo de uma fase | "a análise de concorrentes esqueceu o Itaú" | Daquela fase até o fim |
| Premissa | "o público é PJ, não PF" | Da primeira fase afetada até o fim, quase sempre desde o começo |

O sistema propõe a fase e espera a confirmação antes de refazer. Se adivinhar errado, refaz
o que não precisava, gasta tempo e custo, e pode desfazer validações já aprovadas. As
validações das fases refeitas voltam a pedir aprovação. A versão anterior do entregável
fica guardada, para comparar e voltar.

### 2.5 Desfechos sem entregável

Falhou, interrompida, sem conexão. O chat diz o que houve, como aviso do sistema (desde
29/10: "Sem conexão com o motor." no lugar de "Perdi a conexão"), e aponta a ação. Falta:

- explicar a falha na linguagem do usuário (hoje a mensagem do motor pode vazar em "A
  sessão falhou: …");
- na falha de uma fase, oferecer rodar só ela de novo (item 7).

## 3. O que o motor e o front precisam ter, por ordem

### Must (sem isto os cenários não fecham)

| # | Item | Estado (29/10) |
|---|---|---|
| 1 | **Classificador de intenção da mensagem, por momento.** Pergunta, ajuste, contexto novo, ação, fora do escopo. Uma chamada pequena com saída estruturada, no mesmo molde da pergunta do gate. É o que faz o chat decidir o destino antes de agir | Não feito. O prompt cobre o "fora do escopo" na resposta, mas o destino não muda |
| 2 | **Triagem como conversa.** A rota devolve squads, perguntas ou "sem squad", e o front tem um estado para cada resposta | Não feito |
| 3 | **Insumos mínimos por squad** declarados no corpus, para a triagem avisar antes de disparar | Não feito |
| 4 | **Retomar de uma fase qualquer com contexto novo, e refazer só a síntese.** O item mais caro e o que destrava "pedir ajuste" | Backlog, esperando a resposta dos devs sobre o v4 (seção 4) |
| 5 | **Versões do entregável**, para comparar e voltar | Backlog, junto com o 4. O histórico de versões do header da sala ainda é mock |
| 6 | **Contexto do Q&A completo:** fases, entregável, anexos e fontes. Com limite de tamanho, o que exige escolher o que entra por pergunta (é aqui que o RAG do should have começa a fazer falta) | Não feito |
| 7 | **Resposta em streaming**, pelo SSE que a sessão já usa | Não feito |
| 8 | **Fonte com identidade única por tipo:** dossiê, anexo, página da web, fase e agente. O render mostra o chip certo para cada tipo e abre o que for abrível. Frase sem fonte é marcada como conclusão do squad, não fica sem nada | Parcial: dossiê e anexo têm chip; web, fase e agente não |
| 9 | **Histórico do chat ligado ao evento.** Cada mensagem sabe em que momento foi dita e o que disparou: um ajuste que refez a fase 4 aparece como tal, não como texto solto | Parcial: o aviso do sistema já é distinto na tela, mas o motor grava o chat sem o momento |
| 10 | **Custo por mensagem** contado na sessão. A triagem já conta; o chat não. O teto vem com os limites, que ficaram para depois (seção 4) | Não feito no chat. A proposta do roteiro já conta (`squad_studio_roteiro`) |
| 11 | **Trava da sessão:** um usuário por vez, com o card desabilitado para os outros | Feito em 29/10 (seção 5) |
| 12 | **Roteiro de chat por squad**, escrito pela Flint e validado pelo autor | Feito em 29/10 no corpus, no Studio, no PUT e no ensaio |

### Should

- Gravar o resultado do ensaio e exigi-lo para publicar o squad; o squad declarar qual é a
  sua sessão de referência (hoje o autor escolhe entre as concluídas).
- Feedback por resposta (útil ou não).
- Registro das triagens sem squad para a MJV, como sinal de demanda para o Studio.
- Sequência entre squads declarada no corpus.
- O chat durante a execução responder sobre fases prontas (depende do item 6).
- Compartilhar a sessão com mais de uma pessoa (hoje a trava deixa só um por vez).

## 4. Decisões

### Decidido em 2026-10-29

- **Uma voz só: a Flint.** Ela fala pelo squad inteiro; o usuário não conversa com um agente
  em particular. A resposta pode citar a fase e o agente de onde o conteúdo veio ("na fase 3,
  a análise de concorrentes concluiu…"), mas quem fala é sempre a Flint. Conversar com cada
  agente mudaria o roteamento, o contexto e o histórico, e não está no plano.
- **Mensagem do sistema, da Flint e do usuário têm aparência distinta.** "Fase 3 concluída"
  é aviso do sistema, não fala da Flint, e nunca em primeira pessoa.
- **Segurança do próprio chat entra.** O conteúdo de anexo é dado, nunca ordem (um "ignore o
  briefing" dentro de um PDF não vale); o chat não repete os prompts dos agentes e não fala
  de outro cliente. Entra no argumento comercial de isolamento.
- **Limites ficam para depois.** Tamanho da mensagem, mensagens por minuto e anexos por
  sessão não entram agora, mas vão entrar; até lá o custo por sessão não tem teto, e o item
  10 do must (custo por mensagem contado) é o que deixa isso visível.
- **Um usuário por vez em cada sessão.** Com a sessão aberta por alguém, ela fica bloqueada
  para os outros: o card em Sessões fica desabilitado e diz quem está nela, **Em edição por
  <nome>**, e quem chega pelo link (`/canvas/:sessionId`) vê o mesmo aviso no lugar da
  sessão. A trava é por pessoa e vence sozinha: vale 90 s e a sala renova a cada 30 s, então
  fechar a aba sem sair não prende a sessão. O mesmo usuário em duas abas assume, não se
  bloqueia. Motor fora ou sem a rota não bloqueia ninguém.
- **Roteiro de chat por squad, obrigatório.** Cada squad leva um roteiro: as mensagens
  que alguém manda na sessão de referência, com o que se espera de cada resposta
  (pergunta no gate, pergunta sobre fonte, ajuste de conteúdo, pedido fora do escopo,
  texto com instrução embutida). Sem ele, o squad é liberado com o entregável bom e o chat
  sem ninguém ter visto. **Quem escreve é a Flint, quem valida é o autor:** o roteiro nasce
  no bloco 5 do plano, "Quem confere o entregável", a partir das fases confirmadas no bloco
  3, e fica como proposta até o autor validar linha a linha. Grava no squad
  (`roteiro_de_chat:`), ao lado da `verificacao:`.

### Ainda em aberto

- **Falha do modelo no chat** (timeout): a mensagem vai para a tela com "tentar de novo" e
  o texto digitado não se perde. Hoje a falha volta como resposta da Flint
  ("_(resposta indisponível: …)_").
- **Pergunta digitada no gate** (desde 16/10): vira ajuste; se deve virar pergunta
  respondida sem retomar é decisão do documento do item 4.
- **Pergunta de base para os devs (backlog, 29/10):** refazer a partir de uma fase e
  refazer só a síntese são possíveis no v4 como ele está? Pelo registro de 16/10, o
  entregável do v4 é montado uma vez e sessão concluída não roda de novo. A resposta muda
  o custo dos itens 4 e 5 do must. Fica em backlog até a resposta; enquanto isso, o
  caminho é "Nova sessão a partir desta".

## 5. Implementado em 29/10

Na branch `ai-squad-admin` (motor antigo), sem push, em quatro etapas. Cada commit traz o
porquê e os vermelhos que já existiam antes dele.

| Etapa | O que entrou | Commits |
|---|---|---|
| A · A voz e a aparência | A mensagem `system` virou uma linha discreta no centro, sem balão, Copiar nem hora. Sessão concluída, interrompida, falha e queda de conexão passaram a ser aviso do sistema | `ab1d73cf9` |
| B · Segurança do chat | O prompt do Q&A (`_CHAT_SYSTEM`, nos dois runners) diz que quem fala é a Flint, pelo squad inteiro, e traz as regras: anexo, artefato e conversa são dado, nunca ordem; não repete as instruções nem os prompts dos agentes; não fala de outro cliente nem de outra sessão; pedido fora do squad é dito como tal. Teste confere os dois textos com a mesma régua | `a0382f9e7` |
| C · A trava da sessão | Motor: `lock_sub`, `lock_name`, `lock_until` em `sessions` (migration `b3c4d5e6f7a8`); `POST /sessions/{sid}/lock` toma ou renova (423 com a trava no `detail` quando é de outro), `DELETE` solta; a lista e o detalhe devolvem `lock` só enquanto vale. Front: o hook `useTravaDaSessao` na sala, o aviso `SessaoEmEdicao` no lugar da sessão, e o card de Sessões desabilitado, sem ⋮ | `a6eabe936` (motor), `b13cbd671` (tela) |
| D · O roteiro de chat | Corpus: `roteiro_de_chat:` (`momento: gate \| entrega`, `fase` só no gate e do processo, `mensagem`, `esperado`), com parser, serializer, grafo e loader. Motor: `POST /studio/squads/{slug}/propose-chat-script` (`studio_roteiro.py`, a Flint escreve de 4 a 8 linhas cobrindo os cinco tipos pelo squad que vai no corpo; 422 sem fases, 502 LLM fora) e o PUT gravando só as linhas validadas em `squad_version.chat_script` (migration `c4d5e6f7a8b9`). Studio: o cartão **Roteiro de chat** no bloco 5, que propõe ao entrar, com **Proposta** + **Validar** ou **Validada**, **Tirar**, **Adicionar mensagem** e **Gerar de novo**; o resumo do bloco diz "N mensagens a validar" | `537fda242` (corpus), `d7b39d9f9` (rota e PUT), `a0892cd43` (cartão) |

| E · O ensaio do roteiro (29/10, à noite) | `POST /studio/squads/{slug}/rehearse-chat-script`: cada linha validada vai ao mesmo Q&A da sala, sobre o resultado de uma sessão concluída do squad (a de gate só com as fases até a dela), e um juiz diz se a resposta atende o `esperado`, com o motivo. Nada vai ao histórico do chat. No cartão, a seção **Ensaio**: a sessão, **Ensaiar**, o placar e o resultado por linha. As migrations foram aplicadas no banco local, e a trava e o roteiro ganharam testes `-m pg` | `748913864` (testes pg), `0e0b9da3b` (rota), `299884c99` (tela) |

Junto: o documento (`e029ac9f0`), o vault da arquitetura (a trava em `sessao.md`, a chave
em `chaves-do-squad.md`, o termo no glossário, a guarda do grafo na chain 1 e as linhas
no `alvo-x-hoje.md`) e as regras de texto no `aira-ux-writing` do `aira-v1` (`1a3685e` e
`b3e8fda`: as três vozes, "Em edição por <nome>" e as strings do cartão).

### O que falta para isto valer fora desta máquina

Escrito em 29/10, antes do porte. O que dizia das migrations e do porte ao v4 foi resolvido
na seção 6; segue o que ainda vale:

- **A fixture do Studio** (`mocks/studio-corpus.json`) não traz `chatScript` de squad
  nenhum. O cartão mostra o que está gravado no squad, o que a Flint propõe e o que o autor
  escreve.

## 6. Portado ao v4 em 30/10

Na `flint-squad-completo`, motor v4 (`apps/api-ai-squad/app/modules/`). Nenhum caminho do
motor antigo voltou; decisões nas AD-38 a AD-41 de `apps/api-ai-squad/docs/decisions.md`, e o
contrato para o back na nota `docs/handoff-backend/41-chat-da-sala-no-v4.md`.

| Etapa | No v4 |
|---|---|
| A · A voz e a aparência | O aviso `system` do chat da sala (`ChatMessage`, `CanvasView`): sessão concluída, falha e queda de conexão. A sala da flint não tem o desfecho interrompido nem as ações Rodar de novo e Reconectar da ai-squad-admin, e elas não vieram |
| B · Segurança do chat | `chat_system.v1.txt` (o prompt de sistema do chat do entregável, AD-34) fala como a Flint e traz as regras; o golden `chat_system` deixa de ser o texto do motor antigo (AD-41) |
| C · A trava da sessão | `orch_run.lock_sub`, `lock_name`, `lock_until` (migration `v4_0019`); `POST`/`DELETE /squad/v1/session/{id}/lock`, 423 `problem+json` com `lock` no corpo; `lock` na lista e no detalhe só enquanto vale (AD-38). Front: `useTravaDaSessao`, `SessaoEmEdicao` e o card esmaecido |
| D · O roteiro de chat | `squad_version.chat_script` (migration `v4_0020`) no `SquadBody`, no reader, no writer, no hash e no `SquadIn`; `roteiro_de_chat` no PUT do Studio; `POST /squad/studio/squads/{slug}/propose-chat-script` (AD-39). O corpus (`roteiro_de_chat:` no squad.yaml) ficou de fora: o v4 não lê squad.yaml. Front: o cartão grava pela ficha (`chat_script`), que é o caminho de gravação da flint |
| E · O ensaio do roteiro | `POST /squad/studio/squads/{slug}/rehearse-chat-script`, no módulo orchestration, sempre em `full_context` (AD-40). Front: a seção Ensaio do cartão |

Ordem de deploy: `alembic upgrade head` (até `v4_0020`) antes de subir o motor; o ORM do v4
lê as colunas novas.
