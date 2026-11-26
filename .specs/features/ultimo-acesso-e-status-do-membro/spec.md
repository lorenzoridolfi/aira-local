# Último acesso e status do membro — Specification

## Problem Statement

Na Visão geral do Customer Admin (`/settings?tab=overview`), a coluna **Último acesso** mostra
o badge **"convite pendente"** para **todos** os usuários, sempre. O badge é impossível de estar
certo: desde a D-CLA-01 (11/09/2026) quem tem convite pendente **não tem linha em `users`** e por
definição não aparece nessa lista — ele está na seção `Convites pendentes` logo abaixo.

São três defeitos empilhados, em camadas diferentes:

| # | Camada | Defeito | Evidência |
|---|---|---|---|
| 1 | API | `lastAccessAt: null` **cravado no código** para membros de cliente | `get-customer-overview.usecase.ts:50` (a linha 60, ramo MJV, lê o valor real) |
| 2 | Banco | `last_access_at` **nunca é escrito** para quem entra por credencial local | só `UserRepository.upsert()` grava, e ele é o caminho SSO/Keycloak; `VerifyCredentialsUseCase` só lê |
| 3 | UI | `last_access_at == null` é renderizado como "convite pendente" | `MembersList.tsx:242` (`renderLastAccess`) |

Consertar só a UI não resolve: o dado não existe. Consertar só o item 1 não resolve: o dado
continua nulo no banco. Os três precisam cair juntos para a coluna dizer a verdade.

## Goals

- [ ] A coluna **Último acesso** exibe a data real do último login de cada membro do cliente
- [ ] Uma coluna **Status** nova distingue `ativo` · `nunca acessou` · `inativo`
- [ ] O badge "convite pendente" some da lista de usuários (ele nunca foi verdadeiro ali)
- [ ] `last_access_at` passa a ser gravado no login por credencial local, não só no SSO

## Out of Scope

| Item | Motivo |
|---|---|
| Convites pendentes como linha da tabela de usuários | **Decisão D-LAS-01**: eles não são membros; continuam na `PendingInvitationsSection`, que já tem reenviar/revogar |
| Mudar o formato da data (dd/mm/yyyy) | **Decisão D-LAS-04**: o formato relativo atual (`agora`, `há 3h`, `há 2d`, `29 abr 2026`) fica como está. `formatLastAccess` não é tocada |
| Gravar "última atividade" (refresh de token) | **Decisão D-LAS-02**: mede-se **login**, não atividade. Refresh exigiria throttle e mexer no fluxo de token |
| Backfill do `last_access_at` de usuários existentes | Não há fonte: o `AuditAction` do domínio só tem `login_failed` — não existe evento de login bem-sucedido de onde derivar a data |
| Status novos ("bloqueado por segurança", "suspenso por assento", "convite expirado") | **Decisão D-LAS-03**: não existem no modelo de `User` hoje; cada um exigiria campo/regra/migration próprios |
| Ordenar ou filtrar a lista por status | Não pedido. A busca atual é por nome/e-mail e permanece |

---

## User Stories

### P1-A: A API devolve o último acesso real ⭐ MVP · MR 1 (api-app)

**User Story**: Como Customer Admin, quero que a API me entregue a data real do último acesso de
cada usuário da minha organização, para que a tela possa parar de mentir.

**Why P1**: É a raiz. Enquanto `get-customer-overview.usecase.ts:50` cravar `null`, nenhuma
mudança de front muda o que aparece na tela.

**Acceptance Criteria**:

1. WHEN `GET /app/admin/organization/overview` é chamado THEN cada item de `members` com
   `source: 'customer'` SHALL trazer `lastAccessAt` com o valor de `users.last_access_at` do
   usuário, em ISO 8601, ou `null` se a coluna estiver vazia
2. WHEN o usuário nunca acessou THEN `lastAccessAt` SHALL ser `null` — e `null` SHALL significar
   apenas "sem registro de acesso", nunca "convite pendente"
3. WHEN o membro é consultor MJV (`source: 'mjv'`) THEN `lastAccessAt` SHALL continuar vindo de
   `mjvUser.lastAccessAt` exatamente como hoje (sem regressão)
4. WHEN um membro tem seu papel alterado, é desativado ou reativado THEN `users.last_access_at`
   SHALL permanecer inalterado — mutações de membro não escrevem nesse campo

**Independent Test**: com um usuário que tenha `last_access_at` preenchido no banco, chamar o
endpoint e ver a data no payload em vez de `null`.

> **Efeito colateral positivo, verificado**: o drill-in MJV (`TenantDrillInContent`) renderiza os
> membros vindos **deste mesmo** `overview`, não de `useCustomerMembers` — está escrito no
> comentário de `use-customer-members.ts:64`. Esta correção conserta as duas telas de uma vez.

---

### P1-B: O login grava o carimbo ⭐ MVP · MR 1 (api-app)

**User Story**: Como Customer Admin, quero que o acesso dos meus usuários fique registrado, para
que a coluna tenha dado para mostrar.

**Why P1**: Sem isso, o P1-A entrega uma coluna tecnicamente correta e permanentemente vazia —
todo usuário de cliente apareceria como "nunca acessou" para sempre.

**Acceptance Criteria**:

1. WHEN um usuário autentica com sucesso por credencial local THEN o sistema SHALL gravar o
   instante atual em `users.last_access_at` desse usuário
2. WHEN a senha está errada, o usuário está `disabled` ou não tem `passwordHash` THEN o sistema
   SHALL **não** gravar nada
3. WHEN a gravação do carimbo falha THEN o login SHALL ser concluído normalmente — um campo de
   registro não pode barrar uma autenticação válida
4. WHEN o usuário entra por SSO/Keycloak THEN o comportamento SHALL permanecer o de hoje
   (`UserRepository.upsert()` já grava), sem escrita duplicada
5. WHEN o token é renovado (refresh) THEN o sistema SHALL **não** atualizar o carimbo — mede-se
   login, não atividade (D-LAS-02)

**Independent Test**: logar com um usuário de cliente e conferir que `users.last_access_at` saiu
de `NULL` para o instante do login; repetir com senha errada e conferir que não mudou.

---

### P1-C: Coluna Status e fim do badge falso ⭐ MVP · MR 2 (web)

**User Story**: Como Customer Admin, quero ver numa coluna própria se cada usuário está ativo,
inativo ou nunca acessou, para não ter que deduzir isso da ausência de uma data.

**Why P1**: É o que o usuário pediu, e é o que remove o badge errado da tela.

**Acceptance Criteria**:

1. WHEN a lista de usuários é renderizada THEN a tabela SHALL ter uma coluna **Status** entre
   `Último acesso` e `Role`
2. WHEN `status === 'inactive'` THEN a coluna Status SHALL exibir **`inativo`** — esta condição
   tem precedência sobre todas as outras
3. WHEN `status === 'active'` e `last_access_at == null` THEN a coluna Status SHALL exibir
   **`nunca acessou`**
4. WHEN `status === 'active'` e `last_access_at` tem valor THEN a coluna Status SHALL exibir
   **`ativo`**
5. WHEN `last_access_at == null` THEN a coluna **Último acesso** SHALL exibir **`—`** e SHALL
   **não** exibir badge algum — em especial, nunca "convite pendente" (D-LAS-05)
6. WHEN `last_access_at` tem valor THEN a coluna Último acesso SHALL exibir o formato relativo
   atual, **inalterado**: `agora` · `há 45min` · `há 3h` · `há 2d` · `29 abr 2026` acima de 7 dias
7. WHEN o membro está inativo mas tem data de acesso THEN a data SHALL continuar visível na
   coluna Último acesso — hoje o badge a substitui, e o histórico se perde
8. WHEN a tabela é renderizada THEN `columnCount` da `TableList` e o `colSpan` da linha de estado
   vazio SHALL refletir a coluna nova

**Independent Test**: abrir `/settings?tab=overview` com membros em três situações (com data /
sem data / desativado) e ver as três leituras distintas, sem nenhum "convite pendente".

---

### P2: Status visível na versão mobile da lista

**User Story**: Como Customer Admin no celular, quero enxergar o status do usuário no card, já que
ali não existe tabela.

**Why P2**: O card mobile já denuncia o inativo (o badge de role vira `user (inativo)`), então o
buraco real é só `nunca acessou`. Não bloqueia a entrega.

**Acceptance Criteria**:

1. WHEN o card mobile de um membro `active` sem `last_access_at` é renderizado THEN SHALL indicar
   `nunca acessou`
2. WHEN o membro tem data THEN o card SHALL manter o layout atual, sem poluição visual

---

## Edge Cases

- WHEN o membro nasceu de um aceite de convite e ainda não fez login THEN Status = `nunca acessou`
  e Último acesso = `—` (o aceite define senha; o primeiro login é um evento posterior)
- WHEN todos os usuários existentes são carregados nos primeiros dias após o deploy THEN todos
  SHALL aparecer como `nunca acessou`, porque o banco nunca gravou esse dado e não há backfill —
  a leitura se corrige sozinha conforme cada um loga (ver Riscos)
- WHEN `status` vem do backend com um valor fora de `active`/`disabled` THEN o front SHALL tratar
  como `ativo` (comportamento atual de `dtoToState`: só `'inactive'` é reconhecido, o resto cai em
  `active`) — nenhuma linha some da tela por valor inesperado
- WHEN a lista está em modo mock (`MOCK_MEMBERS`) THEN os quatro membros de exemplo SHALL exercitar
  os três status (Marina tem `last_access_at: null` + `active`; Beatriz é `inactive`)
- WHEN a organização não tem nenhum membro THEN a linha de estado vazio SHALL ocupar a largura
  correta da tabela com a coluna nova

---

## Requirement Traceability

| ID | Story | MR | Camada | Status |
|---|---|---|---|---|
| LAS-01 | P1-A | 1 | `CustomerMember` entity + props ganham `lastAccessAt` | Pending |
| LAS-02 | P1-A | 1 | `PrismaCustomerMemberRepository` mapeia a coluna | Pending |
| LAS-03 | P1-A | 1 | `GetCustomerOverviewUseCase` para de cravar `null` | Pending |
| LAS-04 | P1-B | 1 | `UserRepository` ganha escrita do carimbo | Pending |
| LAS-05 | P1-B | 1 | `VerifyCredentialsUseCase` grava no login válido | Pending |
| LAS-06 | P1-B | 1 | Falha de gravação não derruba o login | Pending |
| LAS-07 | P1-C | 2 | `renderLastAccess` para de emitir "convite pendente" | Pending |
| LAS-08 | P1-C | 2 | `renderStatus` novo, com precedência inativo > nunca acessou > ativo | Pending |
| LAS-09 | P1-C | 2 | Coluna Status no `<thead>` + `<td>`, `columnCount` e `colSpan` | Pending |
| LAS-10 | P2 | 2 | Status no card mobile | Pending |

**Coverage**: 10 requisitos · 10 mapeados em `tasks.md` · 0 sem tarefa

---

## Riscos

| Risco | Mitigação |
|---|---|
| **Janela de transição**: nas primeiras semanas todo mundo aparece `nunca acessou` | É a leitura honesta do que o banco sabe. Sem backfill possível (não existe evento de login bem-sucedido em `AuditAction`). Avisar o PO antes do deploy |
| `save()` do membro sobrescrever o carimbo | O `upsert` de `PrismaCustomerMemberRepository.save()` **não** lista `lastAccessAt` em `create` nem em `update` — LAS-01 não pode adicioná-lo ali. Coberto por AC 4 do P1-A |
| Escrita do carimbo no caminho errado de RLS | `findByEmailGlobally` já lê fora do contexto RLS (role dona da tabela). A escrita segue o mesmo padrão, por `id` — ver `design.md` |
| `MembersList` é compartilhada por 5 telas | A coluna nova aparece em todas, o que é desejado (mesma leitura em todo o produto). O **formato** da data não muda em lugar nenhum (D-LAS-04), então o raio de impacto é só a coluna |

---

## Success Criteria

- [ ] Em `/settings?tab=overview`, nenhum usuário exibe "convite pendente" na coluna Último acesso
- [ ] Um usuário que acabou de logar aparece como `agora` / `há Xmin` + Status `ativo`
- [ ] Um usuário desativado aparece com Status `inativo` **e** mantém sua última data visível
- [ ] `users.last_access_at` muda no banco após um login por credencial local e **não** muda após
      um login recusado
- [ ] Gate verde: `cd apps/api-app && pnpm test` (MR 1) e `npx vitest run --testTimeout=30000` em
      `apps/web` + `pnpm --filter web typecheck` (MR 2)
