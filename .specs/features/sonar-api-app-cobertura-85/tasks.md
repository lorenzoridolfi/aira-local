# Tasks — cobertura unitária do api-app a 85%

Base: `origin/develop` @ `57dfb0f4`. Branch de trabalho: `test/api-app-cobertura-unitaria-85`.
Medição: `pnpm --filter api-app test:coverage:unit` + `scripts/dev/sonar-lcov-coverage.mjs`.

**Baseline: 3.000 / 3.941 unidades = 76,12%. Alvo 86,00% = 3.389 cobertas (+389).**

Legenda de status: `[ ]` pendente · `[~]` em andamento · `[x]` concluída · `[-]` dispensada

---

## T0 — Ferramenta de medição (pré-requisito)

- **[x] T0.1** — **Dispensada: a ferramenta já existe e está versionada.**
  `scripts/dev/lcov-floor-check.mjs` já aplica a fórmula do Sonar
  `(linhas + condições cobertas)/(linhas + condições)` — o cabeçalho dele diz isso
  explicitamente e o resultado bate na casa decimal com a medição independente feita aqui:

  ```
  $ node scripts/dev/lcov-floor-check.mjs --lcov=apps/api-app/coverage/lcov.info --piso=75
  [lcov-floor-check] cobertura 76.1% (3000/3941 unidades em 309 arquivos) — acima do piso de 75%.
  ```

  Escrever um segundo script seria duplicar o que o buildspec já roda. **O comando de
  medição desta spec passa a ser esse**, com `--piso=86 --strict` no fechamento (o
  `--strict` faz sair 1 abaixo do piso, e é para uso local).

  Único vão: o floor-check não imprime ranking por arquivo. Isso é insumo de
  planejamento, não de aceite — fica num script de rascunho fora do repo.

---

## Onda A — Controllers de `src/presentation` (~197 unidades)

Padrão: `Test.createTestingModule({ controllers: [X], providers: [use cases mockados] })`
e chamada **direta** ao método do controller. Sem `supertest`, sem app HTTP.
Referência viva: `src/presentation/admin/customers/__tests__/customers.controller.spec.ts`.

| # | Arquivo alvo | Unid. desc. | Spec | Ação |
| --- | --- | ---: | --- | --- |
| **[ ] A1** | `presentation/email-templates/email-templates.controller.ts` | 47 | não existe | criar `__tests__/email-templates.controller.spec.ts` |
| **[ ] A2** | `presentation/workspaces/workspace-documents.controller.ts` | 32 | não existe | criar `__tests__/workspace-documents.controller.spec.ts` |
| **[ ] A3** | `presentation/users/users.controller.ts` | 29 | não existe | criar `__tests__/users.controller.spec.ts` |
| **[ ] A4** | `presentation/admin/plans/plans.controller.ts` | 20 | existe, **só testa o `RolesGuard`** — nenhum método do controller é chamado | ampliar o spec existente com os handlers |
| **[ ] A5** | `presentation/chat/chat.controller.ts` | 15 | não existe | criar `__tests__/chat.controller.spec.ts` |
| **[ ] A6** | `presentation/internal/internal-migrate.controller.ts` | 12 | não existe | criar `__tests__/internal-migrate.controller.spec.ts` |
| **[ ] A7** | `app.controller.ts` | 12 | `src/app.controller.spec.ts` existe (14% do arquivo) | ampliar |
| **[ ] A8** | `presentation/admin/customer-members/customer-members.controller.ts` (14) + `admin/mjv-assignments/mjv-assignments.controller.ts` (12) + `admin/internals/internals.controller.ts` (4) | 30 | existem, parciais | fechar os ramos que faltam |

**Gate da onda A:** `test:coverage:unit` verde + medição. Esperado ≥ 80%.

---

## Onda B — Repositórios (~247 unidades)

Padrão: `PrismaService` como objeto literal com os métodos usados (`vi.fn()`), cast
`as unknown as PrismaService`, `new Repo(prisma)`. Referência viva:
`src/infrastructure/persistence/__tests__/prisma-customer.repository.spec.ts`.

O valor destes testes não é "cobrir o Prisma" — é travar o **mapeamento row → entidade** e
o **shape do `where`/`data`**, que é onde regressão de repositório realmente acontece.

| # | Arquivo alvo | Unid. desc. | Spec | Ação |
| --- | --- | ---: | --- | --- |
| **[ ] B1** | `persistence/prisma-document.repository.ts` | 29 | não existe | criar |
| **[ ] B2** | `persistence/prisma-customer-member.repository.ts` | 24 | existe (52%) | ampliar |
| **[ ] B3** | `persistence/internal-audit/mock-internal-audit.repository.ts` | 23 | não existe | criar |
| **[ ] B4** | `prisma/user.repository.ts` | 23 | existe (48%) | ampliar |
| **[ ] B5** | `persistence/prisma-subscription-cycle.repository.ts` | 18 | existe (54%) | ampliar |
| **[ ] B6** | `persistence/prisma-workspace.repository.ts` | 16 | não existe | criar |
| **[ ] B7** | `persistence/prisma-email-scenario.repository.ts` (14) + `prisma-email-message.repository.ts` (11) | 25 | não existem | criar os dois |
| **[ ] B8** | `persistence/prisma-internal-audit.repository.ts` | 14 | parcial (`__tests__/prisma-internal-audit.findByActors.spec.ts` cobre só um método) | ampliar |
| **[ ] B9** | `persistence/prisma-mjv-member.repository.ts` (14) + `prisma-mjv-assignment.repository.ts` (4) | 18 | existem | fechar ramos |
| **[ ] B10** | `persistence/prisma-workspace-member.repository.ts` (13) + `prisma-upload.repository.ts` (12) + `prisma-plan.repository.ts` (11) + `prisma-customer.repository.ts` (11) | 47 | 1 de 4 existe | criar 3, ampliar 1 |
| **[ ] B11** | `persistence/dashboard/mock-dashboard.repository.ts` | 10 | não existe | criar |

**Gate da onda B:** medição. Esperado ≥ 85%. **Se cruzar 86% aqui, C e D viram estoque.**

---

## Onda C — Use cases de `src/application` (~116 unidades)

Padrão: portas fake (já há fakes em `application/*/__tests__/`), instanciação direta,
asserção sobre retorno **e** sobre o argumento com que a porta foi chamada.

| # | Arquivo alvo | Unid. desc. | Ação |
| --- | --- | ---: | --- |
| **[ ] C1** | `customer/provision-customer-admin.usecase.ts` | 24 | criar |
| **[ ] C2** | `use-cases/verify-credentials.use-case.ts` (18) + `use-cases/find-user-by-email.use-case.ts` (9) | 27 | criar |
| **[ ] C3** | `customer/update-customer.usecase.ts` | 14 | criar |
| **[ ] C4** | `mjv-assignment/disable-internal-member.usecase.ts` (13) + `enable-internal-member.usecase.ts` (13) | 26 | criar |
| **[ ] C5** | `plan/update-plan.usecase.ts` (9) + `internal-audit/get-internal-audit.usecase.ts` (6) + resto de `customer-member/invite-customer-members.usecase.ts` (10) | 25 | criar/ampliar |

---

## Onda D — Infraestrutura pontual (~172 unidades) — estoque

Só executada se A+B+C não fecharem 86%.

| # | Arquivo alvo | Unid. desc. |
| --- | --- | ---: |
| **[ ] D1** | `infrastructure/redis/redis.service.ts` | 20 |
| **[ ] D2** | `infrastructure/vectors/pgvector.repository.ts` (21) + `storage/s3-upload.service.ts` (18) | 39 |
| **[ ] D3** | `infrastructure/auth/auth-provision.client.ts` (15) + `auth-roles.client.ts` (6) | 21 |
| **[ ] D4** | `infrastructure/mailer/ses-mailer.service.ts` (15) + `prisma/prisma.service.ts` (15) | 30 |
| **[ ] D5** | `presentation/middleware/correlation-id.middleware.ts` (10) + `internal-auth.middleware.ts` (10) | 20 |
| **[ ] D6** | `infrastructure/storage/*` (s3-storage.adapter 10, document-url.provider 6, cloudfront-url 3, s3-presigned-url 3) + `queue/*` (sfn.adapter 6, sfn-client.provider 3, sqs-client.provider 3) + `text/pdf-parse.adapter.ts` (8) | 42 |

---

## T9 — Estabilizar `uploads.controller.spec.ts` (R2.2)

- **[x] T9.1** — O arquivo tem 11 testes; **4 passam e 7 estouram 30 s** na execução
  completa, e passam em 2,7 s isolados. Os 7 são os que fazem HTTP por `supertest` contra
  um `INestApplication` real. Converter esses 7 para chamada direta ao método do
  controller (o padrão do resto da suíte), preservando o que cada um afirma — incluindo o
  404 de upload de outro tenant, que é asserção de isolamento entre tenants e **não pode
  se perder na conversão**.
  **Done when:** 5 execuções seguidas da suíte completa sem falha nesse arquivo, e
  `uploads.controller.ts` ≥ 90% no relatório.
  ⚠️ Se a conversão retirar a única prova de que o `DomainExceptionFilter` traduz o erro
  de domínio em 404 HTTP, essa prova tem de ficar num teste unitário do próprio filtro —
  não pode sumir.

---

## T10 — Fechamento

- **[x] T10.1** — Medição final: `test:coverage:unit` **exit 0** (148 arq / 1.294 testes) e
  `lcov-floor-check --piso=86 --strict` **exit 0** em **86,63%** (3.414/3.941).
- **[x] T10.2** — `typecheck` **157** erros (base 158) · `lint` **92** erros / 197 warnings
  (idêntico à base). ⚠️ Os specs novos chegaram a levar o `tsc` a **211** sem nenhum teste
  falhar — corrigido no commit `31f83563`. Ver a seção de armadilhas abaixo.
- **[x] T10.3** — A7 e A8 verificados: `git diff origin/develop` do `.properties` e das
  duas configs de vitest está **vazio**, e a lista de arquivos alterados **não contém
  nenhum arquivo de produção** — são 21 specs e os 2 documentos desta spec.
- **[x] T10.4** — Tabela de mutação preenchida.
- **[x] T10.5** — **MR !353 ABERTA** → `develop`, branch `test/api-app-cobertura-unitaria-85`.
  https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/353
  Corpo em `mr-body.md`, com a advertência de que **o painel só muda quando chegar a
  `homolog`** — merge em `develop` não move o gate.
  ⚠️ O `glab` autentica como `group_2118_bot_...`: a MR aparece no nome do bot, não no seu.

---

## Registro de mutação (A9)

Cada linha é uma edição real no código de produção, execução da suíte, e restauração
(`git checkout --` conferido com `git diff --stat` vazio). Nenhuma mutação sobrou.

| Task | Linha de produção quebrada | Teste que ficou vermelho | ✓ |
| --- | --- | --- | --- |
| A1 | `email-templates.controller.ts` — removida a guarda `if (!locale) throw` do `get` | "exige o query param locale" | ✅ |
| A2 | `workspace-documents.controller.ts` — removido `this.requireTenantId(tenantId)` do `retry` | "exige x-tenant-id" (header vazio **e** ausente) | ✅ |
| A3 | `users.controller.ts` — `password` normalizado virou cast cru | "rejeita password não-string: objeto não vira credencial" | ✅ |
| A4 | `plans.controller.ts` — `updatePlan.execute({ ...parsed.data })` sem o `id` | 3 testes de `update` | ✅ |
| A5 | `chat.controller.ts` — `createSession` lendo `req.body.name` cru | "IGNORA corpo inválido em vez de lançar" | ✅ |
| A6 | `internal-migrate.controller.ts` — guard reduzido a `if (!token)` | "nega token errado" + "nega prefixo do token válido" | ✅ |
| A7 | `app.controller.ts` — `catch {}` no lugar de `catch { db = 'down' }` | 3 testes de `/health/ready` | ✅ |
| B1 | `prisma-document.repository.ts` — `where` do `findById` sem `deletedAt: null` | "filtra por deletedAt null" | ✅ |
| B6 | `prisma-workspace.repository.ts` — `where` sem `tenantId` | "filtra por id E tenant" | ✅ |
| B10a | `prisma-workspace-member.repository.ts` — `remove` sem `tenantId` | "apaga restrito a workspace, usuário e tenant" | ✅ |
| B10b | `prisma-plan.repository.ts` — `id` acrescentado ao bloco `update` do upsert | "o bloco update NÃO carrega o id" | ✅ |
| B10c | `prisma-upload.repository.ts` — `fileSize` gravado sem `BigInt()` | "converte fileSize para BigInt" | ✅ |
| B7a | `prisma-email-scenario.repository.ts` — `findAll` sem o filtro de apagados | "esconde cenários apagados" | ✅ |
| B7b | `prisma-email-message.repository.ts` — `updatedAt` escrito à mão no `update` | "não grava o updatedAt à mão" + "o bloco update NÃO reescreve cenário nem idioma" | ✅ |
| B3 | `mock-internal-audit.repository.ts` — removido o filtro `actorRole.startsWith('mjv-')` | "devolve APENAS atores internos" + "exclui o evento de ator desconhecido" | ✅ |
| B11 | `mock-dashboard.repository.ts` — removido o `forecast` do mês de fronteira | "tem exatamente um mês de fronteira com actual E forecast" | ✅ |
| T9 | `uploads.controller.ts` — `@HttpCode(204)` do `abort` virou 200 | "abort responde 204" | ✅ |
| C1 | `provision-customer-admin.usecase.ts` — `if (isNew && !skipEmail)` → `if (!skipEmail)` | "NÃO envia e-mail quando o usuário já existia" | ✅ |
| C2 | `verify-credentials.use-case.ts` — guarda de status/hash reduzida a `!user?.passwordHash` | "usuário inativo → valid false" + "as quatro falhas são INDISTINGUÍVEIS" | ✅ |
| D1 | `redis.service.ts` — `if (val === 1 && ttlSeconds)` → `if (ttlSeconds)` | "NÃO renova o TTL nos incrementos seguintes" | ✅ |
| D4 | `prisma.service.ts` — guarda de formato de UUID neutralizada | os 8 testes de formato de `withTenant` | ✅ |

---

## Registro de medição

Todas as medições com `env -u DATABASE_URL`, `pnpm --filter api-app test:coverage:unit`,
e `node scripts/dev/lcov-floor-check.mjs --lcov=apps/api-app/coverage/lcov.info`.

| Momento | Cobertas / Total | `coverage` | Arq / testes | Exit |
| --- | ---: | ---: | ---: | --- |
| Base (`57dfb0f4`) | 3.000 / 3.941 | **76,12%** | 129 / 964 | 1 (7 timeouts) |
| Fim da onda A | 3.186 / 3.941 | **80,84%** | 135 / 1.070 | 0 |
| Onda B — 7 repositórios Prisma | 3.292 / 3.941 | **83,53%** | 142 / 1.183 | 0 |
| Onda B — mocks + T9 | 3.333 / 3.941 | **84,57%** | 144 / 1.221 | 0 |
| Onda C — use cases | 3.385 / 3.941 | **85,90%** | 146 / 1.260 | 0 |
| **Final (onda D parcial)** | **3.414 / 3.941** | **86,63%** | **148 / 1.294** | **0** |

**Ganho: +414 unidades cobertas, +10,51 pontos, +330 testes.**
Folga sobre os 85% pedidos: **64 unidades**.

Ondas D2, D3, D5 e D6 não foram executadas — viraram estoque documentado (~155 unidades,
o que levaria a ~90%).

---

## Armadilhas encontradas na execução

1. **`vi.fn().mock.calls[0][0]` estoura o `tsc` sob `noUncheckedIndexedAccess`** e nenhum
   teste falha por isso. 49 ocorrências em 7 arquivos levaram o baseline de 158 para 211.
   A forma correta é `.mock.calls[0]![0]`. Confirma o aviso de R3 — **rodar `tsc` depois
   de escrever teste é obrigatório**; a suíte verde não denuncia.
2. **Os enums de status do domínio são MAIÚSCULOS** (`UploadStatus.COMPLETED = 'COMPLETED'`,
   `DocumentIndexingStatus.INDEXED = 'INDEXED'`). Fixture com `'completed'` passa no
   `vitest` só quando a asserção também está errada, e quebra no `tsc`.
3. **`FeatureFlag` é `{ name, enable }`, não string.** Fixture com `['personas']` produz
   `{ undefined: undefined }` no mapa efetivo — o teste falha com uma mensagem que não
   aponta para a causa.
4. **`findLastIndex` é ES2023** e `@aira/tsconfig/nest.json` fixa `lib: ES2022`.
5. **zsh não faz word-splitting**: `for f in $FILES` não itera: usar `${=FILES}`.
6. **O `lcov-floor-check.mjs` já existia e já calcula a fórmula do Sonar** — bateu na casa
   decimal com uma implementação independente. Procurar antes de escrever poupou um script.
