# Fix: Keycloak User Data Wipe — Tasks

**Design**: `.specs/features/fix-keycloak-partial-put-on-login/design.md`
**Status**: Done

---

## Execution Plan

### Fase 1: Fix de produção + testes (Sequential)

Ambas as tarefas tocam arquivos distintos mas T2 valida T1 — execução sequencial obrigatória.

```
T1 → T2
```

---

## Task Breakdown

### T1: Corrigir PUT parcial em `ensureUserRole()`

**What**: Alterar 2 linhas em `ensureUserRole()` para (1) ampliar o tipo de `user` com index signature e (2) fazer spread do objeto completo no body do PUT, preservando todos os campos do usuário no Keycloak
**Where**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.ts` (linhas 190 e 200)
**Depends on**: None
**Reuses**: Lógica existente de fetch de admin token, headers e idempotência — sem mudança
**Requirement**: KFIX-01, KFIX-02

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] Linha 190: tipo de `user` alterado para `{ attributes?: Record<string, string[]>; [key: string]: unknown }`
- [ ] Linha 200: body do PUT alterado para `JSON.stringify({ ...user, attributes: updatedAttributes })`
- [ ] `pnpm --filter api-auth typecheck` passa sem erros
- [ ] Lógica de idempotência (early return quando role já existe) permanece intacta

**Tests**: none (validação de compilação via typecheck; cobertura de runtime em T2)
**Gate**: build — `pnpm --filter api-auth typecheck`

**Commit**: `fix(auth): preserve full user representation in keycloak PUT on ensureUserRole`

---

### T2: Criar `keycloak-admin.client.spec.ts` com cobertura do fix

**What**: Criar o arquivo de spec para `KeycloakAdminClient`, cobrindo 3 cenários críticos de `ensureUserRole()`: (a) PUT com body completo quando role está ausente, (b) nenhum PUT quando role já está atribuída, (c) usuário sem atributos prévios não lança erro
**Where**: `apps/api-auth/src/infrastructure/keycloak/keycloak-admin.client.spec.ts` (arquivo novo)
**Depends on**: T1
**Reuses**: Padrão `vi.fn()` / `vi.stubGlobal('fetch', ...)` de `email-password-login.use-case.spec.ts`; padrão de env mock via `vi.mock('../../config/env', ...)`
**Requirement**: KFIX-03, KFIX-04

**Tools**:
- MCP: NONE
- Skill: `dev-guided`

**Done when**:
- [ ] Cenário 1 — role ausente: `fetch` é chamado com PUT cujo body inclui `firstName`, `lastName`, `email`, `enabled` **e** `attributes.app_role`
- [ ] Cenário 2 — role já atribuída: nenhuma chamada de PUT `/users/{id}` é disparada (idempotência)
- [ ] Cenário 3 — usuário sem atributos: PUT é disparado com `attributes: { app_role: [roleName] }` sem erro de runtime
- [ ] `pnpm --filter api-auth test` passa com todos os novos testes
- [ ] Contagem de testes: mínimo 3 novos testes passando (sem deleção silenciosa de specs existentes)

**Tests**: unit
**Gate**: quick — `pnpm --filter api-auth test`

**Commit**: `test(auth): add unit tests for ensureUserRole full-body PUT behavior`

---

## Parallel Execution Map

```
Fase 1 (Sequential):
  T1 ──→ T2
```

T2 não pode ser paralelizado com T1 pois depende que o código fixado esteja disponível para ser testado com comportamento correto.

---

## Task Granularity Check

| Task | Escopo | Status |
|---|---|---|
| T1: Fix PUT parcial | 1 arquivo, 2 linhas | ✅ Granular |
| T2: Criar spec `keycloak-admin.client.spec.ts` | 1 arquivo novo, 3 cenários | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagrama mostra | Status |
|---|---|---|---|
| T1 | None | ponto de partida | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |

---

## Test Co-location Validation

> TESTING.md não existe no projeto. Tipo e gate inferidos a partir do padrão observado:
> camada de infraestrutura usa **unit** com `vi.stubGlobal('fetch')` e gate `pnpm --filter api-auth test`.

| Task | Camada criada/modificada | Padrão observado | Task diz | Status |
|---|---|---|---|---|
| T1: Fix `keycloak-admin.client.ts` | Infraestrutura (HTTP client) | unit | none* | ✅ OK — runtime coberto em T2 (merge forward) |
| T2: Criar `keycloak-admin.client.spec.ts` | Spec de infraestrutura | unit | unit | ✅ OK |

> *T1 usa `Tests: none` + gate de compilação (`typecheck`). A cobertura de runtime é feita em T2 (merge forward), estratégia válida quando T2 é sequencial e imediato.

---

## Requirement Traceability → Tasks

| Requirement ID | Task | Status |
|---|---|---|
| KFIX-01 | T1 | Verified |
| KFIX-02 | T1 | Verified |
| KFIX-03 | T2 | Verified |
| KFIX-04 | T2 | Verified |
