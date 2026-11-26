# api-ai-squad-v4 — carga da página `/canvas/library/sessions` em rotas `/squad/v1`

## Contexto

Ao abrir `http://localhost:5173/canvas/library/sessions`, o front (`LibraryView`) dispara 5
leituras contra o `api-ai-squad` (legado, porta 5802). Com o `pnpm dev` subindo o v4 na 5803
no lugar do legado, o gateway repassa `/squad/*` **sem reescrever o prefixo** — e o v4 não tem
nenhuma dessas rotas (`grep -rn "/squad/catalog\|/squad/sessions" app` → vazio) → 404 em tudo.

O v4 ganha rotas **novas no padrão `/squad/v1/*`** — o mesmo das demais rotas que ele já
serve ao front (`/squad/v1/{agents,squads,methods,dossiers,participants}`) —, montadas na raiz
como a camada compat (o gateway encaminha `/squad/*` íntegro, `api-gateway/src/app.ts:225`).
O **corpo** de cada resposta continua o do legado (o front já sabe lê-lo); **só o caminho
muda**, então o front troca 5 constantes de path (T9). O gateway não muda.

Decisões do usuário (08/10/2026):

- **D-1 Fonte = `ai_crew` + `orch_run`** (nativo do v4). Nada lê o schema `crew` do legado.
- **D-3 Caminhos = `/squad/v1/...`** (singular, como as demais rotas v1). Sem `/squad/catalog/*` nem
  `/squad/sessions` no v4. `experts` passa a se chamar `agents` (vocabulário do v4).
- **D-2 Escopo = acervo compartilhado + tenant.** Catálogo: itens com `tenant_id IS NULL`
  (acervo MJV) + itens do tenant do chamador; a cópia do tenant vence no `slug`. Sessões: só
  do tenant. (O legado devolvia o catálogo igual para todos — essa paridade é abandonada de
  propósito.)

---

## 1. O que o legado faz hoje (grep)

Todas montadas sob `API_PREFIX="/squad"` em `apps/api-ai-squad/src/main.py:149-151`.

| # | Front (quem chama) | Rota legada | Handler → leitura |
|---|---|---|---|
| 1 | `use-squad-catalog.tsx:36` (`useFetch`) | `GET /squad/catalog/experts` | `routes/catalog.py:31` → `store_catalog.list_experts()` (`store_catalog.py:86`) |
| 2 | `use-squad-catalog.tsx:37` | `GET /squad/catalog/squads?status=all` | `routes/catalog.py:65` → `store_catalog.list_squads(status)` (`:149`) |
| 3 | `SquadSessionsActivity.tsx:432` → `listSquadSessions` (`squad-engine.ts:1042`, manda `x-customer-id`) | `GET /squad/sessions` | `routes/sessions.py:415` → `store.list_sessions(tenant_id)` (`store.py:454`) |
| 4 | `use-library-profiles.ts:21` | `GET /squad/catalog/profiles` | `routes/catalog.py:48` → `catalog_profiles.list_profiles()` (`catalog_profiles.py:166`) |
| 5 | `use-squad-catalog.tsx:38` | `GET /squad/catalog/suggestion` | `routes/catalog.py:107` → `store_catalog.get_active_suggestion()` (`:188`) |

> No Estúdio (`isStudioPath`) o `useSquadCatalog` passa `null` ao `useFetch` e não chama 1/2/5.
> Na mesma carga o hook também chama `GET /squad/catalog/triage-script` — **fora do escopo**
> (ver §6).

### 1.1 `GET /squad/catalog/experts`
- Sem auth, sem tenant. `_guard` (`routes/_guard.py`) converte `OperationalError`/`InterfaceError` em **503** `"catálogo indisponível (sem persistência)"`.
- `SELECT * FROM crew.experts WHERE deleted=0 ORDER BY ordinal` + `SELECT * FROM crew.expert_skills ORDER BY ordinal` (todas), agrupadas em memória por `expert_id`.
- Item (`_expert_dict`, `store_catalog.py:57`) — camelCase, **opcionais omitidos quando nulos**:
  ```json
  {"id","name","role","description","traits":[],"sexo","idade","tone",
   "skills":[{"id","name","description","icon","files":[],"folders":[],"airaNative?":true}],
   "kind?","group?","recipeRole?","archetype?","avatarUrl?","knowledgeIds?":[]}
  ```

### 1.2 `GET /squad/catalog/squads?status=live|preview|all` (default `live`)
- Sem auth, sem tenant, `_guard` → 503.
- `crew.squads WHERE deleted=0 [AND status=:s se != all] ORDER BY ordinal` + todos os `crew.squad_members ORDER BY ordinal`, agrupados por `squad_id`.
- Item (`_squad_dict`, `:126`):
  ```json
  {"id","name","mission","status":"live|preview","leadId","leadTitle","keywords":[],
   "members":[{"expertId","skillIds":[]}],
   "category?","knowledgeIds?":[],"engineSlug?"}
  ```

### 1.3 `GET /squad/sessions`
- Tenant via `Depends(get_resolved_tenant_id)` (`tenant.py:242` → `_resolve_tenant_id:136`):
  sem `x-user-sub` → 401; MJV com `x-customer-id` (admin: livre; member: precisa atribuição, senão 403); MJV sem header → `customer_default_mjv`; resto → `x-tenant-id` (ausente/bypass → 401); banco fora → 503.
- `SELECT id, squad, squad_slug, recipe, challenge, status, created FROM crew.sessions WHERE tenant_id=:t ORDER BY created DESC` — **lista nua, sem paginação**; `tenant_id` não sai.
- Item: `{"id","squad"(nome de exibição),"squad_slug"(identificador; "" se nulo),"recipe","challenge","status","created"}`.
- `status` do front (`squad-engine.ts:925`): `"running" | "awaiting" | "done" | "error" | "interrupted"`.

### 1.4 `GET /squad/catalog/profiles`
- Sem auth, sem tenant, `_guard` → 503.
- Agentes do corpus (`corpus_source.list_agent_profiles()`; `files` ou `crew_agents`) mesclados com a "vitrine" (`store_catalog.list_experts()`, casando por slug; não consultada em modo `files`).
- `_to_expert_dict` (`catalog_profiles.py:125`) — mesmo shape `Expert` de 1.1, com fallbacks determinísticos:
  - `role` = vitrine, senão `_ROTULO_ARQUETIPO[archetype]` (`expert→Especialista`, `thinking-lens→Lente de pensamento`, `stakeholder→Stakeholder`, `evaluator→Avaliador`, `synthesizer→Sintetizador`; arquétipo desconhecido → `expert` + warning);
  - `kind` = `"stakeholder"` se archetype stakeholder, senão `"expert"`;
  - `sexo` = vitrine, senão `hash_slug(slug) % 2 == 0 ? "Feminino" : "Masculino"`; `idade` = vitrine ou `35`; `tone` = vitrine ou `TONES[hash_slug % 6]` (`TONES = blue, violet, teal, amber, indigo, rose`);
  - `hash_slug`: `h = (h*31 + ord(ch)) & 0xFFFFFFFF` por caractere (mesma técnica de `LibraryView.tsx`);
  - `skills` = métodos do agente: `{id: m.slug, name: m.name, description: m.purpose, icon: method_icon(m.slug), files: [], folders: []}`; `method_icon` usa `METHOD_ICONS` (`catalog_profiles.py`), slug sem ícone → `_ICONE_PADRAO` + warning.
- ⚠ `tests/test_nao_vaza_llm.py`: `model` e `persona` do agente **nunca** saem.

### 1.5 `GET /squad/catalog/suggestion`
- Sem auth, sem tenant, `_guard` → 503.
- Primeira linha de `crew.squad_suggestions WHERE active=1 ORDER BY id LIMIT 1` → `{"squadId","message"}`; nenhuma → **204** sem corpo.

---

## 2. Padrão de implementação do v4 (a seguir à risca)

Precedente direto: a fatia **participants** (`GET /squad/v1/participants`). Copie a forma dela.

| Camada | Precedente | Regra |
|---|---|---|
| Domínio | `app/modules/admin/domain/participants.py` | `@dataclass(frozen=True, slots=True)`, sem I/O. Regras de apresentação (fallbacks, rótulos, hash) moram aqui, testáveis sem banco. Erros de entrada = `app.shared.domain.errors.ValidationError` (422). |
| Porta outbound | `app/modules/admin/application/ports/participants.py` | `Protocol` com métodos `async`. Docstring diz exatamente o que o adapter devolve (versão corrente, precedência, o que NUNCA sai). |
| Porta inbound | `app/modules/admin/application/ports/inbound/participants.py` | `Protocol` com `async def execute(...)`. |
| Caso de uso | `app/modules/admin/application/use_cases/participants.py` | Classe `XxxUseCase(*, reader=...)`; loga **contagens**, nunca nomes (`logger.info("...", extra={...})`). |
| Adapter | `app/modules/admin/infrastructure/persistence/participants.py` (`SqlAlchemyParticipantReader`) | SQLAlchemy Core sobre as `Table` de `admin/infrastructure/persistence/tables.py` (schema `ai_crew`). Versão corrente = ponteiro publicado, senão maior `version`; identidade arquivada (`archived_at IS NOT NULL`) fora; precedência de tenant com `DISTINCT ON (slug)` resolvida em SQL. Colunas de badge (`avatar_url`, `group_label`, `traits`) só se o banco as tiver (`AiCrewFeatures`, MAP-5). |
| Wiring | `app/bootstrap/container.py` (`:234`, `:735`) | Adapter construído no composition root; use case exposto num atributo do container e na `AdminApi` (`admin/interfaces/http/dependencies.py`). |
| Rota compat | `app/modules/admin/interfaces/http/compat/participants_router.py` | `APIRouter(tags=["compat-..."])`, `PATH` constante com o caminho `/squad/v1/...` completo (§3), schemas Pydantic de saída locais, `principal: ReadPrincipal` (escopo `runs:read`), `JSONResponse(content=body.model_dump(mode="json"))`. Incluída em `compat/router.py`. |
| Tenant | `app/shared/application/auth.py:98` | `principal.tenant_id` já É o tenant efetivo: o `x-customer-id` só vale para papéis cross-tenant (`mjv-admin`). Não releia headers de tenant na rota. |
| Erros | `app/shared/interfaces/http/problems.py` | problem+json do v4 (`detail` string). Só `ServiceUnavailableError` vira 503 (`problems.py:44`); **não existe** tradução genérica de `DBAPIError` — o adapter de participants só traduz SQLSTATE de objeto ausente (`participants.py:146`). Não inventar tradução nova nesta feature. |
| Testes | `tests/e2e/admin/test_participants.py`, `tests/integration/admin/test_reader.py`, `tests/unit/admin/`, `tests/fakes/admin_participants.py` | e2e sobre o `ai_crew` migrado + `Sql` seed (`tests/integration/admin/sql_seed.py`); fake da porta em `tests/fakes/` para os unitários. |

Gate (`apps/api-ai-squad-v4/Makefile`): `make lint` (ruff check + format --check + `lint-imports`),
`make typecheck` (`mypy --strict app tests/fakes scripts`), e **só os testes novos/alterados**
(`uv run pytest <arquivos> -q`) — não rodar a suíte inteira.

---

## 3. Requisitos

Contrato comum (LIB-00):
- Caminho `/squad/v1/...` (D-3), montado na raiz via `compat_routers()` (o gateway não reescreve `/squad`). Não colide com `/squad/v1/{agents,squads,...}`: `catalog` e `sessions` não são entidades do CRUD v3.
- Auth: `ReadPrincipal` (`runs:read`). ⚠ Diverge do legado (catálogo era público) — o front já manda o token nessas chamadas.
- Resposta = **lista nua** (sem `{items, next_cursor}`), no shape exato do legado (camelCase no catálogo, snake_case nas sessões). Opcionais **omitidos** quando nulos/vazios, nunca `null`.
- Escopo de catálogo (D-2): `LibraryScope`-like = `tenant_id IS NULL` ∪ `tenant_id = principal.tenant_id`; cópia do tenant vence no `slug` (`DISTINCT ON (slug)` ordenando tenant primeiro). Identidades arquivadas fora.
- Nunca serializar `expert_version.model`, `expert_version.persona`, `squad_version.context`/`posture`/`quality_gate_*` (texto que vira prompt — regra `feedback_nunca_expor_llm_ao_cliente`).

| ID | Rota | Fonte v4 | Resposta |
|---|---|---|---|
| LIB-01 | `GET /squad/v1/catalog/agents` (era `/squad/catalog/experts`) | `ai_crew.expert` + versão corrente em `expert_version` + `expert_method`→`method`/`method_version` | `Expert[]` (§4.1) |
| LIB-02 | `GET /squad/v1/catalog/squads` (só publicados; sem parâmetro `status`) | `ai_crew.squad` + `squad_version` + `squad_expert` + `squad_role` + `squad_method` | `ExpertSquad[]` (§4.2) |
| LIB-03 | `GET /squad/v1/session` (era `/squad/sessions`) | `ai_crew.orch_run` (+ `squad`, `squad_version` da versão executada) | `SquadSessionSummary[]` (§4.3) |
| LIB-04 | `GET /squad/v1/catalog/profiles` | mesma leitura de LIB-01 | `Expert[]` (§4.1) — **mesmo caso de uso** |
| LIB-05 | `GET /squad/v1/catalog/suggestion` | nenhuma (não há tabela de sugestão em `ai_crew` nem `orch_*`) | **204** sempre (§4.4) |

### Critérios de aceite

**LIB-01 / LIB-04 — agents e perfis**
1. WHEN o chamador autenticado pede a lista THEN o sistema SHALL devolver um item por slug visível no escopo, na versão corrente, ordenado por `lower(name)`, `slug`.
2. WHEN o tenant tem cópia de um slug do acervo compartilhado THEN SHALL sair só a cópia do tenant.
3. WHEN a identidade está arquivada THEN SHALL não sair.
4. WHEN o banco não tem as colunas de badge (MAP-5) THEN `avatarUrl`/`group` SHALL ser omitidos e `traits` SHALL ser `[]` — sem erro.
5. WHEN o archetype não está em `ROLE_LABELS` THEN SHALL tratar como `expert` e logar warning com o slug.
6. WHEN qualquer item é serializado THEN `model`/`persona` SHALL não aparecer (teste explícito).
7. `/catalog/profiles` e `/catalog/agents` SHALL devolver o mesmo corpo para o mesmo chamador.

**LIB-02 — squads**
1. SHALL devolver só squads com `published_version_id` não nulo, usando a versão publicada; rascunhos (do acervo ou do tenant) nunca saem.
2. A precedência de tenant (cópia do tenant vence por slug) SHALL ser aplicada DEPOIS do filtro de publicados: rascunho do tenant não esconde o publicado compartilhado de mesmo slug; cópia publicada do tenant vence.
3. Não há parâmetro `status`: um `?status=...` enviado pelo cliente SHALL ser ignorado (200, mesmo corpo).
5. Precedência de tenant e arquivamento como em LIB-01.

**LIB-03 — sessões**
1. WHEN o chamador lista THEN SHALL devolver todos os runs com `orch_run.tenant_id = principal.tenant_id`, `created_at DESC`, sem paginação.
2. WHEN `mjv-admin` manda `x-customer-id` THEN SHALL listar os runs daquele customer (já resolvido no `Principal`).
3. WHEN outro tenant tem runs THEN eles SHALL nunca aparecer (teste com 2 tenants).
4. `tenant_id`, `input` bruto, `limits`, `usage` SHALL não sair.

**LIB-05 — sugestão**
1. WHEN chamado por usuário autenticado THEN SHALL responder **204** sem corpo (o front já trata 204 como "sem sugestão").

**Comuns**
1. WHEN sem `Authorization` válido THEN 401; sem `runs:read` THEN 403 (comportamento do `ReadPrincipal`).
2. WHEN o banco está fora THEN SHALL seguir o tratamento padrão do v4 (sem tradução nova). ⚠ Diverge do 503 do `_guard` legado — aceito.

---

## 4. Mapeamento de campos (design)

### 4.0 `catalog/agents` × o `/squad/v1/agents` que já existe

Verificado no código: **mesma fonte, endpoints diferentes** — não reaproveitar a rota, reaproveitar a query.

| | `GET /squad/v1/agents` (existe, COMPAT-01) | `GET /squad/v1/catalog/agents` (LIB-01) |
|---|---|---|
| Rota | `compat/v3_router.py:166,386` → `translate.list_all` → `ListEntities` → `reader.list_page` (`persistence/reader.py:63`) | nova |
| Fonte | `ai_crew.expert` × versão corrente (`common.current_version_id`) | **a mesma** |
| Arquivados | fora (`common.active_in_library`) | fora (mesma regra) |
| Escopo | **só UMA biblioteca**: `LibraryScope.shared()` fixo — ignora tenant | compartilhado **∪** tenant, tenant vence no slug (D-2) |
| Auth | `MjvAdmin` (403 para quem não é `mjv-admin`) | `ReadPrincipal` (qualquer usuário com `runs:read`) |
| Ordem | `slug` | `lower(name)`, `slug` |
| Paginação | lista nua (itera todas as páginas) | lista nua (uma query) |
| Item | `AgentSummaryOut`: `slug, name, description, version, status, updated_at, archetype, avatar_url, group, traits` | `Expert` do front (§4.1): + `id`, `role`, `kind`, `skills[]`, `sexo/idade/tone`, camelCase, sem `version/status/updated_at` |

Consequências:
- Para um chamador `mjv-admin` sem cliente, o **conjunto de slugs** das duas é o mesmo (acervo compartilhado). Com cliente/tenant, `catalog/agents` traz também os agentes do tenant.
- O adapter de T3 **deve** importar `current_version_id`, `active_in_library`/`in_library` e `AiCrewFeatures` de `admin/infrastructure/persistence/common.py` — não reescrever "versão corrente" nem "arquivado".
- Teste de regressão em T4: para `mjv-admin` sem `x-customer-id`, `{a.slug for a in /squad/v1/agents} == {a.id for a in /squad/v1/catalog/agents}`.

### 4.1 `Expert` (LIB-01/LIB-04) ← `expert` + versão corrente

| Campo | Origem | Regra |
|---|---|---|
| `id` | `expert.slug` | |
| `name` | `expert_version.name` | |
| `role` | — | `ROLE_LABELS[archetype]` (porte de `_ROTULO_ARQUETIPO`) |
| `description` | `expert_version.description` | `""` se nulo (campo obrigatório no front) |
| `traits` | `expert_version.traits` (badge) | `[]` se coluna ausente/nula |
| `kind` | `archetype` | `"stakeholder"` se `== "stakeholder"`, senão `"expert"` (reusar `STAKEHOLDER_ARCHETYPE` de `domain/participants.py`) |
| `archetype` | `expert_version.archetype` | normalizado como em AC-5 |
| `group` | `expert_version.group_label` (badge) | omitido se nulo |
| `avatarUrl` | `expert_version.avatar_url` (badge) | omitido se nulo |
| `sexo` / `idade` / `tone` | — | fallback determinístico do legado: `hash_slug`, `35`, `TONES[h % 6]` |
| `skills[]` | `expert_method` (por `expert_version_id`, `ORDER BY ordinal`) → `method.slug` + versão corrente de `method_version` | `{id: method.slug, name: method_version.name, description: expert_method.purpose or method_version.description or "", icon: method_icon(slug), files: [], folders: []}` |
| `recipeRole`, `knowledgeIds` | — | omitidos (sem fonte em `ai_crew`) |

Portar para o domínio do v4 (sem importar do legado): `ROLE_LABELS`, `TONES`, `hash_slug`,
`METHOD_ICONS` + ícone padrão (copiar o dicionário de `apps/api-ai-squad/src/catalog_profiles.py`).

### 4.2 `ExpertSquad` (LIB-02) ← `squad` + versão escolhida

| Campo | Origem | Regra |
|---|---|---|
| `id` | `squad.slug` | |
| `name` | `squad_version.name` | |
| `mission` | `squad_version.description` | `""` se nulo |
| `status` | `squad.published_version_id` | sempre `"live"` (só publicados saem) |
| `leadId` | `squad_expert` cujo `role_id` pertence a um `squad_role` de archetype orquestrador/lead | **[VERIFICAR]** qual `archetype`/`role_id` marca o lead no `ai_crew` (olhar `scripts/` de carga e `crew_data/squads/*.yaml`); sem lead → `""` |
| `leadTitle` | `squad_version.orchestrator_title` | `""` se nulo |
| `keywords` | — | `[]` (sem fonte) |
| `members[]` | `squad_expert` `ORDER BY ordinal` → `expert.slug` | `{expertId: slug, skillIds: [slugs dos métodos do expert (versão corrente) que também estão em squad_method desta squad_version]}`; interseção vazia → todos os métodos do expert |
| `engineSlug` | `squad.slug` | sempre presente (o motor do v4 roda por `workflow_key = squad.slug`) |
| `category`, `knowledgeIds` | — | omitidos |

### 4.3 `SquadSessionSummary` (LIB-03) ← `orch_run`

| Campo | Origem | Regra |
|---|---|---|
| `id` | `orch_run.id` | UUID como string |
| `squad` | `squad_version.name` da `orch_run.squad_version_id` | nome da versão que rodou |
| `squad_slug` | `orch_run.workflow_key` | (= `squad.slug`, ver `workflow_projection.py:221`) |
| `recipe` | `squad_version.backbone` | **[VERIFICAR]** se `backbone` é a receita; `""` se nulo |
| `challenge` | `orch_run.input` | **[VERIFICAR]** `input` é JSON livre (`StartRunCommand.input`) — regra proposta: `input["challenge"]`, senão primeiro valor `str` não vazio, senão `""` |
| `status` | `orch_run.status` | `QUEUED`/`RUNNING`→`running`, `WAITING_HUMAN`→`awaiting`, `COMPLETED`→`done`, `FAILED`→`error`, `CANCELLED`→`interrupted` |
| `created` | `orch_run.created_at` | ISO-8601 |

Onde vive: módulo **orchestration** (os runs são dele). Nova porta de leitura de resumo (o
`ListRunsUseCase` atual pagina e não traz o nome da squad) — não alterar `GET /api/v1/runs`.

### 4.4 Sugestão (LIB-05)
Sem fonte no v4. A rota existe só para não dar 404 e responde 204. Persistir sugestões
(tabela `orch_*`) é feature futura — §6.

### 4.5 Arquivos novos/alterados

```
app/modules/admin/domain/catalog.py                         # ExpertCard, SquadCard, ROLE_LABELS, TONES, hash_slug, METHOD_ICONS, regras de 4.1/4.2
app/modules/admin/application/ports/catalog.py              # CatalogCardReader (Protocol): experts(scope), squads(scope)
app/modules/admin/application/ports/inbound/catalog.py      # ListCatalogExperts, ListCatalogSquads
app/modules/admin/application/use_cases/catalog.py          # use cases (log de contagens)
app/modules/admin/infrastructure/persistence/catalog.py     # SqlAlchemyCatalogCardReader (reusa tables.py, AiCrewFeatures)
app/modules/admin/interfaces/http/compat/catalog_router.py  # LIB-01/02/04/05 — PREFIX = "/squad/v1/catalog"
app/modules/admin/interfaces/http/compat/router.py          # include_router(catalog_router)
app/modules/admin/interfaces/http/dependencies.py           # AdminApi ganha list_catalog_experts/list_catalog_squads

app/modules/orchestration/domain/session_summary.py         # SessionSummary + map de status + regra do challenge
app/modules/orchestration/application/ports/...             # SessionSummaryReader (Protocol): for_tenant(tenant_id)
app/modules/orchestration/application/use_cases/run_queries.py  # ListSessionSummariesUseCase (require_scope RUNS_READ)
app/modules/orchestration/infrastructure/persistence/repositories.py  # adapter (JOIN orch_run × squad_version)
app/modules/orchestration/interfaces/http/compat_sessions_router.py   # LIB-03, PATH="/squad/v1/session"
app/main.py                                                 # compat_routers() (:65) passa a devolver também o router de sessões (raiz, include_in_schema=False)
app/bootstrap/container.py                                  # wiring dos 3 use cases
```

Front (T9):
```
apps/web/src/features/aira-squad/lib/use-squad-catalog.tsx:36-38   # EXPERTS_PATH → /squad/v1/catalog/agents, SQUADS_PATH, SUGGESTION_PATH
apps/web/src/features/aira-squad/lib/use-library-profiles.ts:21     # PROFILES_PATH → /squad/v1/catalog/profiles
apps/web/src/features/aira-squad/lib/squad-engine.ts:1046           # listSquadSessions → /squad/v1/session
```
Aba Squads (`/canvas/library/squads`): passa a listar TODAS as squads de
`/squad/v1/catalog/squads` (só publicadas), via `lib/catalog-library-squads.ts`
(`useCatalogLibrarySquads`, mesmo contrato `LibrarySquads`, lê do `SquadCatalogProvider` —
sem requisição nova). Substitui o JSON do protótipo (`useJsonLibrarySquads`).

Só a LISTA de sessões muda; `/squad/sessions/{id}` (get/patch/delete/approve/chat) segue no legado — fora do escopo.

`lint-imports` (`pyproject.toml`): camadas `interfaces | infrastructure` → `application` → `domain`
por módulo, e `domain`/`application` **proibidos** de importar `fastapi`, `sqlalchemy`, `pydantic`
etc. Logo: regras de 4.1–4.3 em `domain` puro; SQL só no adapter; Pydantic só no router. O
compat de sessões fica em `orchestration` (dono dos runs), não em `admin`.

---

## 5. Casos de borda

- Escopo sem nenhum item → `[]` (200), nunca 404.
- `expert_method` aponta para método arquivado → skill omitida.
- `squad_expert` aponta para expert arquivado ou fora do escopo → membro omitido (log warning com slugs).
- Run cuja `squad_version` foi removida não existe (FK `RESTRICT`); squad arquivada → run aparece com o nome da versão que rodou.
- Slug de squad nos dois escopos: só cópias publicadas concorrem (filtro de publicados ANTES da precedência); se as duas são publicadas, vale a do tenant; se a do tenant é rascunho, sai a compartilhada.

## 6. Fora do escopo

| Item | Motivo |
|---|---|
| `GET /squad/catalog/triage-script` (seria `/squad/v1/catalog/triage-script`) | Chamado na mesma carga, mas não pedido; sem fonte no `ai_crew`. Próxima spec (ou 200 com `{analysis:[],match:[],finalize:[],checkpoint:""}`). |
| `GET /squad/catalog/library-squads` | A aba Squads lê o mock `squad-screen-data.json` (`useJsonLibrarySquads`), sem requisição. |
| Persistir sugestões | Exige tabela `orch_*` nova + migration; LIB-05 fica em 204. |
| `GET/PATCH/DELETE /squad/sessions/{id}` e demais ações do card | Só a listagem faz parte da carga. |
| Atribuição de `mjv-member` a customer (403 do legado) | O v4 só honra `x-customer-id` para papéis cross-tenant (`auth.py:100`); manter. |

## 7. Aceite

- e2e em `tests/e2e/admin/test_library_catalog.py` (LIB-01/02/04/05, + regressão `agents` × `catalog/agents` de §4.0) e `tests/e2e/test_library_sessions.py` (LIB-03), no padrão de `test_participants.py`: 2 tenants + acervo compartilhado, precedência de slug, arquivados, só publicados em squads (`?status=` ignorado), 401/403, ausência de `model`/`persona`/`tenant_id` no corpo.
- Unitários do domínio (fallbacks, `hash_slug` igual ao legado para 3 slugs conhecidos, map de status, regra do `challenge`).
- Gate verde: `make lint`, `make typecheck`, testes novos.
- Com o v4 na 5803 e o front em `/canvas/library/sessions`: as 5 requisições `/squad/v1/...` respondem 200/204 e a tela carrega cards de sessões, experts, squads e perfis.

## Rastreabilidade

| Requisito | Tarefa | Status |
|---|---|---|
| LIB-01, LIB-04 | T1–T4 (`a98b210c`, `70cc0fcb`, `934fd81e`, `e05ed872`) | ✅ |
| LIB-02 | T1–T4 + fix `67869a4d` | ✅ |
| LIB-03 | T5–T7 (`a2e79b00`, `be525975`, `65c95469`) | ✅ |
| LIB-05 | T4 | ✅ |
| §4.5 front | T9 | ✅ na árvore de trabalho, **não commitado** (aguarda OK) |
| §7 | T8 | ⏳ curl nas 5 rotas OK; conferência na tela pendente (extensão do Chrome desconectada) |

## Desvios registrados na execução (SPEC_DEVIATION)

- **`leadId` = `""` sempre.** No `ai_crew`, `squad_role.archetype` só tem expert/thinking-lens/synthesizer/stakeholder/evaluator; o orquestrador é o próprio motor (só existe `orchestrator_title` → `leadTitle`). O legado inventava `orch:<slug>`/`"facilitador"`.
- **`skillIds` = todos os métodos do membro.** `squad_method` só aceita `link_kind = 'quality_gate_rubric'` (`ck_squad_method_link_kind`); a interseção de §4.2 reduzia o dono da rubrica a 1 skill. Corrigido em `67869a4d`.
- **`recipe` = `squad_version.recipe_origin`** (não `backbone`, que é descrição do método). É onde o slug da receita foi parar na absorção (`api-ai-squad/src/ai_crew/absorb.py:74`).
- **`challenge`**: regra proposta implementada (`input["challenge"]`, senão 1º texto não vazio na ordem de chaves do `jsonb`, senão `""`). Nada que inicia runs do v4 fixa a chave ainda — **[VERIFICAR]** quando o front passar a criar runs no v4.
- Porta do catálogo devolve linhas cruas (`ExpertRow`/`SquadRow`) e o caso de uso monta os cards — padrão de participants.
- Ordem de squads: `lower(name)`, `slug`.


> **Renomeado em 09/10/2026:** `GET /squad/v1/sessions` → `GET /squad/v1/session` (mesmo prefixo da criação e da triagem). O caminho antigo responde 404.
