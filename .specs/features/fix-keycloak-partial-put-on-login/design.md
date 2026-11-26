# Fix: Keycloak User Data Wipe — Design

**Spec**: `.specs/features/fix-keycloak-partial-put-on-login/spec.md`
**Status**: Draft

---

## Architecture Overview

A correção é cirúrgica e não altera arquitetura. O fluxo de login do usuário customer permanece idêntico; apenas a operação interna de `ensureUserRole()` passa a enviar a representação completa do usuário no PUT, em vez de um body parcial.

```mermaid
sequenceDiagram
    participant UC as EmailPasswordLoginUseCase
    participant KA as KeycloakAdminClient
    participant KC as Keycloak Admin API

    UC->>KA: ensureUserRole(userId, 'customer-member')
    KA->>KC: GET /users/{userId}/role-mappings/realm
    KC-->>KA: [] (sem role)
    KA->>KC: GET /users/{userId}/role-mappings/realm/available
    KC-->>KA: [{ id, name: 'customer-member' }]
    KA->>KC: POST /users/{userId}/role-mappings/realm
    KC-->>KA: 204

    KA->>KC: GET /users/{userId}
    KC-->>KA: { firstName, lastName, email, attributes, ... }

    Note over KA: ✅ FIX: spread user completo no PUT
    KA->>KC: PUT /users/{userId} { ...user, attributes: { app_role: [...] } }
    KC-->>KA: 204
    KA-->>UC: void
```

---

## Code Reuse Analysis

### Componentes existentes utilizados

| Componente | Localização | Como usar |
|---|---|---|
| `KeycloakAdminClient` | `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` | Modificar apenas `ensureUserRole()` — nenhuma nova classe |
| Padrão de spec com `vi.fn()` | `apps/api-auth/src/application/use-cases/*.spec.ts` | Replicar para o novo `keycloak-admin.client.spec.ts` |
| `fetch` mock global | Padrão do Vitest | Usar `vi.stubGlobal('fetch', ...)` para simular respostas HTTP |

### Pontos de integração

| Sistema | Método |
|---|---|
| Keycloak Admin REST API | `PUT /admin/realms/{realm}/users/{id}` — requer body completo |
| `EmailPasswordLoginUseCase` | Chama `ensureUserRole()` — sem mudança de contrato |

---

## Componentes

### `KeycloakAdminClient.ensureUserRole()` — correção

- **Purpose**: Garantir que o usuário tenha o role Keycloak correto **sem sobrescrever** a representação existente
- **Location**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts:147–205`
- **Mudanças**:
  - Linha 190: ampliar o tipo de `user` para capturar campos além de `attributes`
  - Linha 200: spread do objeto `user` completo no body do PUT
- **Sem mudança de interface**: assinatura `ensureUserRole(userId, roleName): Promise<void>` permanece igual
- **Dependencies**: nenhuma nova dependência
- **Reuses**: lógica de token admin, headers e idempotência existentes sem alteração

**Antes (bug):**
```typescript
const user = (await userRes.json()) as { attributes?: Record<string, string[]> };

const updatedAttributes = {
  ...(user.attributes ?? {}),
  app_role: [roleName],
};

body: JSON.stringify({ attributes: updatedAttributes }),
```

**Depois (fix):**
```typescript
const user = (await userRes.json()) as {
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
};

const updatedAttributes = {
  ...(user.attributes ?? {}),
  app_role: [roleName],
};

body: JSON.stringify({ ...user, attributes: updatedAttributes }),
```

---

### `keycloak-admin.client.spec.ts` — novo arquivo de teste

- **Purpose**: Validar que `ensureUserRole()` envia a representação completa no PUT e que o caminho idempotente não dispara PUT
- **Location**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.spec.ts`
- **Padrão**: `vi.stubGlobal('fetch', vi.fn())` para interceptar chamadas HTTP, seguindo convenção Vitest do projeto
- **Dependencies**: apenas `vitest` e o próprio `KeycloakAdminClient`
- **Reuses**: padrão de mock de fetch já usado implicitamente em outros specs

**Cenários cobertos:**

| Cenário | Verificação |
|---|---|
| Role ausente → executa PUT | Body do PUT contém `firstName`, `lastName`, `email`, `enabled` + `app_role` atualizado |
| Role já atribuída → idempotente | Nenhuma chamada `PUT /users/{id}` é disparada |
| Usuário sem atributos prévios | PUT enviado com `attributes: { app_role: [roleName] }` sem erro |

---

## Data Models

### Keycloak User Representation (parcial, campos relevantes)

```typescript
interface KeycloakUserRepresentation {
  id?: string;
  username?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  enabled?: boolean;
  emailVerified?: boolean;
  federatedIdentities?: Array<{
    identityProvider: string;
    userId: string;
    userName: string;
  }>;
  attributes?: Record<string, string[]>;
  [key: string]: unknown; // campos extras do Keycloak não mapeados
}
```

O type no código usa `[key: string]: unknown` ao invés da interface nomeada para evitar uma nova abstração desnecessária — o objeto é usado apenas localmente em `ensureUserRole()`.

---

## Error Handling Strategy

| Cenário de erro | Tratamento | Impacto |
|---|---|---|
| GET `/users/{id}` falha ao buscar user completo | `throw new Error(...)` — já existente, sem mudança | Login falha com `UserProvisioningError` |
| PUT com body completo retorna erro | `throw new Error(...)` — já existente, sem mudança | Login falha com `UserProvisioningError` |
| `user` retorna `null` do JSON | `{ ...user }` → spread de null vira objeto vazio; `attributes: updatedAttributes` ainda é enviado | Sem regressão — comportamento já seguro |

---

## Tech Decisions

| Decisão | Escolha | Rationale |
|---|---|---|
| Tipo do `user` | `{ attributes?: ...; [key: string]: unknown }` inline | Evita criar interface nomeada para uso local; index signature captura todos os campos sem tipagem exaustiva |
| Criar novo spec vs. adicionar no use-case spec | Novo `keycloak-admin.client.spec.ts` | O bug está na camada de infraestrutura; testa diretamente o HTTP client sem passar pelo use-case |
| Não usar `PATCH` no lugar de `PUT` | Manter `PUT` | A API Admin do Keycloak não suporta PATCH para `/users/{id}` em todas as versões |

---

## Requirement Traceability → Design

| Requirement ID | Componente | Status |
|---|---|---|
| KFIX-01 | `ensureUserRole()` — spread `...user` no PUT body | In Design |
| KFIX-02 | `ensureUserRole()` — idempotência via early return (sem mudança) | In Design |
| KFIX-03 | `keycloak-admin.client.spec.ts` — teste do body completo | In Design |
| KFIX-04 | `keycloak-admin.client.spec.ts` — teste de idempotência sem PUT | In Design |
