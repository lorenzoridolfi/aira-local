# Inventário — Sonar do api-gateway, recorte *new code*

Tudo aqui foi **medido**, não inferido, exceto onde marcado como hipótese.

- **Instância**: `https://sonarlab.mjv.com.br`
- **Projeto**: `Aira-Plataform-Dev-Api-Gateway`
- **Análise**: `c83bf91c-b8fb-45c5-86c4-29dd0601d7b5` — `2026-08-05T01:33:53+0000`, `detectedCI: AwsCodeBuild`
- **Análise anterior (baseline)**: `30f22b13-…` — `2026-07-30T03:56:56+0000`
- **Quality gate**: `Sonar way (legacy)` (default), 14 condições
- **New code period**: `PREVIOUS_VERSION`, `inherited: true`, baseline `2026-07-30T03:56:56+0000`
- **Commit local equivalente**: `02bb9845` (`origin/develop`), worktree `Plataform-sonar-gateway-new`

Coletado via `api/qualitygates/project_status`, `api/measures/component`,
`api/measures/component_tree`, `api/issues/search`, `api/sources/lines`,
`api/new_code_periods/show`, `api/settings/values`, `api/project_analyses/search`.

---

## 1. Estado do gate: ERROR, 12 de 14 condições OK

| Condição | Valor | Limite | Status |
| --- | ---: | ---: | :---: |
| `new_maintainability_rating` | **2 (B)** | ≤ 1 (A) | ❌ |
| `new_coverage` | **61,7** | ≥ 80 | ❌ |
| `coverage` | 84,7 | ≥ 80 | ✅ |
| `new_reliability_rating` | 1 | ≤ 1 | ✅ |
| `new_security_rating` | 1 | ≤ 1 | ✅ |
| `new_duplicated_lines_density` | 0,0 | ≤ 3 | ✅ |
| `duplicated_lines_density` | 0,0 | ≤ 3 | ✅ |
| `new_software_quality_high_issues` | 0 | 0 | ✅ |
| `new_software_quality_medium_issues` | 0 | 0 | ✅ |
| `software_quality_high_issues` | 0 | 0 | ✅ |
| `software_quality_medium_issues` | 0 | 0 | ✅ |
| `software_quality_maintainability_rating` | 1 | ≤ 1 | ✅ |
| `software_quality_reliability_rating` | 1 | ≤ 1 | ✅ |
| `software_quality_security_rating` | 1 | ≤ 1 | ✅ |

**Comparação com 30/07** (registro do evento `QUALITY_GATE Failed` daquela análise): reprovavam
`Security Hotspots Reviewed`, `Coverage`, `Duplicated Lines`, `High Severity Issues`,
`Medium Severity Issues`, `Reliability Rating` e `Security Rating` — 7 condições, todas
*overall*. **Todas as 7 fecharam.** O que sobrou é exclusivamente *new code*.

⚠️ `security_hotspots_reviewed` **não aparece mais na lista de condições**: com
`security_hotspots = 0` a métrica fica ausente e a condição some do resultado — ela passa por
ausência de dado, não por revisão.

---

## 2. Métricas de *new code*

| Métrica | Valor |
| --- | ---: |
| `new_lines` | 92 |
| `new_lines_to_cover` | 42 |
| `new_uncovered_lines` | 20 |
| `new_conditions_to_cover` | 18 |
| `new_uncovered_conditions` | 3 |
| `new_line_coverage` | 52,4 % |
| `new_branch_coverage` | 83,3 % |
| **`new_coverage`** | **61,7 %** |
| `new_violations` | 3 |
| `new_technical_debt` | 21 min |
| `new_sqale_debt_ratio` | 5,6338 % |
| `new_software_quality_low_issues` | 3 |
| `new_software_quality_medium_issues` / `high` / `info` | 0 / 0 / 0 |
| `new_security_hotspots` | 0 |

**A conta do `new_coverage`** — não é cobertura de linha, é
`(linhas cobertas + condições cobertas) / (linhas + condições)`:

```
(42 - 20) + (18 - 3)     22 + 15     37
────────────────────  =  ───────  =  ──  =  61,67 %
      42 + 18               60       60
```

**Para 80 %**: ≥ 48 dos 60 elementos cobertos ⇒ **no máximo 12 descobertos**.
Hoje são **23**. Faltam **11 elementos**.

### Onde estão os 23 elementos descobertos de *new code*

| Arquivo | new_lines | a cobrir | linhas desc. | cond. desc. | **peso** | new_coverage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `src/server.ts` | 44 | 13 | 13 | 2 | **15** | 0,0 % |
| `src/app.ts` | 7 | 7 | 6 | 0 | **6** | 33,3 % |
| `src/errors/error-handler.ts` | 3 | 3 | 1 | 0 | **1** | 66,7 % |
| `src/routes/documents/upload.route.ts` | 1 | 1 | 0 | 1 | **1** | 66,7 % |
| `src/plugins/auth.helpers.ts` | 7 | 5 | 0 | 0 | 0 | 100 % |
| `src/config/secret-loader.ts` | 14 | 6 | 0 | 0 | 0 | 100 % |
| `src/config/upstream-origin.ts` | 9 | 4 | 0 | 0 | 0 | 100 % |
| `src/config/env.ts` | 6 | 2 | 0 | 0 | 0 | 100 % |
| `src/plugins/correlation-id.ts` | 1 | 1 | 0 | 0 | 0 | 100 % |
| | **92** | **42** | **20** | **3** | **23** | **61,7 %** |

⭐ **`server.ts` sozinho é 15 dos 23.** Cobri-lo leva a sobra para 8 ≤ 12 ⇒ 86,7 %.
Cobrir **todo o resto** (8 elementos) e deixar `server.ts` de fora dá 15 descobertos ⇒ **75 %,
ainda reprovado**. Não existe caminho para 80 % que não passe por `server.ts`.

---

## 3. As 3 issues de *new code*

Todas `MINOR` / `CODE_SMELL` / impacto `MAINTAINABILITY:LOW`, todas `status=OPEN`.

| Regra | Local | Débito | Mensagem |
| --- | --- | ---: | --- |
| `typescript:S6606` | `src/config/env.ts:80` | 5 min | Prefer `??=` instead of an assignment expression |
| `typescript:S1874` | `src/errors/error-handler.ts:16` | 15 min | `'aborted' is deprecated` |
| `typescript:S4325` | `src/services/upstream-uploader.ts:47` | 1 min | This assertion is unnecessary… |

⭐ **`creationDate` das três = `2026-08-05T01:33:53+0000`** — nasceram *nesta* análise.

⭐ **Duas delas não estão em linha nova.** `api/sources/lines` mostra
`upstream-uploader.ts` com **0 de 58** linhas `isNew`, e as linhas novas de `env.ts` são
70–75 (a issue está na 80). Elas contam como *new code* porque a **issue** é nova, não a linha.

**Hipótese para o surgimento** (não verificada): as três regras são *type-aware*
(`prefer-nullish-coalescing`, `deprecation`, `no-unnecessary-type-assertion`). O
`sonar-project.properties` versionado pela MR !312 passou a declarar
`sonar.typescript.tsconfigPath=tsconfig.json` e a rodar o scanner de dentro de
`apps/api-gateway`; antes o scan corria da raiz do monorepo com
`-Dsonar.sources=apps/api-gateway/src` e nenhum tsconfig resolvido. **Teste que confirma**:
escanear a instância local com e sem `sonar.typescript.tsconfigPath` e comparar a contagem
dessas três regras.

**Consequência**: no próximo scan, `creationDate < baseline` ⇒ elas saem do recorte de
*new code* mesmo sem correção — mas permanecem em `violations` (hoje 5).

---

## 4. Débito de manutenibilidade — por que B com 21 minutos

`api/settings/values` na instância:

```
sonar.technicalDebt.developmentCost = 5      (parentValue = 30, o default do produto)
sonar.technicalDebt.ratingGrid     = 0.05,0.1,0.2,0.5   (herdado)
sonar.multi-quality-mode.enabled   = true
```

⭐ **O custo de desenvolvimento está em 5 min/linha, um sexto do default.** O denominador do
`sqale_debt_ratio` encolhe 6×, e o `new_sqale_debt_ratio` sai em **5,6338 % > 5 %** ⇒ rating
**B**. Com o default de 30 min/linha o mesmo débito daria ≈ 0,94 % ⇒ **A**.

O orçamento para manter rating A em *new code* é
`5 % × 5 min × (linhas novas)` = **0,25 min de débito por linha nova**. Uma única issue de
15 min só cabe em A se a MR trouxer ≥ 60 linhas de código novo. Na prática o alvo operacional
é **zero issues em new code** — não "poucas".

⚠️ Isso é configuração **do servidor**, vale para todos os projetos da instância e não está
versionada em lugar nenhum deste repositório.

Contraste: `sqale_debt_ratio` *overall* = 0,5 % ⇒ A. O overall tem 785 ncloc de denominador;
o new code tem ~75. É a mesma dívida medida contra bases 10× diferentes.

---

## 5. `server.ts` — o arquivo inteiro marcado como novo

`api/sources/lines` sobre `src/server.ts`: **44 de 44 linhas com `isNew: true`**.
O diff real contra o commit da análise anterior (`d177af49`) é de **16 adições e 12 remoções**.

Nos demais arquivos o casamento por *hash* de linha funcionou e só as linhas alteradas ficaram
marcadas:

| Arquivo | linhas do arquivo | `isNew` | diff real |
| --- | ---: | ---: | --- |
| `src/server.ts` | 44 | **44** | 16 + / 12 − |
| `src/errors/error-handler.ts` | 51 | 3 (L29, L37, L45) | 3 + / 3 − |
| `src/config/env.ts` | 84 | 6 (L70–L75) | 6 + / 1 − |
| `src/services/upstream-uploader.ts` | 58 | **0** | não tocado |

**Causa não determinada.** O buildspec passa `-Dsonar.scm.disabled=true`, então não há *blame*
e o recorte de código novo vem do casamento de *hashes* de linha entre análises. `server.ts`
é o único arquivo cujo bloco mudou o bastante para o casamento falhar por inteiro — mas isso é
leitura do comportamento, não confirmação. **Importa porque define o risco**: se um arquivo
pode ser inteiramente remarcado ao ser tocado, encostar em qualquer arquivo com cobertura baixa
joga *o arquivo todo* dentro do `new_coverage`.

---

## 6. Dívida *overall* — o que reprova as MRs seguintes

Não pesa no gate de hoje (o `coverage` overall está em 84,7 % com 4,7 pontos de folga), e é
exatamente o que reprova o `new_coverage` da próxima MR que encostar nesses arquivos.

| Arquivo | ncloc | cov % | linhas desc. | cond. desc. |
| --- | ---: | ---: | ---: | ---: |
| `src/server.ts` | 31 | **0,0** | 13 | 2 |
| `src/routes/documents/upload.schema.ts` | 15 | **0,0** | 2 | – |
| `src/errors/app-error.ts` | 27 | 63,6 | 4 | – |
| `src/services/upstream-uploader.ts` | 44 | 72,7 | 2 | 1 |
| `src/routes/documents/upload.route.ts` | 69 | 76,7 | 4 | 6 |
| `src/config/env.ts` | 58 | 77,8 | 2 | 2 |
| `src/app.ts` | 178 | 79,7 | 10 | 4 |
| `src/errors/error-handler.ts` | 34 | 87,1 | 3 | 1 |
| `src/config/secret-loader.ts` | 87 | 89,6 | 2 | 5 |
| `src/plugins/tenant-context.ts` | 33 | 89,5 | 0 | 4 |
| `src/plugins/block-internal.ts` | 9 | 90,9 | 0 | 1 |
| `src/plugins/correlation-id.ts` | 21 | 86,7 | 0 | 2 |
| `src/plugins/auth.ts` | 63 | 96,2 | 0 | 1 |
| `src/plugins/auth.helpers.ts` | 91 | 98,2 | 0 | 2 |
| `src/config/constants.ts` | 18 | 100 | 0 | – |
| `src/config/upstream-origin.ts` | 7 | 100 | 0 | 0 |
| **projeto** | **785** | **84,7** | **42** | **31** |

### Linhas descobertas, nominalmente

**`src/server.ts`** — L7, L8, L10, L11 (config do `pino`), L15, L17, L21 (`start()`: secret,
log de `StartupConfig`, montagem do mapa de upstreams), L27, L28 (`buildApp` + `listen`),
L38, L39, L41, L42 (o `try { await start() } catch { console.error; process.exit(1) }`).
Nenhum teste importa este módulo.

**`src/app.ts`** — L76, L77 (`authPlugin` e `tenantContextPlugin`, registrados só quando
`NODE_ENV !== 'test'` — os testes nunca entram aqui), L92 (`done(null, payload)` do
`addContentTypeParser`), L151, L162, L166, L182, L197, L211, L225 (os `onError` dos proxies,
todos `reply.status(502).send({ code: 'UPSTREAM_UNAVAILABLE' })`, e o
`rewriteRequestHeaders`). Condições parciais em L27 (`'ok' : 'degraded'`), L40
(`req.url ?? '/'`), L60 (`CORS_ORIGIN === '*'`), L75.

**`src/errors/error-handler.ts`** — L36, L37, L38: o ramo inteiro de
`statusCode === 413 || code === 'FST_REQ_FILE_TOO_LARGE'`. **L37 é linha nova e descoberta** —
é o único elemento de *new code* deste arquivo.

**`src/routes/documents/upload.route.ts`** — L21 (`UploadValidationError` por campo ausente),
L34–L35 (`x-file-size` ausente/inválido), L70 (`UploadTooLargeError` por stream truncado);
condições parciais em L20, L32, L33, L69.

**`src/errors/app-error.ts`** — L15, L16 (`UploadValidationError`: `code` e `httpStatus`),
L30, L31 (`UpstreamError`: idem). Nenhuma das duas classes é instanciada em teste.

**`src/routes/documents/upload.schema.ts`** — L3 e L13: `UploadSuccessSchema` e
`UploadErrorSchema` nunca são avaliados por teste.

**`src/config/env.ts`** — L64, L65: o ramo de `safeParse` falho (`console.error` +
`process.exit(1)`).

**`src/services/upstream-uploader.ts`** — L44 (`throw new UpstreamError` de falha de conexão),
L50 (`throw` de resposta ≥ 400).

---

## 7. Pré-existências que valem para esta spec

- **Suíte**: 13 arquivos `*.spec.ts` (12 em `src/__tests__/`, mais
  `src/config/secret-loader.spec.ts`), 131 testes na última contagem registrada. O
  `sonar-project.properties` declara `sonar.test.inclusions=src/**/*.spec.ts` — arquivo de
  teste não é medido por regra `scope=MAIN` **e não conta como código novo**.
- **`buildspec.yml`**: `pnpm --filter api-gateway run test:coverage` é **bloqueante**; o
  `sonar-scanner` **não** usa `sonar.qualitygate.wait` (deliberado — o gate é sinal, não
  portão de deploy). Um teste que falhe derruba o build antes do `docker build`.
- **TypeScript**: `@aira/tsconfig/base.json` tem `strict: true` e
  `noUncheckedIndexedAccess: true`; `node.json` fixa `target: ES2022` (portanto `??=` é
  suportado). O `tsc` deste serviço é mais rígido que o do `apps/web`.
- **Pipeline**: os 6 projetos do CodeBuild disparam de `homolog`, não de `develop`. Uma MR
  para `develop` **não** gera análise nova no painel.
---

## 8. RESULTADO — medido em 2026-08-05 na instância local (paridade 26.2)

Branch `spec/sonar-api-gateway-newcode`, 10 commits sobre `origin/develop` (`02bb9845`).

### Cobertura e issues

| Métrica | Baseline (04/08) | **Depois** |
| --- | ---: | ---: |
| `line_coverage` | 85,40 % | **99,30 %** |
| `coverage` (linhas + condições — a métrica do gate) | 84,7 % | **97,10 %** |
| `violations` | 5 | **2** |
| `S6606` + `S1874` + `S4325` | 3 | **0** |
| `software_quality_high_issues` / `medium` | 0 / 0 | 0 / 0 |
| `security_hotspots` | 0 | **0** |
| `duplicated_lines_density` | 0,0 | **0,0** |
| Suíte | 14 arquivos / 131 testes | **21 arquivos / 183 testes** |
| `ncloc` | 785 | 786 |

As 2 `violations` restantes são as duas `S1135` (TODO) de `auth.helpers.ts:5` e `:156` —
severidade `INFO`, declaradas fora de escopo na spec, sem efeito em condição alguma do gate.

### Por arquivo

| Arquivo | Antes | Depois |
| --- | ---: | ---: |
| `src/server.ts` | **0,0 %** | **100 %** |
| `src/routes/documents/upload.schema.ts` | **0,0 %** | **100 %** |
| `src/errors/app-error.ts` | 63,6 % | **100 %** |
| `src/services/upstream-uploader.ts` | 72,7 % | **100 %** |
| `src/routes/documents/upload.route.ts` | 76,7 % | **100 %** (linha e branch) |
| `src/config/env.ts` | 77,8 % | **100 %** |
| `src/app.ts` | 79,7 % | **100 %** de linha, 93,75 % de branch |
| `src/errors/error-handler.ts` | 87,1 % | **100 %** |
| `src/plugins/tenant-context.ts` | 89,5 % | 96,3 % |

### Custo em código de produção: 3 linhas

`git diff origin/develop...HEAD -- apps/api-gateway/src` fora de `__tests__`:
`env.ts:80` (`_env ??= loadEnv()`), `error-handler.ts:22` (`const clientGone = …`, mais a
condição do `if`) e `upstream-uploader.ts:47` (remoção do `as unknown`). **As três confirmadas
cobertas no `lcov.info`**: 332, 15 e 6 *hits* respectivamente. Nenhuma linha de produção
adicionada ou movida está fora do lcov — condição para o merge não reprovar o `new_coverage`
do próprio scan seguinte.

### Verificações de gate

- `pnpm --filter api-gateway run typecheck` → 0 (o `tsc` roda com `strict` e
  `noUncheckedIndexedAccess`, o scanner do Sonar não).
- `pnpm --filter api-gateway run lint` → **0 erros**, 2 warnings, os mesmos 2
  `consistent-type-imports` pré-existentes (verificado no código intocado). Nenhum warning novo.
- `node scripts/dev/sonar-buildspec-check.mjs --target=api-gateway` → **11/11 OK**.
- `pnpm install --frozen-lockfile` na raiz → íntegro.
- `docker build -f apps/api-gateway/Dockerfile .` → **imagem construída** (201 MB). O
  Dockerfile exige lockfile íntegro nas linhas 13 e 40, e o buildspec usa
  `--frozen-lockfile` puro — se o lockfile tivesse saído de sincronia, falharia aqui.
- Sem `sonar.issue.ignore.multicriteria`, sem `// NOSONAR`, sem *Won't fix*: **zero supressão**.

### O que ficou descoberto, de propósito

`secret-loader.ts:13-14`, `auth.helpers.ts:127,141`, `auth.ts:83` e algumas condições parciais
em `block-internal.ts:13`, `correlation-id.ts:22`, `tenant-context.ts:28,35`. Nenhuma foi
tocada por esta feature, então nenhuma entra no recorte de código novo. `app.ts:40`
(`req.url ?? '/'`) segue como condição parcial — a perna `undefined` não é alcançável por
`inject`.

### Falha intermitente: NÃO reproduziu, e o problema NÃO está resolvido

**30 execuções consecutivas da suíte completa, 30 verdes, `183 passed (183)` em todas** —
contagem idêntica, sem variação. Somadas às ~45 execuções limpas de 04/08 e às 3 do agente de
T5, são ~78 execuções sem reprodução desde o registro original.

⚠️ **Isto não fecha a pendência.** O sintoma original era 1 falha em ~50 execuções e o nome do
teste nunca foi capturado; ausência em 30 tentativas não distingue "corrigido por acaso" de
"ainda lá, mais raro do que a amostra alcança". A suíte segue **bloqueante** no `buildspec.yml`,
e agora é 40 % maior. Se ocorrer, filtre `grep -vE '^\{"level"'` **antes** de qualquer outra
busca — as linhas do `pino` contêm "might not behave as expected" e escondem o bloco
`Failed Tests`.

### O que ainda NÃO foi verificado

O veredito **remoto**. Os 6 pipelines do CodeBuild disparam de `homolog`, não de `develop` — o
painel do `sonarlab` só reflete este trabalho depois do merge `develop` → `homolog`. Tudo acima
foi medido na instância local (paridade 26.2), cuja previsão de `line_coverage` acertou o painel
remoto na medição anterior (85,4 % local × 85,4 % remoto).

⚠️ E o alerta que vale mais que o número: **as duas condições vermelhas passariam sozinhas** no
próximo scan, por caducidade do baseline. O veredito honesto desta feature é
`new_violations = 0` **com** `violations` 5 → 2 e `coverage` 84,7 % → 97,1 % — não a cor do
painel.

---

- 🔴 **Pendência herdada**: falha intermitente de 1 teste em ~50 execuções, registrada em
  2026-08-04 e **nunca identificada** — não se sabe se é pré-existente. Com a suíte
  bloqueante no buildspec, ela derruba um build inteiro quando ocorre. Ao capturar a saída,
  filtre `grep -vE '^\{"level"'` antes de qualquer outro `grep`: as linhas do `pino` contêm
  "might not behave as expected" e entopem a busca pelo bloco `Failed Tests`.
