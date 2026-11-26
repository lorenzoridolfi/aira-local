# Tarefas — api-ai-squad-v4-library-sessions

Spec: `spec.md` (mesma pasta). Leia §2 (padrão do v4) e §4 (mapeamento) antes de qualquer tarefa.
Diretório de trabalho: `apps/api-ai-squad-v4`. Node 24.15 se precisar do front; Python via `uv`.

Regras para quem executa:
- Uma tarefa = um commit (`feat(api-ai-squad-v4): ...`; T9 = `feat(aira-squad): ...`). Não toque no gateway. Front só em T9.
- Caminhos novos SEMPRE em `/squad/v1/...` (D-3 da spec): `/squad/v1/catalog/{agents,squads,profiles,suggestion}` e `/squad/v1/sessions`.
- Rode **só** os testes da tarefa (`uv run pytest <arquivos> -q`) + `make lint` + `make typecheck`. Nada de suíte inteira.
- Banco sempre por `DATABASE_URL` (raiz do repo); nunca constante fixa.
- Itens **[VERIFICAR]** da spec: confirme no código/dados antes de implementar; se não der para confirmar, implemente a regra proposta e marque `SPEC_DEVIATION` no relatório.
- Não serialize `model`, `persona`, `context`, `posture`, `quality_gate_*`, `tenant_id`, `input`, `limits`, `usage`.

Paralelismo: `[P]` = pode rodar em paralelo com as outras `[P]` da mesma onda.

```
Onda 1:  T1 [P]            T5 [P]
Onda 2:  T2 → T3 → T4      T6 → T7
Onda 3:  T9 (front)
Onda 4:  T8
```

---

## T1 [P] — Domínio do catálogo (LIB-01/02/04)

- **What:** dataclasses `ExpertCard`, `SkillCard`, `SquadCard`, `SquadMemberCard` (frozen, slots) e funções puras: `role_label(archetype)`, `normalize_archetype`, `agent_kind`, `hash_slug`, `fallback_sexo/idade/tone`, `method_icon(slug)`, `squad_status(published_version_id)`, `member_skill_ids(expert_methods, squad_methods)`.
- **Where:** `app/modules/admin/domain/catalog.py` (novo).
- **Reuses:** `STAKEHOLDER_ARCHETYPE` de `domain/participants.py`; constantes portadas de `apps/api-ai-squad/src/catalog_profiles.py` (`_ROTULO_ARQUETIPO`, `TONES`, `hash_slug`, `METHOD_ICONS`, `_ICONE_PADRAO`) — **copiar**, não importar.
- **Done when:** sem import de `fastapi`/`sqlalchemy`/`pydantic`; `hash_slug` dá o mesmo valor do legado para 3 slugs.
- **Tests:** `tests/unit/admin/test_catalog_domain.py` — rótulos, archetype desconhecido → `expert`, fallbacks determinísticos, ícone padrão, map live/preview, interseção de skills (vazia → todas).
- **Gate:** `make lint`, `make typecheck`, `uv run pytest tests/unit/admin/test_catalog_domain.py -q`.

## T2 — Portas + casos de uso do catálogo

- **What:** porta outbound `CatalogCardReader` (`experts(tenant_id) -> Sequence[ExpertCard]`, `squads(tenant_id, status) -> Sequence[SquadCard]`); portas inbound `ListCatalogExperts`, `ListCatalogSquads`; use cases `ListCatalogExpertsUseCase`, `ListCatalogSquadsUseCase` (`principal.require_scope("runs:read")`, log de contagens sem nomes).
- **Where:** `app/modules/admin/application/ports/catalog.py`, `.../ports/inbound/catalog.py`, `.../use_cases/catalog.py`.
- **Depends on:** T1.
- **Reuses:** forma de `use_cases/participants.py`; `Principal` de `app/shared/application/principal.py`.
- **Done when:** docstring da porta diz o escopo (compartilhado + tenant, tenant vence no slug, arquivados fora) e o que nunca sai.
- **Tests:** fake `tests/fakes/catalog_cards.py` + `tests/unit/admin/test_catalog_use_cases.py` (escopo `runs:read` exigido, repasse do `tenant_id` e do `status`).
- **Gate:** lint, typecheck, os dois arquivos de teste.

## T3 — Adapter SQL do catálogo

- **What:** `SqlAlchemyCatalogCardReader` sobre `ai_crew`.
  - Experts: identidade não arquivada, escopo `tenant_id IS NULL OR tenant_id = :t`, `DISTINCT ON (slug)` com o tenant primeiro, versão corrente (publicada, senão maior `version`), skills via `expert_method` (ordinal) → `method` não arquivado → versão corrente de `method_version`. Colunas de badge só se `AiCrewFeatures` disser que existem.
  - Squads: mesma precedência; `live` = `published_version_id` não nulo (usa a publicada), `preview` = nulo (usa a maior); filtro de `status` **depois** da precedência; membros via `squad_expert` (ordinal) com experts visíveis no escopo; `squad_method` da versão para `skillIds`; lead conforme [VERIFICAR] da spec §4.2.
  - Sem N+1: no máximo uma consulta por tabela-filha, agrupando em memória (como o legado).
- **Where:** `app/modules/admin/infrastructure/persistence/catalog.py`.
- **Depends on:** T2.
- **Reuses (obrigatório):** `current_version_id`, `in_library`/`active_in_library` e `AiCrewFeatures` de `persistence/common.py` — as mesmas regras de "versão corrente" e "arquivado" do `/squad/v1/agents` (spec §4.0); não reescrever. Também `tables.py` (`expert`, `expert_version`, `expert_method`, `method`, `method_version`, `squad`, `squad_version`, `squad_expert`, `squad_role`, `squad_method`); `AiCrewFeatures`; técnica de `DISTINCT ON` de `persistence/participants.py`.
- **Done when:** passa no teste de contrato.
- **Tests:** `tests/integration/admin/test_catalog_reader.py` com `Sql` (`sql_seed.py`): 2 tenants + compartilhado, cópia de tenant, arquivados, método arquivado, squad live/preview/all, banco sem colunas de badge.
- **Gate:** lint, typecheck, o arquivo de integração.

## T4 — Rotas compat do catálogo + wiring (LIB-01/02/04/05)

- **What:** `catalog_router.py` com `APIRouter(prefix="/squad/v1/catalog")`: `GET /agents`, `GET /profiles` (mesmo use case), `GET /squads?status=` (`Literal["live","preview","all"]`, default `live`), `GET /suggestion` (204 sempre). Schemas Pydantic locais em camelCase, opcionais omitidos (`model_dump(mode="json", exclude_none=True)` só nos campos opcionais — `description` vira `""`, nunca some).
- **Where:** `app/modules/admin/interfaces/http/compat/catalog_router.py` (novo); `compat/router.py` (include); `interfaces/http/dependencies.py` (`AdminApi` + 2 propriedades); `app/bootstrap/container.py` (construir o adapter perto de `:735` e expor os use cases perto de `:234`).
- **Depends on:** T3.
- **Reuses:** `participants_router.py` (estrutura, `ReadPrincipal`, `Admin`, `JSONResponse`).
- **Done when:** as 4 rotas ficam fora do OpenAPI (já vale para o compat) e respondem no shape da spec §4.1/§4.2.
- **Tests:** `tests/e2e/admin/test_library_catalog.py` — conjunto exato de chaves por item, ausência de `model`/`persona`, `/catalog/profiles == /catalog/agents`, regressão §4.0 (`mjv-admin` sem cliente: slugs de `/squad/v1/agents` == ids de `/squad/v1/catalog/agents`), rotas antigas `/squad/catalog/*` → 404 no v4, `status=x` → 422, sugestão 204, 401 sem token, 403 sem `runs:read`.
- **Gate:** lint, typecheck, o e2e.

## T5 [P] — Domínio do resumo de sessão (LIB-03)

- **What:** `SessionSummary` (frozen) + `legacy_status(RunStatus) -> str` + `challenge_from_input(input) -> str` (regra §4.3, marcar [VERIFICAR] no docstring).
- **Where:** `app/modules/orchestration/domain/session_summary.py`.
- **Reuses:** `RunStatus` de `domain/run.py`.
- **Tests:** `tests/unit/orchestration/test_session_summary.py` — os 6 status, `challenge` presente/ausente/não-string/vazio.
- **Gate:** lint, typecheck, o teste.

## T6 — Porta, caso de uso e adapter das sessões

- **What:** porta `SessionSummaryReader.for_tenant(tenant_id) -> Sequence[SessionSummary]`; `ListSessionSummariesUseCase` em `run_queries.py` (`require_scope(RUNS_READ)`, usa `principal.tenant_id`); adapter com `orch_run JOIN ai_crew.squad_version ON squad_version.id = orch_run.squad_version_id WHERE orch_run.tenant_id = :t ORDER BY orch_run.created_at DESC` (aproveita o índice `(tenant_id, created_at)`).
- **Where:** `app/modules/orchestration/application/ports/outbound/` (nova porta), `application/use_cases/run_queries.py`, `infrastructure/persistence/repositories.py` (ou arquivo novo ao lado).
- **Depends on:** T5.
- **Reuses:** `ListRunsUseCase` (forma); `RunModel` de `own_models.py`; `squad_version` de `ai_crew_models.py`.
- **Done when:** não altera `GET /api/v1/runs` nem o `ListRunsUseCase`.
- **Tests:** unit com fake + integração do adapter (2 tenants, ordem DESC, nome vem da versão executada).
- **Gate:** lint, typecheck, os testes.

## T7 — Rota compat `GET /squad/sessions` + wiring

- **What:** `compat_sessions_router.py` (`PATH = "/squad/v1/sessions"`, `ReadPrincipal`, lista nua snake_case); `app/main.py::compat_routers()` passa a incluí-lo; container expõe o use case na dependência `Orchestration`.
- **Where:** `app/modules/orchestration/interfaces/http/compat_sessions_router.py`, `app/main.py:65`, `app/bootstrap/container.py`, `orchestration/interfaces/http/dependencies.py`.
- **Depends on:** T6.
- **Tests:** `tests/e2e/test_library_sessions.py` — chaves exatas `{id,squad,squad_slug,recipe,challenge,status,created}`, isolamento entre tenants, `mjv-admin` + `x-customer-id`, 401/403.
- **Gate:** lint, typecheck, o e2e.

## T9 — Front aponta para as rotas `/squad/v1`

- **What:** trocar só as constantes/caminhos de LISTA; corpo e tipos não mudam.
  - `use-squad-catalog.tsx:36-38`: `EXPERTS_PATH = "/squad/v1/catalog/agents"`, `SQUADS_PATH = "/squad/v1/catalog/squads?status=all"`, `SUGGESTION_PATH = "/squad/v1/catalog/suggestion"` (`TRIAGE_SCRIPT_PATH` fica — fora do escopo).
  - `use-library-profiles.ts:21`: `PROFILES_PATH = "/squad/v1/catalog/profiles"`.
  - `squad-engine.ts:1046` (`listSquadSessions`): `/squad/v1/sessions`. Não mexer em `/squad/sessions/{id}`.
  - Outros chamadores dos caminhos antigos: `grep -rn "/squad/catalog/experts\|/squad/catalog/squads\|/squad/catalog/profiles\|/squad/catalog/suggestion\|squad/sessions\`" apps/web/src` — atualizar testes/mocks (MSW) que fixam esses paths.
- **Where:** `apps/web/src/features/aira-squad/lib/`.
- **Depends on:** T4, T7.
- **Reuses:** skill `aira-front` (fronteiras e portão de verificação manual do `apps/web`).
- **Tests:** só os testes do front que referenciam esses paths (`pnpm --filter web vitest run <arquivos>`), Node 24.15.
- **Gate:** typecheck do web + os testes tocados.

## T8 — Verificação na tela

- **What:** v4 na 5803 (`pnpm dev`), abrir `/canvas/library/sessions`, conferir na aba Network que as 5 requisições (`/squad/v1/catalog/agents`, `/squad/v1/catalog/squads?status=all`, `/squad/v1/sessions`, `/squad/v1/catalog/profiles`, `/squad/v1/catalog/suggestion`) dão 200/204 e que os cards renderizam.
- **Depends on:** T9.
- **Done when:** print/nota no relatório; `triage-script` continuará 404 (fora do escopo, §6) — registrar.
- **Atualizar:** tabela de rastreabilidade do `spec.md`.
