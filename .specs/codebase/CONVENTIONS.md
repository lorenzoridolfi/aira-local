# Coding Conventions

## Naming

| Element | Convention | Example |
|---------|-----------|---------|
| Files | kebab-case | `user-repository.ts` |
| Classes/Types | PascalCase | `DocumentEntity`, `StoragePort` |
| Functions/Variables | camelCase | `createDocument`, `uploadPart` |
| Constants | SCREAMING_SNAKE | `MAX_FILE_SIZE`, `SQS_AI_QUEUE_URL` |
| Python modules | snake_case | `extract_text.py`, `embed_and_store.py` |
| Python Lambda dirs | snake_case | `extract_text/`, `chunk_text/`, `embed_and_store/` |
| Test files (unit/integration) | `*.spec.ts` (backend), `*.test.ts` (frontend) | |
| Test files (E2E — api-app) | `*.e2e.spec.ts` | `admin-guards.e2e.spec.ts` |

## Architecture Patterns

### Clean Architecture (api-app)

```
src/
├── domain/           # Entities, value objects, domain errors (ZERO framework imports)
├── application/      # Use cases, port interfaces
├── infrastructure/   # Prisma repos, AWS adapters, HTTP clients
└── presentation/     # NestJS controllers, DTOs, exception filters
```

- Domain layer has NO dependencies on framework or infrastructure
- Application layer defines ports (interfaces); infrastructure implements them
- Use cases are single-responsibility classes
- Dependency flows inward: presentation → application → domain ← infrastructure

### Port/Adapter Pattern

```typescript
// Application defines port
export interface StoragePort {
  upload(file: Buffer, key: string): Promise<string>;
  getSignedUrl(key: string): Promise<string>;
}

// Infrastructure implements
export class S3StorageAdapter implements StoragePort { ... }
```

### Test Doubles

- In-memory repositories implement actual repository interfaces
- Fake ports (FakeStoragePort, FakeQueuePort) for isolated testing
- `aws-sdk-client-mock` for AWS SDK mocking
- Builder pattern: `makeValidInput()` for test data

### Mock Repositories (produção — reads somente-leitura)

Para domínios admin de leitura sem origem em DB próprio (audit-event, system-error, dashboard, overdue-invoice, internal-audit), a infraestrutura usa **mock repositories** — implementações da interface do repositório que retornam dados estáticos ou de fonte externa, sem Prisma. Diferem dos in-memory de teste: vivem em `infrastructure/persistence/[domínio]/mock-*.repository.ts` e são injetados em produção.

```typescript
// Padrão: mock repository em produção para dados de leitura externa
export class MockAuditEventRepository implements AuditEventRepository {
  async findAll(): Promise<AuditEvent[]> { return [] }
}
```

## Formatting

- **Prettier**: 100 char width, 2-space indent, trailing commas, single quotes
- **ESLint**: TypeScript strict + React + Unicorn rules
- **EditorConfig**: UTF-8, LF line endings, trim trailing whitespace

## TypeScript

- Strict mode enabled across all apps
- Path aliases: `@/*` → `./src/` (web only)
- NestJS apps: `experimentalDecorators` + `emitDecoratorMetadata`
- Shared types exported via `@aira/shared-types` (Zod schemas)

## API Design

- RESTful with resource-based URLs
- Input validation: Zod (TypeScript), Pydantic (Python)
- Error responses: standardized format via exception filters
- Typed error hierarchy: `DomainError` base class

## Database

- UUID primary keys (via pgcrypto)
- Soft deletes: `deletedAt` field, default queries exclude deleted
- Tenant isolation: RLS policies
- Migrations: Prisma (api-app)

## Imports

- Backend: relative imports for intra-module, bare specifiers for packages
- Frontend: `@/*` alias for src, `@aira/ui/*` for component library
- No barrel files abuse; direct file imports preferred

## Logging

- Structured JSON (Pino)
- ISO timestamps, service name, correlation IDs
- No PII in logs
- NestJS: nestjs-pino; Fastify: native pino; Python: python-json-logger

## Error Handling

- Domain errors: typed hierarchy from `DomainError` base
- HTTP mapping: exception filters translate domain → HTTP status
- No generic catch-all; specific error types per domain scenario

## Convenções Python (api-personas + rag-pipeline-aws)

- **Configuração**: Pydantic Settings (`pydantic-settings`) para variáveis de ambiente — sem `os.environ` direto
- **Validação**: Pydantic models para I/O (FastAPI) e Zod equivalente; sem dict raw
- **Logging**: `python-json-logger` com estrutura JSON; sem `print()`
- **Tenant context**: middleware extrai `x-tenant-id` do header — mesmo padrão do api-gateway TS
- **Linting**: `ruff` (api-personas); sem flake8/pylint
- **Testes**: `pytest` com fixtures; mocks via `moto` (S3) ou `unittest.mock`
- **Lambda handlers**: função `handler(event, context)` no topo de cada `handler.py`; dependências no `requirements.txt` local da lambda

## Data-fetching no web (hooks)

Convenção para hooks de leitura no `apps/web`. Ref: `.specs/features/padronizar-hooks-fetching/`.

### Regra — `use-admin-dashboard` é o template canônico (GET admin único)

**Todo novo hook de leitura admin de GET único DEVE seguir o mesmo padrão de
`apps/web/src/features/admin/hooks/use-admin-dashboard.ts`.** É a referência canônica; ao criar
um hook novo, copie a estrutura dele (não reinvente). O padrão tem 6 elementos obrigatórios:

1. **Delega ao primitivo `useFetch`** — nunca `fetch` nativo nem re-rolar `useState`/`useEffect`/`apiFetch`.
2. **Expõe `loadData()`** retornando `MockResourceState<TData>` (`{ data, loading, error }`) — interface uniforme.
3. **Mapper de borda exportado e testável** (`mapKpis`/`mapOverdueInvoice`/`mapInternalUsage`): camelCase
   da API → snake_case da UI. Campos já neutros podem passar direto.
4. **Interfaces `*Api`** tipando a resposta camelCase do backend (Nest), separadas do tipo de UI.
5. **`const PATH = '/app/admin/...'`** no topo do módulo (string da rota proxied pelo gateway).
6. **Comentário-cabeçalho** descrevendo o endpoint consumido e o shape devolvido.

Hooks que conformam hoje: `useAdminDashboard` (canônico), `useOverdueInvoices`, `useSystemErrors`,
`useGlobalAuditEvents`, `useInternalUsage`. Casos com filtros/paginação delegam a `useFilteredFetch`
(ver abaixo), mas mantêm os mesmos 6 elementos.

### `useFetch` — GET read-only autenticado (padrão para casos simples)

`apps/web/src/features/admin/hooks/use-fetch.ts`:

```ts
useFetch<TDataState, TResponseData>(
  url: string,
  mapperFn: (res: TResponseData) => TDataState,
): { data: TDataState | null; loading: boolean; error: string | null }
```

- Cliente único: `apiFetch` (`lib/api.ts`) — trata `204` e erro (`ApiError`). **Não** usar `fetch` nativo.
- `useEffect([url, accessToken])`. Token nasce `null` no `AuthProvider` e chega tarde — ter `accessToken`
  nas deps garante o refetch (sem isso, o hook trava em `loading=true`). **Nunca** usar `useEffect([])`.
- Dedupe/race via **ref de chave** `fetchedKeyRef = url + token`: se a chave não mudou, o effect retorna
  cedo (evita disparo duplicado, ex.: double-invoke do StrictMode); as callbacks (`then/catch/finally`) só
  aplicam state se `fetchedKeyRef.current === key` (descarta resposta obsoleta — dispensa flag `alive`).
  **Nunca** usar ref **booleano** (`hasFetched = true`): com deps `[url, accessToken]` ele mata o refetch
  e contradiz as deps. E **sempre** `setLoading(false)` no `.finally` (senão fica spinner infinito).
- Metadados do envelope (ex: `total`): o `mapperFn` empacota `{ items, total }` em `data`; o wrapper
  re-expõe (`data?.items ?? null`, `data?.total ?? 0`). Mantém o `useFetch` minimalista. Exemplos:
  previews `useGlobalAuditEvents` / `useSystemErrors` / `useOverdueInvoices`.
- Mapeamento DTO→UI (camelCase API → snake_case UI) em função de borda exportada e testável.

### Hooks de dados admin expõem `loadData()` (interface uniforme)

Os hooks consumidos pela UI (`useAdminDashboard`, `useGlobalAuditEvents`, `useSystemErrors`,
`useOverdueInvoices`, `useInternalMembers`, `useTenantsUsage`) retornam `{ loadData() }` — o estado é
montado quando o componente invoca `loadData()`. Os primitivos base (`useFetch`/`useFilteredFetch`)
continuam devolvendo o estado direto; quem adota o wrapper são os hooks de feature.

```ts
// hook
export function useOverdueInvoices(limit = 100):
  { loadData(): MockResourceState<OverdueInvoiceGlobal[]> & { total: number } } {
  const loadData = () => {
    const { data, loading, error } = useFetch(/* ... */);
    return { data: data?.items ?? null, total: data?.total ?? 0, loading, error };
  };
  return { loadData };
}

// consumidor
const { data, total } = useOverdueInvoices(3).loadData();
```

- `loadData()` é chamado **incondicionalmente, uma vez por render** → ordem de hooks estável.
- ⚠️ **Caveat** `react-hooks/rules-of-hooks`: chamar hooks dentro de `loadData` (não começa com `use`) é
  sinalizado pela regra; funciona em runtime, mas é dívida conhecida (desabilitar na linha ou renomear).
- Os `*Paginated` (drawer "ver todos") **não** usam `loadData` — seguem com retorno direto.

### Família de primitivos de fetch (delegar, não re-rolar)

**Dois** primitivos compartilham o núcleo (`apiFetch` + `useAuth` + guarda de race). Hooks de feature
**delegam** ao primitivo certo em vez de reescrever `useState`/`useEffect`/`apiFetch`:

| Primitivo | Quando | Retorno | Gate |
| --------- | ------ | ------- | ---- |
| `useFetch` | GET único (página 1, sem filtros) | `{ data, loading, error }` | `accessToken` |
| `useFilteredFetch` | Lista paginada — replace **ou** incremental | `{ data, total, loading, error, hasMore }` | `accessToken` + `enabled` |

- `useFilteredFetch<TItem, TApi>(url, mapItem, { enabled?, accumulate?, resetKey?, onError? })`: a `url` já
  traz a querystring completa (o **consumidor gerencia a página**); cada mudança de `url` dispara um fetch.
  - `accumulate: false` (default) → **page-replace** (tabela com prev/next, ex.: `useTenantsUsage`).
  - `accumulate: true` → **incremental** (anexa); `resetKey` zera o acumulado. Os wrappers `*Paginated`
    gerenciam a página e expõem `loadMore`/`hasMore` (ex.: `useSystemErrorsPaginated`).
  - `enabled` (default `true`) → gate extra (`open` do drawer, `isMjvAdmin` da tabela); `onError(message)`
    → `toast.error` (fetch por ação do usuário; o `useFetch` simples não toasta, ver D3).
- ℹ️ Havia um `usePaginatedFetch` separado (drawer); era quase idêntico → **fundido** no `useFilteredFetch`
  (`accumulate`). Não recriar um primitivo paginado à parte.

### `useFetch` vs service layer

- `useFetch`/`apiFetch`: GETs read-only simples de painéis admin.
- Service layer (`features/workspaces/services/*`): fluxos com WebSocket, upload chunked, ou orquestração
  multi-endpoint. Não forçar esses para `apiFetch`.

### Tratamento de erro (obrigatório)

- **Sempre** setar `error` no state na falha. **Proibido** `catch {}` / `catch(() => {})` silencioso.
- `toast.error` (`sonner`) só em fetch disparado por **ação direta do usuário** (busca, paginação, refetch
  manual). O `useFetch` (load inicial) **não** dá toast — só `setError` — para não poluir múltiplos widgets.
- Mensagens em PT-BR, sentence case (skill `aira-ux-writing`).

### Débito mapeado (famílias ainda não padronizadas)

Candidatas a delegar aos primitivos acima (ou ao futuro `useCRUD`):

- Paginação incremental (`*Paginated`): `useSystemErrorsPaginated` ✅ já delega a `useFilteredFetch`
  (`accumulate`); `audit`/`overdue` ainda inline (`loadMore` + `reqIdRef`) → migrar.
- Família filtrada: `useTenantsUsage` e `useInternalMembers` (page/search/role) ✅ já delegam a
  `useFilteredFetch`.
- CRUD/mutações: `useCustomerMembers`, `useMjvAssignments`, `useWorkspaces`.
- Holdouts em `fetch` nativo a migrar para `apiFetch`: `useEmailScenarios`, `useEmailTemplates`, `PlansProvider`
  (este último ainda com `catch` silencioso — corrigir junto da migração).
