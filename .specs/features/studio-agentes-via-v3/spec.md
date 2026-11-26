# Agentes do Studio lidos da v3 (`GET /squad/v3/agents`)

**Status:** Implementado (branch `feat/studio-compor-via-v3`, não pushada) — UAT manual pendente · **Data:** 25/09/2026 · **Tamanho:** Medium (design inline, tarefas implícitas)
**Base:** branch `feat/studio-compor-via-v3` (275b3504) — mesma linha de trabalho, ainda não pushada.

## Pedido

> quando carregada a página `http://localhost:5173/canvas/studio/squads` deve requisitar dados de experts pela rota v3
> e desconsiderar as requisições de `/squad/catalog/experts` e `/squad/catalog/profiles`.

## O que o código faz hoje (verificado)

| Requisição | Quem dispara nas rotas `/canvas/studio/*` | Para quê, no Studio |
|---|---|---|
| `/squad/catalog/experts` | `SquadCatalogProvider` (layout de todas as rotas do squad) — `lib/use-squad-catalog.tsx:36,99` | Só para **completar** avatar/traços/grupo dos agentes do corpus (`useCatalogExpertsOptional` em `lib/corpus-agents.ts:76`). Nenhum outro consumidor no Studio. |
| `/squad/catalog/profiles` | `ComposeView` → `useCorpusAgents` → `useLibraryAgents` — `compose/ComposeView.tsx:344` | A lista da aba **Agentes** do Studio (e o "Carregando agentes…"). O `ComposeView` monta em toda rota do Studio, inclusive `/canvas/studio/squads`. |

`GET /squad/v3/agents` (`AgentResumo`) devolve **23** agentes no RDS dev: `slug, name, description, version, status,
updated_at, archetype` (9 expert, 7 stakeholder, 5 thinking-lens, 1 synthesizer, 1 evaluator). **Sem** avatar, traços,
grupo nem métodos — isso não está no resumo.

## Requisitos

| ID | Requisito |
|---|---|
| **AV3-01** | Nas rotas `/canvas/studio/*`, a lista de agentes do Studio vem de `GET /squad/v3/agents`. |
| **AV3-02** | Nas rotas `/canvas/studio/*`, **não** sai `/squad/catalog/experts` nem `/squad/catalog/profiles`. |
| **AV3-03** | Resumo v3 → `Expert` do card: `slug`→id, `name`, `description` (também como `role`), `archetype`, `kind` = `stakeholder` se o arquétipo for stakeholder, senão `expert` (mesma regra do motor). Ilustração pelo nome (`avatarSrcByName`, local, sem rede) — o mesmo adaptador que o Studio já usa para agente da loja (`studioAgentToExpert`). |
| **AV3-04** | Agente criado **nesta aba** (na loja, fora da fixture e fora da v3) continua aparecendo na lista, como hoje. Os agentes da fixture que não estão no banco **deixam** de aparecer (o banco é a fonte). |
| **AV3-05** | Carregando: "Carregando agentes…" (como hoje). Erro: mensagem de erro, sem cair em outra fonte. |
| **AV3-06** | Canvas, Triagem e Biblioteca (`/canvas/library/*`) não mudam: seguem pedindo `/catalog/experts` e `/catalog/profiles`. |

## Decisões propostas

- **D-1 — O provider pula `/catalog/experts` pelo mesmo `isStudioPath`** que já pula `/catalog/squads` (EV3-02).
- **D-2 — Hook novo `useStudioAgentsV3` no Studio**, e não trocar a URL do `useLibraryAgents`/`useCorpusAgents`: esses
  servem a Biblioteca, que não muda (AV3-06).
- **D-3 — Sem N chamadas `GET /squad/v3/agents/{slug}`** para buscar métodos de cada card. O repertório que o card
  mostra continua vindo da sobreposição da loja (`comAutoriaDoCorpus`) quando o slug existe lá, como hoje.

## Consequências visíveis (aceitas ao aprovar)

- Os cards perdem **traços e grupo** vindos da vitrine (`crew.experts`); a ilustração passa a ser a resolvida pelo nome.
  Agente sem ilustração com aquele nome cai no avatar DiceBear.
- ⚠ A sobreposição `comAutoriaDoCorpus` (já existente) põe nome/descrição/métodos **da fixture** por cima do agente do
  banco quando o slug existe nos dois. Não muda nesta entrega; remover é parte de ler a ficha do agente pela v3.

## Fora de escopo

- Ficha do agente (`GET /squad/v3/agents/{slug}`) e escrita (`PUT`).
- As outras leituras do provider (`/catalog/suggestion`, `/catalog/triage-script`) — o pedido não as cita.
- Backend: nenhuma mudança.

## Verificação

- `use-studio-agents-v3.test.ts`: mapeamento (AV3-03) e união com os locais (AV3-04).
- `use-squad-catalog.test.tsx`: em `/canvas/studio/squads` o `apiFetch` não recebe `/squad/catalog/experts`; em
  `/canvas/library/squads` recebe (AV3-02/06).
- `ComposeView.test.tsx`: a aba Agentes lista pela v3 (hook dublado), carregando e erro (AV3-05).
- Gates: `vitest` em `features/aira-squad` + `App.routes` e `tsc -b`, contra a baseline (2 falhas de `SquadSessionCard`).

## Resultado (25/09)

- Aprovada como proposta ("siga").
- Código: `studio/lib/use-studio-agents-v3.ts` (hook + `agenteDoResumo`), `ComposeView` troca `useCorpusAgents` pelo hook
  novo, filtra da loja só o agente criado na aba (AV3-04) e mostra o erro na aba Agentes; `SquadCatalogProvider` pula
  `/catalog/experts` com `isStudioPath`.
- Testes: `use-studio-agents-v3.test.ts` (3); `use-squad-catalog.test.tsx` EV3-02/AV3-02 e EV3-07/AV3-06 reescritos
  (experts ausente no Studio, presente na Biblioteca); `ComposeView.test.tsx` +2 (carregando/erro). O dublê da v3 no
  `ComposeView` passou a listar os 23 agentes da fixture (= os 23 do banco de dev): com só 3, dois testes quebravam
  porque a AV3-04 tira da lista os agentes da fixture que o banco não serve.
- `tsc -b --force`: 0. `vitest` em `features/aira-squad` + `App.routes`: 1675 passam; só as 2 falhas pré-existentes de
  `SquadSessionCard`.
- ⚠ `lib/corpus-agents.ts` (`useCorpusAgents`) ficou SEM consumidor — código morto a remover (pesa na cobertura do Sonar).
- ⚠ "Agentes que usam este dossiê" (aba Dossiês) perdeu o complemento por `knowledgeIds` da vitrine; o vínculo
  principal (os bindings da loja) segue.
- UAT no navegador NÃO executada (extensão do Chrome desconectada).
