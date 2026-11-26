# Contexto — Decisões de gray areas

**Feature:** auth-roles-keycloak-nativas
**Origem:** `docs/seguranca/relatorio-verificacao-roles-keycloak.md` (Recomendação #6 / §4) + endurecimento acoplado.
**Data da discussão:** 2026-06-01

Decisões tomadas com o usuário antes de escrever a spec:

## C-01 — Fonte de verdade das roles
**Decisão:** Ler `resource_access.<client>.roles` (client roles escopadas ao client do `nest-app`),
**não** `realm_access.roles` nem a mescla dos dois.
**Implicação:** As roles `mjv-admin` / `customer-admin` / `mjv-member` / `customer-member` precisam
existir como **client roles** atribuídas ao usuário no Keycloak. O `api-auth`, que hoje atribui
**realm roles** + grava o atributo custom `app_role`, passa a atribuir **client roles**. Alinha com a
validação de `aud`/`azp` contra o client esperado.
**Restrição Keycloak (memória `feedback_keycloak_no_delete`):** o Keycloak MJV é compartilhado — só
mudanças **aditivas**. Atribuir client roles é aditivo. **Não apagar** o mapper/atributo `app_role`;
apenas deixar de lê-lo.

## C-02 — Escopo: migração + hardening completo
**Decisão:** A spec cobre a troca da fonte de roles **e** o endurecimento de segurança acoplado,
**incluindo validar o JWT também no `api-app`**.
Inclui: higienização de headers de entrada no gateway, allowlist `algorithms: ['RS256']`, validação de
`iss` e `aud`/`azp`, e validação de JWT no `api-app` (JWKS própria) com distinção 401 vs 403.

## C-03 — Propagação da lista de roles
**Decisão:** Gateway propaga a lista como header **`x-app-roles`** em **CSV** (separado por vírgula).
O guard do `api-app` faz match em **modo OR** (`requiredRoles` ∩ `rolesDoUsuário` ≠ ∅).

## C-04 — Interplay token × header (resolvido)
Como o `api-app` passa a validar o JWT (C-02), o **token validado é a fonte autoritativa** das roles no
`api-app` (lê `resource_access.<client>.roles` direto do token). O header `x-app-roles` continua sendo
propagado (higienizado) pelo gateway por compatibilidade e para o `x-tenant-id`, mas **não é mais a base
de autorização** do `api-app`. Em rotas/fluxos sem JWT (ex.: `/internal/*`), o header não concede roles
administrativas.
