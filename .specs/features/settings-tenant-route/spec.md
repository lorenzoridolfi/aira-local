# Settings Tenant Route Specification

## Problem Statement

A página de drill-in de cliente em `/settings` usa um query param (`?tenantId=<uuid>`) para identificar o tenant ativo. Esse formato é inconsistente com as demais rotas do Settings, que já migraram para path segments (`/settings/dashboard`, `/settings/internals`, etc.). URLs com query params são menos semânticas, dificultam deeplinks e não seguem o padrão RESTful adotado pelo projeto.

## Goals

- [ ] Migrar o drill-in de cliente para path segment: `/settings/tenant/<uuid>`
- [ ] Manter compatibilidade reversa: URLs legacy `?tenantId=` e `?clienteId=` redirecionam automaticamente para o novo path

## Out of Scope

| Feature | Reason |
| ------- | ------- |
| Alterar o modelo de dados ou API | Mudança puramente de roteamento frontend |
| Migrar `?tab=` para path | Fora do escopo desta iteração |
| Alterar `/settings/internals` | Já é path segment, não precisa de alteração |

---

## User Stories

### P1: Drill-in de cliente via path segment ⭐ MVP

**User Story**: Como usuário mjv-admin ou mjv-member, quero acessar a página de um cliente via URL `/settings/tenant/<uuid>` para que o deeplink seja semântico e consistente com o resto da navegação do Settings.

**Why P1**: É o objetivo central da feature — sem isso nada funciona.

**Acceptance Criteria**:

1. WHEN usuário navega para `/settings/tenant/<uuid>` THEN sistema SHALL renderizar o `SettingsView` com o drill-in do cliente identificado por `<uuid>`
2. WHEN usuário clica em um cliente na sidebar THEN sistema SHALL navegar para `/settings/tenant/<uuid>` (não mais `?tenantId=`)
3. WHEN usuário clica em uma linha da tabela de uso global THEN sistema SHALL navegar para `/settings/tenant/<uuid>`
4. WHEN `<uuid>` não corresponde a nenhum tenant do scope THEN sistema SHALL renderizar o `SettingsView` sem drill-in ativo (mesmo comportamento atual para tenantId inválido)

**Independent Test**: Navegar diretamente para `/settings/tenant/<uuid-válido>` e verificar que o drill-in do cliente abre corretamente.

---

### P2: Redirect automático de URLs legacy

**User Story**: Como usuário com um deeplink antigo (`?tenantId=` ou `?clienteId=`), quero ser redirecionado automaticamente para a nova URL para que links salvos continuem funcionando.

**Why P2**: Existem links/bookmarks com o formato antigo e o próprio `BulkInviteMembersModal` documenta a URL legacy em comentário.

**Acceptance Criteria**:

1. WHEN usuário acessa `/settings?tenantId=<uuid>` THEN sistema SHALL redirecionar (replace) para `/settings/tenant/<uuid>`
2. WHEN usuário acessa `/settings?clienteId=<uuid>` THEN sistema SHALL redirecionar (replace) para `/settings/tenant/<uuid>`
3. WHEN redirect ocorre THEN sistema SHALL usar `replace: true` (não empurra entrada no histórico)

**Independent Test**: Acessar `/settings?tenantId=<uuid-válido>` e verificar que a URL muda para `/settings/tenant/<uuid>` sem nova entrada no histórico.

---

## Edge Cases

- WHEN `<uuid>` na URL é inválido ou não pertence ao scope do usuário THEN sistema SHALL renderizar sem drill-in (comportamento atual mantido — `realTenant` fica `null`)
- WHEN usuário está em `/settings/tenant/<uuid>` e clica em uma tab MJV (dashboard, uso) THEN sistema SHALL navegar para a rota da tab, saindo do contexto de tenant
- WHEN dois effects de redirect (legacy `?mjvTeam=mjv` e legacy `?tenantId=`) existem simultaneamente na URL THEN cada effect trata seu próprio parâmetro de forma independente (sem conflito)

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| STR-01 | P1: Rota nova no App.tsx | - | Verified |
| STR-02 | P1: `tenantIdParam` lido de `params.tenantId` | - | Verified |
| STR-03 | P1: `setActiveTenant` navega para path | - | Verified |
| STR-04 | P1: `UsoGlobalView` usa path | - | Verified |
| STR-05 | P2: Redirect legacy `?tenantId=` → path | - | Verified |
| STR-06 | P2: Redirect legacy `?clienteId=` → path | - | Verified |

**ID format:** `STR-NN` (Settings Tenant Route)
**Coverage:** 6 total, 6 verificados ✅

---

## Success Criteria

- [x] `/settings/tenant/<uuid>` renderiza o drill-in do cliente corretamente
- [x] Navegação via sidebar e tabela de uso global usa o novo path
- [x] `/settings?tenantId=<uuid>` redireciona para `/settings/tenant/<uuid>` automaticamente
- [x] `pnpm -F web typecheck` passa sem erros
