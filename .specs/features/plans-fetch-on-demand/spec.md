# Spec — Carregamento sob demanda do catálogo de planos

## Problema
`PlansProvider` é montado na raiz (`App.tsx`) e dispara `GET /app/admin/plans` em
todo login autenticado, para qualquer usuário (inclusive `customer-*`) e em
qualquer rota — gerando chamada indevida ao endpoint admin.

## Objetivo
A chamada ao endpoint de planos só deve ocorrer quando uma tela que realmente
precisa do catálogo aparecer, respeitando o role — não no login.

## Decisão (usuário, 2026-06-03)
Estratégia escolhida: **sob demanda por tela**. O catálogo de planos não é
exclusivo da aba `plans-services`; também alimenta a aba `usage` e os modais de
criar/editar cliente. Restringir só à aba quebraria esses consumidores.

## Requisitos
- **REQ-1**: `PlansProvider` NÃO busca planos automaticamente no login.
- **REQ-2**: A busca só ocorre para staff MJV (`mjv-admin` / `mjv-member`);
  usuários `customer-*` nunca atingem o endpoint admin.
- **REQ-3**: A aba `plans-services` dispara a busca apenas quando o usuário é
  `mjv-admin` e `tab=plans-services` está na URL (gating já existente no
  `SettingsView`, sob `nav.isMjvAdmin`).
- **REQ-4**: A aba `usage`/Monitoramento NÃO dispara busca de planos (decisão
  do usuário, 2026-06-03). A coluna "Plano" do `UsageTable` usa o catálogo se
  já estiver em cache (visita anterior à aba Planos) e, caso contrário, faz
  fallback para `row.plan_id` (comportamento já existente em `planBadgeLabel`).
- **REQ-4b**: Os modais `CreateTenantModal` / `EditTenantInfoModal` (abertos por
  mjv-admin ou mjv-member, inclusive pelo sidebar) disparam a busca ao abrir,
  pois dependem do select de plano/trial.
- **REQ-5**: A busca é idempotente — múltiplos consumidores simultâneos não
  geram fetches duplicados; `createPlan`/`updatePlan` continuam forçando reload.
- **REQ-6**: Troca de sessão (logout/login) invalida o catálogo carregado.

## Arquivos
- `apps/web/src/providers/PlansProvider.tsx` — lazy + `ensureLoaded()` + guarda `useIsMJV` + reset por token.
- `apps/web/src/features/settings/SettingsView.tsx` — gatilho para abas `plans-services`/`usage`.
- `apps/web/src/features/tenants/components/CreateTenantModal.tsx` — `ensureLoaded()` ao abrir.
- `apps/web/src/features/tenants/components/EditTenantInfoModal.tsx` — `ensureLoaded()` ao abrir.
