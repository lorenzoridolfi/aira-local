# Baseline api-app — ferramentas-so-no-tenant (T0, trilha api-app)

**Medido em:** 2026-09-30, commit `1566db69` (worktree limpo), Node v24.15.0, depois de
`pnpm install --frozen-lockfile` e `prisma generate`.
**Regra:** comparar por CONJUNTO de falhas: o ID do teste e, no tsc, arquivo + mensagem, porque o
número da linha muda com a edição. Nunca comparar pelo total.

## `pnpm test` (unit): 6 arquivos / 26 testes falhando

1995 passam, 2021 no total, 187 arquivos. O resultado foi o mesmo em duas execuções. Nenhum
timeout de `chat.controller`/`workspaces.controller` nesta medição.

As 26 falhas já existem em develop. `resolvePlanTools` lança quando o plano é `null` e não resolve
mais os nomes legados. `Plan.update({})` apaga `featureFlags` (o bug do `applyFeatureFlagField`).

```
src/application/customer/__tests__/get-customer-overview.usecase.spec.ts > GetCustomerOverviewUseCase > happy path: retorna DTO completo com plano, membros customer e MJV
src/application/customer/__tests__/list-customers.usecase.spec.ts > ListCustomersUseCase > planFeatureFlags > nome legado de Personas conta como a tool
src/application/plan/__tests__/get-plan-impact.usecase.spec.ts > GetPlanImpactUseCase > sair do vocabulário legado revoga as duas tools que ele ligava
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > D-5: reafirmação do teto negativo > save sem mexer em tool nenhuma reafirma o que o plano não cobre
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > D-5: reafirmação do teto negativo > `PATCH` sem `featureFlags` também reafirma
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > D-5: reafirmação do teto negativo > concessão que o plano cobre NÃO é reafirmada junto
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > delega a propagação com só o que mudou
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > NÃO chama `planRepo.save`: quem grava o plano é a transação da propagação
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > a entidade entregue à propagação já tem as flags NOVAS
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > aliasing: o "antes" não acompanha a mutação da entidade
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > DF2 — tirar o vocabulário legado revoga as duas tools que ele ligava
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > repassa o ator até a auditoria
src/application/plan/__tests__/update-plan.usecase.spec.ts > UpdatePlanUseCase > com mudança de tool > falha na propagação sobe: o `PATCH` não pode responder 200
src/domain/plan/__tests__/plan.entity.spec.ts > Plan > update > update vazio não altera nenhum campo de negócio
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > sem plano (null) é sem teto: todas as tools
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > plano legado (aira_insights) conta Espaços e AI Squads
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > plano legado (radar_trends) conta Espaços e AI Squads
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > nome legado de Personas (Personas) liga a tool unificada
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > nome legado de Personas (Pesquisa Quali) liga a tool unificada
src/domain/shared/__tests__/plan-tools.spec.ts > resolvePlanTools > nome legado de Personas (pesquisa_quali) liga a tool unificada
src/domain/shared/__tests__/plan-tools.spec.ts > diffPlanTools > plano legado (aira_insights) entrando acusa Espaços E AI Squads
src/domain/shared/__tests__/plan-tools.spec.ts > diffPlanTools > plano legado (radar_trends) entrando acusa Espaços E AI Squads
src/domain/shared/__tests__/plan-tools.spec.ts > diffPlanTools > remover TODOS os aliases de Personas revoga a tool uma vez só
src/domain/shared/__tests__/plan-tools.spec.ts > diffPlanTools > sair de "sem plano" para plano vazio revoga as TRÊS
src/domain/shared/__tests__/plan-tools.spec.ts > planPropagationChanges > plano nulo (sem teto) não reafirma nada
src/domain/shared/__tests__/plan-tools.spec.ts > planPropagationChanges > troca de alias de Personas num plano que cobre tudo não produz nada
```

## `pnpm test:integration`: 2 arquivos / 6 testes falhando

114 passam, 120 no total, 13 arquivos. O banco é o Postgres LOCAL do docker
(`localhost:5432/aira_app_test`, vindo do `.env.test`), e o `prisma migrate status` estava em dia.

```
test/integration/admin/plan-propagation.spec.ts > PrismaPlanPropagationRepository.savePlanAndPropagate (Integration) > countAffected — a contagem que a confirmação mostra > um alias ligado basta para o usuário contar como quem perde
test/integration/admin/plan-propagation.spec.ts > PrismaPlanPropagationRepository.savePlanAndPropagate (Integration) > transformação do array de flags > UF3 — os nomes legados SOMEM; não ficam gravados como `false`
test/integration/admin/tenant-tools-cascade.spec.ts > PATCH /admin/customers/:id/tools — cascata de tools (Integration) > 200 → desligar Personas cascateia { Personas, enable:false } e persiste tools_enabled
test/integration/admin/tenant-tools-cascade.spec.ts > PATCH /admin/customers/:id/tools — cascata de tools (Integration) > 200 → mudar só pesquisa_quali não altera a flag de Personas (diff-based)
test/integration/admin/tenant-tools-cascade.spec.ts > PATCH /admin/customers/:id/tools — cascata de tools (Integration) > 200 → religar Personas cascateia { Personas, enable:true }
test/integration/admin/tenant-tools-cascade.spec.ts > PATCH /admin/customers/:id/tools — cascata de tools (Integration) > 404 → customer não encontrado
```

## `pnpm typecheck` (`tsc --noEmit`): 136 erros, todos em arquivos de teste

Não há erro em código de produção. A lista abaixo agrupa por arquivo + mensagem, com a contagem à
esquerda:

```
   1 src/application/customer-member/__tests__/disable-customer-member.usecase.spec.ts: error TS2345: Argument of type 'InMemoryMemberRepository' is not assignable to parameter of type 'CustomerMemberRepository'.
   1 src/application/customer-member/__tests__/disable-customer-member.usecase.spec.ts: error TS2420: Class 'InMemoryMemberRepository' incorrectly implements interface 'CustomerMemberRepository'.
   2 src/application/customer-member/__tests__/enable-customer-member.usecase.spec.ts: error TS2345: Argument of type 'InMemoryMemberRepository' is not assignable to parameter of type 'CustomerMemberRepository'.
   1 src/application/customer-member/__tests__/enable-customer-member.usecase.spec.ts: error TS2420: Class 'InMemoryMemberRepository' incorrectly implements interface 'CustomerMemberRepository'.
   1 src/application/customer-member/__tests__/invite-customer-members.usecase.spec.ts: error TS2345: Argument of type '{ id: string; mjvUserId: string; customerId: string; assignedAt: Date; }' is not assignable to parameter of type 'MjvAssignmentProps'.
  23 src/application/customer-member/__tests__/invite-customer-members.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   4 src/application/customer-member/__tests__/list-customer-members.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/customer/__tests__/get-customer-overview.usecase.spec.ts: error TS2345: Argument of type 'InMemoryCustomerMemberRepository' is not assignable to parameter of type 'CustomerMemberRepository'.
   1 src/application/customer/__tests__/get-customer-overview.usecase.spec.ts: error TS2420: Class 'InMemoryCustomerMemberRepository' incorrectly implements interface 'CustomerMemberRepository'.
   1 src/application/customer/__tests__/get-customer-overview.usecase.spec.ts: error TS2420: Class 'InMemoryMjvAssignmentRepository' incorrectly implements interface 'MjvAssignmentRepository'.
   1 src/application/customer/__tests__/get-customer-overview.usecase.spec.ts: error TS2741: Property 'featureFlags' is missing in type '{ id: string; mjvUserId: string; customerId: string; assignedAt: Date; mjvUser: {...}; }' but required in type 'MjvAssignmentWithMember'.
  13 src/application/document/__tests__/create-document.usecase.spec.ts: error TS18048: 'doc' is possibly 'undefined'.
   3 src/application/document/__tests__/create-document.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   2 src/application/document/__tests__/delete-document.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   2 src/application/document/__tests__/retry-indexing.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   3 src/application/document/__tests__/update-document-status.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   7 src/application/email-template/scenario-defaults.spec.ts: error TS18048: 'scenario' is possibly 'undefined'.
   1 src/application/mjv-assignment/__tests__/add-mjv-member-to-customer.usecase.spec.ts: error TS2345: Argument of type 'InMemoryAssignmentRepository' is not assignable to parameter of type 'MjvAssignmentRepository'.
   1 src/application/mjv-assignment/__tests__/add-mjv-member-to-customer.usecase.spec.ts: error TS2420: Class 'InMemoryAssignmentRepository' incorrectly implements interface 'MjvAssignmentRepository'.
   1 src/application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts: error TS2345: Argument of type 'InMemoryAssignmentRepository' is not assignable to parameter of type 'MjvAssignmentRepository'.
   1 src/application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts: error TS2420: Class 'InMemoryAssignmentRepository' incorrectly implements interface 'MjvAssignmentRepository'.
   3 src/application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/mjv-assignment/__tests__/list-mjv-members-by-customer.usecase.spec.ts: error TS2741: Property 'status' is missing in type '{...}' but required in type 'MjvMemberProps'.
   5 src/application/mjv-assignment/__tests__/update-mjv-member-role.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   3 src/application/plan/__tests__/create-plan.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/plan/__tests__/update-plan.usecase.spec.ts: error TS2554: Expected 1 arguments, but got 2.
   1 src/application/tenant-usage/__tests__/list-tenant-usage.usecase.spec.ts: error TS2352: Conversion of type '{ findUsage: Mock<...>; }' to type 'TenantUsageRepository' may be a mistake (...)
   2 src/application/upload/__tests__/abort-upload.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   7 src/application/upload/__tests__/complete-upload.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/upload/__tests__/initiate-upload.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/upload/__tests__/upload-part.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/vectors/__tests__/index-document.usecase.spec.ts: error TS18048: 'record' is possibly 'undefined'.
   3 src/application/vectors/__tests__/index-document.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   3 src/application/vectors/__tests__/semantic-search.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/workspace-member/__tests__/list-members.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/application/workspace/__tests__/create-workspace.usecase.spec.ts: error TS2532: Object is possibly 'undefined'.
   3 src/application/workspace/__tests__/delete-workspace.usecase.spec.ts: error TS2322: Type '"INDEXED"' is not assignable to type 'DocumentIndexingStatus'.
   2 src/config/secret-loader.spec.ts: error TS2532: Object is possibly 'undefined'.
   2 src/domain/customer/__tests__/customer-account.entity.spec.ts: error TS2353: Object literal may only specify known properties, and 'pesquisa_quali' does not exist in type 'TenantToolsEnabled'.
   1 src/domain/upload/__tests__/upload.entity.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/infrastructure/persistence/__tests__/prisma-customer.repository.spec.ts: error TS2353: Object literal may only specify known properties, and 'pesquisa_quali' does not exist in type 'TenantToolsEnabled'.
   1 src/infrastructure/persistence/audit-event/__tests__/mock-audit-event.repository.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/infrastructure/persistence/overdue-invoice/__tests__/mock-overdue-invoice.repository.spec.ts: error TS2532: Object is possibly 'undefined'.
   1 src/infrastructure/persistence/system-error/__tests__/mock-system-error.repository.spec.ts: error TS2532: Object is possibly 'undefined'.
   6 src/infrastructure/prisma/__tests__/user.repository.spec.ts: error TS2532: Object is possibly 'undefined'.
   2 src/infrastructure/text/__tests__/text-chunker.spec.ts: error TS2532: Object is possibly 'undefined'.
   2 src/infrastructure/vectors/__tests__/openai-embedding.adapter.spec.ts: error TS2532: Object is possibly 'undefined'.
   4 src/presentation/workspaces/__tests__/workspace-members.controller.spec.ts: error TS2503: Cannot find namespace 'vi'.
   5 src/presentation/workspaces/__tests__/workspaces.controller.spec.ts: error TS2503: Cannot find namespace 'vi'.
```

Como o `pnpm typecheck` já sai com código 2 no baseline, "cada commit compila" significa: nenhum
erro de tsc NOVO em relação a esta lista e nenhum erro em código de produção.
