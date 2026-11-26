# Fix: Keycloak User Data Wipe on Non-MJV Login

## Problem Statement

Quando um usuário não-MJV (customer) faz login pela primeira vez — ou em qualquer login onde ele ainda não tenha a role `customer-member` atribuída no Keycloak —, o método `ensureUserRole()` executa um `PUT /admin/realms/{realm}/users/{id}` enviando **apenas** `{ attributes: updatedAttributes }`. A API Admin do Keycloak interpreta esse PUT como substituição completa da representação do usuário, zerando todos os campos ausentes no body: `firstName`, `lastName`, `federatedIdentities`, `emailVerified`, `enabled` e outros atributos já existentes.

O resultado é a corrupção silenciosa do perfil do usuário no Keycloak imediatamente após o primeiro login bem-sucedido.

## Goals

- [ ] O `ensureUserRole()` nunca deve apagar dados do usuário no Keycloak ao atualizar o `app_role`
- [ ] A operação deve ser idempotente: múltiplos logins não devem alterar dados além do que é necessário

## Out of Scope

| Feature | Reason |
|---------|--------|
| Refatorar toda a camada Keycloak | Mudança de escopo excessivo para um bug fix pontual |
| Migrar usuários já corrompidos | Tarefa de operações/infra, fora do escopo desta spec |
| Alterar o fluxo de login de usuários MJV | Não afetados — seguem caminho diferente (`google-verify`) |

---

## User Stories

### P1: Preservação de dados do usuário no Keycloak ao fazer login ⭐ MVP

**User Story**: Como usuário customer, quero que meu login não corrompa meu perfil no Keycloak, para que meus dados (nome, email verificado, identidades federadas, etc.) permaneçam íntegros.

**Why P1**: É o core do bug — todo usuário customer na sua primeira sessão sofre corrupção silenciosa do perfil.

**Acceptance Criteria**:

1. WHEN `ensureUserRole()` é chamado para atribuir `customer-member` a um usuário THEN o sistema SHALL incluir a representação completa do usuário no body do PUT, preservando todos os campos existentes
2. WHEN `ensureUserRole()` atualiza o atributo `app_role` THEN o sistema SHALL manter `firstName`, `lastName`, `email`, `username`, `enabled`, `emailVerified` e `federatedIdentities` com seus valores originais
3. WHEN um usuário customer faz login múltiplas vezes THEN o sistema SHALL não modificar campos do perfil já corretos no Keycloak (idempotência total)

**Independent Test**: Criar um usuário customer no Keycloak com firstName/lastName preenchidos → fazer login via `POST /auth/login` → verificar via Admin API que firstName e lastName estão intactos após o login

---

### P2: Cobertura de teste unitário para o comportamento correto do PUT

**User Story**: Como desenvolvedor, quero um teste unitário que valide que o body do PUT inclui a representação completa do usuário, para evitar regressão futura.

**Why P2**: Sem teste, a correção pode ser revertida inadvertidamente. O bug existia exatamente por falta de validação do body enviado ao Keycloak.

**Acceptance Criteria**:

1. WHEN `ensureUserRole()` é chamado e o role ainda não está atribuído THEN o teste SHALL verificar que o body do PUT contém todos os campos do usuário (`firstName`, `lastName`, `email`, `enabled`, `emailVerified`) além do atributo `app_role` atualizado
2. WHEN `ensureUserRole()` é chamado e o role já está atribuído THEN o teste SHALL verificar que nenhum PUT é disparado (caminho idempotente não altera dados)

---

## Edge Cases

- WHEN o usuário no Keycloak não tem nenhum atributo prévio (`attributes: null`) THEN o sistema SHALL inicializar com `{ app_role: [roleName] }` sem lançar erro
- WHEN a busca do usuário retorna campos parciais (sem `firstName` p. ex.) THEN o sistema SHALL enviar o objeto como recebido, sem adicionar campos ausentes
- WHEN o PUT ao Keycloak retorna 204 THEN o sistema SHALL considerar a operação bem-sucedida (sem lançar erro)

---

## Root Cause

**Arquivo:** `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts`  
**Linha:** 197–201  

```typescript
// ❌ BUG: envia apenas attributes, apaga todo o resto
const updateRes = await fetch(`${this.adminBase}/users/${userId}`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({ attributes: updatedAttributes }),
});
```

**Fix:**

```typescript
// ✅ CORRETO: spread do objeto completo do usuário
const updateRes = await fetch(`${this.adminBase}/users/${userId}`, {
  method: 'PUT',
  headers,
  body: JSON.stringify({ ...user, attributes: updatedAttributes }),
});
```

O tipo de `user` (linha 190) também deve ser atualizado de `{ attributes?: Record<string, string[]> }` para incluir os demais campos da representação Keycloak:

```typescript
const user = (await userRes.json()) as {
  attributes?: Record<string, string[]>;
  [key: string]: unknown;
};
```

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|----------------|-------|-------|--------|
| KFIX-01 | P1: Preservação de dados — full PUT body | Execute | Pending |
| KFIX-02 | P1: Idempotência — sem modificações redundantes | Execute | Pending |
| KFIX-03 | P2: Teste unitário — validação do body do PUT | Execute | Pending |
| KFIX-04 | P2: Teste unitário — caminho idempotente não faz PUT | Execute | Pending |

---

## Success Criteria

- [ ] Usuário customer faz login e seu perfil Keycloak mantém todos os campos originais
- [ ] Testes unitários de `ensureUserRole()` passam e cobrem o corpo do PUT
- [ ] Nenhuma regressão nos testes existentes de `email-password-login`, `forgot-password` e `reset-password`
