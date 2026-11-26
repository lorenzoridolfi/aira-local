# Inventário medido — gate do `Aira-Plataform-Dev-Api-App`

> **Retrato:** análise `2026-08-04T14:51:22+0000` (a última publicada) · SonarQube 26.2.0
> **Como foi medido:** `/api/qualitygates/project_status`, `/api/measures/component_tree`,
> `/api/issues/search?resolved=false`, `/api/hotspots/search` — User Token `squ_`, via VPN.
> **Escopo do painel:** `sonar.sources=apps/api-app/src` · `ncloc = 11.637`
>
> ⚠️ Este retrato **não veio do CI**. Os dois builds do `API-APP` de hoje (16:06 e 16:07 UTC)
> morreram em `DOWNLOAD_SOURCE`. O número foi publicado por scan local da máquina do Lucas
> Henriques — e o commit `8369da01` (hoje, 17:51 UTC) é **posterior** a esta análise, então
> parte do trabalho dele pode já não estar refletida aqui.

---

## As 15 condições do gate

`alert_status = ERROR` — **4 reprovando**, 11 verdes.

| Condição                                  |     Atual | Limite | Veredito                 |
| ----------------------------------------- | --------: | -----: | ------------------------ |
| `coverage`                                | **59,3%** |   ≥ 80 | ✗ faltam 20,7 pp         |
| `new_coverage`                            | **55,4%** |   ≥ 80 | ✗ faltam 24,6 pp         |
| `security_hotspots_reviewed`              |  **0,0%** |  = 100 | ✗ 4 hotspots `TO_REVIEW` |
| `software_quality_medium_issues`          |     **1** |    = 0 | ✗ um único `S7785`       |
| `new_reliability_rating`                  |     1 (A) |    = 1 | ✓                        |
| `new_security_rating`                     |     1 (A) |    = 1 | ✓                        |
| `new_maintainability_rating`              |     1 (A) |    = 1 | ✓                        |
| `new_duplicated_lines_density`            |      0,0% |    ≤ 3 | ✓                        |
| `duplicated_lines_density`                |      1,7% |    ≤ 3 | ✓                        |
| `new_software_quality_high_issues`        |         0 |    = 0 | ✓                        |
| `new_software_quality_medium_issues`      |         0 |    = 0 | ✓                        |
| `software_quality_high_issues`            |         0 |    = 0 | ✓                        |
| `software_quality_maintainability_rating` |     1 (A) |    = 1 | ✓                        |
| `software_quality_reliability_rating`     |     1 (A) |    = 1 | ✓                        |
| `software_quality_security_rating`        |     1 (A) |    = 1 | ✓                        |

**`bugs = 0` · `vulnerabilities = 0` · `high_issues = 0`.** Nenhuma das 4 condições reprovadas é
defeito de código: são cobertura, revisão de hotspot e um _code smell_ MEDIUM.

**Período de código novo:** `PREVIOUS_VERSION`, referência `2026-07-30T02:10:54+0000`.
⚠️ Nesse modo **refactor conta como código novo** — extrair helper de trecho descoberto vira linha
nova descoberta e pode derrubar `new_coverage`, que é a condição mais barata de fechar.

---

## A aritmética da cobertura

|          | `lines_to_cover` | descobertas | atual |                      alvo | trabalho               |
| -------- | ---------------: | ----------: | ----: | ------------------------: | ---------------------- |
| Overall  |            2.905 |       1.087 | 59,3% | ≥ 80% ⇒ ≤ 581 descobertas | **cobrir ~506 linhas** |
| New Code |              165 |          66 | 55,4% |  ≥ 80% ⇒ ≤ 33 descobertas | **cobrir 33 linhas**   |

Outras métricas: `line_coverage` 62,6% · `branch_coverage` 52,4% · `cognitive_complexity` 641 ·
`code_smells` 17 · `security_hotspots` 4.

### Código novo — onde estão as 66 linhas descobertas

| descobertas | a cobrir |  cob. | arquivo                                                               |
| ----------: | -------: | ----: | --------------------------------------------------------------------- |
|          29 |       29 |  0,0% | `src/presentation/chat/chat.gateway.ts`                               |
|          19 |       27 | 34,2% | `src/domain/plan/plan.entity.ts`                                      |
|           6 |        6 |  0,0% | `src/infrastructure/text/textract.adapter.ts`                         |
|           4 |        4 |  0,0% | `src/infrastructure/storage/s3-upload.service.ts`                     |
|           3 |        3 |  0,0% | `src/infrastructure/persistence/prisma-customer-member.repository.ts` |
|           1 |       22 | 86,1% | `src/application/customer-member/invite-customer-members.usecase.ts`  |
|           1 |        2 | 50,0% | `src/infrastructure/vectors/pgvector.repository.ts`                   |
|           1 |        1 |  0,0% | `src/domain/subscription-cycle/subscription-cycle.entity.ts`          |
|           1 |       36 | 94,8% | `src/infrastructure/persistence/tenant-usage.mock.ts`                 |
|           1 |        1 |  0,0% | `src/application/use-cases/verify-credentials.use-case.ts`            |

**Os dois primeiros arquivos concentram 48 das 66.** Cobrir 33 fecha a condição — e o
`chat.gateway.ts` sozinho já passa disso.

### Overall — 105 arquivos com linha descoberta

**Os 16 primeiros somam 519 linhas** — mais que as ~506 necessárias. A lista completa, ordenada por
linhas descobertas:

|   # | descobertas | a cobrir |  cob. | acum. | arquivo                                                                           |
| --: | ----------: | -------: | ----: | ----: | --------------------------------------------------------------------------------- |
|   1 |          83 |       83 |  0.0% |    83 | `src/presentation/chat/chat.gateway.ts`                                           |
|   2 |          49 |       49 |  0.0% |   132 | `src/application/chat/chat-response.usecase.ts`                                   |
|   3 |          43 |       43 |  0.0% |   175 | `src/infrastructure/queue/document-indexing.worker.ts`                            |
|   4 |          42 |       60 | 23.3% |   217 | `src/presentation/admin/customers/customers.controller.ts`                        |
|   5 |          36 |       61 | 38.8% |   253 | `src/domain/plan/plan.entity.ts`                                                  |
|   6 |          30 |       30 |  0.0% |   283 | `src/presentation/chat/guards/ws-jwt.guard.ts`                                    |
|   7 |          29 |       29 |  0.0% |   312 | `src/infrastructure/persistence/prisma-tenant-usage.repository.ts`                |
|   8 |          27 |       27 |  0.0% |   339 | `src/application/chat/chat.service.ts`                                            |
|   9 |          27 |       27 |  0.0% |   366 | `src/presentation/email-templates/email-templates.controller.ts`                  |
|  10 |          25 |       25 |  0.0% |   391 | `src/presentation/documents/documents.controller.ts`                              |
|  11 |          24 |       24 |  0.0% |   415 | `src/infrastructure/text/textract.adapter.ts`                                     |
|  12 |          22 |       22 |  0.0% |   437 | `src/infrastructure/persistence/prisma-document.repository.ts`                    |
|  13 |          21 |       21 |  0.0% |   458 | `src/main.ts`                                                                     |
|  14 |          21 |       21 |  0.0% |   479 | `src/infrastructure/persistence/internal-audit/mock-internal-audit.repository.ts` |
|  15 |          20 |       20 |  0.0% |   499 | `src/infrastructure/llm/bedrock-llm.adapter.ts`                                   |
|  16 |          20 |       20 |  0.0% |   519 | `src/presentation/workspaces/workspace-documents.controller.ts`                   |
|  17 |          19 |       19 |  0.0% |   538 | `src/domain/subscription-cycle/subscription-cycle.entity.ts`                      |
|  18 |          18 |       79 | 65.2% |   556 | `src/infrastructure/storage/s3-upload.service.ts`                                 |
|  19 |          17 |       62 | 71.2% |   573 | `src/infrastructure/vectors/pgvector.repository.ts`                               |
|  20 |          17 |       19 |  7.4% |   590 | `src/application/customer/provision-customer-admin.usecase.ts`                    |
|  21 |          15 |       15 |  0.0% |   605 | `src/infrastructure/llm/azure-llm.adapter.ts`                                     |
|  22 |          15 |       34 | 52.5% |   620 | `src/infrastructure/persistence/prisma-subscription-cycle.repository.ts`          |
|  23 |          14 |       39 | 47.7% |   634 | `src/domain/customer/customer-account.entity.ts`                                  |
|  24 |          14 |       31 | 57.9% |   648 | `src/infrastructure/persistence/prisma-customer-member.repository.ts`             |
|  25 |          14 |       14 |  0.0% |   662 | `src/infrastructure/persistence/prisma-workspace.repository.ts`                   |
|  26 |          14 |       14 |  0.0% |   676 | `src/infrastructure/redis/redis.service.ts`                                       |
|  27 |          14 |       29 | 48.9% |   690 | `src/infrastructure/prisma/user.repository.ts`                                    |
|  28 |          13 |       13 |  0.0% |   703 | `src/presentation/chat/chat.controller.ts`                                        |
|  29 |          13 |       14 |  6.3% |   716 | `src/infrastructure/mailer/ses-mailer.service.ts`                                 |
|  30 |          13 |       13 |  0.0% |   729 | `src/presentation/users/users.controller.ts`                                      |
|  31 |          12 |       12 |  0.0% |   741 | `src/presentation/admin/plans/plans.controller.ts`                                |
|  32 |          12 |       12 |  0.0% |   753 | `src/infrastructure/persistence/prisma-email-scenario.repository.ts`              |
|  33 |          12 |       19 | 36.0% |   765 | `src/infrastructure/persistence/prisma-internal-audit.repository.ts`              |
|  34 |          12 |       12 |  0.0% |   777 | `src/application/use-cases/verify-credentials.use-case.ts`                        |
|  35 |          11 |       11 |  0.0% |   788 | `src/infrastructure/auth/auth-provision.client.ts`                                |
|  36 |          11 |       11 |  0.0% |   799 | `src/infrastructure/persistence/prisma-workspace-member.repository.ts`            |
|  37 |          11 |       11 |  0.0% |   810 | `src/infrastructure/prisma/prisma.service.ts`                                     |
|  38 |          11 |       11 |  0.0% |   821 | `src/application/customer/update-customer.usecase.ts`                             |
|  39 |          10 |       10 |  0.0% |   831 | `src/application/mjv-assignment/disable-internal-member.usecase.ts`               |
|  40 |          10 |       10 |  0.0% |   841 | `src/application/mjv-assignment/enable-internal-member.usecase.ts`                |
|  41 |          10 |       10 |  0.0% |   851 | `src/infrastructure/persistence/dashboard/mock-dashboard.repository.ts`           |
|  42 |          10 |       10 |  0.0% |   861 | `src/infrastructure/persistence/prisma-upload.repository.ts`                      |
|  43 |           9 |       11 | 13.3% |   870 | `src/app.controller.ts`                                                           |
|  44 |           9 |        9 |  0.0% |   879 | `src/infrastructure/persistence/prisma-email-message.repository.ts`               |
|  45 |           9 |        9 |  0.0% |   888 | `src/infrastructure/persistence/prisma-plan.repository.ts`                        |
|  46 |           8 |        8 |  0.0% |   896 | `src/presentation/internal/internal-migrate.controller.ts`                        |
|  47 |           8 |        8 |  0.0% |   904 | `src/infrastructure/llm/llm.factory.ts`                                           |
|  48 |           8 |       35 | 76.5% |   912 | `src/presentation/admin/mjv-assignments/mjv-assignments.controller.ts`            |
|  49 |           8 |        8 |  0.0% |   920 | `src/infrastructure/text/pdf-parse.adapter.ts`                                    |
|  50 |           8 |       19 | 60.6% |   928 | `src/infrastructure/persistence/prisma-customer.repository.ts`                    |
|  51 |           8 |       29 | 68.6% |   936 | `src/infrastructure/persistence/prisma-mjv-member.repository.ts`                  |
|  52 |           8 |        8 |  0.0% |   944 | `src/infrastructure/storage/s3-storage.adapter.ts`                                |
|  53 |           7 |       53 | 81.6% |   951 | `src/application/vectors/__tests__/fakes.ts`                                      |
|  54 |           7 |        7 |  0.0% |   958 | `src/application/use-cases/find-user-by-email.use-case.ts`                        |
|  55 |           7 |        7 |  0.0% |   965 | `src/application/plan/update-plan.usecase.ts`                                     |
|  56 |           7 |       69 | 88.3% |   972 | `src/domain/upload/upload.entity.ts`                                              |
|  57 |           6 |        6 |  0.0% |   978 | `src/presentation/middleware/correlation-id.middleware.ts`                        |
|  58 |           6 |       16 | 65.0% |   984 | `src/domain/internal-audit/internal-audit.entity.ts`                              |
|  59 |           6 |        6 |  0.0% |   990 | `src/presentation/middleware/internal-auth.middleware.ts`                         |
|  60 |           5 |       29 | 70.2% |   995 | `src/presentation/admin/customer-members/customer-members.controller.ts`          |
|  61 |           5 |        5 |  0.0% |  1000 | `src/application/internal-audit/get-internal-audit.usecase.ts`                    |
|  62 |           5 |        5 |  0.0% |  1005 | `src/infrastructure/queue/indexing.module.ts`                                     |
|  63 |           4 |        4 |  0.0% |  1009 | `src/app.module.ts`                                                               |
|  64 |           4 |        4 |  0.0% |  1013 | `src/infrastructure/auth/auth-roles.client.ts`                                    |
|  65 |           4 |        4 |  0.0% |  1017 | `src/infrastructure/storage/document-url.provider.ts`                             |
|  66 |           4 |        4 |  0.0% |  1021 | `src/infrastructure/queue/sfn.adapter.ts`                                         |
|  67 |           4 |        4 |  0.0% |  1025 | `src/infrastructure/queue/sqs-client.provider.ts`                                 |
|  68 |           3 |        3 |  0.0% |  1028 | `src/infrastructure/storage/cloudfront-url.service.ts`                            |
|  69 |           3 |       68 | 89.8% |  1031 | `src/application/customer-member/invite-customer-members.usecase.ts`              |
|  70 |           3 |        3 |  0.0% |  1034 | `src/infrastructure/mailer/mailer.module.ts`                                      |
|  71 |           3 |        3 |  0.0% |  1037 | `src/infrastructure/storage/s3-presigned-url.service.ts`                          |
|  72 |           3 |        3 |  0.0% |  1040 | `src/infrastructure/queue/sfn-client.provider.ts`                                 |
|  73 |           3 |        3 |  0.0% |  1043 | `src/infrastructure/text/textract-client.provider.ts`                             |
|  74 |           3 |       22 | 83.3% |  1046 | `src/application/mjv-assignment/update-mjv-member-role.usecase.ts`                |
|  75 |           2 |        2 |  0.0% |  1048 | `src/application/customer/backfill-tenant-admins.usecase.ts`                      |
|  76 |           2 |       12 | 70.0% |  1050 | `src/config/env.ts`                                                               |
|  77 |           2 |        2 |  0.0% |  1052 | `src/application/dashboard/get-dashboard-overview.usecase.ts`                     |
|  78 |           2 |        2 |  0.0% |  1054 | `src/infrastructure/vectors/pg-pool.provider.ts`                                  |
|  79 |           2 |       18 | 86.7% |  1056 | `src/infrastructure/persistence/prisma-mjv-assignment.repository.ts`              |
|  80 |           2 |        2 |  0.0% |  1058 | `src/application/use-cases/provision-user.use-case.ts`                            |
|  81 |           2 |        2 |  0.0% |  1060 | `src/infrastructure/queue/sqs.adapter.ts`                                         |
|  82 |           2 |       66 | 93.5% |  1062 | `src/infrastructure/persistence/tenant-usage.mock.ts`                             |
|  83 |           2 |        5 | 60.0% |  1064 | `src/domain/errors/upload-errors.ts`                                              |
|  84 |           2 |       30 | 83.3% |  1066 | `src/presentation/uploads/uploads.controller.ts`                                  |
|  85 |           1 |        1 |  0.0% |  1067 | `src/presentation/email-templates/dto/create-scenario.dto.ts`                     |
|  86 |           1 |        3 | 66.7% |  1068 | `src/domain/customer/customer-account.errors.ts`                                  |
|  87 |           1 |        6 | 83.3% |  1069 | `src/domain/customer-member/customer-member.errors.ts`                            |
|  88 |           1 |        2 | 50.0% |  1070 | `src/domain/errors/document-errors.ts`                                            |
|  89 |           1 |       12 | 92.9% |  1071 | `src/presentation/documents/document-events.controller.ts`                        |
|  90 |           1 |       37 | 97.7% |  1072 | `src/domain/document/document.entity.ts`                                          |
|  91 |           1 |        1 |  0.0% |  1073 | `src/presentation/documents/documents.module.ts`                                  |
|  92 |           1 |        8 | 66.7% |  1074 | `src/presentation/admin/internals/internals.controller.ts`                        |
|  93 |           1 |        1 |  0.0% |  1075 | `src/presentation/workspaces/dto/list-documents.dto.ts`                           |
|  94 |           1 |        1 |  0.0% |  1076 | `src/application/ports/llm.port.ts`                                               |
|  95 |           1 |        1 |  0.0% |  1077 | `src/infrastructure/redis/redis.module.ts`                                        |
|  96 |           1 |        1 |  0.0% |  1078 | `src/presentation/workspaces/dto/rename-document.dto.ts`                          |
|  97 |           1 |       10 | 90.0% |  1079 | `src/application/use-cases/resolve-user-feature-flags.ts`                         |
|  98 |           1 |        3 | 66.7% |  1080 | `src/infrastructure/storage/s3-client.provider.ts`                                |
|  99 |           1 |        1 |  0.0% |  1081 | `src/application/ports/step-functions.port.ts`                                    |
| 100 |           1 |       25 | 93.6% |  1082 | `src/infrastructure/text/text-chunker.ts`                                         |
| 101 |           1 |        1 |  0.0% |  1083 | `src/infrastructure/text/text.module.ts`                                          |
| 102 |           1 |        1 |  0.0% |  1084 | `src/presentation/documents/dto/update-document-status.dto.ts`                    |
| 103 |           1 |        1 |  0.0% |  1085 | `src/presentation/email-templates/dto/update-scenario.dto.ts`                     |
| 104 |           1 |        1 |  0.0% |  1086 | `src/presentation/email-templates/dto/upsert-message.dto.ts`                      |
| 105 |           1 |        1 |  0.0% |  1087 | `src/presentation/users/users.module.ts`                                          |

**Leitura importante:** dos 105 arquivos, **70 estão em 0,0%** e sozinhos somam **792 das 1.087
linhas descobertas — 73% do buraco**. Onde eles se concentram:

| descobertas em 0% | pasta                                                  |
| ----------------: | ------------------------------------------------------ |
|               147 | `src/infrastructure/persistence` (repositories Prisma) |
|               126 | `src/presentation/chat` (gateway, guard, controller)   |
|                76 | `src/application/chat`                                 |
|                61 | `src/infrastructure/queue`                             |
|                43 | `src/infrastructure/llm`                               |
|                36 | `src/infrastructure/text`                              |
|                30 | `src/presentation/email-templates`                     |
|                27 | `src/presentation/documents`                           |
|                22 | `src/presentation/workspaces`                          |
|                21 | `src/main.ts`                                          |

São controllers, gateways, guards e repositories Prisma: exatamente o conjunto exercitado por
**integração e e2e**, suítes que hoje não entram no lcov. **Não é ausência de teste — é suíte que não
roda.** É o que sustenta a escolha de destravar as suítes em vez de escrever unitário novo.

---

## As 17 issues abertas (`resolved=false`)

Só **uma** reprova o gate — a MEDIUM.

| Impacto                     | Regra                 | Local                                                                                                                                                                                                                                                                              |     Esforço |
| --------------------------- | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------: |
| **MAINTAINABILITY: MEDIUM** | `typescript:S7785`    | `src/main.ts:51`                                                                                                                                                                                                                                                                   |       5 min |
| MAINTAINABILITY: LOW        | `typescript:S7786`    | `src/infrastructure/vectors/pgvector.repository.ts:86`                                                                                                                                                                                                                             |       2 min |
| MAINTAINABILITY: LOW        | `typescript:S4325` ×6 | `update-tenant-tools.usecase.ts:67`, `complete-upload.usecase.ts:91`, `vectors/__tests__/fakes.ts:109-110`, `index-document.usecase.ts:57`, `document-indexing.worker.ts:84`, `azure-embedding.adapter.ts:41`, `bedrock-embedding.adapter.ts:68`, `openai-embedding.adapter.ts:37` |  1 min cada |
| MAINTAINABILITY: LOW        | `typescript:S1874` ×4 | `internal-migrate.controller.ts:14,33` e `internal.module.ts:3,16` — `BackfillTenantAdminsUseCase` _deprecated_                                                                                                                                                                    | 15 min cada |
| MAINTAINABILITY: INFO       | `typescript:S1135` ×2 | `enable-customer-member.usecase.ts:25`, `config/constants.ts:19` — TODO                                                                                                                                                                                                            |       0 min |

### O `S7785` — _"Prefer top-level await over an async function `bootstrap` call"_

```ts
// src/main.ts:51
void bootstrap();
```

⚠️ **Não é um one-liner.** `apps/api-app/tsconfig.json` estende `@aira/tsconfig/nest.json`, que fixa
`"module": "CommonJS"` — **top-level await não existe em CommonJS**. Satisfazer a regra ao pé da letra
exige migrar o serviço para ESM, o que é desproporcional. Caminhos possíveis, em ordem de custo:

1. Passar `sonar.typescript.tsconfigPath` no scan — a regra pode parar de disparar quando o scanner
   enxerga o `module: CommonJS`. **Hipótese não medida**; é o primeiro teste a fazer, e é grátis.
2. `sonar.issue.ignore.multicriteria` no `sonar-project.properties` versionado, com justificativa.
   ⭐ Lembrar: `multicriteria` é **uma chave só** — declarar de novo desativa a anterior em silêncio.
3. Migrar para ESM — fora de escopo.

---

## Os 4 hotspots (`TO_REVIEW`)

Vereditos já apurados por leitura de código em `apps/api-app/docs/security/SECURITY_HOTSPOTS_API_APP.md`
(commitado em develop). Nenhum é vulnerabilidade real.

| Regra                 | Prob.    | Local                           | Veredito do doc                                                                              | Fecha no código como                    |
| --------------------- | -------- | ------------------------------- | -------------------------------------------------------------------------------------------- | --------------------------------------- |
| `S2077` sql-injection | **HIGH** | `pgvector.repository.ts:88`     | Safe — interpola a constante `VECTOR_IVFFLAT_PROBES = 10`; `SET LOCAL` não aceita bind param | guard `Number.isInteger` explícito      |
| `S5852` ReDoS         | MEDIUM   | `customer-member.entity.ts:116` | Safe — regex de e-mail ancorada, pior caso O(n²) sobre entrada curta                         | reescrever sem quantificadores ambíguos |
| `S2245` PRNG fraco    | MEDIUM   | `s3-upload.service.ts:192`      | Safe — `Math.random()` como jitter de backoff                                                | `crypto.randomInt`                      |
| `S5332` texto claro   | LOW      | `mailer.module.ts:13`           | Acknowledged — SMTP 587 com STARTTLS não obrigatório                                         | `requireTLS: true`                      |

⚠️ **Classificar pelo painel está bloqueado:** `GET /api/hotspots/show` responde
`canChangeStatus: false` para o token do usuário, e `/api/users/current` mostra
`permissions.global = ['provisioning','scan']` — falta _Administer Security Hotspots_. Medido hoje,
não é hipótese herdada.

⭐ **Por isso o caminho é o código:** zerando os 4 hotspots, a métrica `security_hotspots_reviewed`
**deixa de existir** e a condição **some da lista do gate** — comportamento medido em 03/08 no
`apps/web`. O `requireTLS: true` do `S5332` é hardening real, não cosmético.

---

## O CI — por que nada disto chega ao painel sozinho

```
source.buildspec = "apps/api-app/buildspec.yml"   ← o arquivo NÃO existe no repositório
```

| Build                       | Status    | Fase              | Mensagem                                                                         |
| --------------------------- | --------- | ----------------- | -------------------------------------------------------------------------------- |
| 2026-08-04 16:07            | FAILED    | `DOWNLOAD_SOURCE` | `stat .../apps/api-app/buildspec.yml: no such file or directory`                 |
| 2026-08-04 16:06            | FAILED    | `DOWNLOAD_SOURCE` | idem                                                                             |
| 2026-07-29 23:02–23:08 (×4) | FAILED    | `PRE_BUILD`       | `Error while executing command: sonar-scanner …` (tinha `qualitygate.wait=true`) |
| 2026-07-27 16:45            | SUCCEEDED | —                 | último build verde (buildspec inline de 1.043 chars, **sem Sonar**)              |

**O último deploy do api-app é de 27/07.** O inline vigente até 29/07 foi recuperado do registro do
build (não de log) e está em `buildspec.inline-recuperado.yml`. Ele tem os quatro defeitos já
conhecidos dos outros três serviços:

1. `npm install -g sonar-scanner` **sem pin** — a 5.0.0 renomeia o binário e dá `exit 127`;
2. `-Dsonar.qualitygate.wait=true` — com o gate em ERROR, derruba o build (foi a falha de 29/07);
3. **nunca roda a suíte** — nenhum `lcov` é gerado, e era essa a origem do falso `0,0%`;
4. configuração do scanner **toda inline**, sem `sonar-project.properties` versionado.

Também não existe `apps/api-app/sonar-project.properties` em nenhuma branch (`develop`, `homolog`,
`feat/sonarqube_api_app`) — o `.properties` citado no doc do Lucas (com a grafia `sonnar-…`) vive só
na máquina dele.
