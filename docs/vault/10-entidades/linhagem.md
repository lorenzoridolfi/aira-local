---
tipo: entidade
tags: [sessao, sala, chat, v4]
aliases: [Linhagem, Refazer, Versões do entregável, Histórico de versões, run derivado, derivação, proposta de refazer, Refazer só a síntese, Refazer a partir da fase, versao, root_run_id]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/docs/decisions.md (AD-24, AD-26, AD-33; AD-45 e AD-48 a criar)
  - docs/handoff-backend/43-chat-da-sessao-ate-o-run.md (CHT-04, CHT-08 a CHT-14, CHT-18; §4.1, §4.2, §5)
  - docs/handoff-backend/42-integrar-a-flint-na-develop.md (§6, numeração das ADs)
  - apps/api-ai-squad/app/modules/orchestration/domain/run.py
  - apps/api-ai-squad/app/modules/orchestration/domain/step.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_summary.py
  - apps/api-ai-squad/app/modules/orchestration/domain/services/run_limits.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/session_chat.py
  - apps/api-ai-squad/app/modules/orchestration/application/use_cases/run_queries.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/service.py
  - apps/api-ai-squad/app/modules/orchestration/interfaces/http/compat_session_run_router.py
  - apps/web/src/features/aira-squad/CanvasView.tsx
  - apps/web/src/features/aira-squad/components/ProposalChatCard.tsx
  - apps/web/src/features/aira-squad/components/HeaderDaSessao.tsx
  - apps/web/src/features/aira-squad/lib/chat-historico.ts
---

# Linhagem

> [!abstract] Em uma frase
> Pedir um ajuste depois da entrega não altera a sessão pronta: o chat vai propor refazer só o que muda, e, confirmado, vai nascer uma **versão nova** que reaproveita as fases que ficaram iguais; o conjunto das versões de uma mesma sessão é a linhagem.

> [!todo] Alvo nesta branch
> O motor ainda não faz isto; a spec está em `docs/handoff-backend/43-chat-da-sessao-ate-o-run.md` (§3.3, §3.4, §4 e §5, "Depois da entrega" e "Confirmar").

> [!info] Onde isto está
> 🎯 = alvo: o motor desta branch é o da develop (decisões até a AD-35, migrations até a `v4_0017`). **O motor desta nota inteira é 🎯** (AD-45 e AD-48, migrations `v4_0021` e `v4_0022`, a criar, numeração da nota 42 §6). As telas (card da proposta, histórico de versões) já existem. Na develop, a única saída para mudar uma sessão entregue é abrir uma sessão nova.

## Para que serve

Depois de ler o entregável, a pessoa quase sempre quer mudar algo: "deixe mais curto", "considere só o segmento PJ", "o cliente na verdade é outro". Antes, a única saída era abrir uma sessão nova, que roda tudo de novo, custa tudo de novo e perde as validações já feitas.

A linhagem resolve isso com três garantias:

- **Nada se perde.** A versão anterior fica intacta, com o entregável que a pessoa já viu, o custo e o relatório dela. Comparar ou voltar é abrir a outra versão.
- **Só se paga o que muda.** As fases que não mudam são copiadas prontas para a versão nova, sem chamar a LLM de novo.
- **Nada roda sem confirmação.** O ajuste volta primeiro como proposta, com o que será refeito e o que fica. Só o botão de confirmar cria a versão.

## Como funciona

```mermaid
flowchart LR
    E[Sessão entregue<br/>versão 1] -->|pedido no chat| C{Classificador}
    C -->|ajuste de forma| PS[Proposta:<br/>refazer só a síntese]
    C -->|ajuste de conteúdo| PF[Proposta:<br/>refazer a partir da fase N]
    C -->|ajuste de premissa| P1[Proposta:<br/>refazer desde a fase 1]
    PS & PF & P1 -->|Confirmar| D[Versão 2<br/>fases antes de N copiadas<br/>instrução como contexto]
    D -->|fila do cliente| R[Roda as fases N em diante<br/>e o entregável]
    R --> E2[Versão 2 entregue]
```

1. **A pessoa pede no chat**, com a sessão entregue. O classificador do [[chat-da-sessao]] decide o tipo de ajuste.
2. **O chat responde com uma proposta**, sem rodar nada:
   - **Ajuste de forma** → "Refazer só a síntese do entregável". As fases ficam; refaz a última fase quando ela é uma síntese, e o entregável.
   - **Ajuste de conteúdo** → "Refazer a partir da fase N", onde N é a primeira fase cujo trabalho o pedido muda. Se o classificador não apontou fase, a proposta é desde a fase 1, e a pessoa decide se confirma.
   - **Ajuste de premissa** → "Refazer desde a fase 1", com a sugestão alternativa de abrir uma nova sessão com o desafio certo.
3. **A pessoa confirma.** Nasce uma sessão nova, filha da entregue: mesmo squad **na mesma versão do squad** que rodou, mesmo desafio, mesmos anexos.
4. **As fases antes de N são copiadas como fechadas**, com os registros, os artefatos e as validações já respondidas. Para o motor, é como uma sessão que caiu e retomou: ele relê o que está gravado e segue.
5. **A instrução da pessoa entra como contexto** da primeira fase refeita em diante (o mesmo mecanismo do contexto novo do chat). No "só a síntese", ela entra também no pedido do entregável, sob o título "Instrução do cliente para esta versão do entregável".
6. **A versão nova entra na fila do cliente** como qualquer sessão. As fases refeitas que têm [[validacao-humana]] **pausam de novo**, porque rodam de novo.
7. **No chat da versão anterior fica o registro** "Versão N começou: refazendo … com o ajuste. As fases que não mudaram já estão prontas nela."

### Exemplo

Um Comitê de Oportunidades entregue, versão 1. A pessoa escreve: "considere só clientes MEI". O classificador lê como ajuste de conteúdo e aponta a fase 2, Leitura Setorial e Voz do Cliente (esta é uma ilustração; quem escolhe a fase é o classificador). O chat responde "Posso refazer a partir da fase 2 (Leitura Setorial e Voz do Cliente) com esse ajuste; a fase 1 fica como está. Confirme para eu começar a versão nova." Confirmado, a versão 2 copia o enquadramento validado, roda o resto com a instrução, e a versão 1 continua no histórico.

### Regras

| Regra | Estado |
|---|---|
| Só se refaz uma sessão **entregue** do motor `graph` | 🎯 |
| Uma proposta só vira versão uma vez; confirmar de novo dá conflito | 🎯 |
| Proposta feita no chat de uma versão anterior deriva **daquela** versão, não da aberta | 🎯 |
| O número da versão é único na linhagem; duas confirmações ao mesmo tempo: a perdedora tenta a versão seguinte, até 3 vezes | 🎯 |
| As fases copiadas não contam no limite de passos nem no custo da versão nova | 🎯 |
| Custo, relatório de LLM e entregável ficam presos a cada versão | 🎯 |
| Validações das fases refeitas pedem aprovação de novo | 🎯 |

## O que a pessoa vê na tela (a tela existe; o motor é 🎯)

- **O card da proposta**, no chat, logo depois da resposta: o título ("Refazer só a síntese do entregável", "Refazer desde a fase 1" ou "Refazer a partir da fase N"), o pedido entre aspas, o que fica ("As fases ficam como estão; só o entregável muda.", "A fase 1 fica como está.", "As fases 1 a N-1 ficam como estão." ou "Nada do que foi feito fica: o squad roda tudo de novo.") e a frase "A versão nova abre nesta sala e a atual continua no histórico." O botão é **Confirmar e começar a versão nova** (**Começando…** enquanto envia).
- **Confirmado**, a sala abre a versão nova na aba de arquivos, e o card vira o registro **"Versão N começou · “pedido”"**.
- **O histórico de versões**, no ícone de relógio do header (**Histórico de versões**): uma linha por versão, da mais nova para a raiz, com **Versão N**, a origem ("primeira execução", "só a síntese refeita" ou "refeita a partir da fase N"), "· em andamento" ou "· parou" quando não terminou, e a data. A atual leva um check; clicar em outra abre a sessão dela. Com uma versão só, a linha diz **Só esta versão** e "Peça um ajuste no chat para criar outra."
- **A lista de sessões** mostra uma linha por linhagem, com a versão mais nova.
- Reabrir uma sessão do histórico traz os cards de proposta no lugar, pendentes ou confirmados.

## Limites de hoje

| Limite | Estado |
|---|---|
| Refazer só a síntese, a partir de uma fase e desde a fase 1 | 🎯 |
| Versões, histórico no header e lista agrupada por linhagem | 🎯 |
| A versão nova usa a versão do squad que rodou a original; mudanças no squad depois disso não entram | 🎯 por desenho |
| Comparar duas versões lado a lado | 🎯 |
| Refazer uma sessão interrompida ou com falha: não é linhagem, é o "rodar de novo" da mesma sessão | ✅ outro caminho, já na develop |
| A trava de uma pessoa por vez é por versão; trocar de versão troca de trava, e isso não tinha sido exercitado na tela no registro de 01/11/2026 | 🎯 (a trava é da spec 41) |
| Se a última fase do plano foi pulada, "só a síntese" pode refazer a fase anterior (raro, aceito) | 🎯 aceito na spec 43 |
| Desfazer uma versão (apagar a derivada e voltar) além de abrir a anterior | 🎯 |

## Relações

- [[sessao]]: cada versão é uma sessão; a linhagem liga sessões.
- [[chat-da-sessao]]: de onde vem a proposta.
- [[validacao-humana]]: validações copiadas ou repetidas conforme a fase.
- [[entregavel]]: cada versão tem o seu.
- [[passo]]: os passos copiados guardam de onde vieram.
- [[executor]]: a versão nova passa pela mesma fila e pela mesma posse de sempre.
- [[consumo-de-llm]]: o custo fica em cada versão.
- [[validar-e-conversar]]: a jornada de quem pede o ajuste.

> [!example]- Para devs e agentes de IA
> **Onde está.** 🎯 O motor aqui é todo a criar, pela spec `docs/handoff-backend/43`: AD-45 (run derivado, `v4_0021`) e AD-48 (versão única na linhagem, `v4_0022`; `list_lineage` com tenant). O motor desta branch vai até a `v4_0017`. Os nomes do motor abaixo vêm da spec, não de arquivos desta árvore; o front existe.
>
> **Modelo (`v4_0021_session_lineage`, 🎯, spec 43 §4.1).** `orch_run.parent_run_id`, `root_run_id` (FKs para `orch_run`, `ix_orch_run_root_run_id`), `version_number` (`NOT NULL DEFAULT 1`), `derivation` jsonb `{tipo: "sintese"|"fase", desde_fase (0-based no banco), instrucao}`; `orch_run_step.copied_from_step_id`; `orch_chat.moment/intent/effect`; `orch_run_context`. `v4_0022` (spec 43 §4.2): índice único parcial `uq_orch_run_lineage_version ON orch_run (root_run_id, version_number) WHERE root_run_id IS NOT NULL` (AD-48).
>
> **Rotas** (🎯, spec 43 §3.3 a §3.5). `POST /squad/v1/session/{id}/chat/confirm` `{proposta_id}` (`runs:write`) → `{session_id, versao, status, queue_position}`; 404 proposta não encontrada na linhagem, 409 já confirmada, sessão não `COMPLETED` (`InvalidTransitionError`) ou versão disputada depois de 3 tentativas (`"outra versão desta sessão começou agora; confirme de novo"`). `GET /squad/v1/session/{id}/versions` (`runs:read`) → `[{session_id, versao, status, criada_em, derivacao{tipo, desde_fase (1-based), instrucao} | null}]`, da raiz à mais nova, para qualquer run da linhagem. O detalhe leva `versao` e `root_session_id`; a lista (`GET /squad/v1/session`) passa por `lineage_heads` (`domain/session_summary.py`).
>
> **Proposta.** `propose_redo` (spec 43 §5, "Depois da entrega"): `ajuste_forma` → `SYNTHESIS` com `since = len-1` se a última fase fechada é primitiva `synthesis`, senão `len` (só o entregável); `ajuste_conteudo` → `PHASE` desde a fase apontada (ou 0); `ajuste_premissa` → `PHASE` desde 0. Vive só no `effect.proposta` da mensagem do chat (`RedoProposal.to_json`, `desde_fase` 1-based); não há tabela de propostas. Textos `proposal_answer` e `derived_started_answer` (spec 43 §5).
>
> **Confirmação** (spec 43 §5, "Confirmar"). `ConfirmRedoUseCase`: acha o run dono da proposta subindo a linhagem (`_owner_of`), confere `COMPLETED` e `graph`, `Run.derive` (`QUEUED`, `input` copiado, mesmo `workflow_version` e motor, `root_run_id = parent.root_run_id or parent.id`, `version_number = max + 1`), `_copy_phases` (passos `SUCCEEDED` não `DELIVERABLE` das fases `< since_phase`, por `RunStep.copy_for` com chave nova, `usage = zero` e `copied_from_step_id`; artefatos copiados, não compartilhados; pedidos humanos `ANSWERED` desses passos), `_store_instruction` (um `RunContext` com `since_phase` quando há fase refeita), mensagem `run_derivado` no chat do pai, commit, `notify_quietly`. `run_limits` ignora passos copiados. O entregável vai ler `with_synthesis_instruction` (`SYNTHESIS_INSTRUCTION_HEADING = "## Instrução do cliente para esta versão do entregável"`) em `deliverable/service.py`.
>
> **Por que run derivado (AD-45).** Mantém intactos a lease, o fencing, a fila por tenant (AD-33) e a regra de que passo gravado não se refaz (AD-26). Descartados: invalidar passos no mesmo run com época na chave; checkpointer do LangGraph com *time travel* (AD-24); só "nova sessão a partir desta".
>
> **Front.** `components/ProposalChatCard.tsx` (`tituloDaProposta`, `oQueFica`), `CanvasView.tsx` (`confirmingProposalId`, `confirmProposal`, que limpa a timeline e navega para a versão nova; `abrirVersao`; carrega as versões também com a derivada rodando), `components/HeaderDaSessao.tsx` (`HistoricoDeVersoes`, `metaDaVersao`), `lib/chat-historico.ts` (proposta pendente ou confirmada pelo `efeito.run_derivado.proposta_id`).
>
> **Armadilhas.** (1) `desde_fase` é 0-based no banco e no domínio, 1-based na API e na tela. (2) Na síntese, `since_phase` não é o total de fases: `propose_redo` usa `len-1` quando a última fase é síntese (essa fase roda de novo). Vale conferir a docstring de `Derivation` ao implementar. (3) O índice único só cobre runs com `root_run_id`; a raiz tem `NULL`.
