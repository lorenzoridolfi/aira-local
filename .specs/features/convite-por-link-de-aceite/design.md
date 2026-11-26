# Convite por Link de Aceite — Design

> Requisitos em [`spec.md`](./spec.md) · Decisões travadas em [`context.md`](./context.md)
> Escopo: `apps/api-app`, `apps/web`, `apps/api-gateway` (uma linha) · Criada: 2026-09-10

Este documento decide **como**. Tudo aqui foi verificado contra o código; onde há incerteza, está
marcado como tal.

---

## 1. Fluxo ponta a ponta

```mermaid
sequenceDiagram
    participant A as Customer Admin
    participant W as apps/web
    participant G as api-gateway
    participant P as api-app
    participant DB as Postgres
    participant SES as SES
    participant C as Convidado

    A->>W: e-mail + perfil no modal
    W->>G: POST /app/admin/customers/:id/members/invite
    G->>P: + x-tenant-id, x-app-roles, x-gateway-token
    P->>DB: conta assentos (users active + invites pending não expirados)
    Note over P,DB: estoura o limite? 422 SEATS_LIMIT_EXCEEDED, nada criado
    P->>DB: INSERT invitations (token_hash, expires_at = now+7d)
    P->>SES: e-mail com {{link_aceite}} (token em claro só aqui)
    P-->>W: [{ email, status: 'invited' }]

    C->>W: abre /convite/:token (rota pública)
    W->>G: GET /app/invitations/:token
    Note over G: isPublicPath → sem JWT
    G->>P: + x-gateway-token (sempre anexado ao proxy /app)
    P->>DB: SELECT por token_hash
    P-->>W: { email, organizationName, role }
    C->>W: nome + senha
    W->>G: POST /app/invitations/:token/accept
    G->>P: 
    P->>DB: TRANSAÇÃO withTenant: CAS no convite + conta assento + INSERT user
    P-->>W: 201
    W->>C: redireciona para /login
```

O token em claro existe em exatamente dois lugares: no corpo do e-mail e na URL que o convidado
abre. Nunca no banco, nunca em log, nunca em resposta de listagem.

---

## 2. Modelo de dados

### 2.1 Prisma model

```prisma
model Invitation {
  id        String   @id @default(uuid()) @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  email     String
  role      String   @map("role")
  tokenHash String   @unique @map("token_hash")
  status    String   @default("pending") @map("status")
  expiresAt DateTime @map("expires_at")
  invitedBy String?  @map("invited_by")
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")
  acceptedAt DateTime? @map("accepted_at")
  revokedAt  DateTime? @map("revoked_at")

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@index([tenantId])
  @@map("invitations")
}
```

`Tenant` ganha `invitations Invitation[]` na lista de relações (linhas 40-48 do schema).

**Decisões do modelo:**

| Escolha | Razão |
| --- | --- |
| `status: String`, não enum Prisma | O schema inteiro usa `String` para status (`Tenant.status`, `User.status`) com o tipo estreito no domínio (`MemberStatus`). Introduzir um enum aqui divergiria do padrão sem ganho. |
| Sem `'expired'` no conjunto de status | D3: expirado é derivado de `expires_at`. Valores possíveis: `pending`, `accepted`, `revoked`. |
| `invitedBy: String?` guarda o **nome** do ator, não FK | É o mesmo dado que `InternalAudit.actor` já grava (vem do header `x-user-name`), e um `mjv-admin` não é usuário do tenant convidado — uma FK para `users` quebraria. Nulável porque o header pode faltar. |
| `tokenHash` com `@unique` | É o índice de lookup: uma única query indexada por convite. |
| `@@index([tenantId])` | Listagem e contagem de assentos filtram por tenant. |
| Sem `name` | D7 — o nome é do aceite. |

### 2.2 Migration — três coisas, na ordem

**(a) Tabela + RLS.** Seguir o padrão de `llm_usage_events`, **não** o de `uploads`/`documents`:

```sql
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "invitations_tenant_isolation" ON "invitations"
    USING ("tenant_id" = current_setting('app.tenant_id', true)::uuid)
    WITH CHECK ("tenant_id" = current_setting('app.tenant_id', true)::uuid);
```

> ⚠️ **Não copie de `uploads` nem de `documents`.** Aquelas policies usam
> `current_setting('app.current_tenant_id')` (`20260505000000_create_uploads/migration.sql:49`,
> `20260521000000_create_documents/migration.sql:35`), e o `PrismaService.withTenant` seta
> **`app.tenant_id`** (`prisma.service.ts:38`). As chaves não coincidem. Por que aquelas tabelas
> funcionam apesar disso é questão separada — provavelmente a role de conexão não sofre RLS — e
> **não** foi investigada aqui. O padrão correto para uma tabela nova é o de `llm_usage_events`
> (`20260810000000_add_llm_usage_events/migration.sql:35-36`), que casa com o `withTenant`.

**(b) Índice único parcial** — a garantia de "um convite pendente por e-mail por organização" no
banco, não só no use case:

```sql
CREATE UNIQUE INDEX "invitations_pending_unique"
  ON "invitations" ("tenant_id", "email")
  WHERE "status" = 'pending';
```

Prisma **não** expressa índice parcial no schema — entra como SQL na migration, e o `schema.prisma`
ganha um comentário apontando para ela (senão um `prisma migrate dev` futuro pode não vê-lo).

> **Consequência que decide o desenho do convite:** como expirado continua com `status='pending'`
> (D3), esse índice impediria reconvidar um e-mail cujo convite venceu. Por isso **convidar um
> e-mail com convite pendente-mas-expirado atualiza a linha existente** (rotaciona token e
> validade) em vez de inserir outra. Ou seja: reconvidar um expirado **é** a mesma operação que
> reenviar. Isso satisfaz o AC 5 da CLA-US-06 sem afrouxar a constraint.

**(c) Backfill dos legados (D6).** Segue o precedente de
`20260614000000_backfill_workspace_feature_flag` — SQL puro, na mesma migration ou em outra
imediatamente posterior:

```sql
INSERT INTO "invitations" ("id","tenant_id","email","role","token_hash","status","expires_at","created_at","updated_at")
SELECT gen_random_uuid(), u."tenant_id", u."email", u."app_role",
       -- token_hash é NOT NULL e @unique: valor sintético, impossível de casar com
       -- SHA-256 hex (66 chars vs 64) e único por linha.
       'legacy:' || u."id",
       'pending', now() - interval '1 second', u."created_at", now()
FROM "users" u
WHERE u."status" = 'pending';

DELETE FROM "users" WHERE "status" = 'pending';
```

O `expires_at` no passado por 1 segundo faz o convite nascer **já expirado**: não conta assento
(RN-CLA-005), não aparece na listagem (RN-CLA-006), e o e-mail pode ser reconvidado — caindo no
caminho de reuso da linha descrito em (b). A extensão `pgcrypto` já está declarada
(`schema.prisma:11`), então `gen_random_uuid()` está disponível.

> ⚠️ Ordem importa: o `INSERT` lê `users` **antes** do `DELETE`. Rodar invertido perde os dados.
> E o `DELETE` é seguro contra `active`/`disabled`/`removed` porque filtra por `status='pending'` —
> o único produtor desse valor era `CustomerMember.create()` (`customer-member.entity.ts:40`).

> **Lição L-10 do STATE.md:** `prisma migrate dev --create-only` **não aplica** a migration —
> gerar sem aplicar produz 500 em runtime. Aplicar de fato antes de rodar a suíte.

---

## 3. Domínio — `apps/api-app/src/domain/invitation/`

### 3.1 `invitation.entity.ts`

Segue o padrão de `CustomerMember`: construtor privado, `create`/`reconstitute` estáticos, getters,
`toProps()`.

```ts
export type InvitationStatus = 'pending' | 'accepted' | 'revoked';

export interface InvitationProps {
  id: string; tenantId: string; email: string; role: string;
  tokenHash: string; status: InvitationStatus; expiresAt: Date;
  invitedBy: string | null; createdAt: Date; updatedAt: Date;
  acceptedAt: Date | null; revokedAt: Date | null;
}

export const INVITATION_TTL_DAYS = 7;

export class Invitation {
  /** Devolve a entidade E o token em claro — o único momento em que ele existe. */
  static create(input: {
    tenantId: string; email: string; role?: string; invitedBy?: string | null; now?: Date;
  }): { invitation: Invitation; plainToken: string };

  /** Rotaciona o token e reinicia a validade. Serve a reenviar E a reconvidar expirado. */
  rotate(now?: Date): string;

  accept(now?: Date): void;   // status='accepted', acceptedAt
  revoke(now?: Date): void;   // status='revoked', revokedAt

  isExpired(now: Date = new Date()): boolean;
  /** Pendente e dentro da validade — o único estado que ocupa assento e aceita token. */
  isUsable(now: Date = new Date()): boolean;
}
```

**Validação de e-mail:** reusar `CustomerMember`'s `isValidEmail` extraindo-a para
`domain/shared/email.ts`. Duplicá-la seria criar uma segunda regra de e-mail na plataforma, e a
atual carrega justificativa medida contra ReDoS (`customer-member.entity.ts:135-157`) que não deve
ser reescrita de memória.

**Tempo injetado por parâmetro default** (`now: Date = new Date()`), não por porta `Clock`. Atende
a NFR-CLA-006 (o teste passa a data explicitamente) sem introduzir um padrão de DI que o repositório
não tem em nenhum outro lugar.

### 3.2 `invitation.token.ts` — geração e hash

```ts
/** 32 bytes de aleatoriedade criptográfica em base64url (43 chars, sem padding). */
export function gerarToken(): string;   // crypto.randomBytes(32)
/** SHA-256 hex do token. Determinístico: o lookup é uma query indexada. */
export function hashToken(plain: string): string;
```

**Por que SHA-256 e não argon2**, mesmo tendo `PasswordService` à mão: o token é aleatório de 256
bits, não um segredo escolhido por humano. Um KDF lento existe para encarecer o ataque de dicionário
sobre entropia baixa — aqui não há dicionário a percorrer. E o custo seria real: com argon2 não há
hash determinístico para indexar, então validar um token exigiria varrer as linhas e verificar uma a
uma. SHA-256 mantém o lookup em uma query por `token_hash @unique`.

A comparação é por igualdade de hash no `WHERE`, não por comparação de strings em memória — não há
janela de timing attack a mitigar no nível da aplicação.

### 3.3 `invitation.repository.ts` — porta

```ts
export const INVITATION_REPOSITORY = Symbol('InvitationRepository');

export interface InvitationRepository {
  findByTokenHash(tokenHash: string): Promise<Invitation | null>;
  findById(id: string, tenantId: string): Promise<Invitation | null>;
  findPendingByEmail(email: string, tenantId: string): Promise<Invitation | null>;
  listUsableByTenant(tenantId: string, now: Date): Promise<Invitation[]>;
  countUsableByTenant(tenantId: string, now: Date): Promise<number>;
  save(invitation: Invitation): Promise<void>;

  /**
   * Unidade de trabalho do aceite — ver §5.3. Uma transação `withTenant`:
   * CAS no convite, recontagem de assento e INSERT do usuário.
   */
  acceptAtomically(input: AcceptAtomicallyInput): Promise<AcceptAtomicallyResult>;
}
```

`findByTokenHash` é a única leitura **sem** `tenantId`: na rota pública o tenant é desconhecido até
o convite ser encontrado. Consequência para o Prisma: essa query roda **fora** de `withTenant`,
como já fazem `findByEmailGlobally` (`user.repository.ts:179`) e
`prisma-customer-member.repository.ts:59` — precedente estabelecido, com o mesmo motivo
(a chave de busca é global).

### 3.4 `invitation.errors.ts`

Estender `DomainError`, no padrão de `customer-member.errors.ts`:

| Erro | `code` | Mensagem ao usuário |
| --- | --- | --- |
| `InvitationInvalidError` | `INVITATION_INVALID` | Uma única mensagem para inexistente, expirado, revogado e consumido (RN-CLA-019). Ex.: *"Este convite não é mais válido. Solicite um novo convite ao administrador da sua organização."* |
| `InvitationSeatUnavailableError` | `INVITATION_NO_SEAT` | *"A sua organização está sem licenças disponíveis. Fale com o administrador dela para liberar uma."* (D11) |
| `WeakPasswordError` | `WEAK_PASSWORD` | *"A senha precisa ter ao menos 8 caracteres, com 1 letra maiúscula e 1 número."* |
| `InvitationNotFoundError` | `INVITATION_NOT_FOUND` | Rotas **autenticadas** de reenvio/revogação — aqui não há motivo para ocultar: o admin é dono do dado. |

---

## 4. Assentos — uma conta, um lugar

Hoje a conta está espalhada: `invite-customer-members.usecase.ts:68-73` chama
`countActiveByTenant`, e `get-organization-overview.usecase.ts:46` chama a mesma coisa para exibir.
Com convites entrando na soma, duas cópias divergem na primeira mudança.

**Design:** um use case de leitura, injetado nos dois lugares.

```
apps/api-app/src/application/organization/get-seat-usage.usecase.ts

GetSeatUsageUseCase.execute({ tenantId }): Promise<{ used: number; limit: number | null }>
  used  = memberRepo.countActiveByTenant(tenantId)
        + invitationRepo.countUsableByTenant(tenantId, now)
  limit = customerRepo.findById(tenantId).seatsLimit
```

### Limpeza obrigatória em `countActiveByTenant`

Hoje conta `status: { in: ['active','pending'] }`
(`prisma-customer-member.repository.ts:65-69`). Depois de D1 + D6 **nenhum** `User` nasce com
`status='pending'`: o convite virou `Invitation` e o aceite cria o usuário como `active`. O `in`
passa a casar um valor que não existe mais.

Estreitar para `status: 'active'` e reescrever o comentário da porta
(`customer-member.repository.ts:11-17`, que hoje explica a diferença com `countActiveAdminsByTenant`
justamente pelo `pending`). Deixar como está é um convite a alguém concluir, no ano que vem, que
existem usuários pendentes.

`disabled` continua **fora** da conta — é o comportamento atual e esta entrega não o revisa.

---

## 5. Casos de uso

### 5.1 `InviteCustomerMembersUseCase` — o ramo de cliente muda

O que **não** muda: a assinatura pública, o laço por item, o `reportUnexpected`, e o ramo
`handleMjvInvite` inteiro (RN-CLA-022). O cap de assentos sai de `countActiveByTenant` direto para
`GetSeatUsageUseCase`.

`handleCustomerMemberInvite` reescrito:

```
1. memberRepo.existsByEmail(email, tenantId)        → 'duplicate'
2. memberRepo.findByEmailGlobally(email)            → erro "outro cliente" (mensagem preservada)
3. invitationRepo.findPendingByEmail(email, tenantId)
   ├─ existe e isUsable(now)  → 'duplicate'         (RN-CLA-013)
   └─ existe e expirado       → invitation.rotate() (reusa a linha — §2.2(b))
4. não existe                 → Invitation.create()
5. invitationRepo.save(invitation)
6. auditoria 'Convite enviado' (info)
7. enviarEmailDeConvite(plainToken, ...)  — falha NÃO reverte (RN-CLA-021)
8. return { email, status: 'invited' }
```

**O que sai do use case:** `USER_PROVISION_PORT` deixa de ser chamado no ramo de cliente. A
dependência **permanece injetada** (o ramo MJV a usa em `handleMjvInvite`, linha 252) — D1 de
`convite-membros-sem-provedor-identidade` mandou preservar o contrato, e nada aqui o remove.

**`memberRepo.save` desaparece do ramo de cliente.** É a mudança que fecha o problema: nenhum `User`
nasce no convite.

### 5.2 Reenviar e revogar

```
ResendInvitationUseCase.execute({ invitationId, tenantId, actorName })
  1. findById(invitationId, tenantId)  → InvitationNotFoundError
  2. !isUsable(now) → InvitationNotFoundError   // expirado/aceito/revogado não se reenvia
  3. plainToken = invitation.rotate(now)        // token novo + validade cheia
  4. save + auditoria 'Convite reenviado'
  5. enviarEmailDeConvite(plainToken, ...)

RevokeInvitationUseCase.execute({ invitationId, tenantId, actorName })
  1. findById → InvitationNotFoundError
  2. status !== 'pending' → InvitationNotFoundError (idempotência: revogar duas vezes não explode)
  3. invitation.revoke(now); save
  4. auditoria 'Convite revogado'
```

Reenviar um convite **expirado** cai em `InvitationNotFoundError`, não em rotação. Parece
inconsistente com §5.1 passo 3, e é deliberado: pela listagem o admin nunca vê expirados
(RN-CLA-006), então "reenviar um expirado" só acontece por requisição fabricada. O caminho legítimo
de ressuscitar um e-mail vencido é convidar de novo.

**Envio de e-mail compartilhado.** Convidar, reenviar e reconvidar-expirado mandam o mesmo e-mail.
Extrair `SendInvitationEmailService` (application) com `GetMessageUseCase` + `IMailerService` +
`InternalAuditRepository`, para os três chamarem. Sem isso a montagem do link e a substituição de
variáveis nascem triplicadas.

### 5.3 `AcceptInvitationUseCase` — a parte delicada

```
execute({ plainToken, name, password })
  1. valida a política de senha            → WeakPasswordError   (§7)
  2. inv = findByTokenHash(hashToken(t))
     !inv || !inv.isUsable(now)            → InvitationInvalidError
  3. seats = GetSeatUsageUseCase(inv.tenantId)
  4. passwordHash = PasswordService.hash(password)
  5. r = invitationRepo.acceptAtomically({
           invitationId, tenantId, email, name, passwordHash,
           role: inv.role, seatsLimit: seats.limit, now })
  6. r.reason === 'invalid'    → InvitationInvalidError
     r.reason === 'no-seat'    → InvitationSeatUnavailableError + auditoria (warning)
     r.reason === 'user-exists'→ InvitationInvalidError + auditoria (warning)
  7. auditoria 'Convite aceito' (info)
  8. return { userId: r.userId }           // sem token, sem cookie (D10)
```

A senha é validada **antes** do lookup do token (passo 1). Assim uma senha fraca não consome
tentativa de token no rate limit, e o hash argon2 — que é caro por construção — só roda depois de o
convite ter passado (passo 4).

#### Por que uma unidade de trabalho, e não dois repositórios

`acceptAtomically` faz quatro coisas em **uma** transação `withTenant`:

```
withTenant(tenantId, tx =>
  1. UPDATE invitations SET status='accepted', accepted_at=now
       WHERE id = :id AND status='pending' AND expires_at > :now
     → contagem 0 significa que outra requisição chegou primeiro: { ok:false, reason:'invalid' }
  2. SELECT count users WHERE status='active'
     + SELECT count invitations WHERE status='pending' AND expires_at > :now
     → estourou seatsLimit? { ok:false, reason:'no-seat' }  (rollback)
  3. SELECT user WHERE tenant_id AND email
     → existe? { ok:false, reason:'user-exists' }           (rollback)
  4. INSERT users (status='active', password_hash, app_role = role do convite, keycloak_id=null)
)
```

Três invariantes exigem a transação, e nenhuma sobrevive a dois repositórios independentes — cada um
abre o seu próprio `withTenant` (`prisma.service.ts:33-41`), e aninhar produziria duas transações:

1. **Uso único do token.** O passo 1 é um compare-and-swap de uma linha. Dois cliques simultâneos no
   mesmo link: um vence, o outro recebe contagem 0. Fora da transação, os dois leriam `pending` e os
   dois criariam usuário.
2. **O teto de assentos (D11).** Contar fora e inserir dentro deixa a janela em que dois aceites
   passam pelo mesmo assento livre.
3. **Nenhuma senha sobrescrita.** O passo 3 é a proteção que mais importa — ver abaixo.

#### ⚠️ O risco que o passo 3 fecha

`UserRepository.createForTenant` é **idempotente por e-mail dentro do tenant**: se o usuário já
existe, devolve `{ isNew: false }` com o registro existente (`user.repository.ts:232-247`). Se o
aceite usasse esse método e simplesmente gravasse a senha no registro devolvido, **qualquer pessoa
com um token de convite poderia redefinir a senha de um usuário existente** com aquele e-mail —
inclusive de um `customer-admin`. Um convite antigo, nunca revogado, viraria uma chave para uma
conta ativa.

Por isso o aceite **não** reusa `createForTenant`: o `INSERT` é explícito e a pré-existência do
e-mail é motivo de **recusa**, não de atualização. A recusa usa a mensagem genérica de convite
inválido e grava auditoria `warning` — quem já tem conta entra pelo login, e a redefinição de senha
é outra feature (follow-up no STATE.md).

Consequência aceita: se o `INSERT` falhar por defeito, o convite já foi marcado `accepted` e o
token queimou. É o custo de garantir o uso único, que é o risco maior. O caso vira log `error` +
auditoria `critical` (padrão de `reportUnexpected`) e o admin reconvida.

---

## 6. Apresentação — controllers

### 6.1 Rotas autenticadas

Entram no `CustomerMembersController` existente (`@Controller('admin/customers')`), que já tem
`@UseGuards(RolesGuard)` e `@Roles('mjv-admin','mjv-member','customer-admin')` na classe, e já usa
`@ManagedCustomerId()` — a proteção cross-tenant sai de graça (RN-CLA-024):

```ts
@Get(':customerId/invitations')                      // 200
@Post(':customerId/invitations/:id/resend')          // 200
@Delete(':customerId/invitations/:id')               // 204
```

A rota self-scoped `GET /admin/organization/invitations` entra no `OrganizationController`, para o
front do customer-admin não precisar do `organizationId` antes da primeira carga.

> `@ManagedCustomerId()` ignora o `:customerId` para perfis de cliente e o honra para MJV
> (`managed-customer.ts:36-47`). Não escrever comparação de tenant no handler — o padrão da casa é
> derivar do token, e comparar manualmente reintroduz o identificador na superfície.

**DTO de saída — o que a listagem NÃO devolve:** nada de `tokenHash`. Campos: `id`, `email`, `role`,
`expiresAt`, `createdAt`, `invitedBy`. A validade restante é calculada no front a partir de
`expiresAt`, não enviada pré-formatada.

### 6.2 Rota pública — `InvitationsController`

```ts
@Controller('invitations')          // externamente /app/invitations/* (prefix '/app', rewritePrefix '')
@Public()
@UseGuards(GatewayOriginGuard, ThrottlerGuard)
export class InvitationsController {
  @Get(':token')  @HttpCode(200)  async validar(@Param('token') token: string) {...}
  @Post(':token/accept') @HttpCode(201) async aceitar(...) {...}
}
```

#### ⚠️ `@Public()` desliga a prova de origem — e isso precisa ser recuperado

O `GatewayContextGuard` verifica `x-gateway-token` **depois** do early-return de `@Public()`
(`gateway-context.guard.ts:36-55`). Uma rota `@Public` na `api-app` fica, portanto, **sem nenhuma
prova de que a requisição passou pelo gateway** — hoje isso não incomoda porque as rotas `@Public`
existentes são de health, mas a de aceite **escreve usuário e senha**.

Design: `GatewayOriginGuard` novo em `common/guards/`, que faz **só** a checagem de
`x-gateway-token` extraída do `GatewayContextGuard` (`linhas 52-55`, mensagem genérica incluída) e
nada de tenant nem de roles. O gateway anexa esse header em **toda** requisição do proxy `/app`,
sem condição (`api-gateway/src/app.ts:178-181`), então a rota pública o recebe normalmente.

Isso mantém a rota aberta a usuário não autenticado e fechada a quem não vem pelo gateway. Extrair a
checagem em vez de duplicá-la evita que o segredo passe a ser comparado em dois lugares que podem
divergir.

#### Rate limit (NFR-CLA-002)

A `api-app` **não** tem `@nestjs/throttler` hoje — a dependência existe na `api-auth`
(`api-auth/package.json`, `app.module.ts:29-31`). Adicionar à `api-app` seguindo exatamente aquele
padrão: `ThrottlerModule.forRoot` no `app.module.ts`, **sem** guard global, e
`@UseGuards(ThrottlerGuard)` só neste controller — preservando health e as demais rotas.

Duas envs novas espelhando as da auth (`INVITE_RATE_LIMIT_TTL`, `INVITE_RATE_LIMIT_MAX`).

> **Limite por IP e por token.** O throttler do Nest chaveia por IP por padrão. Para chavear também
> por token é preciso um tracker próprio (`getTracker`). **Não verifiquei** a API exata do
> `@nestjs/throttler` na versão presente na `api-auth` — confirmar na implementação, via Context7 ou
> node_modules, antes de escrever. Se `getTracker` não estiver disponível na versão, o limite por IP
> entrega a proteção principal (força bruta de token) e o limite por token vira follow-up
> registrado, não requisito silenciosamente abandonado.

#### Erros → HTTP

O `error-handler`/filtro existente mapeia `DomainError` por `code`. Mapa desta feature:

| Erro | Status | Observação |
| --- | --- | --- |
| `InvitationInvalidError` | 410 Gone | Mesmo status para os quatro casos — o status não pode diferenciar o que a mensagem esconde (RN-CLA-019). |
| `InvitationSeatUnavailableError` | 409 Conflict | Distinguível de propósito: a tela precisa dizer o que houve. |
| `WeakPasswordError` | 422 | Validação de entrada. |
| `SeatLimitExceededError` (convite) | 422 | Comportamento atual preservado. |

> ⚠️ **Verificar antes de assumir:** não confirmei como o filtro de exceções da `api-app` mapeia
> `code` → status HTTP, nem se 410 já é usado em algum lugar. Conferir o filtro global e o
> `customer-members.controller.spec.ts` (que fixa 201/400 do convite em lote) antes de fechar o mapa.
> O status HTTP do convite em lote **não muda**: 201 sem erro, 400 com pelo menos um
> (`customer-members.controller.ts:64-66`).

### 6.3 Módulo e wiring

```
PersistenceModule       + { provide: INVITATION_REPOSITORY, useClass: PrismaInvitationRepository }
                        + INVITATION_REPOSITORY em exports:
CustomerMembersModule   + Resend/Revoke/List use cases, GetSeatUsageUseCase, SendInvitationEmailService
OrganizationModule      + ListOrganizationInvitations, GetSeatUsageUseCase
InvitationsModule (novo)  controllers: [InvitationsController]
                          providers: [AcceptInvitationUseCase, GetInvitationUseCase, PasswordService, GetSeatUsageUseCase]
                          imports: [PersistenceModule]
app.module.ts           + InvitationsModule + ThrottlerModule.forRoot
```

`PasswordService` está em `infrastructure/users/` e hoje é provido pelo `UsersModule`
(`presentation/users/users.module.ts`). **Verificar** se ele é exportado dali ou se o
`InvitationsModule` precisa provê-lo diretamente — é `@Injectable()` sem estado, então prover nos
dois módulos é inofensivo, mas importar é mais limpo se já houver export.

---

## 7. Política de senha — uma regra, dois lados

A regra existe **só no front** hoje: `apps/web/src/lib/password-strength.ts` (≥8 caracteres,
1 maiúscula, 1 número; `strong` exige ≥12 ou símbolo). O backend só sabe fazer hash
(`password.service.ts`).

**Design:** portar a regra para `apps/api-app/src/domain/shared/password-policy.ts`, como função
pura, e chamá-la no `AcceptInvitationUseCase`. O front continua usando a sua para feedback ao
digitar (RN-CLA-018: o backend é a barreira, a tela é conveniência).

Duas cópias da regra em linguagens diferentes é o preço de não ter pacote compartilhado de regras de
domínio entre `apps/web` e `apps/api-app`. Mitigação: o teste do backend fixa **os mesmos casos de
borda** do teste do front (`password-strength` já tem suíte), e cada arquivo cita o outro no
comentário de topo. Não é sincronização automática; é sincronização detectável.

> Não criei pacote compartilhado para isso. Seria a solução correta num escopo maior, e é
> desproporcional para três regras — mas se a política mudar, os dois arquivos precisam mudar juntos.

---

## 8. Configuração — a URL do link

Não existe env com a URL pública do app: a única ocorrência é a string literal
`'https://app.aira.com.br'` em `invite-customer-members.usecase.ts:309`.

```ts
// apps/api-app/src/config/env.ts
APP_PUBLIC_URL: z.string().url().default('http://localhost:5173'),
```

Default de desenvolvimento no padrão do arquivo (`DATABASE_URL`, `API_AUTH_URL` etc. têm default), o
que evita quebrar o boot local. O link fica
`${env.APP_PUBLIC_URL}/convite/${plainToken}`.

> ⚠️ **Follow-up operacional:** o secret de dev/homolog/prod precisa carregar `APP_PUBLIC_URL` com o
> domínio real. Sem isso o convite vai ao ar com link para `localhost` — o e-mail sai, o convidado
> clica, e nada abre. Não é falha de boot, é falha silenciosa em produção. Registrar no STATE.md.
>
> Aproveitar para trocar o literal da linha 309 (`{{link_plataforma}}` do e-mail MJV) pela mesma env
> — é a mesma dívida, no mesmo arquivo.

---

## 9. E-mail — cenário novo

```
scenarioId: 'onboarding.invite.accept'
locales:    pt-BR, en, es
variáveis:  {{link_aceite}}, {{validade_dias}}, {{nome_cliente}}, {{nome_quem_convidou}}
```

Três lugares, todos obrigatórios (senão o editor do mjv-admin mostra variáveis erradas ou o seed
divergir do default):

| Arquivo | O que entra |
| --- | --- |
| `apps/api-app/src/application/email-template/scenario-defaults.ts` | corpo HTML nos 3 locales, no estilo dos existentes |
| `apps/api-app/prisma/seed.ts` | linha do cenário |
| `apps/web/src/features/settings/lib/email-scenarios.ts` | declaração de variáveis para o editor |

O corpo pt-BR se espelha em `onboarding.invite.customer_member`
(`scenario-defaults.ts:101-124`) **trocando o bloco de senha temporária** por um CTA para o link, e
**trocando o rodapé de 30 minutos** por `{{validade_dias}} dias`. Os cenários antigos ficam
intocados (D8).

`{{nome_convidado}}` **não** entra: no convite não se sabe o nome (D7). O e-mail cumprimenta sem
nome — vale conferir na revisão de copy se o texto lê bem assim.

---

## 10. Frontend — `apps/web`

### 10.1 Modal de convite — o campo que falta

`BulkInviteMembersModal` (`features/tenants/components/`) hoje coleta nome + e-mail e conhece o cap
(`seatsAvailable`, `atMax`). `MembersList.handleBulkInvite` **descarta a role**
(`MembersList.tsx:467-470`).

Mudanças:
- `InviteEntry` ganha `role: 'customer-member' | 'customer-admin'`; `name` sai (D7).
- Um seletor por linha, rotulado **User / Admin** (o vocabulário da tela — `ROLE_LABEL` em
  `MembersList.tsx:33` já traduz), default User.
- `handleBulkInvite` passa `role` adiante em vez de montar `{ name, email }`.
- O fallback `@mock` do `else` (linhas 472-486) desaparece junto com o nome — e, por NFR-CLA-007,
  não deve ganhar substituto.

> ⚠️ `BulkInviteMembersModal` vive em `features/tenants/` e é usada pelo drill-in MJV **e** pela
> Visão geral. As duas telas mudam juntas — é o que D12 quer. Verificar se há terceiro chamador
> antes de alterar a interface do prop.

### 10.2 Seção de convites pendentes

Componente novo `features/settings/components/invitations/PendingInvitationsSection.tsx`, agnóstico
de fonte: recebe `invitations`, `loading`, `onResend`, `onRevoke`, `canManage`. Colunas: e-mail,
perfil, "expira em Nd", ações.

Duas fontes ligam nele (D12):

| Tela | Hook | Rota |
| --- | --- | --- |
| Visão geral (customer-admin) | `useOrgAccess` estendido | `GET /app/admin/organization/invitations` |
| Drill-in (MJV) | `useCustomerMembers` estendido | `GET /app/admin/customers/:id/invitations` |

Estender os hooks existentes, não criar um terceiro: os dois já carregam `organizationId`/`customerId`
e o padrão de invalidação (`version` + `useFetch`, `use-org-access.ts:121-129`). O contador de
assentos precisa subir junto na mesma invalidação — revogar muda a lista **e** o cap.

`TenantOverviewView` monta a seção abaixo do `MembersList` (é literalmente o `flex-col gap-6` que já
está lá, `TenantOverviewView.tsx:77-89`).

### 10.3 Bloqueio por assentos (D4)

`inviteDisabledReason` em `TenantOverviewView.tsx:73-74` hoje só cobre `pausado`. Ganha precedência
explícita — pausado primeiro (é o bloqueio mais forte), assentos depois:

```
organizationStatus === 'pausado' ? 'Reative o cliente para convidar usuários'
: seatsUsed >= seatsLimit        ? <mensagem de assentos>
: undefined
```

O `inviteDisabledReason` é hoje uma `string` renderizada em `TooltipContent`
(`MembersList.tsx:765-776`) — um CTA clicável **não cabe** num tooltip: o `aria-disabled` do botão
existe justamente para o tooltip ser alcançável por teclado, e aninhar link ali quebra isso.

**Design:** a mensagem de assentos não vai no tooltip. Vira um aviso na própria seção — acima da
lista ou no lugar do estado vazio dos convites — com o texto e o link de contato. O tooltip do botão
continua explicando em uma linha por que ele está indisponível.

> Isso muda a interface: `inviteDisabledReason?: string` ganha um irmão para o caso rico, ou passa a
> aceitar `ReactNode`. Preferir o irmão — `seatsExhausted?: boolean` + o aviso renderizado pela tela
> — porque `ReactNode` num campo chamado "reason" convida a enfiar layout no meio da lista.
>
> ⚠️ O destino do CTA (mailto, URL de comercial, ou outro) **não foi definido**. É decisão de
> produto; a implementação precisa do valor antes de fechar a tela.

### 10.4 Página pública de aceite

Rota nova **fora** do `AuthGuard`, ao lado de `login` e `forgot-password`
(`App.tsx:69-71`):

```tsx
<Route path="convite/:token" element={<AcceptInviteView />} />
```

`features/auth/AcceptInviteView.tsx`, espelhando `ForgotPasswordView` (mesma pasta, mesmo padrão de
máquina de estados por `useState`, `apps/web/src/features/auth/ForgotPasswordView.tsx:43-52`).

Estados: `carregando` → `formulário` (nome, senha, confirmação) → `sucesso` → `invalido` | `sem-assento`.

- `apiFetch` funciona **sem** token: o `Authorization` só entra quando há um
  (`apps/web/src/lib/api.ts:32-40`). Nada a adaptar.
- Validação ao digitar com `validatePassword` (`lib/password-strength.ts`), a mesma do
  `ChangePasswordModal`.
- No sucesso: `navigate('/login')` + toast (D10). **Não** tentar login automático.
- O token vem da URL. Não logar, não mandar para telemetria, não colocar em `document.title`.

---

## 11. Gateway — uma linha, e é obrigatória

`isPublicPath` (`apps/api-gateway/src/plugins/auth.helpers.ts:126-149`) precisa isentar a rota de
aceite, senão o gateway devolve 401 antes de a requisição chegar à `api-app` — e o sintoma no front
parece token inválido quando é rota fechada. É exatamente a armadilha já documentada no comentário
das linhas 139-144 para o stream da v2 do squad.

```ts
// Convite por link de aceite: o convidado não tem sessão — é justamente o que a
// rota resolve. Casa só os dois paths do fluxo, nunca /app/admin/**/invitations,
// que É autenticado.
if (/^\/invitations\/[^/]+$/.test(path)) return true;
if (/^\/invitations\/[^/]+\/accept$/.test(path)) return true;
```

> A URL chega a `isPublicPath` **já sem** o base path (`stripBasePath`) e **sem** o prefixo `/app`?
> ⚠️ **Não confirmei.** O hook roda em `onRequest` (`plugins/auth.ts:81-87`), e o comentário da
> linha 84-86 diz que a URL vem normalizada pelo `rewriteUrl` com o base path removido — mas o
> prefixo `/app` é do `httpProxy` (`rewritePrefix: ''`), que age **depois**. Os casos existentes
> (`/auth`, `/personas/...`, `/squad/v2/...`) sugerem que o path inclui o prefixo do upstream, o que
> faria o padrão correto ser `/app/invitations/...`. **Medir** antes de escrever, com um teste em
> `auth.helpers` — o arquivo já tem suíte e a regra foi centralizada justamente para ser testável.

O `blockInternalPlugin` bloqueia `/app/internal/*` (`app.ts:72-73`) e não alcança
`/app/invitations/*`. Confirmar com teste, não por leitura.

---

## 12. Testes — onde cada coisa é provada

| Alvo | Arquivo | Cobre |
| --- | --- | --- |
| Entidade | `domain/invitation/__tests__/invitation.entity.spec.ts` | `create`/`rotate`/`accept`/`revoke`, `isExpired`/`isUsable` com data injetada, e-mail inválido |
| Token | `domain/invitation/__tests__/invitation.token.spec.ts` | hash determinístico, tokens distintos entre chamadas, token não recuperável do hash |
| Política de senha | `domain/shared/__tests__/password-policy.spec.ts` | **os mesmos casos de borda** do teste do front (§7) |
| Convite | `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` | ⚠️ suíte **existente** com ~15 casos. Os do ramo MJV devem passar **sem edição de asserção** (RN-CLA-022). Os do ramo de cliente mudam de `created`+`memberRepo.save` para `invited`+`invitationRepo.save` |
| Reenvio/revogação | `application/invitation/__tests__/*.usecase.spec.ts` | rotação, invalidação do token anterior, idempotência da revogação, cross-tenant |
| Aceite | `application/invitation/__tests__/accept-invitation.usecase.spec.ts` | sucesso; 4 causas de falha com **mensagem idêntica**; senha fraca; sem assento; **e-mail já existente não sobrescreve senha** (§5.3) |
| Assentos | `application/organization/__tests__/get-seat-usage.usecase.spec.ts` | pendente conta, expirado não, revogado não, aceito não, `seatsLimit` nulo |
| Repositório | `infrastructure/persistence/__tests__/prisma-invitation.repository.spec.ts` | CAS do `acceptAtomically` (contagem 0 quando já aceito), índice único parcial, reuso da linha expirada |
| Controllers | `presentation/.../__tests__/*.controller.spec.ts` | rotas novas; 201/400 do convite em lote **inalterados**; guard de origem na rota pública; rate limit |
| Migration | teste de repositório sobre base semeada | backfill: 2 pending + 3 active → 2 invitations expiradas, 0 pending, 3 active intactos |
| Web | `PendingInvitationsSection.test.tsx`, `AcceptInviteView.test.tsx`, `MembersList.*.test.tsx`, `TenantOverviewView.test.tsx` | seção, página pública, seletor de perfil, bloqueio de assentos |

> ⚠️ `apps/web`: a suíte descarta arquivos em silêncio com o paralelismo padrão (todo do STATE.md,
> medido em 09-10/09/2026). Validar com `-- --maxWorkers=2` e **conferir a contagem de arquivos**,
> senão um verde pode significar "nem rodou".

---

## 13. Riscos e o que fica de pé

| Risco | Grau | Mitigação |
| --- | --- | --- |
| `INSERT` de usuário falha após o CAS → convite queimado | Baixo | Aceito e documentado (§5.3). Uso único vale mais que a raridade do defeito |
| `APP_PUBLIC_URL` ausente no secret → link para `localhost` no e-mail | **Alto** | Falha silenciosa, não de boot. Follow-up no STATE.md; conferir no primeiro deploy |
| `isPublicPath` com o padrão errado → 401 no aceite | Médio | Teste em `auth.helpers`, medido antes de escrever (§11) |
| Rate limit por token pode não ser expressável na versão do throttler | Médio | Limite por IP entrega a proteção principal; por token vira follow-up **registrado** (§6.2) |
| Política de senha divergir entre front e backend | Médio | Casos de borda espelhados nos dois testes (§7) |
| Suíte existente do convite quebrar em massa | Médio | O ramo MJV é o contrato de não-regressão: se um teste dele precisar de edição, é sinal de que o ramo foi tocado por engano |
| CTA de upgrade sem destino definido | — | **Bloqueia** só a task da tela; nada mais depende disso (§10.3) |

## 14. O que NÃO muda — contrato de não-regressão

- `handleMjvInvite` e `sendMjvInviteEmail` (`invite-customer-members.usecase.ts:240-328`)
- `USER_PROVISION_PORT` / `AuthProvisionClient` — segue injetado e usado pelo ramo MJV
- Cenários `onboarding.invite.customer_member`, `...customer_admin`, `...mjv_member`
- `ProvisionCustomerAdminUseCase` (criação de cliente com admin)
- Status HTTP do convite em lote: 201 / 400
- `countActiveAdminsByTenant` e a regra de último admin ativo
- Comportamento de `mjv-admin` e `mjv-member` em toda a gestão de membros

---

## 15. Mapa de arquivos

**Novos — `apps/api-app`**

```
prisma/migrations/<ts>_add_invitations/migration.sql
src/domain/invitation/{invitation.entity,invitation.token,invitation.repository,invitation.errors}.ts
src/domain/shared/{email,password-policy}.ts
src/application/invitation/{accept-invitation,get-invitation,resend-invitation,revoke-invitation,list-invitations}.usecase.ts
src/application/invitation/send-invitation-email.service.ts
src/application/organization/get-seat-usage.usecase.ts
src/infrastructure/persistence/prisma-invitation.repository.ts
src/presentation/invitations/{invitations.controller,invitations.module}.ts
src/presentation/invitations/dto/accept-invitation.dto.ts
src/common/guards/gateway-origin.guard.ts
```

**Alterados — `apps/api-app`**

```
prisma/schema.prisma                     model Invitation + relação em Tenant
prisma/seed.ts                           cenário onboarding.invite.accept
src/config/env.ts                        APP_PUBLIC_URL, INVITE_RATE_LIMIT_*
src/app.module.ts                        InvitationsModule, ThrottlerModule
src/application/customer-member/invite-customer-members.usecase.ts   ramo de cliente
src/application/email-template/scenario-defaults.ts                  cenário novo
src/application/organization/get-organization-overview.usecase.ts    usa GetSeatUsageUseCase
src/domain/customer-member/{customer-member.entity,customer-member.repository}.ts  e-mail extraído, comentário
src/infrastructure/persistence/{persistence.module,prisma-customer-member.repository}.ts
src/presentation/admin/customer-members/{customer-members.controller,customer-members.module}.ts
src/presentation/admin/customer-members/dto/invite-members.dto.ts    name opcional, role
src/presentation/admin/organization/{organization.controller,organization.module}.ts
src/common/guards/gateway-context.guard.ts   checagem de origem extraída
```

**Alterados / novos — `apps/web`**

```
src/App.tsx                                                    rota pública convite/:token
src/features/auth/AcceptInviteView.tsx                         NOVO
src/features/settings/components/invitations/PendingInvitationsSection.tsx   NOVO
src/features/settings/hooks/use-org-access.ts                  invitations + tipos
src/features/settings/components/overview/TenantOverviewView.tsx
src/features/settings/components/MembersList.tsx               role no invite, bloqueio
src/features/settings/lib/email-scenarios.ts                   variáveis do cenário
src/features/tenants/components/BulkInviteMembersModal.tsx     seletor de perfil, sem nome
src/features/tenants/hooks/use-customer-members.ts             invitations + tipos
src/features/settings/components/ClienteMembersDrillIn.tsx      monta a seção
```

**Alterado — `apps/api-gateway`**

```
src/plugins/auth.helpers.ts    isPublicPath: /app/invitations/*
```

---

## 16. Pontos abertos que a implementação deve medir, não presumir

1. O path que chega a `isPublicPath` inclui `/app`? (§11) — teste em `auth.helpers`
2. `@nestjs/throttler` na versão presente expressa tracker por token? (§6.2)
3. Como o filtro global da `api-app` mapeia `DomainError.code` → status HTTP, e 410 é usável? (§6.2)
4. `PasswordService` é exportado pelo `UsersModule` ou precisa ser provido de novo? (§6.3)
5. `BulkInviteMembersModal` tem terceiro chamador além das duas telas? (§10.1)
6. Destino do CTA de upgrade — **decisão de produto pendente** (§10.3)
