# Gate do Sonar do api-auth — Tarefas

**Spec**: `.specs/features/sonar-api-auth-gate/spec.md`
**Design**: não existe — e é decisão. Não há arquitetura nova aqui: as escolhas (o que sai do denominador, o que se corrige × o que se suprime, onde mora a configuração do scanner) estão medidas e justificadas na spec, e a implementação é arquivo de CI, arquivo de propriedades e teste. Um `design.md` só repetiria a spec.
**Status**: In Progress — T1–T15 e T17 concluídas em 2026-08-04; T16 dispensada pela medição; **MR !310** aberta para `develop`; T18 fecha quando o painel medir, T19 depois disso

## Estado da execução (2026-08-04)

| Tarefa | Estado | Evidência |
| --- | --- | --- |
| T1 lockfile + coverage-v8 | ✅ | `pnpm install --frozen-lockfile` conclui num `git archive` limpo da branch (falhava em develop) |
| T2 TS2532 | ✅ | `tsc --noEmit` sai 0 (saía 2) |
| T3 cobertura no vitest | ✅ | `coverage/lcov.info` com `SF:` relativo |
| T4 `sonar-project.properties` | ✅ | 10 chaves, `multicriteria` declarado 1× |
| T5 `buildspec.yml` | ✅ | YAML parseia, 4 fases, todos os comandos string, sem `qualitygate.wait` |
| T6 guarda | ✅ | 11/11 no alvo; **reprova** sem o pin (2 falhas) e com a flag (1 falha); `--target=web` segue 11/11 |
| T7 ReDoS | ✅ | 32 KB em < 5 ms; revertendo só a regex, o teste falha |
| T8 4 issues no `src` | ✅ | ramo `valid:true` sem usuário agora coberto |
| T9 6 issues nos specs | ✅ | 100 testes, nenhum apagado |
| T10–T15 cobertura | ✅ | os 6 arquivos-alvo a **100 %** cada |
| T16 restos | ⏭️ **dispensada** | gatilho era medir < 86,30 %; T17 mediu 95,83 % |
| T17 medição | ✅ | `medicao.md` — 95,83 % local, 156 testes |
| T18 painel/pipeline | 🔄 **MR !310** aberta para `develop` | https://gitlab.mjv.com.br/mjv-aira/aira-plataform/-/merge_requests/310 — falta o merge e a promoção a `homolog`, que é o que dispara a análise |
| T19 `qualitygate.wait` | ⏳ | depende de T18 verde |

Suíte: **87 → 156 testes**, 14 → 19 arquivos, `tsc --noEmit` limpo.
**Worktree**: `/Users/user/Projetos/Aira/Plataform-sonar-api-auth`, branch `fix/sonar-api-auth`

---

## Decisões assumidas

As 5 decisões em aberto da spec foram assumidas na recomendação. Se alguma mudar, as tarefas afetadas estão marcadas:

| # | Assumido | Afeta |
| --- | --- | --- |
| D1 | `sonar.qualitygate.wait` **fica fora** desta onda; volta em T19, depois do primeiro deploy verde | T5, T6, T19 |
| D2 | `main.ts` e `**/*.module.ts` **saem** do denominador de cobertura | T4, T17 |
| D3 | `SesMailerClient`/`RedisTokenClient` são **testados**, não removidos | T10, T11 |
| D4 | Alvo de cobertura: **85 % no painel** (⇒ ≥ 86,3 % na medição local, pelo viés de −1,31 pt) | T17 |
| D5 | O conserto do `pnpm-lock.yaml` entra **nesta MR**, em commit separado | T1 |

## Gates

`.specs/codebase/TESTING.md` classifica o `api-auth` como **unit (Vitest), Parallel-Safe: Sim**, gate quick = `cd apps/api-auth && pnpm test`.

| Nível | Comando | Baseline medido hoje |
| --- | --- | --- |
| Quick | `cd apps/api-auth && pnpm test` | **87 testes passando**, 14 arquivos |
| Build | `cd apps/api-auth && pnpm test && pnpm typecheck` | 🔴 **`typecheck` falha** — 2 erros TS2532 em `secret-loader.spec.ts:41,51` (T2 fecha) |
| Cobertura | `pnpm --filter api-auth run test:coverage` + conta `(LH+BRH)/(LF+BRF)` do `coverage/lcov.info` | 80,30 % (83,15 % com as exclusões de D2) |

⚠️ O `pnpm lint` do TESTING.md **não entra em nenhum gate desta onda**: não existe `eslint.config.*` em lugar nenhum do monorepo (conferido na raiz, em `apps/api-auth`, `apps/api-app` e `apps/web`), então `eslint .` sai 2 com "couldn't find an eslint.config file" em qualquer estado do código. Cobrar isso aqui seria pedir um verde impossível.

## Contabilidade da cobertura

Com as exclusões de D2, o denominador tem **445 elementos** (297 linhas + 148 condições) e **75 estão descobertos**. Cada tarefa da Fase 3 declara quantos elementos fecha — a soma tem de bater:

| Alvo | Elementos | Tarefa |
| --- | ---: | --- |
| `ses-mailer.client.ts` | 15 | T10 |
| `redis-token.client.ts` | 12 | T11 |
| `correlation-id.middleware.ts` | 10 | T12 |
| `internal-roles.controller.ts` | 9 | T14 |
| `auth-errors.ts` | 8 | T15 |
| `domain-exception.filter.ts` | 2 | T13 |
| **subtotal Fase 3** | **56** | → restam 19 descobertos = **95,7 % local** |
| restos (`auth.controller` 6, `secret-loader` 4, `app-provision` 4, `env` 3, `jwt-token.service` 1, `csrf.guard` 1) | 19 | T16, só se T17 medir abaixo do alvo |

O alvo (86,3 % local) exige fechar **apenas 14** dos 75. A Fase 3 fecha 56 porque a margem é o objetivo — ver D4.

---

## Execution Plan

### Fase 0 — Desbloqueio (sequencial)

```
T1 → T2
```

### Fase 1 — Configuração da análise (sequencial)

```
T2 → T3 → T4 → T5 → T6
```

### Fase 2 — Correções de código (parcialmente paralela)

```
T6 ──┬→ T7 ──→ T9
     └→ T8 [P]
```

### Fase 3 — Cobertura (paralela)

```
         ┌→ T10 [P]
         ├→ T11 [P]
T9, T8 ──┼→ T12 [P]
         ├→ T13 [P]
         ├→ T14 [P]
         └→ T15 [P]
```

### Fase 4 — Medição e fechamento (sequencial)

```
T10..T15 → T17 → (T16 se abaixo do alvo) → T18 → T19
```

---

## Task Breakdown

### T1: Ressincronizar o `pnpm-lock.yaml` e declarar o `@vitest/coverage-v8`

**What**: Fazer `pnpm install --frozen-lockfile` voltar a passar no workspace, com o `@vitest/coverage-v8` já declarado no `api-auth`.
**Where**: `apps/api-auth/package.json`, `pnpm-lock.yaml`
**Depends on**: None
**Reuses**: `apps/api-app/package.json` (mesma dep, `^4.1.4`), `apps/api-app/vitest.config.ts`
**Requirement**: AUTH-05 (parcial), AUTH-18, AUTH-19

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `apps/api-auth/package.json` declara `@vitest/coverage-v8` em `devDependencies` com a mesma faixa do `api-app` (`^4.1.4`)
- [ ] `git archive HEAD | tar -x -C <tmp> && cd <tmp> && pnpm install --frozen-lockfile --ignore-scripts` conclui **sem `ERR_PNPM_OUTDATED_LOCKFILE`** (hoje falha citando `apps/api-app/package.json`)
- [ ] O diff do `pnpm-lock.yaml` foi lido linha a linha e a subida do `vite` `6.4.2` → `7.3.3` sob a chave do vitest está **explicitamente registrada na mensagem do commit** (atinge `apps/web`, fora do escopo)
- [ ] `cd apps/api-auth && pnpm test` → 87 testes passando (nenhum a menos)

**Tests**: none (mudança de dependência) · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage --coverage.provider=v8 --coverage.reporter=text` imprime a tabela de cobertura em vez de reclamar do provider ausente.
**Commit**: `chore(api-auth): declara @vitest/coverage-v8 e ressincroniza o pnpm-lock`

---

### T2: Fechar os 2 erros de `tsc --noEmit` do `secret-loader.spec.ts`

**What**: Corrigir os dois `TS2532: Object is possibly 'undefined'` que deixam o gate Build vermelho na linha de base.
**Where**: `apps/api-auth/src/config/secret-loader.spec.ts` (linhas 41 e 51)
**Depends on**: T1
**Reuses**: o padrão de acesso a `sendMock.mock.calls` já usado nos demais testes do arquivo
**Requirement**: AUTH-20

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `cd apps/api-auth && pnpm typecheck` sai **0** (hoje sai 2 com os erros em `secret-loader.spec.ts:41,51`)
- [ ] A correção não usa asserção que o TypeScript já saiba ser desnecessária — `typescript:S4325` é uma das issues que esta onda fecha (T9), reintroduzi-la aqui seria trocar de dívida
- [ ] Os testes `AWS_SECRET_NAME das task definitions ECS` e `AWS_SECRET_ARN tem precedência sobre AWS_SECRET_NAME` continuam passando e continuam afirmando o `SecretId` recebido pelo `SecretsManagerClient`
- [ ] `cd apps/api-auth && pnpm test` → 87 testes passando

**Tests**: unit · **Gate**: build
**Verify**: `cd apps/api-auth && pnpm typecheck && echo OK`
**Commit**: `fix(api-auth): fecha os TS2532 do secret-loader.spec`

---

### T3: Configurar a cobertura do vitest e o script `test:coverage`

**What**: Fazer `pnpm --filter api-auth run test:coverage` produzir `coverage/lcov.info` com o mesmo recorte que o Sonar vai medir.
**Where**: `apps/api-auth/vitest.config.ts`, `apps/api-auth/package.json`
**Depends on**: T2
**Reuses**: `apps/api-app/vitest.config.ts` (bloco `coverage` já alinhado ao Sonar), `apps/web/package.json` (nome do script)
**Requirement**: AUTH-05, AUTH-16

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `vitest.config.ts` traz `coverage: { provider: 'v8', reporter: ['text','lcov'], reportsDirectory: 'coverage', include: ['src/**/*.ts'], exclude: ['src/**/*.spec.ts'] }`
- [ ] O `include`/`exclude` do vitest **espelha** o que o `sonar-project.properties` de T4 mede, e o comentário no arquivo diz que os dois andam juntos
- [ ] `package.json` tem `"test:coverage": "vitest run --coverage"`
- [ ] `pnpm --filter api-auth run test:coverage` gera `apps/api-auth/coverage/lcov.info` cujas linhas `SF:` são **relativas** (`src/...`), nunca caminhos absolutos do host — caminho absoluto publica 0,0 % com o arquivo presente
- [ ] `coverage/` continua fora do git (já coberto pelo `.gitignore:10` da raiz — confirmar, não presumir)

**Tests**: none (configuração; o gate roda a suíte inteira) · **Gate**: quick
**Verify**: `head -3 apps/api-auth/coverage/lcov.info` mostra `SF:src/...`; a conta `(LH+BRH)/(LF+BRF)` sobre o arquivo dá ~80,3 % neste ponto.
**Commit**: `test(api-auth): habilita cobertura v8 com lcov alinhado ao Sonar`

---

### T4: Criar o `sonar-project.properties` do api-auth

**What**: Mover toda a configuração do scanner (chave, fontes, testes, lcov, exclusões, supressões) de flags `-D` para arquivo versionado.
**Where**: `apps/api-auth/sonar-project.properties` (novo)
**Depends on**: T3
**Reuses**: `apps/web/sonar-project.properties` (mesmo analisador JS/TS, mesma instância) e `apps/api-ai-squad/sonar-project.properties` (convenção de comentário)
**Requirement**: AUTH-04, AUTH-09, AUTH-11, AUTH-14

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `sonar.projectKey=Aira-Plataform-Dev-Api-Auth` — a grafia é `Plataform` sem o "t", igual à do painel; copiar de outro projeto vai mandar a análise para o lugar errado
- [ ] `sonar.sources=src` e `sonar.javascript.lcov.reportPaths=coverage/lcov.info` — caminhos relativos a `apps/api-auth`, que é o working directory do scanner (T5)
- [ ] `sonar.test.inclusions=src/**/*.spec.ts` — é o que tira os 14 arquivos de teste do código de produção e, com eles, os **12 hotspots `S2068`**
- [ ] `sonar.coverage.exclusions=src/main.ts,src/**/*.module.ts` com comentário dizendo o que cada um é (bootstrap e fiação de DI) e quanto vale (80,30 % → 83,15 %)
- [ ] `sonar.issue.ignore.multicriteria` com **uma** entrada: `typescript:S7785` + `resourceKey=src/main.ts`, comentando que o preset `@aira/tsconfig/nest.json` compila em `module: CommonJS` e top-level await é erro de compilação lá
- [ ] `sonar.sourceEncoding=UTF-8` (o código tem comentário PT-BR acentuado)
- [ ] **Sem** `sonar.qualitygate.wait` no arquivo, com nota dizendo por quê (D1) e que T19 é o lugar dele
- [ ] `multicriteria` é declarado **uma única vez** no arquivo — redeclarar a chave desativa a lista anterior em silêncio

**Tests**: none (configuração de análise) · **Gate**: quick
**Verify**: `node scripts/dev/sonar-buildspec-check.mjs --target=api-auth` (disponível após T6) e, na análise de T18, o log do scanner imprimindo `Project root configuration file: .../apps/api-auth/sonar-project.properties`.
**Commit**: `ci(api-auth): versiona a configuracao do scanner do Sonar`

---

### T5: Criar o `apps/api-auth/buildspec.yml`

**What**: Recriar o buildspec que o CodeBuild `API-AUTH` já aponta e não encontra, agora com teste+cobertura antes da análise.
**Where**: `apps/api-auth/buildspec.yml` (novo)
**Depends on**: T4
**Reuses**: `apps/web/buildspec.yml` (estrutura, `secrets-manager`, pin do scanner, passo não bloqueante de cobertura) e os comandos recuperados dos logs `API-AUTH:fc770a1b` (27/07) e `API-AUTH:51732454` (29/07)
**Requirement**: AUTH-01, AUTH-02, AUTH-03, AUTH-06

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `env.secrets-manager` traz `SONAR_TOKEN: sonar/auth:SONAR_TOKEN` e `SONAR_URL: sonar/auth:SONAR_URL` — o projeto CodeBuild tem `environmentVariables: []` e não vai ganhar nenhuma; sem este bloco o scanner recebe as duas vazias
- [ ] `install` fixa a versão: `npm install -g sonar-scanner@3.1.0` (o pacote `sonar-scanner`, **não** `sonarqube-scanner`), seguido de um `command -v sonar-scanner || echo "[buildspec] AVISO..."` que separa "binário ausente" de "scanner falhou"
- [ ] `pre_build` roda `pnpm install --frozen-lockfile=false` na raiz e, em seguida, `pnpm --filter api-auth run test:coverage || echo "[buildspec] AVISO: coverage/lcov.info NAO foi gerado..."` — **não bloqueante** por decisão (R3.6 da spec): a análise seguir sem cobertura é o pior caso conhecido, nunca uma regressão
- [ ] `build` faz `cd apps/api-auth`, roda `sonar-scanner -Dsonar.host.url=$SONAR_URL -Dsonar.token=$SONAR_TOKEN -Dsonar.scm.disabled=true` — **e nada mais na CLI**; volta à raiz e roda `docker build -f apps/api-auth/Dockerfile -t 546494700342.dkr.ecr.us-east-1.amazonaws.com/$REPO:$IMAGE .`
- [ ] `post_build` faz o login no ECR, o `docker push` e escreve `imagedefinitions.json` **na raiz do source**, no formato `[{"name":"$CONTAINER_SERVICE","imageUri":"...:$REPO:$IMAGE"}]`
- [ ] Bloco `artifacts` inclui `imagedefinitions.json` — a ação de deploy é ECS e lê só esse arquivo; o conteúdo do bloco anterior **não é recuperável do log** e esta é a hipótese explícita, marcada como tal em comentário
- [ ] Comentário no topo registra: o ponteiro que já existia sem arquivo, de onde vieram os comandos (os dois builds citados) e que `REPO`/`IMAGE`/`CONTAINER_SERVICE` chegam da **ação do CodePipeline**, não do projeto CodeBuild
- [ ] **Sem** `-Dsonar.qualitygate.wait=true`, com comentário explicando que foi ele que travou o deploy de 27/07 a hoje e que T19 é o lugar da volta
- [ ] O YAML tem `version: '0.2'` entre aspas e nenhum escalar com `: ` sem aspas (dois-pontos+espaço vira mapa e o comando não executa)

**Tests**: none (o CI não é testável em unidade; a prova é T18) · **Gate**: build
**Verify**: `node -e "require('js-yaml')"` não está disponível — usar `python3 -c "import yaml,sys;yaml.safe_load(open('apps/api-auth/buildspec.yml'))"` para provar que o YAML parseia, e conferir que `phases` tem as 4 fases.
**Commit**: `ci(api-auth): recria o buildspec versionado do CodeBuild API-AUTH`

---

### T6: Ensinar `api-auth` à guarda `sonar-buildspec-check.mjs`

**What**: Acrescentar a entrada `api-auth` ao mapa `ALVOS` da guarda, para que a perda do pin ou a volta do `qualitygate.wait` apareça em revisão.
**Where**: `scripts/dev/sonar-buildspec-check.mjs`
**Depends on**: T5
**Reuses**: a entrada `web` do mesmo `ALVOS` (mesmo pacote `sonar-scanner`, mesmo `reportPaths` de lcov)
**Requirement**: AUTH-15

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `ALVOS['api-auth']` aponta para `apps/api-auth/buildspec.yml` e `apps/api-auth/sonar-project.properties`, com `chaveRemota: 'Aira-Plataform-Dev-Api-Auth'`, `chaveNaCli: false`, `pacote: 'sonar-scanner'`, `cd: 'cd apps/api-auth'`, `coberturaMarca: 'test:coverage'`, `reportPaths: ['sonar.javascript.lcov.reportPaths','coverage/lcov.info']`
- [ ] `node scripts/dev/sonar-buildspec-check.mjs --target=api-auth` sai **0** contra os arquivos de T4/T5
- [ ] O mesmo comando **reprova** (sai ≠ 0) quando o pin `@3.1.0` é removido do buildspec — provado por edição temporária, não por leitura do código
- [ ] O mesmo comando **reprova** quando `-Dsonar.qualitygate.wait=true` é acrescentado ao buildspec
- [ ] `node scripts/dev/sonar-buildspec-check.mjs --target=web` continua saindo 0 (nenhum alvo existente quebrou)

**Tests**: none (script de operação, sem suíte própria no repo) · **Gate**: quick
**Verify**: os dois testes de mutação acima, com `git checkout -- apps/api-auth/buildspec.yml` depois de cada um.
**Commit**: `chore(sonar): guarda do buildspec passa a cobrir o api-auth`

---

### T7: Eliminar o backtracking da validação de e-mail do login

**What**: Trocar `EMAIL_PATTERN` por uma validação de custo linear, com limite de tamanho, e provar o ganho com teste de tempo.
**Where**: `apps/api-auth/src/presentation/auth/auth.controller.ts` (linhas 40 e 93), `apps/api-auth/src/presentation/auth/auth.controller.spec.ts`
**Depends on**: T6
**Reuses**: o `ValidationError` de `domain/errors` já lançado hoje na mesma posição
**Requirement**: AUTH-10

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Um teste novo chamado `rejeita entrada de ataque de 32 KB em menos de 5 ms` usa `'a@' + 'b.'.repeat(16000) + ' '`, mede com `process.hrtime.bigint()` e afirma **< 5 ms** — hoje o mesmo input custa 979,90 ms
- [ ] Testes novos cobrem o limite de tamanho: e-mail acima do limite → `ValidationError`, e o `loginLocal.execute` **não** é chamado
- [ ] Os casos de hoje continuam valendo, com teste nomeado por caso: aceita `alice@customer.com`; rejeita `nao-email`, `a@b`, `@b.com` e `a b@c.com`
- [ ] O teste existente `rejeita e-mail malformado com 422 antes de chamar o use-case` continua passando sem alteração
- [ ] A correção é **em código** — acrescentar `S5852` ao `multicriteria` de T4 reprova esta tarefa
- [ ] `cd apps/api-auth && pnpm test` → 87 + N testes passando (N ≥ 7), nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run src/presentation/auth/auth.controller.spec.ts` — o teste de 32 KB passa; revertendo só a `EMAIL_PATTERN` para a regex antiga, ele falha (prova por mutação, não por gate verde).
**Commit**: `fix(api-auth): valida e-mail sem backtracking no POST /auth/login`

---

### T8: Fechar as 4 issues MEDIUM do código de produção [P]

**What**: Aplicar `S6582` (3 optional chains) e `S3358` (ternário aninhado) preservando comportamento.
**Where**: `apps/api-auth/src/application/auth/login-local.usecase.ts:47`, `apps/api-auth/src/application/auth/refresh-token.usecase.ts:65`, `apps/api-auth/src/infrastructure/redis/redis-token.client.ts:24`, `apps/api-auth/src/config/secret-loader.ts:30`
**Depends on**: T6
**Reuses**: os specs já existentes dos três primeiros arquivos
**Requirement**: AUTH-12

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `login-local.usecase.ts`: `!valid || !user || user.status !== 'active'` → `!valid || user?.status !== 'active'`, e o teste `usuário não-ativo → lança 401 genérico e NÃO emite token nem refresh` continua passando **junto com** um caso novo em que `user` vem `undefined` com `valid: true`
- [ ] `refresh-token.usecase.ts`: mesma transformação, com o caso `user` ausente coberto por teste nomeado
- [ ] `redis-token.client.ts`: `!data || !data['email']` → `!data?.['email']` (a cobertura deste arquivo é responsabilidade de T11)
- [ ] `secret-loader.ts`: o ternário aninhado que escolhe entre `AWS_SECRET_ARN` e `AWS_SECRET_NAME` vira `if`/`else` ou função nomeada, e a precedência do ARN continua provada pelo teste `AWS_SECRET_ARN tem precedência sobre AWS_SECRET_NAME`
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + 2 no mínimo, nenhum teste a menos
- [ ] `cd apps/api-auth && pnpm typecheck` sai 0

**Tests**: unit · **Gate**: build
**Verify**: `cd apps/api-auth && npx vitest run src/application src/config` — os 4 arquivos tocados continuam verdes.
**Commit**: `refactor(api-auth): fecha S6582 e S3358 no codigo de producao`

---

### T9: Fechar as 6 issues dos arquivos de teste

**What**: Aplicar `S2933` (×2), `S4325` (×2), `S7721` e `S4623` nos dois specs afetados.
**Where**: `apps/api-auth/src/infrastructure/redis/redis-refresh-token.store.spec.ts:25,27,97,141`, `apps/api-auth/src/presentation/auth/auth.controller.spec.ts:357,415`
**Depends on**: T7 (mexe no mesmo `auth.controller.spec.ts`)
**Reuses**: —
**Requirement**: AUTH-13

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `store` e `ttl` viram `readonly` em `redis-refresh-token.store.spec.ts`
- [ ] As duas asserções de tipo desnecessárias (linhas 97 e 141) saem sem mudar o que o teste afirma
- [ ] `hostOnlyClear` sai do escopo interno para o escopo do módulo em `auth.controller.spec.ts`
- [ ] O `undefined` redundante da linha 415 sai
- [ ] `cd apps/api-auth && pnpm test` → mesma contagem de T7/T8, **nenhum teste a menos** — issue de teste se "resolve" apagando teste, e é exatamente isso que este critério proíbe
- [ ] `cd apps/api-auth && pnpm typecheck` sai 0

**Tests**: unit · **Gate**: build
**Verify**: `cd apps/api-auth && npx vitest run src/infrastructure/redis src/presentation/auth`.
**Commit**: `test(api-auth): fecha as issues do Sonar nos arquivos de teste`

---

### T10: Cobrir `SesMailerClient` [P]

**What**: Suíte nova para o cliente de e-mail SES — 15 elementos descobertos, o maior bloco.
**Where**: `apps/api-auth/src/infrastructure/mailer/ses-mailer.client.spec.ts` (novo)
**Depends on**: T8, T9
**Reuses**: `apps/api-auth/src/infrastructure/app/app-provision.client.spec.ts` (padrão de mock de cliente externo), `aws-sdk-client-mock` já presente no monorepo (`apps/api-app`)
**Requirement**: AUTH-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Testes nomeados cobrem: envio bem-sucedido (o comando SES recebe destinatário e link), falha do SDK (o erro é tratado como o código faz hoje, sem vazar credencial no log) e o caminho de configuração ausente, se houver
- [ ] Nenhum teste faz I/O real com a AWS — o cliente do SDK é mockado
- [ ] `ses-mailer.client.ts` fecha **15 elementos** (13 linhas + 2 condições): `npx vitest run --coverage` mostra o arquivo em 100 %, ou o desvio é justificado por escrito
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/infrastructure/mailer` — a linha do `ses-mailer.client.ts` sai de 0 % para 100 %.
**Commit**: `test(api-auth): cobre o SesMailerClient`

---

### T11: Cobrir `RedisTokenClient` [P]

**What**: Suíte nova para o store de token de reset de senha — 12 elementos descobertos.
**Where**: `apps/api-auth/src/infrastructure/redis/redis-token.client.spec.ts` (novo)
**Depends on**: T8, T9
**Reuses**: `apps/api-auth/src/infrastructure/redis/redis-refresh-token.store.spec.ts` (mock do ioredis já resolvido lá)
**Requirement**: AUTH-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Testes nomeados cobrem `create` (grava o hash e aplica o TTL), `findByToken` com hash presente, com hash ausente (`null`) e com `email` ausente (`null` — é o ramo do `S6582` que T8 reescreveu), e a marcação de uso
- [ ] O `ioredis` é mockado; nenhum teste abre conexão
- [ ] `redis-token.client.ts` fecha **12 elementos** (8 linhas + 4 condições)
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/infrastructure/redis`.
**Commit**: `test(api-auth): cobre o RedisTokenClient`

---

### T12: Cobrir o `CorrelationIdMiddleware` [P]

**What**: Suíte nova para o middleware de correlation id — 10 elementos descobertos, 4 deles condições.
**Where**: `apps/api-auth/src/presentation/middleware/correlation-id.middleware.spec.ts` (novo)
**Depends on**: T8, T9
**Reuses**: `apps/api-auth/src/presentation/auth/guards/csrf.guard.spec.ts` (padrão de mock de `Request`/`Response`)
**Requirement**: AUTH-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Testes nomeados cobrem: header de correlação **presente** (é reaproveitado), **ausente** (um id novo é gerado), e o repasse ao `next()`
- [ ] As 4 condições do arquivo ficam cobertas — o alvo é ramo, não linha; teste que só chama o método e confere que não explode não fecha esta tarefa
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/presentation/middleware` — 10 elementos a menos no descoberto.
**Commit**: `test(api-auth): cobre o CorrelationIdMiddleware`

---

### T13: Cobrir o `DomainExceptionFilter` [P]

**What**: Suíte nova para o filtro que traduz `DomainError` em resposta HTTP — 2 elementos descobertos.
**Where**: `apps/api-auth/src/presentation/filters/domain-exception.filter.spec.ts` (novo)
**Depends on**: T8, T9
**Reuses**: `apps/api-auth/src/domain/errors/auth-errors.ts` (as classes que o filtro recebe)
**Requirement**: AUTH-07

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Um teste nomeado prova que um `DomainError` concreto (ex.: `InvalidCredentialsError`) vira resposta com o status e o corpo que o filtro define hoje
- [ ] O `ArgumentsHost` é mockado; nenhum app Nest é instanciado
- [ ] `domain-exception.filter.ts` fecha os **2 elementos**
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/presentation/filters`.
**Commit**: `test(api-auth): cobre o DomainExceptionFilter`

---

### T14: Fechar os ramos do `InternalRolesController` [P]

**What**: Completar a suíte existente, que hoje cobre 30,8 % do arquivo — 9 elementos descobertos, 4 deles condições.
**Where**: `apps/api-auth/src/presentation/internal/internal-roles.controller.spec.ts` (existente)
**Depends on**: T8, T9
**Reuses**: o próprio spec e o padrão de mock do `JwtTokenService` em `auth.controller.spec.ts`
**Requirement**: AUTH-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Os ramos das linhas 25-30 ficam cobertos, com teste nomeado por ramo (token ausente, token inválido, papéis presentes/ausentes — conforme o que o código faz)
- [ ] `internal-roles.controller.ts` fecha **9 elementos** (5 linhas + 4 condições)
- [ ] Nenhum teste existente do arquivo foi removido ou afrouxado
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/presentation/internal`.
**Commit**: `test(api-auth): fecha os ramos do InternalRolesController`

---

### T15: Cobrir as classes de erro de domínio [P]

**What**: Suíte nova para as classes de `auth-errors.ts` nunca instanciadas em teste — 8 elementos descobertos (linhas 14-19 e 44-69).
**Where**: `apps/api-auth/src/domain/errors/auth-errors.spec.ts` (novo)
**Depends on**: T8, T9
**Reuses**: `apps/api-auth/src/domain/errors/domain-error.ts` (a base que define `status`/`code`)
**Requirement**: AUTH-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Cada classe descoberta é instanciada e tem `status`, `code` e `message` afirmados — em especial `PasswordResetTokenExpiredError`, `PasswordResetTokenUsedError` e `PasswordResetTokenInvalidError` (linhas 44-69)
- [ ] O teste afirma o **contrato observável** (o que o filtro de T13 e o gateway consomem), não a existência da classe
- [ ] `auth-errors.ts` fecha **8 elementos**
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: `cd apps/api-auth && npx vitest run --coverage src/domain`.
**Commit**: `test(api-auth): cobre as classes de erro de autenticacao`

---

### T16: Varrer os restos de cobertura — **condicional**

**What**: Fechar os 19 elementos espalhados (`auth.controller` 6, `secret-loader` 4, `app-provision.client` 4, `env` 3, `jwt-token.service` 1, `csrf.guard` 1). **Só executar se T17 medir abaixo de 86,3 % local.**
**Where**: os specs já existentes desses 6 arquivos
**Depends on**: T17
**Reuses**: os próprios specs
**Requirement**: AUTH-08

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] Cada ramo fechado tem teste nomeado pelo comportamento, não pela linha
- [ ] Os stubs `forgot-password`/`reset-password` de `auth.controller.ts:212-217` são cobertos afirmando o `NotImplementedException` — é o contrato que o front consome hoje
- [ ] A medição local passa de 86,3 %
- [ ] `cd apps/api-auth && pnpm test` → contagem anterior + N, nenhum a menos

**Tests**: unit · **Gate**: quick
**Verify**: refazer a conta de T17.
**Commit**: `test(api-auth): fecha os ramos restantes de cobertura`

---

### T17: Medir a cobertura final e comprovar o alvo

**What**: Rodar a cobertura, aplicar a fórmula do Sonar sobre o lcov e registrar o número no arquivo da feature.
**Where**: `.specs/features/sonar-api-auth-gate/medicao.md` (novo)
**Depends on**: T10, T11, T12, T13, T14, T15
**Reuses**: o script de conta do apêndice da spec
**Requirement**: AUTH-05 (verificação), D4

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] `pnpm --filter api-auth run test:coverage` roda com a suíte inteira verde
- [ ] A conta `(LH+BRH)/(LF+BRF)` é feita **com as exclusões de D2 aplicadas** (fora `main.ts` e `**/*.module.ts`) e o resultado é **≥ 86,3 %** — o alvo local que prevê 85 % no painel
- [ ] O arquivo registra: valor local, valor esperado no painel, quais arquivos ficaram descobertos e por quê
- [ ] Se ficar abaixo de 86,3 % → T16 é executada e a medição é refeita; abaixo disso, **não avançar para T18**

**Tests**: none (é a medição) · **Gate**: build
**Verify**: o número no arquivo bate com o que T18 vê no painel — a diferença entre os dois é o novo ponto de calibração do viés (hoje: −1,31 pt, medido no `apps/web`).
**Commit**: `docs(specs): registra a medicao de cobertura do api-auth`

---

### T18: Levar a homolog e provar o gate no painel

**What**: Abrir a MR, mergear e acompanhar o pipeline até o deploy, conferindo as 3 condições no painel.
**Where**: GitLab (MR para `develop`), depois `develop` → `homolog`
**Depends on**: T17
**Reuses**: —
**Requirement**: AUTH-01, AUTH-03, AUTH-04, AUTH-06, AUTH-10, AUTH-11, AUTH-12, AUTH-13, AUTH-14, AUTH-18

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] MR aberta contra `develop` com os commits separados por tarefa (o do lockfile isolado, por causa do efeito no `apps/web`)
- [ ] O merge chega a **`homolog`** — o pipeline dispara de `homolog`, não de `develop`; parar em `develop` não gera análise nenhuma
- [ ] `aws codepipeline get-pipeline-state --name API-AUTH` mostra Build `Succeeded` **e** deploy `Succeeded` com data posterior a 27/07/2026
- [ ] `GET /api/qualitygates/project_status?projectKey=Aira-Plataform-Dev-Api-Auth` → `status: "OK"`
- [ ] `GET /api/measures/component?...&metricKeys=coverage` → **≥ 85**
- [ ] `GET /api/hotspots/search?projectKey=...` → `paging.total: 0`
- [ ] `GET /api/issues/search?componentKeys=...&resolved=false` → `total: 0`
- [ ] O log do build mostra `Project root configuration file: .../apps/api-auth/sonar-project.properties` — prova de que o arquivo de T4 foi lido, e não ignorado em silêncio

**Tests**: none (validação de ponta a ponta) · **Gate**: build
**Verify**: os 4 endpoints acima, na ordem, depois da análise concluir.
**Commit**: — (é merge, não commit de código)

---

### T19: Devolver o `sonar.qualitygate.wait` — **só depois de T18 verde**

**What**: Reintroduzir a trava do gate, agora que ela protege em vez de bloquear.
**Where**: `apps/api-auth/buildspec.yml`
**Depends on**: T18
**Reuses**: o comentário do `apps/web/buildspec.yml` sobre o mesmo risco
**Requirement**: AUTH-17

**Tools**: MCP: NONE · Skill: NONE

**Done when**:

- [ ] O gate esteve `OK` em **pelo menos uma execução completa** do pipeline antes desta tarefa começar
- [ ] `-Dsonar.qualitygate.wait=true` volta à linha de comando do scanner, **depois** do `docker build` ou com comentário registrando que uma reprovação bloqueia o deploy por decisão
- [ ] A guarda de T6 é ajustada para parar de reprovar a presença da flag neste alvo
- [ ] Um novo build completo é executado e passa **com** a flag

**Tests**: none · **Gate**: build
**Verify**: `get-pipeline-state` com Build `Succeeded` depois da reintrodução.
**Commit**: `ci(api-auth): devolve o quality gate bloqueante ao buildspec`

---

## Check 1 — Granularidade

| Tarefa | Escopo | Status |
| --- | --- | --- |
| T1 | 1 dep + lockfile | ✅ |
| T2 | 1 arquivo, 2 erros | ✅ |
| T3 | 1 config + 1 script (coesos) | ✅ |
| T4 | 1 arquivo novo | ✅ |
| T5 | 1 arquivo novo | ✅ |
| T6 | 1 entrada de mapa | ✅ |
| T7 | 1 função de validação + seus testes | ✅ |
| T8 | 4 correções mecânicas da mesma classe | ⚠️ 4 arquivos, mas 1 conceito e 1 regra por linha — coeso |
| T9 | 6 correções mecânicas em 2 arquivos de teste | ⚠️ coeso pela mesma razão |
| T10–T15 | 1 arquivo de teste cada | ✅ |
| T16 | varredura de restos em 6 specs | ⚠️ condicional e explicitamente enumerada |
| T17 | 1 medição | ✅ |
| T18 | 1 validação de ponta a ponta | ✅ |
| T19 | 1 flag | ✅ |

Os três ⚠️ ficam como estão de propósito: quebrar T8/T9 em uma tarefa por linha criaria 10 commits de 5 minutos com o mesmo gate, e T16 só existe se a medição de T17 pedir.

## Check 2 — Diagrama × definição

| Tarefa | `Depends on` no corpo | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | None | raiz da Fase 0 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T3 | `T3 → T4` | ✅ |
| T5 | T4 | `T4 → T5` | ✅ |
| T6 | T5 | `T5 → T6` | ✅ |
| T7 | T6 | `T6 → T7` | ✅ |
| T8 | T6 | `T6 → T8 [P]` | ✅ |
| T9 | T7 | `T7 → T9` | ✅ |
| T10–T15 | T8, T9 | `T9, T8 → T10..T15 [P]` | ✅ |
| T16 | T17 | `T17 → T16` (condicional) | ✅ |
| T17 | T10..T15 | `T10..T15 → T17` | ✅ |
| T18 | T17 | `T17 → T18` | ✅ |
| T19 | T18 | `T18 → T19` | ✅ |

Nenhuma tarefa `[P]` depende de outra do mesmo grupo: T8 e T7 tocam arquivos distintos; T9 saiu do grupo paralelo justamente porque compartilha `auth.controller.spec.ts` com T7; T10–T15 criam ou tocam arquivos disjuntos.

## Check 3 — Co-locação de testes

`.specs/codebase/TESTING.md`: `api-auth` → **Unit (Vitest)**, `src/**/*.spec.ts`, `pnpm test`, Parallel-Safe: **Sim**.

| Tarefa | Camada tocada | Matriz exige | Tarefa declara | Status |
| --- | --- | --- | --- | --- |
| T1 | dependência/lockfile | — | none | ✅ |
| T2 | teste existente | unit | unit | ✅ |
| T3 | configuração de teste | — | none | ✅ |
| T4 | configuração de análise | — | none | ✅ |
| T5 | CI | — | none | ✅ |
| T6 | script de operação | — | none | ✅ |
| T7 | presentation (`auth.controller`) | unit | unit | ✅ |
| T8 | application + infrastructure + config | unit | unit | ✅ |
| T9 | testes | unit | unit | ✅ |
| T10 | infrastructure (mailer) | unit | unit | ✅ |
| T11 | infrastructure (redis) | unit | unit | ✅ |
| T12 | presentation (middleware) | unit | unit | ✅ |
| T13 | presentation (filters) | unit | unit | ✅ |
| T14 | presentation (internal) | unit | unit | ✅ |
| T15 | domain (errors) | unit | unit | ✅ |
| T16 | vários (condicional) | unit | unit | ✅ |
| T17 | medição | — | none | ✅ |
| T18 | validação e2e do pipeline | — | none | ✅ |
| T19 | CI | — | none | ✅ |

Nenhuma tarefa de código adia teste para outra tarefa.

---

## Rastreabilidade

| ID | Tarefa | Status |
| --- | --- | --- |
| AUTH-01 | T5, T18 | Implementado — aguarda o painel (T18) |
| AUTH-02 | T5 | ✅ Verificado |
| AUTH-03 | T5, T18 | Implementado — aguarda o painel (T18) |
| AUTH-04 | T4, T18 | Implementado — aguarda o painel (T18) |
| AUTH-05 | T1, T3, T17 | ✅ Verificado |
| AUTH-06 | T5, T18 | Implementado — aguarda o painel (T18) |
| AUTH-07 | T10, T11, T12, T13 | ✅ Verificado |
| AUTH-08 | T14, T15, T16 | ✅ Verificado |
| AUTH-09 | T4 | ✅ Verificado |
| AUTH-10 | T7, T18 | Implementado — aguarda o painel (T18) |
| AUTH-11 | T4, T18 | Implementado — aguarda o painel (T18) |
| AUTH-12 | T8, T18 | Implementado — aguarda o painel (T18) |
| AUTH-13 | T9, T18 | Implementado — aguarda o painel (T18) |
| AUTH-14 | T4, T18 | Implementado — aguarda o painel (T18) |
| AUTH-15 | T6 | ✅ Verificado |
| AUTH-16 | T3 | ✅ Verificado |
| AUTH-17 | T19 | Pendente (T19) |
| AUTH-18 | T1, T18 | Implementado — aguarda o painel (T18) |
| AUTH-19 | T1 | ✅ Verificado |
| AUTH-20 | T2 | ✅ Verificado |

**Cobertura de requisitos:** 20 de 20 mapeados. 8 verificados localmente; 11 implementados e aguardando a análise do painel (T18); 1 pendente por decisão de sequência (AUTH-17/T19).

---

## Riscos conhecidos

| Risco | Sinal | Mitigação |
| --- | --- | --- |
| O bloco `artifacts` do buildspec é hipótese (não recuperável do log) | `UPLOAD_ARTIFACTS` falha ou o deploy ECS não acha `imagedefinitions.json` | T5 marca a hipótese em comentário; T18 detecta na primeira execução |
| O viés local→painel pode ser maior aqui que os −1,31 pt do `apps/web` | T18 mede `coverage` abaixo de 85 com T17 acima de 86,3 | T16 existe para isso; a diferença medida vira o novo ponto de calibração |
| `sonar.test.inclusions` pode não remover as 4 issues MEDIUM dos specs | `issues/search` volta com total > 0 depois da análise | T9 corrige as 6 em código — o desaparecimento é bônus, não plano |
| A subida do `vite` 6.4.2 → 7.3.3 quebrar o build do `apps/web` | build do FRONTEND falha depois desta MR | T1 isola o commit e registra o efeito; reverter é 1 commit |
| Análise só existe em `homolog` | tudo verde local, painel intocado | T18 exige o merge até `homolog`, não até `develop` |

---

## Próximo passo

Nada foi implementado. Com a aprovação, a execução começa por **T1** e segue a ordem das fases; as tarefas `[P]` (T10–T15) vão para sub-agentes concorrentes — a matriz de paralelismo do TESTING.md marca o unit do `api-auth` como Parallel-Safe.
