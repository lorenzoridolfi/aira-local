# Sonar do `api-gateway` — Tasks

**Design**: [`design.md`](./design.md) · **Spec**: [`spec.md`](./spec.md) · **Evidências**: [`inventario.md`](./inventario.md)
**Status**: **18,5 de 19** (2026-08-04). **MR !312** aberta para `develop`
(branch `fix/sonar-api-gateway-gate`, 16 commits).
Falta o merge em **`homolog`** — os 6 pipelines disparam de lá, não de `develop`, então
**a análise no sonarlab não muda até isso acontecer** — e a verificação final do gate remoto.
**Medições**: [`medicoes.md`](./medicoes.md) — A (baseline), B (escopo), C (pós-correções).

| Task | Status | Commit |
| --- | --- | --- |
| T1 provider + `test:coverage` | ✅ | `d5d256a3` |
| T2 `vitest.config` + `reportOnFailure` | ✅ | `498bdaf4` |
| T3 alvo no harness | ✅ | `4d789965` |
| T4 medição A | ✅ | `cfdf85ca` |
| T5 `sonar-project.properties` + medição B | ✅ | `cfdf85ca` |
| T6 `void` em `app.ts` | ✅ | `60c12016` |
| T7 `void` em `error-handler.ts` | ✅ | `7b6f42c5` |
| T8 `void` em `correlation-id.ts` | ✅ | `9fa1d275` |
| T9 `Number.NaN` | ✅ | `124b824e` |
| T10 ternário do `secret-loader` | ✅ | `18754ef0` |
| T11 `stripBasePath` linear | ✅ | `fcecbfe2` |
| T12 extração `upstream-origin` | ✅ | `372f2025` |
| T13 top-level await | ✅ | `27f68ebf` |
| T14 `no-empty` em `env.ts` | ✅ | `4637bb3f` |
| T15 medição C | ✅ | (docs) |
| T16 lockfile | ✅ | absorvido em `d5d256a3` |
| T17 `buildspec.yml` | ✅ | `220cefe7` |
| T18 `TESTING.md` | ✅ | (docs) |
| T19 entrega | 🔶 parcial | **MR !312** aberta p/ `develop` |

**Resultado medido**: as 7 condições em ERROR fecham e as 6 que estavam OK continuam OK.
Suíte 127 → **131 testes / 14 arquivos**, 0 falhas. Lint do gateway: 1 erro → **0**.

## Decisões de execução

| # | Questão | Decisão | Consequência |
| --- | --- | --- | --- |
| E1 | Como rodar a Fase 2 (T6–T14) | **Sub-agentes em paralelo**, 8 concorrentes | Exige revisar `git diff` de **todos** os arquivos antes de cada commit — sub-agentes compartilham a working tree. `git stash` puro está proibido |
| E2 | T13 (`server.ts` sem teste) | **Executar**, com verificação manual de boot | É a única mudança sem teste automatizado. Sem ela `software_quality_medium_issues` fica em 1 e o gate segue vermelho. Supressão dirigida foi **rejeitada**: aqui seria escolha, não limitação de runtime como no api-app |

**Ferramentas**: nenhum MCP e nenhuma skill são necessários — as 19 tasks são edição de arquivo, execução de suíte, `docker compose` e chamadas à API do Sonar/AWS, tudo com as ferramentas base.

---

## Baselines medidas (o que "não piorar" significa)

| Métrica | Valor de partida | Onde muda |
| --- | --- | --- |
| Suíte | **127 testes / 13 arquivos, 0 falhas** | T11 → 128; T12 → 131 / 14 arquivos |
| `pnpm --filter api-gateway typecheck` | **verde** | nunca deve sair do verde |
| `pnpm --filter api-gateway lint` | 🔴 **1 erro** (`no-empty`, `env.ts:70`) + 2 warnings | T14 zera o erro |
| Análise no sonarlab | congelada em **30/07**, gate ERROR (7 condições) | T19 |

**Comandos de gate** (de `.specs/codebase/TESTING.md`):

| Nível | Comando | Esperado |
| --- | --- | --- |
| Quick | `cd apps/api-gateway && pnpm test` | `13 passed / 127 passed` (ver baselines) |
| Build | `cd apps/api-gateway && pnpm test && pnpm typecheck && pnpm lint` | verde a partir de T14 |
| Sonar local | `pnpm sonar:scan --target=api-gateway --coverage` | disponível a partir de T3 |

---

## Execution Plan

### Fase 1 — Base de medição (sequencial)

```
T1 → T2 → T3 → T4 → T5
```

### Fase 2 — Correções de produção (paralelo, exceto T13)

```
        ┌→ T6  [P] app.ts
        ├→ T7  [P] error-handler.ts
        ├→ T8  [P] correlation-id.ts
        ├→ T9  [P] upload.route.ts
T5 ─────┼→ T10 [P] secret-loader.ts
        ├→ T11 [P] auth.helpers.ts
        ├→ T12 [P] upstream-origin.ts ──→ T13 (server.ts)
        └→ T14 [P] env.ts
```

### Fase 3 — Verificação e CI

```
T6,T7,T8,T9,T10,T11,T12,T13,T14 ──→ T15 (medição C)

T16 [P] lockfile ─┐
T2, T5 ───────────┴──→ T17 (buildspec)

T11, T12 ──→ T18 [P] (TESTING.md)
```

### Fase 4 — Entrega

```
T15, T17, T18 ──→ T19
```

---

## Task Breakdown

### T1: Declarar o provider de cobertura e o script `test:coverage`

**What**: Acrescentar `@vitest/coverage-v8` a `devDependencies` e o script `test:coverage` ao `package.json` do gateway.
**Where**: `apps/api-gateway/package.json`
**Depends on**: None
**Reuses**: `apps/web/package.json` (declara `@vitest/coverage-v8: 4.1.5`), `apps/api-app/package.json`
**Requirement**: SGW-10, SGW-11

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `@vitest/coverage-v8` aparece em `devDependencies` com versão compatível com `vitest ^4.1.4`
- [ ] Script `"test:coverage": "vitest run --coverage"` existe
- [ ] `pnpm install` na raiz atualiza o lockfile com o novo specifier
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**

**Verify**: `pnpm --filter api-gateway run test:coverage` termina e escreve `apps/api-gateway/coverage/lcov.info`.

**Tests**: none (arquivo de manifesto, fora da matriz de cobertura)
**Gate**: quick
**Commit**: `chore(api-gateway): declara @vitest/coverage-v8 e script test:coverage`

---

### T2: Fixar a configuração de cobertura no `vitest.config.ts`

**What**: Mover `include`/`exclude`/`reportsDirectory` para o arquivo e habilitar `reportOnFailure`, para que buildspec e harness produzam o **mesmo** lcov.
**Where**: `apps/api-gateway/vitest.config.ts`
**Depends on**: T1
**Reuses**: `apps/api-app/vitest.config.ts` da MR !308 (mesmo bloco, mesma justificativa de `reportOnFailure`)
**Requirement**: SGW-02, TD-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `coverage.include: ['src/**/*.ts']` e `coverage.exclude` cobrindo `src/**/*.spec.ts`
- [ ] `coverage.reportsDirectory: 'coverage'` e `reporter` incluindo `lcov`
- [ ] **`coverage.reportOnFailure: true`** — com a suíte vermelha o vitest não gera lcov parcial, gera **nenhum**, e o scanner publicaria 0,0%
- [ ] `pnpm --filter api-gateway run test:coverage` (sem flags extras) produz cobertura de linha **83,65%** — igual à medida com flags manuais
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**

**Verify** (validação por mutação do `reportOnFailure`): quebrar temporariamente uma asserção, rodar `test:coverage`, confirmar que `coverage/lcov.info` **ainda é gerado**; reverter.

**Tests**: none (arquivo de configuração)
**Gate**: quick
**Commit**: `chore(api-gateway): fixa cobertura no vitest.config e habilita reportOnFailure`

---

### T3: Registrar o alvo `api-gateway` no harness de Sonar local

**What**: Entrada `api-gateway` em `TARGETS` + serviço `sonar-scanner-gateway` no compose.
**Where**: `scripts/dev/sonar-local.mjs`, `docker-compose.yml`
**Depends on**: T2
**Reuses**: entrada `api-personas` de `sonar-local.mjs`; serviço `sonar-scanner-personas` do compose
**Requirement**: SGW-12, SGW-13, SGW-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `TARGETS['api-gateway']` com `service`, `projectKey: 'Aira-Plataform-Dev-Api-Gateway'`, `coverageFile`, `coverageLabel`, `coverageCmd`, `knownFailures: 'nenhuma — 127 passando / 13 arquivos'`, `gate: null`
- [ ] Serviço `sonar-scanner-gateway` no compose: `profiles: [sonar-scan]`, volume `./apps/api-gateway:/usr/src`, `sonar-scanner-cache` compartilhado, `command: ["-Dsonar.scm.disabled=true"]`
- [ ] `pnpm sonar:status --target=api-gateway` responde (mesmo que "sem análise publicada ainda")
- [ ] `pnpm sonar:scan --target=inexistente` continua listando os alvos válidos, agora incluindo `api-gateway`
- [ ] `docker compose config` continua válido

**Verify**: `pnpm sonar:up && pnpm sonar:scan --target=api-gateway --coverage` publica análise no SonarQube local.

> ⚠️ **V2 do design**: o alvo aponta para `http://sonarqube:9000` (compose). **Nunca** apontar scan local para o sonarlab — ele é Community, sem branches, e uma análise local sobrescreve o veredito oficial (assinatura: análise **sem `revision`**).

**Tests**: none (tooling de desenvolvimento, fora da matriz)
**Gate**: build
**Commit**: `chore(sonar): adiciona alvo api-gateway ao harness local`

---

### T4: Medição A — baseline local **sem** `sonar-project.properties`

**What**: Publicar a análise local do estado atual e registrar as medidas, para que o efeito do escopo (T5) seja atribuível.
**Where**: `.specs/features/sonar-api-gateway/medicoes.md` (novo)
**Depends on**: T3
**Reuses**: `pnpm sonar:status --target=api-gateway`
**Requirement**: SGW-18, SGW-19

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `medicoes.md` registra, para a análise A: `ncloc`, `coverage`, `line_coverage`, `duplicated_lines_density`, `security_hotspots`, e as contagens de issue por severidade
- [ ] Cada número tem a data e o commit de origem
- [ ] `ncloc` de A é próximo de **1918** (o remoto), confirmando que o local reproduz o remoto

**Verify**: `pnpm sonar:status --target=api-gateway` e `api/issues/search` no SonarQube local.

**Tests**: none (medição, não produz código)
**Gate**: none
**Commit**: `docs(specs): registra a medição A do api-gateway (baseline sem escopo)`

---

### T5: Criar o `sonar-project.properties` e medir B

**What**: Versionar o `.properties` que reclassifica os `*.spec.ts` como teste e aponta o lcov; medir o delta contra A.
**Where**: `apps/api-gateway/sonar-project.properties` (novo), `.specs/features/sonar-api-gateway/medicoes.md`
**Depends on**: T4
**Reuses**: `apps/api-app/sonar-project.properties` da MR !308 (padrão já provado nesta instância), `apps/web/sonar-project.properties`
**Requirement**: SGW-15, SGW-16, SGW-17, SGW-18, SGW-20

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Arquivo com `sonar.projectKey`, `sonar.projectName`, `sonar.sources=src`, `sonar.test.inclusions=src/**/*.spec.ts`, `sonar.javascript.lcov.reportPaths=coverage/lcov.info`, `sonar.typescript.tsconfigPath=tsconfig.json`, `sonar.sourceEncoding=UTF-8`
- [ ] **`sonar.issue.ignore.multicriteria` ausente** — D1 tornou supressão desnecessária
- [ ] Medição B registrada em `medicoes.md`, com o delta A→B explícito
- [ ] `ncloc` cai de ~1918 para ~430 (os 13 specs somam ~1488 linhas)
- [ ] `duplicated_lines_density` ≤ 3
- [ ] `security_hotspots` = **1** (só o `S5852` de `auth.helpers.ts:94`)
- [ ] Issues em arquivo `*.spec.ts` = **0** — o `S6437` de `auth-verify.spec.ts:59` sumiu
- [ ] `coverage` ≥ 80 (projeção ~82,6 — **conta linhas + condições**, não só linhas)

**Verify**: comparar A e B lado a lado em `medicoes.md`. Se `coverage` ficar abaixo de 80, **parar** — a margem projetada é de só ~2,6 pontos e a folga a atacar é `server.ts`/`upload.schema.ts` (0%).

> ⚠️ Se `sonar.test.inclusions` **não** reclassificar: fallback do design é acrescentar `sonar.tests=src` + `sonar.exclusions=src/**/*.spec.ts`; se colidir por indexação dupla, mover os testes para `apps/api-gateway/tests/`. Registrar qual caminho valeu.

**Tests**: none (configuração de análise)
**Gate**: none
**Commit**: `feat(api-gateway): versiona sonar-project.properties separando teste de produção`

---

### T6: Remover o operador `void` em `app.ts` (S3735 ×7) [P]

**What**: Remover o prefixo `void` das 7 chamadas a `reply.*`.
**Where**: `apps/api-gateway/src/app.ts` (linhas 129, 151, 166, 182, 197, 211, 225)
**Depends on**: T5
**Reuses**: —
**Requirement**: SGW-21, SGW-22

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] As 7 ocorrências de `void reply.` viraram `reply.`
- [ ] Nenhum `void` restante em `app.ts`
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**
- [ ] `pnpm --filter api-gateway typecheck` verde
- [ ] `pnpm --filter api-gateway lint` **não** ganha achado novo (baseline: 1 erro em `env.ts` + 2 warnings)

**Verify**: `health.spec.ts` (4 testes, cobre o 503 do `/health/ready`) e `squad-sse-stream.spec.ts` continuam verdes — são eles que exercitam os `reply.status` alterados.

> `no-floating-promises` **não** está habilitada (`packages/eslint-config` usa `tseslint.configs.recommended`, não a variante type-checked) — provado: remover o `void` deu exit 0 no eslint.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(api-gateway): remove operador void nos proxies e no readiness (S3735)`

---

### T7: Remover o operador `void` em `error-handler.ts` (S3735 ×3) [P]

**What**: Remover o prefixo `void` das 3 chamadas a `reply.*`.
**Where**: `apps/api-gateway/src/errors/error-handler.ts` (linhas 29, 37, 45)
**Depends on**: T5
**Requirement**: SGW-21, SGW-22

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] As 3 ocorrências removidas; `.type('application/json')` do caminho de erro genérico **preservado**
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**
- [ ] `typecheck` verde; `lint` sem achado novo

**Verify**: os 2 testes de `error-handler.spec.ts` — o de `text/event-stream` (que prova que o 500 sai como JSON mesmo com content-type residual de SSE) e o de request abortado.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(api-gateway): remove operador void no error handler (S3735)`

---

### T8: Remover o operador `void` em `correlation-id.ts` (S3735 ×1) [P]

**What**: Remover o prefixo `void` do `reply.header` no hook `onSend`.
**Where**: `apps/api-gateway/src/plugins/correlation-id.ts` (linha 29)
**Depends on**: T5
**Requirement**: SGW-21, SGW-22

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `void reply.header(HEADER, request.correlationId);` → `reply.header(HEADER, request.correlationId);`
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**
- [ ] `typecheck` verde; `lint` sem achado novo

**Verify**: já executado no design como prova de D2 — eslint exit 0 nesse arquivo exato.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(api-gateway): remove operador void no plugin de correlation-id (S3735)`

---

### T9: `NaN` → `Number.NaN` em `upload.route.ts` (S7773) [P]

**What**: Trocar o literal global `NaN` pela propriedade estática `Number.NaN`.
**Where**: `apps/api-gateway/src/routes/documents/upload.route.ts` (linha 32)
**Depends on**: T5
**Requirement**: SGW-23

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `: NaN;` → `: Number.NaN;` — o `Number.isFinite(declaredSize)` da linha seguinte fica intacto
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**
- [ ] `typecheck` verde

**Verify**: os 3 testes de `documents-upload.spec.ts`, incluindo o caso de `x-file-size` ausente/inválido → 400.

> Esta é a **única** issue de produção com impacto `RELIABILITY:MEDIUM`. Sozinha ela responde pelo `software_quality_reliability_rating` em C.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(api-gateway): usa Number.NaN no parse de x-file-size (S7773)`

---

### T10: Desaninhar o ternário em `secret-loader.ts` (S3358) [P]

**What**: Converter o ternário aninhado que escolhe entre `AWS_SECRET_ARN` e `AWS_SECRET_NAME` em statement independente.
**Where**: `apps/api-gateway/src/config/secret-loader.ts` (linhas 33-37)
**Depends on**: T5
**Requirement**: SGW-24

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Sem ternário aninhado; `identifiedBy` continua sendo `'AWS_SECRET_ARN' | 'AWS_SECRET_NAME' | null`
- [ ] **A precedência ARN > NAME é preservada** — é comportamento, não estilo
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**
- [ ] `typecheck` verde

**Verify**: os 3 testes que cravam o contrato em `src/config/secret-loader.spec.ts` — `AWS_SECRET_ARN tem precedência sobre AWS_SECRET_NAME` (linha 59), `usa AWS_SECRET_NAME quando AWS_SECRET_ARN está ausente` (48) e `emite warn e retorna Set vazio quando ambos ausentes` (39).

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(api-gateway): desaninha o ternário de identificação do secret (S3358)`

---

### T11: Eliminar o regex de backtracking em `stripBasePath` (S5852) [P]

**What**: Substituir `basePath.replace(/^\/+/, '').replace(/\/+$/, '')` por trim linear, **sem mudar a semântica**, e cravar o comportamento com um teste novo.
**Where**: `apps/api-gateway/src/plugins/auth.helpers.ts` (linha 94), `apps/api-gateway/src/__tests__/auth.helpers.spec.ts`
**Depends on**: T5
**Requirement**: SGW-26, SGW-27

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] O `/\/+$/` (offsets 60-66 da linha 94, o regex que o hotspot aponta) não existe mais
- [ ] Barras **internas** continuam preservadas — `split('/').filter(Boolean).join('/')` está **rejeitado** por colapsar `a//b` em `a/b`
- [ ] Teste novo: `basePath` composto só de barras (ex.: `'/////'`) resolve para no-op sem custo quadrático
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **128 passed / 13 files**
- [ ] `typecheck` verde

**Verify**: os 10 casos nomeados de `describe('stripBasePath')` (linhas 149-190) continuam verdes — base vazia é no-op; aceita `api`, `/api`, `/api/`; preserva querystring; `/api` → `/`; e **`/apixyz/auth` NÃO é despojado**.

> `stripBasePath` é o `rewriteUrl` do Fastify (`app.ts:40`): errar aqui erra **todo** o roteamento do gateway.

**Tests**: unit
**Gate**: quick
**Commit**: `fix(api-gateway): troca regex de backtracking por trim linear em stripBasePath (S5852)`

---

### T12: Extrair `upstreamUrlOrigin` para módulo testável (S4325) [P]

**What**: Mover `UPSTREAM_URL_KEYS`/`upstreamUrlOrigin` de `server.ts` para um módulo próprio, com testes unitários, e remover o cast redundante.
**Where**: `apps/api-gateway/src/config/upstream-origin.ts` (novo), `apps/api-gateway/src/__tests__/upstream-origin.spec.ts` (novo), `apps/api-gateway/src/server.ts` (modificar)
**Depends on**: T5
**Reuses**: padrão de módulo puro de `src/plugins/auth.helpers.ts`
**Requirement**: SGW-28

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `upstreamUrlOrigin` e `UPSTREAM_URL_KEYS` vivem no novo módulo e são exportados
- [ ] O cast redundante `env[key as UpstreamUrlKey]` (S4325, `server.ts:31`) desaparece — com `key` tipado pelo `as const`, ele é desnecessário
- [ ] 3 testes novos cobrindo os 3 retornos: `'secret'` (chave no Set injetado), `'environment'` (presente em `process.env`), `'default'` (ausente dos dois)
- [ ] `server.ts` importa do novo módulo; o log de `StartupConfig` sai idêntico
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **131 passed / 14 files**
- [ ] `typecheck` verde

**Verify**: `pnpm --filter api-gateway run test:coverage` mostra `src/config/upstream-origin.ts` a 100% e `server.ts` com menos linhas descobertas que as 39 de hoje.

> **Por que extrair em vez de exportar de `server.ts`**: `server.ts` se auto-executa no import (`start()`), então importá-lo num teste **boota o gateway**. Extrair é o que torna a função verificável — e reduz a superfície não testável do entrypoint antes de T13 mexer nele.

**Tests**: unit
**Gate**: quick
**Commit**: `refactor(api-gateway): extrai upstreamUrlOrigin para módulo testável (S4325)`

---

### T13: Top-level await no `server.ts` (S7785)

**What**: Trocar `start().catch(...)` por `try { await start() } catch { ... }`, preservando o `process.exit(1)`.
**Where**: `apps/api-gateway/src/server.ts` (linha 42)
**Depends on**: T12
**Requirement**: SGW-24

**Tools**: MCP: NONE · Skill: NONE

**⚠️ Esta é a única mudança da spec sem cobertura de teste.** `server.ts` é o entrypoint do processo e se auto-executa no import — não é testável por unit. T12 já extraiu tudo o que era extraível; sobram ~4 linhas.

**Done when**:
- [ ] `try { await start(); } catch (err) { … process.exit(1); }` — `"type": "module"` no `package.json` torna top-level await válido
- [ ] **O `process.exit(1)` em falha de boot está preservado** — o crash-loop do ECS é o sinal de misconfig esperado; engoli-lo transformaria falha de boot em container "saudável" sem gateway
- [ ] O JSON de log fatal sai idêntico (`level`, `service`, `err`)
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **131 passed / 14 files**
- [ ] `typecheck` verde; `pnpm --filter api-gateway build` compila

**Verify** (manual, por ausência de teste — binário, dois casos):
1. `pnpm --filter api-gateway build && node dist/server.js` com env válida → processo sobe e escuta na porta.
2. Mesma coisa com uma env obrigatória removida → processo **sai com código 1** e imprime o JSON fatal. Confirmar com `echo $?`.

> **Alternativa registrada**: não mexer. Custo: `software_quality_medium_issues` fica em 1 e **o gate continua vermelho**. Não há terceira via — a MR !308 do api-app suprimiu essa mesma regra, mas lá `main.ts` é CommonJS e top-level await não existe; aqui existe.

**Tests**: none — justificativa: entrypoint auto-executável, não importável sem efeito colateral; a parte testável foi extraída em T12
**Gate**: build
**Commit**: `refactor(api-gateway): top-level await no bootstrap do servidor (S7785)`

---

### T14: Fechar o `catch {}` vazio em `env.ts` [P]

**What**: Resolver o erro de lint pré-existente `no-empty`, para que "lint verde" possa ser gate.
**Where**: `apps/api-gateway/src/config/env.ts` (linha 70)
**Depends on**: T5
**Requirement**: — (débito pré-existente, levantado no Design)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `try { process.loadEnvFile(); } catch {}` deixa de ser bloco vazio — o `.env` é **opcional** por desenho e engolir o erro é correto; o que falta é dizer isso no código
- [ ] O comportamento não muda: ausência de `.env` continua não derrubando o boot
- [ ] `pnpm --filter api-gateway lint` → **0 erros** (os 2 warnings de `consistent-type-imports` podem ficar)
- [ ] Gate: `cd apps/api-gateway && pnpm test` → **127 passed / 13 files**

**Verify**: `cd apps/api-gateway && pnpm lint; echo $?` → `0`.

**Tests**: unit
**Gate**: build
**Commit**: `fix(api-gateway): documenta o catch opcional do loadEnvFile (no-empty)`

---

### T15: Medição C — confirmar que cada regra parou de disparar

**What**: Nova análise local pós-correções, provando regra a regra que o achado sumiu.
**Where**: `.specs/features/sonar-api-gateway/medicoes.md`
**Depends on**: T6, T7, T8, T9, T10, T11, T12, T13, T14
**Requirement**: SGW-21..SGW-28

**Tools**: MCP: NONE · Skill: NONE

**⚠️ Protocolo V1 do design — código endurecido ≠ regra parada.** Nenhuma das tarefas T6–T14 pode ser dada por concluída no nível do Sonar antes desta medição. Na MR !308 do api-app, duas correções que citavam a regra no comentário **continuavam disparando**.

**Done when**:
- [ ] `api/issues/search` no Sonar local não retorna nenhuma ocorrência de: `S3735`, `S7773`, `S3358`, `S7785`, `S4325`
- [ ] `api/hotspots/search` retorna `total: 0` (o `S5852` sumiu)
- [ ] `software_quality_high_issues` = 0 · `software_quality_medium_issues` = 0
- [ ] `software_quality_reliability_rating` = 1 (A) · `software_quality_security_rating` = 1 (A)
- [ ] `coverage` ≥ 80 · `duplicated_lines_density` ≤ 3
- [ ] Delta B→C registrado em `medicoes.md`
- [ ] Restam apenas os 2 `S1135` (TODOs de multi-tenant), declarados fora de escopo

**Verify**: `pnpm sonar:scan --target=api-gateway --coverage && pnpm sonar:status --target=api-gateway`.

**Tests**: none (medição)
**Gate**: none
**Commit**: `docs(specs): registra a medição C do api-gateway (pós-correções)`

---

### T16: Ressincronizar o `pnpm-lock.yaml` [P]

**What**: Destravar o `pnpm install --frozen-lockfile` que o `Dockerfile` do gateway roda.
**Where**: `pnpm-lock.yaml`
**Depends on**: None
**Requirement**: SGW-08, SGW-09

**Tools**: MCP: NONE · Skill: NONE

**⚠️ Verificar antes de refazer**: a MR **!308** já ressincroniza o lockfile na branch `fix/sonar-api-app-gate`. Se ela entrar primeiro, esta task vira **confirmação**, não execução.

**Done when**:
- [ ] `pnpm install --frozen-lockfile` na raiz completa **sem** `ERR_PNPM_OUTDATED_LOCKFILE`
- [ ] O specifier `@vitest/coverage-v8` de `apps/api-app/package.json` está no lockfile
- [ ] O diff do lockfile é revisado — a ressincronização sobe o `vite` de 6.4.2 para 7.3.3 na chave do vitest, e isso **não** é presumido inofensivo
- [ ] `pnpm --filter web test` e `pnpm --filter api-app test` não regridem por causa da subida do `vite`

**Verify**: `docker build -f apps/api-gateway/Dockerfile -t api-gateway:lock-check .` a partir da raiz completa o estágio de install.

> **Rejeitado**: trocar o `--frozen-lockfile` do Dockerfile por `--frozen-lockfile=false` (como o `apps/web` faz). Passaria o build resolvendo dependência **não travada** numa imagem de produção.

**Tests**: none (lockfile)
**Gate**: build
**Commit**: `chore: ressincroniza o pnpm-lock com apps/api-app/package.json`

---

### T17: Criar o `buildspec.yml` do gateway

**What**: Versionar o buildspec no caminho que o CodeBuild **já aponta**, com suíte + cobertura antes do scanner e sem `qualitygate.wait`.
**Where**: `apps/api-gateway/buildspec.yml` (novo)
**Depends on**: T2, T5, T16
**Reuses**: `apps/api-personas-sinteticas-quali/buildspec.yml` (estrutura, secrets, pin, guarda, comentário `⛔`); buildspec inline do build **#31** preservado em `inventario.md` (parte Docker)
**Requirement**: SGW-01..SGW-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] `version: '0.2'` **entre aspas** (sem elas o YAML lê `0.2` como float)
- [ ] `env.secrets-manager` com `SONAR_TOKEN: sonar/auth:SONAR_TOKEN` e `SONAR_URL: sonar/auth:SONAR_URL` — o projeto tem `environmentVariables: []` e não os fornece
- [ ] `install`: `runtime-versions: nodejs: '24'` + `npm install -g sonar-scanner@3.1.0` (**pin obrigatório**) + pnpm
- [ ] `pre_build`: `pnpm install` na raiz → `pnpm --filter api-gateway run test:coverage` **antes** do scanner; falha de suíte **derruba o build**
- [ ] `pre_build`: guarda `command -v sonar-scanner || echo "[buildspec] AVISO …"` — torna legível o `exit 127` de pin quebrado
- [ ] `pre_build`: `cd apps/api-gateway && sonar-scanner -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true` — todo o resto vem do `.properties`
- [ ] **`-Dsonar.qualitygate.wait` ausente**, com comentário `⛔` citando o build #33 como causa registrada
- [ ] `build`/`post_build` idênticos ao #31: `docker build -f apps/api-gateway/Dockerfile … .` da **raiz**, `docker push`, `imagedefinitions.json` com `$CONTAINER_SERVICE`/`$REPO`/`$IMAGE`
- [ ] Comentário registrando que os caminhos são relativos a `CODEBUILD_SRC_DIR` (raiz do monorepo), não à pasta do serviço
- [ ] `pnpm sonar:check-buildspec` passa

**Verify**: `node -e "require('yaml').parse(require('fs').readFileSync('apps/api-gateway/buildspec.yml','utf8'))"` e `pnpm sonar:check-buildspec`.

**Tests**: none (definição de CI)
**Gate**: build
**Commit**: `ci(api-gateway): versiona o buildspec com suíte, cobertura e Sonar sem gate bloqueante`

---

### T18: Atualizar o TESTING.md do gateway [P]

**What**: Corrigir a contagem defasada da suíte do gateway na documentação de testes.
**Where**: `.specs/codebase/TESTING.md`
**Depends on**: T11, T12
**Requirement**: — (drift de documentação encontrado durante o planejamento)

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] A linha `| api-gateway | Vitest 4.1 | vitest.config.ts | 6 spec |` reflete **14 arquivos**
- [ ] A linha de Test Maturity (`| api-gateway | 6 spec | Razoável …`) reflete a contagem real e menciona os **131 testes**
- [ ] O comando `test:coverage` do gateway aparece na seção de comandos

**Verify**: `cd apps/api-gateway && pnpm test` e conferir que os números da doc batem com a saída.

**Tests**: none (documentação)
**Gate**: none
**Commit**: `docs(specs): atualiza a contagem da suíte do api-gateway no TESTING.md`

---

### T19: Entrega — MR, `homolog` e verificação do gate remoto

**What**: Levar tudo a `develop` e depois a `homolog`, e confirmar o veredito no sonarlab.
**Where**: MR no GitLab
**Depends on**: T15, T17, T18
**Requirement**: SGW-01, todos os critérios de sucesso

**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] MR aberta contra `develop` com descrição citando as medições A/B/C
- [ ] `git diff` de **todos** os arquivos revisado antes do commit (tarefas paralelas compartilham working tree)
- [ ] Após merge em **`homolog`** — os 6 pipelines disparam de lá, **não** de `develop`
- [ ] Pipeline `API-GATEWAY`: Source ✅ → Build ✅ → deploy ✅ (o último deploy bem-sucedido é de **28/07**)
- [ ] `api/project_analyses/search` mostra análise posterior a 30/07 **com `revision`** (sem `revision` = scan local, não veio do pipeline)
- [ ] `api/qualitygates/project_status` → **`status: OK`**
- [ ] **As 6 condições que já estavam OK continuam OK** — `new_code` é `PREVIOUS_VERSION` com marco em 30/07, então as 5 condições de *new code* podem acordar com o refactor

**Verify**:
```
curl -u "$SONAR_TOKEN:" ".../api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-Gateway"
aws codepipeline get-pipeline-state --name API-GATEWAY --region us-east-1
```

**Tests**: none (entrega)
**Gate**: build
**Commit**: — (merge)

---

## Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 arquivo (manifesto) | ✅ |
| T2 | 1 arquivo (config) | ✅ |
| T3 | 2 arquivos, 1 entrega coesa ("o alvo existe") | ⚠️ OK — coeso |
| T4 | 1 medição | ✅ |
| T5 | 1 arquivo + a medição que o valida | ✅ |
| T6 | 1 arquivo, 1 regra | ✅ |
| T7 | 1 arquivo, 1 regra | ✅ |
| T8 | 1 arquivo, 1 regra | ✅ |
| T9 | 1 arquivo, 1 regra | ✅ |
| T10 | 1 arquivo, 1 regra | ✅ |
| T11 | 1 função + seu teste | ✅ |
| T12 | 1 extração + seu teste | ✅ |
| T13 | 1 arquivo, 1 regra | ✅ |
| T14 | 1 arquivo, 1 regra | ✅ |
| T15 | 1 medição | ✅ |
| T16 | 1 arquivo | ✅ |
| T17 | 1 arquivo | ✅ |
| T18 | 1 arquivo (doc) | ✅ |
| T19 | 1 entrega | ✅ |

Nenhuma task precisou ser dividida.

---

## Check 2 — Diagrama × definição

| Task | `Depends on` no corpo | Diagrama mostra | Status |
| --- | --- | --- | --- |
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T3 | `T3 → T4` | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T5 | `T5 → T6 [P]` | ✅ |
| T7 | T5 | `T5 → T7 [P]` | ✅ |
| T8 | T5 | `T5 → T8 [P]` | ✅ |
| T9 | T5 | `T5 → T9 [P]` | ✅ |
| T10 | T5 | `T5 → T10 [P]` | ✅ |
| T11 | T5 | `T5 → T11 [P]` | ✅ |
| T12 | T5 | `T5 → T12 [P]` | ✅ |
| T13 | T12 | `T12 → T13` (fora do `[P]`) | ✅ |
| T14 | T5 | `T5 → T14 [P]` | ✅ |
| T15 | T6..T14 | 9 setas convergindo em T15 | ✅ |
| T16 | None | raiz independente na Fase 3 | ✅ |
| T17 | T2, T5, T16 | `T2,T5,T16 → T17` | ✅ |
| T18 | T11, T12 | `T11,T12 → T18 [P]` | ✅ |
| T19 | T15, T17, T18 | `T15,T17,T18 → T19` | ✅ |

Nenhuma task marcada `[P]` depende de outra `[P]` da mesma fase. **T13 não é `[P]`** justamente porque toca `server.ts` depois de T12.

---

## Check 3 — Co-location de testes × TESTING.md

Matriz: `api-gateway | Unit (Vitest) | src/**/*.spec.ts | pnpm test`. Paralelismo: **Parallel-Safe: Sim** (sem I/O).

| Task | Camada modificada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | manifesto (fora da matriz) | — | none | ✅ |
| T2 | config de teste (fora da matriz) | — | none | ✅ |
| T3 | tooling de dev (fora da matriz) | — | none | ✅ |
| T4 | nenhuma (medição) | — | none | ✅ |
| T5 | config de análise (fora da matriz) | — | none | ✅ |
| T6 | `api-gateway src` | unit | unit | ✅ |
| T7 | `api-gateway src` | unit | unit | ✅ |
| T8 | `api-gateway src` | unit | unit | ✅ |
| T9 | `api-gateway src` | unit | unit | ✅ |
| T10 | `api-gateway src` | unit | unit | ✅ |
| T11 | `api-gateway src` | unit | unit (+1 teste) | ✅ |
| T12 | `api-gateway src` | unit | unit (+3 testes) | ✅ |
| **T13** | `api-gateway src` | **unit** | **none** | ❌ **VIOLAÇÃO — ver abaixo** |
| T14 | `api-gateway src` | unit | unit | ✅ |
| T15 | nenhuma (medição) | — | none | ✅ |
| T16 | lockfile (fora da matriz) | — | none | ✅ |
| T17 | CI (fora da matriz) | — | none | ✅ |
| T18 | documentação | — | none | ✅ |
| T19 | nenhuma (entrega) | — | none | ✅ |

### A violação de T13 — reestruturação aplicada e limite honesto

A regra do skill é reestruturar, não deferir. **Foi reestruturado**: T12 faz *merge backward* de tudo o que era testável em `server.ts` (`UPSTREAM_URL_KEYS` + `upstreamUrlOrigin`) para `src/config/upstream-origin.ts`, com 3 testes próprios. T13 fica com o resíduo.

**O resíduo não é testável por unit, e isso é uma propriedade do arquivo, não do recorte**: `server.ts` chama `start()` no topo do módulo, então qualquer import num teste **boota o gateway de verdade**. Não existe recorte de task que torne essas 4 linhas importáveis sem efeito colateral.

O que T13 tem no lugar: uma verificação **binária e manual** de boot — sobe com env válida (escuta), sobe com env quebrada (sai com código 1). Está declarada no `Verify` da task.

**Isto é o único código desta spec que chega a produção sem teste automatizado.** Registrado aqui em vez de mascarado com `Tests: none` silencioso.

---

## Mapa de execução paralela

```
Fase 1 (sequencial):
  T1 → T2 → T3 → T4 → T5

Fase 2 (T5 concluída, 8 sub-agentes concorrentes):
  ├── T6  [P] app.ts
  ├── T7  [P] error-handler.ts
  ├── T8  [P] correlation-id.ts
  ├── T9  [P] upload.route.ts
  ├── T10 [P] secret-loader.ts
  ├── T11 [P] auth.helpers.ts
  ├── T12 [P] upstream-origin.ts  ──→ T13 (sequencial, mesmo arquivo)
  └── T14 [P] env.ts

  T16 [P] lockfile — sem dependência, pode rodar junto

Fase 3:
  T6..T14 → T15 (medição C)
  T2,T5,T16 → T17 (buildspec)
  T11,T12 → T18 [P] (TESTING.md)

Fase 4:
  T15, T17, T18 → T19
```

**Paralelismo é seguro porque**: (a) os testes do gateway são `Parallel-Safe: Sim` na TESTING.md; (b) cada task `[P]` toca um arquivo distinto; (c) `pnpm test` sem `--coverage` não escreve em `coverage/`, então não há disputa de artefato.

> ⚠️ **Sub-agentes paralelos compartilham a working tree.** Revisar `git diff` de **todos** os arquivos antes de cada commit, e **nunca** usar `git stash` puro — outra sessão pode ter empilhado algo.

---

## Rastreabilidade

| Requisito | Task(s) | Requisito | Task(s) |
| --- | --- | --- | --- |
| SGW-01..07 | T17 | SGW-19 | T5, T15 |
| SGW-08, 09 | T16 | SGW-20 | T5 (sem supressão) |
| SGW-10, 11 | T1 | SGW-21, 22 | T6, T7, T8 |
| SGW-12, 13, 14 | T3 | SGW-23 | T9 |
| SGW-15, 16, 17 | T5 | SGW-24 | T10, T13 |
| SGW-02 | T2, T17 | SGW-25 | T5 (via D1) |
| SGW-18 | T4, T5 | SGW-26, 27 | T11 |
| — | T14, T18 (débitos achados no caminho) | SGW-28 | T12 |

**Cobertura: 28 requisitos, 28 mapeados. Nenhum órfão.**
