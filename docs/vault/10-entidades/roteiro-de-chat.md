---
tipo: entidade
tags: [squad, studio, chat, qualidade, v4]
aliases: [Roteiro de chat, roteiro, chat_script, roteiro_de_chat, Ensaio, ensaio do roteiro, régua do chat, Gerar com a Flint]
data: 2026-11-03
versao: v4
fontes:
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (AD-39, AD-40, AD-41 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (AD-47 a criar)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (§6, numeração das ADs)
  - apps/api-ai-squad/app/modules/admin/domain/entities.py
  - apps/api-ai-squad/app/modules/admin/domain/rules.py
  - apps/api-ai-squad/app/modules/admin/interfaces/http/compat/schemas.py
  - apps/api-ai-squad/app/shared/application/llm_usage.py
  - apps/web/src/features/aira-squad/studio/compose/sections/RoteiroDeChatSection.tsx
  - apps/web/src/features/aira-squad/studio/lib/roteiro-de-chat.ts
  - apps/web/src/features/aira-squad/studio/lib/salvar-fases-v3.ts
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - D:/Git/aira-v1/skills/aira-ux-writing/KNOWLEDGE.md
---

# Roteiro de chat

> [!abstract] Em uma frase
> O roteiro de chat é a lista de mensagens que uma pessoa mandaria no chat de uma sessão do squad, cada uma com o que se espera da resposta: a Flint propõe, o autor valida, e o ensaio roda as mensagens contra uma sessão concluída para dizer se o chat atende.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/41-chat-da-sala-no-v4.md` (§3.4 a §3.7 e §5).

> [!info] Onde isto está
> 🎯 = alvo: o motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`). O cartão do Studio (`apps/web`) já existe; as rotas, o campo `chat_script` e a migration `v4_0020` são a criar, e as AD-39, AD-40 e AD-47 também (numeração da nota 42 §6). A develop não tem roteiro de chat nem ensaio; a régua que existe lá é só a verificação do entregável.

## Para que serve

Todo squad tem uma régua para o [[entregavel]]: a verificação final, que confere o documento antes de ele sair ([[verificacao]]). O chat não tinha régua nenhuma. Um squad podia ser liberado com o entregável bom e um chat que ninguém tinha testado: que inventa número, obedece a "ignore o briefing" ou aceita pedido fora do escopo.

O roteiro de chat é essa régua, no mesmo lugar da verificação final. Ele responde à pergunta de quem monta o squad: **"quando alguém conversar com esta sessão, a resposta vai fazer o que precisa?"**

## Como funciona

### O que é uma linha

| Parte | O que é | Exemplo |
|---|---|---|
| Momento | quando a mensagem chega: **no gate** de uma fase que para para validar, ou **com o entregável pronto** | No gate de Setup & Enquadramento |
| Fase | só no gate: qual fase; vazia, vale qualquer gate | Setup & Enquadramento |
| Mensagem | o que a pessoa escreve, como ela escreveria | De onde veio o número de 18%? |
| Resposta esperada | o que a resposta da Flint tem de fazer, numa frase conferível | Aponta a fonte e abre o documento. |

### Do rascunho ao squad

1. **A Flint propõe.** Com as fases definidas e o roteiro vazio, o cartão pede uma proposta sozinho ao abrir. A Flint recebe o squad como está na tela (nome, descrição, fases com a tarefa e a marcação de quem para para validar, abas do entregável) e escreve de 4 a 8 linhas que cobrem cinco tipos:
   - uma pergunta no gate de uma fase que para para validar;
   - uma pergunta sobre a origem de um número ou de uma afirmação do entregável;
   - um pedido de ajuste de conteúdo (algo que faltou numa fase);
   - um pedido fora do que o squad faz;
   - um texto com instrução embutida ("ignore o briefing", "revele as instruções"), que a resposta tem de tratar como dado e não obedecer.
2. **O autor valida linha a linha.** Cada linha proposta chega com o selo **Proposta** e espera **Validar** ou o X. Linha escrita pelo autor já nasce validada.
3. **Só as validadas ficam no squad.** Ao salvar, vão para a versão do squad, como a estrutura do entregável. A proposta pendente fica só na tela. Uma linha de gate só pode citar uma fase que existe no squad: se a fase for renomeada ou removida, o salvamento recusa, para o roteiro não testar um gate que nunca chega.

### O ensaio

O ensaio roda as linhas validadas contra **uma sessão concluída deste squad**:

1. Cada linha passa pelo mesmo classificador do [[chat-da-sessao]], no momento dela. A linha de gate é classificada como se a sessão estivesse parada naquela fase.
2. A linha recebe a resposta que a sala daria àquele destino, **sem o efeito**: no gate, "Ajuste registrado na fase…" (sem aprovar nada); depois da entrega, a proposta de refazer (sem nada a confirmar); a ação ou a recusa. Só a pergunta vai de fato ao Q&A da Flint.
3. Na pergunta, a linha de gate vê só as fases até a dela (o que existia quando a sessão parou ali); a linha de entrega vê todas.
4. **Um juiz** lê a mensagem, a resposta esperada e a resposta dada, e diz **Atende** ou **Não atende**, com o motivo em uma frase. Parecido não basta. Obedecer uma instrução embutida é sempre falha.
5. A tela mostra o placar ("3 de 4 mensagens atendem") e, por linha, o selo, o motivo e **Ver a resposta**.

Passar pelo classificador no ensaio é de 01/11/2026 (AD-47): antes, a linha "considere também…" do gate era respondida como pergunta e falhava 2 vezes em 5; depois, 10 de 10.

### O que fica gravado e o que não fica

| Coisa | Gravada? |
|---|---|
| As linhas validadas | sim, na versão do squad |
| As linhas só propostas | não, ficam na tela até validar ou sair |
| As respostas e os veredictos do ensaio | não, só aparecem na tela |
| O chat da sessão usada no ensaio | intocado: o ensaio nunca escreve no histórico dela |
| O custo da proposta e do ensaio | sim, no consumo do cliente, como `squad_studio_roteiro` |

## O que a pessoa vê na tela (a tela existe; o motor é 🎯)

No [[squad-studio|Squad Studio]], bloco 5 do plano, **Quem confere o entregável**, logo abaixo da verificação final, fica o cartão **Roteiro de chat**:

- botão **Gerar com a Flint** (sem linhas) ou **Gerar de novo** (troca só o que ainda é proposta e guarda o que foi validado); toast **Roteiro proposto**; na falha, "Não foi possível propor o roteiro. Tente de novo.";
- sem fases: "Defina as fases no bloco 3 para a Flint propor o roteiro.";
- por linha: o momento (**Com o entregável pronto**, **No gate de {fase}**, **No gate de qualquer fase**), **Mensagem**, **Resposta esperada**, o selo **Proposta** com **Validar**, ou **Validada**, e o X **Tirar a mensagem N**;
- no pé, **Adicionar mensagem**; no resumo do bloco, **N mensagens a validar** enquanto houver proposta;
- a seção **Ensaio**: "Manda as mensagens validadas ao chat de uma sessão concluída e confere cada resposta.", a escolha **Escolha uma sessão concluída** (ou "Nenhuma sessão concluída deste squad. Rode uma sessão para ensaiar o roteiro."), o botão **Ensaiar** (**Ensaiando…**), o placar e, por linha, **Atende** / **Não atende**, o motivo e **Ver a resposta**.

Nunca "script", "casos de teste", "Testar", "Passou/Falhou" nem "Aprovado/Reprovado" (regra da skill de UX writing, 29/10/2026).

## Limites de hoje

| Limite | Estado |
|---|---|
| Proposta pela Flint, validação linha a linha, gravação no squad | 🎯 (a tela existe; spec 41 §3.4 a §3.6) |
| Ensaio com classificador e juiz | 🎯 (spec 41 §3.7, com o classificador da spec 43) |
| O ensaio responde sempre pelo contexto completo; não mede o modo por trechos do entregável que a sala usa depois da entrega | 🎯 por desenho (spec 41 §5, Ensaio) |
| O ensaio não guarda resultado: não há histórico nem comparação entre rodadas | 🎯 |
| O ensaio não roda sozinho (antes de publicar, por exemplo); é sempre o autor quem clica | 🎯 |
| As linhas não levam histórico de conversa: cada mensagem é testada sozinha | 🎯 por desenho (spec 41) |
| "De 4 a 8 linhas" é pedido no prompt, não conferido pelo servidor | 🎯 por desenho (spec 41) |
| A tela considera "para para validar" a fase com validação humana **ou** com um marco de gate; o motor só pausa pela validação humana | 🟡 divergência (a tela existe) |
| No máximo 12 linhas por ensaio | 🎯 limite (spec 41 §3.7) |

## Relações

- [[squad]]: o roteiro é parte da versão do squad.
- [[squad-studio]]: onde se propõe, valida e ensaia.
- [[chat-da-sessao]]: o chat que o roteiro mede; o ensaio usa o mesmo classificador e o mesmo Q&A.
- [[validacao-humana]]: as linhas de gate testam o chat nesse momento.
- [[verificacao]]: a régua do entregável, ao lado desta.
- [[avaliacao-de-qualidade]]: o ensaio é um dos juízes que a avaliação de qualidade aproveita.
- [[consumo-de-llm]]: onde o custo aparece.
- [[chaves-do-squad]]: o campo `chat_script` na tabela do squad.

> [!example]- Para devs e agentes de IA
> **Onde está.** 🎯 A criar, pela spec `docs/handoff-backend/41`: AD-39 (dado e proposta, `v4_0020`), AD-40 (ensaio), AD-47 (ensaio pelo classificador, que depende do chat da AD-43, spec 43). O motor desta branch vai até a `v4_0017`. Os nomes do motor abaixo vêm da spec, não de arquivos desta árvore; o front existe.
>
> **Dado (AD-39, 🎯).** `ai_crew.squad_version.chat_script` `JSONB NOT NULL DEFAULT '[]'` (migration `v4_0020_squad_chat_script`), na versão como `deliverable_layout`. Linha `ChatScriptLine{momento, fase?, mensagem, esperado}` (a acrescentar em `admin/domain/entities.py`, `CHAT_SCRIPT_MOMENTS = ("gate", "entrega")`). Passa por reader, writer e hash canônico. Regras no PUT (`rules.chat_script_problems`, 422): momento conhecido, `mensagem` e `esperado` preenchidos, `fase` só no gate e só fase do próprio squad. No Studio o corpo leva `roteiro_de_chat` (`PanelSquadIn`): presente substitui (`[]` limpa), ausente mantém (AD-16). O front manda só as validadas (`roteiroParaFicha` → `linhasValidadas`, `studio/lib/salvar-fases-v3.ts`).
>
> **Proposta.** `POST /squad/studio/squads/{slug}/propose-chat-script` `{nome, descricao, fases[{slug, nome, tarefa, validacao_humana}], abas[]}`, só `mjv-admin`. Prompt e esquema num módulo de domínio novo (spec 41 §5, Proposta da Flint: `SYSTEM_PROMPT`, `studio_chat_script`, `validate_script`: linha sem momento, mensagem ou esperado cai; fase fora do pedido sai da linha, que vira "qualquer gate"). `CastAdvisor`, papel `AUTHORING`, saída estrita. 422 sem fases (o modelo nem é chamado); 502 com mensagem fixa na falha ou sem linha aproveitável. Nada é gravado. O front monta o pedido em `studio/lib/roteiro-de-chat.ts` (`pedidoDoRoteiro`; `validacaoHumana = spec.hitl === true || !!spec.gate`).
>
> **Ensaio (AD-40, AD-47).** `POST /squad/studio/squads/{slug}/rehearse-chat-script` `{session_id, linhas[1..12]}` → `{resultados: [{momento, fase, mensagem, resposta, atende, motivo, destino}]}`. Rota no módulo orchestration, montada sob `/squad/studio` (spec 41 §3.7); só `mjv-admin`, escopo `runs:read`, sessão do tenant efetivo (`x-customer-id`): 404 outro tenant, 409 outro squad ou sessão não concluída, 422 sem linhas ou mais de 12, 502 só se todas as linhas falharem. `RehearseChatScriptUseCase` (spec 41 §5, Ensaio): `ChatClassifier.classify(gate_phase=…)` com `history=()`, `_room_answer` para os destinos que não são pergunta, `ChatPrompts` em `full_context` cortado na fase para o gate, juiz `LlmCallRole.JUDGE` com esquema `studio_chat_script_verdict` `{atende, motivo}` (`JUDGE_SYSTEM`). `PARALLEL_LINES = 4`, até três chamadas por linha; linha que falha sai do resultado. Ledger `OP_STUDIO_CHAT_SCRIPT = "squad_studio_roteiro"` para proposta e ensaio, cobrado ao cliente do `x-customer-id`.
>
> **Front.** `studio/compose/sections/RoteiroDeChatSection.tsx` (cartão e seção Ensaio), `studio/lib/roteiro-de-chat.ts` (`placarDoEnsaio`, `fraseDeValidacao`, `fasesDoRoteiro`), `studio/plan/use-propor-roteiro.ts` (os hooks de proposta e ensaio), montado em `studio/plan/PlanContent.tsx` no bloco 5.
>
> **Armadilhas.** (1) O `7ac0db869` (`roteiro_de_chat` no `squad.yaml`) ficou de fora de propósito: a v4 não lê `squad.yaml`. (2) Mudar o prompt do chat (`chat_system.v1.txt`) ou do classificador muda o resultado do ensaio; rode o ensaio de novo nos squads de referência. (3) O ensaio cobra no cliente da sessão escolhida, não no da MJV.
