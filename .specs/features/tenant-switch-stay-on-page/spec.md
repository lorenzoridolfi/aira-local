# Spec — Permanecer na página ao trocar de cliente no TenantSwitcher

**Status:** Implementado ✓ (6 testes passam, typecheck limpo)
**Escopo:** Medium (1 arquivo de produção + 1 de teste)
**Data:** 2026-06-14

## Problema

No front-end (`apps/web`), ao selecionar um cliente no `TenantSwitcher`, o sistema
sempre redireciona para a lista de espaços (`/workspaces`), tirando o usuário da
página em que estava. O esperado é permanecer na página atual, apenas trocando o
contexto de cliente — ex.: estando na tela de pesquisa/entrevistas, continuar nela
com os dados do novo cliente.

## Causa raiz

`apps/web/src/components/shared/TenantSwitcher.tsx:64-67`

```ts
const handleSelect = (id: string) => {
  setCurrentTenant(id);
  navigate('/workspaces'); // ← navegação fixa, ignora a rota atual
};
```

`setCurrentTenant` já atualiza o contexto + `sessionStorage`. O `navigate('/workspaces')`
é o único responsável pelo redirecionamento indevido.

## Requisitos

- **R1** — Ao selecionar um cliente, o contexto do tenant é atualizado
  (`setCurrentTenant`) e o usuário **permanece na rota atual** (telas de seção/lista
  como `/quali`, `/quali/research`, `/chat`, `/personas`, `/workspaces`, etc.).
- **R2** — Quando a rota atual for um **detalhe preso ao cliente anterior**, recuar
  para a lista/raiz da seção (evitar 404 / dados do cliente errado):
  - `/workspaces/:id` → `/workspaces`
  - `/settings/tenant/:tenantId` → `/settings`
  - (rotas `/workspaces` e `/settings` sem segmento extra **não** recuam)
- **R3** — `handleExit` ("Sair do Admin MJV") **permanece inalterado**: continua
  limpando o tenant e indo para `/settings/dashboard`. (Decisão do usuário —
  fora do escopo do bug.)

## Decisões (gray areas resolvidas com o usuário)

1. Rotas de detalhe presas ao tenant antigo → **fallback para a lista da seção** (R2).
2. `handleExit` → **manter como está** (R3).

## Abordagem

Em `TenantSwitcher.tsx`, usar `useLocation()` para inspecionar o `pathname` atual.
Uma função pura `tenantScopedFallback(pathname)` retorna a rota de recuo quando a
rota é um detalhe preso a tenant, ou `null` para permanecer:

```ts
function tenantScopedFallback(pathname: string): string | null {
  if (/^\/workspaces\/[^/]+/.test(pathname)) return '/workspaces';
  if (/^\/settings\/tenant\/[^/]+/.test(pathname)) return '/settings';
  return null;
}

const handleSelect = (id: string) => {
  setCurrentTenant(id);
  const fallback = tenantScopedFallback(location.pathname);
  if (fallback) navigate(fallback);
};
```

## Verificação

- **Teste novo** `TenantSwitcher.test.tsx` (vitest + @testing-library/react):
  - selecionar cliente em rota de seção (ex.: `/quali`) → `setCurrentTenant`
    chamado e **sem** navegação.
  - selecionar cliente em `/workspaces/abc` → navega para `/workspaces`.
  - selecionar cliente em `/settings/tenant/abc` → navega para `/settings`.
  - selecionar cliente em `/workspaces` (lista) → **sem** navegação.
- **Gate:** `pnpm --filter @aira/web test` e `pnpm --filter @aira/web typecheck` passam.

## Fora de escopo

- Reset/invalidação de estado em memória por tenant (ReviewProvider, caches de
  dados do cliente anterior). Não reportado; tratável depois se necessário.
- Comportamento do `handleExit`.
