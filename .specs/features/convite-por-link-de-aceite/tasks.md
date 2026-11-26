# Convite por Link de Aceite — Tasks

> Requisitos em [`spec.md`](./spec.md) · Decisões em [`context.md`](./context.md) · Arquitetura em [`design.md`](./design.md)
> 30 tasks em 7 fases · `apps/api-app`, `apps/web`, `apps/api-gateway`

**Convenções:** `[P]` = paralelizável com as outras `[P]` da mesma fase. Toda task tem portão próprio;
nenhuma é "concluída" com o portão vermelho. Onde o design pede **medição**, a task começa por ela —
não por escrever código.

## Progresso

| Fase | Tasks | Estado |
| --- | --- | --- |
| 0 — Fundação | T1, T2, T3, T4 | ✅ concluída (11/09/2026) |
| 1 — Domínio | T5, T6 | ✅ concluída (11/09/2026) |
| 2 — Infraestrutura | T7, T8, T9, T10 | ✅ concluída (11/09/2026) |
| 3 — Aplicação | T11, T12, T13, T14, T15 | ✅ concluída (11/09/2026) |
| 4 — Apresentação (`api-app`) | T16, T17, T18, T19, T20 | ✅ concluída (11/09/2026) |
| 5 — Gateway | T21 | ✅ concluída (11/09/2026) |
| 6 — Frontend (`apps/web`) | T22, T23, T24, T25, T26, T27, T28 | ✅ concluída (11/09/2026) |
| 7 — Verificação | T29, T30 | 🟨 **T30 ✅ · T29 só na metade automatizada** (11/09/2026) |

> 🟨 **A fase 7 NÃO está fechada.** A T30 está concluída ([`SUMMARY.md`](./SUMMARY.md)), e o portão
> automatizado da T29 está verde com a contagem de arquivos conferida nos três apps. O que falta é a
> própria razão de a T29 existir: **os oito caminhos exercitados por pessoa**, com um `customer-admin`
> e um `mjv-admin` reais. Nenhum teste os substitui, e o item 1 é o único jeito de descobrir se
> `APP_PUBLIC_URL` entrou no secret antes de um convidado receber um link para `localhost`.

**Estado medido em 11/09/2026, depois da fase 6 — e RE-MEDIDO na fase 7, sem mudança:**

| Portão | Resultado |
| --- | --- |
| `api-app` unidade | **174 arquivos / 1688 testes** verdes (com `--maxWorkers=4`) |
| `api-app` integração de `invitations` | **29/29** verdes |
| `api-app` `tsc` | **134 erros — oito a MENOS que a base de 142**, zero em produção |
| `api-app` `eslint` | sem erro nos arquivos novos |
| `api-gateway` teste | **22 arquivos / 202 testes** verdes |
| `api-gateway` `tsc` | **0 erros** |
| `api-gateway` `eslint` | **0 erros** (2 avisos pré-existentes, em arquivos não tocados) |
| `web` teste | **279 arquivos / 3425 testes**; 278 arquivos verdes, **2 falhas pré-existentes** em `SquadSessionCard.test.tsx` |
| `web` `tsc` | **0 erros** |
| `web` `eslint` | ⚠️ **não existe** — `apps/web` não tem `eslint.config.*` e o script `lint` falha com "eslint não é reconhecido". Os portões do front são `typecheck` e `test`, e só. |

> ⚠️ **A contagem de arquivos do `apps/web` é parte do portão, não enfeite.** Com o paralelismo padrão
> a suíte descarta arquivos em silêncio (todo antigo no STATE.md). Rodar com `--maxWorkers=2` e
> conferir contra `Get-ChildItem src -Recurse -Include *.test.ts,*.test.tsx | Measure-Object` — que
> deu **279** em 11/09/2026 (276 antes desta fase + 3 arquivos novos).
>
> As 2 falhas de `SquadSessionCard.test.tsx` são **pré-existentes e reproduzem com a árvore limpa**
> (medido em 09-10/09/2026, registrado em Todos). Feature `aira-squad`, não tocada por esta entrega.

> ⚠️ A suíte inteira estoura worker com o paralelismo padrão nesta máquina
> (`Timeout starting forks runner`, e a contagem sai menor **sem falha visível**: 165 arquivos em vez
> de 174). Rodar `npx vitest run --maxWorkers=4` e **conferir a contagem de arquivos**. É a mesma
> armadilha já registrada para `apps/web`, agora medida também na `api-app`.

**Medido durante a fase 0/1 — três coisas que mudam o que os portões significam:**

1. ⚠️ **O portão `typecheck` já estava vermelho.** `tsc --noEmit` devolve **142 erros na base**, todos em
   arquivos de teste (`TS2532`/`TS18048` de indexação de array, `TS2503 Cannot find namespace 'vi'`).
   Conferido por comparação direta: 142 com a árvore limpa, 142 depois da fase 0+1. Enquanto não for
   limpo, o critério real é **delta zero**, não "verde".
2. ⚠️ **RLS não está em vigor em lugar nenhum** — a role de conexão é superuser. Ver o todo no STATE.md;
   a policy de `invitations` nasceu correta, mas não protege nada hoje.
3. ⚠️ **A suíte de integração tem 10 falhas pré-existentes** (seed de cenários de e-mail ausente + poluição
   de dados entre suítes). As suítes novas de `invitations` passam: 29/29.
4. ⚠️ **Especificação NÃO é o mesmo que asserção correta.** A T8 mandava fechar uma janela de
   concorrência que, ao ser derivada, **não existe** (o aceite é neutro em assento). O primeiro teste
   que escrevi para ela afirmava o comportamento errado e passou a falhar contra código certo. Ao
   escrever teste de concorrência, derivar a aritmética antes de fixar a expectativa.

**Portões da entrega** (rodam ao fim de cada fase, não só no final):

```bash
pnpm --filter api-app typecheck && pnpm --filter api-app test
pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2
pnpm --filter api-gateway test
```

> ⚠️ `apps/web` descarta arquivos de teste em silêncio com o paralelismo padrão (todo do STATE.md,
> medido em 09-10/09/2026). Sempre `--maxWorkers=2` **e** conferir a contagem contra
> `find src -name "*.test.ts*" | wc -l`. Um verde sem essa conferência não vale.

---

## Grafo de dependências

```mermaid
graph TD
    T1[T1 migration] --> T7[T7 repo leituras]
    T1 --> T9[T9 countActive]
    T2[T2 env] --> T12[T12 e-mail]
    T2 --> T17[T17 throttler]
    T3[T3 email compartilhado] --> T5[T5 domínio convite]
    T5 --> T7
    T6[T6 token] --> T7
    T7 --> T8[T8 acceptAtomically]
    T7 --> T10[T10 persistence wiring]
    T10 --> T11[T11 GetSeatUsage]
    T11 --> T13[T13 use case convite]
    T12 --> T13
    T12 --> T14[T14 resend/revoke/list]
    T4[T4 password policy] --> T15[T15 aceite]
    T8 --> T15
    T11 --> T15
    T13 --> T20[T20 DTO convite]
    T14 --> T18[T18 rotas autenticadas]
    T11 --> T18
    T15 --> T19[T19 controller público]
    T16[T16 GatewayOriginGuard] --> T19
    T17 --> T19
    T21[T21 gateway isPublicPath] --> T28[T28 AcceptInviteView]
    T19 --> T28
    T12 --> T22[T22 email-scenarios web]
    T20 --> T23[T23 modal perfil]
    T23 --> T24[T24 MembersList]
    T18 --> T26[T26 hooks]
    T26 --> T27[T27 montar seções]
    T25[T25 PendingInvitationsSection] --> T27
    T24 --> T27
```

Caminho crítico: **T1 → T7 → T8 → T15 → T19 → T28**. É o fluxo de aceite — o que hoje não existe de
forma alguma — e é onde está o risco (§5.3 e §6.2 do design). Começar por ele.

---

## Fase 0 — Fundação

Quatro tasks independentes. Rodar as quatro em paralelo.

### ✅ T1 — Tabela `invitations`: model, RLS e índice único parcial

> **Feito em 11/09/2026.** Três desvios do plano, todos deliberados:
> - **O backfill virou migration própria** (`20260911000001_backfill_pending_users_to_invitations`),
>   separada da DDL. Motivo: é a única forma de o teste executar o SQL **literal** que vai para
>   produção, em vez de uma cópia que envelhece. O teste lê o arquivo e o roda.
> - **`@db.Timestamptz()` nas 5 colunas de data.** `TIMESTAMPTZ` sem declarar no schema produzia
>   drift (`prisma migrate diff` acusou 6 colunas). Timestamp sem fuso seria pior que drift: o CAS do
>   aceite compara `expires_at` com `now()` do banco, e a comparação passaria a depender do fuso da
>   sessão. Precedente já existente: `ChatSession`, `ChatMessage`, `Lead`.
> - **`CHECK (status IN ('pending','accepted','revoked'))`** acrescentado ao desenho. É o que impede
>   alguém gravar `'expired'` e desfazer D3 em silêncio; tem teste.
> - Também sem drift: `id` e `updated_at` ficaram **sem default no banco** (Prisma os gera no cliente).
> - **Medição colateral:** a RLS desta tabela — e de todas as outras — **não está em vigor**, porque a
>   role de conexão é superuser. Detalhe e consequência no STATE.md. A policy nasceu com a chave certa
>   (`app.tenant_id`) mesmo assim.
> - Testes: `test/integration/invitations/invitations-schema.spec.ts`, **10 casos**, verdes. Migration
>   aplicada em `aira_app` e `aira_app_test`; `migrate diff` limpo para `invitations`.

- **O quê:** `model Invitation` no schema + relação `invitations Invitation[]` em `Tenant`; migration com `CREATE TABLE`, RLS, índice único parcial e o backfill dos legados.
- **Onde:** `apps/api-app/prisma/schema.prisma`, `apps/api-app/prisma/migrations/<ts>_add_invitations/migration.sql`
- **Depende de:** —
- **Reusa:** padrão de RLS de `20260810000000_add_llm_usage_events/migration.sql:33-36`; padrão de backfill SQL de `20260614000000_backfill_workspace_feature_flag/migration.sql`
- **Feito quando:**
  - A policy usa `current_setting('app.tenant_id', true)::uuid` — **não** `app.current_tenant_id`. Ver o aviso do design §2.2(a): copiar de `uploads`/`documents` produz isolamento inerte, porque `withTenant` seta `app.tenant_id` (`prisma.service.ts:38`).
  - Índice `invitations_pending_unique` em `(tenant_id, email) WHERE status = 'pending'`, criado por SQL (Prisma não expressa índice parcial) e apontado por comentário no `schema.prisma`.
  - Backfill na ordem certa: `INSERT ... SELECT FROM users WHERE status='pending'` **antes** do `DELETE`. `expires_at = now() - interval '1 second'` (nasce expirado); `token_hash = 'legacy:' || u.id` (66 chars, nunca colide com SHA-256 hex).
  - A migration foi **aplicada**, não só criada. `prisma migrate dev --create-only` não aplica — lição L-10 do STATE.md, com 500 em runtime como sintoma.
- **Testes:** teste de repositório sobre base semeada — 2 pending + 3 active → 2 invitations expiradas, 0 users pending, 3 active intactos (CLA-US-08). Teste do índice parcial: dois pending com mesmo `(tenant, email)` violam; um pending + um revoked, não.
- **Portão:** `pnpm --filter api-app test` · `npx prisma migrate status` sem drift
- **Rastreia:** RN-CLA-001, RN-CLA-005, D1, D6

### ✅ T2 — [P] Envs: `APP_PUBLIC_URL` e limites de convite

> **Feito em 11/09/2026.** As três envs estão em `config/env.ts`; o literal
> `'https://app.aira.com.br'` saiu do `invite-customer-members.usecase.ts`. `INVITE_RATE_LIMIT_TTL`
> ficou **em segundos**, espelhando `AUTH_RATE_LIMIT_TTL` da `api-auth` — o `* 1000` para ms fica no
> ponto de uso, como lá. Não havia suíte de env na `api-app`; criei `src/config/__tests__/env.spec.ts`
> (3 casos). O aviso do secret está no comentário do próprio `env.ts` e atualizado no STATE.md.

- **O quê:** `APP_PUBLIC_URL: z.string().url().default('http://localhost:5173')`, `INVITE_RATE_LIMIT_TTL`, `INVITE_RATE_LIMIT_MAX`.
- **Onde:** `apps/api-app/src/config/env.ts`
- **Depende de:** —
- **Reusa:** padrão do arquivo (todo campo tem default de dev — `DATABASE_URL:17`, `API_AUTH_URL:40`); nomes espelhando `AUTH_RATE_LIMIT_TTL`/`_MAX` da `api-auth`
- **Feito quando:**
  - As três envs validam no boot com default de desenvolvimento.
  - O literal `'https://app.aira.com.br'` de `invite-customer-members.usecase.ts:309` foi trocado pela env — mesma dívida, mesmo arquivo.
  - ⚠️ **Registrar no handoff:** o secret de dev/homolog/prod precisa carregar `APP_PUBLIC_URL`. Com o default, **o boot não falha** — o e-mail sai com link para `localhost`. É o risco de maior grau do design (§13); já está em Todos no STATE.md.
- **Testes:** teste de env (se houver suíte) ou asserção no teste do serviço de e-mail de que o link usa a env
- **Portão:** `pnpm --filter api-app typecheck && pnpm --filter api-app test`
- **Rastreia:** NFR-CLA-005, NFR-CLA-002

### ✅ T3 — [P] Extrair validação de e-mail para `domain/shared`

> **Feito em 11/09/2026.** A função foi **movida com o JSDoc inteiro** (a medição contra ReDoS junto);
> `CustomerMember.isValidEmail` virou alias de uma linha para não quebrar quem chamava pela entidade.
> **Desvio deliberado na suíte:** a task dizia "mover a suíte" *e* "os testes existentes continuam
> verdes **sem edição**" — as duas coisas não cabem juntas, porque os casos existentes exercitam
> `CustomerMember.create()`, não a função. Resolvi pelo segundo: `customer-member.entity.spec.ts`
> ficou **intocado**, e `domain/shared/__tests__/email.spec.ts` carrega a mesma tabela batendo na
> função direto. A entidade prova que continua ligada à regra; o arquivo novo prova a regra.
> Acrescentei `normalizeEmail` (trim + lowercase) e um caso de complexidade linear (64.000 chars).

- **O quê:** mover `isValidEmail` de `CustomerMember` para `domain/shared/email.ts`, exportada; `CustomerMember` passa a importá-la.
- **Onde:** `apps/api-app/src/domain/shared/email.ts` (novo), `apps/api-app/src/domain/customer-member/customer-member.entity.ts`
- **Depende de:** —
- **Reusa:** a implementação **inteira**, incluindo o JSDoc de `customer-member.entity.ts:135-157`
- **Feito quando:**
  - A função foi **movida, não reescrita.** O comentário carrega medição contra ReDoS (60.037 entradas, zero divergências, `typescript:S5852`) e os casos que surpreendem — `a@.b.com` e `a@b..com` são **aceitos**. Reescrever de memória perde isso.
  - Os testes existentes de e-mail de `CustomerMember` continuam verdes sem edição.
- **Testes:** mover a suíte de e-mail para `domain/shared/__tests__/email.spec.ts`, preservando os casos de borda
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** —  (habilita T5)

### ✅ T4 — [P] Política de senha no backend

> **Feito em 11/09/2026.** `domain/shared/password-policy.ts`, com a regra idêntica e ponteiro
> recíproco entre os dois arquivos. O servidor **não** replica `strength` — medidor de força é
> afordância de UI, não critério de aceitação; está dito nos dois comentários. A suíte carrega os 8
> casos do front mais 4 de borda (7 vs. 8 chars, espaço, acento não conta como maiúscula ASCII).

- **O quê:** `validatePassword` como função pura no domínio da `api-app`: ≥8 caracteres, ≥1 maiúscula, ≥1 número.
- **Onde:** `apps/api-app/src/domain/shared/password-policy.ts` (novo)
- **Depende de:** —
- **Reusa:** a regra de `apps/web/src/lib/password-strength.ts:17-36` (fonte única declarada no front)
- **Feito quando:**
  - A regra é **idêntica** à do front. O backend é a barreira; a tela é conveniência (RN-CLA-018).
  - O arquivo cita `apps/web/src/lib/password-strength.ts` no comentário de topo, e vice-versa. Não há pacote compartilhado de regras de domínio entre os dois apps — a sincronia é detectável, não automática (design §7).
- **Testes:** `domain/shared/__tests__/password-policy.spec.ts` com **os mesmos casos de borda** da suíte do front (senha de 7 e 8 chars, sem maiúscula, sem número, só maiúsculas, vazia)
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-018, NFR-CLA-003

---

## Fase 1 — Domínio

### ✅ T5 — Entidade, porta e erros de convite

> **Feito em 11/09/2026.** Entidade, porta (`INVITATION_REPOSITORY` + tipos de `acceptAtomically`) e
> os quatro erros. Dois achados:
> - **`DomainError` já carrega `httpStatus`** (`domain/errors/domain-error.ts:3`). Isso **responde
>   antecipadamente ao ponto aberto 3 do design** (§16), que T19 mandava medir: não é preciso mapa de
>   erro → HTTP no controller, o status mora na classe do erro. 410/409/422/404 já estão lá, com
>   teste.
> - **Desvio de comportamento, registrado:** `create()` valida o e-mail **antes** de normalizar, então
>   `' a@b.com '` é **reprovado**, não aparado. É o comportamento de `CustomerMember.create()`, cuja
>   tabela de contrato fixa exatamente esses dois casos como inválidos. Aparar aqui faria o mesmo
>   e-mail passar por um caminho e falhar no outro. **Consequência para T20:** aparar é papel do DTO —
>   se a UI permitir colar e-mail com espaço, o DTO precisa de `.trim()`.
> - `rotate()` também limpa `acceptedAt`/`revokedAt` e devolve o status a `pending`: sem isso, um
>   convite revogado rotacionado ficaria com carimbo de revogação e status pendente ao mesmo tempo.
> - Testes: `invitation.entity.spec.ts` (21) + `invitation.errors.spec.ts` (6).

- **O quê:** `Invitation` (entidade), `InvitationRepository` (porta + símbolo), `invitation.errors.ts`.
- **Onde:** `apps/api-app/src/domain/invitation/{invitation.entity,invitation.repository,invitation.errors}.ts`
- **Depende de:** T3
- **Reusa:** padrão de `CustomerMember` (construtor privado, `create`/`reconstitute`, getters, `toProps`); `DomainError` de `domain/errors/domain-error`; padrão de símbolo de `customer-member.repository.ts:3`
- **Feito quando:**
  - `create()` devolve `{ invitation, plainToken }` — o token em claro existe **só** neste retorno.
  - `rotate(now?)`, `accept(now?)`, `revoke(now?)`, `isExpired(now = new Date())`, `isUsable(now = new Date())`.
  - Tempo injetado por **parâmetro default**, não por porta `Clock` — atende NFR-CLA-006 sem introduzir DI que o repositório não usa em nenhum outro lugar (design §3.1).
  - `InvitationStatus = 'pending' | 'accepted' | 'revoked'`. **Sem `'expired'`** — é derivado (D3).
  - `INVITATION_TTL_DAYS = 7` exportado como constante, não literal espalhado.
  - Erros com os `code` do design §3.4. `InvitationInvalidError` tem **uma** mensagem para os quatro casos (inexistente, expirado, revogado, consumido).
- **Testes:** `domain/invitation/__tests__/invitation.entity.spec.ts` — criação, rotação reinicia validade, `accept`/`revoke` mudam status e timestamp, `isExpired`/`isUsable` com data explícita nas duas bordas, e-mail inválido lança
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-001..004, 010..012, 019, NFR-CLA-006

### ✅ T6 — [P] Geração e hash do token

> **Feito em 11/09/2026.** `crypto.randomBytes(32)` → base64url (43 chars), SHA-256 hex. A suíte fixa
> um **vetor de referência público** (`hashToken('abc')`): se alguém trocar o algoritmo, os tokens já
> emitidos parariam de validar em silêncio — este caso quebra antes. 8 casos, verdes.

- **O quê:** `gerarToken()` (32 bytes → base64url) e `hashToken(plain)` (SHA-256 hex).
- **Onde:** `apps/api-app/src/domain/invitation/invitation.token.ts` (novo)
- **Depende de:** —
- **Reusa:** `node:crypto` (o repositório já o usa em `customer-member.entity.ts:1`)
- **Feito quando:**
  - `crypto.randomBytes(32)`, não `Math.random` nem `randomUUID` — UUID v4 tem 122 bits de entropia e formato reconhecível; o token precisa de 256 bits opacos.
  - Hash **determinístico** (SHA-256), não argon2. Justificativa no design §3.2: o token é aleatório de 256 bits, não há dicionário a encarecer, e argon2 destruiria o lookup indexado por `token_hash @unique` — validar exigiria varrer linhas.
  - Nenhuma função loga o token em claro.
- **Testes:** `domain/invitation/__tests__/invitation.token.spec.ts` — hash determinístico para a mesma entrada; duas chamadas de `gerarToken` diferem; comprimento do hash é 64 (hex de SHA-256); o token não é derivável do hash
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-009, NFR-CLA-001

---

## Fase 2 — Infraestrutura

### ✅ T7 — Repositório Prisma: leituras e `save`

> **Feito em 11/09/2026.** `findByTokenHash` fora de `withTenant`; as outras cinco dentro. Duas notas:
> - **Divergência consciente do irmão:** `PrismaCustomerMemberRepository` **não** usa `withTenant` em
>   nenhum método — consulta direto. Segui o que o design pede para a tabela nova (o padrão correto),
>   e não o que o vizinho faz. Custa um `BEGIN/COMMIT` por leitura; vale pelo dia em que a role deixar
>   de ser superuser.
> - `save` **não** inclui `email` nem `tenantId` no `update`: mudar qualquer um faria a linha trocar de
>   identidade por baixo do índice único parcial. Tem teste.
> - Testes: `__tests__/prisma-invitation.repository.spec.ts`, 15 casos com Prisma dublado.

- **O quê:** `PrismaInvitationRepository` com `findByTokenHash`, `findById`, `findPendingByEmail`, `listUsableByTenant`, `countUsableByTenant`, `save`.
- **Onde:** `apps/api-app/src/infrastructure/persistence/prisma-invitation.repository.ts` (novo)
- **Depende de:** T1, T5, T6
- **Reusa:** padrão de `prisma-customer-member.repository.ts`; `prisma.withTenant` para as leituras escopadas
- **Feito quando:**
  - `findByTokenHash` roda **fora** de `withTenant` — na rota pública o tenant é desconhecido até o convite ser achado. Precedente: `user.repository.ts:179` (`findByEmailGlobally`) e `prisma-customer-member.repository.ts:59`, pelo mesmo motivo.
  - Todas as demais rodam dentro de `withTenant`.
  - `listUsableByTenant` e `countUsableByTenant` filtram `status='pending' AND expires_at > now` — expirado não aparece nem conta (RN-CLA-005/006).
  - Nenhum método devolve `tokenHash` para fora do domínio.
- **Testes:** `infrastructure/persistence/__tests__/prisma-invitation.repository.spec.ts` — pendente válido conta e lista; expirado não; revogado não; aceito não; `findByTokenHash` acha sem contexto de tenant
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-005, RN-CLA-006

### ✅ T8 — `acceptAtomically`: a unidade de trabalho do aceite ⚠️ crítica

> **Feito em 11/09/2026.** CAS → recontagem → checagem de e-mail → `INSERT` explícito, numa transação.
> Recusa por exceção-sentinela interna (`AbortarAceite`), porque dentro de `$transaction` **retornar
> faz commit** — só exceção desfaz; ela vira valor de volta na borda e nunca escapa do arquivo.
>
> **Descoberta que mudou o desenho: o aceite é NEUTRO EM ASSENTO.** A task mandava contar dentro da
> transação "senão fica janela para dois aceites no mesmo assento". Escrevi um `pg_advisory_xact_lock`
> por tenant para fechá-la e **removi depois de derivar a aritmética**: o aceite converte um pendente
> reservado em um ativo, 1 para 1, então `used` nunca sobe. Cada transação exclui o próprio convite da
> contagem (o CAS veio antes) e inclui o do outro — a soma do par é a mesma dos dois pendentes
> iniciais. Logo não existe a janela, e o lock só serializaria uma rota **pública e sem sessão**,
> dando a quem quisesse uma fila para encher de graça. A invariante e a razão estão no comentário do
> passo 2 e em dois testes de concorrência.
>
> Corolário que vale registrar: a recusa por assento só dispara quando a organização **já estava acima
> do teto** (rebaixamento de plano entre o convite e o aceite), e nesse caso recusa **todos** os
> aceites, não um sim outro não. Alguém precisa revogar um convite ou remover um membro.
>
> **A checagem de e-mail existente é escopada ao tenant**, não global. É o que o
> `@@unique([tenantId, email])` cobre e onde mora o risco de sobrescrever senha. Homônimo em outra
> organização já é barrado no momento do convite; repetir a busca global aqui seria **pior**: no dia
> em que a RLS entrar em vigor ela filtraria a consulta ao tenant corrente e a checagem "global"
> passaria a mentir em silêncio. ⬜ Lacuna conhecida, para T15/T30 decidirem: alguém convidado para A
> que vira usuário de B **entre** o convite e o aceite consegue existir nos dois.
>
> Testes: `test/integration/invitations/accept-atomically.spec.ts`, **19 casos contra banco real** —
> incluindo a asserção que guarda a regressão de segurança (hash da senha do usuário pré-existente
> idêntico antes e depois) e dois casos de concorrência com `Promise.all`.

- **O quê:** um método, uma transação `withTenant`: CAS no convite → recontagem de assento → checagem de e-mail existente → `INSERT` do usuário.
- **Onde:** `apps/api-app/src/infrastructure/persistence/prisma-invitation.repository.ts`
- **Depende de:** T7
- **Reusa:** `prisma.withTenant` (`prisma.service.ts:33-41`)
- **Feito quando:**
  - **CAS de uma linha:** `UPDATE invitations SET status='accepted' WHERE id=:id AND status='pending' AND expires_at > :now`. Contagem 0 ⇒ `{ ok:false, reason:'invalid' }`. É o que garante uso único: dois cliques simultâneos, um vence.
  - **Assento recontado dentro da transação** (users `active` + invitations usáveis vs `seatsLimit`) ⇒ `{ ok:false, reason:'no-seat' }` com rollback. Contar fora e inserir dentro deixa janela para dois aceites no mesmo assento (D11).
  - ⚠️ **`INSERT` explícito. NÃO reusar `UserRepository.createForTenant`.** Ele é idempotente por e-mail e devolve `{ isNew:false }` com o usuário existente (`user.repository.ts:232-247`); gravar a senha no registro devolvido faria **qualquer token de convite virar chave para redefinir a senha de uma conta ativa**, inclusive de um `customer-admin`. E-mail pré-existente é motivo de **recusa** (`reason:'user-exists'`), nunca de atualização.
  - Usuário criado com `status='active'`, `password_hash` preenchido, `app_role` = role do convite, `keycloak_id = null`.
  - Resultado discriminado: `{ ok:true, userId }` | `{ ok:false, reason:'invalid'|'no-seat'|'user-exists' }`. Sem exceção para o fluxo esperado.
- **Testes:** mesmo arquivo de T7 — sucesso; segundo CAS sobre convite já aceito devolve `invalid`; expirado devolve `invalid`; sem assento devolve `no-seat` **e não cria usuário**; e-mail já existente devolve `user-exists` **e a senha do usuário existente permanece intacta** (asserção explícita do hash antes/depois)
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-010, RN-CLA-015, RN-CLA-016

### ✅ T9 — [P] `countActiveByTenant` deixa de contar `pending`

> **Feito em 11/09/2026.** Estreitado para `status: 'active'`, comentário da porta reescrito. O teste
> previsto **mudou de asserção**, como a task antecipava: `prisma-customer-member.repository.spec.ts`
> provava que `countActiveByTenant` somava `pending`; agora prova que as duas contagens olham só para
> `active` e que a diferença entre elas é o filtro de `appRole`. Está marcado no próprio arquivo como
> mudança intencional, com a data e o motivo — **anotar no commit**.

- **O quê:** estreitar de `status: { in: ['active','pending'] }` para `status: 'active'` e reescrever o comentário da porta.
- **Onde:** `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts:65-69`, `apps/api-app/src/domain/customer-member/customer-member.repository.ts:11-17`
- **Depende de:** T1 (o backfill remove os `pending` legados)
- **Reusa:** —
- **Feito quando:**
  - Depois de D1 + D6 nenhum `User` nasce `pending`: o convite virou `Invitation` e o aceite cria `active`. O `in` casava um valor que não existe mais.
  - O comentário da porta (que hoje explica a diferença com `countActiveAdminsByTenant` **pelo `pending`**) foi reescrito — senão alguém conclui, no ano que vem, que existem usuários pendentes.
  - `disabled` continua **fora** da conta: é o comportamento atual e esta entrega não o revisa.
- **Testes:** o teste existente que cobre `pending` na contagem muda de asserção — é mudança **intencional** de comportamento, não regressão. Documentar no commit.
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-005

### ✅ T10 — Wiring do `PersistenceModule`

> **Feito em 11/09/2026.** Provider e export, com comentário no `exports` lembrando que a falta dele
> falha em runtime e não no typecheck.

- **O quê:** registrar e exportar `INVITATION_REPOSITORY`.
- **Onde:** `apps/api-app/src/infrastructure/persistence/persistence.module.ts`
- **Depende de:** T7
- **Reusa:** o padrão `{ provide: X_REPOSITORY, useClass: PrismaX }` (linhas 68-71 para o de membros)
- **Feito quando:** provider registrado **e** presente em `exports:` — faltando o export, todo módulo consumidor falha na injeção em runtime, não em typecheck
- **Testes:** cobertos indiretamente pelos testes de controller que sobem o módulo
- **Portão:** `pnpm --filter api-app typecheck && pnpm --filter api-app test`
- **Rastreia:** —

---

## Fase 3 — Aplicação

### ✅ T11 — `GetSeatUsageUseCase`: a conta de assentos em um só lugar

> **Feito em 11/09/2026.** Injetado nos dois lugares — o cap do convite e a Visão geral —, que agora
> não podem divergir. Ganhou `remaining()` para o cap não refazer a subtração.
>
> ⚠️ **Uma coerção preservada de propósito:** o use case expõe `limit: number | null`, mas o DTO da
> Visão geral faz `?? 0`. O front já recebia `0` para "sem plano" (`kpis.seatsLimit` sempre coagiu) e
> a tela foi construída em cima disso — mudar aqui alteraria o que a Visão geral renderiza numa fase
> que não é sobre o front. Quem decide o cap enxerga o `null` correto. **A ambiguidade do `0` está em
> Todos no STATE.md, para T26/T27 resolverem.**

- **O quê:** use case de leitura que soma usuários ativos + convites usáveis e devolve o limite do plano.
- **Onde:** `apps/api-app/src/application/organization/get-seat-usage.usecase.ts` (novo)
- **Depende de:** T7, T10
- **Reusa:** `CUSTOMER_ACCOUNT_REPOSITORY` (para `seatsLimit`), `CUSTOMER_MEMBER_REPOSITORY`, `INVITATION_REPOSITORY`
- **Feito quando:**
  - `GetOrganizationOverviewUseCase` passa a usá-lo em lugar do `countActiveByTenant` direto (`get-organization-overview.usecase.ts:46`).
  - O cap do convite (T12) usa o **mesmo** use case. Hoje a conta está em dois lugares (`invite-customer-members.usecase.ts:68-73` e o overview); duas cópias divergem na primeira mudança.
  - `seatsLimit` nulo devolve `limit: null` e nunca aplica limite (RN-CLA-008).
- **Testes:** `application/organization/__tests__/get-seat-usage.usecase.spec.ts` — pendente conta; expirado, revogado e aceito não contam; `seatsLimit` nulo
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-005, RN-CLA-008, RN-OAM-010 (substituída)

### ✅ T12 — Cenário de e-mail + serviço de envio

> **Feito em 11/09/2026.** `onboarding.invite.accept` nos 3 locales, em `SCENARIO_DEFAULTS` **e** no
> `SCENARIO_CATALOG` do seed; `SendInvitationEmailService` compartilhado pelos três caminhos.
> `buildAcceptLink` é estático e único — nenhum outro lugar conhece o formato da URL de aceite.
>
> ⚠️ **Achado ao escrever esta task: o e-mail de convite MJV nunca é enviado.** O catálogo grava
> `onboarding.invite.mjv-member` (hífen) e o código pede `...mjv_member` (sublinhado) — conferido
> contra o banco de dev. Como `GetMessageUseCase` exige a LINHA em `email_scenarios` antes de cair no
> default, ele lança, o try/catch de `sendMjvInviteEmail` engole, e sobra só a auditoria de falha.
> **Não corrigido** (ramo MJV intocável, RN-CLA-022); está em Todos no STATE.md. Criei
> `scenario-catalog.spec.ts`, que cruza os dois lados e quebra se aparecer uma **segunda**
> divergência — e quebra também quando a primeira for corrigida, nos dois casos pedindo que alguém
> olhe.

- **O quê:** cenário `onboarding.invite.accept` nos 3 locales + `SendInvitationEmailService` compartilhado por convidar, reenviar e reconvidar-expirado.
- **Onde:** `apps/api-app/src/application/email-template/scenario-defaults.ts`, `apps/api-app/prisma/seed.ts`, `apps/api-app/src/application/invitation/send-invitation-email.service.ts` (novo)
- **Depende de:** T2
- **Reusa:** `GetMessageUseCase`, `MAILER_SERVICE`, `INTERNAL_AUDIT_REPOSITORY`; corpo HTML espelhando `onboarding.invite.customer_member` (`scenario-defaults.ts:101-124`)
- **Feito quando:**
  - Variáveis: `{{link_aceite}}`, `{{validade_dias}}`, `{{nome_cliente}}`, `{{nome_quem_convidou}}`. **Sem `{{nome_convidado}}`** — no convite não se sabe o nome (D7); conferir na revisão de copy se o texto lê bem sem cumprimento nominal.
  - O bloco de senha temporária dá lugar ao CTA do link; o rodapé de "30 minutos" dá lugar a `{{validade_dias}} dias`.
  - Cenários `...customer_member`, `...customer_admin` e `...mjv_member` ficam **intocados** (D8) — são editáveis pelo mjv-admin e podem ter linhas customizadas no banco.
  - Link montado como `${env.APP_PUBLIC_URL}/convite/${plainToken}`.
  - Falha de envio **não** reverte o convite: audita e segue (RN-CLA-021).
- **Testes:** teste do serviço — corpo sem nenhum `{{` residual, link presente, falha do mailer não propaga e gera auditoria
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-021, CLA-US-02

### ✅ T13 — `InviteCustomerMembersUseCase`: o ramo de cliente ⚠️ suíte grande existente

> **Feito em 11/09/2026.** `memberRepo.save` saiu do ramo de cliente: nenhum `User` nasce no convite.
>
> **Contrato de não-regressão do ramo MJV — cumprido, com a ressalva honesta.** Sete casos do bloco
> MJV passam **sem nenhuma edição**. Três mudaram sem tocar asserção: dois só trocaram a construção
> posicional da use case por um helper `rebuild()` (a lista foi de 9 para 12 argumentos), e um teve
> `'created'` → `'invited'` no item de **cliente** de um lote misto — o item MJV segue `'error'` pelo
> mesmo motivo. O corpo de `handleMjvInvite` e `sendMjvInviteEmail` está intocado; só as
> **assinaturas** ganharam `InviteItem & { name: string }`, porque `name` virou opcional. O fallback
> de nome é resolvido em `execute`, ANTES do despacho, exatamente para o corpo do ramo MJV não
> precisar saber disso.
>
> **Dois testes foram SUBSTITUÍDOS, não consertados.** Os de "provedor indisponível → membro criado
> sem keycloakId e sem e-mail" descreviam a dívida que esta entrega fecha: o convidado não recebia
> nada e não conseguia entrar. Esse estado deixou de existir. No lugar entraram três casos que provam
> a propriedade mais forte — o resultado é o MESMO com o provedor disponível, indisponível ou
> explodindo, porque o ramo de cliente não fala com ele.
>
> **A fonte de falha dos testes de erro inesperado mudou** de `authProvision` para
> `invitationRepo.save`: o ramo não chama mais o provedor, então injetar erro por ali não exercitaria
> nada. A propriedade guardada — mensagem genérica, sem vazar rota/status, com auditoria `critical` —
> é a mesma.
>
> `rotate()` + `updateRole()` no reconvite de expirado: o perfil escolhido AGORA prevalece. Sem isso,
> reconvidar alguém como Admin o traria de volta como User, em silêncio.

- **O quê:** `handleCustomerMemberInvite` passa a criar `Invitation` em vez de `User`.
- **Onde:** `apps/api-app/src/application/customer-member/invite-customer-members.usecase.ts`
- **Depende de:** T5, T7, T11, T12
- **Reusa:** a estrutura atual — assinatura pública, laço por item, `reportUnexpected` (linhas 118-141)
- **Feito quando:**
  - Fluxo do design §5.1: duplicado por membro → duplicado global (mensagem `Usuário já está cadastrado em outro cliente` **preservada**) → pendente usável ⇒ `duplicate` → pendente **expirado** ⇒ `rotate()` na linha existente → senão `create()` → save → auditoria → e-mail.
  - **Reconvidar expirado reutiliza a linha.** Não é otimização: o índice único parcial de T1 bloqueia um segundo `pending` para o mesmo `(tenant, email)`, e expirado continua `pending` (design §2.2(b)). Sem isso o AC 5 da CLA-US-06 não passa.
  - `memberRepo.save` **sai** do ramo de cliente. É a mudança que fecha o problema: nenhum `User` nasce no convite.
  - `InviteResultStatus` ganha `'invited'`; `'provisioned_pending'` deixa de ser produzido.
  - O cap usa `GetSeatUsageUseCase` (T11), com recusa do lote **inteiro** antes de qualquer criação.
  - ⚠️ **`USER_PROVISION_PORT` continua injetado e usado** — `handleMjvInvite` o chama (linha 252). D1 de `convite-membros-sem-provedor-identidade` mandou preservar o contrato; nada aqui o remove.
  - ⚠️ **`handleMjvInvite` e `sendMjvInviteEmail` (linhas 240-328) não são tocados.**
- **Testes:** `application/customer-member/__tests__/invite-customer-members.usecase.spec.ts` — suíte **existente**. Os casos do ramo MJV devem passar **sem edição de asserção** (RN-CLA-022): se um deles precisar de edição, é sinal de que o ramo foi tocado por engano. Os do ramo de cliente mudam de `created`+`memberRepo.save` para `invited`+`invitationRepo.save`. Casos novos: pendente usável ⇒ duplicate; pendente expirado ⇒ rotação da mesma linha.
- **Portão:** `pnpm --filter api-app test` — **sem contagem de falha nova**
- **Rastreia:** RN-CLA-001..008, 013, 014, 022, 023

### ✅ T14 — [P] Reenviar, revogar e listar

> **Feito em 11/09/2026**, num arquivo só (`manage-invitations.usecase.ts`) em vez de três: as três
> use cases compartilham repositório, auditoria e o mesmo escopo por tenant, e quebrá-las em arquivos
> de ~40 linhas espalharia a regra sem separar responsabilidade.
>
> Revogar um convite **expirado** é permitido de propósito: ele continua `pending` (D3) e por isso
> continua ocupando a chave do índice único parcial — revogar é a única limpeza que existe sem job.

- **O quê:** `ResendInvitationUseCase`, `RevokeInvitationUseCase`, `ListInvitationsUseCase`.
- **Onde:** `apps/api-app/src/application/invitation/{resend,revoke,list}-invitation*.usecase.ts` (novos)
- **Depende de:** T5, T7, T12
- **Reusa:** `SendInvitationEmailService` (T12), `INTERNAL_AUDIT_REPOSITORY`
- **Feito quando:**
  - Reenviar: `rotate()` ⇒ token novo + validade cheia; o token anterior deixa de valer **imediatamente** (RN-CLA-011).
  - Reenviar convite **não usável** (expirado, aceito, revogado) ⇒ `InvitationNotFoundError`. Deliberado: pela listagem o admin nunca vê expirados, então "reenviar um expirado" só vem de requisição fabricada; o caminho legítimo é convidar de novo (design §5.2).
  - Revogar é **idempotente**: `status !== 'pending'` ⇒ `InvitationNotFoundError`, sem explodir.
  - Ambos escopados por `tenantId` — convite de outra organização não é alcançado (RN-CLA-024).
  - Auditoria em cada operação (RN-CLA-021).
- **Testes:** `application/invitation/__tests__/*.usecase.spec.ts` — rotação invalida o token anterior (hash muda); revogar duas vezes; cross-tenant recusado; auditoria gravada
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-011, 012, 021, 024

### ✅ T15 — `AcceptInvitationUseCase` e `GetInvitationUseCase` ⚠️ crítica

> **Feito em 11/09/2026.** A ordem senha-antes-do-token está fixada por **três** testes, não um:
> senha fraca não consulta o token, não paga o custo do argon2, e lança antes de qualquer I/O.
>
> A igualdade das quatro mensagens é asserida por `new Set(mensagens).size === 1` — igualdade **entre
> elas**, não contra um texto esperado. Um texto esperado continuaria passando se alguém mudasse as
> quatro juntas para algo que revela a causa.
>
> `user-exists` é indistinguível de token inválido na RESPOSTA (revelaria, para quem ainda não faz
> parte da organização, que aquele e-mail já tem conta nela) mas é distinguível na AUDITORIA, que é
> onde quem administra precisa enxergar.

- **O quê:** validação do token para a tela e o aceite propriamente dito.
- **Onde:** `apps/api-app/src/application/invitation/{accept,get}-invitation.usecase.ts` (novos)
- **Depende de:** T4, T8, T11
- **Reusa:** `PasswordService` (`infrastructure/users/password.service.ts`), `validatePassword` (T4), `acceptAtomically` (T8)
- **Feito quando:**
  - Ordem do design §5.3: **senha validada antes** do lookup do token. Assim senha fraca não consome tentativa de token no rate limit, e o argon2 — caro por construção — só roda depois de o convite ter passado.
  - As quatro causas de falha do token produzem `InvitationInvalidError`, com **a mesma mensagem** (RN-CLA-019).
  - `reason:'no-seat'` ⇒ `InvitationSeatUnavailableError` + auditoria `warning`; `reason:'user-exists'` ⇒ `InvitationInvalidError` + auditoria `warning`.
  - `GetInvitationUseCase` devolve `{ email, organizationName, role }` — **nada** além disso, e nunca o `tokenHash`.
  - O retorno do aceite **não** carrega token nem cookie de sessão (D10).
  - Auditoria `'Convite aceito'` em caso de sucesso.
- **Testes:** `application/invitation/__tests__/accept-invitation.usecase.spec.ts` — sucesso; as 4 causas com **mensagem idêntica** (asserção de igualdade entre elas, não só do texto); senha fraca; sem assento; **e-mail já existente não sobrescreve a senha**; resposta sem `Set-Cookie`/token
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-010, 015..019

---

## Fase 4 — Apresentação (`api-app`)

### ✅ T16 — [P] `GatewayOriginGuard`: recuperar a prova de origem ⚠️ segurança

> **Concluída 11/09/2026.** A checagem virou a função `assertGatewayOrigin` em
> `common/guards/gateway-origin.guard.ts`; o `GatewayContextGuard` passou a chamá-la. **Uma única
> comparação do segredo no `api-app`** — era o ponto da extração, e há teste afirmando que as duas
> superfícies usam o mesmo código, não cópias. Os 8 casos de `gateway-context.guard.spec.ts` passam
> sem edição. A mensagem genérica tem teste próprio: as duas recusas (header ausente e header
> divergente) produzem texto idêntico e nenhuma ecoa o valor recebido.

- **O quê:** extrair a checagem de `x-gateway-token` do `GatewayContextGuard` para um guard próprio, sem tenant nem roles.
- **Onde:** `apps/api-app/src/common/guards/gateway-origin.guard.ts` (novo), `apps/api-app/src/common/guards/gateway-context.guard.ts`
- **Depende de:** —
- **Reusa:** as linhas 52-55 do `GatewayContextGuard`, **incluindo** a mensagem genérica (`'Origem não confiável'`, que não revela o motivo nem o token)
- **Feito quando:**
  - ⚠️ **O problema que isto resolve:** `GatewayContextGuard` checa `x-gateway-token` **depois** do early-return de `isPublic` (`gateway-context.guard.ts:36-55`). Uma rota `@Public()` fica sem nenhuma prova de que a requisição veio do gateway. Hoje isso não incomoda porque as `@Public` são de health — mas a de aceite **escreve usuário e senha**.
  - A checagem foi **extraída**, não duplicada: o segredo comparado em dois lugares pode divergir.
  - `GatewayContextGuard` segue com comportamento idêntico para rotas não-públicas (os testes existentes de `gateway-context.guard.spec.ts:67-101` passam sem edição).
  - O gateway anexa o header em **toda** requisição do proxy `/app`, sem condição (`api-gateway/src/app.ts:178-181`) — a rota pública o recebe normalmente.
- **Testes:** `common/guards/__tests__/gateway-origin.guard.spec.ts` — sem header ⇒ 401; header divergente ⇒ 401; header correto ⇒ passa. E os testes existentes do `GatewayContextGuard` verdes sem edição.
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** NFR-CLA-004 (superfície), design §6.2

### ✅ T17 — [P] `ThrottlerModule` na `api-app`

> **Concluída 11/09/2026.** `@nestjs/throttler@^6.5.0` (mesma versão da `api-auth`), registrado no
> `AppModule` **sem guard global**, `ttl` em segundos no env × 1000 no uso.
>
> **A medição pedida, e o que ela mudou:**
>
> 1. `getTracker` **EXISTE** na v6.5.0 (`ThrottlerOptions.getTracker` e método protegido do guard).
>    Então o limite por token era possível — e foi **rejeitado por medida, não por falta de suporte**:
>    cada tentativa de força bruta carrega um token diferente, logo cada uma cairia num balde próprio
>    que nunca enche (proteção zero), e ainda daria ao atacante o poder de alocar um registro em
>    memória por palpite. Não é follow-up pendente: é requisito **medido e descartado**.
> 2. ⚠️ **Descoberta que muda o que o limite significa:** o tracker padrão é `req.ip`, o `api-app` só
>    recebe tráfego pelo proxy e o Express está **sem** `trust proxy` — então `req.ip` é sempre o IP do
>    gateway. Na prática isto é um limite **global por rota**, não por cliente: barra força bruta de
>    forma absoluta, mas deixa um atacante consumir a janela e atrasar quem foi convidado de verdade.
>    O limite por cliente pertence ao gateway (`config.rateLimit` no proxy `/app`, hoje **ausente** —
>    os proxies `/personas` e `/squad` têm, o `/app` não) e depende de `trustProxy` + XFF confiável,
>    que a plataforma inteira ainda não tem. **Registrado em Todos no STATE.md.**

- **O quê:** adicionar `@nestjs/throttler` e registrá-lo **sem** guard global.
- **Onde:** `apps/api-app/package.json`, `apps/api-app/src/app.module.ts`
- **Depende de:** T2
- **Reusa:** o padrão da `api-auth` — `ThrottlerModule.forRoot([{ ttl, limit }])` e `@UseGuards(ThrottlerGuard)` só nas rotas sensíveis (`api-auth/src/app.module.ts:26-31`, com o comentário explicando por que não é global)
- **Feito quando:**
  - **Sem** `ThrottlerGuard` global: health e as demais rotas seguem sem limite.
  - `ttl` em ms (a v6 usa ms — é o que o comentário da `api-auth` fixa).
  - **Medir antes de escrever:** a versão presente expressa tracker por token (`getTracker`)? Não foi verificado (design §6.2). Se não expressar, o limite por IP entrega a proteção principal (força bruta de token) e o limite por token vira **follow-up registrado** no STATE.md — não requisito abandonado em silêncio.
- **Testes:** teste de controller com N+1 requisições ⇒ resposta de rate limit
- **Portão:** `pnpm --filter api-app typecheck && pnpm --filter api-app test`
- **Rastreia:** RN-CLA-020, NFR-CLA-002

### ✅ T18 — Rotas autenticadas de convite

> **Concluída 11/09/2026.** As três no `CustomerMembersController` (`GET :customerId/invitations` 200,
> `POST :customerId/invitations/:invitationId/resend` 200, `DELETE :customerId/invitations/:invitationId`
> 204) e `GET admin/organization/invitations` no `OrganizationController`. Todas com
> `@ManagedCustomerId()`/`@TenantId()`, **nenhuma comparação manual de tenant**. +22 casos.
>
> O DTO de saída (`dto/pending-invitation.dto.ts`) é compartilhado pelos dois controllers de
> propósito: duplicar a forma é exatamente como `tokenHash` acabaria vazando em uma das cópias. Há
> teste nos dois lados afirmando que a resposta serializada não contém "token" nem "hash".
>
> ⚠️ **Assimetria deixada de pé, com consequência para o front:** o Customer Admin **lista** por
> `admin/organization/invitations` mas **age** por `admin/customers/:customerId/invitations/...`,
> precisando preencher um `:customerId` que, para ele, é inerte. Segui o plano (só `GET` no controller
> de organização) em vez de ampliar o escopo. Se incomodar na T26/T27, a saída é espelhar as duas
> ações no `OrganizationController` — **nunca** passar a ler o `:customerId` da URL no caminho de
> cliente. Registrado em Todos.
>
> Também corrigi o comentário de `OrganizationSeatsDto.used`, que ainda dizia "`active` + `pending`
> / `countActiveByTenant`" — semântica que a T9/T11 substituiu.

- **O quê:** listagem, reenvio e revogação nos controllers existentes + DTO de saída.
- **Onde:** `apps/api-app/src/presentation/admin/customer-members/{customer-members.controller,customer-members.module}.ts`, `apps/api-app/src/presentation/admin/organization/{organization.controller,organization.module}.ts`
- **Depende de:** T11, T14
- **Reusa:** `@ManagedCustomerId()`, `RolesGuard`/`@Roles` já na classe do `CustomerMembersController` (linhas 31-33)
- **Feito quando:**
  - `GET :customerId/invitations` (200), `POST :customerId/invitations/:id/resend` (200), `DELETE :customerId/invitations/:id` (204) no controller de membros; `GET admin/organization/invitations` no de organização.
  - **`@ManagedCustomerId()`, não `@Param('customerId')`** — o isolamento cross-tenant sai de graça (`managed-customer.ts:36-47`). Não escrever comparação manual de tenant: o padrão da casa é derivar do token, e comparar reintroduz o identificador na superfície.
  - O DTO de saída **não** tem `tokenHash`. Campos: `id`, `email`, `role`, `expiresAt`, `createdAt`, `invitedBy`. Validade restante calculada no front a partir de `expiresAt` — não enviada pré-formatada.
- **Testes:** `__tests__/customer-members.controller.spec.ts` e `organization.controller.spec.ts` — as três rotas; cross-tenant recusado; resposta sem `tokenHash`; testes existentes verdes
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-024, RN-CLA-026, CLA-US-04, CLA-US-07

### ✅ T19 — Controller público de convite

> **Concluída 11/09/2026.** `InvitationsController` com `@Public()` **e**
> `@UseGuards(GatewayOriginGuard, ThrottlerGuard)`; módulo próprio; 19 casos.
>
> - **Ponto aberto 3 fechado sem mapa**, como previsto: o `DomainExceptionFilter` global já honra
>   `httpStatus`. Teste afirma que as quatro causas produzem status + código + mensagem **idênticos**
>   (comparação entre si, não contra texto esperado) e que 409 ≠ 410.
> - **Ponto aberto 4 medido:** o `UsersModule` declara `PasswordService` em `providers` mas **não o
>   exporta** — importá-lo não o tornaria injetável. Provido direto no `InvitationsModule`; a classe
>   não tem estado nem dependência (casca sobre argon2 no default da lib), então duas instâncias
>   produzem e verificam os mesmos hashes.
> - **201 sem corpo.** O `userId` que o use case devolve **não sobe**: não há sessão a montar (D10) e
>   é identificador interno saindo por rota anônima.
> - O schema **não** replica a política de senha — ela mora no use case e responde 422. Se o zod
>   também a aplicasse, a mesma senha fraca responderia 400 ou 422 conforme a ordem dos validadores.
>   O `.max(1024)` é sanidade (não pagar argon2 sobre megabytes), não política. E **sem `.trim()` na
>   senha**: aparar muda o segredo em silêncio.
>
> ⚠️ **O critério "o token nunca aparece em log de requisição" não se cumpria sozinho.** Medido: o
> pino da `api-app` usa os serializers padrão, que gravam `req.url` inteiro, e não há `redact` em
> lugar nenhum — com o token no path, todo acesso ao link gravaria em log um segredo de 7 dias que
> cria usuário com senha. Escrevi `common/logging/mask-invitation-token.ts`, plugado como serializer
> de `req` no `AppModule`; casa **só** os dois paths públicos e deixa as rotas administrativas de
> convite legíveis. **O gateway loga a MESMA URL do lado dele** (`disableRequestLogging: false`,
> também sem redação) — está em Todos, para a T21.

- **O quê:** `InvitationsController` com as duas rotas públicas, módulo e mapa de erros → HTTP.
- **Onde:** `apps/api-app/src/presentation/invitations/{invitations.controller,invitations.module}.ts`, `dto/accept-invitation.dto.ts` (novos), `apps/api-app/src/app.module.ts`
- **Depende de:** T15, T16, T17
- **Reusa:** `@Public()` (`common/public.decorator`), `GatewayOriginGuard` (T16), `ThrottlerGuard` (T17), padrão de DTO zod de `invite-members.dto.ts`
- **Feito quando:**
  - `@Controller('invitations')` — externamente `/app/invitations/*`, porque o proxy usa `prefix: '/app'` com `rewritePrefix: ''` (`api-gateway/src/app.ts:172-173`).
  - `@Public()` **e** `@UseGuards(GatewayOriginGuard, ThrottlerGuard)`.
  - ✅ **Ponto aberto 3 JÁ MEDIDO na T5 (11/09/2026): não há mapa a escrever.** `DomainError` declara
    `httpStatus` como membro abstrato (`domain/errors/domain-error.ts:3`), e cada erro de convite já
    nasce com o seu. Resta só confirmar que o filtro global honra `httpStatus` — leitura de um
    arquivo, não investigação. Alvo confirmado: `InvitationInvalidError` ⇒ 410 (o **mesmo** status para os quatro casos — o status não pode diferenciar o que a mensagem esconde), `InvitationSeatUnavailableError` ⇒ 409 (distinguível de propósito), `WeakPasswordError` ⇒ 422.
  - **Medir:** `PasswordService` é exportado pelo `UsersModule` ou precisa ser provido aqui? (ponto aberto 4)
  - O token nunca aparece em log de requisição nem em mensagem de erro.
- **Testes:** `presentation/invitations/__tests__/invitations.controller.spec.ts` — 200 no GET válido; 410 nas quatro causas com corpo idêntico; 201 no aceite; 409 sem assento; 422 senha fraca; 401 sem `x-gateway-token`; rate limit
- **Portão:** `pnpm --filter api-app typecheck && pnpm --filter api-app test`
- **Rastreia:** RN-CLA-017, 019, 020, 026

### ✅ T20 — [P] DTO de convite: `name` opcional e `role`

> **Concluída 11/09/2026.** `name` opcional; string em branco **vira `undefined` em vez de 400** — o
> modal pode mandar o campo vazio e isso não é erro de entrada. `.trim()` no e-mail **antes** do
> `.email()` (verificado: o zod 3 roda os checks em ordem de declaração), que era a herança da T5:
> `Invitation.create()` reprova e-mail com espaço nas bordas em vez de aparar, então sem o trim aqui
> colar de uma planilha viraria "e-mail inválido".
>
> **A escolha entre as duas saídas para o ramo MJV**, que a task mandava registrar: o `name` ficou
> opcional no DTO e o **fallback foi resolvido em `execute`** (`item.name?.trim() || email.split('@')[0]`),
> antes do despacho — não condicional ao domínio do e-mail. Assim `handleMjvInvite` e
> `sendMjvInviteEmail` seguem recebendo nome definido e o corpo deles continua intocado (RN-CLA-022).

- **O quê:** `InviteMembersSchema` deixa de exigir `name` para o ramo de cliente.
- **Onde:** `apps/api-app/src/presentation/admin/customer-members/dto/invite-members.dto.ts`
- **Depende de:** T13
- **Reusa:** o schema atual (o enum de `role` na linha 8 **já** aceita `customer-admin`/`customer-member`)
- **Feito quando:**
  - `name` opcional (D7 — o nome é do aceite).
  - ⚠️ **Herdado da T5:** o DTO precisa de `.trim()` no e-mail. `Invitation.create()` (como
    `CustomerMember.create()`) **reprova** e-mail com espaço nas bordas em vez de aparar — a validação
    roda antes da normalização, de propósito, para as duas entidades terem a mesma regra. Sem o trim
    aqui, colar " ana@cliente.com " no modal vira erro de e-mail inválido.
  - ⚠️ O ramo MJV **ainda usa** `item.name` (`invite-customer-members.usecase.ts:253, 306`). Ou a validação fica condicional ao domínio do e-mail, ou o nome passa a opcional com o fallback `email.split('@')[0]` aplicado **no ramo MJV**. Escolher uma e registrar no commit — deixar `name` obrigatório contraria o critério de aceite; removê-lo sem tratar o ramo MJV quebra o e-mail de consultor.
- **Testes:** teste do DTO — convite sem nome passa; role fora do enum é recusada
- **Portão:** `pnpm --filter api-app test`
- **Rastreia:** RN-CLA-002, RN-CLA-003

---

## Fase 5 — Gateway

### ✅ T21 — [P] `isPublicPath` isenta a rota de aceite ⚠️ medir primeiro

> **Concluída 11/09/2026.** Duas linhas ancoradas em `isPublicPath`, +17 casos (6 unitários em
> `auth.helpers.spec.ts`, 11 em `invitations-public-path.spec.ts`).
>
> ⚠️ **A medição derrubou o que esta task supunha — e o design tinha escrito errado.** O path que
> chega ao hook `onRequest` **INCLUI** o prefixo `/app`: o hook roda antes do handler e o
> `rewritePrefix: ''` do `@fastify/http-proxy` só age ao encaminhar. Já havia prova disso rodando em
> produção — o `blockInternalPlugin` casa `/app/internal` (`plugins/block-internal.ts:14`) e
> funciona. O design §11 propunha `/^\/invitations\/[^/]+$/`, **sem** prefixo: escrito assim, nada
> casaria, o gateway devolveria 401 e o sintoma no front seria "convite inválido" para um convite
> perfeitamente bom — exatamente a armadilha que o próprio comentário do stream da v2 do squad
> documenta.
>
> **Um teste unitário de `isPublicPath` não responderia a pergunta** — ele só confirmaria a regex que
> eu mesmo escrevi. Por isso `invitations-public-path.spec.ts` sobe o app de verdade com
> `NODE_ENV=development` (com `test` o `authPlugin` nem é registrado, `app.ts:75`) contra um
> upstream-echo, e mede 200 vs. 401.
>
> O mesmo teste fixa o outro lado de graça: **a api-app recebe `/invitations/:token`, sem o `/app`**
> — que é a premissa do `maskInvitationToken` de lá. Antes isso era dedução; agora é asserção.
>
> Confirmado também que a isenção **não** afrouxa o `blockInternalPlugin` (`/app/internal/*` segue
> 404) e que as três rotas administrativas de convite seguem em 401.
>
> ⚠️ **Fora do escopo desta task, e ainda aberto:** o gateway grava o token no log por **dois**
> caminhos — `req.url` e o campo `source` do `@fastify/reply-from` (medido na saída do próprio teste:
> `"source":"/customers"` para `/app/customers`, ou seja, o path já reescrito). Ver Todos; a
> `api-app` já está coberta.

- **O quê:** isentar de JWT os dois paths do fluxo de aceite.
- **Onde:** `apps/api-gateway/src/plugins/auth.helpers.ts`
- **Depende de:** —
- **Reusa:** o padrão das isenções existentes (linhas 128-148), inclusive o estilo de comentário que explica o **motivo** de cada uma
- **Feito quando:**
  - ⚠️ **Medir antes de escrever:** o path que chega a `isPublicPath` inclui o prefixo `/app`? O hook roda em `onRequest` (`plugins/auth.ts:81-87`) e o comentário das linhas 84-86 diz que a URL vem com o base path removido — mas o prefixo `/app` é do `httpProxy` (`rewritePrefix: ''`), que age **depois**. Os casos existentes (`/auth`, `/personas/...`, `/squad/v2/...`) sugerem que o path **inclui** o prefixo do upstream. Medir com teste no próprio `auth.helpers` — o arquivo já tem suíte, e a regra foi centralizada justamente para ser testável.
  - Casa **só** os dois paths do fluxo (`:token` e `:token/accept`), nunca `/app/admin/**/invitations`, que **é** autenticado.
  - Sem esta task o gateway devolve 401 antes de a requisição chegar à `api-app`, e o sintoma no front parece token de convite inválido quando é rota fechada. É a armadilha já documentada no código para o stream da v2 do squad (linhas 139-144).
  - Confirmar por teste que `blockInternalPlugin` (`app.ts:72-73`) não alcança `/app/invitations/*`.
- **Testes:** `auth.helpers` spec — os dois paths isentos; `/app/admin/customers/x/invitations` **não** isento; `/invitationsxyz` não isento
- **Portão:** `pnpm --filter api-gateway test`
- **Rastreia:** CLA-US-03, design §11

---

## Fase 6 — Frontend (`apps/web`)

### ✅ T22 — [P] Declaração de variáveis do cenário no editor

> **Concluída 11/09/2026.** Duas partes, e a medição mudou onde a segunda vai.
>
> O catálogo estático (`email-scenarios.ts`) ganhou `onboarding.invite.accept` na seção `template`,
> igual ao `SCENARIO_CATALOG` do backend. ⚠️ **Medido:** esse catálogo é só o fallback enquanto
> `GET /admin/email-scenarios` não responde — depois a lista vem do banco
> (`use-email-scenarios.ts:88-95`). Divergir aqui não quebra envio; produz um cenário que pisca e some.
>
> As variáveis não vivem por cenário: o painel é **por seção**
> (`EmailSendsSubnav.tsx:93`). Somá-las a `TEMPLATE_INVITE_VARS` faria os outros templates de convite
> exibirem variáveis que não interpolam — o mesmo defeito ao contrário. Entraram como **grupo
> rotulado próprio** (`TEMPLATE_ACCEPT_INVITE_VARS`, com label "Convite por link de aceite"), que é o
> que o `EmailVariablesPanel` já suportava via `VarGroup.label`.
>
> São **três**, e não quatro: `nome_cliente` já existia no grupo de cima. `nome_destinatario`
> deliberadamente **não** existe no cenário de aceite — quando o convite sai, ninguém sabe o nome de
> quem foi convidado (D7), e é por isso que o corpo padrão abre com "Olá," sem nome.

- **O quê:** registrar `onboarding.invite.accept` e suas variáveis para o editor de e-mails do mjv-admin.
- **Onde:** `apps/web/src/features/settings/lib/email-scenarios.ts`
- **Depende de:** T12 (mesmas variáveis)
- **Reusa:** as entradas existentes do arquivo
- **Feito quando:** as quatro variáveis do T12 aparecem no editor; sem esta task o mjv-admin edita um template vendo variáveis que não existem
- **Testes:** teste existente de cenários, se houver asserção de completude
- **Portão:** `pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** CLA-US-02

### ✅ T23 — Modal de convite: perfil em vez de nome

> **Concluída 11/09/2026.** `InviteEntry` virou `{ email, role }`; seletor por linha com
> `NativeSelect` do design system (Radix Select seria exagero para duas opções), default **User**.
>
> ✅ **Ponto aberto 5 medido: não há terceiro chamador.** `grep` no `apps/web` inteiro devolve
> `MembersList.tsx:67` como ÚNICO importador do modal — e o `MembersList` é montado pelas duas telas
> que D12 quer mudar juntas. Nada mais quebra.
>
> O rótulo do seletor usa "User"/"Admin", o mesmo vocabulário do `ROLE_LABEL` da lista: a pessoa
> escolhe "Admin" no convite e lê "admin" na linha quando ele é aceito.

- **O quê:** `InviteEntry` ganha `role`, perde `name`; seletor **User / Admin** por linha.
- **Onde:** `apps/web/src/features/tenants/components/BulkInviteMembersModal.tsx`
- **Depende de:** T20
- **Reusa:** a lógica de cap já presente (`seatsAvailable:81-83`, `atMax:214`, `exceedsCap:96`); `ROLE_LABEL` de `MembersList.tsx:33` para o vocabulário da tela
- **Feito quando:**
  - Seletor por linha, default **User** (`customer-member`).
  - `name` sai do formulário (D7).
  - ⚠️ **Medir antes:** o componente vive em `features/tenants/` e é usado pelo drill-in MJV **e** pela Visão geral. Há terceiro chamador? (ponto aberto 5). As duas telas mudam juntas — é o que D12 quer — mas um terceiro chamador desconhecido quebraria.
- **Testes:** `BulkInviteMembersModal.test.tsx` — seletor presente e default; payload leva `role`; cap segue funcionando
- **Portão:** `pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** RN-CLA-002, RN-CLA-003, CLA-US-01

### ✅ T24 — `MembersList`: propagar `role` e sinalizar assentos esgotados ⚠️ decisão de produto pendente

> **Concluída 11/09/2026**, com a parte bloqueada isolada.
>
> `handleBulkInvite` passa `role` adiante — antes montava `{ name, email }` e a role morria ali, então
> escolher "Admin" no modal criava um user.
>
> **O fallback `@mock` foi removido, sem substituto** (NFR-CLA-007). ⚠️ **Medido antes de remover:
> nenhuma tela chegava a exercitá-lo.** Toda tela com `canInvite: true` também passa `onInvite` — o
> `ClienteMembersDrillIn` só é montado com os variants `commercial` e `mjv-member` (ambos
> `source: 'customer'`), e o `operational`, que não passa `onInvite`, entra por
> `InternalMembersDrillIn`, que usa `hideHeader` e nem renderiza o botão. No lugar do fallback entrou
> um `throw`, para o dia em que isso mudar: falha visível no modal em vez de sucesso silencioso.
>
> `seatsExhausted?: boolean` como irmão de `inviteDisabledReason`, com a **precedência** (pausado
> primeiro) resolvida DENTRO do `MembersList` — que é o ponto de o sinal ser booleano. De quebra,
> isso tirou a segunda cópia da mesma precedência, que vivia em
> `ClienteMembersDrillIn.resolveInviteDisabledReason`.
>
> 🚫 **A parte bloqueada segue bloqueada, e só ela:** o aviso acionável é renderizado pela tela
> (T27), mas **sem CTA de upgrade** — o destino (mailto do comercial? URL de planos?) é o ponto
> aberto 6, decisão de produto. O texto aponta a única saída que o cliente executa sozinho hoje
> (revogar um convite pendente); quando o destino existir, ele entra como `<Button asChild><a…>`.

- **O quê:** `handleBulkInvite` deixa de descartar a role; a lista ganha o sinal de assentos esgotados.
- **Onde:** `apps/web/src/features/settings/components/MembersList.tsx`
- **Depende de:** T23
- **Reusa:** `inviteDisabledReason` (linhas 764-782) para o caso simples
- **Feito quando:**
  - `handleBulkInvite` (linhas 467-487) passa `role` adiante. Hoje monta `{ name, email }` e a role morre ali.
  - O fallback `@mock` do `else` (linhas 472-486) **desaparece** e não ganha substituto (NFR-CLA-007).
  - Assentos esgotados **não** vão no tooltip: `inviteDisabledReason` é `string` renderizada em `TooltipContent`, e um CTA clicável ali quebraria a a11y — o `aria-disabled` do botão existe justamente para o tooltip ser alcançável por teclado (comentário nas linhas 768-770). Preferir um irmão booleano (`seatsExhausted?: boolean`) com o aviso renderizado pela tela, a `inviteDisabledReason: ReactNode` — um campo chamado "reason" com layout dentro convida a enfiar layout no meio da lista (design §10.3).
  - 🚫 **BLOQUEADA em parte:** o **destino do CTA** de upgrade (mailto? URL do comercial?) é decisão de produto, não definida (ponto aberto 6). O restante da task não depende disso; só o `href` final.
- **Testes:** `MembersList.test.tsx` / `.acoes.test.tsx` — role chega ao `onInvite`; nenhum `MOCK_` renderizado; sinal de assentos esgotados
- **Portão:** `pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** RN-CLA-002, RN-CLA-025, NFR-CLA-007

### ✅ T25 — [P] `PendingInvitationsSection`

> **Concluída 11/09/2026.** Props exatamente as do plano, sem hook nenhum dentro — as duas telas
> ligam fontes diferentes (D12). Estado vazio é `null`: sem pendente a seção não existe, porque numa
> tela onde o normal é não haver nenhum, uma caixa dizendo "nenhum convite pendente" é ruído
> permanente (AC 2).
>
> A validade restante virou função pura testável (`lib/invitation-expiry.ts`), com o `now` injetável.
> **Arredonda para baixo**: com 6 dias e meio restantes, "7 dias" prometeria um dia que não existe, e
> quem contar com ele perde o convite. Abaixo de 24h conta em horas, que é quando a diferença importa.
>
> Carregando **com** dados já em tela mantém a lista (revalidação após revogar reabre o `loading`;
> trocar por esqueleto seria pisca-pisca). O estado de "ação em andamento" é por convite, não global:
> reenviar um não trava o botão dos outros.

- **O quê:** componente da seção de convites pendentes, agnóstico de fonte.
- **Onde:** `apps/web/src/features/settings/components/invitations/PendingInvitationsSection.tsx` (novo)
- **Depende de:** —
- **Reusa:** componentes de `@aira/ui` já usados na Visão geral (tabela/lista, `Button`, `Tone`)
- **Feito quando:**
  - Props: `invitations`, `loading`, `onResend`, `onRevoke`, `canManage`. **Sem** acoplamento a hook — as duas telas ligam fontes diferentes nele (D12).
  - Colunas: e-mail, perfil, "expira em Nd" (calculado de `expiresAt`), ações.
  - Estado vazio discreto — a seção não polui a tela quando não há pendente (AC 2 da CLA-US-04).
  - Mensagem de erro de negócio chega acionável; falha inesperada usa a genérica (AC 6).
- **Testes:** `PendingInvitationsSection.test.tsx` — lista, cálculo da validade restante, reenviar e revogar chamam os callbacks, estado vazio, `canManage: false` esconde ações
- **Portão:** `pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** CLA-US-04

### ✅ T26 — Hooks: convites nas duas fontes

> **Concluída 11/09/2026.** Os dois hooks estendidos, nenhum terceiro criado. `'invited'` entrou no
> `InviteResultItem` dos dois; `'created'` ficou declarado porque descrevia o comportamento anterior
> e só some do ar quando todo ambiente tiver a versão nova do api-app.
>
> **A invalidação compartilha a chave** (`version`) com a leitura de membros e assentos, e há teste
> afirmando isso nos dois hooks: revogar muda a lista de pendentes E libera um assento — chaves
> separadas deixariam o contador mostrando o convite que a pessoa acabou de revogar na tela ao lado.
>
> ⚠️ **Efeito colateral que valeu a pena:** os dois arquivos de teste usavam mocks de `fetch`
> **posicionais** (`mockResolvedValueOnce` em cadeia). Uma requisição a mais no hook desalinhou tudo —
> 12 testes falharam por um motivo sem relação nenhuma com o que afirmavam (a resposta do overview
> virou a do POST). Troquei os dois por um `fetchRoteado` que responde **por URL**, com uma fila por
> rota. Agora acrescentar uma leitura não reescreve teste nenhum.

- **O quê:** estender `useOrgAccess` e `useCustomerMembers` com `invitations`, `resendInvitation`, `revokeInvitation`; atualizar os tipos de resultado do convite.
- **Onde:** `apps/web/src/features/settings/hooks/use-org-access.ts`, `apps/web/src/features/tenants/hooks/use-customer-members.ts`
- **Depende de:** T18
- **Reusa:** o padrão `version` + `useFetch` + `refresh` já nos dois hooks (`use-org-access.ts:121-129`); `mensagemDeNegocio` (linhas 95-103)
- **Feito quando:**
  - `InviteResultItem` ganha `'invited'` nos **dois** hooks (`use-org-access.ts:42-46` e o equivalente em `use-customer-members.ts`) — é o contrato que muda para os dois consumidores.
  - Revogar e reenviar **invalidam a mesma chave** que a lista de membros e o cap: revogar muda a lista **e** os assentos usados.
  - Estender os existentes, não criar um terceiro hook: os dois já carregam o identificador da organização e o padrão de invalidação.
- **Testes:** `use-org-access.test.tsx` e `use-customer-members.test.tsx` — busca de convites, reenvio, revogação, invalidação do cap
- **Portão:** `pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** CLA-US-04, CLA-US-07

### ✅ T27 — Montar a seção nas duas telas

> **Concluída 11/09/2026.** Seção abaixo do `MembersList` nas duas; no drill-in só para
> `source === 'customer'` (o pseudo-tenant interno MJV não tem convite por link).
>
> Precedência do bloqueio implementada e testada nas duas telas.
>
> ⚠️ **Um defeito que a task não previa, corrigido junto:** o drill-in calculava `seatsFull` como
> `customerMembers.length >= seats_limit` — **sem os convites pendentes**. Desde que o convite virou
> entidade (D1), ele reserva assento antes de existir usuário, e o backend conta assim
> (`GetSeatUsageUseCase`). Sem somá-los, a tela liberaria o botão e o backend recusaria o convite.
> Agora é `membros + convites pendentes`, com teste próprio.
>
> ⚠️ **`seatsLimit === 0` NÃO é tratado como esgotado.** O DTO coage "plano sem teto" para 0 (dívida
> herdada, em Todos no STATE.md); sem essa guarda, toda organização sem plano ficaria proibida de
> convidar. Tem teste marcando o lugar de revisitar quando o 0 deixar de ser ambíguo.

- **O quê:** `TenantOverviewView` e `ClienteMembersDrillIn` renderizam a seção; a Visão geral ganha a precedência de bloqueio.
- **Onde:** `apps/web/src/features/settings/components/overview/TenantOverviewView.tsx`, `apps/web/src/features/settings/components/ClienteMembersDrillIn.tsx`
- **Depende de:** T24, T25, T26
- **Reusa:** o `flex flex-col gap-6` que já está em `TenantOverviewView.tsx:77-89`
- **Feito quando:**
  - Seção **abaixo** do `MembersList` nas duas telas.
  - Precedência do bloqueio: pausado primeiro (é o mais forte), assentos depois — `TenantOverviewView.tsx:73-74` hoje só cobre pausado.
  - O drill-in MJV ganha a mesma seção (D12): sem ela o mjv-admin cria convites que ele não vê nem revoga.
- **Testes:** `TenantOverviewView.test.tsx` e o teste do drill-in — seção presente; pausado tem precedência sobre assentos; ambos os perfis
- **Portão:** `pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** CLA-US-04, CLA-US-05, CLA-US-07

### ✅ T28 — Página pública de aceite

> **Concluída 11/09/2026.** Rota `convite/:token` ao lado de `login` e `forgot-password`, **fora** do
> `AuthGuard`. `AcceptInviteView` moldada no `ForgotPasswordView`.
>
> ⚠️ **`useFetch` não serve aqui, e isso foi medido:** ele **retorna cedo quando não há
> `accessToken`** (`use-fetch.ts:50`). Correto para o app autenticado, e deixaria esta tela em
> carregamento eterno. Daí o efeito manual com `apiFetch`, que já monta base URL e trata o
> `Authorization` ausente sem nada a adaptar (a task previa isso).
>
> **Quatro estados de falha, não três.** O plano listava "inválido | sem-assento"; acrescentei
> **`indisponivel`**, para rede fora / 502 / 500. ⚠️ Sem ele, uma falha NOSSA viraria "convite
> inválido" e mandaria a pessoa pedir outro convite — queimando o link que funciona para resolver um
> problema que não é dela. Só o 410 vira "inválido"; só o 409 vira "sem licença".
>
> O token não vai para log, telemetria nem `document.title` — há teste afirmando que ele não aparece
> em lugar nenhum da tela, e que **não** vai no corpo do POST (já está no path). Sem autologin: no
> sucesso, `navigate('/login')`, com teste de que nada é gravado em `localStorage`.
>
> ⚠️ **`src/App.tsx` é 🟡 em `fronteiras.md`** (mapa de rotas — afeta a navegação inteira). A mudança
> é aditiva: uma linha de rota nova, fora do `AuthGuard`, sem tocar nas existentes. Precisa de olhar
> de dev na revisão.

- **O quê:** rota `convite/:token` fora do `AuthGuard` + `AcceptInviteView`.
- **Onde:** `apps/web/src/App.tsx`, `apps/web/src/features/auth/AcceptInviteView.tsx` (novo)
- **Depende de:** T19, T21
- **Reusa:** `ForgotPasswordView` como molde (mesma pasta, máquina de estados por `useState` — `ForgotPasswordView.tsx:43-52`); `validatePassword` (`lib/password-strength.ts`); `apiFetch`
- **Feito quando:**
  - Rota ao lado de `login` e `forgot-password`, **fora** do `<Route element={<AuthGuard />}>` (`App.tsx:69-71`).
  - Estados: carregando → formulário (nome, senha, confirmação) → sucesso → inválido | sem-assento.
  - `apiFetch` sem token funciona: `Authorization` só entra quando há um (`lib/api.ts:32-40`). Nada a adaptar.
  - No sucesso: `navigate('/login')` + toast. **Sem** autologin (D10).
  - O token vem da URL e **não** vai para log, telemetria nem `document.title`.
  - A tela de "sem assento" orienta procurar o administrador da organização — é a mitigação exigida por D11, onde um link válido pode falhar por rebaixamento de plano alheio ao convidado.
- **Testes:** `AcceptInviteView.test.tsx` — carga válida mostra o formulário; token inválido mostra a mensagem única; sem assento mostra a orientação; senha fraca bloqueia o envio; sucesso navega para `/login`
- **Portão:** `pnpm --filter web typecheck && pnpm --filter web test -- --maxWorkers=2`
- **Rastreia:** CLA-US-03, RN-CLA-017, RN-CLA-019

---

## Fase 7 — Verificação

### ⬜ T29 — Passada manual ponta a ponta — **A METADE AUTOMATIZADA ESTÁ VERDE; A HUMANA NÃO FOI FEITA**

> **11/09/2026 — o que foi medido e o que NÃO foi.**
>
> ✅ **O portão da task está verde**, e com a contagem de arquivos conferida nos três apps:
>
> | Portão | Resultado |
> | --- | --- |
> | `api-app` `tsc` | **134 erros** (base 142) — **delta −8**, zero em produção |
> | `api-app` teste | **174 arquivos / 1688 testes**, 0 falhas (contagem conferida = 174) |
> | `api-app` integração `invitations` | **2 arquivos / 29 testes**, 0 falhas |
> | `api-gateway` `tsc` | **0 erros** |
> | `api-gateway` teste | **22 arquivos / 202 testes**, 0 falhas (contagem conferida = 22) |
> | `web` `tsc` | **0 erros** |
> | `web` teste | **279 arquivos / 3425 testes** — 278 arquivos verdes; **as 2 falhas de `SquadSessionCard.test.tsx` são pré-existentes** (contagem conferida = 279) |
>
> ⬜ **Os oito caminhos abaixo continuam PENDENTES.** Eles exigem um `customer-admin` e um `mjv-admin`
> reais, num ambiente com banco e e-mail de verdade — nenhum teste os substitui, e é justamente por
> isso que esta task existe. O item **1** é o que fecha o risco de maior grau da entrega: um link
> apontando para `localhost` porque `APP_PUBLIC_URL` não entrou no secret é **falha silenciosa**, e só
> um e-mail real a revela. ⚠️ Antes de tudo, `prisma migrate deploy` no ambiente — as duas migrations
> precisam ser **aplicadas**, não só criadas (lição L-10).

- **O quê:** o portão manual que substitui o CI do front (skill `aira-front`), com dados reais.
- **Onde:** ambiente local ou dev, com um `customer-admin` e um `mjv-admin` de verdade
- **Depende de:** todas
- **Feito quando** os oito caminhos foram exercitados **por pessoa**, não por teste:
  1. Convidar com perfil User → e-mail chega → link abre → nome + senha → login funciona → usuário na lista
  2. Convidar com perfil Admin → o aceito entra como `customer-admin`
  3. Reenviar → e-mail novo chega → **o link antigo não funciona mais**
  4. Revogar → link para de funcionar → assento liberado na hora
  5. Convite expirado (forçar `expires_at` no passado) → some da listagem, assento livre, mesmo e-mail reconvidável
  6. Assentos esgotados → ação indisponível com motivo e caminho de contato
  7. Drill-in MJV: convite de e-mail de cliente segue o fluxo novo; convite `@mjv.com.br` **idêntico ao de antes**
  8. Não-regressão de `mjv-admin` e `mjv-member` na gestão de membros
- **Portão:** os quatro comandos do topo, verdes, **com a contagem de arquivos do web conferida**
- **Rastreia:** Success Criteria da spec

### ✅ T30 — Fechar os pontos abertos e o handoff

> **Feito em 11/09/2026.** [`SUMMARY.md`](./SUMMARY.md) criado; STATE.md atualizado.
>
> **Os 6 pontos abertos do design §16, respondidos por medição** (detalhe no SUMMARY §3):
> 1. O path **inclui** `/app` — medido na saída do próprio teste do gateway. A regra ficou ancorada
>    (`/^\/app\/invitations\/[^/]+$/`), não `startsWith`, que teria liberado as rotas de gestão.
> 2. `getTracker` **existe** na v6.5.0 — e o limite por token foi **medido e descartado**, não
>    adiado: com um token diferente por tentativa, cada palpite cai num balde próprio que nunca
>    enche. A medição colateral é que pesa: sem `trust proxy`, o limite é **global por rota**.
> 3. **Não existe mapa** erro→HTTP: `DomainError.httpStatus` é abstrato e o filtro global o honra.
>    410 é usável e está em uso nas quatro causas de `InvitationInvalidError`.
> 4. `UsersModule` **não exporta** `PasswordService` — provido de novo no `InvitationsModule`, o que
>    é seguro porque a classe não tem estado nem dependência.
> 5. `BulkInviteMembersModal` **não tem** terceiro chamador: só `MembersList`.
> 6. O destino do CTA de upgrade **continua sendo decisão de produto** — o aviso foi entregue **sem**
>    CTA, apontando a saída que o cliente executa sozinho hoje. Em Todos, marcado `[PO]`.
>
> **A pendência que a T8 deixou para T15/T30 foi decidida** (SUMMARY §5.5): a regra "um usuário, um
> cliente" vale no **convite**, não no aceite. Repetir a busca global dentro da transação seria pior —
> no dia em que a RLS entrar em vigor ela filtraria a consulta ao tenant corrente e a checagem
> "global" passaria a **mentir em silêncio**. A janela fica aberta como consequência aceita, e o todo
> correspondente passou a carregar a condição: fechar **junto** com a RLS, fora do `withTenant`.
>
> **O follow-up de `APP_PUBLIC_URL` foi reforçado** e virou o item 1 da passada manual: a metade de
> código está feita, a de operação (carregar a env nos secrets dos três ambientes) não — e sem ela o
> boot **não falha**, o e-mail sai com link para `localhost`.
>
> ⚠️ **Achado de segurança que ficou fora da entrega:** o gateway grava o token de aceite no log por
> **dois** caminhos (`req.url` e o `source` do `@fastify/reply-from`). O lado da `api-app` já está
> coberto; o do gateway não. São duas interceptações globais do logger, logo pedem teste próprio —
> candidato a quick mode imediato. SUMMARY §5.3 e Todos no STATE.md.

- **O quê:** registrar o que foi medido e o que sobrou.
- **Onde:** `.specs/features/convite-por-link-de-aceite/SUMMARY.md` (novo), `.specs/project/STATE.md`
- **Depende de:** T29
- **Feito quando:**
  - Os 6 pontos abertos do design §16 estão **respondidos com a medição**, não com suposição — em especial o path do gateway (T21) e o tracker do throttler (T17).
  - Todo `SPEC_DEVIATION` encontrado na execução está no SUMMARY com o motivo.
  - Se o limite por token não foi possível (T17), está em Todos do STATE.md como follow-up **explícito**.
  - O follow-up de `APP_PUBLIC_URL` nos secrets está confirmado ou reforçado — é falha silenciosa em produção.
- **Portão:** revisão de leitura
- **Rastreia:** —

---

## Plano de paralelização

| Fase | Em paralelo | Sequencial depois |
| --- | --- | --- |
| 0 | T1, T2, T3, T4 (as quatro) | — |
| 1 | T6 | T5 (depois de T3) |
| 2 | T9 | T7 → T8 → T10 |
| 3 | T14 | T11 → T12 → T13 → T15 |
| 4 | T16, T17, T20 | T18, T19 (depois de T16+T17) |
| 5 | T21 (a qualquer momento após a fase 0) | — |
| 6 | T22, T25 | T23 → T24 → T27; T26 → T27; T28 |
| 7 | — | T29 → T30 |

**Se houver só uma pessoa/agente:** seguir o caminho crítico primeiro —
T1 → T3 → T5 → T6 → T7 → T8 → T4 → T10 → T11 → T15 → T16 → T17 → T19 → T21 → T28. Isso põe o fluxo
de aceite de pé antes de refinar convite, listagem e telas: é a parte que hoje não existe, e a que
carrega os dois riscos de segurança do design (§5.3, §6.2).

## Rastreabilidade task → requisito

| Requisito | Tasks |
| --- | --- |
| RN-CLA-001 (convite é entidade) | T1, T5, T13 |
| RN-CLA-002, 003 (e-mail + perfil, sem nome) | T5, T20, T23, T24 |
| RN-CLA-004, 006 (validade, expiração derivada) | T1, T5, T7 |
| RN-CLA-005 (assentos) | T1, T7, T9, T11 |
| RN-CLA-007, 008 (cap do lote, limite nulo) | T11, T13 |
| RN-CLA-009 (token) | T6, T7 |
| RN-CLA-010 (uso único) | T8, T15 |
| RN-CLA-011, 012 (reenviar, revogar) | T14, T25, T26 |
| RN-CLA-013, 014 (duplicado, outra organização) | T13 |
| RN-CLA-015, 016 (aceite cria usuário, revalida assento) | T8, T15 |
| RN-CLA-017 (sem sessão) | T15, T19, T28 |
| RN-CLA-018 (política de senha) | T4, T15 |
| RN-CLA-019 (mensagem única) | T5, T15, T19, T28 |
| RN-CLA-020 (rate limit) | T17, T19 |
| RN-CLA-021 (auditoria) | T12, T13, T14, T15 |
| RN-CLA-022, 023 (ramo MJV intocado) | T13 |
| RN-CLA-024 (escopo por organização) | T14, T18 |
| RN-CLA-025 (bloqueio com CTA) | T24, T27 |
| RN-CLA-026 (sem vazamento) | T13, T18, T19 |
| NFR-CLA-001 (token) | T6, T7, T18 |
| NFR-CLA-002 (rate limit) | T2, T17 |
| NFR-CLA-003 (senha no backend) | T4 |
| NFR-CLA-004 (sem detalhe interno) | T13, T16, T19 |
| NFR-CLA-005 (URL por config) | T2 |
| NFR-CLA-006 (tempo injetado) | T5 |
| NFR-CLA-007 (sem mock) | T24 |
| NFR-CLA-008 (cobertura) | T29 |
| CLA-US-08 (legados) | T1 |
