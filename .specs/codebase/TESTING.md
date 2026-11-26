# Testing

> Contagens de `api-app`, `api-auth` e `web` remedidas em **2026-08-12**. Antes disso o documento
> registrava números de meses atrás (web em 136/788 quando o real era 250/2851) e apontava o Jest
> como runner do `api-app`, que já não é verdade. Se um número aqui divergir do que você medir,
> confie na medição e **atualize esta tabela**.

## Frameworks & Configuration

| App | Runner | Config File | Arquivos |
|-----|--------|-------------|---------|
| api-app (unit) | Vitest 4.1 + SWC | `vitest.config.ts` | **176 arquivos / 1742 testes** (medido 17/09/2026, `feat/invite`; era 149/1328 em 18/08). ⚠️ Roda verde **sozinha**; sob carga (agentes/processos concorrentes) `chat.controller.spec.ts` e `workspaces.controller.spec.ts` falham com `Hook timed out in 30000ms` na compilação do TestingModule do Nest, e passam isolados — mesmo padrão já documentado para o `web` |
| api-app (~~Jest legado~~) | — | `jest.config.ts` **órfão** | ⚠️ nenhum script o invoca (`test` = `vitest run`). O arquivo continua no repo e o `testRegex` casa `*.spec.ts`, mas os specs importam de `vitest` — rodar `npx jest` neles falha na 1ª linha. Não é regressão; é config morta. |
| api-app (integration) | Vitest 4.1 | `vitest.integration.config.ts` | 4 suites |
| api-app (E2E) | Vitest 4.1 | `vitest.e2e.config.ts` | 8 suites |
| api-auth | Vitest 4.1 + SWC | `vitest.config.ts` | **22 arquivos / 180 testes** (medido 12/08) |
| api-gateway | Vitest 4.1 | `vitest.config.ts` | 21 spec / 183 testes |
| web | Vitest 4.1 (jsdom) + `@vitest/coverage-v8` | `vitest.config.ts` | **256 arquivos / 2886 testes** (medido 12/08) |
| docs | Vitest 4.1 | `vitest.config.ts` | 1 test |
| api-personas | pytest 8.3+ (venv `.venv`, py3.13) | `pyproject.toml [tool.pytest.ini_options]` (**não** `pytest.ini` — corrigido 2026-08-20; `asyncio_mode=auto`, `pythonpath=["src"]`, markers `pg`/`integration`) | **582 coletados: 499 passed / 83 skipped / 0 failed** (medido 2026-08-27; era 412/330/82 em 2026-08-20 — a diferença vem das features `llm-usage-cobertura-total` e `quali-correlation-id-unico`). ✅ Gate default **verde**. As "26 falhas de DB pré-existentes" do Concern #14 **não existem mais**: `tests/integration/` inteiro pula sem `PERSONAS_QUALI_TEST_DB` (`tests/integration/conftest.py:41-43`). Para rodar os 83: `docker compose up -d` no serviço + `PERSONAS_QUALI_TEST_DB=postgresql://aira:aira@localhost:5432/aira_personas` — o conftest recria o schema por teste e **recusa** host RDS |
| api-ai-squad | pytest 8.x (venv `.venv`, py3.13) | `pytest.ini` (`asyncio_mode=auto`, `pythonpath=src`) | **Gate default: 2 failed / 1366 passed / 275 skipped** e **`-m pg`: 59 failed / 217 passed** (medidos 2026-09-01, worktree limpo). ⚠️ Os dois têm baseline VERMELHO e ele é estável: as 2 do default são `tests/v2/test_config_ancoras.py`; as 59 do `-m pg` concentram-se em `test_pg_corpus_paridade.py` (25), `test_api_flow.py` (13) e `test_pg_loader.py` (9) — corpus de julho cravado em contador. Compare por **conjunto de IDs**, nunca por total. A medição anterior deste campo ("771 passed, 0 failed", 2026-08-04) estava desatualizada em ~600 testes |
| rag-pipeline-aws | pytest 8.x | `requirements-dev.txt` | 3 test |
| infra/cdk | Jest | `jest.config.js` | — |

## Test Commands

```bash
# Monorepo-wide
pnpm test                                  # turbo run test (todos os apps)
pnpm typecheck                             # turbo run typecheck
pnpm lint                                  # ESLint + Prettier

# api-app
cd apps/api-app && pnpm test               # Vitest unit (NÃO existe mais `test:vitest`)
cd apps/api-app && pnpm test:integration   # Vitest integration (singleFork, 30s timeout)
cd apps/api-app && pnpm test:e2e           # Vitest E2E (AWS SDK mocked, globalSetup DB)

# Outros apps TS
cd apps/api-auth && pnpm test              # Vitest unit
cd apps/api-gateway && pnpm test           # Vitest unit
cd apps/api-gateway && pnpm test:coverage  # + lcov para o Sonar (coverage/lcov.info)
cd apps/web && pnpm test                   # Vitest jsdom
cd apps/web && pnpm test:coverage          # + coverage/lcov.info (é o que o Sonar lê)
cd apps/docs && pnpm test                  # Vitest node

# Python
cd apps/rag-pipeline-aws && pytest         # pytest + moto[s3]
cd apps/api-personas-sinteticas-quali && .venv/bin/pytest  # pytest (venv própria)

# api-ai-squad — gate default (sem banco)
cd apps/api-ai-squad && .venv/bin/pytest -q
# api-ai-squad — testes que exigem PostgreSQL real (banco DESCARTÁVEL)
cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= \
  AI_SQUAD_TEST_DB=postgresql://aira:aira@localhost:5432/aira_ai_squad_test \
  .venv/bin/pytest -m pg -q
```

## Test Organization

```
# api-app
src/
├── domain/__tests__/               # Entity + value object tests
├── application/__tests__/          # Use case tests (mocked ports)
├── infrastructure/__tests__/       # Adapter tests (mocked SDKs)
└── presentation/__tests__/         # Controller tests

test/
├── integration/                    # HTTP tests (real NestJS module + supertest)
│   ├── helpers/app-factory.ts      # NestJS test app factory
│   ├── mocks/                      # AWS SDK presigner mocks
│   └── [feature]/*.spec.ts         # 4 suites (email-templates, admin, vectors, outros)
└── e2e/                            # Guard + flow tests (AWS SDK mocked globalmente)
    ├── global-setup.ts             # Setup/teardown de banco
    ├── helpers/
    └── [feature].e2e.spec.ts       # 8 suites (admin-guards, workspaces, uploads, etc.)

# web
src/features/[dominio]/
├── hooks/*.test.ts                 # Hook tests (useFetch, useFilteredFetch, etc.)
├── services/*.test.ts              # Service tests
└── components/*.test.tsx           # Component tests (testing-library)

# rag-pipeline-aws
tests/
├── test_extract_text.py            # moto[s3] S3 mock
├── test_chunk_text.py
└── test_embed_and_store.py
```

## Patterns

### Unit Tests (Use Cases)

- In-memory repositories implement actual interfaces
- Builder functions: `makeValidInput()` with override support
- One spec file per use case
- Tests happy path + error scenarios

### Infrastructure Tests

- `aws-sdk-client-mock` for S3, Bedrock, SQS, Textract
- Pattern: `mockClient(S3Client).on(Command).resolves(response)`
- Vitest `vi.stubGlobal('fetch', ...)` for HTTP mocks

### Integration Tests (api-app)

- `@nestjs/testing` + `supertest` para asserções HTTP
- Real module wiring (overriding apenas adaptadores externos)
- `app.useLogger(false)` para silenciar output
- Timeout: 30s, pool: `forks` com `singleFork: true` (isolamento de banco)

### E2E Tests (api-app)

- Vitest com `vitest.e2e.config.ts`
- AWS SDK presigner e cloudfront-signer mocked via alias de resolve
- `globalSetup` faz setup/teardown de banco antes/depois da suite
- Foca em guard chains e fluxos HTTP ponta-a-ponta
- 8 suites: admin-guards, audit-events, overdue-invoices, system-errors, workspaces-guards, workspace-documents-guards, workspace-members-guards, uploads-guards

### Frontend Tests (web)

> 📘 **Documento dedicado:** [`TESTING-WEB.md`](TESTING-WEB.md) (estrutura, execução, dependências,
> padrões) e [`TESTING-WEB-CATALOGO.md`](TESTING-WEB-CATALOGO.md) (os 364 arquivos, um a um,
> levantados em 29/09). Quando divergirem deste resumo, **eles vencem**.

- `@testing-library/react` para componentes
- Ambiente `jsdom`
- 256 arquivos (12/08): hooks, services, providers, layouts, componentes de feature
- Padrão: render → act → assert
- Providers que **lançam** fora do seu contexto (`useAuth`, `useTenant`, `useTheme`, `useSidebar`):
  ou o teste monta o provider real, ou mocka o módulo. Um componente que passa a consultar um
  desses hooks **quebra os testes existentes** que não os montavam — conferir antes de adicionar
  hook a `HomeView`/`AppLayout` e afins.
- Mock de componente que recebe `ref` (ex.: `PromptBar`) precisa de `useImperativeHandle`; um mock
  que descarta o ref deixa `ref.current === null` e o teste passa **sem provar nada**.

### Python Tests

- `pytest` com `moto[s3]` para mocks de S3 (rag-pipeline)
- `httpx` para testes de HTTP (api-personas)
- Cobertura mínima: 1 arquivo por lambda + health check

## Test Doubles Hierarchy

1. **In-memory repositories** — `InMemoryDocumentRepository`, `InMemoryUploadRepository`, etc.
2. **Fake ports** — `FakeStoragePort`, `FakeQueuePort` (type-safe implementations)
3. **AWS SDK mocks** — `aws-sdk-client-mock` library
4. **Module mocks** — `jest.mock()` / `vi.mock()` for environment/config

## Coverage

- Provider: v8
- Reporters: text + lcov
- No global thresholds configured
- Excludes: `*.spec.ts`, `__tests__/**`

## Test Maturity

| Area | Arquivos | Maturidade |
|------|----------|-----------|
| api-app — domain | ~9 spec | Forte — entidades e value objects cobertos |
| api-app — application | ~51 spec | Forte — todos os use cases têm specs |
| api-app — infrastructure | ~15 spec | Bom — AWS adapters mocked via aws-sdk-client-mock |
| api-app — presentation | ~17 spec | Bom — controllers testados |
| api-app — integration | 4 suites | Razoável — cobre fluxos críticos |
| api-app — E2E | 8 suites | Bom — guard chains e fluxos HTTP ponta-a-ponta |
| api-auth | 22 arquivos / 180 testes (12/08) | Razoável — use cases + KeycloakAdminClient + `config/env.spec.ts` (coerção de env booleana) |
| api-gateway | 21 spec | **Muito boa — 183 testes, 0 falhas, 99,27% de cobertura de linha** (era 85,4% em 04/08) |
| web | 256 arquivos / 2886 testes (12/08) | ⚠️ o **37,7%** de cobertura registrado aqui é de medição antiga (fórmula do Sonar), com `workspaces` 11,8%, `settings` 15,2%, `knowledge` 6,9% e `aira-squad` 59,8%. A contagem de testes triplicou desde então — **remedir antes de citar o percentual** |
| docs | 1 test | Mínimo — só catalog-discovery |
| api-personas | 1 test | Mínimo — só /health |
| rag-pipeline-aws | 3 test | Baixo — um arquivo por lambda |
| E2E cross-service | 0 | Ausente — nenhuma suite de integração cross-service |

## Test Coverage Matrix

| Camada | Tipo de Teste | Pattern de Localização | Comando |
|--------|--------------|----------------------|---------|
| api-app domain | Unit (Vitest) | `src/domain/**/__tests__/*.spec.ts` | `pnpm test:vitest` |
| api-app application | Unit (Vitest) | `src/application/**/__tests__/*.spec.ts` | `pnpm test:vitest` |
| api-app infrastructure | Unit (Vitest) | `src/infrastructure/**/__tests__/*.spec.ts` | `pnpm test:vitest` |
| api-app presentation | Unit (Vitest) | `src/presentation/**/__tests__/*.spec.ts` | `pnpm test:vitest` |
| api-app integration | Integration (Vitest) | `test/integration/**/*.spec.ts` | `pnpm test:integration` |
| api-app E2E | E2E (Vitest) | `test/e2e/**/*.e2e.spec.ts` | `pnpm test:e2e` |
| api-auth | Unit (Vitest) | `src/**/*.spec.ts` | `pnpm test` |
| api-gateway | Unit (Vitest) | `src/**/*.spec.ts` | `pnpm test` |
| web hooks/services | Unit (Vitest) | `src/**/*.test.ts` | `pnpm test` |
| web components | Unit (Vitest jsdom) | `src/**/*.test.tsx` | `pnpm test` |
| rag-pipeline-aws | Unit (pytest + moto) | `tests/test_*.py` | `pytest` |
| api-personas | Unit (pytest) | `tests/test_*.py` | `pytest` |
| api-ai-squad `src/corpus/*` | Unit (pytest) | `tests/test_corpus_*.py` | `.venv/bin/pytest -q` |
| api-ai-squad `src/models.py` | Unit — metadata, sem banco | `tests/test_corpus_models.py` | `.venv/bin/pytest -q` |
| api-ai-squad `src/ai_crew/*` (parse, absorção, versão) | Unit (pytest) | `tests/test_ai_crew_*.py` | `.venv/bin/pytest -q` |
| api-ai-squad `ai_crew` — schema, ingestão, publicação | Integration (`-m pg`) | `tests/test_pg_ai_crew_*.py` | `.venv/bin/pytest -m pg` |
| api-ai-squad migrations + ingestão | Integration (`-m pg`) | `tests/test_pg_*.py` | `.venv/bin/pytest -m pg` |
| api-ai-squad rotas | Unit (TestClient) | `tests/test_routes_*.py` | `.venv/bin/pytest -q` |
| api-ai-squad **borda de auth/tenant** | Unit (sem banco) + Integration (`-m pg`) | `tests/test_tenant_resolucao.py`, `tests/test_routes_sessions_tenant.py`, `tests/v2/test_v2_tenant.py`, `tests/test_pg_store_tenant.py`, `tests/test_pg_user_directory.py` | `.venv/bin/pytest -q` e `-m pg` |

## Parallelism Assessment

| Tipo de Teste | Parallel-Safe? | Modelo de Isolamento | Evidência |
|--------------|---------------|---------------------|-----------|
| api-app unit | Sim | Sem I/O — in-memory repos + fake ports | `vi.fn()`, `InMemoryRepository` |
| api-app integration | Não | singleFork explícito — banco compartilhado | `vitest.integration.config.ts: pool: 'forks', singleFork: true` |
| api-app E2E | Não | globalSetup de banco, AWS SDK aliased | `vitest.e2e.config.ts: globalSetup` |
| api-auth unit | Sim | Mocks completos (vi.fn) | spec files sem I/O real |
| api-gateway unit | Sim | Sem I/O | spec files sem I/O real |
| web | Sim | jsdom isolado por arquivo | `vitest.config.ts: environment: 'jsdom'` |
| rag-pipeline-aws | Sim | moto[s3] por teste | `@mock_s3` decorator em cada teste |
| api-ai-squad unit | Sim | Sem I/O de banco; lê `crew_data/` só para leitura | `pytest.ini` sem plugin de paralelismo |
| api-ai-squad `-m pg` | **Não** | Banco compartilhado — o fixture faz `DROP SCHEMA crew CASCADE` | `conftest.py::prepared_db` |

## Gate Checks

| Nível | Quando Usar | Comando |
|-------|------------|---------|
| Quick | Após tasks com unit tests apenas | `cd apps/<app> && pnpm test` |
| Full | Após tasks com integration/E2E | `cd apps/api-app && pnpm test:integration && pnpm test:e2e` |
| Build | Após fase completa | `pnpm test && pnpm typecheck && pnpm lint` |

⚠️ **No `apps/web`, o `Build` acima NÃO é executável como escrito**: `pnpm lint` sai com
`eslint: command not found` mesmo com as dependências instaladas (verificado em 2026-08-05,
worktree limpo de `develop`). O `eslint` não é resolvido no pacote. O gate real do web é
`pnpm test && pnpm typecheck && pnpm build`. Usar `lint` produziria vermelho permanente e
indistinguível de regressão.

⚠️ **Dois comandos do web usam timeouts diferentes**: `pnpm test` é `vitest run` (**15 s** por
teste, `testTimeout: 15000` no `vitest.config.ts` desde 17/08 — o "5 s" registrado antes aqui envelheceu) e `pnpm test:coverage` traz `--testTimeout=30000`. Um teste lento passa no
comando que o buildspec roda e estoura no comando do gate local. Componente pesado + campo
longo: usar `fireEvent.change` com o valor inteiro, não `user.type` — cada tecla re-renderiza
o componente todo.

⚠️ **Isso não é teórico: em máquina carregada, `pnpm test` do web falha 4–6 testes** (medido
12/08) em `CreateTenantModal`, `CreateWorkspaceModal` e `CreateScenarioDialog` — todos usam
`userEvent`. Alguns testes do mesmo arquivo caem em cascata com falha de **asserção** (estado
vazado do que estourou), o que faz parecer bug de lógica. Os mesmos arquivos passam isolados.
**Gate confiável do web: `npx vitest run --testTimeout=30000`** → 256/2886 verde. Antes de
culpar a própria mudança, rode os arquivos suspeitos isolados e/ou `git stash` + suíte
completa. Ver `L-WEBGATE` no STATE.md.

⚠️ **`vitest.config.ts` do web tem `coverage.thresholds`** (linhas 81, ramos 73 — conferido 29/09). O limiar é
GLOBAL: rodar `--coverage` sobre um arquivo isolado sai com código 1. Para medir um arquivo,
passe `--coverage.thresholds.lines=0 --coverage.thresholds.branches=0`.
| Quick (api-ai-squad) | Após tasks sem banco | `cd apps/api-ai-squad && .venv/bin/pytest -q` |
| Full (api-ai-squad) | Após tasks de migration/ingestão | `cd apps/api-ai-squad && AWS_SECRET_ARN= AWS_SECRET_NAME= AI_SQUAD_TEST_DB=… .venv/bin/pytest -m pg -q` |

### api-ai-squad — como ler o gate

> ⚠ **RE-MEDIDO EM 2026-08-17** (branch `feat/squad-sessoes-por-tenant`, Windows, venv com
> `fastapi 0.140.2` / py3.13). Os números de 2026-08-04 abaixo **não descrevem mais este
> checkout**, e a divergência é ambiental/de conteúdo — não de código de produto:
>
> | Gate | Registrado (2026-08-04) | **Medido (2026-08-17)** |
> |---|---|---|
> | default (`pytest tests -q`) | `771 passed, 169 skipped`, 0 falhas | **15 failed, 1254 passed** |
> | `-m pg` | 7 falhas em `test_api_flow.py` | **59 failed, 172 passed** |
>
> **As 15 do gate default** são `test_config_*.py` (14) + `test_corpus_load.py` (1): esses
> casos sobem subprocesso com o ambiente RASPADO, e em Windows o `import asyncio` precisa de
> `SystemRoot` para o Winsock inicializar — morrem com `OSError: [WinError 10106]`. É
> artefato de máquina; em Linux/CI o gate segue em zero.
>
> **As 59 do `-m pg`**: 43 são corpus (`test_pg_corpus_paridade`, `test_pg_loader`,
> `test_pg_corpus_ingest`, `test_pg_store_corpus`) pedindo `innovation-crew-v3`,
> `comite-de-crise-*` e `squad-inteligencia-estrategica-claro`. O commit `8064037f`
> (*"tira do catalogo os 5 manifestos que ainda nao executam"*) moveu esses manifestos para
> `crew_data/squads-inprogress/`, e o ingestor não os encontra. As outras 16 são
> `test_api_flow.py` (13) + `test_create_idempotency.py` (3) — a família das 7 conhecidas,
> que cresceu com a mesma causa.
>
> **Dois pré-requisitos de ambiente que ninguém documentava** e sem os quais o `-m pg` não
> roda de verdade:
>
> 1. O database descartável `aira_ai_squad_test` **não existe** por padrão no container
>    `aira-postgres`: `docker exec aira-postgres psql -U aira -d postgres -c 'CREATE DATABASE
>    aira_ai_squad_test;'`.
> 2. `alembic.ini` **tem de ficar em ASCII puro**. O `alembic >= 1.18` (o pin é
>    `alembic>=1.13`) lê o ini com `encoding="locale"`, que **ignora o UTF-8 mode do Python
>    de propósito** (PEP 686) e usa a codepage ANSI do sistema — cp1252 em Windows pt-BR. Um
>    acento ali derruba a fixture `prepared_db` com `UnicodeDecodeError`: **185 erros antes do
>    primeiro teste**, e nem `PYTHONUTF8=1` nem `-X utf8` resolvem.

**Gate default: zero falhas.** Re-medido 2026-08-04 em
`fix/deploy-destravado-e-suite-squad`: `771 passed, 169 skipped`. Qualquer `FAILED` é
regressão sua.

> A virada do corpus para setor financeiro (MR !297) deixou o gate em **65 falhas** por
> decisão de escopo — a entrega era só de dados. Foram fechadas em 2026-08-04. Se você
> encontrar este gate vermelho de novo, **não** é baseline: é regressão.

As **22 falhas ambientais** que valeram como baseline até 2026-07-31 acabaram: elas vinham
de três módulos que pinavam `CREW_SKILL_DIR` em
`docs/_Testes_V1.7_Times_Agentes_Claude_Code`, um corpus externo ao repo que deixou de
existir. Os testes que dependiam daquela pasta foram removidos (quick `011`); o que sobrou
roda contra o `crew_data` vendorizado. **Não** compare mais o gate default por diff de IDs
contra um `/tmp/baseline.txt` antigo — ele espera 22 falhas que não existem mais.

O `-m pg` ainda tem baseline próprio: **7 falhas** em `test_api_flow.py`
(`KeyError: 'session_id'`), medidas em 2026-07-26 e não re-medidas desde. Só ali o gate
verde continua sendo "o mesmo conjunto de IDs", não zero:

```bash
.venv/bin/pytest -m pg -q 2>&1 | grep '^FAILED' | sed 's/ - .*//' | sort > /tmp/agora.txt
diff /tmp/baseline-pg.txt /tmp/agora.txt   # tem de sair vazio
```

⚠ `AWS_SECRET_ARN=` e `AWS_SECRET_NAME=` **vazias** são obrigatórias no `-m pg`: o secret
vence a `AI_SQUAD_TEST_DB` na resolução da URL, e sem isso a suíte aponta para o RDS de
dev — onde o fixture faria `DROP SCHEMA`. O `guard_not_rds` falha em vez de destruir, mas
o gate só roda de verdade com as duas vazias.

⚠ **Nunca rodar dois `-m pg` em paralelo**: eles derrubam o schema um do outro.

⚠ **O `prepared_db` derruba DOIS schemas**: `crew` e `ai_crew`. O `alembic_version` mora
no primeiro, então derrubá-lo sozinho faria o `upgrade head` reexecutar todas as
migrations — inclusive a do `ai_crew`, que falharia com as tabelas dela ainda de pé.

🔴 **`alembic upgrade head` do api-ai-squad exige `AI_CREW_DB_SCHEMA`** desde 2026-08-31,
para migration nenhuma: o `env.py` importa `ai_crew.models` (fail-loud) e o Alembic
importa todos os arquivos de `versions/` para montar o grafo. A env está no `_TEST_ENV`
do `conftest.py`, mas **ainda não no secret** — o job de deploy quebra até entrar lá.
