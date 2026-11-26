# Último acesso e status do membro — Tasks

> Requisitos em [`spec.md`](./spec.md) · Decisões em [`context.md`](./context.md) · Arquitetura em [`design.md`](./design.md)
> 13 tasks em 4 fases · `apps/api-app` (MR 1), `apps/web` (MR 2)

**Convenções:** `[P]` = paralelizável com as outras `[P]` da mesma fase. Toda task tem portão
próprio; nenhuma é "concluída" com o portão vermelho. Onde o design pede **medição**, a task começa
por ela — não por escrever código.

## Progresso

| Fase | Tasks | MR | Estado |
| --- | --- | --- | --- |
| 0 — Linha de base | T1 | — | ✅ concluída (16/09/2026) |
| 1 — Leitura do dado (`api-app`) | T2, T3, T4 | 1 | ✅ concluída (16/09/2026) · portão verde |
| 2 — Escrita do dado (`api-app`) | T5, T6, T7 | 1 | ✅ concluída (16/09/2026) · portão verde |
| 3 — Exibição (`apps/web`) | T8, T9, T10, T11, T12 | 2 | ✅ concluída (16/09/2026) · `settings` 32 arq. / 597 testes verdes |
| 4 — Verificação | T13 | 1 e 2 | 🟨 **automatizada ✅ · os 5 caminhos na tela AINDA NÃO foram conferidos** |

> 🟨 **A T13 não está fechada.** Todos os portões automatizados estão verdes, mas a razão de ela
> existir são **os cinco caminhos exercitados por pessoa, com dado real** — e nenhum teste os
> substitui. Em especial o par no banco (login válido move `last_access_at`, login recusado não
> move), que é a única prova de ponta a ponta da cadeia 2.

**Arquivos tocados no MR 1** (produção · teste):

```
src/domain/customer-member/customer-member.entity.ts                    ← T2
src/infrastructure/persistence/prisma-customer-member.repository.ts     ← T3
src/application/customer/get-customer-overview.usecase.ts               ← T4
src/infrastructure/prisma/user.repository.ts                            ← T5
src/application/use-cases/verify-credentials.use-case.ts                ← T6, T7

src/domain/customer-member/__tests__/customer-member.entity.spec.ts
src/infrastructure/persistence/__tests__/prisma-customer-member.repository.spec.ts
src/application/customer/__tests__/get-customer-overview.usecase.spec.ts
src/infrastructure/prisma/__tests__/user.repository.spec.ts
src/application/use-cases/__tests__/verify-credentials.use-case.spec.ts
```

**Cadeias de dependência.** As fases 1 e 2 são **independentes entre si** e podem correr em
paralelo (cadeias distintas dentro do mesmo MR). A fase 3 depende da fase 1 só para a
**verificação na tela**, não para compilar: o front já declara `last_access_at` no tipo `Member`.

---

## Fase 0 — Linha de base

### T1 · Medir os portões antes de tocar em qualquer arquivo

**Por que primeiro.** O `.specs/codebase/TESTING.md` registra que o `typecheck` do `api-app` já
esteve **vermelho na base** (142 erros, todos em arquivos de teste) e que o `pnpm test` do
`apps/web` derruba 4–6 testes em máquina carregada **por timeout**, de forma indistinguível de
regressão. Sem número de partida, qualquer vermelho no fim vira discussão em vez de diagnóstico.

**Onde:** raiz do monorepo.

**Comandos:**

```powershell
cd apps/api-app; pnpm test                    # unidade — anotar arquivos/testes e falhas
cd apps/api-app; npx tsc --noEmit             # anotar a CONTAGEM de erros da base
pnpm --filter web typecheck                   # anotar
cd apps/web; npx vitest run --testTimeout=30000   # o gate CONFIÁVEL do web (L-WEBGATE)
Get-ChildItem apps/web/src -Recurse -Include *.test.ts,*.test.tsx | Measure-Object
```

**Done when:** os cinco números estão anotados na tabela "Estado medido" no fim deste arquivo.

**Gate:** nenhum — esta task **mede**, não corrige. Um portão vermelho aqui é informação, não
bloqueio.

---

## Fase 1 — A leitura do dado (MR 1 · `apps/api-app`)

> Cadeia estrita T2 → T3 → T4: o use case não compila sem a prop, e a prop não tem valor sem o
> mapeamento.

### T2 · `CustomerMember` ganha `lastAccessAt` em leitura

**O que:** adicionar `lastAccessAt: Date | null` a `CustomerMemberProps`, inicializá-lo como `null`
em `create()` e expor o getter no padrão dos demais campos.

**Onde:** `apps/api-app/src/domain/customer-member/customer-member.entity.ts`

**Depende de:** —
**Reutiliza:** o padrão de getter já usado para `disabledAt`, `createdAt`, `featureFlags`.

**⚠️ Restrição que não pode ser violada:** **nenhum método de mutação** toca esse campo. Não criar
`touchLastAccess()` aqui. Quem grava é o fluxo de autenticação (T6), não o agregado de gestão de
membros. Se o carimbo virasse escrita da entidade, toda troca de papel o sobrescreveria.

**⚠️ Efeito em cadeia — previsto em 3 arquivos, MEDIDO em 1.** `CustomerMemberProps` é construído
em 10 arquivos, mas tornar `lastAccessAt` obrigatório quebrou **um só** call site
(`tsc` foi de 134 → 135 erros):

```
src/domain/customer-member/__tests__/customer-member.entity.spec.ts:181   ← o único
```

Os outros dois previstos (`update-customer-member-role.usecase.spec.ts`,
`remove-customer-member.usecase.spec.ts`) **não quebraram**: eles montam membros por
`CustomerMember.create()`, não por `reconstitute({...})` com objeto literal. A produção
(`prisma-customer-member.repository.ts`) é a própria T3.

**Obrigatório, e não opcional (`lastAccessAt?`).** O campo opcional silenciaria os call sites e
deixaria `undefined` vazar até o `toISOString()` da T4. O preço é fechar os 3 arquivos de teste
acima na própria T2.

**E o portão do `tsc` já nasce vermelho:** **134 erros na base**, todos em arquivos de teste
(`TS2420`/`TS2345` de `InMemoryMemberRepository` não implementando a interface). A regra desta
task é **não aumentar esse número** — comparar contra 134, nunca contra zero.

**Done when:** `CustomerMember.create({...}).lastAccessAt === null`, `reconstitute` preserva o
valor recebido, e `npx tsc --noEmit` continua em **≤ 134** erros.

**Tests:** `src/domain/customer-member/__tests__/` — um caso para `create` (nasce `null`) e um para
`reconstitute` (preserva a data).

**Gate:** `cd apps/api-app && pnpm test`

---

### T3 · O repositório mapeia a coluna

**O que:** trazer `last_access_at` do banco para a entidade em `findAllByTenant()` e `findById()`.

**Onde:** `apps/api-app/src/infrastructure/persistence/prisma-customer-member.repository.ts`

**Depende de:** T2
**Reutiliza:** a forma `lastAccessAt: r.lastAccessAt ?? null`, idêntica às 6 ocorrências de
`prisma-mjv-member.repository.ts`.

**⚠️ `save()` NÃO é tocado.** Nem no ramo `create`, nem no `update`. Incluir o campo ali faria toda
mutação de membro (papel, desativação, feature flags) sobrescrever o carimbo — é o risco registrado
na `spec.md` e o AC 4 do P1-A existe para prová-lo.

**Sem migration.** A coluna existe desde `20260604113147_add_user_last_access_at` e já está no
`schema.prisma:66`.

**Done when:** um `User` com `last_access_at` preenchido chega à entidade com a `Date`; um com
`NULL` chega como `null`.

**Tests:** `src/infrastructure/persistence/__tests__/` — os dois casos, no padrão de
`prisma-mjv-member.repository.spec.ts` (que já tem exatamente esse par de testes).

**Gate:** `cd apps/api-app && pnpm test`

---

### T4 · O use case para de cravar `null`

**O que:** substituir o `lastAccessAt: null` literal pelo valor da entidade, serializado em ISO.

**Onde:** `apps/api-app/src/application/customer/get-customer-overview.usecase.ts:50`

```diff
-        lastAccessAt: null,
+        lastAccessAt: m.lastAccessAt ? m.lastAccessAt.toISOString() : null,
```

**Depende de:** T3
**Reutiliza:** a linha 60 do mesmo arquivo (ramo MJV) já faz exatamente isso — a mudança torna os
dois ramos simétricos.

**Não mudam:** `OverviewMemberDto` (já declara `lastAccessAt: string | null`),
`GetOrganizationOverviewUseCase` (já repassa `m.lastAccessAt`).

**Done when:** `GET /app/admin/organization/overview` devolve a data real para membros
`source: 'customer'`, e o ramo `source: 'mjv'` continua idêntico.

**Tests:** ⚠️ **correção ao que a spec previu.** O assert de
`get-customer-overview.usecase.spec.ts:145` (`expect(customerMember.lastAccessAt).toBeNull()`)
**NÃO inverte**: o membro daquele teste vem de `CustomerMember.create()`, que nasce com
`lastAccessAt: null` — o `null` ali é o dado correto, e continua passando. O que faltava era o
caso oposto, que não existia: **membro com data**, montado por `reconstitute`, afirmando a string
ISO. Foram acrescentados os dois casos (com data / sem data) e a linha 149 (ramo MJV) ficou
intacta como não-regressão.

**Gate:** `cd apps/api-app && pnpm test`

---

## Fase 2 — A escrita do dado (MR 1 · `apps/api-app`)

> Cadeia estrita T5 → T6 → T7. Independente da Fase 1.

### T5 · `UserRepository` ganha a escrita do carimbo

**O que:** método `touchLastAccess(userId: string): Promise<void>` que grava `new Date()` em
`users.last_access_at` por `id`.

**Onde:** `apps/api-app/src/infrastructure/prisma/user.repository.ts`

**Depende de:** —
**Reutiliza:** o padrão de acesso **fora do contexto RLS** de `findByEmailGlobally()` (mesmo
arquivo, linha ~179), cujo comentário já estabelece a prática. Confirmado em `prisma.service.ts`:
só `withTenant()` aplica `SET LOCAL app.tenant_id`; o cliente base não aplica.

**Por que fora do RLS:** o `verify-credentials` resolve o usuário **antes** de conhecer o tenant —
exigir contexto de tenant aqui inverteria a ordem do fluxo de autenticação.

**Done when:** chamar o método com um id válido atualiza a coluna; a assinatura devolve `void`.

**Tests:** `src/infrastructure/prisma/__tests__/user.repository.spec.ts` — no padrão dos dois testes
que já existem ali (`expect(updateArg.data.lastAccessAt).toBeInstanceOf(Date)`).

**Gate:** `cd apps/api-app && pnpm test`

---

### T6 · O login válido grava

**O que:** chamar `touchLastAccess(user.id)` em `VerifyCredentialsUseCase.execute()`.

**Onde:** `apps/api-app/src/application/use-cases/verify-credentials.use-case.ts`

**Depende de:** T5

**⚠️ Ordem é requisito, não estilo.** A chamada entra **depois** do `if (!valid) return` e **depois**
dos early returns de usuário inexistente / `disabled` / sem `passwordHash`. Uma tentativa recusada
que registrasse acesso seria pior que o bug atual: mentiria de forma plausível (P1-B, AC 2).

**Não duplicar o SSO.** `UserRepository.upsert()` já grava no caminho Keycloak — nada a fazer lá.
`find-user-by-email.use-case.ts` é lookup, não login: **não** grava.
Refresh de token **não** grava (D-LAS-02, AC 5).

**Done when:** login válido move a coluna; os três caminhos de recusa não a movem.

**Tests:** `src/application/use-cases/__tests__/verify-credentials.use-case.spec.ts` — o arquivo já
tem os quatro cenários montados (`makeUser()` com `status: 'disabled'`, `passwordHash: null`, etc.);
basta acrescentar a asserção de chamada/não-chamada em cada um.

**Gate:** `cd apps/api-app && pnpm test`

---

### T7 · Falha de gravação não derruba o login

**O que:** envolver a chamada da T6 em `try/catch` que engole o erro, deixando o login concluir.

**Onde:** mesmo arquivo da T6.

**Depende de:** T6

**Justificativa em uma frase, para o comentário do código:** *um campo de registro não pode negar
uma autenticação válida.* É AC explícito (P1-B, AC 3) — não é zelo defensivo genérico, e por isso
merece o comentário.

**Done when:** com `touchLastAccess` lançando, `execute()` ainda devolve `{ valid: true, user }`.

**Tests:** um caso com o mock rejeitando, afirmando que o resultado continua válido.

**Gate:** `cd apps/api-app && pnpm test`

---

## Fase 3 — A exibição (MR 2 · `apps/web`)

> 🟢 Fronteira livre: tudo em `src/features/settings/**`. Nenhum arquivo 🟡 ou 🔴 é tocado —
> sem providers, sem `lib/api*`, sem `hooks/`, sem design system.

> ⚠️ **ARMADILHA DE TESTE MEDIDA NESTA FASE (16/09/2026) — custou 4 falhas.** A `MembersList`
> renderiza **duas superfícies para o mesmo membro**: o card mobile (`<ul className="md:hidden">`)
> e a tabela desktop (`<div className="hidden md:block">`). A alternância é **só CSS**, então no
> jsdom **as duas existem no DOM ao mesmo tempo**. Consequência prática:
>
> - `screen.getByText('nunca acessou')` encontra **2** elementos e estoura;
> - `screen.getByText('Nenhum usuário encontrado.')` casa primeiro com o `<li>` do card mobile,
>   que **não tem `colspan`** — uma asserção de `colspan` ali falha sem que nada esteja errado.
>
> **Regra:** toda asserção sobre a TABELA escopa em `within(screen.getByRole('table'))`. Só duas
> exceções, e ambas deliberadas: a que prova que "convite pendente" não existe em superfície
> nenhuma, e a que conta as 2 ocorrências de `nunca acessou` para provar a T12.

### T8 · [P] `renderLastAccess` volta a ser só data

**O que:** remover as duas primeiras linhas da função — o badge `inativo` e o badge
`convite pendente`. Fica a data.

**Onde:** `apps/web/src/features/settings/components/MembersList.tsx:240-246`

**Depende de:** —
**Reutiliza:** `formatLastAccess` **já devolve `"—"`** para valor ausente (`if (!iso) return "—"`) —
não há `if` a escrever aqui (D-LAS-05).

**⚠️ `formatLastAccess` e `LAST_ACCESS_FMT` não são tocadas** (D-LAS-04): o formato relativo
(`agora`, `há 3h`, `há 2d`, `29 abr 2026`) fica exatamente como está. É o que mantém as telas MJV
fora do raio de impacto.

**Done when:** membro inativo **com** data passa a exibir a data (hoje o badge a apaga); membro sem
data exibe `—`; a string "convite pendente" não existe mais no arquivo.

**Tests:** `MembersList.test.tsx`

**Gate:** `cd apps/web && npx vitest run --testTimeout=30000 src/features/settings`

---

### T9 · [P] `renderStatus` novo

**O que:** função que devolve o badge de status, com precedência
`inativo` > `nunca acessou` > `ativo`.

**Onde:** `apps/web/src/features/settings/components/MembersList.tsx`, ao lado de
`renderLastAccess`.

**Depende de:** —
**Reutiliza:** `Badge` do `@aira/ui` — variants confirmadas: `default` (neutro, para `inativo`),
`warning` (`nunca acessou`), `success` (`ativo`). **Nenhum componente novo.**

**Comentário obrigatório na função** (o arquivo tem essa cultura, e aqui há duas armadilhas):
1. por que `inativo` vem primeiro — é o fato mais forte, e a data dele continua visível ao lado;
2. que `nunca acessou` é **derivado**, não status de banco (`User.status` só tem
   `active`/`disabled`), e que convite pendente **não aparece aqui** porque não tem linha em
   `users` (D-LAS-01/03).

**Done when:** as três combinações rendem os três badges distintos.

**Tests:** `MembersList.test.tsx` — três casos, incluindo o inativo **com** data (prova a
precedência).

**Gate:** idem T8

---

### T10 · A coluna entra na tabela

**O que:** quatro pontos que precisam andar **juntos**, ou a tabela quebra em silêncio:

| Ponto | Hoje | Depois |
|---|---|---|
| `<th>` (~887) | `Nome · Email/Clientes · Último acesso · Role` | + `Status` entre `Último acesso` e `Role`, `w-28` |
| `<td>` (~925) | `{renderLastAccess(m)}` | + `<td>{renderStatus(m)}</td>` logo depois |
| `TableList columnCount` (~874) | `showActionsMenu ? 5 : 4` | `showActionsMenu ? 6 : 5` |
| `colSpan` do vazio (~897) | `(!isReadOnly ? 1 : 0) + 4 + (…)` | `… + 5 + (…)` |

**Onde:** `apps/web/src/features/settings/components/MembersList.tsx`

**Depende de:** T9

**⚠️ O `<th>` vazio do chevron continua sem `aria-hidden`** — o comentário nas linhas 876-879
explica que esconder célula de cabeçalho quebra a contagem de colunas anunciada pelo leitor de
tela. Não "limpar" isso de passagem.

**Done when:** a tabela renderiza 5 (ou 6) colunas alinhadas, e a linha "Nenhum usuário encontrado"
ocupa a largura inteira.

**Tests:** `MembersList.test.tsx` — cabeçalho tem `Status`; estado vazio tem o `colSpan` correto.

**Gate:** idem T8

---

### T11 · [P] Corrigir o comentário de `last_access_at` no tipo

**O que:** `settings/types.ts` documenta o campo como *"`null` = nunca acessou (convite
pendente)"*. A segunda metade é a semântica morta que originou o bug.

**Onde:** `apps/web/src/features/settings/types.ts`

**Depende de:** —

**Done when:** o comentário diz apenas que `null` = sem registro de acesso, e aponta que convite
pendente vive em `PendingInvitation` (mesmo arquivo, logo abaixo).

**Gate:** `pnpm --filter web typecheck`

---

### T12 · [P] Status no card mobile (P2)

**O que:** exibir `nunca acessou` no card mobile. O inativo já aparece — `renderRoleBadge` monta
`user (inativo)`.

**Onde:** `MembersList.tsx`, no `<div className="mt-1">` que já existe dentro do `<li>` (~865).

**Depende de:** T9
**Reutiliza:** o mesmo `renderStatus`.

**Done when:** card de membro `active` sem data mostra o indicador; card com data mantém o layout
atual, sem badge redundante.

**Tests:** `MembersList.test.tsx`

**Gate:** idem T8

**Se o tempo apertar:** esta é a única task P2 — pode sair da entrega sem quebrar nada, e vira
Deferred no `STATE.md`.

---

## Fase 4 — Verificação

### T13 · Portões cheios + os cinco caminhos na tela

**Depende de:** todas.

**Parte automatizada:**

```powershell
cd apps/api-app; pnpm test                       # comparar com a base da T1
cd apps/api-app; npx tsc --noEmit                # contagem <= base da T1
pnpm --filter web typecheck
cd apps/web; npx vitest run --testTimeout=30000  # e CONFERIR a contagem de arquivos
```

⚠️ **A contagem de arquivos do `apps/web` é parte do portão, não enfeite.** Com o paralelismo
padrão a suíte descarta arquivos em silêncio (todo registrado no `STATE.md`). Conferir contra
`Get-ChildItem apps/web/src -Recurse -Include *.test.ts,*.test.tsx | Measure-Object`.

**Parte que nenhum teste substitui** — em `/settings?tab=overview`, com dado real:

1. usuário que **acabou de logar** → `agora` / `há Xmin` + Status `ativo`
2. usuário que **nunca logou** → `—` + Status `nunca acessou`
3. usuário **desativado com histórico** → a data **continua visível** + Status `inativo`
4. **nenhum** "convite pendente" na tabela de usuários; os convites reais seguem na seção abaixo
5. **drill-in MJV** (`TenantDrillInContent`) → mesma leitura, sem regressão (ele consome o mesmo
   `overview` — ver `use-customer-members.ts:64`)

**No banco, o par que prova a T6:**

```sql
SELECT email, last_access_at FROM users WHERE email = '<o seu usuário de teste>';
-- login válido   → muda
-- senha errada   → NÃO muda
```

**Done when:** portões comparados contra a base da T1 e os cinco caminhos conferidos por pessoa.

---

## Rastreabilidade

| ID | Task | Fase | MR |
|---|---|---|---|
| LAS-01 | T2 | 1 | 1 |
| LAS-02 | T3 | 1 | 1 |
| LAS-03 | T4 | 1 | 1 |
| LAS-04 | T5 | 2 | 1 |
| LAS-05 | T6 | 2 | 1 |
| LAS-06 | T7 | 2 | 1 |
| LAS-07 | T8 | 3 | 2 |
| LAS-08 | T9 | 3 | 2 |
| LAS-09 | T10 | 3 | 2 |
| LAS-10 | T12 | 3 | 2 |
| — | T1, T11, T13 | 0, 3, 4 | ambos |

**Cobertura:** 10 requisitos · 10 com task · 0 órfãos.

---

## Estado medido

> Preencher na T1 (antes) e reconferir na T13 (depois). Um número sem data não vale nada aqui —
> o `TESTING.md` do repo tem histórico de contagens meses desatualizadas.

**Base medida em 16/09/2026**, branch `feat/invite`, árvore com 2 arquivos modificados
(`accept-invitation.usecase.ts`, `send-invitation-email.service.ts` — não relacionados a esta
feature).

| Portão | Base (16/09/2026) | Final (T13) |
|---|---|---|
| `api-app` unidade | ✅ **175 arquivos / 1698 testes**, 0 falhas (71,9 s) | ✅ **175 arquivos / 1717 testes**, 0 falhas — **+19 testes**, nenhuma quebra |
| `api-app` `tsc --noEmit` (contagem) | ⚠️ **134 erros** — todos em arquivos de teste, zero em produção. **Baseline vermelho, comparar contra 134** | ✅ **134** — igual à base, nenhum erro novo |
| `web` typecheck | ✅ **0 erros** (exit 0) | ✅ **0 erros** |
| `web` — `src/features/settings` (portão do MR 2) | — | ✅ **32 arquivos / 597 testes**, 0 falhas |
| `web` — `src/features/tenants` (outro consumidor da `MembersList`) | — | ✅ **12 arquivos / 178 testes**, 0 falhas |
| `web` teste (`--testTimeout=30000`) | ⚠️ **234 arquivos coletados de 279 em disco** · 1 falha / 2680 testes · **45 erros de coleta** (130 min) | |
| `web` contagem de arquivos de teste | **279** em disco | |

> 🔴 **A suíte do `web` perde 45 arquivos na coleta** — medido em 16/09/2026, **antes** de qualquer
> alteração. É a armadilha já registrada no `STATE.md`, agora com número: `234 ≠ 279`.
>
> **Causa provável, medida na fase 3:** rodar `src/features/settings` inteiro com o paralelismo
> padrão morreu com **SIGABRT (exit 134)** e stack trace do V8 — esgotamento de memória, não falha
> de teste. Com `--maxWorkers=1` o mesmo escopo roda até o fim. Isso explica tanto os 45 arquivos
> perdidos quanto a variabilidade descrita no `STATE.md` ("falha em máquina carregada").
>
> **Portanto o portão praticável do `web` é por escopo, com 1 worker:**
> `npx vitest run --testTimeout=30000 --maxWorkers=1 src/features/settings`
> A suíte completa levou **130 minutos** nesta máquina — inviável como laço de verificação.
>
> Isso **não bloqueou o MR 1**: o portão do MR 1 é o `api-app`.

> A T1 fica parcialmente adiantada por esta medição. Quem executar a T1 só precisa fechar as duas
> linhas pendentes e reconferir que a árvore não mudou desde 16/09/2026.

---

## Mensagens de commit propostas

**MR 1** — `fix(api-app): expor e gravar o ultimo acesso do membro de cliente`
**MR 2** — `feat(web): coluna de status na lista de usuarios da visao geral`

⚠️ Nada é commitado sem um "pode commitar" explícito.
