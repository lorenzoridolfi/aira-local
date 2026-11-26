# Design: aira-squad-catalog-backend

## Camadas (segue o padrão vigente do serviço)

```
routes/catalog.py (FastAPI, GET, dicts camelCase)  →  store_catalog.py (async _op + db.read)  →  db.py (engine/shield)
                                                              ↑
                                                        models.py (+ novas *ORM)
alembic/versions/b2c3d4e5f6a7_catalog.py  ── seed ──►  src/catalog_seed.py  (traduzido do mock TS)
```

- Novos ORM em `src/models.py` (herdam `ORMBase` → schema `crew`).
- Persistência funcional em `src/store_catalog.py` (sem classe Repository).
- Router novo `src/routes/catalog.py`, montado em `main.py` com `prefix=API_PREFIX` (`/squad`).
- Convenções fiéis a `models.py`: bool → `Integer` (0/1); JSON → `Text` (`json.dumps/loads` no
  store); ids de negócio são `Text` (slug); ordem de exibição em coluna `ordinal Integer`.

## Modelo de dados (schema `crew`)

### `experts`
| coluna | tipo | nota |
|---|---|---|
| `id` | Text PK | slug (ex.: `expert-facilitador`) |
| `name` | Text | = a expertise |
| `role` | Text | |
| `description` | Text | |
| `traits` | Text | JSON `string[]` |
| `kind` | Text null | `expert` \| `stakeholder` (null ⇒ expert) |
| `group` | Text null | Design/Pesquisa/Estratégia/Execução |
| `recipe_role` | Text null | researcher/strategist/… |
| `archetype` | Text null | expert/thinking-lens/… |
| `avatar_url` | Text null | webp em public/ |
| `knowledge_ids` | Text | JSON `string[]` (opaco nesta onda) |
| `sexo` | Text | Feminino \| Masculino |
| `idade` | Integer | |
| `tone` | Text | blue/violet/… |
| `ordinal` | Integer, idx | ordem no catálogo |
| `deleted` | Integer | soft-delete 0/1 |

### `expert_skills`  (1 expert → N skills; ordem por `ordinal`)
| coluna | tipo | nota |
|---|---|---|
| `id` | Text PK | id da skill |
| `expert_id` | Text, idx | FK → `experts.id` |
| `name`, `description` | Text | |
| `icon` | Text | `SkillIconKey` |
| `aira_native` | Integer | 0/1 |
| `files` | Text | JSON `string[]` |
| `folders` | Text | JSON `{name, files[]}[]` |
| `ordinal` | Integer | |

### `squads`
| coluna | tipo | nota |
|---|---|---|
| `id` | Text PK | id do hub (ex.: `squad-innovation-v3`) |
| `name`, `mission` | Text | |
| `status` | Text | `live` \| `preview` (default `live`) |
| `category` | Text | innovation/risk/credit/customer/operations |
| `lead_id` | Text | FK → `experts.id` |
| `lead_title` | Text | |
| `keywords` | Text | JSON `string[]` (matcher de triagem) |
| `knowledge_ids` | Text | JSON `string[]` (opaco) |
| `engine_slug` | Text null | mapeia p/ receita do motor (`ENGINE_SQUAD_BY_HUB`) |
| `ordinal` | Integer, idx | |
| `deleted` | Integer | 0/1 |

### `squad_members`  (ordem por `ordinal`; lead incluso? não — lead vem de `squads.lead_id`)
| coluna | tipo | nota |
|---|---|---|
| `id` | Integer PK autoincr | |
| `squad_id` | Text, idx | FK → `squads.id` |
| `expert_id` | Text | FK → `experts.id` |
| `skill_ids` | Text | JSON `string[]` (skills do expert ativas neste time) |
| `ordinal` | Integer | |

### `squad_suggestions`  (MOCK_SUGGESTION; permite N, endpoint devolve a ativa)
| coluna | tipo | nota |
|---|---|---|
| `id` | Integer PK autoincr | |
| `squad_id` | Text | FK lógico → `squads.id` |
| `message` | Text | |
| `active` | Integer | 0/1 (endpoint devolve a primeira `active=1`) |

### `triage_script_lines`  (MOCK_TRIAGE_*)
| coluna | tipo | nota |
|---|---|---|
| `id` | Integer PK autoincr | |
| `phase` | Text, idx | `analysis` \| `match` \| `finalize` \| `checkpoint` |
| `ordinal` | Integer | ordem dentro da fase |
| `template` | Text | string com `{prompt}`/`{squad}` |

`checkpoint` é 1 linha; as demais fases são listas ordenadas.

### `squad_edit_grants`  (permissão de leitura)
| coluna | tipo | nota |
|---|---|---|
| `user_sub` | Text PK | identidade (x-user-sub) |
| `granted` | Integer | 0/1 |

**Decisão do usuário:** seed **vazio** (`EDIT_GRANTS = []`). O endpoint devolve sempre
`granted:false` até a ligação real com `mjv_member_attrs.can_edit_squad` no JWT (onda futura).
A tabela existe para não precisar de nova migration quando o grant real chegar.

## Contratos de endpoint (todos GET, sob `/squad`)

Resposta em **camelCase idêntico aos tipos do front** (`types.ts`). O router monta dicts a
partir do store (estilo `squads.py`, que já devolve dicts) — sem depender de alias Pydantic.

| Rota | Resposta | Erros |
|---|---|---|
| `GET /squad/catalog/experts` | `Expert[]` (com `skills[]`) | 503 sem banco |
| `GET /squad/catalog/experts/{id}` | `Expert` | 404, 503 |
| `GET /squad/catalog/squads?status=live\|preview\|all` | `ExpertSquad[]` (com `members[]`, `engineSlug`) | 503 |
| `GET /squad/catalog/squads/{id}` | `ExpertSquad` | 404, 503 |
| `GET /squad/catalog/suggestion` | `HubSuggestion` \| 204 | 503 |
| `GET /squad/catalog/triage-script` | `{analysis,match,finalize:string[], checkpoint:string}` | 503 |
| `GET /squad/capabilities/squad-editing` | `{granted:boolean}` (usa `x-user-sub`) | 401 sem identidade, 503 |

`Expert` de saída (camelCase): `id,name,role,description,traits,kind?,group?,recipeRole?,
archetype?,avatarUrl?,knowledgeIds?,sexo,idade,tone,skills[]`; `skills[]` =
`{id,name,description,icon,airaNative?,files,folders}`.
`ExpertSquad` de saída: `id,name,mission,status?,category?,leadId,leadTitle,members[],
knowledgeIds?,keywords,engineSlug?`; `members[]` = `{expertId,skillIds}`.

## Decisão D1 — namespace `/squad/catalog/*` (não sobrescrever `/squad/squads`)

`GET /squad/squads` (YAML) alimenta a lab UI e o mapeamento de receita do motor, com shape
diferente. Sobrescrever quebraria a lab UI. O catálogo rico vai para `/squad/catalog/*`; o
`engineSlug` no payload elimina a necessidade do hardcode `engine-squads.ts` no front, sem
tocar nas rotas YAML. Convergir as duas fontes (YAML ↔ DB) é melhoria futura.

## Decisão D2 — seed traduzido do TS, não import em runtime

O backend Python não lê o `.ts`. Traduzimos o mock para `src/catalog_seed.py` (listas/dicts
Python literais) **uma vez**, e a migration insere a partir dele. Fidelidade garantida pelo
teste de paridade (R17) — contagem e ids conferidos contra uma extração do mock. A tradução do
arquivo de 1640 linhas é uma tarefa dedicada (T-seed), passível de delegação a subagente.

## Decisão D3 — mocks ficam órfãos (sem fallback)

Para honrar "mocks inutilizados", os consumidores passam a ler **só** do cliente/provider real;
não re-importam `MOCK_*` como fallback (fallback = "uso"). Os arquivos de mock permanecem no
repo, sem referências. Trade-off: se o catálogo falhar, a UI mostra estado de erro/vazio em vez
de dados fake — comportamento correto para dados reais. O provider expõe `loading`/`error` para
a UI tratar. (Se o usuário preferir fallback para mock, é ajuste de 1 linha no provider.)

## Decisão D4 — provider único carrega o catálogo uma vez

`use-squad-catalog` (context provider no wrapper da feature) faz `listExperts` + `listSquads`
no mount e memoiza. Componentes derivam experts por squad, lead, membros a partir desse estado
(hoje derivam do mock em memória — mesma forma, fonte trocada). `triage-agent`/`select-squad`
recebem `squads`/`triageScript` por parâmetro em vez de importar os mocks.

## Riscos / armadilhas (memória)

- Suíte `-m pg`: **nunca** 2 agentes rodando pg em paralelo; `AI_SQUAD_TEST_DB` para o banco de
  teste; cuidado com o secret→RDS vencer o `AI_SQUAD_TEST_DB` (rodar com `AWS_SECRET_ARN=` vazio).
- Índices nomeados `ix_{_SCHEMA}_{tabela}_{coluna}` (schema vem de `DB_SCHEMA`, default `crew`).
- `alembic upgrade head` roda **fora** do boot (`scripts/migrate.sh`/entrypoint) — o boot não cria schema.
- Front consome **só via gateway** (Bearer); `TIMEOUTS.SQUAD` = 120s; nunca chamar o serviço direto.
