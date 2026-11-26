# Feature flags da autenticação: atributo único, plano e camelCase

## Problem Statement

A resposta `user` dos endpoints de autenticação (`POST /auth/login`, `POST /auth/google`,
`POST /auth/refresh`) carrega as feature flags de forma inconsistente: (a) **duplicadas** em camelCase
(`featureFlags`) **e** snake_case (`feature_flags`) ao mesmo tempo, e (b) em **dois atributos de
formatos diferentes** — `featureFlags` (plano) para customer-*/admin e `featureFlagsByCustomer`
(mapa por cliente) para mjv-*. Queremos **um único** atributo `featureFlags` em camelCase, no
**formato plano** já resolvido para o **contexto efetivo** (o tenant atual).

## Goals

- [ ] Contrato HTTP de auth expõe **um único** `featureFlags: Record<flag, boolean>` (camelCase).
- [ ] Removidos do contrato: `feature_flags`, `feature_flags_by_customer` e `featureFlagsByCustomer`.
- [ ] Backend resolve as flags **planas efetivas** para o tenant do contexto (próprio tenant p/ customer; cliente selecionado p/ mjv).
- [ ] mjv-* re-resolve as flags ao trocar de cliente (via `/auth/refresh` com o tenant selecionado).
- [ ] Comportamento observável das gates inalterado (inclui mjv sem cliente ⇒ `workspaces` negada).
- [ ] Testes de api-app, api-auth e web atualizados e verdes.

## Out of Scope

| Feature | Reason |
| --- | --- |
| UI/endpoints de **gerenciamento** de flags (settings/admin) | Superfície de API distinta; usa DTOs próprios. |
| Flags como claim no JWT | Decisão existente: flags vêm do corpo, não do token. |
| Endpoint GET dedicado de flags por tenant | Descartado pelo usuário; usaremos `/auth/refresh` com o tenant. |
| Push/tempo real de flags alteradas por outro admin na sessão | Reflete no próximo refresh/troca (igual a hoje). |

---

## User Stories

### P1: Contrato único `featureFlags` plano e camelCase ⭐ MVP

**User Story**: Como consumidor da API de auth, quero um único `featureFlags` plano em camelCase para um contrato inequívoco, sem duplicação e sem variar o formato por perfil.

**Acceptance Criteria**:
1. WHEN login/google/refresh é bem-sucedido THEN `user.featureFlags` SHALL ser `Record<flag, boolean>` (plano, camelCase).
2. WHEN qualquer resposta de auth é serializada THEN ela SHALL NOT conter `feature_flags`, `feature_flags_by_customer` nem `featureFlagsByCustomer`.
3. WHEN o contexto não resolve flags (mjv sem cliente / sem assignment) THEN `featureFlags` SHALL ser omitido do corpo.

**Independent Test**: `POST /auth/login` (customer) → corpo só com `featureFlags` plano; nenhum atributo legado.

---

### P1: Resolução efetiva por tenant ⭐ MVP

**User Story**: Como usuário, quero que `featureFlags` reflita as flags do meu contexto atual (meu tenant, ou o cliente que o mjv selecionou).

**Acceptance Criteria**:
1. WHEN um customer-*/admin autentica THEN `featureFlags` SHALL ser resolvido do próprio tenant.
2. WHEN um mjv-* refaz auth com `x-customer-id: X` E possui assignment em X THEN `featureFlags` SHALL ser as flags efetivas de X.
3. WHEN um mjv-* refaz auth com `x-customer-id: X` E **não** possui assignment em X THEN `featureFlags` SHALL ser omitido (não vaza flags de cliente alheio).
4. WHEN um mjv-* autentica sem cliente selecionado THEN `featureFlags` SHALL ser omitido.

**Independent Test**: refresh com header de um cliente do mjv → flags daquele cliente; com cliente sem assignment → vazio.

---

### P1: Front re-resolve flags ao trocar de cliente ⭐ MVP

**User Story**: Como usuário mjv, quero que as gates atualizem ao trocar de cliente, sem relogar.

**Acceptance Criteria**:
1. WHEN `setCurrentTenant(id)` é chamado THEN o front SHALL chamar `/auth/refresh` com `x-customer-id: id` e atualizar `user.features`.
2. WHEN `setCurrentTenant(null)` é chamado THEN o front SHALL recarregar sem o header (flags vazias) e a gate `workspaces` SHALL ficar negada.
3. WHEN o boot ocorre com um tenant em `sessionStorage` THEN o refresh de init SHALL enviar `x-customer-id` correspondente.
4. WHEN trocas de cliente ocorrem em sequência rápida THEN o front SHALL evitar refresh concorrente (latest-wins), sem estado inconsistente.

**Independent Test**: como mjv, alternar entre dois clientes e ver `useCanUseFeature('workspaces')` mudar conforme as flags de cada um.

---

## Edge Cases
- WHEN `featureFlags` é `undefined` THEN a chave SHALL ser omitida do JSON (sem `null`).
- WHEN um refresh não traz `user` (legado/edge) THEN o front SHALL preservar as flags vigentes.
- WHEN mjv-* perde o assignment do tenant selecionado THEN o refresh seguinte SHALL retornar vazio e as gates caem para default-on / `workspaces` negada.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| FFAUTH-01 | Contrato único plano camelCase | Tasks | Pending |
| FFAUTH-02 | Sem atributos legados no contrato | Tasks | Pending |
| FFAUTH-03 | Resolução efetiva customer/admin | Tasks | Pending |
| FFAUTH-04 | Resolução efetiva mjv por tenant + autorização | Tasks | Pending |
| FFAUTH-05 | Header `x-customer-id` plumbado em /auth/* | Tasks | Pending |
| FFAUTH-06 | Front re-resolve ao trocar de cliente (latest-wins) | Tasks | Pending |
| FFAUTH-07 | Gates com comportamento inalterado (mjv sem tenant ⇒ workspaces off) | Tasks | Pending |

**Coverage:** 7 total, a mapear em tasks.

---

## Success Criteria
- [ ] Nenhuma chave `feature_flags`/`feature_flags_by_customer`/`featureFlagsByCustomer` em qualquer resposta de `/auth/*`.
- [ ] `pnpm test` verde em `api-app`, `api-auth` e `web` (arquivos afetados).
- [ ] mjv alterna clientes e as gates refletem as flags do cliente atual.
