# Orquestrador do squad na aba Agentes do Studio

**Status:** Implementado na árvore de trabalho (20/10/2026), sem commit · escopo médio (só
`apps/web`, design inline). Typecheck verde; `ComposeView.test` 130/130; testes novos verdes.
`AgentsExplorer.test` tem 2 falhas que já existiam na `develop` (método "Editar em Métodos"),
alheias a esta mudança.

## Problema

Em `/canvas/studio/squads/opportunity-committee/agents`, buscar "facilitador estratégico" não
traz nada. O Facilitador Estratégico não é agente do acervo: é o **orquestrador** do squad,
gravado só como título (`squad_version.orchestrator_title`). A aba Agentes lista
`GET /squad/v1/participants`, que só tem agentes e personas, então o orquestrador nunca
aparece nela, com ou sem busca. Hoje ele só existe na linha dele da Mesa (aba Workflows,
`CastSection`), onde o título se edita.

## Decisões do usuário (20/10)

- **D-1** — O orquestrador APARECE na aba Agentes (não é só a busca).
- **D-2** — O clique abre um **resumo** só de leitura (título, "Orquestrador deste squad", o
  que ele faz). Não nasce um segundo lugar de edição do título. *(Revisão do usuário, 20/10:
  o botão "Editar na Mesa" do resumo foi removido.)*
- **D-3** — Só **dentro de um squad** (`/canvas/studio/squads/<slug>/agents`). Em
  `/canvas/studio/agents` (sem squad) e na biblioteca não há orquestrador.

## Requisitos

| ID | Requisito |
|---|---|
| ORQ-01 | Com squad aberto e título de orquestrador não vazio, as sub-abas **Todos** e **Especialistas** mostram o orquestrador **primeiro** na galeria e na lista lateral. Stakeholders, Personas e Arquivados não o mostram. |
| ORQ-02 | A busca da aba encontra o orquestrador pelo título, **sem diferenciar acento nem caixa** ("facilitador estrategico" acha "Facilitador Estratégico"). Sem casar, ele some, como qualquer agente. |
| ORQ-03 | Clicar no card ou na linha abre o resumo: título, "Orquestrador deste squad" e uma frase sobre o papel dele. A trilha mostra o título como item aberto. |
| ORQ-04 | ~~"Editar na Mesa" no resumo~~ — removido a pedido do usuário (20/10). O resumo não tem ações. |
| ORQ-05 | Sem squad (`slug` nulo), nada muda: nem card, nem linha. |
| ORQ-06 | O orquestrador não tem checkbox de seleção, não arquiva, não exclui e não entra na contagem de agentes da trilha. |

## Design (inline)

- `types.ts`: `ExplorerSelection` ganha `{ kind: "orchestrator" }`.
- `components/OrchestratorPreview.tsx` (novo): o tipo `OrquestradorDoSquad`
  (`{ titulo }`), o rosto e o resumo (`OrchestratorPreview`); o card da galeria é o `OrchestratorAgentCard` de `AgentCard.tsx`.
- `AgentsExplorer`: prop opcional `orquestrador`. Presente, entra primeiro na galeria
  (depois do "+ Criar agente") e no topo da `AgentsListPanel`; a seleção `orchestrator`
  renderiza o resumo; `trilhaDaLista` mostra o título como aberto.
- `ComposeView`: monta `orquestrador` só com `slug`, aba `agent-all`/`agent-expert`, título
  não vazio e busca que casa (normalização NFD sem diacríticos).

## Fora do escopo

- A busca do servidor (`/participants?q=`) continua diferenciando acento (ILIKE). Agentes
  de verdade com acento no nome ainda não são encontrados sem o acento: é backend, outra
  demanda.
- Orquestrador na biblioteca (`/canvas/library/agents`).
