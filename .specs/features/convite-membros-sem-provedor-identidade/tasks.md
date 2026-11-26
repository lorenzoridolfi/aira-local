# Convite de membros sem provedor de identidade — Tasks

**Spec**: `.specs/features/convite-membros-sem-provedor-identidade/spec.md`
**Context**: `.specs/features/convite-membros-sem-provedor-identidade/context.md`
**Design**: não há — sem decisão arquitetural nova. O contrato da porta está na spec, seção
"Contrato novo da porta de provisionamento".
**Status**: In Progress — **OD1 = A** (resolvida em 2026-08-18)
**Branch**: `fix/convite-membros-sem-provedor-identidade`

## Baseline medido (2026-08-18)

```
cd apps/api-app && pnpm test
→ Test Files 148 passed (148) · Tests 1294 passed (1294) · 10,71s
```

> ⚠️ O `.specs/codebase/TESTING.md:12` registra **129 arquivos / 964 testes** (medido 12/08).
> A medição de hoje é **148 / 1294**. O próprio TESTING.md manda confiar na medição e atualizar
> a tabela — isso vira a última task (T11). Todo "test count" abaixo parte de **1294**.

**Gate quick** (todas as tasks): `cd apps/api-app && pnpm test`
**Gate build** (fim da fase 4): `cd apps/api-app && pnpm test && pnpm typecheck`

> `pnpm lint` está fora dos gates: `eslint .` está quebrado em todo o repo (ESLint 9 sem flat
> config) — pré-existente, documentado em `remover-keycloak/SUMMARY.md`.

---

## Execution Plan

### Fase 1 — Contrato da porta (sequencial)

```
T1 → T2
```

### Fase 2 — Persistência e regressão (paralelo, independentes de tudo)

```
T3 ─┐
T4 ─┼──  (sem dependências; podem começar junto com T1)
T9 ─┘
```

### Fase 3 — Use cases

```
T1 ──→ T5 ──→ T6 ──→ T7
                ↑      ↑
       T2 ──────┘      │
       T4 ─────────────┘

T2 ─┐
T3 ─┼──→ T8   [P] com T6/T7 — arquivo diferente
T5 ─┘
```

### Fase 4 — Fechamento (sequencial)

```
T6, T7, T8 ──→ T10 ──→ T11
```

---

## Task Breakdown

### T1: Trocar o retorno da porta por um resultado discriminado

**What**: Substituir `AdminProvisionResult` por `AdminProvisionOutcome` (união discriminada por
`provisioned`) em `IUserProvisionPort.provisionAdminUser`.
**Where**: `apps/api-app/src/application/ports/user-provision.port.ts`
**Depends on**: None
**Reuses**: o próprio arquivo — `AdminProvisionResult` vira o ramo `provisioned: true`
**Requirement**: CPI-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `AdminProvisionOutcome` exportado exatamente como na spec (ramo `true` com
      `keycloakId`/`tempPassword`/`resetLink`; ramo `false` com `reason: 'provider-unavailable'`)
- [ ] `AdminProvisionResult` mantido como alias do ramo `provisioned: true` (retrocompat dos 4
      arquivos que o importam)
- [ ] `pnpm typecheck` aponta **apenas** os 2 use cases de destino (T6/T7 e T8) — nenhum outro
      consumidor quebra

**Tests**: none (arquivo só de tipos)
**Gate**: quick

---

### T2: Classificar a falha do upstream no `AuthProvisionClient`

**What**: O client deixa de lançar em qualquer `!res.ok`: classifica `404/501/502/503/504` e
falha de rede como `{ provisioned: false, reason: 'provider-unavailable' }`, e lança apenas nos
demais casos — com mensagem **sem** corpo de upstream.
**Where**: `apps/api-app/src/infrastructure/auth/auth-provision.client.ts` (modificar) ·
`apps/api-app/src/infrastructure/auth/auth-provision.client.spec.ts` (**criar** — hoje não existe
spec para este client)
**Depends on**: T1
**Reuses**: padrão de spec de `apps/api-auth/src/infrastructure/app/app-provision.client.spec.ts`
(`vi.stubGlobal('fetch', ...)` + helper `jsonResponse`)
**Requirement**: CPI-01, CPI-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `404`, `501`, `502`, `503`, `504` → `{ provisioned: false }`, com `logger.warn` (não `error`)
- [ ] `fetch` que lança (rede/DNS/timeout) → `{ provisioned: false }`, com `logger.warn`
- [ ] `200` → `{ provisioned: true, ... }`, inalterado
- [ ] `400`, `401`, `403`, `409`, `500` e corpo ilegível → **lança**, e a mensagem do erro
      **não** contém o path da rota, o corpo do upstream nem o nome do serviço
- [ ] O log de erro pode conter status e corpo (é log, não resposta); o `Error.message`, não
- [ ] Spec novo com **≥ 9 testes** (5 status tolerados + rede + 200 + 2 de erro inesperado)
- [ ] Gate quick passa · test count ≥ **1303**

**Tests**: unit (`api-app infrastructure`)
**Gate**: quick

---

### T3: `createForTenant` aceita `keycloakId` nulo [P]

**What**: A assinatura passa a aceitar `keycloakId: string | null` e o `findUnique({ where: {
keycloakId } })` é **pulado** quando `null`.
**Where**: `apps/api-app/src/infrastructure/prisma/user.repository.ts:134-146` (modificar)
**Depends on**: None
**Reuses**: o fallback por e-mail dentro do tenant já existente (linhas 159-175) — ele é quem
passa a garantir a idempotência quando não há `keycloakId`
**Requirement**: CPI-11

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `keycloakId: null` **não** dispara `findUnique` (senão o Prisma casaria com qualquer
      usuário sem provedor — é o defeito que esta task previne)
- [ ] Dois usuários com `keycloakId: null` no mesmo tenant não colidem
- [ ] `keycloakId: string` mantém o comportamento atual, incluindo o atalho cross-tenant
- [ ] Teste de repositório cobrindo os 3 casos
- [ ] Gate quick passa · test count ≥ **1297**

**Tests**: unit (`api-app infrastructure`)
**Gate**: quick

---

### T4: Criar usuário MJV localmente no `UserRepository` [P] — ✅ **OD1=A confirmada, no escopo**

**What**: Novo método `createMjvUser({ email, name, role })` que deriva o tenant do domínio do
e-mail, faz upsert do `Tenant` e cria o `User` com `keycloakId: null` — idempotente por e-mail.
**Where**: `apps/api-app/src/infrastructure/prisma/user.repository.ts` (adicionar) ·
`apps/api-app/src/domain/mjv-assignment/mjv-member.repository.ts` **não** muda
**Depends on**: None
**Reuses**: `tenantFromEmail()` (`user.repository.ts:42`) e o bloco `tenant.upsert` +
`withTenant` de `upsert()` (linhas 53-58) · `defaultOffFeatureFlags()` para e-mail MJV
(linha 89), preservando a paridade de flags
**Requirement**: CPI-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Tenant do domínio (`mjv.com.br` → slug `mjv`) criado ou reaproveitado
- [ ] `User` criado com `appRole` recebido, `keycloakId: null` e `featureFlags` de MJV
- [ ] Chamada repetida com o mesmo e-mail devolve o existente (`isNew: false`), não duplica
- [ ] Testes cobrindo criação, reuso e as flags
- [ ] Gate quick passa · test count ≥ **1297**

**Tests**: unit (`api-app infrastructure`)
**Gate**: quick

> OD1=B foi descartada — esta task está no escopo.

---

### T5: Mensagem de instabilidade e classificação de erro no convite

**What**: Introduzir a constante da mensagem e passar o `catch` do laço de `execute()` a
distinguir **erro de negócio** (mensagem preservada) de **erro inesperado** (mensagem genérica +
log `error` + audit `error`).
**Where**: `apps/api-app/src/common/service-messages.ts` (**criar**) ·
`apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts:79-83` (modificar)
**Depends on**: T1
**Reuses**: `DomainError` (`src/domain/errors/domain-error.ts`) como discriminante — o que herda
de `DomainError` é negócio; o resto é inesperado · `InternalAudit.create` como já usado nas
linhas 115-122
**Requirement**: CPI-07, CPI-08, CPI-09, CPI-14

**Tools**: MCP: NONE · Skill: `aira-ux-writing` (revisar a redação da constante)

**Done when**:
- [ ] Constante exportada com o texto exato:
      `Serviço temporariamente instável. O time responsável já foi informado.`
- [ ] Erro que **não** é `DomainError` → `status: 'error'` com a mensagem genérica
- [ ] `logger.error` estruturado com `event`, `customerId`, `email`, `reason` — sem senha, hash
      ou token
- [ ] `auditRepo.save` com `severity: 'error'` e o `tenantId` do cliente
- [ ] Erros de negócio de hoje preservam a mensagem: os testes das linhas **410** e **441** de
      `invite-customer-members.usecase.spec.ts` passam **sem edição de asserção**
- [ ] Testes novos: 1 de mensagem genérica + 1 de ausência das substrings `provision-admin`,
      `Keycloak`, `api-auth`, `404`, `501` + 1 de log/audit
- [ ] Gate quick passa · test count ≥ **1306**

**Tests**: unit (`api-app application`)
**Gate**: quick

---

### T6: Convite de e-mail não-MJV tolerante à ausência de provedor

**What**: `handleCustomerMemberInvite` passa a ler o `AdminProvisionOutcome`: com
`provisioned: false`, cria o membro com `keycloakId` nulo e **não** envia e-mail.
**Where**: `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts:88-127`
(modificar)
**Depends on**: T2, T5
**Reuses**: `CustomerMember.create` já nasce com `keycloakId: null`
(`customer-member.entity.ts:41`) — basta **não** chamar `assignKeycloakId` ·
`sendCustomerInviteEmail` permanece intacto, só deixa de ser chamado
**Requirement**: CPI-02, CPI-03, CPI-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `provisioned: false` → `status: 'created'` com `memberId`, membro com `keycloakId: null`
- [ ] `provisioned: false` → `mailer.sendWelcomeEmail` **não** é chamado
- [ ] `provisioned: false` → 1 evento de audit `severity: 'warning'` registrando convite sem
      provisionamento e sem e-mail
- [ ] `provisioned: true` → comportamento idêntico: os testes das linhas **197**, **312**, **323**
      e **337** passam **sem edição de asserção** (só o mock do port muda de forma, no `beforeEach`)
- [ ] Gate quick passa · test count ≥ **1309**

**Tests**: unit (`api-app application`)
**Gate**: quick

---

### T7: Convite MJV sem cadastro — **OD1=A**

**What (OD1=A)**: `handleMjvInvite`, no ramo `!mjvUser`, cria o usuário MJV localmente
(`createMjvUser` de T4) e segue para o `MjvAssignment` — deixando de devolver
`provisioned_pending` com aviso citando Keycloak.
**What (OD1=B)**: o ramo devolve `status: 'error'` com mensagem de negócio
`Não é possível convidar usuário MJV ainda não cadastrado`.
**Where**: `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts:168-206`
(modificar)
**Depends on**: T4 (só em OD1=A), T6
**Reuses**: o caminho `mjvUser` existente (linhas 195-205) — `MjvAssignment.create` + `save`
**Requirement**: CPI-05, CPI-06

**Tools**: MCP: NONE · Skill: NONE

**Done when (OD1=A)**:
- [ ] `!mjvUser` + provedor indisponível → usuário MJV criado localmente, `MjvAssignment` criado,
      `status: 'assigned'`
- [ ] Um segundo convite do mesmo e-mail cai no ramo "usuário existe" e devolve
      `already_assigned`/erro de já-vinculado, não duplica usuário
- [ ] Nenhum `warning` da resposta cita "Keycloak"
- [ ] Testes das linhas **371** e **464** reescritos para o novo contrato; os das linhas **385**,
      **410**, **441** e **484** passam sem edição
- [ ] Gate quick passa · test count ≥ **1309**

**Tests**: unit (`api-app application`)
**Gate**: quick

> OD1 resolvida como **A**: o ramo `!mjvUser` cria o usuário localmente. O texto de OD1=B fica
> registrado apenas como alternativa descartada.

---

### T8: `provision-customer-admin` tolerante + `adminWarning` sem vazamento [P]

**What**: O use case lê o outcome (cria o admin com `keycloakId: null` e sem e-mail quando não
houve provisionamento) e o controller para de ecoar `err.message` cru em `adminWarning`.
**Where**: `apps/api-app/src/application/customer/provision-customer-admin.usecase.ts:35-55`
(modificar) · `apps/api-app/src/presentation/admin/customers/customers.controller.ts:120-132`
(modificar)
**Depends on**: T2, T3, T5
**Reuses**: `skipEmail` já existente no input (linha 12) — o caminho "não enviar" já está
implementado, só ganha um segundo gatilho · a constante de T5
**Requirement**: CPI-10, CPI-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `provisioned: false` → `userRepo.createForTenant({ keycloakId: null, ... })`, retorno
      `status: 'created' | 'existing'`, **sem lançar**
- [ ] `provisioned: false` → `sendWelcomeEmail` não é chamado
- [ ] `ProvisionCustomerAdminOutput.keycloakId` passa a `string | null` (2 pontos de leitura no
      controller conferidos)
- [ ] `adminWarning` no controller usa a constante de T5, não `err.message`
- [ ] Teste da linha **189** de `provision-customer-admin.usecase.spec.ts` reescrito: sucesso com
      `keycloakId: null` e mailer não chamado
- [ ] `customers.controller.spec.ts` — teste da linha **215** ("Keycloak fora do ar") asserindo a
      mensagem genérica em `adminWarning`
- [ ] Gate quick passa · test count ≥ **1311**

**Tests**: unit (`api-app application` + `api-app presentation`)
**Gate**: quick

---

### T9: Regressão do swap de papel (verificação, sem mudança de comportamento) [P]

**What**: Cobrir com teste que a troca de papel de membro MJV conclui quando `keycloakId` é
`null` e quando `swapMemberRole` falha, e que o `logger.warn` não ecoa corpo de upstream.
**Where**: `apps/api-app/src/application/mjv-assignment/__tests__/update-mjv-member-role.usecase.spec.ts`
(modificar ou criar)
**Depends on**: None
**Reuses**: o `try/catch` já existente em `update-mjv-member-role.usecase.ts:52-61` — **este ramo
já é tolerante**; a task é escrever a prova, não mudar o código
**Requirement**: CPI-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `findKeycloakId` devolvendo `null` → `swapMemberRole` **não** é chamado e a troca conclui
- [ ] `swapMemberRole` lançando → a troca conclui, com `logger.warn`
- [ ] O texto do warn não contém corpo de resposta de upstream
- [ ] Se algum desses já falhar, **parar e reportar** — seria um defeito não previsto na spec
- [ ] Gate quick passa · test count ≥ **1297**

**Tests**: unit (`api-app application`)
**Gate**: quick

---

### T10: Varredura de vazamento e status HTTP do endpoint

**What**: Fechar CPI-13/CPI-14 com uma verificação de borda: os status `201`/`400` intactos e
nenhuma resposta dos dois endpoints carregando termo interno.
**Where**: `apps/api-app/src/presentation/admin/customer-members/__tests__/customer-members.controller.spec.ts`
(modificar)
**Depends on**: T6, T7, T8
**Reuses**: os testes existentes de `POST /:customerId/members/invite` (linha 73 do spec)
**Requirement**: CPI-13, CPI-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Lote sem erro → `201`; lote com ≥ 1 erro → `400` (comportamento de
      `customer-members.controller.ts:52-54`, inalterado)
- [ ] Lote parcial (1 criado + 1 com erro inesperado) → `400` **e** o item criado presente na
      resposta — o resultado parcial é preservado (D3)
- [ ] Asserção de ausência das substrings `provision-admin`, `internal/roles`, `api-auth`,
      `Keycloak`, `statusCode` no JSON serializado da resposta
- [ ] `grep -rn "provisionar admin no Keycloak" apps/api-app/src` → 0 ocorrências
- [ ] Gate build passa: `cd apps/api-app && pnpm test && pnpm typecheck`

**Tests**: unit (`api-app presentation`)
**Gate**: build

---

### T11: Atualizar TESTING.md e registrar os follow-ups no STATE.md

**What**: Corrigir a contagem defasada do `api-app` no TESTING.md e registrar os 3 follow-ups da
spec como todos rastreáveis.
**Where**: `.specs/codebase/TESTING.md:12` · `.specs/project/STATE.md`
**Depends on**: T10
**Reuses**: o formato de linha já usado na tabela
**Requirement**: — (higiene de documentação; o próprio TESTING.md:5 pede)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Linha do `api-app (unit)` com a contagem final medida e a data 18/08
- [ ] STATE.md com os 3 follow-ups: `API_AUTH_URL`/strip de prefixo do `api-auth`; redefinição de
      senha (`/auth/forgot-password`, `/auth/reset-password`) ainda 501; destino da porta
      `/internal/roles/*`
- [ ] STATE.md registra a consequência aceita: **membro convidado só entra por login Google** até
      a redefinição de senha existir

**Tests**: none
**Gate**: none

---

## Check 2 — Cross-check diagrama × `Depends on`

| Task | `Depends on` | Aparece no diagrama como | ✔ |
|---|---|---|---|
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | None | raiz da Fase 2 `[P]` | ✅ |
| T4 | None | raiz da Fase 2 `[P]` | ✅ |
| T5 | T1 | `T1 ──→ T5` | ✅ |
| T6 | T2, T5 | `T5 ──→ T6` + `T2 ──────┘` | ✅ |
| T7 | T4, T6 | `T6 ──→ T7` + `T4 ─────────────┘` | ✅ |
| T8 | T2, T3, T5 | bloco `T2/T3/T5 ──→ T8` | ✅ |
| T9 | None | raiz da Fase 2 `[P]` | ✅ |
| T10 | T6, T7, T8 | `T6, T7, T8 ──→ T10` | ✅ |
| T11 | T10 | `T10 ──→ T11` | ✅ |

Sem ciclo; todo nó do diagrama tem definição e vice-versa.

## Check 3 — Co-locação de testes × Coverage Matrix

| Task | Camada tocada | Tipo exigido pela matriz | Tipo na task | ✔ |
|---|---|---|---|---|
| T1 | `application/ports` (só tipos) | Unit | none — arquivo sem runtime | ✅ |
| T2 | `api-app infrastructure` | Unit | unit (spec novo) | ✅ |
| T3 | `api-app infrastructure` | Unit | unit | ✅ |
| T4 | `api-app infrastructure` | Unit | unit | ✅ |
| T5 | `api-app application` + `common` | Unit | unit | ✅ |
| T6 | `api-app application` | Unit | unit | ✅ |
| T7 | `api-app application` | Unit | unit | ✅ |
| T8 | `application` + `presentation` | Unit | unit (nos dois) | ✅ |
| T9 | `api-app application` | Unit | unit | ✅ |
| T10 | `api-app presentation` | Unit | unit | ✅ |
| T11 | documentação | — | none | ✅ |

**Paralelismo**: `api-app unit` é **Parallel-Safe: Sim** (TESTING.md:198 — sem I/O, repos
in-memory e portas falsas). Os `[P]` de T3, T4, T8 e T9 são permitidos. Nenhuma task toca
integration ou E2E, que são os tipos marcados como não paralelizáveis.

## Check 1 — Granularidade

11 tasks, cada uma com um entregável único: 1 arquivo de tipos (T1), 1 client (T2), 2 métodos de
repositório (T3, T4), 1 constante + 1 bloco `catch` (T5), 1 método privado por task nos use cases
(T6, T7, T8), 1 arquivo de teste (T9, T10) e 2 documentos (T11). Nenhuma task diz "implementar X"
sem apontar arquivo e linha.

---

## Rastreabilidade requisito → task

| Requisito | Task(s) |
|---|---|
| CPI-01 | T1, T2 |
| CPI-02 | T6 |
| CPI-03 | T6 |
| CPI-04 | T6 |
| CPI-05 | T4, T7 |
| CPI-06 | T7 |
| CPI-07 | T5 |
| CPI-08 | T5 |
| CPI-09 | T5 |
| CPI-10 | T8 |
| CPI-11 | T3 |
| CPI-12 | T9 |
| CPI-13 | T10 |
| CPI-14 | T2, T5, T8, T10 |

Os 14 requisitos da spec estão cobertos; nenhuma task existe sem requisito, exceto T11 (higiene
de documentação, declarada como tal).

## Ordem de commits sugerida (atômicos)

1. `refactor(api-app): porta de provisionamento devolve resultado discriminado` — T1, T2
2. `fix(api-app): createForTenant aceita usuário sem provedor de identidade` — T3 (+ T4 se OD1=A)
3. `fix(api-app): convite não falha quando não há provedor de identidade` — T5, T6, T7
4. `fix(api-app): criação de cliente com admin tolera ausência de provedor` — T8
5. `test(api-app): cobre swap de papel e borda do convite` — T9, T10
6. `docs: atualiza TESTING.md e registra follow-ups` — T11
