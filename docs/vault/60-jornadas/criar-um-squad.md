---
tipo: jornada
tags: [composicao, jornada, squad-studio, v4]
aliases: [Criar um squad, Montar um squad, Novo squad, Publicar um squad]
data: 2026-11-03
versao: v4
fontes:
  - apps/web/src/features/aira-squad/studio/create/CreateSquadDialog.tsx
  - apps/web/src/features/aira-squad/studio/plan/PlanContent.tsx
  - apps/web/src/features/aira-squad/studio/plan/aplicar-proposta.ts
  - apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx
  - apps/web/src/features/aira-squad/studio/compose/ValidationDialog.tsx
  - apps/web/src/features/aira-squad/studio/lib/studio-validate.ts
  - docs/handoff-backend/44-compositor-ficha-e-cliente-no-v4.md (AD-42, AD-49, a criar)
  - docs/handoff-backend/41-chat-da-sala-no-v4.md (AD-39, AD-40, a criar)
  - apps/api-ai-squad/app/modules/admin/infrastructure/persistence/workflow_versions.py
  - apps/api-ai-squad/docs/decisions.md (AD-21)
---

# Criar um squad

> [!abstract] Em uma frase
> Uma pessoa da MJV transforma uma decisão de cliente num squad que roda: responde a decisão, deixa a Flint sugerir agentes, fases e entregável, poda a proposta e salva para pôr no ar.

🎯 = alvo nesta branch: a tela existe; o motor ainda não faz (spec em `docs/handoff-backend/41` e `44`).

## Para que serve

**Quem**: consultor ou admin da MJV, no [[squad-studio|Squad Studio]]. Só administradores da MJV entram no Studio.

**Objetivo**: ter um [[squad]] ativo, que apareça para os clientes certos e rode sessões que ajudem a tomar uma decisão.

**Exemplo**: um banco quer decidir quais oportunidades de crescimento priorizar no próximo ano. O squad de referência para esse tipo de pedido é o [[opportunity-committee|Comitê de Oportunidades]]: seis especialistas, sete fases, da leitura do setor à síntese executiva.

## Como funciona

| # | Na tela | O que acontece por trás |
|---|---|---|
| 1 | Na lista, **Criar squad**. Escreve a resposta de **Que decisão este squad ajuda a tomar?** e escolhe **Montar do zero** (ou **Copiar e adaptar squads**) | O squad nasce como rascunho, por enquanto só na tela |
| 2 | Dá um nome ao squad no topo do plano | O nome vira o endereço do squad no banco |
| 3 | No bloco **Objetivo central**, completa **Objetivo final**, **Resultado esperado** e **Contexto** | O contexto vai para todos os agentes; a decisão e o objetivo, só para o orquestrador |
| 4 | Clica em **Sugerir squad** | O squad é gravado como rascunho, e a Flint propõe assentos, fases e entregável usando só o que existe no acervo (🎯 no servidor). Se já escolheu um processo, a Flint só vai completar os assentos que ele pede e a mesa ainda não tem (🎯) |
| 5 | Lê a proposta nos blocos **Agentes**, **O processo** e **O que a sessão entrega**. Cada peça diz o motivo. Tira o que não serve, troca agentes, ajusta tarefas | Cada **Continuar** grava a parte do bloco |
| 6 | Onde a pessoa precisa decidir, liga **A fase tem validação humana (HITL)?** | A sessão vai parar depois dessa fase e pedir validação no chat |
| 7 | Em **Quem confere o entregável**, liga a **Verificação final** e pede **Gerar com a Flint** no **Roteiro de chat** (a tela existe; o motor é 🎯) | O roteiro é a régua do chat; o autor valida linha a linha |
| 8 | Clica em **Salvar squad** | O squad passa a **Ativa** e já roda nas sessões |
| 9 | Na ficha do squad, associa os clientes | Define quem vê o squad (ver [[audiencia]]) |

O caminho em uma linha: decisão → Sugerir squad → podar → validar onde importa → Salvar squad → associar clientes.

## O que a pessoa vê na tela

- O plano em cinco blocos, um por tela, que deslizam na ordem: **Objetivo central**, **Agentes**, **O processo**, **O que a sessão entrega**, **Quem confere o entregável**.
- O aviso **Agentes e processo propostos** depois do Sugerir squad; com processo, **Assentos vagos preenchidos**, ou **Não há assento vago para sugerir** quando a mesa já está cheia (dependem do motor 🎯).
- No header, **Salvar squad**, ou **Salvar rascunho** com **Ver N pendências** quando falta algo.
- O chip **Rascunho** ou **Ativa** no canto do plano.

## O que pode dar errado

| Situação | O que a tela diz | O que fazer |
|---|---|---|
| Sem nome ao gravar | **Dê um nome ao squad antes de seguir** | Nomear no topo do plano |
| O assistente não respondeu | "Proposta de exemplo · o assistente não respondeu agora, então ela saiu das palavras do bloco 1." | Usar como ponto de partida ou **Sugerir de novo** |
| A sugestão falhou de vez | **A sugestão não veio** | Tentar de novo |
| Já havia mesa ou fases | **Substituir a mesa e o processo?** | **Substituir** troca tudo; fechar mantém o que havia |
| O acervo não tem um especialista | O assento aparece com um agente novo em rascunho | Criar ou escolher o agente antes de publicar |
| Falta algo obrigatório | **Salvar rascunho** e **Ver N pendências** | Abrir a **Revisão da composição** e usar **Ir para o campo** |
| Algum agente ou método citado não está publicado | **Squad não publicado**, com o motivo | Publicar a peça no acervo e salvar de novo |
| Editar um squad já ativo | Cada **Continuar** e o **Salvar squad** já publicam uma versão nova | Para mexer com calma, duplicar e trabalhar na cópia |

## Limites de hoje

| Peça | Estado | Nota |
|---|---|---|
| Criar, compor, salvar, publicar, associar clientes | ✅ | |
| Sugerir squad com a IA do servidor | 🎯 | Hoje, só a proposta de exemplo da tela |
| Roteiro de chat e ensaio | 🎯 | A tela existe; o motor é 🎯. Ver [[roteiro-de-chat]] |
| Sugerir só o elenco de um squad com processo | 🎯 | O mesmo botão Sugerir squad, no modo completar (AD-49, a criar) |
| Histórico de versões e voltar versão pela tela | 🎯 | |
| Nível de raciocínio e sites de pesquisa | 🎯 | Aparecem na tela e não são guardados |

## Relações

- [[squad-studio]]: a tela inteira.
- [[compositor]]: o que o Sugerir squad faz.
- [[01-autoria]]: a mesma jornada vista por dentro.
- [[validacao-humana]], [[entregavel]], [[roteiro-de-chat]]: os blocos que mais pedem decisão.
- [[preparar-um-cliente]] e [[rodar-uma-sessao]]: o que vem antes e depois.

> [!example]- Para devs e agentes de IA
> Criar: `POST /squad/v1/squads` (nasce `draft`, AD-21). Gravar bloco: `GET /squad/v1/squad/{x}` + `PUT /squad/v1/squads/{slug}`. Sugerir: `POST /squad/studio/propose` (AD-42 e AD-49, 🎯, `docs/handoff-backend/44` §3.1; com `squad`, vai responder o `modo`). Publicar: `POST /squad/studio/squads/{slug}/publish`. Roteiro: `POST /squad/studio/squads/{slug}/propose-chat-script` e `…/rehearse-chat-script` (AD-39/AD-40, 🎯, `docs/handoff-backend/41`). Audiência: rotas de [[audiencia]]. Detalhe em [[squad-studio]] e [[compositor]].
