# Tasks — gate do Sonar do `api-app`

**Spec:** [`spec.md`](./spec.md) · **Design:** [`design.md`](./design.md) · **Inventário:** [`inventario.md`](./inventario.md)
**Status:** ⭐ **As 4 condições fecham localmente** — T1–T17 + T3b concluídas; resta a T18 (verificação no CI)
**Worktree:** `/Users/user/Projetos/Aira/Plataform-sonar-api-app` · **Branch:** `fix/sonar-api-app-gate`

**Comandos de gate** (de `.specs/codebase/TESTING.md`):

| Nível | Comando                                                     |
| ----- | ----------------------------------------------------------- |
| quick | `cd apps/api-app && pnpm test`                              |
| full  | `cd apps/api-app && pnpm test:integration && pnpm test:e2e` |
| build | `pnpm test && pnpm typecheck && pnpm lint`                  |

**Baseline a preservar** (medido em `origin/develop@7b1e2e0b`): unit **709 testes verdes / 117
arquivos / 62,39% de linhas**. Nenhuma tarefa pode reduzir esse número de testes.

### ⚠️ O gate `build` já está VERMELHO em `develop` — medido, não suposto

`pnpm typecheck` e `pnpm lint` do `api-app` **não passam** no ponto de partida, e nenhum critério
desta spec pode exigir que passem sem antes pagar essa dívida:

| Comando          | Baseline em `origin/develop@7b1e2e0b`                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `pnpm test`      | ✅ 117 arquivos / 709 testes                                                                                               |
| `pnpm typecheck` | 🔴 **164 erros** — `Cannot find namespace 'vi'` em 41 specs (`vi.Mocked<T>` é resíduo textual da migração `jest.` → `vi.`) |
| `pnpm lint`      | 🔴 **92 erros / 197 avisos**                                                                                               |

**Critério real adotado nas tarefas:** o baseline **não pode piorar**. Cada tarefa mede
`typecheck`/`lint` antes e depois e compara a contagem — foi assim que se provou que o helper da T2
não acrescenta nenhum erro (289 problemas de lint antes e depois, 164 erros de tsc antes e depois).
Zerar os 164 + 92 é dívida registrada, **fora do escopo** desta spec: o Sonar não roda `tsc` nem
`eslint`, então isso não move nenhuma das 4 condições.

---

## Progresso

| Task | Status | Commit     | Resultado medido                                                                             |
| ---- | ------ | ---------- | -------------------------------------------------------------------------------------------- |
| T1   | ✅     | `975f9a99` | `--frozen-lockfile` passa; web verificado (212 arquivos / 2086 testes / exit 0)              |
| T2   | ✅     | `3077f8b7` | helper provado num spec e2e: 3/3, incluindo o 401 pelo motivo certo                          |
| T3   | ✅     | `fdc96edf` | zero falhas de Prisma; integração vai a 42 falhas (401 + pgvector), 11 passam                |
| T3b  | ✅     | `19ccf0d1` | dimensão 1024 → 1536: spec de pgvector 10/10                                                 |
| T4   | ✅     | `c33213cb` | **integração 9 arquivos / 53 testes, 0 falha, 0 skip**                                       |
| T5   | ✅     | `a1dfa376` | **e2e 9 arquivos / 56 testes, 0 falha** (+1 teste novo, validado por mutação)                |
| T6   | ✅     | `aaff2832` | **agregado 135 arquivos / 818 testes, 0 falha**; composto 59,3% → **67,06%**                 |
| T7   | ⚠️     | `796e84ff` | `requireTLS` já estava em develop e **não fecha** o S5332 — medido; vai por supressão na T13 |
| T8   | ✅     | `796e84ff` | `randomInt` no jitter: S2245 **parou de disparar**                                           |
| T9   | ✅     | `796e84ff` | `set_config` no lugar do `SET LOCAL` interpolado: S2077 **parou de disparar**                |
| T10  | ✅     | `796e84ff` | split determinístico: S5852 **parou**; 0 divergências em 60.037 entradas                     |
| T13  | ✅     | `20dcfddd` | `.properties` versionado — **fecha 3 das 4 condições sozinho** (medido no probe)             |
| T14  | ✅     | `20dcfddd` | `buildspec.yml` versionado; Postgres pgvector + `migrate deploy` explícito antes das suítes  |
| T15  | ✅     | `20dcfddd` | guarda com alvo `api-app`: **11/11** no novo, **44/44** nos quatro, 18/18 no self-test       |
| T17  | ✅     | `20dcfddd` | `tsconfigPath` **não** faz o S7785 parar (medido) → supressão dirigida `e2`                  |
| T11  | ✅     | `9a2cae15` | `chat.gateway` 4,4%→93,9% e, de carona, `ws-jwt.guard` 0%→89,1%                              |
| T12  | ✅     | `a1625ba1` | `plan.entity` 36,8%→96,8%                                                                    |
| T16  | ✅     | vários     | ⭐ **composto 67,06% → 80,42%**; scanner confirma `coverage = 80.1`                          |
| T18  | ⬜     | —          | pendente: exige análise publicada **pelo CI** (com `revision`)                               |

### ⭐ A onda de cobertura, arquivo a arquivo

| Arquivo                                                        | Antes | Depois | Commit                 |
| -------------------------------------------------------------- | ----: | -----: | ---------------------- |
| `presentation/chat/chat.gateway.ts`                            |  4,4% |  93,9% | `9a2cae15`             |
| `presentation/chat/guards/ws-jwt.guard.ts`                     |  0,0% |  89,1% | `9a2cae15` (de carona) |
| `domain/plan/plan.entity.ts`                                   | 36,8% |  96,8% | `a1625ba1`             |
| `infrastructure/queue/document-indexing.worker.ts`             |  0,0% |  95,1% | `e90ac6c9`             |
| `application/chat/chat-response.usecase.ts`                    | 10,4% |  97,4% | `5b2b386f`             |
| `application/chat/chat.service.ts`                             |  2,4% |  97,6% | `5b2b386f`             |
| `presentation/documents/documents.controller.ts`               |  8,9% |  97,8% | `e873bfd6`             |
| `infrastructure/text/textract.adapter.ts`                      |  2,5% |  97,5% | `e873bfd6`             |
| `presentation/admin/customers/customers.controller.ts`         | 41,1% |  96,7% | `cbdd8d2e`             |
| `infrastructure/persistence/prisma-tenant-usage.repository.ts` | 19,6% | 100,0% | `cbdd8d2e`             |

**Suíte: 818 → 999 testes**, 143 arquivos, 0 falha. A previsão da `medicao-cobertura.md` se
confirmou: o domínio de chat sozinho valia 265 das 537 unidades, e foi por onde a onda começou.

⚠️ **Uma armadilha de tipagem custou uma medição errada.** `vi.fn(async () => X)` infere
assinatura **vazia**: `mock.calls[0]![0]` vira tupla de comprimento 0 e `mockResolvedValue(null)`
não bate com o retorno inferido. Os primeiros specs subiram o baseline de `tsc` de 159 para **254**
sem que nenhum teste falhasse. A saída foi anotar as fábricas de test double com `any` +
`eslint-disable` justificado; tipar com a interface real obrigaria a implementar métodos que o
teste não usa. **Fechamento medido: tsc 164 → 158 com zero erros novos, lint idêntico ao baseline.**

⚠️ **`prettier --write` com glob (`src/**/**tests**/\*.spec.ts`) reformatou 40+ specs alheios.**
Foi revertido arquivo a arquivo (cópia para /tmp → `git checkout --` → restaura os meus). Formatar
só o que se escreveu — glob amplo vira ruído de revisão.

### ⭐ O que o `.properties` fecha sozinho — medido, não projetado

| Mudança                                 | Efeito medido no probe                                              |
| --------------------------------------- | ------------------------------------------------------------------- |
| `sonar.test.inclusions`                 | hotspots **5 → 1**, MEDIUM+ **36 → 1**, `ncloc` **21.465 → 11.385** |
| `multicriteria` e1 (S5332) + e2 (S7785) | hotspots **1 → 0**, `software_quality_medium_issues` **1 → 0**      |

E o mais importante: com `security_hotspots = 0`, a métrica **`security_hotspots_reviewed`
desaparece** da resposta de `/api/measures/component` — a condição some da lista do gate. É o
mesmo comportamento medido no `apps/web` em 03/08, agora confirmado neste projeto.

**Estado projetado do gate após a T13/T14 chegarem ao CI:** `software_quality_medium_issues` 0 ✅ ·
`security_hotspots_reviewed` ausente ✅ · `software_quality_high_issues` 0 ✅ · `coverage` **66,2%**
❌ (alvo 80) · `new_coverage` ❌. **Sobra só cobertura** — T11, T12 e T16.

### ⭐ Como a Fase 2 foi medida — e por que a medição era obrigatória

Montei um **probe local**: `docker run sonar-scanner-cli` contra o SonarQube do compose, com a chave
descartável `probe-api-app-atual`. Isso mede sem publicar na instância oficial — que, em edição
Community, seria sobrescrita (o `COVERAGE_API_APP.md` do Lucas já avisa disso).

```bash
docker run --rm --network plataform_aira \
  -e SONAR_HOST_URL=http://sonarqube:9000 -e SONAR_TOKEN=<squ_ local> \
  -v "$PWD/apps/api-app:/usr/src" sonarsource/sonar-scanner-cli:12.1.0.3233_8.0.1 \
  -Dsonar.scm.disabled=true -Dsonar.projectKey=probe-api-app-atual \
  -Dsonar.sources=src -Dsonar.tests=test \
  -Dsonar.javascript.lcov.reportPaths=coverage/lcov.info
```

**O que a medição desmentiu:** o `inventario.md` trazia 4 hotspots com vereditos tirados de leitura
de código, e o commit `8369da01` do Lucas já tinha `requireTLS: true` (S5332) e o guard
`Number.isInteger` (S2077) — **três horas depois** da análise que o painel mostra. Era tentador
marcar os dois como resolvidos. **Os dois continuavam disparando.** Endurecer o código e fazer a
regra parar são coisas diferentes: o `S2077` só parou quando a interpolação sumiu de fato
(`set_config`), e o `S5332` não para porque ancora no `createTransport` do ramo `jsonTransport` — o
fallback de dev que não abre conexão nenhuma, onde o `requireTLS` do transporte real não chega.

**Placar do probe:** 5 hotspots → 2. Restam o `S5332` (T13, supressão dirigida com a justificativa
já escrita no `SECURITY_HOTSPOTS_API_APP.md`) e um `S2068` num `__tests__/*.spec.ts`, que é artefato
do probe: ele conta os specs de `src/` como código de produção. O `sonar.test.inclusions` da T13
deve fazê-lo sumir — **a conferir, não a supor**.

**Fase 1 fechada.** A medição está em [`medicao-cobertura.md`](./medicao-cobertura.md) e muda o
alvo da T16: **faltam 537 unidades** (linhas + condições) para os 80%, e o domínio de chat
(gateway + guard + use case + service) sozinho vale **265** delas. O que o e2e não alcança —
WebSocket, fila e bootstrap — continua em 0,0% e só sai por teste unitário.

Duas correções entraram por necessidade, fora da definição original das tarefas:

- **`poolOptions` removido no Vitest 4** (T4): o `singleFork: true` da integração nunca era
  aplicado, só emitia aviso. Trocado por `maxWorkers: 1` conforme o guia oficial de migração —
  sozinho, recuperou 11 testes que falhavam por disputa do banco.
- **`reportOnFailure: true`** nas duas configs de cobertura (T6): sem ele, uma única falha apaga
  o `lcov.info` e o painel publica 0,0%. O `apps/web` já adotava. Validado por mutação.

### 🔴 Desvio da spec descoberto na T3 — uma **terceira** causa de suíte vermelha

`test/integration/vectors/pgvector.repository.spec.ts` fixa `const DIMENSIONS = 1024`, mas a coluna
é `embedding vector(1536)` (`sql/migrations/001-create-vector-store.sql:14`) e o default de
`EMBEDDING_DIMENSIONS` também é 1536 (`src/config/env.ts:44`). São **10 falhas**
`error: expected 1536 dimensions, not 1024`.

- **Pré-existente e fora do diff da T3** — o arquivo não foi tocado (`git status` confirma).
- **Vai aparecer igual no CI**: num Postgres novo a coluna nasce em 1536 pelo mesmo SQL.
- **Bloqueia a T6** (agregado verde) tanto quanto o 401.

➡️ Vira **T3b**, a executar junto da Fase 1: alinhar o spec à dimensão do schema (ou lê-la de
`EMBEDDING_DIMENSIONS`, que é a fonte que o adapter usa). Requisito: SAPP-15.

### 🪤 Armadilha registrada na T3 — `prisma/seed.ts` executa no import

Cabear `test/integration/setup.ts` como `globalSetup` do Vitest (para a integração aplicar migrations
sozinha, como o e2e faz) **foi tentado e falhou**: `import { SCENARIO_CATALOG } from '../../prisma/seed'`
dispara o `main()` do seed inteiro como efeito colateral do import, e ele morre em
`P1011 TlsConnectionError`. A decisão está registrada em comentário no
`vitest.integration.config.ts`. **Consequência para a T14:** o `prisma migrate deploy` precisa ser
passo **explícito** do buildspec, antes das suítes — não dá para contar com a config de teste.

---

## Execution Plan

```
Fase 0 — Fundação
  T1 ─┬─→ T2 ──┬──────────→ T4 ─┐
      │        └─→ T5 ─────────┼─→ T6
      ├─→ T3 ──────────→ T4 ───┘
      │
      ├─→ T7  [P] ┐
      ├─→ T8  [P] │  Fase 2 — hotspots, independentes entre si
      ├─→ T9  [P] │
      └─→ T10 [P] ┘

Fase 3 — a partir da medição da T6
  T6 ─┬─→ T11 [P] ┐
      ├─→ T12 [P] ┘ new_coverage
      └─→ T13 ──→ T14 ──→ T15    CI

Fase 4 — fechamento
  T6, T11, T12 ──→ T16
  T13 ──────────→ T17
  T7..T10, T14, T15, T16, T17 ──→ T18
```

---

## Task Breakdown

### T1: Atualizar o `pnpm-lock.yaml` para o `package.json` do `api-app`

**What**: Regravar o lockfile para incluir `@vitest/coverage-v8@^4.1.4`, hoje ausente.
**Where**: `pnpm-lock.yaml`
**Depends on**: None
**Reuses**: —
**Requirement**: SAPP-01

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm install --frozen-lockfile` conclui **sem** `ERR_PNPM_OUTDATED_LOCKFILE`
- [ ] O diff toca **apenas** o lockfile — nenhuma versão de dependência de produção muda
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: `pnpm install --frozen-lockfile` na worktree limpa → exit 0.

**Tests**: none · **Gate**: build
**Commit**: `chore(api-app): atualiza o lockfile com @vitest/coverage-v8`

---

### T2: Criar o helper de headers de gateway para a suíte

**What**: Um módulo de suporte que exporta o nome do header `x-gateway-token`, seu valor (lido de
`env.GATEWAY_APP_TOKEN`, nunca literal) e um `withGateway(req)` que o aplica a uma request do
supertest.
**Where**: `apps/api-app/test/support/gateway-headers.ts` (novo)
**Depends on**: T1
**Reuses**: `src/config/env.ts` (`GATEWAY_APP_TOKEN`), `src/common/guards/gateway-context.guard.ts`
**Requirement**: SAPP-15, SAPP-16

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O valor do token vem de `env.GATEWAY_APP_TOKEN` — nenhum literal de token no arquivo
- [ ] `withGateway()` compõe com os headers `x-tenant-id` / `x-app-roles` que os specs já enviam
- [ ] O guard **não** é alterado — nem `@Public`, nem condicional a `NODE_ENV`
- [ ] Gate check passa: `cd apps/api-app && pnpm test` — **709 testes** ainda verdes

**Verify**: um spec e2e qualquer, ajustado à mão para usar o helper, sai de 401 para o status
esperado.

**Tests**: none (código de suporte de teste) · **Gate**: quick
**Commit**: `test(api-app): adiciona helper de headers do gateway`

---

### T3: Migrar `test/integration/setup.ts` e os 4 specs para o adapter `PrismaPg`

**What**: Trocar `new PrismaClient({ datasources: { db: { url } } })` — opção removida no Prisma 7.8
— pelo adapter `PrismaPg`, nos 5 sites medidos.
**Where**: `apps/api-app/test/integration/setup.ts`, `admin/feature-flags.spec.ts`,
`admin/internal-members.spec.ts`, `email-templates/email-messages.spec.ts`,
`email-templates/email-scenarios.spec.ts`
**Depends on**: T1
**Reuses**: `test/integration/admin/tenant-tools-cascade.spec.ts` e `users/internal-users.spec.ts` —
já usam o padrão correto
**Requirement**: SAPP-15

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `grep -rn "datasources" apps/api-app/test/` não retorna nada
- [ ] Nenhum teste passa a `PrismaClientConstructorValidationError`
- [ ] Os 25 testes hoje `skipped` continuam skipped — nenhum é removido para "limpar" a saída
- [ ] Gate check passa: `cd apps/api-app && pnpm test:integration && pnpm test:e2e`
      (a integração ainda terá falhas de **401**, endereçadas na T4 — registrar a contagem)

**Verify**: `pnpm test:integration` — as falhas restantes são todas `401`, nenhuma de Prisma.

**Tests**: integration · **Gate**: full
**Commit**: `test(api-app): migra a suite de integracao para o adapter PrismaPg`

---

### T4: Aplicar o helper de gateway nos specs de integração

**What**: Fazer os 8 specs de integração que batem em rota HTTP enviarem `x-gateway-token` via
helper da T2, deixando a suíte de integração verde.
**Where**: `apps/api-app/test/integration/**` (8 arquivos: `admin/customers-audit`,
`admin/feature-flags`, `admin/internal-members`, `admin/tenant-tools-cascade`,
`email-templates/email-messages`, `email-templates/email-scenarios`, `health/health`,
`users/internal-users`)
**Depends on**: T2, T3
**Reuses**: `test/support/gateway-headers.ts` (T2)
**Requirement**: SAPP-15

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm test:integration` → **0 falhas** (12 que já passavam + os 16 recuperados)
- [ ] Nenhuma expectativa de status foi afrouxada para caber no resultado — os `403`/`422`/`200`
      dos specs continuam os mesmos
- [ ] Gate check passa: `cd apps/api-app && pnpm test:integration && pnpm test:e2e`

**Verify**: `pnpm test:integration` → `Test Files 9 passed (9)`.

**Tests**: integration · **Gate**: full
**Commit**: `test(api-app): destrava a suite de integracao com o header do gateway`

---

### T5: Aplicar o helper de gateway nos specs e2e

**What**: Fazer os 9 specs de `test/e2e` enviarem `x-gateway-token` via helper da T2, deixando as 44
falhas de 401 verdes.
**Where**: `apps/api-app/test/e2e/**` (`admin-guards`, `audit-events`, `customer-overview`,
`overdue-invoices`, `system-errors`, `uploads`, `uploads-guards`, `workspace-documents-guards`,
`workspace-members-guards`, `workspaces-guards`)
**Depends on**: T2
**Reuses**: `test/support/gateway-headers.ts` (T2)
**Requirement**: SAPP-16

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm test:e2e` → **0 falhas** (55 testes: os 11 que já passavam + 44 recuperados)
- [ ] Os specs que verificam **negação** de acesso continuam esperando `401`/`403` pelos motivos
      certos — em especial, deve existir (ou ser criado) um caso que prove que **sem**
      `x-gateway-token` a resposta é 401
- [ ] Gate check passa: `cd apps/api-app && pnpm test:integration && pnpm test:e2e`

**Verify**: `pnpm test:e2e` → `Test Files 9 passed (9)`.

**Tests**: e2e · **Gate**: full
**Commit**: `test(api-app): destrava a suite e2e com o header do gateway`

---

### T6: Rodar o agregado verde e **registrar a medição** do ganho de cobertura

**What**: Executar `pnpm test:coverage` com as 3 suítes verdes, produzir o `lcov` agregado e anotar
o percentual real — o número que decide quanto ainda falta.
**Where**: `.specs/features/sonar-api-app-gate/medicao-cobertura.md` (novo)
**Depends on**: T4, T5
**Reuses**: `apps/api-app/vitest.coverage.config.ts`
**Requirement**: SAPP-17

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm test:coverage` → **817 testes, 0 falhas** (25 skipped preservados)
- [ ] `apps/api-app/coverage/lcov.info` **existe** e é único (agregado dos 3 projetos)
- [ ] O documento registra: linhas cobertas/total antes (1744/2795 = 62,39%, só unit) e depois
- [ ] O documento lista quais dos 16 arquivos do topo do inventário saíram de 0%
- [ ] Se o agregado ficar **abaixo de 80%**, o déficit em linhas está calculado e nomeado por arquivo
- [ ] Gate check passa: `cd apps/api-app && pnpm test:integration && pnpm test:e2e`

**Verify**: contar do próprio lcov —
`awk -F: '/^LF:/{lf+=$2} /^LH:/{lh+=$2} END{print lh"/"lf, 100*lh/lf"%"}' apps/api-app/coverage/lcov.info`

**Tests**: integration + e2e · **Gate**: full
**Commit**: `docs(specs): registra a medicao de cobertura agregada do api-app`

---

### T7: Hotspot `S5332` — `requireTLS` no transporte SMTP [P]

**What**: Adicionar `requireTLS: true` ao transporte SMTP real, para falhar fechado se o STARTTLS
não subir.
**Where**: `apps/api-app/src/infrastructure/mailer/mailer.module.ts:13`
**Depends on**: T1
**Reuses**: veredito em `apps/api-app/docs/security/SECURITY_HOTSPOTS_API_APP.md`
**Requirement**: SAPP-11

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O caminho de dev sem credenciais continua caindo em `jsonTransport`
- [ ] Existe teste unitário provando que o transporte real recebe `requireTLS: true`
- [ ] Gate check passa: `cd apps/api-app && pnpm test` — ≥ 709 testes verdes

**Verify**: teste unitário do módulo do mailer.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-app): exige STARTTLS no transporte SMTP (S5332)`

---

### T8: Hotspot `S2245` — jitter de backoff com fonte criptográfica [P]

**What**: Trocar `Math.random()` por `crypto.randomInt` no cálculo do jitter de retentativa do
upload multipart.
**Where**: `apps/api-app/src/infrastructure/storage/s3-upload.service.ts:192`
**Depends on**: T1
**Reuses**: veredito em `docs/security/SECURITY_HOTSPOTS_API_APP.md`
**Requirement**: SAPP-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O backoff continua limitado ao mesmo intervalo de antes (base exponencial + jitter < 100 ms)
- [ ] O arquivo hoje está a 65,2% — a mudança **não** reduz esse número
- [ ] Gate check passa: `cd apps/api-app && pnpm test` — ≥ 709 testes verdes

**Verify**: teste unitário do serviço de upload continua verde; `grep -n "Math.random" src/infrastructure/storage/s3-upload.service.ts` vazio.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-app): usa PRNG criptografico no jitter de backoff (S2245)`

---

### T9: Hotspot `S2077` — validação numérica antes do `SET LOCAL` [P]

**What**: Validar explicitamente que o valor interpolado no `SET LOCAL ivfflat.probes` é inteiro
antes de montar a query.
**Where**: `apps/api-app/src/infrastructure/vectors/pgvector.repository.ts:88`
**Depends on**: T1
**Reuses**: `src/config/constants.ts` (`VECTOR_IVFFLAT_PROBES`); veredito no doc de hotspots
**Requirement**: SAPP-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Valor não-inteiro faz a operação falhar alto, não montar SQL
- [ ] O resíduo apontado no doc (`minScore` interpolado na linha 74) é avaliado na mesma passada —
      corrigido junto ou registrado explicitamente como decisão de não mexer
- [ ] Existe teste unitário do caminho de validação
- [ ] Gate check passa: `cd apps/api-app && pnpm test` — ≥ 709 testes verdes

**Verify**: `pgvector.repository.spec.ts` verde, com caso novo de entrada inválida.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-app): valida o valor interpolado no SET LOCAL do pgvector (S2077)`

---

### T10: Hotspot `S5852` — regex de e-mail sem quantificador ambíguo [P]

**What**: Reescrever `isValidEmail` para uma forma que o detector de ReDoS não marque, **preservando
exatamente** o conjunto de e-mails aceitos e rejeitados.
**Where**: `apps/api-app/src/domain/customer-member/customer-member.entity.ts:116`
**Depends on**: T1
**Reuses**: veredito em `docs/security/SECURITY_HOTSPOTS_API_APP.md`
**Requirement**: SAPP-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Existe teste de **equivalência**: uma lista de e-mails válidos e inválidos que passa na regex
      antiga e na nova com o mesmo resultado — escrita **antes** da troca
- [ ] A entrada de ataque (`'a'.repeat(64000) + '@'`) roda em tempo linear observável
- [ ] Gate check passa: `cd apps/api-app && pnpm test` — ≥ 709 testes verdes

**Verify**: o teste de equivalência roda verde contra as duas implementações.

**Tests**: unit · **Gate**: quick
**Commit**: `fix(api-app): reescreve a validacao de email sem backtracking ambiguo (S5852)`

---

### T11: `new_coverage` — cobrir o `chat.gateway.ts` [P]

**What**: Teste unitário do gateway de chat, hoje **0%** e dono de 29 das 66 linhas descobertas em
código novo (83 no overall).
**Where**: `apps/api-app/src/presentation/chat/__tests__/chat.gateway.spec.ts` (novo, seguindo o
padrão de co-localização já usado em `src/**/__tests__`)
**Depends on**: T6
**Reuses**: padrões de mock de `src/application/vectors/__tests__/fakes.ts`
**Requirement**: SAPP-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] A medição da T6 é consultada **antes**: se o destravamento já cobriu o arquivo, a tarefa vira
      "confirmar e fechar", sem teste redundante
- [ ] Cada teste exerce comportamento (conexão, mensagem, desconexão, erro) — não há teste escrito
      só para tocar linha
- [ ] O arquivo sai de 0% no relatório local
- [ ] Gate check passa: `cd apps/api-app && pnpm test`

**Verify**: `pnpm test:coverage:unit` mostra `chat.gateway.ts` acima de 80%.

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-app): cobre o gateway de chat`

---

### T12: `new_coverage` — cobrir `plan.entity.ts` e o resíduo de código novo [P]

**What**: Teste unitário da entidade `Plan` (19 linhas novas descobertas, 36 no overall) e dos
resíduos de 1 linha em `textract.adapter`, `subscription-cycle.entity` e
`verify-credentials.use-case`.
**Where**: `apps/api-app/src/domain/plan/__tests__/plan.entity.spec.ts` e vizinhos
**Depends on**: T6
**Reuses**: specs de entidade já existentes em `src/domain/**/__tests__`
**Requirement**: SAPP-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Consulta a medição da T6 antes de escrever, como na T11
- [ ] `new_uncovered_lines` projetado ≤ 33 (limite de 80% sobre 165 linhas novas)
- [ ] Gate check passa: `cd apps/api-app && pnpm test`

**Verify**: `pnpm test:coverage:unit` mostra os arquivos-alvo cobertos.

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-app): cobre a entidade Plan e o residuo de codigo novo`

---

### T13: Criar `apps/api-app/sonar-project.properties`

**What**: Versionar a configuração do scanner que hoje vive como flags `-D` no buildspec inline.
**Where**: `apps/api-app/sonar-project.properties` (novo)
**Depends on**: T6
**Reuses**: `apps/web/sonar-project.properties` — mesmo stack (TS + pnpm + lcov)
**Requirement**: SAPP-05

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Contém `sonar.projectKey=Aira-Plataform-Dev-Api-App` (grafia **sem o "t"**, como no remoto),
      `sonar.sources=src`, `sonar.javascript.lcov.reportPaths=coverage/lcov.info`
- [ ] Marca os testes como teste (`sonar.test.inclusions`) — hoje `src/application/vectors/__tests__/fakes.ts`
      é analisado como código de produção e gera 2 das 17 issues
- [ ] `sonar.qualitygate.wait` **ausente**, com a nota `⛔ NÃO ACRESCENTE` explicando o porquê
- [ ] `sonar.host.url` e `sonar.token` **não** estão no arquivo — são segredo, ficam na linha de comando
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: scan local com `-Dsonar.host.url` / `-Dsonar.token` na CLI e o resto vindo do arquivo
publica análise equivalente.

**Tests**: none · **Gate**: build
**Commit**: `ci(api-app): versiona a configuracao do sonar-scanner`

---

### T14: Criar `apps/api-app/buildspec.yml`

**What**: Trazer para o repositório o buildspec que o CodeBuild `API-APP` já aponta e não encontra,
corrigindo os 4 defeitos do inline recuperado.
**Where**: `apps/api-app/buildspec.yml` (novo)
**Depends on**: T13
**Reuses**: `apps/web/buildspec.yml` (mesmo stack) · `buildspec.inline-recuperado.yml` (nesta pasta)
**Requirement**: SAPP-01, SAPP-02, SAPP-03, SAPP-04

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `sonar-scanner` **pinado** (`npm install -g sonar-scanner@3.1.0`, como no `web`)
- [ ] `sonar.qualitygate.wait` **ausente**
- [ ] Sobe Postgres `pgvector/pgvector:pg16` no `pre_build` e roda `pnpm --filter api-app test:coverage`
      **antes** do scanner; se o banco não subir, cai para `test:coverage:unit` **imprimindo o motivo**
      — nunca em silêncio (D4)
- [ ] `rm -f apps/api-app/coverage/lcov.info` antes de gerar, para que relatório velho não seja
      publicado como novo
- [ ] Preserva do inline: bloco `secrets-manager` (`sonar/auth`), login no ECR, `docker build -f
apps/api-app/Dockerfile`, push, `imagedefinitions.json` e o bloco `artifacts`
- [ ] Comentário no topo explicando por que o arquivo existe e que os caminhos são relativos à **raiz
      do monorepo**
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: após merge em `homolog`, o build `API-APP` passa de `DOWNLOAD_SOURCE` e fecha
`SUCCEEDED`; `batch-get-builds` mostra a fase `PRE_BUILD` verde.

**Tests**: none · **Gate**: build
**Commit**: `ci(api-app): versiona o buildspec do CodeBuild API-APP`

---

### T15: Estender a guarda `sonar-buildspec-check` com o alvo `api-app`

**What**: Registrar `api-app` no mapa `ALVOS` do script, que hoje só conhece `api-ai-squad`, `web` e
`api-personas`, e ligar a guarda dentro do próprio buildspec.
**Where**: `scripts/dev/sonar-buildspec-check.mjs` (modificar) · `apps/api-app/buildspec.yml`
**Depends on**: T13, T14
**Reuses**: as entradas `web` e `api-personas` do próprio `ALVOS`
**Requirement**: SAPP-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm sonar:check-buildspec --target=api-app` passa
- [ ] `pnpm sonar:check-buildspec` (sem alvo) continua passando para os outros três
- [ ] A guarda roda no `install` do buildspec do `api-app` **sem derrubar o build** (`|| echo`),
      igual ao `web`
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: `pnpm sonar:check-buildspec --target=api-app` → exit 0 com contagem de checagens.

**Tests**: none · **Gate**: build
**Commit**: `ci: estende a guarda de buildspec para o api-app`

---

### T16: Fechar o déficit residual de cobertura

**What**: Escrever teste unitário para o que faltar dos 80%, do topo do inventário para baixo, **só
depois** de conhecido o ganho real do destravamento.
**Where**: `apps/api-app/src/**/__tests__/` — arquivos definidos pela medição da T6
**Depends on**: T6, T11, T12
**Reuses**: `inventario.md` (tabela dos 105 arquivos) e `medicao-cobertura.md` (T6)
**Requirement**: SAPP-18

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Cobertura de linhas local ≥ 80% no relatório **agregado**
- [ ] Cada arquivo novo coberto foi escolhido pela ordem do inventário, não por conveniência
- [ ] Nenhum teste com `expect(true).toBe(true)` ou equivalente — a revisão rejeita cobertura vazia
- [ ] Gate check passa: `cd apps/api-app && pnpm test`
- [ ] Contagem de testes registrada (o baseline de 709 unit só cresce)

**Verify**: `awk` sobre o `lcov.info` agregado ≥ 80%.

**Tests**: unit · **Gate**: quick
**Commit**: `test(api-app): fecha o deficit de cobertura para 80%`

---

### T17: `S7785` — medir `tsconfigPath` e, se preciso, suprimir com justificativa

**What**: Testar primeiro se `sonar.typescript.tsconfigPath` faz a regra parar de disparar; só então
suprimir.
**Where**: `apps/api-app/sonar-project.properties`
**Depends on**: T13
**Reuses**: bloco de supressão de `apps/web/sonar-project.properties` como forma
**Requirement**: SAPP-09, SAPP-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O resultado do teste com `tsconfigPath` está **registrado** (funcionou / não funcionou) — não
      pular direto para a supressão
- [ ] Se houver supressão: existe **uma única** chave `sonar.issue.ignore.multicriteria` no arquivo,
      com `resourceKey=src/main.ts` (nunca a regra sozinha) e comentário citando o `module: CommonJS`
      de `@aira/tsconfig/nest.json`
- [ ] Scan de verificação mostra `software_quality_medium_issues = 0`
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: `/api/issues/search?componentKeys=…&rules=typescript:S7785&resolved=false` → `total: 0`.

**Tests**: none · **Gate**: build
**Commit**: `ci(api-app): fecha o S7785 do main.ts`

---

### T18: Verificar as **15** condições do gate na análise do CI

**What**: Confirmar o resultado no painel a partir de uma análise publicada pelo pipeline (não por
scan local), conferindo condição por condição.
**Where**: `.specs/features/sonar-api-app-gate/verificacao.md` (novo)
**Depends on**: T7, T8, T9, T10, T14, T15, T16, T17
**Reuses**: `inventario.md` como retrato "antes"
**Requirement**: todos

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] A análise conferida tem `revision` preenchida — prova de que veio do CI, não de máquina local
- [ ] `alert_status = OK`
- [ ] `coverage ≥ 80`, `new_coverage ≥ 80`, `software_quality_medium_issues = 0`,
      `security_hotspots = 0`
- [ ] **As 15 condições** estão na tabela antes/depois — nenhuma verde virou vermelha
- [ ] Build `API-APP` `SUCCEEDED` registrado com id e timestamp
- [ ] Gate check passa: `pnpm test && pnpm typecheck && pnpm lint`

**Verify**: `curl -u "$T:" ".../api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-App"`
→ `"status":"OK"`.

**Tests**: none · **Gate**: build
**Commit**: `docs(specs): registra a verificacao do gate do api-app`

---

## Check 1 — Granularidade

| Task | Escopo                                      | Status                                                                  |
| ---- | ------------------------------------------- | ----------------------------------------------------------------------- |
| T1   | 1 arquivo (lockfile)                        | ✅                                                                      |
| T2   | 1 arquivo novo                              | ✅                                                                      |
| T3   | 5 arquivos, 1 mudança mecânica idêntica     | ⚠️ OK — coesa (mesma causa, mesmo patch)                                |
| T4   | 8 specs, 1 mudança idêntica                 | ⚠️ OK — coesa; separar por arquivo criaria suíte vermelha intermediária |
| T5   | 9 specs, 1 mudança idêntica                 | ⚠️ OK — idem                                                            |
| T6   | 1 medição, 1 documento                      | ✅                                                                      |
| T7   | 1 arquivo                                   | ✅                                                                      |
| T8   | 1 arquivo                                   | ✅                                                                      |
| T9   | 1 arquivo                                   | ✅                                                                      |
| T10  | 1 arquivo + teste de equivalência           | ✅                                                                      |
| T11  | 1 arquivo de teste                          | ✅                                                                      |
| T12  | 1 entidade + 3 resíduos de 1 linha          | ⚠️ OK — resíduos não sustentam tarefa própria                           |
| T13  | 1 arquivo novo                              | ✅                                                                      |
| T14  | 1 arquivo novo                              | ✅                                                                      |
| T15  | 1 função de registro + 1 linha no buildspec | ✅                                                                      |
| T16  | N arquivos, definidos pela T6               | ⚠️ OK — escopo só é conhecível após a medição                           |
| T17  | 1 arquivo                                   | ✅                                                                      |
| T18  | 1 documento                                 | ✅                                                                      |

## Check 2 — Diagrama × definição

| Task | `Depends on` no corpo      | Setas no diagrama | Status |
| ---- | -------------------------- | ----------------- | ------ |
| T1   | None                       | raiz              | ✅     |
| T2   | T1                         | T1→T2             | ✅     |
| T3   | T1                         | T1→T3             | ✅     |
| T4   | T2, T3                     | T2→T4, T3→T4      | ✅     |
| T5   | T2                         | T2→T5             | ✅     |
| T6   | T4, T5                     | T4→T6, T5→T6      | ✅     |
| T7   | T1                         | T1→T7             | ✅     |
| T8   | T1                         | T1→T8             | ✅     |
| T9   | T1                         | T1→T9             | ✅     |
| T10  | T1                         | T1→T10            | ✅     |
| T11  | T6                         | T6→T11            | ✅     |
| T12  | T6                         | T6→T12            | ✅     |
| T13  | T6                         | T6→T13            | ✅     |
| T14  | T13                        | T13→T14           | ✅     |
| T15  | T13, T14                   | T13→T14→T15       | ✅     |
| T16  | T6, T11, T12               | T6/T11/T12→T16    | ✅     |
| T17  | T13                        | T13→T17           | ✅     |
| T18  | T7–T10, T14, T15, T16, T17 | convergem em T18  | ✅     |

Nenhuma tarefa marcada `[P]` depende de outra da mesma fase: T7–T10 tocam 4 arquivos disjuntos;
T11 e T12 tocam arquivos de teste distintos.

## Check 3 — Co-localização de teste

| Task | Camada tocada               | Matriz exige    | Task declara      | Status |
| ---- | --------------------------- | --------------- | ----------------- | ------ |
| T1   | build/tooling               | none            | none              | ✅     |
| T2   | suporte de teste            | none            | none              | ✅     |
| T3   | suíte de integração         | integration     | integration       | ✅     |
| T4   | suíte de integração         | integration     | integration       | ✅     |
| T5   | suíte e2e                   | e2e             | e2e               | ✅     |
| T6   | integração + e2e            | integration/e2e | integration + e2e | ✅     |
| T7   | infrastructure (mailer)     | unit            | unit              | ✅     |
| T8   | infrastructure (storage)    | unit            | unit              | ✅     |
| T9   | infrastructure (vectors)    | unit            | unit              | ✅     |
| T10  | domain (entity)             | unit            | unit              | ✅     |
| T11  | presentation (gateway)      | unit            | unit              | ✅     |
| T12  | domain (entity)             | unit            | unit              | ✅     |
| T13  | config de CI                | none            | none              | ✅     |
| T14  | config de CI                | none            | none              | ✅     |
| T15  | script de tooling           | none            | none              | ✅     |
| T16  | variável (definida pela T6) | unit            | unit              | ✅     |
| T17  | config de CI                | none            | none              | ✅     |
| T18  | documentação                | none            | none              | ✅     |

---

## Rastreabilidade

| Requisito | Tarefa  | Requisito | Tarefa |
| --------- | ------- | --------- | ------ |
| SAPP-01   | T1, T14 | SAPP-10   | T17    |
| SAPP-02   | T14     | SAPP-11   | T7     |
| SAPP-03   | T14     | SAPP-12   | T8     |
| SAPP-04   | T14     | SAPP-13   | T9     |
| SAPP-05   | T13     | SAPP-14   | T10    |
| SAPP-06   | T15     | SAPP-15   | T3, T4 |
| SAPP-07   | T11     | SAPP-16   | T5     |
| SAPP-08   | T12     | SAPP-17   | T6     |
| SAPP-09   | T17     | SAPP-18   | T16    |

**Cobertura:** 18 requisitos, **18 mapeados**, 0 órfãos.
