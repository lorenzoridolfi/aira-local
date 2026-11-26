# Inventário — Sonar `Aira-Plataform-Dev-Api-Gateway`

Levantamento bruto que sustenta a `spec.md`. Tudo aqui foi **medido**, não estimado.
Fontes: API do `sonarlab.mjv.com.br` (token do usuário), `aws codebuild`/`aws codepipeline`
(perfil `aws_aira_plataform`), e execução local da suíte.

Data da coleta: **2026-08-04**.
Commit analisado: `d624a7eb` (idêntico em `develop` e `origin/homolog` — sem drift em `apps/api-gateway/`).

---

## 0. Estado do CI — a análise está PARADA

| Fato | Evidência |
| --- | --- |
| Última análise publicada | `2026-07-30T03:58:40Z`. Só existem **2 análises** no histórico do projeto. |
| `source.buildspec` do CodeBuild `API-GATEWAY` | `apps/api-gateway/buildspec.yml` |
| O arquivo existe no repo? | **Não.** Ausente em `origin/develop`, `origin/homolog` e `origin/main`. |
| Último build (#33, 30/07 00:57) | `FAILED` na fase `PRE_BUILD` |
| Motivo | `Error while executing command: sonar-scanner … -Dsonar.qualitygate.wait=true …. Reason: exit status 1` |
| Estado do pipeline `API-GATEWAY` | Source ✅ → Build ❌ → deploy (último sucesso 28/07 17:18). Todas as transições **habilitadas**. |
| Env vars do projeto CodeBuild | `[]` — `SONAR_TOKEN`/`SONAR_URL` vinham do bloco `env.secrets-manager` do buildspec inline (`sonar/auth`). |

**Duas falhas empilhadas, nesta ordem:**

1. O build #33 morreu porque `-Dsonar.qualitygate.wait=true` roda em `pre_build` e o gate está em ERROR → `exit 1` derruba a fase antes do `docker build`.
2. Depois disso a infra trocou o ponteiro para um arquivo que **não existe**. O próximo build morre antes, em `DOWNLOAD_SOURCE`, com `YAML_FILE_ERROR`. Mesmo modo de falha já visto em `FRONTEND` e `API-PERSONAS`.

**Consequência:** nenhuma correção de código chega ao Sonar enquanto o `buildspec.yml` não existir no repositório. Não há pedido à infra a fazer — o ponteiro já está correto; falta o arquivo.

### Buildspec inline do build #33 (recuperado do registro do build, para rollback)

```yaml
version: 0.2
env:
  secrets-manager:
    SONAR_TOKEN: "sonar/auth:SONAR_TOKEN"
    SONAR_URL: "sonar/auth:SONAR_URL"
phases:
  install:
    runtime-versions:
      nodejs: 24
    commands:
      - npm install -g sonar-scanner
      - yum update -y && yum install -y jq
  pre_build:
    commands:
      - sonar-scanner -Dsonar.projectKey=Aira-Plataform-Dev-Api-Gateway -Dsonar.sources=apps/api-gateway/src -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.javascript.lcov.reportPaths=apps/api-gateway/coverage/lcov.info -Dsonar.qualitygate.wait=true -Dsonar.scm.disabled=true
      - aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin 546494700342.dkr.ecr.us-east-1.amazonaws.com
  build:
    commands:
      - docker build -f apps/api-gateway/Dockerfile -t 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE .
  post_build:
    commands:
      - docker push 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE
      - echo "[{\"name\":\"$CONTAINER_SERVICE\",\"imageUri\":\"546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE\"}]" > imagedefinitions.json
artifacts:
  files:
    - '**/*'
  name: dev-backend-build-artifact
  discard-paths: no
```

Dois defeitos além do `qualitygate.wait`:

- **Nenhum comando roda a suíte.** `-Dsonar.javascript.lcov.reportPaths=apps/api-gateway/coverage/lcov.info` aponta para um arquivo que build nenhum gera → cobertura publicada = 0,0%.
- **`sonar.tests` ausente.** Com `-Dsonar.sources=apps/api-gateway/src` e nada mais, os 13 arquivos `*.spec.ts` entram como **código de produção**.

---

## 1. Quality gate — `Sonar way (legacy)` (default), status `ERROR`

`new_code` period: `PREVIOUS_VERSION`, marco em `2026-07-30T03:56:56Z`.

| Condição | Operador | Limite | Atual | Status |
| --- | --- | --- | --- | --- |
| `coverage` | LT | 80 | **0.0** | ❌ ERROR |
| `duplicated_lines_density` | GT | 3 | **8.4** | ❌ ERROR |
| `security_hotspots_reviewed` | LT | 100 | **0.0** | ❌ ERROR |
| `software_quality_high_issues` | GT | 0 | **12** | ❌ ERROR |
| `software_quality_medium_issues` | GT | 0 | **4** | ❌ ERROR |
| `software_quality_reliability_rating` | GT | 1 | **3 (C)** | ❌ ERROR |
| `software_quality_security_rating` | GT | 1 | **5 (E)** | ❌ ERROR |
| `new_reliability_rating` | GT | 1 | 1 | ✅ OK |
| `new_security_rating` | GT | 1 | 1 | ✅ OK |
| `new_maintainability_rating` | GT | 1 | 1 | ✅ OK |
| `new_software_quality_high_issues` | GT | 0 | 0 | ✅ OK |
| `new_software_quality_medium_issues` | GT | 0 | 0 | ✅ OK |
| `software_quality_maintainability_rating` | GT | 1 | 1 | ✅ OK |

**7 condições em ERROR.** Nenhuma delas é de *new code* — todas são `overall`.

### Medidas do projeto

| Métrica | Valor |
| --- | --- |
| `ncloc` | 1918 |
| `lines` | 2611 |
| `coverage` / `line_coverage` | 0.0 / 0.0 |
| `uncovered_lines` | 981 |
| `duplicated_lines_density` | 8.4 |
| `bugs` (legado) | 0 |
| `vulnerabilities` (legado) | 1 |
| `code_smells` (legado) | 29 |
| `security_hotspots` | 12 (0 revisados) |
| `sqale_index` | 120 min |
| `complexity` / `cognitive_complexity` | 382 / 93 |

Nenhuma configuração no nível do projeto (`api/settings/values` retorna `settings: []`) — tudo veio dos `-D` da linha de comando.

---

## 2. As 30 issues abertas

### 2.1 HIGH — 12 (todas `typescript:S3735`, "Remove this use of the `void` operator", exceto onde indicado)

| Arquivo | Linhas |
| --- | --- |
| `src/app.ts` | 129, 151, 166, 182, 197, 211, 225 (7) |
| `src/errors/error-handler.ts` | 29, 37, 45 (3) |
| `src/plugins/correlation-id.ts` | 29 (1) |
| `src/__tests__/error-handler.spec.ts` | 23 (1) — **arquivo de teste** |

> ⚠️ Em todos os casos o `void` prefixa uma chamada a `reply.*`. `FastifyReply` é *thenable* no Fastify v5 — remover o `void` cru muito provavelmente acorda `@typescript-eslint/no-floating-promises`. Qualquer correção tem que manter `pnpm lint` verde; isso não é opcional.

### 2.2 MEDIUM — 4

| Regra | Arquivo:linha | Mensagem |
| --- | --- | --- |
| `typescript:S7721` | `src/__tests__/documents-upload.spec.ts:28` | Mover `buildMultipart` para o escopo externo — **teste** |
| `typescript:S3358` | `src/config/secret-loader.ts:35` | Extrair o ternário aninhado (`AWS_SECRET_ARN ? … : AWS_SECRET_NAME ? … : null`) |
| `typescript:S7785` | `src/server.ts:42` | Preferir top-level await a `start().catch(…)` |
| `typescript:S7773` | `src/routes/documents/upload.route.ts:32` | Preferir `Number.NaN` a `NaN` — **impacto `RELIABILITY:MEDIUM`, é a origem do rating C** |

### 2.3 LOW / INFO — 13

| Regra | Arquivo:linha | Nota |
| --- | --- | --- |
| `typescript:S7781` ×3 | `__tests__/auth-verify.spec.ts:30,31,32` | `replaceAll` — teste; impacto `RELIABILITY:LOW` |
| `typescript:S7781` ×3 | `__tests__/tenant-context.spec.ts:31,32,33` | idem — teste |
| `typescript:S4325` ×2 | `__tests__/squad-sse-stream.spec.ts:82`, `__tests__/error-handler.spec.ts:55` | asserção redundante — teste |
| `typescript:S4325` | `src/server.ts:31` | `env[key as UpstreamUrlKey]` — **produção** |
| `typescript:S6551` ×2 | `__tests__/health.spec.ts:57,72` | `String(input)` de `Request` — teste |
| `typescript:S1135` ×2 | `src/plugins/auth.helpers.ts:5,150` | TODOs do bypass multi-tenant — **produção** |

### 2.4 VULNERABILITY — 1 (a causa do rating de segurança E)

| Regra | Arquivo:linha | Mensagem |
| --- | --- | --- |
| `typescript:S6437` (`SECURITY:BLOCKER`) | `src/__tests__/auth-verify.spec.ts:59` | "Revoke and change this password, as it is compromised." |

O trecho é `crypto.createHmac('sha256', 'attacker-secret')` dentro do helper `sign()` — **um teste de segurança que assina com chave errada de propósito**, para provar que o gateway rejeita HS256. Não há segredo real. Um único achado em arquivo de teste está segurando `software_quality_security_rating` em **E**.

### 2.5 Distribuição produção × teste

| | Produção | Teste | Total |
| --- | --- | --- | --- |
| HIGH | 11 | 1 | 12 |
| MEDIUM | 3 | 1 | 4 |
| LOW/INFO | 3 | 10 | 13 |
| VULNERABILITY | 0 | **1** | 1 |
| **Total** | **17** | **13** | **30** |

---

## 3. Os 12 security hotspots — 11 de 12 são de teste

| Prob. | Regra | Arquivo:linha | Categoria |
| --- | --- | --- | --- |
| MEDIUM | `typescript:S5852` | `src/plugins/auth.helpers.ts:94` | `dos` — regex com backtracking super-linear |
| LOW ×6 | `typescript:S5332` | `src/__tests__/auth.helpers.spec.ts:111,117,123,124,129,130` | `encrypt-data` — `http://` |
| LOW ×5 | `typescript:S5332` | `src/config/secret-loader.spec.ts:102,105,106,112,113` | `encrypt-data` — `http://` |

O único hotspot de produção é a linha 94 de `auth.helpers.ts`:

```ts
const prefix = '/' + basePath.replace(/^\/+/, '').replace(/\/+$/, '');
```

`basePath` vem de `env.GATEWAY_BASE_PATH` — **configuração**, não entrada de request. A superfície de ataque real é praticamente nula, mas o hotspot precisa de veredito explícito (revisado como *Safe* ou reescrito sem quantificador ilimitado).

Os 11 `http://` são URLs de upstream *fake* em `127.0.0.1` dentro de testes.

**Nota de mecânica do gate** (já medida em outro projeto deste repo): quando a contagem de hotspots chega a zero, a métrica `security_hotspots_reviewed` fica **ausente** e a condição some do gate — o gate passa. Isso é um efeito colateral, não deve virar a estratégia.

---

## 4. Duplicação 8,4% — 100% em arquivos de teste

| Arquivo | Linhas dup. | Blocos | Densidade | ncloc |
| --- | --- | --- | --- | --- |
| `src/__tests__/auth.helpers.spec.ts` | 93 | 6 | 26,9% | 279 |
| `src/__tests__/tenant-context.spec.ts` | 39 | 3 | 19,3% | 164 |
| `src/__tests__/personas-prefix.spec.ts` | 35 | 2 | **59,3%** | 35 |
| `src/__tests__/squad-prefix.spec.ts` | 35 | 2 | **59,3%** | 35 |
| `src/__tests__/gateway-app-token.spec.ts` | 18 | 1 | 31,6% | 36 |

**Zero linhas duplicadas em código de produção.**

`personas-prefix.spec.ts` e `squad-prefix.spec.ts` são gêmeos deliberados: mesmo arranjo (upstream-echo Fastify em porta efêmera, `GATEWAY_BASE_PATH=/api`, três asserções de path), trocando apenas `API_PERSONAS_URL`/`/personas` por `API_AI_SQUAD_URL`/`/squad`. É paralelismo legítimo de teste de regressão, não copiar-e-colar descuidado.

---

## 5. Cobertura — 0,0% publicado × 83,65% real

Suíte executada em `d624a7eb`, Node 24.15.0, `vitest 4.1.4` local do app:

```
Test Files  13 passed (13)
Tests       127 passed (127)
Duration    3.10s
```

Cobertura com `--coverage.include='src/**' --coverage.exclude='src/**/*.spec.ts'`:

| | % |
| --- | --- |
| Statements | 82,13 (239/291) |
| Branches | 81,18 (151/186) |
| Functions | 71,18 (42/59) |
| **Lines** | **83,65 (220/263)** |

Por arquivo (linhas):

| Arquivo | % linhas | Descobertas |
| --- | --- | --- |
| `src/server.ts` | **0** | 6-44 |
| `src/routes/documents/upload.schema.ts` | **0** | 3-13 |
| `src/errors/app-error.ts` | 63,63 | 15-16, 30-31 |
| `src/errors/error-handler.ts` | 80 | 36-38 |
| `src/services/upstream-uploader.ts` | 77,77 | 44, 50 |
| `src/app.ts` | 80,39 | …182, 197, 211, 225 |
| `src/config/env.ts` | 81,81 | 64-65 |
| `src/config/secret-loader.ts` | 93,33 | 13-14 |
| `src/plugins/*` | 100 | — |

A cobertura de linha real **já passa** o limite de 80 do gate. Os 0,0% do Sonar são inteiramente artefato de CI: build nenhum gerou `lcov.info`.

> Atenção: o número que o Sonar publica não vai bater exatamente com o do v8 (o Sonar conta linhas executáveis com critério próprio, e `ncloc` muda quando `sonar.tests` for declarado). A margem sobre 80% é de ~3,6 pontos — apertada. É por isso que a verificação tem que ser feita contra uma análise real, não contra o relatório do vitest.

---

## 6. Ferramental existente que a spec vai reusar

| Recurso | Onde | Estado |
| --- | --- | --- |
| SonarQube local (26.2, paridade exata com o sonarlab) | `docker-compose.yml`, profiles `sonar` / `sonar-scan` | funcionando |
| `pnpm sonar:up|scan|gate|status|reset` | `scripts/dev/sonar-local.mjs` | funcionando |
| Alvos de scan local | `TARGETS` em `sonar-local.mjs`: `web`, `api-ai-squad`, `api-personas` | **sem `api-gateway`** |
| Serviços scanner do compose | `sonar-scanner`, `sonar-scanner-squad`, `sonar-scanner-personas` | **sem o do gateway** |
| `sonar-project.properties` versionado | `apps/web`, `apps/api-ai-squad`, `apps/api-personas-sinteticas-quali` | **sem o do gateway** |
| `buildspec.yml` versionado | `apps/web`, `apps/api-ai-squad`, `apps/api-personas-sinteticas-quali` | **sem o do gateway** |
| Guarda de buildspec | `pnpm sonar:check-buildspec` (`scripts/dev/sonar-buildspec-check.mjs`) | existe |

O gateway é o **único** dos quatro serviços com projeto no sonarlab que não tem nem `buildspec.yml` nem `sonar-project.properties` versionados, nem alvo de scan local.

---

## 7. Dois bloqueadores no caminho do build (medidos em `d624a7eb`)

### 7.1 🔴 `pnpm-lock.yaml` dessincronizado derruba o `docker build` do gateway

```
$ pnpm install --frozen-lockfile
ERR_PNPM_OUTDATED_LOCKFILE  pnpm-lock.yaml is not up to date with <ROOT>/apps/api-app/package.json
```

Causa: `apps/api-app/package.json:75` declara `@vitest/coverage-v8: ^4.1.4` e o lockfile não tem a entrada nos specifiers.

| Arquivo | Flag | Efeito |
| --- | --- | --- |
| `apps/api-gateway/Dockerfile:13` e `:40` | `--frozen-lockfile` | 🔴 falha |
| `apps/api-app/Dockerfile:13` e `:62` | `--frozen-lockfile` | 🔴 falha |
| `apps/web/Dockerfile:22` | `--frozen-lockfile=false` | ✅ imune |

Consequência para esta spec: mesmo com o `buildspec.yml` correto no lugar, o `docker build` do gateway morre no `pnpm install` antes do `docker push`. O deploy **não volta** só com o buildspec.

Conserto: `pnpm install` na raiz e commitar o lockfile (diff de ~4 linhas; sobe o `vite` de 6.4.2 para 7.3.3 na chave do vitest — verificar antes). Conserta também o api-app, de tabela.

### 7.2 `@vitest/coverage-v8` e `test:coverage` ausentes no gateway

```
$ grep -rn '"@vitest/coverage-v8"' --include=package.json
apps/web/package.json:74:    "@vitest/coverage-v8": "4.1.5",
apps/api-app/package.json:75:    "@vitest/coverage-v8": "^4.1.4",
```

`apps/api-gateway/package.json` **não declara** o provider, e não tem script `test:coverage` (só `test`). A execução local de cobertura funcionou por resolução transitiva (`auto-install-peers=true` no `.npmrc`, com `shamefully-hoist=false`) — dependência não declarada. O harness local espera `pnpm --filter <app> run test:coverage`, convenção dos três alvos existentes.
