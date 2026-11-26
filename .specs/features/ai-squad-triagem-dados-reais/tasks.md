# Tasks — Triagem com dados reais do catálogo

Refs: [spec.md](./spec.md) · [design.md](./design.md). Ordem obrigatória por DR-8: cada commit
deixa a app funcionando; a remoção do mock é a última.

Gates: `pytest` (api-ai-squad) · `pnpm --filter web test` · `pnpm --filter web build`.

---

## T1 — Projeção pura do time (backend)

- **O quê:** `project_team(slug, manifest, agents) -> dict` convertendo `TeamManifest` + `AgentSpec`
  no contrato de design.md.
- **Onde:** `apps/api-ai-squad/src/adapters/http/projection.py` (novo) + teste.
- **Reusa:** `domain/content/team.py`, `domain/content/agent.py`; `sse.py:project_outcome` como padrão.
- **Requisitos:** SQTR-03, SQTR-04, SQTR-05, SQTR-21, SQTR-22.
- **Pronto quando:** campo a campo conforme design.md; `leadId` = `null`; `keywords` = `[]`;
  `mission` ← `TeamCatalogEntry.para_que` (`null` só se o time não está no `INDEX.md`);
  `phases` ← `Recipe.phases` (`[]` se a receita não está no registry);
  descrição da skill ← `registry.knowledge[slug].description`, com `note` de fallback;
  membro sem agente no registry é omitido de `members` **e** de `experts`.
- **Testes:** unit pytest com fixtures de manifesto/agente/receita/catálogo (inclui membro órfão,
  time fora do `INDEX.md`, receita ausente e método sem `KnowledgeCard`).
- **Gate:** `pytest`.
- **Atenção:** a assinatura cresce — `project_team(slug, manifest, agents, knowledge, recipes, catalog)`.
  Se ficar difícil de ler, passar o `Registry` inteiro + catálogo em vez de 5 parâmetros.

## T2 — Rotas `GET /squad/teams` e `GET /squad/teams/{slug}` — depende de T1

- **O quê:** router novo, registrado no prefixo `/squad`.
- **Onde:** `src/adapters/http/routes/teams.py` (novo), `src/main.py:109-113`;
  `AppState` ganha `team_catalog` (`adapters/http/deps.py:27`) carregado no `lifespan` (DR-10).
- **Reusa:** `Depends(get_app_state)`, `AppState.registry`, `AppState.team_names`,
  `ContentSource.load_team_catalog` (`ports/content_source.py:12`).
- **Requisitos:** SQTR-01, SQTR-02, SQTR-06, SQTR-21.
- **Pronto quando:** lista devolve `{teams:[TeamSummary]}`; detalhe devolve `{squad, experts, phases}`;
  slug inexistente → 404 JSON. Sem chamada de LLM e **sem I/O de disco por request** (o catálogo é
  lido uma vez no boot). Sem alteração em `dispatch.py`.
- **Testes:** integração TestClient com registry de fixture (200 + shape, 404).
- **Gate:** `pytest`.

## T3 — Cliente HTTP no front — depende de T2 (contrato)

- **O quê:** `listSquadTeams(token)` e `getSquadTeam(slug, token)` + tipos `TeamSummary`,
  `SquadPayload`, `ExpertPayload`.
- **Onde:** `apps/web/src/features/aira-squad/lib/ai-squad-engine.ts`.
- **Reusa:** `API_BASE`, header Bearer e o retry de 401 do `drive` (`:201-227`); `getSquadDeliverable`
  (`:345`) como padrão de GET JSON.
- **Requisitos:** SQTR-07.
- **Pronto quando:** GET JSON com Bearer; 404/erro de rede viram exceção tipada (não `null` silencioso).
- **Testes:** vitest com `fetch` mockado (200 e 404) em `ai-squad-engine.test.ts`.
- **Gate:** `pnpm --filter web test`.

## T4 — Projeção + enriquecimento visual (puro) — depende de T3 (tipos)

- **O quê:** `toExpertSquad(payload, reason?)` e `toExperts(payload[], catalog)`; extrair
  `teamLabel`/`displayTeam` de `AiSquadTriageView.tsx:45-58` para cá.
- **Onde:** `apps/web/src/features/aira-squad/lib/ai-squad-catalog.ts` (novo) + teste.
- **Reusa:** tipos de `types.ts`; `MOCK_EXPERTS` **injetado pelo call-site**, nunca importado aqui (DR-5).
- **Requisitos:** SQTR-08, SQTR-09, SQTR-10, SQTR-11.
- **Pronto quando:** precedência de DR-5 respeitada; sem par no catálogo os campos visuais ficam
  `undefined` (nada fabricado); `role` vem de `members[].role`; `mission` = `reason ?? null`.
- **Testes:** vitest puro — com par, sem par, `role` divergente, `reason` ausente.
- **Gate:** `pnpm --filter web test`.

## T5 — `leadId`/`mission` opcionais + entregáveis por fase — depende de T4

Esta task **resolve a colisão 1**: `leadId: null` sem tocar em `squadFinalDeliverable` esvaziaria a
aba Entregável. As duas mudanças andam juntas — separá-las cria um commit com a app quebrada.

- **O quê:** (a) `ExpertSquad.leadId: string | null` e `mission: string | null`;
  (b) reescrever `squadFinalDeliverable`/`squadProcessDocs` sobre `phases[]` (DR-12): final = último
  `artifact` não-nulo, processo = os demais; (c) corrigir os consumidores que o `tsc` apontar.
- **Onde:** `features/aira-squad/types.ts:160-173`; `features/aira-squad/lib/squad.ts:40,54` +
  call-sites (`SquadCard`, `SquadDetail:30`, `DeliverableWorkshopPanel:260`, `SquadPlanReview:70`,
  `CanvasView`, `LibraryView`, `squad-tree.ts`).
- **Requisitos:** SQTR-11, SQTR-29.
- **Pronto quando:** `tsc` zerado; nenhum `!` ou cast para silenciar; **com `leadId: null` o
  entregável final é não-nulo** (o teste que prova a colisão resolvida); os 3 outros call-sites de
  `squadFinalDeliverable` seguem compilando sem mudança de forma.
- **Testes:** vitest sobre `lib/squad.ts` — final/processo a partir de `phases`, `leadId` ausente,
  `phases: []` (sem entregável, sem crash).
- **Gate:** `pnpm --filter web build` + `test`.
- **Atenção:** maior alcance lateral da spec. `DeliveryItem` (`types.ts:237`) é `{expert, skill}` e
  fase não tem expert dono — se a variante de tipo começar a contaminar muitos arquivos, **parar e
  reavaliar** antes de forçar (DR-12).

## T5b — `LibraryView` lê o catálogo real — depende de T4, T5

- **O quê:** seed de `experts`/`squads` deixa de ser mock e passa a vir do backend; CRUD segue em
  memória, com aviso de não-persistência nos diálogos.
- **Onde:** `features/aira-squad/LibraryView.tsx:25,90-91` + `library/ExpertFormDialog.tsx`,
  `library/SquadFormDialog.tsx`.
- **Reusa:** `listSquadTeams`/`getSquadTeam` (T3), `ai-squad-catalog.ts` (T4), `useFetch` global.
- **Requisitos:** SQTR-23, SQTR-24, SQTR-25, SQTR-26.
- **Pronto quando:** abas Times e Experts mostram o corpus real; loading e erro+retry visíveis;
  **nenhum fallback silencioso para mock** (DR-13); diálogos de escrita avisam que não persiste;
  Atividades e Personas seguem mock **com a divergência declarada na tela**.
- **Testes:** RTL — catálogo real nas abas; erro → vazio + retry (e não mock); aviso na escrita.
- **Gate:** `pnpm --filter web test`.

## T5c — `CanvasView` lê o catálogo real — depende de T4, T5

- **O quê:** trocar os 5 usos de `MOCK_SQUADS` e 4 de `MOCK_EXPERTS` por resolução via catálogo real.
- **Onde:** `features/aira-squad/CanvasView.tsx:31,231,323,338,344,667,729,736,741,743,913,1077`.
- **Requisitos:** SQTR-27, SQTR-28, SQTR-30.
- **Pronto quando:** `selectedSquad` **nunca** cai em `MOCK_SQUADS[0]` (colisão 3); `startSquad` com
  slug desconhecido **falha visível** no chat, sem `return` mudo (colisão 2); `MOCK_SUGGESTION` só
  renderiza se o time existir no catálogo; `startAiSquadRun` e o caminho `CREW_ENGINE` **intocados**.
- **Testes:** RTL — time exibido = time acionado; slug desconhecido → erro visível; sugestão sem
  time real não renderiza.
- **Gate:** `pnpm --filter web test` + `build`.
- **Atenção:** 1220 linhas com dois mundos de execução. Se a task exigir mexer em `startAiSquadRun`,
  o corte A+B foi mal desenhado — **parar e reavaliar** (risco registrado na spec).

## T6 — Card rico do squad na triagem — depende de T4, T5

- **O quê:** após a decisão, buscar `getSquadTeam(team)` e renderizar `<SquadCard>` com os experts
  reais no lugar da linha de texto.
- **Onde:** `features/aira-squad/AiSquadTriageView.tsx`.
- **Reusa:** `components/SquadCard.tsx`, `components/SquadInfoDialog.tsx`.
- **Requisitos:** SQTR-12, SQTR-13, SQTR-14.
- **Pronto quando:** decisão `selected` e `options`+escolha renderizam o card; falha do fetch mostra
  o texto simples + aviso e **mantém "Acionar squad" habilitado**; handoff inalterado.
- **Testes:** RTL — card com dado real; fetch falhando não bloqueia o acionamento.
- **Gate:** `pnpm --filter web test`.

## T7 — Menu "/" da home via backend — depende de T3

- **O quê:** `SLASH_SQUADS` deixa de vir de `MOCK_SQUADS` e passa a vir de `listSquadTeams()`;
  `squadId` no route state vira slug real; remover `lib/ai-squad-teams.ts` (+ teste) e seu uso em
  `AiSquadTriageView.tsx:29,73`.
- **Onde:** `features/home/HomeView.tsx:39,43,305-318`; `features/aira-squad/AiSquadTriageView.tsx`.
- **Reusa:** `useFetch` global (DR-7).
- **Requisitos:** SQTR-15, SQTR-16, SQTR-17.
- **Pronto quando:** menu lista times reais; lista indisponível → menu vazio e envio do desafio
  segue funcionando; pré-marcação compara slug direto com as `options`.
- **Testes:** RTL na `HomeView` (lista ok / lista indisponível) + ajuste do `AiSquadTriageView.test.tsx`.
- **Gate:** `pnpm --filter web test`.

## T8 — Remoção do caminho mock da triagem — depende de T5b, T5c, T6, T7 (última, por DR-8)

- **O quê:** `TriageView.tsx` passa a exportar a triagem real diretamente (sem dispatcher).
  Remover: `MockTriageView`, `lib/use-triage-agent.ts`, `lib/triage-agent.ts`, `lib/select-squad.ts`,
  seus testes, e `MOCK_TRIAGE_ANALYSIS_STEPS`/`MATCH`/`FINALIZE`/`CHECKPOINT` de
  `mocks/aira-squad-mock-data.ts:263-290` + `mocks/index.ts:61-64`.
- **Onde:** os arquivos acima.
- **Requisitos:** SQTR-18, SQTR-19, SQTR-20.
- **Pronto quando:** `MOCK_EXPERTS` **preservado**, mas só como paleta visual do enriquecimento
  (SQTR-08/19); `MOCK_SQUADS` **não é mais fonte de dado em nenhuma tela** —
  `grep -rn "MOCK_SQUADS" src/features/aira-squad/` não retorna uso como catálogo;
  `AI_SQUAD_ENABLED` preservada (governa execução, não leitura); `grep -r MockTriageView src/`
  vazio; nenhum import morto.
- **Oportunidade:** `MOCK_SQUAD_DELIVERABLES` (`mocks/aira-squad-mock-data.ts:231`) é **código
  morto** — não é exportado em `mocks/index.ts` nem importado em lugar algum. Remover junto.
- **Testes:** suíte do web verde após a remoção dos testes do mock.
- **Gate:** `pnpm --filter web test` + `build`.

## T9 — UAT — depende de T8

### Executado em 2026-07-19 — o bloqueio era só PARCIAL

A spec assumia que o corpus `CREW_CONTENT` estava ausente. **Não está**: foi versionado no commit
`3a370681`, e o serviço sobe local sem VPN. As rotas `/squad/teams*` **não** dependem de LLM, então
foram validadas **em runtime, contra o corpus real**:

| Verificação | Resultado |
|---|---|
| Boot | `[Boot] motor pronto (teams=7, catálogo=7)` — carga única do DR-10 |
| `GET /squad/teams` | 7 times, com `mission` preenchida do `para_que` |
| `GET /squad/teams/{slug}` | `squad`+`experts`+`phases`; `role` da participação; descrição da skill do `KnowledgeCard` |
| `leadId` | `null`, como projetado (SQTR-11) |
| `GET /squad/teams/nao-existe` | **404 `application/json`** — confirma o DR-1 (não é SSE) |

**Defeito encontrado só aqui (nenhum teste pegaria):** `artifact: "none"` é convenção do corpus
para "fase não grava arquivo", e `artifact` ausente cai no implícito `"readout"`
(`domain/consolidate/assembly.py:18-24`). A projeção repassava o valor cru e **invertia os dois
casos**. Corrigido reusando `artifact_filename`; teste de regressão adicionado.
Lição: fixtures só com casos bem-comportados não substituem uma execução contra o conteúdo real.

**Ainda pendente (depende de VPN/Azure):** o `analyze` (triagem por LLM) e, portanto, o fluxo
ponta-a-ponta home → triagem → canvas. Os critérios de aceite 1, 2, 7 e 8 exigem essa execução.

- **O quê:** validação ponta-a-ponta com o `api-ai-squad` no ar.
- **Pronto quando:** critérios 1-5 da spec confirmados em runtime.
- **Bloqueio conhecido:** `CREW_CONTENT` (corpus externo) ausente e LLM Azure exige VPN — mesma
  limitação da spec `analyze-triage-frontend-integration`. **As rotas `/squad/teams*` não dependem
  de LLM**, então T2 pode ser validada com corpus de fixture mesmo sem VPN; o `analyze` não.

---

## Paralelismo

Nenhuma task marcada `[P]`: T1→T2→T3 é uma cadeia de contrato, T4/T5 alteram tipos compartilhados e
T6/T7 tocam o mesmo `AiSquadTriageView.tsx`. Executar em sequência (ver
`feedback_parallel_agents_git_stash`).

**T5b e T5c são a exceção candidata** — arquivos disjuntos (`LibraryView.tsx` vs `CanvasView.tsx`),
ambos dependendo só de T4/T5. Ainda assim **não** marcadas `[P]`: as duas dependem do mesmo
`lib/squad.ts` recém-reescrito em T5, e um erro de tipo lá apareceria nas duas ao mesmo tempo,
com dois agentes editando em cima. Rodar T5c depois de T5b, com o gate de T5b verde.

## Ordem final

T1 → T2 → T3 → T4 → T5 → T5b → T5c → T6 → T7 → T8 → T9

T5b/T5c vêm **antes** de T6/T7 de propósito: a triagem (T6) e a home (T7) são as telas que o
usuário vê primeiro, e é melhor que o canvas e a biblioteca já estejam reais quando a triagem
passar a entregar slug real para elas.

## Traceability

| Task | Requisitos |
|---|---|
| T1 | SQTR-03, 04, 05, 21, 22 |
| T2 | SQTR-01, 02, 06, 21 |
| T3 | SQTR-07 |
| T4 | SQTR-08, 09, 10, 11 |
| T5 | SQTR-11, 29 |
| T5b | SQTR-23, 24, 25, 26 |
| T5c | SQTR-27, 28, 30 |
| T6 | SQTR-12, 13, 14 |
| T7 | SQTR-15, 16, 17 |
| T8 | SQTR-18, 19, 20 |
| T9 | critérios de aceite |
