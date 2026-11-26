# Gestão de Acessos da Organização — Design

> Deriva de [`spec.md`](./spec.md) e das decisões em [`context.md`](./context.md).
> Camadas e convenções seguem `.specs/codebase/ARCHITECTURE.md` (Clean Architecture no `api-app`)
> e `.specs/codebase/CONVENTIONS.md`.

## Princípio que organiza o desenho

Três problemas distintos aparecem juntos na tela, e a tentação é resolvê-los na tela. O desenho
faz o oposto: cada um desce para a camada onde a regra é indiscutível.

| Problema | Onde a regra vive |
| --- | --- |
| De qual organização é esta requisição? | Função pura no `common`, aplicada por decorator no controller |
| Quem pode receber qual role? | Use case (`UpdateCustomerMemberRole`) |
| A organização pode ficar sem admin? | Use case, com contagem vinda do repositório |

A UI não decide nenhuma das três. Ela desabilita botões por conveniência (NFR-OAM-003) e exibe o
erro quando o backend recusa.

---

## Fluxo atual vs. proposto

```mermaid
flowchart TB
    subgraph Hoje["Hoje — customer-admin"]
        A1[SettingsView] --> A2[TenantOverviewView]
        A2 --> A3{"tenants.find(currentTenantId)"}
        A3 -->|"tenants = [] · fetch gateado por isMjv"| A4["Carregando… permanente"]
        A3 -.->|se passasse| A5[MembersList sem prop members]
        A5 -.-> A6[(MOCK_MEMBERS)]
    end

    subgraph Proposto["Proposto — customer-admin"]
        B1[SettingsView] --> B2[TenantOverviewView]
        B2 --> B3[useOrgAccess]
        B3 -->|"GET /app/admin/organization/overview"| B4[api-app]
        B4 --> B5[(Banco · tenant do JWT)]
        B3 --> B6[MembersList com members + callbacks]
    end
```

O caminho do `mjv-admin`/`mjv-member` (`ClienteMembersDrillIn` → `useCustomerMembers` →
`/admin/customers/:id/members`) **não muda**. O Customer Admin ganha um caminho próprio em vez de
disputar o do MJV.

---

## Backend — `apps/api-app`

### C1. Resolução da organização efetiva

**Novo:** `src/common/managed-customer.ts` — função pura, espelhando `tenant-scope.ts`.

```ts
export interface ManagedCustomerInput {
  roles?: readonly string[];
  /** x-tenant-id — derivado do JWT pelo gateway, confiável. */
  tenantId: string;
  /** :customerId da rota — enviado pelo cliente, NÃO confiável. */
  customerIdParam?: string;
}

/**
 * Organização sobre a qual a requisição de gestão de acesso age.
 *
 * Perfis MJV administram qualquer organização e continuam usando o parâmetro da
 * rota. Perfis de cliente administram só a própria: o parâmetro é ignorado, não
 * comparado — ver D2 em context.md.
 */
export function resolveManagedCustomerId(input: ManagedCustomerInput): string
```

Por que ignorar em vez de comparar: comparar deixa o identificador na superfície e transfere para
o autor da próxima rota a responsabilidade de lembrar da checagem. Ignorar fecha a classe inteira
de erro.

**Novo:** `src/common/decorators/managed-customer-id.decorator.ts` — `@ManagedCustomerId()`,
seguindo o padrão de `tenant-id.decorator.ts` (fábrica exportada à parte para teste sem Nest).

**Alterado:** `CustomerMembersController` troca `@Param('customerId')` por `@ManagedCustomerId()`
em todos os handlers. Assinatura dos use cases inalterada — continuam recebendo `customerId`.

### C2. Regra de atribuição de role

**Alterado:** `src/application/customer-member/update-customer-member-role.usecase.ts`

A condição atual:

```ts
if (input.callerRole === 'customer-admin' && input.role !== 'mjv-member') {
  throw new MemberRoleForbiddenError();
}
```

passa a expressar duas regras separadas:

| Regra | Comportamento |
| --- | --- |
| RN-OAM-008 | caller `customer-admin` + role alvo `mjv-*` → `MemberRoleForbiddenError` |
| RN-OAM-011 | membro alvo com role `mjv-*` → `MemberRoleForbiddenError` (o Customer Admin não rebaixa consultor MJV) |
| RN-OAM-006 | caller `customer-admin` + role alvo `customer-admin`/`customer-member` → permitido |
| RN-OAM-007 | rebaixar o último `customer-admin` ativo → `LastActiveAdminError` |

O caller `mjv-admin` mantém acesso a todas as roles.

**Novo erro:** `LastActiveAdminError` em `customer-member.errors.ts`, seguindo o padrão dos demais
(`code: 'LAST_ACTIVE_ADMIN'`, `httpStatus: 409`, mensagem acionável em PT-BR).

`409` e não `403`: não é falta de permissão — a mesma ação passa a ser permitida assim que existir
outro admin. O cliente distingue "você não pode" de "ainda não, promova alguém antes".

### C3. Contagem de admins ativos

**Novo:** `CustomerMemberRepository.countActiveAdminsByTenant(tenantId): Promise<number>`

Implementação em `prisma-customer-member.repository.ts`, no molde de `countActiveByTenant`:

```ts
this.prisma.user.count({
  where: { tenantId, appRole: 'customer-admin', status: 'active' },
});
```

Só `active` — diferente do `countActiveByTenant`, que inclui `pending`. Um admin que nunca entrou
não é proteção contra ficar sem admin.

Consumida por `UpdateCustomerMemberRole` (rebaixamento) e por `RemoveCustomerMember` (remoção do
último admin, AC OAM-US-03.4).

### C4. Leitura self-scoped da organização

**Novo:** `src/presentation/admin/organization/organization.controller.ts`

```
@Controller('admin/organization')
@Roles('mjv-admin', 'mjv-member', 'customer-admin')

GET /admin/organization/overview   → GetCustomerOverviewUseCase.execute({ customerId: @TenantId() })
```

Sem parâmetro de rota — a organização é sempre a do token. Ver D7 em `context.md` para por que
reusa o overview em vez de um endpoint novo de membros: o `CustomerOverviewDto` já traz `members`
com `lastAccessAt`, `kpis.membersUsed`, `kpis.seatsLimit` e `plan` num payload só.

Nenhuma alteração no `GetCustomerOverviewUseCase` — ele já recebe `customerId` e não sabe de onde
veio.

**Alternativa descartada:** afrouxar o `@Roles` de `GET /admin/customers/:customerId/overview` para
incluir `customer-admin`. Reaproveita mais código, mas reintroduz exatamente o parâmetro de rota
que C1 remove — e num handler que devolve dados financeiros (`mrrBrl`, `marginBrl`, `aiCostBrl`).
O controller separado deixa a fronteira explícita.

**Filtragem de payload:** o overview carrega KPIs financeiros que não pertencem ao Customer Admin.
O controller novo devolve um `OrganizationOverviewDto` reduzido — `members`, assentos, nome e
limites do plano. Corte na camada de apresentação, sem tocar no use case.

**Assentos usados não vêm do `kpis.membersUsed`.** Aquele número é `t._count.users`
(`prisma-tenant-usage.repository.ts:68`) — contagem crua de todos os usuários do tenant, sem filtro
de status, incluindo `removed` e `disabled`. O bloqueio do convite usa `countActiveByTenant`
(`active` + `pending`). São contas diferentes, e exibir uma enquanto se aplica a outra produz a tela
que diz "10/10 assentos" e mesmo assim aceita o convite — ou o inverso.

O `seats.used` do contrato novo vem de `countActiveByTenant`, a mesma função que decide. O
`kpis.membersUsed` não é consumido por esta feature; a divergência dele com a regra de assentos é
defeito pré-existente do painel MJV e fica registrado como achado, fora deste escopo.

### C5. Restrições por handler

**Alterado:** `CustomerMembersController` — `@Roles` desce para o nível do handler onde a regra
diverge do padrão da classe:

| Handler | Roles | Regra |
| --- | --- | --- |
| `disable`, `enable` | `mjv-admin` | RN-OAM-009 / RN-GMC-008 / RN-GMC-011 (D3) |
| `updateMemberFeatureFlags` | `mjv-admin`, `mjv-member` | D4 (inalterado; o Customer Admin ganhou rota self-scoped própria em 21/09/2026 — ver `feature-flags-do-plano-na-lista-de-usuarios`) |
| demais | herda a classe | — |

**Alterado:** `invite-customer-members.usecase.ts` — caller `customer-admin` com e-mail
`@mjv.com.br` volta com erro de validação no item (D5). A bifurcação por domínio segue existindo
para callers MJV.

---

## Frontend — `apps/web`

### C6. Hook de acesso da organização

**Novo:** `src/features/settings/hooks/use-org-access.ts`

```ts
export function useOrgAccess(): {
  members: Member[];
  seatsUsed: number;
  seatsLimit: number;
  planName: string | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
  invite: (items: InviteEntry[]) => Promise<void>;
  changeRole: (memberId: string, role: string) => Promise<void>;
  remove: (memberId: string) => Promise<void>;
}
```

Lê de `GET /app/admin/organization/overview` via `useFetch` (padrão de `use-customer-members.ts`:
contador `version` que sobe a cada mutação e invalida a chave). As mutações reusam as rotas
existentes de `/app/admin/customers/:id/members/*` — o `:id` vira um placeholder ignorado pelo
backend após C1; o hook envia o id da própria organização, vindo do overview.

Não reusa `useCustomerMembers` porque aquele hook parte de um `customerId` que o chamador conhece —
premissa que não vale para o Customer Admin, que não tem acesso à lista de clientes.

### C7. Tela da Visão geral

**Alterado:** `src/features/settings/components/overview/TenantOverviewView.tsx`

Deixa de depender de `useTenants()` (gateado por `isMjv`) e passa a consumir `useOrgAccess()`.
Três estados explícitos, em vez do `"Carregando…"` de hoje:

| Estado | Render |
| --- | --- |
| `loading` | skeleton da lista |
| `error` | mensagem + ação de tentar de novo (AC OAM-US-01.4) |
| carregado | `MembersList` com `members`, `seatsLimit`, `seatsUsed` e os callbacks de mutação |

`MembersList` recebe `members` e os callbacks, o que já desliga o fallback `MOCK_MEMBERS`
(`MembersList.tsx:209`) e o modo mock das ações. O componente já suporta tudo isso por prop; o que
faltava era alguém passar.

**Uma exceção, mínima:** o contador de assentos usados é `members.length`
(`MembersList.tsx:344`), que inclui membros desabilitados. A RN-OAM-010 define assentos usados como
`active` + `pending` — a mesma conta que o backend faz em `countActiveByTenant` e devolve como
`kpis.membersUsed`. `MembersList` ganha uma prop **opcional** `seatsUsed`, com fallback em
`members.length` quando ausente:

```ts
const totalUsed = seatsUsed ?? members.length;
```

Assim a Visão geral passa o número do backend e o drill-in MJV segue idêntico. Corrigir o cálculo
interno em vez disso mudaria a conta debaixo do drill-in sem pedido — e `Member['status']` no
frontend é só `'active' | 'inactive'` (`use-customer-members.ts:41`), sem `pending` distinto, então
a conta correta não é derivável da lista que o componente tem em mãos.

### C8. Permissões da variante

**Alterado:** `src/features/settings/lib/members-permissions.ts`

Nova variante `customer-admin`:

```ts
{
  source: 'customer',
  actions: { canChangeRole: true, canDeactivate: false, canRemove: true, canInvite: true },
}
```

`canDeactivate: false` materializa D3. A variante `commercial` — hoje descrita como
"mjv-admin atuando como customer-admin" — fica só com o drill-in MJV, e o comentário do arquivo
passa a refletir isso.

### C9. Último admin na UI

`isLastActiveAdmin` já existe em `src/features/settings/lib/members.ts` e cobre o caso
`customer-admin`. Passa a ser aplicada também ao rebaixamento e à remoção na variante nova —
desabilitando a ação com tooltip explicativo. Conveniência, não barreira (NFR-OAM-003): o backend
recusa de qualquer forma.

---

## Contratos

### `GET /app/admin/organization/overview`

**200**

```json
{
  "organization": { "id": "cus_123", "name": "Acme", "status": "ativo" },
  "seats": { "used": 7, "limit": 10 },
  "plan": { "name": "Growth" },
  "members": [
    {
      "id": "usr_1",
      "name": "Ana Lima",
      "email": "ana@acme.com",
      "role": "customer-admin",
      "status": "active",
      "lastAccessAt": "2026-09-01T12:00:00Z"
    }
  ]
}
```

Sem campos financeiros (C4). `members` traz apenas `source: 'customer'`.

### `PATCH /app/admin/customers/:customerId/members/:memberId/role`

Contrato inalterado. Mudam as respostas de erro para caller `customer-admin`:

| Situação | Antes | Depois |
| --- | --- | --- |
| role alvo `customer-admin` | 403 `MEMBER_ROLE_FORBIDDEN` | 200 |
| role alvo `customer-member` | 403 `MEMBER_ROLE_FORBIDDEN` | 200 |
| role alvo `mjv-member` | 200 | 403 `MEMBER_ROLE_FORBIDDEN` |
| role alvo `mjv-admin` | 403 `MEMBER_ROLE_FORBIDDEN` | 403 `MEMBER_ROLE_FORBIDDEN` |
| rebaixar último admin ativo | 200 | 409 `LAST_ACTIVE_ADMIN` |
| membro de outra organização | 200 (defeito) | 404 `MEMBER_NOT_FOUND` |

A última linha é consequência de C1: com a organização vindo do token, o `findById(memberId,
customerId)` não acha o membro de outra conta. `404` em vez de `403` é deliberado — não confirma
que o id existe em algum lugar.

---

## Impacto em testes existentes

| Arquivo | Mudança |
| --- | --- |
| `customer-members.controller.spec.ts:226` | A asserção inverte: `customer-admin` atribuindo `customer-admin` passa a ser permitido. O teste de escalonamento não some — passa a cobrir `mjv-*` como alvo proibido |
| `customer-members.controller.spec.ts:247` | "header tenta forjar mjv-admin" continua válido e ganha um par: parâmetro de rota apontando para outra organização é ignorado |
| `update-customer-member-role.usecase` specs | Novos casos: promoção, rebaixamento, último admin, alvo `mjv-*` |
| `TenantOverviewView` | Sem teste hoje. Ganha suíte cobrindo os três estados de C7 |

---

## Riscos

| Risco | Mitigação |
| --- | --- |
| C1 muda a semântica de um controller que o `mjv-admin` já usa em produção | `resolveManagedCustomerId` devolve o parâmetro da rota para perfis MJV — caminho idêntico ao atual. Teste da função pura fixa as duas metades |
| Promoção a admin é escalonamento de privilégio intencional | Contenção por escopo (mesma organização) e por role alvo (`customer-*`). Ambas no use case, ambas testadas |
| A organização fica sem admin por caminho não coberto | `countActiveAdminsByTenant` é consultada em rebaixamento e remoção. Desabilitar não é alcançável pelo Customer Admin (D3) |
| `MembersList` é grande e compartilhado com o drill-in MJV | A única alteração é uma prop opcional com fallback no comportamento atual. Toda a demais diferença vive nas props já existentes e na variante de permissões |
