# Design — Triagem com dados reais do catálogo

Referência: [spec.md](./spec.md). Só o que a spec não decide.

---

## DR-1 — Rotas novas são JSON, não SSE

Todo endpoint de escrita do `api-ai-squad` responde SSE porque envolve LLM e narração de etapas.
`/squad/teams*` é **leitura pura do `Registry` já montado no boot** — sem LLM, sem sessão, latência
de microssegundos. Fazer SSE aqui seria cerimônia sem ganho e impediria cache HTTP.
Consequência: 404 é 404 de verdade (o `analyze` devolve 200 + `event: error`, isto não).

## DR-2 — Módulo novo, não extensão do `squad.py`

`routes/squad.py` é o `select-squad` (sessão, SSE, stateless). O catálogo é outro assunto: novo
`src/adapters/http/routes/teams.py`, registrado no mesmo prefixo `/squad` em `main.py`.

## DR-3 — A projeção mora no domínio, não na rota

A conversão `TeamManifest + AgentSpec → SquadPayload/ExpertPayload` é **função pura** em
`src/adapters/http/projection.py` (junto de `project_outcome`, que já faz papel análogo em
`sse.py:52`). A rota só resolve dependências e serializa. Testável sem FastAPI.

Assinatura:

```python
def project_team(slug: str, manifest: TeamManifest, agents: dict[str, AgentSpec]) -> dict[str, Any]
```

Devolve `{"squad": {...}, "experts": [...]}`. `agents` é o `registry.agents` inteiro; membros sem
par são omitidos (SQTR-05) — a função pura decide, a rota não filtra.

## DR-4 — `null` explícito, nunca omissão nem invenção

`leadId` sai como `null` sempre (o orquestrador não é agente do catálogo); `mission` sai `null`
**apenas** quando o time não está no `teams/INDEX.md` (DR-10); `keywords`, `skills`, `traits` e
`phases` como `[]`. Um campo ausente do
JSON e um campo `null` significam coisas diferentes para o TypeScript, e "o backend não sabe" é
informação — o front precisa dela para decidir o fallback (SQTR-10/11). Nada de string vazia como
sentinela.

## DR-5 — Enriquecimento visual é uma camada separada e pura

`lib/ai-squad-catalog.ts` expõe duas funções puras, sem React e sem fetch:

```ts
export function toExpertSquad(payload: SquadPayload, reason?: string): CatalogSquad
export function toExperts(
  payload: ExpertPayload[],
  catalog: Expert[],
  members?: SquadMemberPayload[],   // ← ver nota
): CatalogExpert[]
```

**Nota (corrigido na execução de T4):** o esboço original era
`toExperts(payload, catalog)`, mas `ExpertPayload` **não carrega `role`** — ele mora na
participação (`squad.members[].role`, SQTR-09). Com a assinatura literal era impossível cumprir a
regra de precedência. O 3º parâmetro é aditivo e opcional: sem ele o `role` cai no catálogo local
e em `""` sem par, nunca em texto inventado.

**`CatalogSquad`/`CatalogExpert`** são aliases alargados de `ExpertSquad`/`Expert` enquanto
`types.ts` ainda exige `mission`/`leadId`/`sexo`/`idade`/`tone`. Depois do DR-6 (T5) eles ficam
estruturalmente idênticos aos originais e podem ser substituídos sem tocar em call-site.

`catalog` é injetado (o `MOCK_EXPERTS` entra por parâmetro, não por import interno) — assim o
módulo não depende de mock e o teste não precisa dele. Quando `MOCK_EXPERTS` morrer, só o
call-site muda.

Regra de precedência do merge, por campo:
- **Backend vence** (dado real): `id`, `description`, `traits`, `archetype`, `skills[].description`.
- **Catálogo vence** (só visual): `avatarUrl`, `tone`, `sexo`, `idade`, `group`, `skills[].icon`.
- **Participação vence**: `role` (SQTR-09).
- **`name`**: catálogo se houver par (é rótulo legível), senão o slug derivado por `teamLabel`
  (a função já existe em `AiSquadTriageView.tsx:45` — **extrair para o módulo** e reusar).

**`ExpertSkill.icon`/`files`/`folders` (decidido em T4):** `files`/`folders` saem como `[]` e
`icon` cai num ícone genérico já existente no enum (`checklist`), em vez de virarem opcionais em
`types.ts`. Motivo: `icon` é indexado direto (`SKILL_ICONS[skill.icon]` em `ExpertCard.tsx:231,327`
e `SkillView.tsx:18`), então torná-lo opcional cascatearia por todos os consumidores e pelo
`MOCK_EXPERTS`. `[]` é verdade literal ("a habilidade não tem anexos") e nenhum nome de arquivo é
fabricado — que era a proibição real da spec.

## DR-6 — `leadId` e `mission` viram opcionais em `types.ts`

`ExpertSquad.leadId: string` → `string | null` e `mission: string` → `string | null`. O
`SquadCard.tsx:35` já faz `experts.find(...) ?? null`, então tolera lead ausente sem mudança de
render; só o tipo aperta. `MOCK_SQUADS` continua preenchendo os dois — nenhum consumidor atual quebra.

> **CORRIGIDO NA EXECUÇÃO (T5) — a premissa original deste DR era falsa.**
> Este DR dizia que "o `tsc` vai apontar todos os lugares que assumiam não-nulo". **Não vai:**
> `apps/web/tsconfig.json` **não tem `strict` nem `strictNullChecks`**. Sem eles, afrouxar um tipo
> para `| null`/opcional é **documentação apenas** — o compilador não sinaliza nada, e o gate
> `tsc --noEmit` passou já na primeira execução da T5, antes de qualquer correção.
>
> Consequência para as tasks seguintes: **não planeje verificação como "seguir o que o `tsc`
> apontar"**. Os pontos de quebra têm de ser encontrados **lendo o código** e cobertos por teste.
> Na T5 a única quebra real de runtime (`item.expert.id` em `DeliveryCanvas.tsx`, aba Arquivos)
> daria `TypeError` em produção com time real e **passaria no gate em silêncio**.
>
> Ligar `strictNullChecks` no `apps/web` merece spec própria (registrado em STATE.md).

## DR-7 — A home busca a lista uma vez, sem bloquear a renderização

`HomeView` carrega `listSquadTeams()` uma vez, sem bloquear a renderização. Falha e loading →
lista vazia (SQTR-16): a home é a porta de entrada do produto e **nunca** pode depender do
`api-ai-squad` estar no ar. O menu "/" é conveniência.

> **Corrigido na execução (T7):** este DR dizia "usa o `useFetch` global (`hooks/`)". **Não é
> viável:** o `useFetch` é URL-única sobre `apiFetch`, e o catálogo fala com o `api-ai-squad` pelo
> caminho próprio do `ai-squad-engine` (base + `/squad` + Bearer + classe de erro própria). O
> `useSquadCatalog` da T5b também não serve: ele busca lista **+ N detalhes** e expõe um `error`
> que a SQTR-16 manda justamente ignorar. Ficou um `useEffect` local (~20 linhas). O
> **comportamento** exigido aqui (carga única, sem bloquear, falha → vazio) está preservado; só a
> mecânica difere.

**Nota sobre a exceção ao DR-13:** esta é a única tela onde a falha é **silenciosa**. Em todas as
outras, falha de catálogo tem de ser visível. O motivo está acima e está marcado em comentário no
código, para não parecer descuido em code review.

## DR-8 — Ordem de remoção do mock

Remover `MockTriageView` **antes** de plugar o card rico deixaria a triagem pior que hoje num
commit intermediário. Ordem: backend → cliente → projeção → card rico na triagem → home →
**só então** remoção (T8). Cada commit deixa a app funcionando.

## DR-10 — O catálogo (`para_que`) entra no `AppState`, não numa leitura por request

`TeamCatalogEntry` **não** está no `Registry` (`registry.py:23-29` tem 5 dicts, nenhum é catálogo);
quem o lê é `ContentSource.load_team_catalog`. Ler `teams/INDEX.md` a cada `GET /squad/teams` seria
I/O de disco síncrono numa rota que se propõe a ser leitura de microssegundos.

Decisão: o `lifespan` carrega o catálogo uma vez e o `AppState` ganha
`team_catalog: dict[str, TeamCatalogEntry]` (indexado por slug), ao lado do `registry` — mesma vida
útil, mesma imutabilidade (`AppState` é `frozen`). A triagem continua usando sua própria carga; não
se altera `dispatch.py`.

Consequência: `mission` deixa de ser `null` por decreto e passa a ser `null` **só quando o time não
está no `INDEX.md`** — que é informação real, não ausência de contrato.

## DR-11 — `phases` viaja no detalhe do time, não em rota própria

A árvore de entregáveis exige `Recipe.phases`, alcançável por `TeamManifest.recipe` →
`Registry.recipes`. Poderia ser `GET /squad/recipes/{slug}`, mas nenhuma tela quer receita **sem**
time: o consumidor sempre chega pelo time. Rota separada só adicionaria round-trip e um estado de
carregamento a mais no canvas.

Decisão: `GET /squad/teams/{slug}` devolve `{squad, experts, phases}`. Continua sendo leitura pura
do que já está em memória — o custo marginal é zero.

## DR-12 — `squadFinalDeliverable` inverte a fonte, preservando a assinatura de consumo

Hoje: entregável final = 1ª habilidade do **lead** (`lib/squad.ts:40-47`), com o lead vindo de
`squad.leadId`. Com time real não há `leadId` — e essa é a colisão 1 da spec.

Novo critério, fiel ao motor: **o artefato da última fase que declara `artifact`** é o entregável
final; os demais `artifact` são documentos de processo. É como o motor de fato consolida
(`artifacts/NN-slug.md`, um por fase).

As funções mudam de **fonte** (`phases`, não `leadId`+skills), mas continuam devolvendo
`DeliveryItem`/`DeliveryItem[]`, então `SquadDetail`, `DeliverableWorkshopPanel` e `SquadPlanReview`
(os outros 3 call-sites) não mudam de forma. `DeliveryItem` hoje é `{expert, skill}`
(`types.ts:237`) — com fase não há necessariamente expert dono, então o tipo ganha uma variante de
artefato de fase. **Este é o ponto de maior risco de tipo da spec**; se o `tsc` explodir aqui,
parar e reavaliar antes de forçar.

## DR-13 — Nenhuma tela cai em mock quando o backend falha

Regra transversal (SQTR-16, 25, 28): falha de catálogo produz **vazio + erro visível**, nunca
fallback silencioso para `MOCK_*`. Um fallback mudo seria pior que o estado atual: hoje o mock é
declaradamente mock; um fallback faria dado fabricado passar por dado real. A única exceção é o
menu "/" da home (SQTR-16), que degrada em silêncio por ser conveniência, não conteúdo.

## DR-9 — `select-squad.ts` sai junto

`lib/select-squad.ts` (ranking por keyword) só é importado por `use-triage-agent.ts`
(`use-triage-agent.ts:9`). Sem o mock, fica órfão. Não confundir com o endpoint
`/select-squad` do backend nem com `selectSquad` do `ai-squad-engine.ts` (nomes colididos,
coisas diferentes) — o do motor **permanece**.

---

## Fluxo alvo

```
HomeView "/"
  ├─ mount → GET /squad/teams ......................... menu "/" (falha → vazio)
  └─ submit → navigate("/canvas/triage", {prompt, squadId: <slug real>})

TriageView (= triagem real, sem dispatcher)
  ├─ POST /squad/sessions/analyze (SSE) ............... stages + decisão
  ├─ decisão resolvida (selected | options+escolha)
  ├─ GET /squad/teams/{slug} .......................... squad + experts
  ├─ toExpertSquad / toExperts (+ MOCK_EXPERTS visual)
  ├─ <SquadCard squad experts /> ...................... card rico com dado real
  └─ Acionar → navigate("/canvas", {aiSquad: {sessionId, team, challenge}})

CanvasView
  ├─ GET /squad/teams/{slug} ......................... time real (fim de MOCK_SQUADS[0])
  ├─ phases[] → entregável final + docs de processo ... fim da dependência de leadId
  └─ execução real (plan/resume/deliverable) ......... INALTERADA por esta spec

LibraryView (/canvas/library)
  ├─ GET /squad/teams → abas Times / Experts ......... catálogo real
  ├─ CRUD em memória + aviso de não-persistência ..... spec ai-squad-catalogo-persistencia
  └─ Atividades / Personas .......................... seguem mock, declarado na tela
```

## Contrato JSON (fonte da verdade para os dois lados)

```jsonc
// GET /squad/teams
// mission ← TeamCatalogEntry.para_que (null só se o time não está no teams/INDEX.md)
{ "teams": [ { "id": "innovation-crew", "name": "Time de Inovação",
               "mission": "Explorar oportunidades e gerar conceitos novos",
               "leadTitle": "Facilitador", "memberCount": 6 } ] }

// GET /squad/teams/{slug}
{
  "squad": {
    "id": "innovation-crew", "name": "Time de Inovação",
    "mission": "Explorar oportunidades e gerar conceitos novos",
    "leadId": null, "leadTitle": "Facilitador",
    "members": [ { "expertId": "pesquisador-de-design", "role": "researcher",
                   "skillIds": ["entrevista-em-profundidade"] } ],
    "keywords": []
  },
  "experts": [
    { "id": "pesquisador-de-design", "name": "pesquisador-de-design",
      "description": "...", "traits": ["..."], "archetype": "expert",
      "skills": [ { "id": "entrevista-em-profundidade",
                    "name": "entrevista-em-profundidade", "description": "..." } ] }
  ],
  // Recipe.phases via TeamManifest.recipe — estrutura real dos entregáveis (SQTR-22/29).
  // O último com artifact != null é o entregável final; os demais são docs de processo.
  "phases": [
    { "id": 1, "name": "Imersão",     "artifact": "01-imersao.md",  "hitl": false },
    { "id": 4, "name": "Consolidação","artifact": "04-readout.md",  "hitl": true  }
  ]
}
```

## Testes

| Alvo | Tipo | O que prova |
|---|---|---|
| `project_team` | unit (pytest, fixtures de `TeamManifest`/`AgentSpec`) | mapeamento campo a campo, `null` explícito, membro órfão omitido |
| rotas `/squad/teams*` | integração (TestClient + registry de fixture) | 200 com shape do contrato, 404 em slug inexistente |
| `toExpertSquad`/`toExperts` | unit (vitest, puro) | precedência do merge, fallback sem par, `role` da participação |
| `TriageView` | componente (vitest + RTL) | card rico após decisão; falha do `getSquadTeam` degrada sem bloquear Acionar |
| `HomeView` | componente | menu "/" do backend; lista indisponível → menu vazio |
| `project_team` c/ catálogo+receita | unit (pytest) | `mission` ← `para_que`; `phases` ← receita; time fora do `INDEX.md` → `mission: null`; receita ausente → `phases: []` |
| `squadFinalDeliverable`/`squadProcessDocs` | unit (vitest) | final = último `artifact`; processo = os demais; **sem `leadId`** produz entregável não-nulo (prova a colisão 1 resolvida) |
| `LibraryView` | componente | catálogo real nas abas; erro → vazio + retry, nunca mock; escrita exibe aviso |
| `CanvasView` | componente | time exibido = time acionado (não `MOCK_SQUADS[0]`); slug desconhecido → erro visível; sugestão sem time real não renderiza |

Gates: `pytest` (api-ai-squad), `pnpm --filter web test`, `pnpm --filter web build`.
