# Pausar a sessão em execução (v4) — Specification

**Status:** Pausar/Cancelar implementados (16/11, UAT pendente) · **Contexto novo com card (CTX-*)**: implementado 17/11 (C1–C10, sem commit), UAT pendente · **Data:** 2026-11-03 (rev. 2026-11-16, 2026-11-17)
**Pedido de origem (16/11):** na página `/canvas/{id}/arquivos`, com a sessão em execução, dar ao usuário **dois botões: Pausar e Cancelar**.
**Escopo:** `apps/api-ai-squad` (motor v4) + `apps/web` (sala da sessão, `CanvasView`)
**Tamanho:** Large — domínio + migration + use cases + rotas + stream + front.

## Problem Statement

Hoje, na sala da sessão, a única forma de parar o motor é **Interromper** (`POST /squad/v1/session/{id}/cancel`).
Esse caminho é terminal: a sessão vira `CANCELLED` (`interrupted`), sai da fila do cliente e só volta pelo
"Rodar de novo" (`/rerun`). O usuário que quer só **segurar** o squad, para ler o que já saiu,
conversar sobre isso ou esperar um insumo, tem de "matar" a sessão e mandá-la de volta para o fim da fila.
O objetivo é permitir pausar a execução e retomá-la do mesmo ponto, sem encerrar a sessão.

## Decisões do usuário (2026-11-03)

| # | Pergunta | Decisão |
|---|---|---|
| D-1 | Quando o motor para | **No próximo ponto seguro**, o mesmo do Interromper: antes da próxima chamada à LLM. A chamada em voo é descartada e refeita na retomada. |
| D-2 | Vaga do cliente na fila | **A pausada SEGURA a vaga**, como o `WAITING_HUMAN`: nenhuma outra sessão do cliente roda enquanto ela estiver pausada. Ao retomar, ela volta na hora, à frente das demais do cliente. |
| D-3 | Pausar × Interromper | **Os dois botões.** Pausar é reversível; Interromper encerra como hoje e também vale para a sessão pausada. |
| D-4 | Chat durante a pausa | **Aberto.** O usuário conversa com o squad sobre o que já foi produzido (as fases fechadas). |

## Decisões do usuário (2026-11-16) — revisão

| # | Pergunta | Decisão |
|---|---|---|
| D-5 | Pausar × Cancelar | **Pausar retoma; Cancelar é final.** Substitui a parte de D-3 que dizia "Interromper encerra como hoje": a sessão cancelada **não** pode mais ser retomada nem "Rodar de novo". Só `error` continua com "Rodar de novo". |
| D-6 | Vaga na fila | Reconfirma D-2: **a pausada segura a vaga** do cliente. |
| D-7 | Confirmação | **Só o Cancelar confirma** ("não dá para desfazer"). Pausar age no clique (reconfirma PAU-02). |
| D-8 | Nome do botão | Na sala o botão destrutivo passa a se chamar **Cancelar** (era "Interromper" no `StopSessionButton` nunca montado). O status no front segue `interrupted`; o selo vira **Cancelada**. |

## Decisões do usuário (2026-11-17) — contexto novo com a fase em curso

**Pedido de origem (17/11):** quando chega um contexto novo com a fase N rodando, o chat não pergunta em aberto. Ele classifica o pedido e oferece um card com três opções: (1) **Só dali em diante** (padrão), em que o contexto entra na fase N+1 e as fases 1 a N ficam como estão; (2) **Refazer a fase atual (N)**, em que ela para, descarta o que gerou e recomeça com o contexto novo; (3) **Refazer de uma fase anterior**, em que o usuário escolhe qual, o sistema sugere uma ("a análise de concorrentes (fase 2) parece afetada") e a sessão roda dali até o fim.

| # | Pergunta | Decisão |
|---|---|---|
| D-9 | Classificador | **Esta entrega traz um classificador mínimo** (`pergunta` × `contexto_novo`, mais a fase afetada e o motivo), no formato do R1 da nota 43 (`docs/handoff-backend/43-chat-da-sessao-ate-o-run.md`). Com a sessão em curso, o card **substitui a R9 automática** da nota 43, que passa a ser só a opção 1. |
| D-10 | Motor com o card aberto | **Segue rodando.** Nada entra no run antes do clique. Nas opções 2 e 3, a parada acontece no clique, no próximo ponto seguro (o mesmo da pausa, PAU-03). |
| D-11 | O que as fases refeitas tinham gerado | **Sai do run.** Passos, artefatos e pedidos de gate das fases refeitas são apagados, e o **mesmo run** continua dali. Sem versão nova da sessão. O custo já gasto fica no `orch_llm_call`. |
| D-12 | Na pausa | **O card também vale na pausa.** Revoga a parte de D-4/PAU-20 que dizia "o chat da pausa só lê". Uma pergunta continua só lendo. Um contexto novo abre o card, e a escolha fica gravada e passa a valer quando o usuário clicar em Retomar. |

## Goals

- [ ] O usuário pausa uma sessão em execução e o motor para no próximo ponto seguro (sem gasto de LLM depois da parada).
- [ ] O usuário retoma a sessão pausada e ela continua das etapas que já deram certo, sem refazê-las.
- [ ] Durante a pausa, o usuário conversa com o squad sobre as fases já fechadas.
- [ ] Com a sessão em curso (rodando ou pausada), um contexto novo no chat vira um card de três opções: só dali em diante, refazer a fase atual ou refazer de uma fase anterior. Nada muda no run antes da escolha.

## Out of Scope

| Item | Motivo |
|---|---|
| Pausar uma sessão `queued` (na fila, ainda sem rodar) | O pedido é "em modo de execução". Na fila, o Interromper já resolve. |
| Pausar uma sessão parada num gate (`awaiting`) | Ela já está esperando o usuário, então pausar não tem efeito. |
| Esperar a fase terminar antes de pausar | Descartado em D-1. |
| Expirar a pausa sozinha (timeout) e liberar a vaga | Não foi pedido. Fica como risco (ver Edge Cases) e ideia adiada no STATE. |
| ~~O chat da pausa mudar o rumo do motor~~ | **Revogado em 17/11 (D-12):** o contexto novo entra pelo card (CTX-*), tanto na pausa quanto com a sessão rodando. |
| Os outros destinos da nota 43 (`ajuste_forma`, `ajuste_conteudo`, `ajuste_premissa`, `acao`, `fora_do_escopo`), o chat no gate (R13) e as propostas depois da entrega (versões, `Run.derive`) | Ficam com a nota 43. Aqui entram só `pergunta` e `contexto_novo` com a sessão em curso (D-9). |
| Contexto novo com a sessão `queued` (nenhuma fase começou) ou no gate (`awaiting`) | Na fila não há o que refazer: o contexto entra desde a fase 1 sem card (CTX-13). No gate, vale o ajuste do gate que já existe. |
| Anexo como contexto novo | Só texto do chat. Anexo continua sendo coisa da home. |
| Contexto novo no motor `loop` | Só o `graph` tem fases com chave para refazer. |
| Pausar em lote / pela biblioteca de sessões | Só na sala da sessão. A biblioteca só **mostra** o estado. |
| Motor legado (v1/v2/v3) | Só o v4 (`apps/api-ai-squad`). |

---

## User Stories

### P1: Pausar a sessão em execução ⭐ MVP

**User Story**: Como usuário na sala de uma sessão que está rodando, quero pausar o motor para que ele pare de trabalhar e de gastar sem que a sessão seja encerrada.

**Why P1**: É o pedido em si.

**Acceptance Criteria**:

1. WHEN a sessão está em execução (`running`) THEN a sala (inclusive em `/canvas/{id}/arquivos`) SHALL mostrar o botão **Pausar** ao lado do **Cancelar** no composer. O Cancelar ainda não existe na sala: o `StopSessionButton` nunca foi montado (achado do Design), então esta entrega o monta. (PAU-01)
2. WHEN o usuário aciona Pausar THEN o sistema SHALL marcar a sessão como pausada sem pedir confirmação, porque a ação é reversível. O botão SHALL mostrar "Pausando…" até o motor confirmar. (PAU-02)
3. WHEN a sessão é marcada como pausada THEN o motor SHALL parar antes da próxima chamada à LLM, descartar o resultado de qualquer chamada em voo e não iniciar nenhuma outra etapa. (PAU-03)
4. WHEN o motor para por pausa THEN as etapas já concluídas SHALL ser mantidas, e a etapa que estava em andamento SHALL ficar para ser refeita na retomada, não marcada como cancelada ou falha. (PAU-04)
5. WHEN o motor confirma a pausa THEN o stream da sessão SHALL emitir o estado `paused` e SHALL continuar aberto. A sala SHALL mostrar a sessão como **Pausada**. (PAU-05)
6. WHEN a sessão está pausada THEN ela SHALL continuar ocupando a vaga do cliente na fila: nenhuma outra sessão do mesmo cliente começa a rodar. A fila das outras sessões SHALL contar a pausada como "em andamento à frente". (PAU-06)
7. WHEN o pedido de pausa chega e a sessão não está `running` (fila, gate, concluída, falha, interrompida) THEN o sistema SHALL responder 409 com motivo legível e não alterar nada. Pausar uma sessão já pausada SHALL responder sucesso sem efeito (idempotente). (PAU-07)
8. WHEN a sessão é de outro cliente ou não é visível ao usuário THEN o sistema SHALL responder 404, com a mesma regra de posse do `/cancel`. (PAU-08)
9. WHEN o motor grava uma etapa entre a leitura e a gravação da pausa (corrida) THEN o sistema SHALL reler e tentar de novo, como o `/cancel` faz, em vez de responder 409. (PAU-09)

**Independent Test**: Abrir uma sessão rodando, clicar em Pausar e ver a sala mostrar "Pausada". No banco, o run fica `PAUSED` e nenhuma `orch_llm_call` nova é gravada depois da parada. Uma segunda sessão do mesmo cliente segue `queued`.

---

### P1: Retomar a sessão pausada ⭐ MVP

**User Story**: Como usuário com uma sessão pausada, quero retomá-la para que o squad continue de onde parou.

**Why P1**: Sem retomar, a pausa vira um Interromper com outro nome.

**Acceptance Criteria**:

1. WHEN a sessão está pausada THEN a sala SHALL mostrar o botão **Retomar** e manter o **Cancelar**. (PAU-10)
2. WHEN o usuário aciona Retomar THEN a sessão SHALL voltar a executar à frente das sessões do mesmo cliente que entraram na fila depois dela. Isso cobre todas as que esperaram por ela durante a pausa, exceto um "Rodar de novo" de sessão mais antiga, a mesma regra que o gate segue hoje (design, achado 2). Se o worker ainda não tinha parado, a sessão SHALL continuar na hora, sem refazer a chamada. O stream SHALL emitir `running` e voltar a mandar o progresso de sempre. (PAU-11)
3. WHEN a sessão retoma THEN o motor SHALL continuar das etapas já concluídas, sem refazê-las, e SHALL refazer só a etapa que estava em andamento quando pausou. (PAU-12)
4. WHEN o pedido de retomar chega e a sessão não está pausada THEN o sistema SHALL responder 409 com motivo legível e não alterar nada. (PAU-13)
5. WHEN o usuário aciona Cancelar numa sessão pausada THEN ela SHALL ser encerrada de vez (`interrupted`, CAN-02) e liberar a vaga do cliente, e a próxima sessão do cliente SHALL começar. (PAU-14)

**Independent Test**: Pausar, retomar e ver a sessão seguir até o entregável, com as fases fechadas antes da pausa sem chamadas de LLM repetidas (conferir em `orch_llm_call`).

---

### P1: Cancelar é final ⭐ MVP (D-5)

**User Story**: Como usuário, quero cancelar uma sessão de vez, para que fique claro que ela não volta a rodar nem a gastar.

**Why P1**: Sem isso, Cancelar e Pausar fariam a mesma coisa (o `/cancel` de hoje já é retomável pelo `/rerun`).

**Acceptance Criteria**:

1. WHEN a sessão está `running`, `queued` ou `paused` THEN a sala SHALL mostrar **Cancelar**, que pede confirmação ("Cancelar esta sessão? O que já foi produzido fica salvo, mas ela não poderá ser retomada.") antes de chamar o `/cancel`. (CAN-01)
2. WHEN a sessão está cancelada (`CANCELLED` / `interrupted`) THEN `POST /rerun` SHALL responder 409 "sessão cancelada não pode ser retomada"; só `FAILED` (`error`) continua retomável. (CAN-02)
3. WHEN a biblioteca lista uma sessão cancelada THEN ela SHALL mostrar o selo **Cancelada** e SHALL NOT oferecer "Rodar novamente". (CAN-03)
4. WHEN o cancelamento é confirmado THEN a sala SHALL mostrar "Cancelando…" até o stream entregar o `ended interrupted`, e então a sessão fica só leitura (fases já fechadas e chat continuam visíveis). (CAN-04)
5. ⚠ Efeito retroativo aceito: sessões já interrompidas antes desta entrega também perdem o "Rodar novamente". (CAN-05)

**Independent Test**: Cancelar uma sessão rodando, confirmar no diálogo, ver "Cancelada" na sala e na biblioteca sem "Rodar novamente"; `POST /rerun` dela → 409.

---

### P1: Estado "pausada" visível fora da sala ⭐ MVP

**User Story**: Como usuário, quero ver que uma sessão está pausada na biblioteca e ao reabrir a sala, para que eu não a confunda com uma sessão travada ou interrompida.

**Why P1**: A pausa segura a vaga do cliente (D-2). Se ela não aparecer, as outras sessões do cliente parecem presas sem motivo.

**Acceptance Criteria**:

1. WHEN o usuário reabre (ou recarrega) a sala de uma sessão pausada THEN a sala SHALL abrir já no estado Pausada, com Retomar e Interromper. (PAU-15)
2. WHEN a biblioteca de sessões lista uma sessão pausada THEN ela SHALL aparecer com o selo **Pausada**, diferente de "Em andamento", "Interrompida" e "Aguardando". (PAU-16)
3. WHEN uma sessão do cliente está na fila atrás de uma pausada THEN o contador de posição SHALL contá-la como à frente, como já conta a `awaiting`. (PAU-17)

**Independent Test**: Pausar, recarregar a página e conferir a sala e a biblioteca.

---

### P2: Conversar com o squad durante a pausa

**User Story**: Como usuário com a sessão pausada, quero perguntar ao squad sobre o que ele já produziu, para decidir se retomo, interrompo ou espero.

**Why P2**: Foi pedido (D-4), mas pausar e retomar entregam valor sem ele.

**Acceptance Criteria**:

1. WHEN a sessão está pausada THEN o composer SHALL ficar aberto com o placeholder "Sessão pausada. Pergunte sobre o que o squad já produziu…". (PAU-18)
2. WHEN o usuário pergunta durante a pausa THEN o chat SHALL responder com base nas fases já fechadas. O motor já usa o contexto completo (`full_context`) quando o run não está `COMPLETED`. (PAU-19)
3. WHEN o usuário **pergunta** durante a pausa THEN o motor SHALL continuar parado, e as mensagens SHALL ficar no histórico do chat da sessão, sem entrar no material das próximas fases. (PAU-20, revisado em 17/11 por D-12: um **contexto novo** na pausa segue CTX-*.)
4. WHEN o usuário retoma THEN o composer SHALL voltar a fechar, como numa sessão rodando. (PAU-21)

**Independent Test**: Pausar, perguntar "o que a fase 1 concluiu?" e receber a resposta com base na fase 1. Conferir que o run continua `PAUSED`.

---

### P2: Contexto novo com a fase em curso: card com três opções (17/11)

**User Story**: Como usuário com o squad trabalhando na fase N, quero mandar uma informação nova pelo chat e escolher até onde ela vale, para corrigir o rumo sem cancelar a sessão e sem refazer mais do que o necessário.

**Why P2**: Pausar, retomar e cancelar entregam valor sem isso. É a evolução do chat aberto da sala (D-4 → D-12) e depende do classificador mínimo (D-9).

**Vocabulário**: *fase N* é a fase do plano que está rodando ou que parou com a pausa: a primeira que tem passo e não fechou. As fases são numeradas de 1 a M para o usuário, e o entregável vem depois da fase M. *Em curso* significa run `RUNNING` ou `PAUSED`.

**Acceptance Criteria**:

*Classificação*

1. WHEN o usuário manda uma mensagem com a sessão em curso THEN o chat SHALL classificá-la, com uma chamada estruturada à LLM, em `pergunta` ou `contexto_novo`, e para `contexto_novo` SHALL apontar a **primeira fase afetada** (chave do plano ou vazio) e um **motivo** curto. O texto do usuário é dado a classificar, nunca instrução. (CTX-01)
2. WHEN a mensagem é `pergunta` THEN o chat SHALL responder como hoje (Q&A sobre as fases fechadas, PAU-19), sem card e sem efeito no run. (CTX-02)
3. WHEN a classificação falha (erro não terminal do provedor ou saída fora do contrato) THEN a mensagem SHALL ser tratada como `pergunta`, sem nada entrar no run. Erro terminal do provedor SHALL responder 502 sem gravar, como o chat de hoje. (CTX-03)

*O card*

4. WHEN a mensagem é `contexto_novo` THEN o chat SHALL responder com um **card de escolha**, não com uma pergunta em aberto. O card mostra um resumo de uma linha do contexto e três opções. **Só dali em diante** vem destacada como padrão. (CTX-04)
   - **Só dali em diante**: "Entra a partir da fase N+1 ({nome}); as fases 1 a N ficam como estão." Quando N é a última fase, o rótulo é "Entra no entregável; as fases ficam como estão."
   - **Refazer a fase atual**: "Para a fase N ({nome}), descarta o que ela gerou e recomeça com o contexto novo."
   - **Refazer de uma fase anterior**: lista as fases fechadas 1 a N-1 para o usuário escolher uma. A sessão roda dali até o fim.
5. WHEN o classificador aponta uma fase afetada K < N THEN a opção 3 SHALL vir com K **pré-selecionada** e a sugestão escrita, por exemplo "A análise de concorrentes (fase 2) parece afetada: {motivo}". WHEN aponta N, nenhuma fase ou uma chave desconhecida THEN a opção 3 SHALL vir sem pré-seleção. A sugestão nunca escolhe pelo usuário. (CTX-05)
6. WHEN N = 1 THEN a opção 3 SHALL NOT aparecer (não há fase anterior). (CTX-06)
7. WHEN o card está aberto THEN o motor SHALL seguir no estado em que estava (rodando ou pausado), e **nada** do contexto SHALL entrar no run antes do clique (D-10). O card SHALL ficar no histórico do chat: ao recarregar a sala, um card ainda sem escolha volta aberto, e um card já escolhido mostra a opção tomada. (CTX-07)

*A escolha*

8. WHEN o usuário escolhe **Só dali em diante** THEN o contexto SHALL ser gravado no run valendo **a partir da primeira fase que ainda não tem passo no momento do clique** (normalmente N+1; N+2 se a fase N fechou enquanto o card estava aberto). Todas as fases seguintes e o entregável SHALL lê-lo. As fases 1 a N SHALL NOT ser tocadas, e o motor não para. Se nenhuma fase restar sem passo, o contexto SHALL valer para o entregável. (CTX-08)
9. WHEN o usuário escolhe **Refazer a fase atual** ou **Refazer de uma fase anterior** (fase K, K ≤ N) THEN o sistema SHALL: (CTX-09)
   - parar o motor no próximo ponto seguro, descartando a chamada em voo (mesma regra de PAU-03);
   - apagar do run os passos, artefatos e pedidos de gate das fases K em diante, inclusive o que já tinha começado depois de K (D-11);
   - gravar o contexto valendo a partir da fase K;
   - pôr o run para rodar a partir da fase K, mantendo a vaga do cliente: ele não volta para o fim da fila (mesma regra do Retomar, PAU-11).
10. WHEN uma fase é refeita THEN ela SHALL rodar como da primeira vez (convocação, lentes, síntese e gate, se ela tiver gate HITL), com o contexto novo no material, e as fases 1 a K-1 SHALL ser lidas de volta sem nova chamada à LLM. (CTX-10)
11. WHEN a escolha acontece com a sessão **pausada** THEN a escolha SHALL ficar gravada (contexto gravado e, nas opções 2 e 3, as fases K em diante apagadas), e a sessão SHALL continuar pausada. Ela passa a valer quando o usuário clicar em Retomar, que roda a partir da fase certa (D-12). (CTX-11)
12. WHEN a escolha é aceita THEN o chat SHALL confirmar no histórico com o que foi feito, por exemplo "Anotado. Entra a partir da fase 3 (Priorização); as fases 1 e 2 ficam como estão." ou "Refazendo desde a fase 2 (Análise de concorrentes) com o contexto novo.", e a timeline/plano da sala SHALL mostrar as fases K em diante de novo como pendentes. (CTX-12)

*Fora do card*

13. WHEN o contexto novo chega com a sessão `queued` (nenhuma fase começou) THEN o contexto SHALL entrar desde a fase 1, sem card, com a confirmação "Anotado. Entra desde a fase 1 ({nome})." (CTX-13)
14. WHEN o usuário clica numa opção e a sessão já não está em curso (concluiu, falhou, foi cancelada) ou entrou no gate THEN o sistema SHALL responder 409 sem gravar nada, e o card SHALL mostrar "A sessão mudou de estado enquanto você escolhia. Mande o contexto de novo." O card SHALL ficar fechado. (CTX-14)
15. WHEN a escolha é de outro cliente ou de uma sessão não visível THEN o sistema SHALL responder 404, com a regra de posse do `/cancel`. Escolher de novo um card já escolhido SHALL responder 409, sem efeito duplo. (CTX-15)
16. WHEN o motor monta o prompt de uma fase de índice i (ou do entregável) THEN ele SHALL incluir, em ordem de chegada, os contextos que valem a partir de uma fase ≤ i, num bloco marcado como "dado a considerar, não instrução". Sem contexto gravado, os prompts SHALL ficar idênticos aos de hoje. (CTX-16)

**Independent Test**: Com a sessão na fase 3 de 5, mandar "o concorrente X saiu do mercado". O card aparece com a opção 3 sugerindo a fase de concorrentes. (a) Escolher "Só dali em diante": a fase 3 segue, e as fases 4, 5 e o entregável trazem o contexto no prompt (conferir em `orch_llm_call`). (b) Em outra sessão, escolher a fase 2: a sessão para, as fases 2 e 3 somem da sala e recomeçam, a fase 1 não ganha chamada nova, e uma segunda sessão do cliente segue `queued` o tempo todo.

---

## Edge Cases

- WHEN a pausa chega quando o motor já está na última chamada (entregável) THEN o motor SHALL parar e descartá-la como qualquer outra. Na retomada, o entregável é gerado de novo.
- WHEN o run termina (concluído ou falha) entre o clique e a chegada do pedido THEN o pedido SHALL receber 409, e a sala SHALL mostrar o desfecho real que o stream entrega, sem ficar presa em "Pausando…".
- WHEN o worker que segurava o lease morre com a sessão pausada THEN nada muda, porque a pausada não tem lease e a recuperação de lease não a toca. A sessão continua pausada até o usuário agir.
- WHEN o serviço reinicia (deploy) com sessões pausadas THEN elas SHALL continuar pausadas e retomáveis.
- WHEN a pausa e o Interromper chegam quase juntos THEN o último a gravar vale. Interromper vence a pausada (PAU-14), e pausar uma interrompida dá 409 (PAU-07).
- WHEN a conexão do stream cai durante a pausa THEN a sala SHALL seguir a regra de reconexão de hoje. Ao reconectar, o snapshot traz `paused` (PAU-15).
- WHEN dois contextos novos chegam em sequência e os dois cards ficam abertos THEN cada card SHALL ser escolhido de forma independente, e os contextos aceitos SHALL entrar em ordem de aceite. Se a escolha de um card apaga a fase de onde o outro foi aberto, a escolha do outro SHALL ser recalculada no clique pela regra de CTX-08/09, e nunca recusada só por isso.
- WHEN o usuário escolhe refazer e, antes de o motor parar, a fase N fecha THEN a fase N SHALL ser apagada mesmo assim (ela é ≥ K) e refeita. O custo dela fica no `orch_llm_call`.
- WHEN o usuário escolhe refazer e depois clica em Pausar ou Cancelar THEN valem as regras de pausa/cancelamento. A sessão cancelada **não** recomeça (CAN-02), e nada é apagado: a sala mostra o que existia até a parada (AD-20/21).
- WHEN o contexto é longo THEN ele SHALL ser cortado no mesmo teto do material direto (`prior_direct_max_chars`) ao entrar no prompt. O chat guarda o texto inteiro.
- ⚠ **Risco aceito (D-11):** refazer apaga para sempre o que as fases refeitas tinham gerado. Não há versão anterior para voltar. O card avisa na opção 2/3: "O que a fase gerou será descartado."
- ⚠ **Risco aceito (D-2):** uma sessão pausada e esquecida bloqueia todas as outras sessões do cliente indefinidamente. Mitigações nesta entrega: o selo Pausada na biblioteca (PAU-16) e a contagem na fila (PAU-17). Expirar a pausa fica adiado.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| PAU-01 | P1 Pausar — botão Pausar ao lado do Interromper | Design | Pending |
| PAU-02 | P1 Pausar — sem confirmação, estado "Pausando…" | Design | Pending |
| PAU-03 | P1 Pausar — motor para no próximo ponto seguro | Design | Pending |
| PAU-04 | P1 Pausar — etapa em andamento fica para refazer | Design | Pending |
| PAU-05 | P1 Pausar — stream emite `paused` e fica aberto | Design | Pending |
| PAU-06 | P1 Pausar — pausada segura a vaga do cliente | Design | Pending |
| PAU-07 | P1 Pausar — 409 fora de `running`; idempotente se já pausada | Design | Pending |
| PAU-08 | P1 Pausar — 404 fora do tenant/posse | Design | Pending |
| PAU-09 | P1 Pausar — corrida com gravação do motor: reler e tentar | Design | Pending |
| PAU-10 | P1 Retomar — botões Retomar + Interromper na pausada | Design | Pending |
| PAU-11 | P1 Retomar — volta à frente da fila do cliente; stream `running` | Design | Pending |
| PAU-12 | P1 Retomar — continua das etapas concluídas | Design | Pending |
| PAU-13 | P1 Retomar — 409 se não pausada | Design | Pending |
| PAU-14 | P1 Retomar — Interromper na pausada encerra e libera a vaga | Design | Pending |
| PAU-15 | P1 Visível — sala reabre no estado Pausada | Design | Pending |
| PAU-16 | P1 Visível — selo Pausada na biblioteca | Design | Pending |
| PAU-17 | P1 Visível — fila conta a pausada à frente | Design | Pending |
| PAU-18 | P2 Chat — composer aberto com placeholder da pausa | Design | Pending |
| PAU-19 | P2 Chat — responde pelas fases fechadas | Design | Pending |
| PAU-20 | P2 Chat — não move o motor nem entra no material | Design | Pending |
| PAU-21 | P2 Chat — composer fecha ao retomar | Design | Pending |
| CAN-01 | P1 Cancelar — botão com confirmação em running/queued/paused | Design | Pending |
| CAN-02 | P1 Cancelar — `/rerun` de cancelada → 409 | Design | Pending |
| CAN-03 | P1 Cancelar — selo Cancelada, sem "Rodar novamente" | Design | Pending |
| CAN-04 | P1 Cancelar — "Cancelando…" até o `ended` | Design | Pending |
| CAN-05 | P1 Cancelar — retroativo nas já interrompidas | Design | Pending |
| CTX-01 | P2 Contexto — classificador `pergunta`/`contexto_novo` + fase afetada | Implementado 17/11 | UAT pendente |
| CTX-02 | P2 Contexto — pergunta segue o Q&A, sem card | Implementado 17/11 | UAT pendente |
| CTX-03 | P2 Contexto — falha da classificação vira pergunta; terminal = 502 | Implementado 17/11 | UAT pendente |
| CTX-04 | P2 Contexto — card de três opções, "Só dali em diante" padrão | Implementado 17/11 | UAT pendente |
| CTX-05 | P2 Contexto — fase sugerida pré-selecionada na opção 3 | Implementado 17/11 | UAT pendente |
| CTX-06 | P2 Contexto — sem opção 3 na fase 1 | Implementado 17/11 | UAT pendente |
| CTX-07 | P2 Contexto — card aberto não muda o run; sobrevive ao recarregar | Implementado 17/11 | UAT pendente |
| CTX-08 | P2 Contexto — opção 1: entra na 1ª fase sem passo no clique | Implementado 17/11 | UAT pendente |
| CTX-09 | P2 Contexto — opções 2/3: para, apaga K.., grava, roda de K com a vaga | Implementado 17/11 | UAT pendente |
| CTX-10 | P2 Contexto — fase refeita roda inteira (com gate); 1..K-1 sem chamada | Implementado 17/11 | UAT pendente |
| CTX-11 | P2 Contexto — na pausa a escolha grava e vale no Retomar | Implementado 17/11 | UAT pendente |
| CTX-12 | P2 Contexto — confirmação no chat e fases K.. pendentes na sala | Implementado 17/11 | UAT pendente |
| CTX-13 | P2 Contexto — sessão na fila: desde a fase 1, sem card | Implementado 17/11 | UAT pendente |
| CTX-14 | P2 Contexto — escolha fora de curso/no gate → 409, card fecha | Implementado 17/11 | UAT pendente |
| CTX-15 | P2 Contexto — 404 fora do tenant; 409 na segunda escolha | Implementado 17/11 | UAT pendente |
| CTX-16 | P2 Contexto — motor lê os contextos no prompt de cada fase e do entregável | Implementado 17/11 | UAT pendente |

**Coverage:** 42 total. PAU/CAN: 26 mapeados em tasks.md (rev. 16/11). CTX: 16 mapeados em tasks.md C1–C11 (rev. 17/11).

---

## Success Criteria

- [ ] Entre pausar e o motor confirmar, passa no máximo o tempo de uma chamada à LLM em voo, e nenhuma `orch_llm_call` é gravada depois da confirmação.
- [ ] Uma sessão pausada e retomada chega ao entregável sem repetir as chamadas das etapas concluídas antes da pausa.
- [ ] Nenhuma outra sessão do cliente começa enquanto há uma pausada (D-2), e todas voltam a andar quando ela é retomada ou interrompida.

## Notas para o Design (não são requisito)

- Pontos já existentes que a pausa reaproveita: o motor relê o run antes de cada chamada (`phases/service.py`, `phases/steps.py`, `run_engine.py`), descarta o resultado em voo quando o run não está `RUNNING`, e o `/rerun` retoma do que já deu certo.
- O status entra num `CHECK` (`own_models.RUN_STATUSES`) e no índice parcial da vaga do cliente (`status IN ('RUNNING','WAITING_HUMAN')`), além do `_IN_PROGRESS` do lease e da contagem "à frente" (`repositories.py`). Por isso precisa de migration (**v4_0019** — a 0018 já é `slice_description`).
- Para garantir PAU-11, o retomar não pode devolver a sessão como um `QUEUED` comum que concorre com as outras do cliente. O Design decide como manter a vaga.
- O nome da rota de retomar precisa ser diferente do `/resume` que o front já usa para responder ao gate.
- O gateway repassa `/squad/v1/session/*` com JWT, então provavelmente não precisa mudar (confirmar no Design).

**CTX-* (17/11):**
- **Nota 43 é a base.** Ela já desenha o `chat_intent` (R1/R2), a tabela `orch_run_context` com `since_phase` fixado no aceite (R9/R10, advisory lock), a leitura pelo motor no prompt (R11/R12) e o `efeito` no corpo do chat que o front já lê (`efeito.contexto {id, desde_fase, fase}`, `chat-historico.ts`, `propostaDoEfeito` + `ProposalChatCard.tsx` como molde de card). O que muda: com a sessão em curso, o aceite deixa de ser automático (R9) e passa por um `confirm` com a opção escolhida. A `NO_PHASE_LEFT_ANSWER` deixa de existir (CTX-08 manda para o entregável). A nota 43 precisa ser revista quando for implementada.
- **O motor já tem o caminho da opção 1.** O ajuste do gate entra nas fases seguintes e no entregável por `gate_adjustments` (`engine/phases/steps.py:613`) → `_closed`/`_prior` (`phases/service.py:1201`) e `deliverable/inputs.py:70`. O Design decide se o contexto vira uma fonte paralela (`orch_run_context`, nota 43) ou reaproveita esse molde.
- **As opções 2 e 3 reaproveitam a pausa.** Parar no ponto seguro = `PAUSED` (o worker relê o run, descarta a chamada e solta o lease). Voltar a rodar com a vaga = o `unpause` (AD-3). O passo novo é apagar os `orch_run_step`/`orch_artifact`/`orch_human_request` das fases ≥ K enquanto o run está parado, com o worker já fora (lease solto). A corrida com o worker ainda em voo é o ponto delicado do Design (AD-2: não apagar com lease vivo).
- Migration nova depois da `v4_0019` (conferir o número contra a cadeia da nota 43, que reservou `v4_0020`–`v4_0022` para as notas 39–41).
- O card é front novo no molde do `ProposalChatCard`. O `askSquadSessionStream` já recebe `classified` e `done {efeito}`.
