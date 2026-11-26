# Spec — Card "Espaços" no sidebar controlado por feature flag de workspace

**Status:** Implementado ✓ (T1–T7 completas; gates verdes em api-app/api-auth/web)
**Escopo:** Large (cross-stack: api-app + api-auth + web)
**Data:** 2026-06-14

## Problema

No sidebar, o card "Espaços" (workspaces) só aparece para perfis **não-MJV**
(gate por papel em `apps/web/src/components/shared/AppSidebarMVP.tsx:152`). O
desejado: o card aparece para **todos os perfis** quando o usuário tiver a
**feature flag de workspace ativa**, e não aparece quando o perfil existe mas a
flag está desativada.

## Estado atual (confirmado no código)

- **Fonte das flags (por perfil):**
  - **customer-*** → coluna `public.users.feature_flags` (`Json?` = `FeatureFlag[]`
    `{name,enable}`), `schema.prisma` model `User`.
  - **mjv-*** → `mjv_customer_assignments.feature_flags` (`MjvAssignment`,
    `{name,enable}[]`), **por cliente** — unique `(mjvUserId, customerId)`.
- **mjv é cross-tenant:** o cliente atuado vai no header `x-customer-id` (ex.:
  `apps/web/src/features/research/services/entrevistas-api.ts:31-41`), validado
  contra `mjv_customer_assignments`. O `currentTenantId` (cliente selecionado) é
  estado de runtime no front (TenantSwitcher / sessionStorage).
- **Gateway** já propaga `x-user-sub`, `x-user-email`, `x-tenant-id`, `x-app-roles`
  (`apps/api-gateway/src/plugins/auth.helpers.ts:90`).
- **Refresh já rebusca o usuário** (`refresh-token.usecase.ts:52`) — só não retorna
  as flags hoje.
- **Não existe** a flag canônica `workspaces`, nem resolução do array para mapa, nem
  exposição na autenticação.
- **Frontend:** `useCanUseFeature` é placeholder e retorna `true` sempre
  (`AuthProvider.tsx:284`); DTO de login não traz features.

## Decisões do usuário (gray areas resolvidas)

1. **Escopo:** full-stack — backend expõe as flags, frontend consome.
2. **Cobertura:** card "Espaços" para os 4 perfis (mjv-admin, mjv-member,
   customer-admin, customer-member) **sse** tiverem a flag de workspace ativa.
3. **Fonte por perfil:** customer-* → `users.feature_flags`; mjv-* →
   `MjvAssignment.feature_flags` do **cliente selecionado**.
4. **Injeção:** **tudo vem na autenticação e no refresh** — nenhum endpoint extra.
   - customer-*: `user.feature_flags` (mapa único — tenant fixo).
   - mjv-*: `user.feature_flags_by_customer` (mapa `customerId → flags`, com **todos**
     os assignments do usuário). O front resolve pelo `currentTenantId` em runtime,
     sem nova request ao trocar de cliente.
5. **mjv-* sem cliente selecionado:** card "Espaços" **não aparece** (sem cliente não
   há assignment a resolver).
6. **Default:** flag de workspace **ligada por default** (default-on); só some com
   item explícito `{name:'workspaces', enable:false}`. Para mjv, cliente **sem**
   assignment também é default-on (uma vez que um cliente esteja selecionado).

## Requisitos

- **R1** — Flag canônica `workspaces` reconhecida pelo sistema.
- **R2** — Helper puro converte `FeatureFlag[] | null` → `Record<string,boolean>`,
  com `workspaces` default-on (true quando ausente; false só com item explícito).
- **R3** — api-app resolve por perfil e inclui no `AppUser` (endpoints internos
  `/internal/users/*`):
  - customer-*: `featureFlags` (de `users.feature_flags`).
  - mjv-*: `featureFlagsByCustomer` (de **todos** os `MjvAssignment` do usuário —
    requer novo `findAllByMjvUser`).
- **R4** — Login **e** refresh da api-auth incluem as flags no objeto `user`.
- **R5** — Frontend: `User` ganha `features` e `featuresByCustomer`;
  `useCanUseFeature('workspaces')` resolve por perfil + `currentTenantId`:
  - customer-*: `features['workspaces'] ?? true`.
  - mjv-*: sem cliente → `false`; com cliente C →
    `featuresByCustomer[C]?.['workspaces'] ?? true`.
- **R6** — Card "Espaços" no sidebar renderiza **sse** `useCanUseFeature('workspaces')`.
  MJV mantém "Clientes" e **ganha** "Espaços" quando a flag resolve true.
- **R7** — Sem regressão nas demais flags (`generate_personas`, `run_quali`,
  `create_workspace`): permanecem permissivas enquanto não revogadas.

## Não-objetivos (fora de escopo)

- Combinar `Plan.featureFlags`/overlays de membro com as fontes acima.
- UI de administração para ligar/desligar a flag de workspace.
- Unificar naming legado (`Personas`/`Pesquisa Quali`).
- Endpoint dedicado tenant-scoped (`/me/features`) — descartado por decisão #4.

## Observações / riscos

- **Tamanho do payload (mjv):** `feature_flags_by_customer` cresce com o número de
  assignments do usuário. Como default-on cobre clientes sem assignment, só é
  necessário enviar os assignments existentes (esparsos). mjv-admin com muitos
  assignments → payload maior; aceitável, monitorar.

## Verificação (gates)

- api-app: `pnpm --filter @aira/api-app test`.
- api-auth: `pnpm --filter @aira/api-auth test`.
- web: `pnpm --filter @aira/web test` + `typecheck`.

Ver `design.md` e `tasks.md`.
