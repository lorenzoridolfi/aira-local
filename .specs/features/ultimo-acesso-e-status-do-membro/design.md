# Último acesso e status do membro — Design

Arquitetura e componentes. Cobre LAS-01…LAS-10 da `spec.md`, nas duas entregas definidas na
D-LAS-06 do `context.md`.

---

## 1. A cadeia do dado, hoje e depois

```mermaid
flowchart LR
  subgraph hoje["HOJE — a cadeia está partida em dois pontos"]
    L1["login local<br/>VerifyCredentialsUseCase"] -. "❌ não escreve" .-> DB1[("users.last_access_at<br/>sempre NULL")]
    SSO1["login SSO<br/>UserRepository.upsert"] -- "✅ escreve" --> DB1
    DB1 --> R1["PrismaCustomerMember<br/>Repository"]
    R1 -- "❌ não mapeia<br/>a coluna" --> UC1["GetCustomerOverview<br/>lastAccessAt: null CRAVADO"]
    UC1 --> API1["GET /organization/overview"]
    API1 --> UI1["renderLastAccess<br/>null ➜ badge 'convite pendente'"]
  end
```

```mermaid
flowchart LR
  subgraph depois["DEPOIS — MR 1 conserta a escrita e a leitura; MR 2 conserta a exibição"]
    L2["login local<br/>VerifyCredentialsUseCase"] -- "LAS-05 ✅" --> DB2[("users.last_access_at")]
    SSO2["login SSO<br/>UserRepository.upsert"] -- "inalterado" --> DB2
    DB2 --> R2["PrismaCustomerMemberRepository<br/>LAS-02 mapeia a coluna"]
    R2 --> E2["CustomerMember entity<br/>LAS-01 ganha a prop"]
    E2 --> UC2["GetCustomerOverview<br/>LAS-03 usa o valor real"]
    UC2 --> API2["GET /organization/overview<br/>+ drill-in MJV, de graça"]
    API2 --> UI2["LAS-07 data ou '—'<br/>LAS-08 coluna Status nova"]
  end
```

> A `mermaid-studio` skill não está instalada neste ambiente — os diagramas acima são blocos
> mermaid inline. Instalá-la daria renderização para SVG/PNG e validação. (Aviso único.)

---

## 2. MR 1 — `apps/api-app`

### 2.1 Por que a entidade precisa mudar (LAS-01)

`GetCustomerOverviewUseCase` não pode simplesmente ler `m.lastAccessAt`: a entidade
`CustomerMember` **não tem esse campo**. `CustomerMemberProps` declara id, tenantId, email, name,
appRole, status, keycloakId, disabledAt, featureFlags, createdAt, updatedAt — e nada mais. O `null`
cravado na linha 50 não foi preguiça; foi a consequência de um campo que nunca subiu do banco até
o domínio.

```
apps/api-app/src/domain/customer-member/customer-member.entity.ts
  ├─ CustomerMemberProps  + lastAccessAt: Date | null
  ├─ create()             define lastAccessAt: null   (membro novo nunca acessou)
  └─ get lastAccessAt()   getter, no padrão dos demais
```

**Regra que não pode ser violada:** a entidade expõe o campo em **leitura apenas**. Não existe
`touchLastAccess()` no `CustomerMember` — quem grava é o fluxo de autenticação, por
`UserRepository`, e não o agregado de gestão de membros. Se o carimbo entrasse no `save()`, toda
troca de papel ou desativação o sobrescreveria (risco registrado na `spec.md`).

### 2.2 O mapeamento (LAS-02)

```
apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts
  ├─ findAllByTenant()  + lastAccessAt: r.lastAccessAt ?? null
  ├─ findById()         + lastAccessAt: row.lastAccessAt ?? null
  └─ save()             ⚠️ NÃO tocar — nem em `create`, nem em `update`
```

O `?? null` segue o padrão já usado em `prisma-mjv-member.repository.ts` (6 ocorrências) — mesma
forma, mesmo motivo: normalizar `undefined` do driver em `null` de domínio.

Nenhuma migration é necessária: a coluna `last_access_at` existe desde
`20260604113147_add_user_last_access_at` e já está no `schema.prisma:66`.

### 2.3 A leitura (LAS-03)

```
apps/api-app/src/application/customer/get-customer-overview.usecase.ts:50
-        lastAccessAt: null,
+        lastAccessAt: m.lastAccessAt ? m.lastAccessAt.toISOString() : null,
```

Fica **simétrico** ao ramo MJV logo abaixo (linha 60), que já faz exatamente isso. O DTO
(`OverviewMemberDto.lastAccessAt: string | null`) e o recorte em
`GetOrganizationOverviewUseCase` (que já repassa `m.lastAccessAt`) **não mudam** — o contrato
sempre previu o campo; só ninguém o preenchia.

**Duas telas consertadas por uma linha.** O drill-in MJV renderiza os membros vindos deste mesmo
`overview` — está documentado em `use-customer-members.ts:64`: *"o drill-in exibe os membros vindos
do `overview` (que traz `last_access_at`), não os desta lista"*. Por isso o
`customerMemberDtoToMember` daquele hook mantém seu `last_access_at: null` **de propósito** e
**não deve ser alterado** neste MR: o valor dele é descartado na renderização.

### 2.4 A escrita no login (LAS-04, LAS-05, LAS-06)

```
apps/api-app/src/infrastructure/prisma/user.repository.ts
  + async touchLastAccess(userId: string): Promise<void>
```

Fora do contexto RLS, por `id`, no mesmo padrão de `findByEmailGlobally` — cujo comentário já
estabelece a prática: *"A leitura é feita fora do contexto RLS (role dono da tabela, sem FORCE ROW
LEVEL SECURITY)"*. Confirmado em `prisma.service.ts`: só `withTenant()` aplica
`SET LOCAL app.tenant_id`; o cliente base não aplica. O `verify-credentials` não conhece o tenant
antes de resolver o usuário, então exigir contexto de tenant aqui inverteria a ordem do fluxo.

```
apps/api-app/src/application/use-cases/verify-credentials.use-case.ts
  execute() → depois de `valid === true`, e SÓ depois:
      await this.userRepository.touchLastAccess(user.id)   // envolto em try/catch
```

**Ordem importa.** O carimbo entra **depois** da verificação da senha e **depois** dos early
returns de usuário inexistente / `disabled` / sem `passwordHash` — assim uma tentativa recusada
nunca registra acesso (P1-B, AC 2). Um login inválido que atualizasse a data seria pior que o bug
atual: mentiria de forma plausível.

**Falha não derruba o login (LAS-06).** A gravação vai dentro de `try/catch` que engole o erro.
Justificativa em uma frase: *um campo de registro não pode negar uma autenticação válida.* Isso é
AC explícito (P1-B, AC 3), não zelo defensivo genérico.

**O que não muda.** `UserRepository.upsert()` (SSO) já grava — nada a fazer, e nada a duplicar.
`find-user-by-email.use-case.ts` é lookup, não login: não grava. O fluxo de refresh do api-auth não
é tocado (D-LAS-02).

---

## 3. MR 2 — `apps/web`

### 3.1 O que sai

```
apps/web/src/features/settings/components/MembersList.tsx:240-246

- // Coluna "último acesso" da tabela compacta: inativo e convite pendente têm
- // precedência sobre a data.
- function renderLastAccess(m: Member) {
-   if (m.status === 'inactive') return <Badge>inativo</Badge>;
-   if (m.last_access_at == null) return <Badge variant="warning">convite pendente</Badge>;
-   return <span className="text-muted-foreground">{formatLastAccess(m.last_access_at)}</span>;
- }
```

As duas primeiras linhas são o defeito: estado ocupando o lugar de data. A segunda é a que mente.

### 3.2 O que entra

```tsx
// Só data. `formatLastAccess` já devolve "—" para valor ausente (D-LAS-05), então
// não há `if` a fazer aqui — o estado do membro agora tem coluna própria.
function renderLastAccess(m: Member) {
  return <span className="text-muted-foreground">{formatLastAccess(m.last_access_at)}</span>;
}

// Coluna "Status". Precedência: desativado é o fato mais forte e vem primeiro —
// um membro inativo que já acessou não é "ativo", e a data dele continua visível
// na coluna ao lado (era o que o badge antigo apagava).
// `nunca acessou` é derivado, não é status de banco: `User.status` só tem
// 'active'/'disabled' (D-LAS-03). O convite pendente NÃO aparece aqui — quem tem
// convite pendente não tem linha em `users` e vive na PendingInvitationsSection.
function renderStatus(m: Member) {
  if (m.status === 'inactive') return <Badge>inativo</Badge>;
  if (m.last_access_at == null) return <Badge variant="warning">nunca acessou</Badge>;
  return <Badge variant="success">ativo</Badge>;
}
```

Variants confirmadas em `@aira/ui/components/badge`: `default` (neutro), `success`, `warning`.
Nenhum componente novo — **DRY e design system primeiro**, como manda `padroes.md`.

### 3.3 A tabela (LAS-09)

Três pontos precisam andar juntos, ou a tabela quebra em silêncio:

| Ponto | Hoje | Depois |
|---|---|---|
| `<thead>` (linha ~887) | `Nome · Email/Clientes · Último acesso · Role` | + `Status` entre `Último acesso` e `Role` |
| `<tbody>` (linha ~925) | `<td>{renderLastAccess(m)}</td>` | + `<td>{renderStatus(m)}</td>` logo depois |
| `TableList columnCount` (linha ~874) | `showActionsMenu ? 5 : 4` | `showActionsMenu ? 6 : 5` |
| `colSpan` do estado vazio (linha ~897) | `(!isReadOnly ? 1 : 0) + 4 + (…)` | `… + 5 + (…)` |

O `<th>` novo leva largura própria (`w-28`) no padrão dos vizinhos. O `<th>` vazio do chevron
continua **sem** `aria-hidden` — o comentário em `MembersList.tsx:876-879` explica que esconder
célula de cabeçalho quebra a contagem de colunas anunciada pelo leitor de tela.

### 3.4 Mobile (LAS-10, P2)

O card (`<li>`, ~linha 855) já denuncia o inativo: `renderRoleBadge` monta o label
`${ROLE_LABEL[role]} (inativo)`. O buraco é só `nunca acessou` — que entra como badge discreto ao
lado do badge de role, no `<div className="mt-1">` que já existe. Nada de coluna, nada de layout
novo.

### 3.5 O que **não** é tocado no MR 2

- `formatLastAccess` e `LAST_ACCESS_FMT` — D-LAS-04, o formato fica como está
- `use-org-access.ts` — `dtoToState` já mapeia `last_access_at: m.lastAccessAt`; quando o backend
  parar de mandar `null`, o valor flui sem uma linha de mudança
- `PendingInvitationsSection` — D-LAS-01, continua exatamente como está
- `use-customer-members.ts` — o `last_access_at: null` ali é deliberado (ver §2.3)
- `settings/types.ts` — o `Member` já declara `last_access_at` e `status`; só o **comentário** do
  campo precisa corrigir a semântica morta (`"null = nunca acessou (convite pendente)"`)

---

## 4. Testes

| Arquivo | Tipo | Cobre |
|---|---|---|
| `application/customer/__tests__/get-customer-overview.usecase.spec.ts` | unit | LAS-03 — hoje a linha 145 afirma `expect(customerMember.lastAccessAt).toBeNull()`; **esse assert inverte de sentido** e passa a exigir a data real |
| `infrastructure/persistence/__tests__/` (novo ou existente) | unit | LAS-02 — mapeamento da coluna, incluindo `null` |
| `application/use-cases/__tests__/verify-credentials.use-case.spec.ts` | unit | LAS-05/06 — grava no válido, **não** grava nos 3 caminhos recusados, e falha de escrita não invalida o login |
| `application/organization/__tests__/get-organization-overview.usecase.spec.ts` | unit | não-regressão do recorte |
| `features/settings/components/MembersList.test.tsx` | component | LAS-07/08/09 — três status, `—`, ausência de "convite pendente" |
| `features/settings/components/overview/TenantOverviewView.test.tsx` | component | não-regressão da tela |

⚠️ **Armadilha do gate do web**, registrada em `.specs/codebase/TESTING.md` (L-WEBGATE): `pnpm test`
usa timeout de 5 s e falha 4–6 testes em máquina carregada, de forma indistinguível de regressão.
O gate confiável é `npx vitest run --testTimeout=30000`.

---

## 5. Ordem de execução

```
MR 1 (api-app)                          MR 2 (web)
  LAS-01 entidade                         LAS-07 renderLastAccess
     ↓                                       ↓
  LAS-02 repositório                      LAS-08 renderStatus
     ↓                                       ↓
  LAS-03 use case  ──── deploy ────►      LAS-09 tabela
                                             ↓
  LAS-04 touchLastAccess                  LAS-10 mobile (P2)
     ↓
  LAS-05 verify-credentials
     ↓
  LAS-06 tolerância a falha
```

LAS-01→02→03 é cadeia estrita (o use case não compila sem a prop). LAS-04→05→06 é cadeia estrita.
As duas cadeias do MR 1 são **independentes entre si** e podem ser feitas em paralelo.
