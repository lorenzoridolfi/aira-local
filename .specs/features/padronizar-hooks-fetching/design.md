# Padronizar Hooks de Data-Fetching — Design

**Spec**: `.specs/features/padronizar-hooks-fetching/spec.md`
**Status**: Draft

---

## Architecture Overview

A refatoração reescreve o `useFetch` para o **mesmo padrão já comprovado nos previews irmãos**
(`useGlobalAuditEvents`, `useSystemErrors`, `useOverdueInvoices`): `useEffect([url, accessToken])` com
guarda de race `alive` retornada de dentro do `useEffect` (não da `async`). Isso elimina o ref
`hasFetched` + deps `[]` que causa o spinner infinito. Em seguida, os três previews passam a delegar
o fetch ao `useFetch` (DRY), e o `useFetch` vira a fonte única de GET read-only simples.

```mermaid
graph TD
    subgraph "Antes (bug)"
      A1[useAdminDashboard] --> B1["useFetch<br/>useEffect([]) + hasFetched ref<br/>guarda alive morta"]
      B1 -.->|token chega depois<br/>effect não re-roda| X[loading preso = true]
    end

    subgraph "Depois (corrigido)"
      A2[useAdminDashboard] --> B2["useFetch&lt;TData,TResp&gt;<br/>useEffect([url, accessToken])<br/>cleanup real (alive)"]
      P1[useGlobalAuditEvents] --> B2
      P2[useSystemErrors] --> B2
      P3[useOverdueInvoices] --> B2
      B2 -->|token / url muda| B2
      B2 --> API["apiFetch(url, {token})"]
      A2 -.->|"{ data, loading, error }"| UI1[AdminDashboard]
      P1 -.->|"{ data, total, loading, error }"| UI2[feeds de preview]
    end

    subgraph "Convenção de erro (cross-cutting)"
      IM[useInternalMembers<br/>NÃO migra: tem filtros] -->|catch: setError + toast| ERR[error state exposto]
    end
```

> Diagrama inline (mermaid). A skill `mermaid-studio` não está instalada — se quiser renderizar para
> SVG/PNG e validar, vale instalá-la. (Aviso exibido uma única vez nesta sessão.)

---

## Decisões de design (resolvendo as notas em aberto da spec)

### D1 — Como o `useFetch` acomoda `total` (e qualquer metadado de envelope)

**Escolha: opção (a) — o `mapperFn` empacota tudo em `data`; o `useFetch` permanece minimalista.**

O `useFetch` continua devolvendo **apenas** `{ data, loading, error }`. Quando um consumidor precisa de
metadados do envelope (ex: `total`), o `mapperFn` retorna um objeto que os inclui, e o **wrapper**
re-expõe esses campos a partir de `data`. Mantém o `useFetch` com responsabilidade única e sem
sobrecarga de assinatura.

```ts
// preview migrado — exemplo audit (ver D5 para o wrapper loadData):
export function useGlobalAuditEvents(
  limit: number = DEFAULT_LIMIT,
): { loadData(): MockResourceState<GlobalAuditEvent[]> & { total: number } } {
  const loadData = () => {
    const { data, loading, error } = useFetch<
      { items: GlobalAuditEvent[]; total: number },
      AuditEventsResponse
    >(`${AUDIT_EVENTS_PATH}?page=1&limit=${limit}`, (res) => ({
      items: res.data.map(mapAuditEvent),
      total: res.total,
    }));

    return { data: data?.items ?? null, total: data?.total ?? 0, loading, error };
  };

  return { loadData };
}
```

Rejeitada a opção (b) (metadado opcional no retorno do `useFetch`): adicionaria forma condicional ao
contrato genérico para servir um caso específico — mais acoplamento por pouca ergonomia.

### D2 — Estratégia anti-duplo-fetch + deps corretas

**Escolha (revisada na execução): `useEffect([url, accessToken])` + guarda por chave via `useRef`
(`fetchedKeyRef = url + token`).** Substituiu a abordagem inicial de flag `alive` por cleanup, a pedido
do usuário (evitar disparo duplicado, ex.: double-invoke do StrictMode, sem 2 requests de rede).

- `fetchedKeyRef` guarda a última `(url, token)` buscada. Se a chave não mudou, o effect retorna cedo →
  **um único request** mesmo no double-invoke do StrictMode (sem o request extra que o `alive` puro deixa
  passar em dev).
- A mesma ref faz **guarda de race**: `then/catch/finally` só aplicam state se `fetchedKeyRef.current === key`.
  Resposta de uma `(url, token)` antiga é descartada quando a chave já avançou → dispensa flag `alive`.
- `[url, accessToken]` nas deps → refetch quando o token chega tarde (corrige o bug original) e quando a
  `url` muda (ex: `limit` na querystring). A guarda por chave **não** mata o refetch (ao contrário de uma
  ref booleana `hasFetched`, que contradiz as deps).
- `loading` inicia `true` e **sempre** vira `false` no `.finally` (guardado pela chave). Sem token, o effect
  retorna cedo e `loading` permanece `true` (carregando honesto).

> ⚠️ Anti-padrões aprendidos (ver `CONVENTIONS.md`): ref **booleano** (`hasFetched = true`) mata o
> refetch; e remover o `.finally(setLoading(false))` trava o hook em spinner infinito (pior que o bug
> original). Ambos foram pegos pelos testes de `use-fetch` antes de seguir.

### D3 — Tratamento de erro: `useFetch` seta `error`, toast só em ação direta

- O `useFetch` (load read-only no mount) **seta `error`** e **não** dispara toast — toast em cada widget
  no carregamento inicial seria ruidoso. O componente decide como renderizar o `error`.
- Toast (`sonner`, padrão dos hooks irmãos) é reservado a hooks disparados por **ação direta do usuário**.
  O `useInternalMembers` (busca/paginação interativas) recebe `setError` **e** `toast.error` ao falhar —
  substituindo o `catch(() => {})` silencioso atual.

### D4 — Escopo de migração para `useFetch`

| Hook | Migra para `useFetch`? | Por quê |
| --- | --- | --- |
| `useAdminDashboard` | ✅ (já consome; validar pós-fix) | Read-only simples, sem `total` |
| `useGlobalAuditEvents` (preview) | ✅ | Read-only; `total` via D1 |
| `useSystemErrors` (preview) | ✅ | idem |
| `useOverdueInvoices` (preview) | ✅ | idem |
| `useInternalMembers` | ❌ (só corrige erro) | Tem filtros `page/search/role` → família "filtrada" (fora de escopo) |
| `*Paginated`, CRUD, `fetch` nativo, mocks | ❌ | Fora de escopo (ver spec) |

### D5 — Interface uniforme: os hooks expõem `loadData()`, o consumidor invoca

**Escolha (decisão do time): cada hook de dados admin retorna `{ loadData(): <estado> }`; o estado
(`{ data, (total,) loading, error }` ou o envelope de filtros) só é montado quando o componente chama
`useX(...).loadData()`.** Padroniza a borda de consumo num único ponto de entrada explícito em todos os
hooks admin (previews, dashboard e o filtrado `useInternalMembers`), em vez de cada hook devolver o
estado direto.

```ts
// consumidor:
const { data, total } = useOverdueInvoices(3).loadData();
const { members, setPage } = useInternalMembers().loadData();
```

- O `loadData()` é chamado **incondicionalmente, uma vez por render** — os hooks internos
  (`useFetch`/`useFilteredFetch` + o `useState` de filtros do `useInternalMembers`) rodam dentro dele,
  mantendo a ordem de hooks estável.
- **Caveat (ESLint `react-hooks/rules-of-hooks`)**: chamar hooks dentro de `loadData` (função que não começa
  com `use`) é sinalizado pela regra. Funciona em runtime por causa da invocação única/ordenada, mas pode
  exigir desabilitar a regra na linha ou padronizar o nome. Documentado como dívida conhecida.
- Aplica-se a `useAdminDashboard`, `useGlobalAuditEvents`, `useSystemErrors`, `useOverdueInvoices`,
  `useInternalMembers` e `useTenantsUsage` (uso global). Os `*Paginated` (drawer "ver todos") seguem
  com retorno direto.

> Atualiza D1/integração: o shape **interno** (`{ data, total, loading, error }`) é preservado, mas agora
> exposto **via `loadData()`** — os componentes consumidores passam a chamar `.loadData()`.

---

## Code Reuse Analysis

### Existing Components to Leverage

| Component | Location | How to Use |
| --------- | -------- | ---------- |
| Padrão de fetch read-only (effect + `alive` + `setError`) | `features/admin/hooks/use-global-audit.ts:63–84` | Modelo exato do `useFetch` corrigido |
| `apiFetch<T>(path, { token })` | `lib/api.ts:12` | Cliente HTTP único; já trata `204`/erro (`ApiError`) |
| `useAuth().accessToken` | `providers/AuthProvider.tsx` | Token de auth (nasce `null`, preenchido pós-refresh) |
| `MockResourceState<T>` | `hooks/use-mock-resource.ts:12` | Tipo do envelope `{ data, loading, error }` reaproveitado pelos previews |
| Mappers de borda | `mapAuditEvent` / `mapSystemError` / `mapOverdueInvoice` / `mapKpis` | Reutilizados sem reescrever |
| `toast` (sonner) | `import { toast } from 'sonner'` (ver `use-customer-members.ts:2`) | Toast de erro em ação do usuário |
| Padrão de teste de hook | `use-internal-members.test.ts` | `vi.mock('@/lib/api')` + `vi.mock('@/providers/AuthProvider')` + `renderHook/waitFor` |

### Integration Points

| System | Integration Method |
| ------ | ------------------ |
| `AuthProvider` | `useFetch` lê `accessToken`; deps `[url, accessToken]` garantem refetch quando o token chega |
| Endpoints admin (`/app/admin/*`) | Inalterados; só muda como o front consome |
| Consumidores dos previews | Estado interno preservado (`{ data, total, loading, error }`), mas exposto via `loadData()` (D5) → componentes chamam `useX(...).loadData()` |

---

## Components

### `useFetch<TDataState, TResponseData>` (reescrito)

- **Purpose**: Hook genérico de GET read-only autenticado, devolvendo `{ data, loading, error }`.
- **Location**: `apps/web/src/features/admin/hooks/use-fetch.ts` (modificar)
- **Interface**:
  - `useFetch<TDataState, TResponseData>(url: string, mapperFn: (res: TResponseData) => TDataState): { data: TDataState | null; loading: boolean; error: string | null }`
- **Comportamento**:
  - `useEffect([url, accessToken])`; `if (!accessToken) return;` antes de buscar.
  - `let alive = true` no corpo; `return () => { alive = false }` **do `useEffect`**.
  - `setLoading(true)` + `setError(null)` antes; `apiFetch(...).then/catch/finally` com guarda `alive`.
  - `catch`: `setError(err instanceof Error ? err.message : 'Erro desconhecido')`. Sem toast.
- **Dependencies**: `apiFetch`, `useAuth`.
- **Reuses**: padrão de `use-global-audit.ts`; tipo `MockResourceState` para o retorno.

### Família de primitivos de fetch (irmãos)

**Dois** primitivos compartilham o mesmo núcleo (`apiFetch` + `useAuth` + guarda de race), variando por
forma da resposta. Hooks de feature **delegam** a eles (ex.: `useSystemErrorsPaginated` e `useTenantsUsage`
→ `useFilteredFetch`), em vez de re-rolar `useState`/`useEffect`.

| Primitivo | Arquivo | Uso | Retorno |
| --------- | ------- | --- | ------- |
| `useFetch` | `use-fetch.ts` | GET único (página 1 / sem filtros) | `{ data, loading, error }` |
| `useFilteredFetch` | `use-filtered-fetch.ts` | Lista paginada (replace **ou** incremental); gate `enabled` + `onError` | `{ data, total, loading, error, hasMore }` |

> **Unificação (pós-execução):** havia também um `usePaginatedFetch` (drawer incremental). Era quase idêntico
> ao `useFilteredFetch` — mesmo núcleo, só mudava o modo de paginação. Foi **fundido** no `useFilteredFetch`
> via a opção `accumulate`, eliminando o primitivo duplicado.

- **`useFilteredFetch<TItem, TApi>(url, mapItem, { enabled?, accumulate?, resetKey?, onError? })`**: a `url`
  já traz a querystring completa (page/limit/filtros/sort) — **o consumidor gerencia a página** — e cada
  mudança de `url` dispara um fetch.
  - `accumulate: false` (default) → **page-replace**: cada fetch substitui a lista (tabelas com prev/next, ex.: `useTenantsUsage`).
  - `accumulate: true` → **incremental**: cada nova `url` anexa; `resetKey` (ex.: `open`) zera o acumulado. Os wrappers `*Paginated` gerenciam a página e expõem `loadMore`/`hasMore` (ex.: `useSystemErrorsPaginated`).
  - `enabled` (default `true`): gate além do `accessToken` (ex.: `open` do drawer, `isMjvAdmin` da tabela).
  - `onError(message)`: ponto de toast da família (fetch por ação do usuário; o `useFetch` simples não toasta, ver D3). `mapItem`/`onError` ficam fora das deps via ref.
- **Consumidores**: `useTenantsUsage` (replace), `useInternalMembers` (replace + filtros page/search/role), `useSystemErrorsPaginated` (incremental). Candidato a migrar: os `*Paginated` de audit/overdue (ainda inline).

### `useGlobalAuditEvents` / `useSystemErrors` / `useOverdueInvoices` (previews — refatorar wrapper)

- **Purpose**: Preview read-only de cada feed, agora delegando o fetch ao `useFetch`.
- **Location**: `features/admin/hooks/use-global-audit.ts`, `use-system-errors.ts`, `use-overdue-invoices.ts` (modificar **apenas** a função de preview; `*Paginated` intactas).
- **Interface**: `(...): { loadData(): MockResourceState<T[]> & { total: number } }` — estado exposto via `loadData()` (D5).
- **Comportamento**: dentro de `loadData`, mapper retorna `{ items, total }`; wrapper re-expõe `data: items`, `total`.
- **Reuses**: `useFetch`, mappers existentes.

### `useInternalMembers` (correção de erro + wrapper `loadData`)

- **Purpose**: Lista filtrada de internos MJV; manter a lógica de filtros, corrigir o erro e expor `loadData()`.
- **Location**: `features/admin/hooks/use-internal-members.ts` (modificar)
- **Interface**: `(): { loadData(): { ...members, total, page, setPage, search, setSearch, role, setRole, loading, error, limit } }` — adota o `loadData()` (D5).
- **Comportamento**: dentro de `loadData`, o `useState` dos filtros (page/search/role) fica no hook e o **fetch delega ao `useFilteredFetch`** (família filtrada) — mesmo padrão do `useAdminDashboard` sobre o `useFetch`. O `onError` do primitivo dispara `toast.error('Não foi possível carregar os internos')` (substituiu o `catch(() => {})` silencioso).
- **Reuses**: `useFilteredFetch` (encapsula `apiFetch`/`useAuth`/gate/race/erro), `toast` (sonner).

---

## Data Models

Sem novos modelos. O `mapperFn` genérico ganha tipagem:

```ts
type Mapper<TResponseData, TDataState> = (res: TResponseData) => TDataState;

function useFetch<TDataState, TResponseData>(
  url: string,
  mapperFn: Mapper<TResponseData, TDataState>,
): MockResourceState<TDataState>;
```

---

## Error Handling Strategy

| Error Scenario | Handling | User Impact |
| -------------- | -------- | ----------- |
| Fetch read-only (dashboard/previews) falha | `useFetch` seta `error`; `loading=false` | Componente renderiza estado de erro; sem toast |
| `accessToken` ainda `null` no mount | Effect retorna cedo; `loading=true`; refetch quando token chega | Spinner até o token resolver (não trava mais) |
| Resposta obsoleta (token/url mudou, ou unmount) | Guarda `alive` descarta o resultado | Sem flicker de dado antigo / sem warning de setState pós-unmount |
| `useInternalMembers` (busca/paginação) falha | `setError` + `toast.error` | Toast + estado de erro; nunca falha silenciosa |
| `apiFetch` recebe `204`/sem corpo | `apiFetch` devolve `undefined`; `mapperFn` deve tolerar | N/A nos endpoints atuais (sempre retornam corpo); documentado |

---

## Tech Decisions (only non-obvious ones)

| Decision | Choice | Rationale |
| -------- | ------ | --------- |
| Como devolver `total` | mapper empacota em `data`; wrapper re-expõe (D1) | Mantém `useFetch` minimalista e de responsabilidade única |
| Anti-duplo-fetch | `useEffect([url, accessToken])` + `alive`, sem `hasFetched`/`useCallback` (D2) | Padrão comprovado dos previews; corrige a regressão e a guarda morta |
| Toast no `useFetch`? | Não (só `setError`) (D3) | Toast por widget no load inicial seria ruidoso; toast é p/ ação direta |
| Migrar `useInternalMembers`? | Não p/ `useFetch`, mas adota `loadData` (D4+D5) | Filtros → fora da família `useFetch`; mas entra na interface uniforme `loadData()` |
| Interface de consumo dos hooks | `{ loadData() }`, consumidor invoca (D5) | Ponto de entrada explícito e uniforme em todos os hooks admin (caveat rules-of-hooks documentado) |

---

## Concerns

`.specs/codebase/CONCERNS.md` existe, mas não há item específico para esses hooks. Risco principal:
**regressão silenciosa** ao mexer no `useFetch` (consumido pelo dashboard) e nos previews — mitigado por
teste de hook cobrindo o cenário token-nulo→preenchido e pela preservação do shape público dos previews.
