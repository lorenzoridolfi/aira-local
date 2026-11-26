# Autenticação via Gateway Trust — api-personas-sinteticas-quali

## Contexto

Atualmente a `api-personas-sinteticas-quali` implementa autenticação própria via JWT HS256 (secret `JWT_SECRET_PERSONAS`), independente do Keycloak. Esse mecanismo está desalinhado com a arquitetura padrão da plataforma.

O padrão em produção (api-gateway → api-app):
1. O **api-gateway** valida o JWT emitido pelo Keycloak via JWKS (RS256, issuer + azp validados)
2. O plugin `tenant-context.ts` limpa headers forjados e injeta headers confiáveis derivados do token:
   - `x-tenant-id` — identificador do tenant
   - `x-app-roles` — CSV de roles (union de `realm_access.roles` + `resource_access[clientId].roles`)
   - `x-user-name` — nome do usuário
3. O **api-app** NÃO valida JWT — confia nos headers propagados pelo gateway (`GatewayContextGuard`)
4. Autorização por role é feita no `RolesGuard` (OR-match contra roles exigidas)

O `tenant-context.ts` já atua em TODAS as rotas autenticadas, incluindo `/personas`. Portanto os headers `x-app-roles`, `x-tenant-id` e `x-user-name` **já chegam** na api-personas. A API só precisa confiar neles.

## Escopo

| ID | Requisito | Prioridade |
|----|-----------|-----------|
| AUTH-01 | Substituir validação JWT HS256 por leitura de headers do gateway (`x-forwarded-user-sub` → `request.user.sub` do gateway, mas no padrão da plataforma usa-se `x-tenant-id` + `x-app-roles`) | Must |
| AUTH-02 | Extrair `sub` do usuário — o gateway propaga `sub` no JWT decoded mas não como header separado. Adicionar header `x-user-sub` no gateway para o proxy de personas (como faz com `x-tenant-id`) | Must |
| AUTH-03 | Extrair `email` do usuário — adicionar header `x-user-email` no gateway derivado do claim `email` do JWT | Must |
| AUTH-04 | Manter header `x-app-roles` disponível na api-personas para autorização futura por role | Should |
| AUTH-05 | Manter header `x-tenant-id` disponível na api-personas para isolamento multi-tenant futuro | Should |
| AUTH-06 | Retornar 401 quando headers de contexto obrigatórios (`x-user-sub`) estiverem ausentes (requisição não passou pelo gateway) | Must |
| AUTH-07 | Remover dependência de `JWT_SECRET_PERSONAS`, `GOOGLE_CLIENT_ID` e lógica de login Google SSO que não será mais usada | Should |
| AUTH-08 | Manter compatibilidade: `get_current_user` continua retornando `CurrentUser` (sub, email, name, picture) | Must |
| AUTH-09 | `get_current_user_id` continua resolvendo o user no banco local e retornando o `id` interno | Must |
| AUTH-10 | Provisionar usuário automaticamente (upsert) no banco local se `sub` não existir — garantir que usuários autenticados pelo Keycloak sejam criados na primeira requisição | Must |

## Headers propagados pelo gateway (já existentes via tenant-context.ts)

| Header | Origem | Conteúdo |
|--------|--------|----------|
| `x-tenant-id` | `claims.tenant_id` ou fallback dev | UUID do tenant |
| `x-app-roles` | `realm_access.roles` ∪ `resource_access[clientId].roles` | CSV de roles Keycloak |
| `x-user-name` | `claims.name` | Nome do usuário |

## Headers a adicionar no gateway (derivados do JWT, injetados no proxy de personas)

| Header | Origem | Conteúdo |
|--------|--------|----------|
| `x-user-sub` | `claims.sub` | Subject (UUID Keycloak do user) |
| `x-user-email` | `claims.email` | Email do usuário |

## Arquivos afetados

### api-gateway
- `apps/api-gateway/src/plugins/auth.helpers.ts` — estender `deriveAuthHeaders` para incluir `x-user-sub` e `x-user-email`
- `apps/api-gateway/src/plugins/tenant-context.ts` — propagar os novos headers + sanitizar no início

### api-personas-sinteticas-quali
- `auth_dependency.py` — reescrever para ler headers do gateway em vez de validar JWT
- `config.py` — remover `JWT_SECRET_PERSONAS`, `GOOGLE_CLIENT_ID`, `JWT_EXPIRE_MINUTES`, `ALLOWED_DOMAIN` (se não usados em outro lugar)
- `schemas.py` — manter `CurrentUser` sem alteração
- `services/auth.py` — remover (login Google não será mais necessário na API)

## Decisões de design

1. **Propagar `sub` e `email` como headers separados** — o api-app não precisa porque usa `x-tenant-id` para identificar contexto, mas a api-personas usa `sub` para associar dados ao usuário no banco local.
2. **Auto-provisioning (upsert)** — necessário porque o banco da api-personas é independente e não tem relação com o banco do api-app. Usuários autenticados pelo Keycloak precisam existir localmente.
3. **Não exigir roles por padrão inicialmente** — priorizar autenticação (quem é o usuário) antes de autorização (o que ele pode fazer). AUTH-04 prepara o terreno.

## Roles Keycloak relevantes

```typescript
// apps/api-app/src/common/roles.ts
export const APP_ROLES = ['mjv-admin', 'customer-admin', 'mjv-member', 'customer-member'] as const;
```

Essas roles já chegam via `x-app-roles`. A api-personas pode usá-las no futuro para restringir acesso a funcionalidades (ex: somente `mjv-admin` pode criar personas de teste).

## Critérios de aceite

- Requisição com JWT Keycloak válido → gateway injeta headers → api-personas identifica usuário → retorna dados normalmente
- Requisição sem token (ou token inválido) → gateway retorna 401 (antes de chegar na api-personas)
- Requisição direta à api-personas (sem headers do gateway) → 401
- Usuário novo (sub não existe no banco local) → auto-provisioning via upsert
- `x-app-roles` chega na api-personas e está disponível para uso futuro
- Nenhum uso residual de `JWT_SECRET_PERSONAS` para autenticação de requisições de API
