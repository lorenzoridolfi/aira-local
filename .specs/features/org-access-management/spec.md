# Gestão de Acessos da Organização (Customer Admin) — Specification

> **US-ORG-ACCESS** · Épico: Administração de Membros do Cliente · Perfil: `customer-admin`
> Branch: `feat/org_access_management` · Escopo: **Large** (`apps/api-app` + `apps/web`)
> Decisões de área cinzenta em [`context.md`](./context.md) · Arquitetura em [`design.md`](./design.md)
>
> **Relação com specs existentes:** substitui a RN-GMC-010 de
> [`gerenciar-membros-cliente`](../gerenciar-membros-cliente/spec.md) (ver D1 no context).
> As demais RN-GMC seguem válidas e não são reabertas aqui.

## Problem Statement

O Customer Admin não tem hoje nenhuma superfície funcional para gerenciar quem acessa a
plataforma na sua organização. O backend tem quase toda a regra pronta, mas ela não chega
ao usuário — e um dos comportamentos esperados está ativamente bloqueado por código.

Levantamento feito em 04/09/2026 contra `develop`:

| Sintoma | Evidência |
| --- | --- |
| A aba "Visão geral" — única superfície admin do `customer-admin` (`use-settings-navigation.ts:48-51`) — nunca renderiza | `TenantOverviewView.tsx:117-121` faz `tenants.find(...)` e devolve `"Carregando…"` quando não acha. `TenantsProvider.tsx:94` só busca clientes se `isMjv`, e `GET /admin/customers` é `@Roles('mjv-admin','mjv-member')` (`customers.controller.ts:43`). Para `customer-admin`, `tenants` é sempre `[]`. |
| Mesmo destravada, a lista mostraria dados falsos | `TenantOverviewView` renderiza `MembersList` sem a prop `members`; o fallback é `MOCK_MEMBERS` (`MembersList.tsx:209`). Sem `onInvite`/`onChangeRole`/`onRemove`, as ações ficam em estado local e não persistem. |
| Promover um membro a admin é recusado | `update-customer-member-role.usecase.ts:24` lança `MemberRoleForbiddenError` quando o caller é `customer-admin` e a role pedida não é `mjv-member`. Há teste fixando isso (`customer-members.controller.spec.ts:226`). |
| A única role que o Customer Admin consegue atribuir é interna da MJV | Mesma linha: a condição libera exatamente `mjv-member`. É o inverso da intenção do produto. |
| Um Customer Admin alcança dados de outra organização | `CustomerMembersController` escopa pelo `:customerId` da URL e só valida role. O `CustomerScopeGuard` existe mas é aplicado apenas a chat e workspaces; o único guard global é o `GatewayContextGuard`, que popula contexto sem conferir o parâmetro. |

A ligação com dados reais existe (`useCustomerMembers` em `ClienteMembersDrillIn.tsx`), mas
só é montada quando `isMjvAdmin || isMjvMember` (`SettingsView.tsx:157`). O caminho do
Customer Admin nunca a alcança.

## Goals

- [ ] Customer Admin vê os usuários reais da própria organização, sem depender da lista global de clientes
- [ ] Customer Admin convida e remove usuários, com o limite de assentos do plano respeitado e visível
- [ ] Customer Admin promove um `customer-member` a `customer-admin` e rebaixa de volta
- [ ] Nenhum endpoint de gestão de acesso aceita, de um perfil de cliente, uma organização vinda da URL
- [ ] Nenhuma mudança de comportamento para `mjv-admin` e `mjv-member`

## Out of Scope

| Item | Motivo |
| --- | --- |
| Desabilitar/reabilitar membro pelo Customer Admin | RN-GMC-008 e RN-GMC-011 mantêm a ação exclusiva do `mjv-admin` (D3) |
| Exclusão definitiva de membro | Remoção é soft delete, conforme RN-GMC-004/007 |
| Gestão de feature flags por membro | Existe no drill-in MJV; não entra no MVP do Customer Admin (D4) — **D4 superada em 21/09/2026**, ver `feature-flags-do-plano-na-lista-de-usuarios` |
| Cobrança, plano e troca de plano | Fora da US; o plano é lido, nunca escrito |
| Convite de usuário `@mjv.com.br` pelo Customer Admin | Vínculo MJV é operação interna (D5) |
| Auditoria exibida ao Customer Admin | `OperationsPanel` já compõe a tela; comportamento atual preservado, sem requisito novo |

---

## Regras de Negócio

| Código | Regra |
| --- | --- |
| RN-OAM-001 | O Customer Admin visualiza todos os usuários `customer-*` da sua organização, em qualquer status (ativo, convite pendente, desabilitado; removido não aparece). Consultores MJV vinculados à organização ficam fora da lista (D8). |
| RN-OAM-002 | A organização de um perfil `customer-*` é sempre derivada do token. Nenhum endpoint de gestão de acesso aceita identificador de organização enviado pelo cliente para esse perfil. |
| RN-OAM-003 | O Customer Admin convida usuários informando no mínimo nome e e-mail (reafirma RN-GMC-009). |
| RN-OAM-004 | Convite que faria a organização ultrapassar os assentos do plano é recusado por inteiro, com erro de limite de assentos. |
| RN-OAM-005 | O Customer Admin remove usuários da sua organização por soft delete (reafirma RN-GMC-007). O assento volta a ficar livre. |
| RN-OAM-006 | O Customer Admin pode atribuir a role `customer-admin` a um `customer-member` da sua organização. **Substitui a RN-GMC-010.** |
| RN-OAM-007 | O Customer Admin pode rebaixar um `customer-admin` para `customer-member`, salvo quando isso deixaria a organização sem nenhum admin ativo. |
| RN-OAM-008 | O Customer Admin não pode atribuir nem remover roles `mjv-admin` ou `mjv-member`. |
| RN-OAM-009 | O Customer Admin não pode desabilitar nem reabilitar membros — a ação segue exclusiva do `mjv-admin` (RN-GMC-008, RN-GMC-011). |
| RN-OAM-010 | A tela informa assentos usados e o total do plano. Assentos usados = membros `active` + `pending`. |
| RN-OAM-011 | O Customer Admin não age sobre membros de outra organização, nem por leitura nem por escrita. |

---

## User Stories

### OAM-US-01 — Visualizar os usuários da organização

**História:** Como Customer Admin, quero ver todos os usuários da minha organização para saber quem tem acesso à plataforma.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` autenticado WHEN abro a Visão geral THEN vejo a lista de usuários `customer-*` da minha organização com nome, e-mail, role, status e último acesso.
2. WHEN a organização tem usuários com convite pendente THEN eles aparecem na lista marcados como pendentes.
3. WHEN a organização tem usuários desabilitados THEN eles aparecem marcados como inativos.
4. WHEN a chamada de carga falha THEN a tela mostra estado de erro com ação de tentar de novo — nunca um "Carregando…" permanente.
5. WHEN sou `customer-admin` THEN a tela carrega sem depender de `GET /admin/customers`.

**Rastreia:** RN-OAM-001, RN-OAM-002

---

### OAM-US-02 — Convidar usuários dentro dos assentos

**História:** Como Customer Admin, quero convidar novos usuários respeitando os assentos do meu plano para ampliar o time sem estourar o contrato.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` e há assento livre WHEN convido um usuário com nome e e-mail válidos THEN ele é criado na minha organização com role `customer-member` e passa a constar como convite pendente.
2. WHEN convido mais usuários do que os assentos livres THEN o sistema recusa o lote inteiro com `SEATS_LIMIT_EXCEEDED` e nenhum usuário é criado.
3. WHEN o e-mail já existe na minha organização THEN o item volta com status `duplicate` e nenhum usuário é duplicado.
4. WHEN o e-mail já pertence a outra organização THEN o item volta com erro e nenhum vínculo é criado.
5. WHEN abro a lista THEN vejo assentos usados e total do plano.
6. WHEN não há assento livre THEN a ação de convidar aparece indisponível, com o motivo explicado.

**Rastreia:** RN-OAM-003, RN-OAM-004, RN-OAM-010

---

### OAM-US-03 — Remover usuário da organização

**História:** Como Customer Admin, quero remover um usuário para encerrar o acesso dele à plataforma.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` WHEN removo um usuário da minha organização THEN ele deixa de constar na lista e o acesso é encerrado.
2. WHEN removo um usuário THEN o registro é preservado por soft delete, não apagado.
3. WHEN removo um usuário ativo THEN o assento correspondente volta a ficar livre.
4. WHEN tento remover o único admin ativo da organização THEN a operação é recusada.
5. WHEN a remoção é repetida sobre um usuário já removido THEN o resultado é o mesmo, sem erro.

**Rastreia:** RN-OAM-005, RN-OAM-007, RN-OAM-010

---

### OAM-US-04 — Atribuir licença de Admin a um membro do time

**História:** Como Customer Admin, quero promover um membro do meu time a Admin para dividir a gestão de acessos da organização.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` WHEN atribuo a role `customer-admin` a um `customer-member` da minha organização THEN ele passa a ter a role `customer-admin`.
2. GIVEN que existe outro admin ativo WHEN rebaixo um `customer-admin` para `customer-member` THEN a role é alterada.
3. WHEN tento rebaixar o único `customer-admin` ativo da organização THEN a operação é recusada com erro de último admin, e a role permanece.
4. WHEN tento atribuir `mjv-admin` ou `mjv-member` THEN a operação é recusada com `MEMBER_ROLE_FORBIDDEN`.
5. WHEN tento alterar a role de um membro de outra organização THEN a operação é recusada.
6. WHEN a promoção conclui THEN a lista reflete a nova role sem recarregar a página.

**Rastreia:** RN-OAM-006, RN-OAM-007, RN-OAM-008, RN-OAM-011

---

### OAM-US-05 — Isolamento entre organizações

**História:** Como responsável pela plataforma, quero que um Customer Admin só alcance a própria organização para que dados de clientes não vazem entre contas.

**Acceptance Criteria:**

1. GIVEN que sou `customer-admin` da organização A WHEN faço uma requisição de gestão de acesso apontando para a organização B THEN recebo 403 e nenhum dado de B é devolvido.
2. GIVEN que sou `customer-admin` WHEN faço qualquer operação de gestão de acesso THEN a organização usada é a do token, ignorando qualquer identificador enviado por mim.
3. GIVEN que sou `mjv-admin` WHEN opero sobre qualquer organização THEN o comportamento atual é preservado.
4. GIVEN que sou `mjv-member` WHEN opero sobre uma organização do meu escopo THEN o comportamento atual é preservado.

**Rastreia:** RN-OAM-002, RN-OAM-011

---

## Edge Cases

| Caso | Comportamento esperado |
| --- | --- |
| Customer Admin rebaixa a si mesmo, sendo o único admin | Recusado (RN-OAM-007). A tela desabilita a ação e explica o motivo antes do clique. |
| Customer Admin rebaixa a si mesmo, havendo outro admin ativo | Permitido. A sessão perde o acesso à tela na próxima navegação — comportamento aceito (D6). |
| Único admin está desabilitado e há um `customer-member` | A organização fica sem admin ativo. Fora do alcance do Customer Admin (não pode reabilitar); resolução é via `mjv-admin`. |
| Plano sem assentos definidos (`seatsLimit` nulo) | Sem limite aplicado no convite — comportamento atual de `invite-customer-members.usecase.ts:71` preservado. |
| Convite em lote com um item inválido | O limite de assentos é avaliado sobre o lote inteiro antes de qualquer criação; itens inválidos voltam com erro individual. |
| Membro removido e reconvidado com o mesmo e-mail | Tratado pelo fluxo de convite existente; nenhum requisito novo. |
| Organização pausada | Convite indisponível, com o motivo exibido — comportamento atual de `TenantOverviewView` preservado. |

---

## Non-Functional Requirements

| Código | Requisito |
| --- | --- |
| NFR-OAM-001 | A carga da lista de usuários não pode depender de endpoint restrito a perfis MJV. |
| NFR-OAM-002 | Erros de negócio chegam à UI com mensagem acionável; falhas inesperadas usam a mensagem genérica de indisponibilidade (`SERVICE_UNSTABLE_MESSAGE`), sem vazar rota interna ou status upstream. |
| NFR-OAM-003 | A regra de "último admin ativo" é decidida no backend. O bloqueio na UI é conveniência, nunca a única barreira. |
| NFR-OAM-004 | Nenhuma tela do Customer Admin renderiza dados de `MOCK_*`. |

---

## Traceability

| Requisito | User Story | Verificação |
| --- | --- | --- |
| RN-OAM-001 | OAM-US-01 | Teste de componente da Visão geral com lista real; teste do use case de leitura |
| RN-OAM-002 | OAM-US-01, OAM-US-05 | Teste de controller: parâmetro de organização ignorado para perfil de cliente |
| RN-OAM-003 | OAM-US-02 | Teste existente do convite (reafirmação) |
| RN-OAM-004 | OAM-US-02 | Teste do use case de convite com lote acima do limite |
| RN-OAM-005 | OAM-US-03 | Teste do use case de remoção |
| RN-OAM-006 | OAM-US-04 | Teste do use case de role: `customer-admin` promove `customer-member` |
| RN-OAM-007 | OAM-US-03, OAM-US-04 | Teste do use case: rebaixar/remover último admin ativo é recusado |
| RN-OAM-008 | OAM-US-04 | Teste do use case: roles `mjv-*` recusadas para caller de cliente |
| RN-OAM-009 | — (out of scope) | Teste de guarda: `customer-admin` recebe 403 em disable/enable |
| RN-OAM-010 | OAM-US-02 | Teste de componente do indicador de assentos |
| RN-OAM-011 | OAM-US-05 | Teste de controller cross-tenant |
