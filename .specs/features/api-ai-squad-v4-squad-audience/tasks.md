# Tasks — audiência do squad (N:N)

Gate de cada task: só os testes tocados (memória "rodar só o alterado"), com `DATABASE_URL`
da raiz. Sem `pnpm install` nem suíte inteira.

| ID | O quê | Onde | Depende | Pronto quando | Status |
|---|---|---|---|---|---|
| T1 | Migração `v4_0004_squad_audience`, `squad_tenant` em `OWN_TABLES`, `SquadTenantRow`, mirrors `tables.py`/`ai_crew_models.py` sem `squad.tenant_id`, `tests/fixtures/ai_crew_schema.sql` regenerado (ou editado à mão de forma equivalente) | `migrations/versions`, `own_tables.py`, `own_models.py`/`ai_crew_models.py`, `tables.py`, fixture | — | `test_migrations.py` cobre upgrade (colisão renomeada, associação, coluna removida, `uq_squad_slug`) e downgrade | ✅ |
| T2 | `Principal.unscoped` + authenticator | `shared/application/principal.py`, `shared/application/auth.py` | — | unit do auth: mjv-admin sem header → `True`; com header ou cliente → `False` | ✅ |
| T3 | Admin: squad sem escopo de biblioteca (`common.py`, `identities`, `reader`, `workflow_versions`, `references` shared, `create` + N:N) | `admin/infrastructure/persistence/*` | T1 | integração do admin verde nos arquivos tocados (AUD-12) | ✅ |
| T4 | Audiência: domínio, port, adapter SQL, 3 casos de uso, router `/squad/catalog/*`, wiring no container | `admin/domain/audience.py`, `admin/application/*`, `persistence/audience.py`, `compat/audience_router.py`, `bootstrap/container.py` | T1, T2, T3 | unit dos casos de uso + e2e `test_squad_audience.py` (AUD-05..07) | ✅ |
| T5 | Catálogo filtra pela audiência (AUD-08) | `persistence/catalog.py`, `use_cases/catalog.py` | T1, T2 | `test_catalog_reader.py` + `test_library_catalog.py` | ✅ |
| T6 | Orquestração: `visible_to` de squad = ativo; triagem pela audiência; gate 403 no `start_run`; `session_catalog`/`deliverable_catalog` | `orchestration/*` | T1, T2 | `test_triage_candidates.py`, `test_start_run.py`, `test_projection.py`, e2e `test_session_run.py`/`test_session_triage.py` (AUD-09..11) | ✅ |
| T7 | Ajustar seeders/fakes/testes que semeiam squad com tenant (`tenant=` → associação) | `tests/**` | T3–T6 | os arquivos listados na investigação passam | ✅ |
| T8 | Front: ler o mapa (MJV) e atualizar após `PUT` | `apps/web/src/features/aira-squad/lib/use-squad-audience.ts` (+ teste) | T4 | `use-squad-audience.test.ts` verde; tsc do arquivo | ✅ |
| T9 | Migração no banco local + teste manual do PUT pelo gateway (`localhost:3000`) | — | T1–T8 | `PUT …/opportunity-committee/audience` → 200 | ☐ |

## Desvios registrados na execução (15/10)

- `SquadAudienceRepository` é um port à parte, com transação própria por chamada (fora da UoW do admin); o `replace` trava a linha do squad com `FOR UPDATE`.
- O gate do `start_run` responde 404 (e não 403) para um squad que ainda não foi publicado.
- O `LocalAuthenticator` (`AUTH_ENABLED=false`) monta o principal com `unscoped=True`.
- `tests/fixtures/ai_crew_schema.sql` continua pré-migração; as fixtures rodam `alembic upgrade head` em cima dele.
- `tests/integration/worker`: 5 falhas que já existiam (iguais no HEAD sem a mudança).
