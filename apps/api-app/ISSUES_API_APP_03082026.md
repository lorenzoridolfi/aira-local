# Issues SonarQube — API App

> **Projeto:** `Aira-Plataform-Dev-Api-App`
> **Servidor:** https://sonarlab.mjv.com.br
> **Data da análise:** 2026-08-03 (scan completo executado via `sonar-scanner` em Docker, refletindo o código atual do branch `fix/api_app_issues`)
> **Escopo:** `apps/api-app` — issues **não resolvidas** (`resolved=false`)
> **Total:** 89 issues

> ⚠️ **Atenção:** este scan é mais recente que a última análise registrada no dashboard (que mostrava 72 issues e 0 BLOCKER/CRITICAL). A diferença de 17 issues (10 BLOCKER + 7 CRITICAL) não é um artefato do ambiente — são regras estruturais (contagem de asserts em testes, complexidade cognitiva, método vazio) que não dependem de resolução de tipos, e que capturam código **novo** introduzido neste branch (`test/integration/*` e usecases) que ainda não tinha sido escaneado.

## Resumo

### Por severidade

| Severidade | Qtd |
| ---------- | --- |
| BLOCKER    | 10  |
| CRITICAL   | 7   |
| MAJOR      | 24  |
| MINOR      | 46  |
| INFO       | 2   |

### Por tipo

| Tipo          | Qtd |
| ------------- | --- |
| CODE_SMELL    | 88  |
| BUG           | 1   |
| VULNERABILITY | 0   |

### Por regra

| Regra | Qtd | Descrição | Severidade |
| ----- | --- | --------- | ---------- |
| `typescript:S2933` | 12 | Membro nunca reatribuído; marcar como `readonly` | MAJOR |
| `typescript:S7781` | 11 | Preferir `String#replaceAll()` em vez de `String#replace()` | MINOR |
| `typescript:S3863` | 10 | Módulo importado múltiplas vezes | MINOR |
| `typescript:S4325` | 10 | Asserção de tipo desnecessária | MINOR |
| `typescript:S2699` | 10 | Adicionar ao menos um assert ao teste | **BLOCKER** |
| `typescript:S1128` | 6  | Remover import não utilizado | MINOR |
| `typescript:S3776` | 6  | Reduzir a complexidade cognitiva da função | **CRITICAL** |
| `typescript:S6582` | 6  | Preferir optional chaining (`?.`) | MAJOR |
| `typescript:S1874` | 4  | Uso de API depreciada | MINOR |
| `typescript:S3358` | 4  | Extrair ternário aninhado para statement independente | MAJOR |
| `typescript:S7735` | 2  | Condição negada desnecessária | MINOR |
| `typescript:S1135` | 2  | Concluir tarefa associada ao comentário `TODO` | INFO |
| `typescript:S7785` | 1  | Preferir top-level `await` | MAJOR |
| `typescript:S5850` | 1  | Agrupar partes da regex para deixar a precedência explícita (**BUG**) | MAJOR |
| `typescript:S1186` | 1  | Método vazio inesperado | **CRITICAL** |
| `typescript:S7772` | 1  | Preferir `node:events` em vez de `events` | MINOR |
| `typescript:S6551` | 1  | Objeto usará stringificação padrão (`[object Object]`) | MINOR |
| `typescript:S7719` | 1  | Chamada `.getTime()` desnecessária | MINOR |

---

## 🔴 BLOCKER (10) — `test/integration/**` sem asserts

Regra `typescript:S2699` — Sonar entende que o teste "passa" sem validar nada.

| Arquivo | Linha |
| ------- | ----- |
| `test/integration/admin/customers-audit.spec.ts` | 31 |
| `test/integration/admin/feature-flags.spec.ts` | 111 |
| `test/integration/admin/feature-flags.spec.ts` | 119 |
| `test/integration/admin/feature-flags.spec.ts` | 128 |
| `test/integration/admin/feature-flags.spec.ts` | 154 |
| `test/integration/admin/feature-flags.spec.ts` | 162 |
| `test/integration/admin/internal-members.spec.ts` | 82 |
| `test/integration/admin/internal-members.spec.ts` | 92 |
| `test/integration/admin/tenant-tools-cascade.spec.ts` | 188 |
| `test/integration/users/internal-users.spec.ts` | 161 |

## 🟠 CRITICAL (7)

| Arquivo | Linha | Regra | Mensagem |
| ------- | ----- | ----- | -------- |
| `src/application/customer-member/invite-customer-members.usecase.ts` | 58 | S3776 | Reduzir complexidade cognitiva de 21 para 15 |
| `src/application/customer/update-tenant-tools.usecase.ts` | 39 | S3776 | Reduzir complexidade cognitiva de 18 para 15 |
| `src/domain/plan/plan.entity.ts` | 62 | S3776 | Reduzir complexidade cognitiva de 25 para 15 |
| `src/infrastructure/persistence/tenant-usage.mock.ts` | 84 | S3776 | Reduzir complexidade cognitiva de 22 para 15 |
| `src/infrastructure/queue/noop-indexing-signal.ts` | 6 | S1186 | Método `notifyWork` vazio inesperado |
| `src/infrastructure/text/textract.adapter.ts` | 30 | S3776 | Reduzir complexidade cognitiva de 16 para 15 |
| `src/presentation/chat/chat.gateway.ts` | 93 | S3776 | Reduzir complexidade cognitiva de 16 para 15 |

---

## Listagem detalhada — MAJOR / MINOR / INFO

### `src/application`

#### `customer-member/invite-customer-members.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 5   | S1128 | MINOR | Remover import não utilizado de `MemberEmailInvalidError` |
| 118 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 119 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 120 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 121 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 206 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 207 | S7781 | MINOR | Preferir `String#replaceAll()` |
| 208 | S7781 | MINOR | Preferir `String#replaceAll()` |

#### `customer-member/enable-customer-member.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 25 | S1135 | INFO | Concluir a tarefa associada ao comentário `TODO` |

#### `customer/get-customer-overview.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 8 | S1128 | MINOR | Remover import não utilizado de `TenantUsageRowProps` |

#### `customer/update-tenant-tools.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 53 | S4325 | MINOR | Asserção de tipo desnecessária |

#### `email-template/*.usecase.ts` — optional chaining (S6582, MAJOR)

| Arquivo | Linha | Mensagem |
| ------- | ----- | -------- |
| `delete-scenario.usecase.ts` | 21 | Preferir optional chaining |
| `get-message.usecase.ts`     | 39 | Preferir optional chaining |
| `reset-message.usecase.ts`   | 25 | Preferir optional chaining |
| `update-scenario.usecase.ts` | 22 | Preferir optional chaining |
| `upsert-message.usecase.ts`  | 34 | Preferir optional chaining |

#### `mjv-assignment/list-mjv-members.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 29 | S3358 | MAJOR | Extrair ternário aninhado para statement independente |

#### `upload/complete-upload.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 1  | S1128 | MINOR | Remover import não utilizado de `Optional` |
| 87 | S4325 | MINOR | Asserção de tipo desnecessária |

#### `use-cases/verify-credentials.use-case.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 47 | S6582 | MAJOR | Preferir optional chaining |

#### `vectors/`

| Arquivo | Linha | Regra | Sev. | Mensagem |
| ------- | ----- | ----- | ---- | -------- |
| `__tests__/fakes.ts`        | 109 | S4325 | MINOR | Asserção de tipo desnecessária |
| `__tests__/fakes.ts`        | 110 | S4325 | MINOR | Asserção de tipo desnecessária |
| `index-document.usecase.ts` | 57  | S4325 | MINOR | Asserção de tipo desnecessária |

#### `workspace-member/add-member.usecase.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 3 | S3863 | MINOR | `../../domain/workspace-member` importado múltiplas vezes |
| 7 | S3863 | MINOR | `../../domain/workspace-member` importado múltiplas vezes |

### `src/config`

#### `constants.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 19 | S1135 | INFO | Concluir a tarefa associada ao comentário `TODO` |

### `src/domain`

#### Membros que devem ser `readonly` (S2933, MAJOR)

| Arquivo | Linha | Membro |
| ------- | ----- | ------ |
| `customer-member/customer-member.entity.ts` | 22 | `props: CustomerMemberProps` |
| `customer/customer-account.entity.ts`       | 44 | `props: CustomerAccountProps` |
| `document/document.entity.ts`               | 23 | `props: DocumentProps` |
| `email-template/email-message.entity.ts`    | 14 | `props: EmailMessageProps` |
| `email-template/email-scenario.entity.ts`   | 24 | `props: EmailScenarioProps` |
| `internal-audit/internal-audit.entity.ts`   | 16 | `props: InternalAuditProps` |
| `mjv-assignment/mjv-assignment.entity.ts`   | 13 | `props: MjvAssignmentProps` |
| `plan/plan.entity.ts`                       | 19 | `props: PlanProps` |
| `subscription-cycle/subscription-cycle.entity.ts` | 20 | `props: SubscriptionCycleProps` |
| `upload/upload.entity.ts`                   | 42 | `props: UploadProps` |
| `workspace-member/workspace-member.entity.ts` | 21 | `props: WorkspaceMemberProps` |
| `workspace/workspace.entity.ts`             | 18 | `props: WorkspaceProps` |

#### `customer/customer-account.entity.ts` — outras

| Linha | Regra | Sev. | Tipo | Mensagem |
| ----- | ----- | ---- | ---- | -------- |
| 140 | S7781 | MINOR | CODE_SMELL | Preferir `String#replaceAll()` |
| 141 | S7781 | MINOR | CODE_SMELL | Preferir `String#replaceAll()` |
| 142 | S7781 | MINOR | CODE_SMELL | Preferir `String#replaceAll()` |
| 142 | S5850 | MAJOR | **BUG** | Agrupar partes da regex para deixar a precedência do operador explícita |

#### `email-template/email-scenario.entity.ts` — imports duplicados

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 1 | S3863 | MINOR | `../errors` importado múltiplas vezes |
| 2 | S3863 | MINOR | `../errors` importado múltiplas vezes |

#### `plan/plan.entity.ts` — complexidade cognitiva

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 62 | S3776 | **CRITICAL** | Reduzir complexidade cognitiva de 25 para 15 |

#### `upload/upload.entity.ts` — outras

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 191 | S7781 | MINOR | Preferir `String#replaceAll()` |

#### `upload/upload.repository.ts` — imports duplicados

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 1 | S3863 | MINOR | `./upload.entity` importado múltiplas vezes |
| 2 | S3863 | MINOR | `./upload.entity` importado múltiplas vezes |

### `src/infrastructure`

#### `events/document-event-bus.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 2 | S7772 | MINOR | Preferir `node:events` em vez de `events` |

#### `llm/azure-llm.adapter.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 28 | S4325 | MINOR | Asserção de tipo desnecessária |

#### `persistence/` — ternários aninhados (S3358, MAJOR)

| Arquivo | Linha | Mensagem |
| ------- | ----- | -------- |
| `prisma-customer-member.repository.ts` | 100 | Extrair ternário aninhado |
| `prisma-customer.repository.ts`        | 101 | Extrair ternário aninhado |
| `prisma-customer.repository.ts`        | 107 | Extrair ternário aninhado |

#### `persistence/` — outras

| Arquivo | Linha | Regra | Sev. | Mensagem |
| ------- | ----- | ----- | ---- | -------- |
| `prisma-email-scenario.repository.ts` | 5  | S1128 | MINOR | Remover import não utilizado de `EmailScenarioProps` |
| `prisma-tenant-usage.repository.ts`   | 8  | S3863 | MINOR | `../../domain/tenant-usage` importado múltiplas vezes |
| `prisma-tenant-usage.repository.ts`   | 12 | S3863 | MINOR | `../../domain/tenant-usage` importado múltiplas vezes |
| `tenant-usage.mock.ts`                | 79 | S7719 | MINOR | Chamada `.getTime()` desnecessária |
| `tenant-usage.mock.ts`                | 84 | S3776 | **CRITICAL** | Reduzir complexidade cognitiva de 22 para 15 |
| `tenant-usage.query.ts`               | 59 | S7735 | MINOR | Condição negada desnecessária |
| `tenant-usage.query.ts`               | 67 | S7735 | MINOR | Condição negada desnecessária |

#### `queue/document-indexing.worker.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 84 | S4325 | MINOR | Asserção de tipo desnecessária (o receptor aceita o tipo original) |

#### `queue/noop-indexing-signal.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 6 | S1186 | **CRITICAL** | Método `notifyWork` vazio inesperado |

#### `storage/s3-upload.service.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 306 | S6551 | MINOR | `err` usará a stringificação padrão do `Object` (`[object Object]`) |

#### `text/textract.adapter.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 4  | S1128 | MINOR | Remover import não utilizado de `DetectDocumentTextCommand` |
| 30 | S3776 | **CRITICAL** | Reduzir complexidade cognitiva de 16 para 15 |

#### `vectors/` — asserções desnecessárias (S4325, MINOR)

| Arquivo | Linha | Mensagem |
| ------- | ----- | -------- |
| `azure-embedding.adapter.ts`   | 41 | Asserção de tipo desnecessária |
| `bedrock-embedding.adapter.ts` | 68 | Asserção de tipo desnecessária |
| `openai-embedding.adapter.ts`  | 37 | Asserção de tipo desnecessária |

### `src/main.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 51 | S7785 | MAJOR | Preferir top-level `await` em vez de chamar a função async `bootstrap` |

### `src/presentation`

#### `chat/chat.gateway.ts`

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 1  | S1128 | MINOR | Remover import não utilizado de `UseGuards` |
| 93 | S3776 | **CRITICAL** | Reduzir complexidade cognitiva de 16 para 15 |

#### `internal/` — API depreciada (S1874, MINOR)

| Arquivo | Linha | Mensagem |
| ------- | ----- | -------- |
| `internal-migrate.controller.ts` | 14 | `BackfillTenantAdminsUseCase` está depreciado |
| `internal-migrate.controller.ts` | 33 | `BackfillTenantAdminsUseCase` está depreciado |
| `internal.module.ts`             | 3  | `BackfillTenantAdminsUseCase` está depreciado |
| `internal.module.ts`             | 16 | `BackfillTenantAdminsUseCase` está depreciado |

#### `users/users.controller.ts` — imports duplicados

| Linha | Regra | Sev. | Mensagem |
| ----- | ----- | ---- | -------- |
| 7  | S3863 | MINOR | `../../application/use-cases/verify-credentials.use-case` importado múltiplas vezes |
| 11 | S3863 | MINOR | `../../application/use-cases/verify-credentials.use-case` importado múltiplas vezes |

---

## Como reexecutar a análise

```bash
cd apps/api-app

# Opção 1: sonar-scanner CLI (se instalado localmente)
sonar-scanner -Dproject.settings=sonnar-project.properties

# Opção 2: via Docker (usado nesta análise)
docker run --rm -v "$(pwd):/usr/src" -w /usr/src sonarsource/sonar-scanner-cli \
  -Dsonar.projectBaseDir=/usr/src \
  -Dsonar.projectKey=Aira-Plataform-Dev-Api-App \
  -Dsonar.projectName="Aira Platform Dev - API App" \
  -Dsonar.projectVersion=0.0.0 \
  -Dsonar.host.url=https://sonarlab.mjv.com.br \
  -Dsonar.token=<token> \
  -Dsonar.sources=src \
  -Dsonar.tests=test \
  -Dsonar.inclusions="src/**/*.ts" \
  -Dsonar.exclusions="src/**/*.spec.ts,src/**/*.test.ts,src/**/*.e2e-spec.ts,dist/**,node_modules/**,prisma/**" \
  -Dsonar.typescript.tsconfigPath=tsconfig.json \
  -Dsonar.sourceEncoding=UTF-8
```

> Nota: o container Docker não tem acesso ao `node_modules` do monorepo (workspace `@aira/tsconfig`), o que gera o warning "tsconfig not found — falling back to empty configuration" para 27 arquivos. Isso não afetou as issues acima (todas correspondem a regras estruturais/sintáticas), mas para uma análise 100% equivalente à do CI, prefira rodar `sonar-scanner` a partir da raiz do monorepo com `node_modules` instalado, ou usar o pipeline oficial.
