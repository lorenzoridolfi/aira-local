# Spec — Triagem do desafio com dados reais do catálogo (home "/" → /canvas/triage)

**Escopo:** Large (endpoint novo no `api-ai-squad`, projeção de contrato, 4 telas do web — triagem, home,
canvas e biblioteca —, remoção do caminho mock de leitura, testes dos dois lados)
**Status:** Implemented — T1–T8 executadas e commitadas em `feat/api-ai-squad` (2026-07-19). T9 (UAT) bloqueada por ambiente; ver Riscos.
**Data:** 2026-07-19
**Branch:** `feat/api-ai-squad`
**Fonte da verdade:** leitura direta do código (`apps/api-ai-squad/src`, `apps/api-gateway/src`, `apps/web/src`). Nenhum documento foi usado como base.

---

## Contexto (fatos do código, não suposições)

A triagem real **já existe e já está ligada**: `apps/web/.env.local:3` tem `VITE_AI_SQUAD=1`, e
`TriageView.tsx:62-64` despacha para a `AiSquadTriageView`, que chama
`POST /squad/sessions/analyze` via gateway com Bearer (`lib/ai-squad-engine.ts:234`).
**O pedido "fazer requisição ao backend" já está atendido hoje.** O gap real é o item 3 do pedido:
a estrutura do que volta.

O que o `analyze` devolve (`src/adapters/http/sse.py:52-69`):

```python
{"selected": {"team": slug, "name": nome}}                       # 1 candidato
{"prompt": str, "options": [{"team", "name", "reason"}]}         # 0 ou 2+ candidatos
```

Ou seja: **slug, rótulo e justificativa. Nada mais.** Não há agentes, habilidades, papéis nem
entregáveis na resposta (confirmado: o `steps[]` do `result` é narração cosmética de UI —
`roteiro.py`, DR-HTTP-1; o plano real só nasce no `POST /sessions/{id}/plan`).

O mock, por outro lado, alimenta uma UI muito mais rica — `ExpertSquad` + `Expert` + `ExpertSkill`
(`apps/web/src/features/aira-squad/types.ts:127-173`), com card de squad, experts editáveis e
entregáveis. Resultado prático: **a tela real é visualmente muito mais pobre que a mock**, e é isso
que o pedido quer corrigir.

**O dado existe no backend, só não é exposto por HTTP.** O `Registry`
(`src/domain/content/registry.py:24-29`) carrega `teams` e `agents` do corpus:

| Precisa (mock) | Tem no backend | Onde |
|---|---|---|
| `ExpertSquad.id` | slug do time | chave do `registry.teams` |
| `ExpertSquad.name` | `title or name` | `team.py:51,68` / `deps.py:29-36` |
| `ExpertSquad.leadTitle` | `orchestrator.title` | `team.py:28-31,60` |
| `SquadMember.expertId` | `TeamMember.agent` | `team.py:13-16,61` |
| (papel no time) | `TeamMember.role` | `team.py:15` |
| `Expert.description` | `AgentSpec.description` | `agent.py:36` |
| `Expert.traits` | `AgentSpec.tensions` | `agent.py:42` |
| `Expert.archetype` | `AgentSpec.archetype` | `agent.py:35` |
| `ExpertSkill` (id/nome/desc) | `AgentSpec.methods[{slug, note}]` | `agent.py:40` |

**Não existe no backend** (e não pode ser inventado lá): `mission` do time, `keywords`,
`avatarUrl`, `sexo`, `idade`, `tone`, `icon`/`files`/`folders` das habilidades, e um **nome de
exibição do agente** (`AgentSpec` só tem `name`, que é o slug).

Duas divergências estruturais, não cosméticas, entre mock e backend:
1. **O lead do mock é um `Expert`** (`leadId` aponta para o catálogo). No backend o `orchestrator`
   é `{title, persona}` — **não é um agente do catálogo**, logo não tem `leadId`.
2. **`role` no mock está no `Expert`**; no backend está na **participação** (`TeamMember.role`) —
   o mesmo agente pode ter papéis diferentes em times diferentes.

Menu "/" da home: `HomeView.tsx:39,43` monta `SLASH_SQUADS` a partir de `MOCK_SQUADS`, e o id
escolhido só vira slug real através de um de-para escrito à mão com **uma única entrada**
(`lib/ai-squad-teams.ts`, `squad-innovation-v3 → innovation-crew`). Qualquer time real fora dessa
linha é silenciosamente descartado.

---

## Decisões do usuário (discuss)

1. **Onde mapear:** o **backend expõe o time** — endpoint novo no `api-ai-squad` projetando
   `TeamManifest` + `AgentSpec` no formato `ExpertSquad`/`Expert`. O front não inventa catálogo.
2. **Campos sem dado:** **enriquecer pelo catálogo local** — casar o agente do backend com
   `MOCK_EXPERTS` e usar o mock **só para o visual** (avatar, tone, ícone de skill).
3. **Escopo:** **triagem + menu "/" da home + `CanvasView` + `LibraryView`** — toda **leitura** de
   catálogo passa a vir do backend.
4. **Mock:** **remover** o caminho mock da triagem.
5. **`CanvasView`/`LibraryView` (revisão 2026-07-19):** entram no escopo, mas **só na leitura**
   (camadas A+B). Motivo determinante: mantê-los fora **não os deixa intactos, deixa-os quebrados**
   — ver Colisões abaixo.
6. **CRUD da biblioteca:** fica **como está** nesta spec; a persistência vira **spec separada**
   (`ai-squad-catalogo-persistencia`), que precisa antes decidir o store (corpus git vs. banco).

### Colisões que a versão anterior desta spec criava (motivo da revisão)

Deixar `CanvasView` fora de escopo **não era neutro**:

1. `squadFinalDeliverable` resolve o entregável por `experts.find(e => e.id === squad.leadId)`
   (`lib/squad.ts:44`). A SQTR-11 torna `leadId` `null` em time real → o entregável final vira
   **sempre `null`**, e a aba Entregável do canvas esvazia.
2. `startSquad` faz `MOCK_SQUADS.find(...)` e aborta com `if (!squad) return` (`CanvasView.tsx:323`).
   A SQTR-17 passa a emitir **slug real** no `squadId` → o fluxo **encerra em silêncio**, sem erro.
3. `selectedSquad` cai em `MOCK_SQUADS[0]` (`CanvasView.tsx:913-914`) mesmo com `aiActive`, então o
   canvas real renderiza cabeçalho e entregável de um time **mock** enquanto executa outro.

Ou seja: o acoplamento já existia; a spec anterior apenas não o enxergava.

### Camadas de viabilidade (o que decidiu o corte)

| Camada | O que é | Fonte no backend | Nesta spec |
|---|---|---|---|
| **A** | Catálogo de times/experts nas 4 telas | `Registry.teams` + `Registry.agents` | **Sim** |
| **B** | `mission` e árvore de entregáveis | `TeamCatalogEntry.para_que`; `Recipe.phases[].artifact` | **Sim** |
| **C** | CRUD, histórico de sessões, versões, conteúdo do entregável | **não existe** | **Não** |

A camada C não é "endpoint que falta" — é **backend que não existe**: o catálogo é corpus markdown
read-only (`CREW_CONTENT`, repo externo, sem `POST/PUT/DELETE`); não há listagem de sessões
(nenhum `iterdir` sobre `sessions_root` no repo); as sessões vivem no **disco local do container**
(`CREW_SESSIONS`, `config.py:27,42`) — efêmero em Fargate; e `GET .../deliverable` devolve só
`path.stem`, sem corpo (`deliverable.py:24-27`, admitido no próprio docstring).

---

## Objetivo

Quando o usuário informa o desafio na home (`/`), a triagem passa a renderizar o **squad real do
catálogo do `api-ai-squad`** — time, papéis, experts e habilidades — no **mesmo formato de dados**
que a UI mock consumia, para que os componentes ricos existentes (`SquadCard`, `ExpertCard`)
funcionem sem reescrita. O menu "/" de times da home também passa a vir do backend, e o caminho
mock da triagem é removido.

---

## Requisitos Funcionais

### FR-1 — Backend expõe o catálogo de times (`api-ai-squad`)

- **SQTR-01** — `GET /squad/teams` devolve a lista de times do `Registry` como
  `{teams: TeamSummary[]}`, onde `TeamSummary = {id, name, mission, leadTitle, memberCount}`.
  Alimenta o menu "/" da home. Sem LLM, sem sessão: leitura pura do `AppState.registry`.
- **SQTR-02** — `GET /squad/teams/{slug}` devolve o time projetado + os experts resolvidos:
  `{squad: SquadPayload, experts: ExpertPayload[]}`. Slug inexistente → **404** com
  `{"detail": ...}` (não SSE — é JSON, não há stream aqui).
- **SQTR-03** — Projeção do time (`SquadPayload`), espelhando `ExpertSquad`:
  `id` ← slug; `name` ← `title or name`; `leadTitle` ← `orchestrator.title`;
  `members` ← `[{expertId: member.agent, role: member.role, skillIds: [método.slug…]}]`;
  `mission` ← **`TeamCatalogEntry.para_que`** (ver SQTR-21); `keywords` ← `[]`;
  `leadId` ← `null` (o orquestrador não é agente do catálogo — ver Divergência 1).
  Campos ausentes são **explicitamente `null`/`[]`**, nunca fabricados.
- **SQTR-04** — Projeção do expert (`ExpertPayload`), espelhando `Expert`:
  `id` ← slug do agente; `name` ← slug (não há título); `description` ← `description`;
  `traits` ← `tensions`; `archetype` ← `archetype`;
  `skills` ← `methods.map(m => {id: m.slug, name: m.slug, description: …})`, onde a descrição vem
  de **`registry.knowledge[m.slug].description`** (o `KnowledgeCard` é a ficha real do método,
  `knowledge.py:14`), caindo em `m.note` quando o método não tem card.
  Sem `avatarUrl`/`sexo`/`idade`/`tone`/`icon` — o backend não tem esses dados.
- **SQTR-05** — Agente referenciado por um time mas ausente do `registry.agents` **não quebra** o
  endpoint: o membro é omitido de `experts[]` e o `expertId` sai da lista de `members`, com log de
  warning. (O `build_registry` já valida binding no boot; isto é defesa em profundidade.)
- **SQTR-06** — As duas rotas passam pelo gateway sem mudança (`/squad` é proxy identidade,
  `app.ts:214-226`) e exigem Bearer como todo `/squad/*`. Nenhuma alteração no `api-gateway`.
- **SQTR-21** — `mission` vem de `TeamCatalogEntry.para_que` (`teams/INDEX.md`). Como o catálogo
  **não está no `Registry`** (é carregado à parte por `ContentSource.load_team_catalog`,
  `ports/content_source.py:12`), o `AppState` passa a guardar o catálogo montado no boot, ao lado
  do `registry` — mesma vida útil, uma leitura só. Time ausente do `INDEX.md` → `mission: null`.
- **SQTR-22** — O detalhe do time inclui `phases`, projetadas de `Recipe.phases` via
  `TeamManifest.recipe`: `[{id, name, artifact, hitl}]`. É a **estrutura real de entregáveis** do
  time. Receita ausente do registry → `phases: []` (não quebra).

### FR-2 — Cliente e projeção no front

- **SQTR-07** — `lib/ai-squad-engine.ts` ganha `listSquadTeams(token)` e
  `getSquadTeam(slug, token)` (GET JSON, mesma base + Bearer + retry de 401 do `drive` existente),
  com tipos `TeamSummary`, `SquadPayload`, `ExpertPayload`.
- **SQTR-08** — Novo módulo puro `lib/ai-squad-catalog.ts` converte o payload do backend em
  `ExpertSquad`/`Expert` (tipos de `types.ts`), enriquecendo **só o visual** pelo `MOCK_EXPERTS`:
  casa por `id` do agente; havendo par, herda `avatarUrl`, `tone`, `sexo`, `idade`, `group` e o
  `icon` das skills homônimas. **Sem par, os campos visuais ficam ausentes** e a UI cai no
  fallback DiceBear/ícone genérico já existente — nada é fabricado.
- **SQTR-09** — `role` vem da **participação** (`members[].role`), não do `MOCK_EXPERTS`: ao
  projetar, o `role` do backend sobrepõe o do catálogo local (Divergência 2).
- **SQTR-10** — `mission` tem **duas fontes**, nesta precedência: (1) o `mission` do backend
  (`para_que`, SQTR-21) — descrição estável do time, usada em qualquer tela; (2) na **triagem**, o
  `reason` da opção escolhida sobrepõe, por ser específico daquele desafio. Faltando as duas, a
  linha de missão **não é renderizada**. Nunca texto inventado.
  Nota: `reason` e `para_que` são hoje o **mesmo dado** quando o LLM não reescreve a justificativa
  (`choice.py:72` monta `TeamOption.reason` a partir de `entry.para_que`) — a precedência só
  importa quando o motor personaliza.
- **SQTR-11** — `leadId` ausente: o card mostra o `leadTitle` do orquestrador **sem** avatar de
  lead. Os componentes que hoje exigem `leadId` passam a tratá-lo como opcional.

### FR-3 — Triagem consumindo o dado real

- **SQTR-12** — Decidido o time (`selected`, ou `options` + escolha do usuário), a
  `AiSquadTriageView` busca `getSquadTeam(team)` e renderiza o **card de squad rico** com os
  experts reais, no lugar da linha de texto atual.
- **SQTR-13** — O botão **Acionar squad** só habilita depois do time resolvido; a falha do
  `getSquadTeam` **não bloqueia o acionamento** — degrada para o texto simples de hoje com um
  aviso, porque o `plan` só precisa de `{sessionId, team, challenge}`.
- **SQTR-14** — O handoff para o `CanvasView` (`AiSquadHandoff`) permanece inalterado — o contrato
  `{sessionId, team, challenge}` já basta. O `CanvasView` **passa a ler o catálogo real** (FR-7),
  mas sua **execução** (`startAiSquadRun`, plan/resume/gate) não é tocada por esta spec.

### FR-4 — Menu "/" da home vindo do backend

- **SQTR-15** — `HomeView` monta `SLASH_SQUADS` a partir de `listSquadTeams()` (id = slug real,
  label = `name`, description = `mission ?? ''`), substituindo `MOCK_SQUADS`.
- **SQTR-16** — Com a lista indisponível (backend fora, 401, rede), o menu "/" fica **vazio e
  silencioso** — a home não quebra e o envio do desafio segue funcionando sem time pré-escolhido.
- **SQTR-17** — `routeState.squadId` passa a carregar o **slug real**; `lib/ai-squad-teams.ts`
  (de-para hub→catálogo) é **removido**, e a pré-marcação em `AiSquadTriageView` compara o slug
  direto com as `options`.

### FR-5 — Remoção do caminho mock da triagem

- **SQTR-18** — `TriageView.tsx` deixa de ser dispatcher: passa a ser a triagem real. São
  **removidos** `MockTriageView`, `lib/use-triage-agent.ts`, `lib/triage-agent.ts`,
  `lib/select-squad.ts`, os respectivos testes e os `MOCK_TRIAGE_*` de
  `mocks/aira-squad-mock-data.ts` + `mocks/index.ts`.
- **SQTR-19** — `MOCK_SQUADS` deixa de ser fonte de dado em **todas** as telas. `MOCK_EXPERTS`
  **permanece exportado**, com papel reduzido a **paleta visual** do enriquecimento (SQTR-08) — não
  é mais catálogo. Ambos seguem no arquivo de mocks; o que muda é quem os consome e para quê.
- **SQTR-20** — `AI_SQUAD_ENABLED` **continua existindo** e segue governando a **execução** do
  canvas (plan/resume/gate). O que ela deixa de governar é a **leitura de catálogo**: essa é sempre
  real, nas 4 telas, com ou sem a flag. `TriageView` não consulta mais a flag.

### FR-6 — `LibraryView` lê o catálogo real

- **SQTR-23** — O seed de `experts`/`squads` (`LibraryView.tsx:90-91`) deixa de ser
  `MOCK_EXPERTS`/`MOCK_SQUADS` e passa a vir de `listSquadTeams()` + `getSquadTeam()`, projetados
  por `ai-squad-catalog.ts` (SQTR-08). Abas Times e Experts exibem o catálogo do corpus.
- **SQTR-24** — O **CRUD segue operando em memória sobre o catálogo real** (decisão 6): criar,
  editar e excluir alteram só o estado local e **não persistem**. Para não mentir ao usuário, cada
  diálogo de escrita exibe aviso de que a alteração não é salva. A persistência é a spec
  `ai-squad-catalogo-persistencia`.
- **SQTR-25** — Enquanto o catálogo carrega, a biblioteca mostra estado de carregamento; falhando,
  mostra erro com retry e **lista vazia** — nunca cai em mock silencioso.
- **SQTR-26** — Fora do escopo desta spec, seguem mock e **assim documentados na tela**: aba
  Atividades (`MOCK_DELIVERIES`, sem endpoint de listagem) e Personas Sintéticas
  (`MOCK_PERSONA_GROUPS` — domínio `api-personas`, outro serviço).

### FR-7 — `CanvasView` lê o catálogo real

- **SQTR-27** — Os 5 pontos de `MOCK_SQUADS` (`:231,323,667,729,913`) e os 4 de `MOCK_EXPERTS`
  (`:338,344,736,1077`) passam a resolver contra o catálogo real carregado por slug. Em especial
  `selectedSquad` **não** cai mais em `MOCK_SQUADS[0]` (colisão 3).
- **SQTR-28** — `startSquad` resolve o time pelo catálogo real; slug desconhecido **falha visível**
  (mensagem no chat), nunca `return` silencioso (colisão 2).
- **SQTR-29** — A árvore de entregáveis deixa de ser derivada de `leadId` + habilidades e passa a
  vir de `phases[].artifact` (SQTR-22): o artefato da **última fase** com `artifact` é o entregável
  final; os demais são documentos de processo. `squadFinalDeliverable`/`squadProcessDocs`
  (`lib/squad.ts:40,54`) são **reescritos** sobre `phases`, resolvendo a colisão 1.
- **SQTR-30** — `MOCK_SUGGESTION` (sugestão proativa) e `MOCK_SESSION_NAMES`
  (`CanvasView.tsx:126`) **permanecem** — são roteiro de demo, não catálogo. Mas o
  `MOCK_SUGGESTION.squadId` passa a ser validado contra o catálogo real: **não havendo o time, o
  card de sugestão não renderiza** (em vez de acionar um fluxo que morre).

---

## Edge Cases

- Corpus sem `title` no manifesto → `name` = slug; a UI já deriva rótulo legível (`displayTeam`).
- Time com 0 membros → card renderiza sem experts, sem quebrar.
- Agente do backend sem par no `MOCK_EXPERTS` (caso comum: catálogo real ≠ mock) → avatar DiceBear.
- `getSquadTeam` 404 (slug que o analyze devolveu mas sumiu do registry) → SQTR-13 (degrada).
- 401 no `listSquadTeams` da home → menu vazio (SQTR-16); a home não força login.
- `options` vazias (0 candidatos) → o backend devolve o catálogo inteiro; comportamento atual mantido.
- Re-triagem pela PromptBar com outro time → o card do squad anterior é descartado antes do fetch.

## Fora de Escopo

Tudo aqui é **camada C**: falta backend, não falta endpoint. Cada item segue mock **com a
divergência declarada na própria tela**, para não simular capacidade inexistente.

- **Persistir o catálogo** (CRUD real de times/experts) → spec `ai-squad-catalogo-persistencia`.
  O corpus é markdown read-only em repo externo; escrever exige decidir o store antes.
- **Histórico/biblioteca de sessões** (`MOCK_DELIVERIES`): não há listagem de sessões no backend, e
  as sessões vivem em disco local de container (efêmero em Fargate). Exige store compartilhado.
- **Conteúdo dos entregáveis**: `GET .../deliverable` devolve só nome de arquivo. Esta spec traz a
  **estrutura** (SQTR-29), não o corpo dos documentos.
- **`MOCK_VERSIONS`** (`CanvasHeader.tsx:43`, ativo nos 3 modos): não há versionamento no backend.
- **`MOCK_PERSONA_GROUPS`** (`LibraryView.tsx:366`): domínio `api-personas`, outro serviço.
- **Follow-up de chat no modo `AI_SQUAD`**: `handleSend` responde com texto fabricado
  (`CanvasView.tsx:667-685`) porque **não existe rota de _ask_** no `api-ai-squad` (só o protótipo
  `crew-engine` tem). Fica registrado como dívida conhecida.
- **`streamMockText`** (fake streaming) e os `sleep(EXPERT_WORK_MS)` do fluxo mock de execução.
- Expor `mission`/`keywords` no manifesto do corpus (`CREW_CONTENT` é repositório externo).
- Anexos (`attachments`) na triagem — o `analyze` aceita só `{challenge}`.
- Remover `CREW_ENGINE_*` / `squad-engine.ts` (protótipo `:5810`).
- Alterações no `api-gateway`.

---

## Requirement Traceability

| ID | Requisito | Fase | Status |
|---|---|---|---|
| SQTR-01 | `GET /squad/teams` | Execute | Implemented |
| SQTR-02 | `GET /squad/teams/{slug}` + 404 | Execute | Implemented |
| SQTR-03 | projeção `SquadPayload` | Execute | Implemented |
| SQTR-04 | projeção `ExpertPayload` | Execute | Implemented |
| SQTR-05 | agente ausente não quebra | Execute | Implemented |
| SQTR-06 | rotas via gateway com Bearer | Execute | Implemented |
| SQTR-07 | cliente `listSquadTeams`/`getSquadTeam` | Execute | Implemented |
| SQTR-08 | `ai-squad-catalog.ts` (projeção + enriquecimento visual) | Execute | Implemented |
| SQTR-09 | `role` da participação sobrepõe o local | Execute | Implemented |
| SQTR-10 | `mission` ← `reason`, senão oculta | Execute | Implemented |
| SQTR-11 | `leadId` opcional (orquestrador sem avatar) | Execute | Implemented |
| SQTR-12 | card rico na triagem com experts reais | Execute | Implemented |
| SQTR-13 | falha do fetch degrada, não bloqueia | Execute | Implemented |
| SQTR-14 | handoff inalterado | Execute | Implemented |
| SQTR-15 | menu "/" da home via backend | Execute | Implemented |
| SQTR-16 | lista indisponível → menu vazio | Execute | Implemented |
| SQTR-17 | `squadId` = slug real; remove `ai-squad-teams.ts` | Execute | Implemented |
| SQTR-18 | remove `MockTriageView` + libs + `MOCK_TRIAGE_*` | Execute | Implemented |
| SQTR-19 | `MOCK_SQUADS` sai de dado; `MOCK_EXPERTS` vira paleta visual | Execute | Implemented |
| SQTR-20 | flag governa execução, não leitura de catálogo | Execute | Implemented |
| SQTR-21 | `mission` ← `TeamCatalogEntry.para_que` (catálogo no `AppState`) | Execute | Implemented |
| SQTR-22 | `phases[]` projetadas de `Recipe.phases` | Execute | Implemented |
| SQTR-23 | `LibraryView` lê catálogo real | Execute | Implemented |
| SQTR-24 | CRUD em memória + aviso de não-persistência | Execute | Implemented |
| SQTR-25 | biblioteca: loading/erro, nunca mock silencioso | Execute | Implemented |
| SQTR-26 | Atividades e Personas seguem mock, declarado na tela | Execute | Implemented |
| SQTR-27 | `CanvasView` sem `MOCK_SQUADS`/`MOCK_EXPERTS` como dado | Execute | Implemented |
| SQTR-28 | `startSquad` falha visível em slug desconhecido | Execute | Implemented |
| SQTR-29 | entregáveis de `phases[].artifact` (fim da dep. de `leadId`) | Execute | Implemented |
| SQTR-30 | sugestão validada contra o catálogo real | Execute | Implemented |

**Status values:** Pending → Implementing → Implemented → Verified

---

## Critérios de Aceite

1. Enviar um desafio na home leva à triagem, que exibe o **squad real do catálogo** com nome do
   time, papel de cada membro e habilidades vindas do `api-ai-squad` — sem `MOCK_SQUADS`.
2. O menu "/" da home lista os times reais do backend; o time escolhido chega à triagem como slug
   real e pré-marca a opção correspondente.
3. Campos que o backend não tem (avatar, tone, ícone) vêm do catálogo local quando há par, e caem
   no fallback genérico quando não há — sem dado fabricado.
4. Backend fora do ar: home com menu vazio e triagem com erro + retry; nada trava.
5. `MockTriageView` e os `MOCK_TRIAGE_*` não existem mais no repo.
6. A biblioteca (`/canvas/library`) lista os **times e experts do corpus**, não os 5 squads e 20
   experts do mock; as ações de escrita avisam que não persistem.
7. O canvas executa e exibe o time **realmente acionado** — cabeçalho, membros e árvore de
   entregáveis coerentes com o time da triagem, sem cair em `MOCK_SQUADS[0]`.
8. A aba Entregável **não fica vazia** com time real (regressão que a versão anterior desta spec
   introduziria via `leadId: null`).
9. `grep -rn "MOCK_SQUADS" apps/web/src/features/aira-squad/` não retorna uso como fonte de dado.
10. Gates verdes: `pytest` do `api-ai-squad`, `pnpm --filter web test`, `tsc`/`build` do web.

---

## Riscos

- **UAT bloqueada neste ambiente** (mesma limitação da spec `analyze-triage-frontend-integration`):
  o `CREW_CONTENT` é corpus externo ausente do repo e o `analyze` exige LLM Azure via VPN. Os
  endpoints novos (`/squad/teams*`) **não** dependem de LLM, então podem ser validados com um
  corpus de fixture nos testes — mas a UAT ponta-a-ponta segue dependendo do corpus real.
- **Deploy:** `dev` ainda roda a imagem antiga do `api-squad` (CRUD) — ver memória
  `project_api_ai_squad_dev_deploy_gap.md`. Rotas novas só existem em dev após rebuild da branch.
- **Casamento vazio no enriquecimento:** o catálogo real (`innovation-crew`) provavelmente não usa
  os ids do `MOCK_EXPERTS`. O resultado esperado é a UI cair no fallback para quase todos os
  experts — isso é **correto** pela decisão 2, mas visualmente diferente do mock. Se a expectativa
  for paridade visual, a decisão precisa ser revista antes da execução.
- **Encolhimento visível do produto (risco novo, o mais importante desta revisão):** o mock tem
  5 squads e 20 experts curados; o corpus real tem os times que existirem no `CREW_CONTENT`
  (o `/squad/health` lista os slugs). A biblioteca e o canvas vão **parecer mais pobres** depois
  desta spec. Isso é a verdade aparecendo, não uma regressão — mas se houver demo agendada com a
  UI rica, esta spec deve ser conscientemente adiada, não executada às pressas.
- **Alcance lateral do `CanvasView`:** é o maior arquivo da feature (1220 linhas) com dois mundos
  de execução convivendo (mock e real). SQTR-27/29 mexem no mundo mock **sem** tocar
  `startAiSquadRun`. Se a execução começar a exigir mudanças no caminho real, é sinal de que o
  corte A+B foi mal desenhado — parar e reavaliar.
- **`ExpertSkill.files`/`folders`/`icon` são obrigatórios no tipo** (`types.ts:88-93`) e não têm
  contrapartida no backend. `AgentDossierRef.files` (`agent.py:28`) é a fonte mais próxima, mas é
  de dossiê, não de método. T4 precisa decidir entre tornar os campos opcionais ou preenchê-los
  com `[]` — **não** fabricar nomes de arquivo.
