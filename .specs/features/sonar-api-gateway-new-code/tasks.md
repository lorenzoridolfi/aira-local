# Tasks — Gate do api-gateway, recorte de *new code*

**Spec**: [`spec.md`](spec.md) · **Design**: [`design.md`](design.md) · **Inventário**: [`inventario.md`](inventario.md)
**Status**: **Done** — 11/11 executadas, 10 commits sobre `origin/develop` (`02bb9845`)
**Worktree**: `Plataform-sonar-gateway-new`, branch `spec/sonar-api-gateway-newcode` (base `02bb9845`)

**Baseline a preservar**: 14 arquivos, **131 testes verdes**, `Lines 85,40 % (234/274)`.
Nenhuma task pode reduzir a contagem de testes — queda = deleção silenciosa, e é falha.

**Gate por task** (de `.specs/codebase/TESTING.md`):
`quick` = `cd apps/api-gateway && pnpm test` · `build` = `pnpm test && pnpm typecheck && pnpm lint`
Camada `api-gateway` → tipo de teste exigido: **unit (Vitest)**, `src/**/*.spec.ts`. Parallel-Safe: **Sim**.

---

## Execução

```
Fase 1 — PRODUÇÃO (sequencial, 1 commit por task)
  T1 ──→ T2 ──→ T3

Fase 2 — SÓ TESTES (arquivos disjuntos, [P] na escrita)
  T3 ──┬─→ T4 [P]
       ├─→ T5 [P]
       ├─→ T6 [P]
       ├─→ T7 [P]
       └─→ T8 [P]

Fase 3 — OPCIONAL + DOC (sequencial)
  T8 ──→ T9 ──→ T10

Fase 4 — VERIFICAÇÃO (sequencial)
  T10 ──→ T11
```

⚠️ **A Fase 1 é sequencial de propósito.** São as 3 edições de produção — cada uma é a única
mudança do seu commit, para que qualquer uma possa ser revertida sozinha. T3 é a de maior risco
e vem por último, com o repositório já verde nas outras duas.

⚠️ **`[P]` vale para a ESCRITA, não para o commit.** Sub-agentes paralelos na mesma worktree
disputam o índice do git. O orquestrador coleta os resultados e **commita em série**, conferindo
`git diff` de todos os arquivos antes de cada commit — worktree compartilhada já perdeu conteúdo
neste repositório por corrida entre sessões.

---

## Task Breakdown

### T1: `env.ts` — trocar por `??=` e cobrir a rejeição de env inválida

**What**: Aplicar `_env ??= loadEnv()` (S6606) e cobrir o ramo `safeParse` falho (L64-65).
**Where**: `apps/api-gateway/src/config/env.ts` (1 linha) · `apps/api-gateway/src/__tests__/env.spec.ts` (novo)
**Depends on**: None
**Reuses**: `loadEnv()` já é exportada — teste de unidade puro, sem subir app.
**Requirement**: GWNC-01, GWNC-08
**Tools**: MCP: NONE · Skill: NONE

⚠️ **As duas metades andam juntas por medição, não por conveniência.** O `??=` reduz as
condições do arquivo de 6 para 4 sem mudar as 2 descobertas: sozinho, ele derruba o arquivo de
`14/18 = 77,8 %` para `12/16 = 75 %`. Com o teste de L64-65 vai a `15/16 = 93,8 %`.
Commitar só a correção **piora** o `new_coverage`.

**Done when**:
- [ ] `env.ts:80` é `_env ??= loadEnv();` e a issue `typescript:S6606` não reaparece no scan local
- [ ] `loadEnv()` com `PORT` não numérico escreve os `fieldErrors` no `stderr` e chama `process.exit(1)`
- [ ] O teste restaura `process.env` no `afterEach` e espia `process.exit` — **arquivo próprio**, porque mexe em estado global e no cache `_env` do `Proxy`
- [ ] `env.ts` ≥ 90 % de linha no relatório do vitest
- [ ] Suíte isolada (`vitest run src/__tests__/env.spec.ts`) **e** suíte completa passam — o vazamento de `process.env` só aparece na completa
- [ ] Gate `quick`: `cd apps/api-gateway && pnpm test` → **≥ 133 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-gateway exec vitest run --coverage.enabled --coverage.include='src/config/env.ts'` → `env.ts` sem L64-65 em *Uncovered*
**Commit**: `fix(api-gateway): usa ??= no lazy init do env e cobre a rejeicao de env invalida (S6606)`

---

### T2: `upstream-uploader.ts` — remover a asserção e cobrir os dois `throw`

**What**: Remover o `as unknown` (S4325) e cobrir `UpstreamError` de conexão (L44) e de resposta ≥ 400 (L50).
**Where**: `apps/api-gateway/src/services/upstream-uploader.ts` (1 linha) · `apps/api-gateway/src/__tests__/upstream-uploader.spec.ts` (novo)
**Depends on**: T1
**Reuses**: `MockAgent` + `disableNetConnect` + `setGlobalDispatcher` — padrão de `documents-upload.spec.ts:19-23`
**Requirement**: GWNC-03, GWNC-07
**Tools**: MCP: NONE · Skill: NONE

⭐ **Arquivo de teste NOVO, não estender `documents-upload.spec.ts`.** `proxyUpload` é chamável
direto, sem subir o gateway — e mantém T2 e T6 em arquivos disjuntos, condição para o `[P]` da
Fase 2. Aqui o `MockAgent` funciona porque `proxyUpload` usa `undiciRequest` diretamente
(diferente dos proxies — ver T5).

**Done when**:
- [ ] `upstream-uploader.ts:47` sem `as unknown` e `typescript:S4325` ausente no scan local
- [ ] `pnpm --filter api-gateway run typecheck` sai 0 — o `tsc` deste serviço roda com `strict: true` e `noUncheckedIndexedAccess: true`, o scanner do Sonar não
- [ ] Conexão recusada ⇒ `UpstreamError('falha ao conectar ao api-app')` com `details.cause`
- [ ] Upstream em 500 ⇒ `UpstreamError('upstream rejeitou o upload')` com `details.statusCode` e `details.upstreamBody`
- [ ] Caminho feliz ⇒ `{ statusCode, body }` do upstream, e os headers enviados incluem `x-internal-token` e `content-length` igual a `fileSize`
- [ ] `upstream-uploader.ts` ≥ 90 % de linha
- [ ] Gate `quick` → **≥ 136 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-gateway run typecheck` limpo e `upstream-uploader.ts` sem L44/L50 em *Uncovered*
**Commit**: `fix(api-gateway): remove assercao redundante no proxyUpload e cobre os dois UpstreamError (S4325)`

---

### T3: `error-handler.ts` — substituir `raw.aborted` 🔴 maior risco da feature

**What**: Trocar `request.raw.aborted` por `request.raw.destroyed && !request.raw.complete` (S1874) e provar as três pernas do guard isoladamente.
**Where**: `apps/api-gateway/src/errors/error-handler.ts` · `apps/api-gateway/src/__tests__/error-handler.spec.ts` (estende)
**Depends on**: T2
**Reuses**: Captura do callback do `setErrorHandler` via `fakeApp` — padrão de `error-handler.spec.ts:39-45`
**Requirement**: GWNC-02
**Tools**: MCP: NONE · Skill: NONE

🔴 **Este handler já derrubou o gateway inteiro** (todas as rotas em `ERR_CONNECTION_REFUSED`)
quando tentou enviar corpo sobre `text/event-stream`. Um `throw` síncrono aqui não tem quem o
pegue.

⭐ **A suíte verde NÃO prova nada nesta task — medido.** Com `raw.aborted` já removido, a suíte
seguiu **131/131**: o teste de abort existente monta `raw: { aborted: true }` **e** um erro
`code: 'UND_ERR_ABORTED'`, e o terceiro termo da disjunção o segura sozinho. Os casos novos
precisam usar erro **sem** `UND_ERR_ABORTED`, senão medem a mesma ilusão.

⚠️ `destroyed` sozinho não serve: fica `true` também no término **normal**. O `!complete` é o
discriminante documentado (`@types/node/http.d.ts`: `aborted` → *"Check message.destroyed"*;
`complete` → *"se o cliente transmitiu a mensagem por completo antes da conexão terminar"*).

**Done when**:
- [ ] `typescript:S1874` ausente no scan local e nenhuma nova issue no arquivo
- [ ] Os três casos passam, todos com `error.code` **diferente** de `'UND_ERR_ABORTED'`:
  - `destroyed: true, complete: false` ⇒ **não** chama `reply.send`
  - `destroyed: true, complete: true` ⇒ responde **500** JSON
  - `destroyed: false, complete: false` ⇒ responde **500** JSON
- [ ] O teste pré-existente de `text/event-stream` (500 JSON, sem crash) continua verde, sem edição
- [ ] O teste pré-existente de `UND_ERR_ABORTED` continua verde
- [ ] `error-handler.ts` sem queda de `Branches` contra o baseline de **93,33 %**
- [ ] Gate `build`: `pnpm test && pnpm typecheck && pnpm lint` — 0 erros de lint (os 2 warnings `consistent-type-imports` são pré-existentes e verificados; **nenhum warning novo**)
- [ ] Gate `quick` → **≥ 139 testes**, 0 falhas

**Tests**: unit · **Gate**: build
**Verify**: `pnpm --filter api-gateway exec vitest run --coverage.enabled --coverage.include='src/errors/error-handler.ts'` → `Branches` ≥ 93,33 %
**Commit**: `fix(api-gateway): troca raw.aborted deprecado por destroyed && !complete (S1874)`

---

### T4: `server.ts` — cobrir o bootstrap sem mover código [P]

**What**: Criar a suíte do bootstrap levando `server.ts` de 0 % a 100 %.
**Where**: `apps/api-gateway/src/__tests__/server.spec.ts` (novo)
**Depends on**: T3
**Reuses**: [`spikes/server.spec.ts.validado`](spikes/server.spec.ts.validado) — **já executado**, resultado `100 % (12/12 stmts, 2/2 branches, 4/4 funcs)`
**Requirement**: GWNC-04, GWNC-05
**Tools**: MCP: NONE · Skill: NONE

⭐ **Zero linha de produção.** `server.ts` não é tocado — é o item de maior peso do
`new_coverage` (15 dos 23 elementos) resolvido sem gerar código novo.

Mecânica validada: `vi.hoisted()` para os dublês (a factory de `vi.mock` é içada e não enxerga
`const` de módulo); `vi.mock` de `../config/secret-loader.js`, `../app.js` e `pino`;
`vi.resetModules()` + `await import('../server.js')` por caso; `vi.spyOn(process, 'exit')`.
`env` **não** precisa de mock — todo campo do `EnvSchema` tem `default`.

**Done when**:
- [ ] Sucesso: `loadSecretIntoEnv` 1×, `listen` 1×, `process.exit` não chamado
- [ ] O log de `StartupConfig` traz `{ value, origin }` por chave de `UPSTREAM_URL_KEYS`, com `origin` = `'secret'` para chave injetada e `'default'` para as demais
- [ ] Falha de boot: `console.error` com JSON `level: 'fatal'`/`service: 'api-gateway'` e `process.exit(1)`, sem chamar `listen`
- [ ] O dublê de `pino` captura as options e o teste invoca `formatters.level('warn')` e `timestamp()` — sem isso a cobertura para em 83,3 %
- [ ] `server.ts` = **100 %** de linha
- [ ] Gate `quick` → **≥ 142 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-gateway exec vitest run src/__tests__/server.spec.ts --coverage.enabled --coverage.include='src/server.ts'` → `100 % ( 12/12 )`
**Commit**: `test(api-gateway): cobre o bootstrap do servidor sem alterar server.ts`

---

### T5: os 6 `onError` de upstream indisponível [P]

**What**: Provar que cada proxy responde 502 `UPSTREAM_UNAVAILABLE` quando o upstream não atende.
**Where**: `apps/api-gateway/src/__tests__/proxy-upstream-down.spec.ts` (novo)
**Depends on**: T3
**Reuses**: `process.env.API_*_URL` definido **antes** do `await import('../app.js')` — padrão de `personas-prefix.spec.ts:18-26` (`env` é `Proxy` com cache preguiçoso, a ordem importa)
**Requirement**: GWNC-06
**Tools**: MCP: NONE · Skill: NONE

⛔ **NÃO use `MockAgent`/`setGlobalDispatcher` aqui.** `@fastify/http-proxy` monta o próprio
`Pool` via `reply-from` e não passa pelo dispatcher global. Aponte os upstreams para uma porta
comprovadamente fechada (subir em `127.0.0.1:0`, capturar a porta, fechar o servidor).

| Prefixo a exercitar | URL de env | Linha |
| --- | --- | ---: |
| `/auth` | `API_AUTH_URL` | 151 |
| `/app/documents/events` | `API_APP_URL` | 166 |
| `/app` | `API_APP_URL` | 182 |
| `/socket.io` | `API_APP_URL` | 197 |
| `/personas` | `API_PERSONAS_URL` | 211 |
| `/squad` | `API_AI_SQUAD_URL` | 225 |

⚠️ **`/socket.io` é incerto e isso é aceito**: o proxy está com `websocket: true` e **não foi
verificado** se `app.inject` (HTTP puro, sem *upgrade*) aciona o `onError` dele. Se não acionar,
**registre a linha como não coberta no `inventario.md` e siga** — é 1 linha e forçar um upgrade
real na suíte não paga. Não invente um teste que "passa" sem exercitar a linha.

**Done when**:
- [ ] Um caso por prefixo, **nomeado individualmente** na saída do `vitest run` — não um loop genérico
- [ ] Cada um responde **502** com corpo `{ code: 'UPSTREAM_UNAVAILABLE' }`
- [ ] O caso `/app/documents/events` exercita também o `rewriteRequestHeaders` (L162)
- [ ] Se `/socket.io` não acionar: linha registrada como não coberta no `inventario.md`, com o que foi tentado
- [ ] Nenhuma porta real fica aberta ao fim (`afterAll` fecha tudo)
- [ ] `app.ts` ≥ 90 % de linha
- [ ] Gate `quick` → **≥ 147 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `pnpm --filter api-gateway exec vitest run --coverage.enabled --coverage.include='src/app.ts'` → L151/166/182/211/225 fora de *Uncovered*
**Commit**: `test(api-gateway): cobre os 502 de upstream indisponivel nos 6 proxies`

---

### T6: ramos de rejeição de `upload.route.ts` [P]

**What**: Cobrir os três `throw` da rota de upload (L21, L34-35, L70).
**Where**: `apps/api-gateway/src/__tests__/documents-upload.spec.ts` (estende)
**Depends on**: T3
**Reuses**: `buildMultipart()` e o `beforeAll` do próprio arquivo (`documents-upload.spec.ts:28`)
**Requirement**: GWNC-07
**Tools**: MCP: NONE · Skill: NONE

**Done when**:
- [ ] Multipart sem campo de arquivo ⇒ **422** `UPLOAD_VALIDATION_ERROR`
- [ ] `x-file-size` ausente ⇒ **422**, com `details.received` = `null`
- [ ] `x-file-size` não numérico (`'abc'`) ⇒ **422**, com `details.received` = `'abc'`
- [ ] Stream acima de `UPLOAD_MAX_FILE_SIZE_BYTES` ⇒ `UploadTooLargeError` ⇒ **413** `UPLOAD_TOO_LARGE` (cobre também L36-38 do `error-handler.ts`, a única linha de *new code* descoberta daquele arquivo)
- [ ] Os testes pré-existentes do arquivo seguem verdes, sem edição
- [ ] `upload.route.ts` ≥ 90 % de linha
- [ ] Gate `quick` → **≥ 151 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `--coverage.include='src/routes/documents/*.ts'` → L21/34/70 fora de *Uncovered*
**Commit**: `test(api-gateway): cobre os ramos de rejeicao do upload e o 413 do error handler`

---

### T7: contratos de erro e schemas do upload [P]

**What**: Cobrir `UploadValidationError`/`UpstreamError` e os dois schemas zod — as unidades puras hoje em 63,6 % e 0 %.
**Where**: `apps/api-gateway/src/__tests__/upload-contracts.spec.ts` (novo)
**Depends on**: T3
**Reuses**: Nada — teste de unidade puro, sem app e sem rede
**Requirement**: GWNC-07
**Tools**: MCP: NONE · Skill: NONE

⭐ **A task de melhor razão custo/benefício**: 6 linhas, sem servidor, e tira `upload.schema.ts`
de **0 %** — um arquivo em 0 % é reprovação garantida na próxima MR que o toque.

**Done when**:
- [ ] `UploadValidationError` expõe `code = 'UPLOAD_VALIDATION_ERROR'` e `httpStatus = 422`
- [ ] `UpstreamError` expõe `code = 'UPSTREAM_ERROR'` e `httpStatus = 502`
- [ ] `UploadSuccessSchema.safeParse` aceita payload válido e rejeita inválido
- [ ] `UploadErrorSchema.safeParse` aceita payload válido e rejeita inválido
- [ ] `app-error.ts` ≥ 90 % e `upload.schema.ts` ≥ 90 % de linha
- [ ] Gate `quick` → **≥ 155 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `--coverage.include='src/errors/app-error.ts','src/routes/documents/upload.schema.ts'` → nenhum dos dois em 0 %
**Commit**: `test(api-gateway): cobre os contratos de erro e os schemas do upload`

---

### T8: condições parciais de configuração do app [P]

**What**: Fechar as condições parciais de `app.ts`: readiness `degraded` (L27) e `CORS_ORIGIN` (L60).
**Where**: `apps/api-gateway/src/__tests__/app-config.spec.ts` (novo)
**Depends on**: T3
**Reuses**: `readyResponse(status)` e `vi.stubGlobal('fetch', …)` — padrão de `health.spec.ts:5-11`
**Requirement**: GWNC-06
**Tools**: MCP: NONE · Skill: NONE

Arquivo novo, e não extensão de `health.spec.ts`, porque o caso de CORS exige `process.env`
definido antes do `import('../app.js')` — o que não se faz num arquivo que já importou `buildApp`
no topo.

**Done when**:
- [ ] Upstream respondendo `status` ≠ `'ok'` ⇒ o agregado reporta `'degraded'` naquele check (perna descoberta da L27)
- [ ] `CORS_ORIGIN = '*'` ⇒ origem refletida (a request recebe `access-control-allow-origin` da própria origin)
- [ ] `CORS_ORIGIN` explícito ⇒ o header traz exatamente esse valor
- [ ] `app.ts` sem queda de `Branches` contra o resultado da T5
- [ ] Gate `quick` → **≥ 158 testes**, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `--coverage.include='src/app.ts'` → L27 e L60 sem marca de condição parcial
**Commit**: `test(api-gateway): cobre readiness degradado e as duas pernas do CORS_ORIGIN`

---

### T9: registro dos plugins fora do modo de teste ⚠️ abandonável

**What**: Cobrir L75-77 de `app.ts` (`authPlugin` e `tenantContextPlugin`, só registrados quando `NODE_ENV !== 'test'`).
**Where**: `apps/api-gateway/src/__tests__/app-plugins-mode.spec.ts` (novo)
**Depends on**: T8
**Reuses**: `process.env.NODE_ENV` antes do `import('../app.js')` — padrão de `personas-prefix.spec.ts`
**Requirement**: GWNC-06
**Tools**: MCP: NONE · Skill: NONE

⚠️ **Task explicitamente abandonável.** Construir o app com `NODE_ENV=development` liga
autenticação real em toda rota. São **2 linhas e 1 condição**, sem efeito em condição alguma do
gate. Se o custo passar de um arquivo pequeno — se exigir gerar par de chaves RS256, montar JWT
válido ou mexer em outro spec — **pare, não force, e registre o abandono no `inventario.md`**.
Deixar 2 linhas descobertas é melhor que um teste frágil que quebra o build (a suíte é
bloqueante no `buildspec.yml`).

**Done when**:
- [ ] App construído com `NODE_ENV=development` sobe e uma rota protegida responde **401** em vez de 200 — prova de que os dois plugins foram registrados
- [ ] `/health` continua respondendo 200 (é `config: { public: true }`)
- [ ] Nenhum outro arquivo de teste foi alterado
- [ ] **OU**: abandono registrado no `inventario.md` com o que foi tentado e por que parou
- [ ] Gate `quick` → contagem ≥ a da T8, 0 falhas

**Tests**: unit · **Gate**: quick
**Verify**: `--coverage.include='src/app.ts'` → L76-77 cobertas, ou registro do abandono
**Commit**: `test(api-gateway): cobre o registro dos plugins fora do modo de teste`

---

### T10: registrar o porquê junto do código

**What**: Documentar as duas armadilhas de configuração e atualizar a contagem de testes do serviço.
**Where**: `apps/api-gateway/sonar-project.properties` · `apps/api-gateway/src/__tests__/server.spec.ts` (cabeçalho) · `.specs/codebase/TESTING.md`
**Depends on**: T9
**Reuses**: O estilo de comentário-explicação já usado no próprio `sonar-project.properties`
**Requirement**: GWNC-09
**Tools**: MCP: NONE · Skill: NONE

⚠️ **`sonar.issue.ignore.multicriteria` continua ausente** — esta task escreve comentário, não
supressão. Se algum dia precisar da chave, ela é declarada **uma única vez** com todos os
índices: redeclarar desativa a anterior em silêncio, sem erro no scanner.

**Done when**:
- [ ] `sonar-project.properties` registra que a instância roda com `sonar.technicalDebt.developmentCost = 5` (default do produto é 30) e o que decorre: ~0,25 min de débito por linha nova ⇒ alvo de **zero** issues em código novo
- [ ] `sonar-project.properties` registra que `new code` = `PREVIOUS_VERSION` sem versão declarada ⇒ baseline é a **análise anterior**, e que condição de new code pode ficar verde por caducidade
- [ ] O cabeçalho de `server.spec.ts` registra por que `server.ts` precisa continuar coberto: foi marcado **inteiro** como novo (44/44 linhas, para um diff de 16+/12−) e é o caminho mais curto para derrubar o `new_coverage`
- [ ] `TESTING.md` atualizado com a nova contagem de arquivos e testes do api-gateway
- [ ] Nenhuma linha de código de produção alterada nesta task

**Tests**: none (só documentação — a matriz não exige teste para `.properties`/`.md`)
**Gate**: quick (garante que nada quebrou)
**Verify**: `git diff --stat` mostrando apenas `.properties`, `.md` e comentário de spec
**Commit**: `docs(api-gateway): registra o developmentCost=5 e o baseline movel do new code`

---

### T11: veredito local e captura do intermitente

**What**: Medir o resultado na instância local do Sonar e rodar a suíte em lote atrás da falha intermitente.
**Where**: `.specs/features/sonar-api-gateway-new-code/inventario.md` (seção de resultado)
**Depends on**: T10
**Reuses**: `pnpm sonar:up` / `pnpm sonar:scan --target=api-gateway`
**Requirement**: GWNC-10, e o fechamento de todos os demais
**Tools**: MCP: NONE · Skill: NONE

⚠️ **Ao capturar a saída da suíte, filtre `grep -vE '^\{"level"'` ANTES de qualquer outra
busca.** As linhas do `pino` contêm "might not behave **as expected**" e entopem o `grep`,
escondendo o bloco `Failed Tests` — foi assim que a captura falhou na tentativa anterior.

⚠️ **Suíte vermelha publica lcov PARCIAL** (`reportOnFailure: true`), e o scanner mostra queda
de cobertura em vez de suíte quebrada. Confira a contagem de testes antes de acreditar em
qualquer número de cobertura.

**Done when**:
- [ ] `pnpm --filter api-gateway run test:coverage` verde, com a contagem final registrada
- [ ] `pnpm --filter api-gateway run typecheck` e `run lint` saindo 0 (0 erros; só os 2 warnings pré-existentes)
- [ ] Scan local registrando `violations = 2` (as duas `S1135`/TODO) e `coverage` ≥ 92 %
- [ ] `git diff origin/develop HEAD -- apps/api-gateway/src` conferido linha a linha: **nenhuma linha de produção adicionada ou movida está fora do lcov**
- [ ] `pnpm install --frozen-lockfile` íntegro na raiz e `docker build -f apps/api-gateway/Dockerfile .` concluindo
- [ ] ≥ 30 execuções da suíte em lote: nome/arquivo/saída da falha registrados se ocorrer; se não ocorrer, registrar o número de execuções limpas **sem declarar o problema resolvido**
- [ ] `inventario.md` com a tabela antes/depois e a lista do que ficou descoberto de propósito

**Tests**: none (verificação) · **Gate**: build
**Verify**: `pnpm sonar:scan --target=api-gateway` e `api/measures/component` na instância local
**Commit**: `docs(specs): registra o veredito local do gate do api-gateway`

---

## Check 1 — Granularidade

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | 1 linha de produção + 1 spec (mesmo módulo) | ✅ |
| T2 | 1 linha de produção + 1 spec (mesmo módulo) | ✅ |
| T3 | 1 condição de produção + 1 spec (mesmo módulo) | ✅ |
| T4 | 1 spec novo, 1 módulo alvo | ✅ |
| T5 | 1 spec novo, 1 comportamento (502) × 6 rotas | ✅ coeso |
| T6 | 1 spec estendido, 1 fluxo (rejeição de upload) | ✅ |
| T7 | 1 spec novo, 2 unidades puras do mesmo fluxo | ⚠️ OK — coesas e minúsculas |
| T8 | 1 spec novo, 2 condições de configuração do mesmo módulo | ⚠️ OK — coesas |
| T9 | 1 spec novo, 1 condição | ✅ |
| T10 | 3 arquivos, só documentação | ⚠️ OK — uma entrega só |
| T11 | verificação, 0 código | ✅ |

Nenhuma task cria mais de um módulo de produção. Os dois ⚠️ são "2-3 coisas relacionadas no
mesmo arquivo", permitido pela regra de granularidade.

## Check 2 — Diagrama × `Depends on`

| Task | `Depends on` no corpo | Diagrama | Status |
| --- | --- | --- | --- |
| T1 | None | raiz da Fase 1 | ✅ |
| T2 | T1 | `T1 → T2` | ✅ |
| T3 | T2 | `T2 → T3` | ✅ |
| T4 | T3 | `T3 → T4 [P]` | ✅ |
| T5 | T3 | `T3 → T5 [P]` | ✅ |
| T6 | T3 | `T3 → T6 [P]` | ✅ |
| T7 | T3 | `T3 → T7 [P]` | ✅ |
| T8 | T3 | `T3 → T8 [P]` | ✅ |
| T9 | T8 | `T8 → T9` | ✅ |
| T10 | T9 | `T9 → T10` | ✅ |
| T11 | T10 | `T10 → T11` | ✅ |

Nenhuma task `[P]` depende de outra `[P]` da mesma fase. **Arquivos das `[P]` são disjuntos**:
`server.spec.ts` (T4), `proxy-upstream-down.spec.ts` (T5), `documents-upload.spec.ts` (T6),
`upload-contracts.spec.ts` (T7), `app-config.spec.ts` (T8) — foi por isso que T2 ganhou arquivo
próprio em vez de estender `documents-upload.spec.ts`.

## Check 3 — Co-locação de testes

Matriz: camada `api-gateway` → **unit (Vitest)**, `src/**/*.spec.ts`, gate `pnpm test`.
Parallel-Safe: **Sim** (sem I/O), então o `[P]` da Fase 2 é permitido pela matriz.

| Task | Camada tocada | Matriz exige | Task declara | Status |
| --- | --- | --- | --- | --- |
| T1 | api-gateway (`config/env.ts`) | unit | unit | ✅ |
| T2 | api-gateway (`services/`) | unit | unit | ✅ |
| T3 | api-gateway (`errors/`) | unit | unit | ✅ |
| T4 | api-gateway (`server.ts`) | unit | unit | ✅ |
| T5 | api-gateway (`app.ts`) | unit | unit | ✅ |
| T6 | api-gateway (`routes/`) | unit | unit | ✅ |
| T7 | api-gateway (`errors/`, `routes/`) | unit | unit | ✅ |
| T8 | api-gateway (`app.ts`) | unit | unit | ✅ |
| T9 | api-gateway (`app.ts`) | unit | unit | ✅ |
| T10 | nenhuma (docs) | — | none | ✅ |
| T11 | nenhuma (verificação) | — | none | ✅ |

Nenhuma task de código declara `Tests: none`. **Toda correção de produção (T1, T2, T3) carrega
o teste da linha que corrigiu no próprio commit** — não há deferimento.

## Rastreabilidade

| ID | Requisito | Tasks | Status | Evidência |
| --- | --- | --- | --- | --- |
| GWNC-01 | S6606 | T1 | ✅ Verified | 0 ocorrências no scan local; `env.ts` 77,8 % → 100 % |
| GWNC-02 | S1874 | T3 | ✅ Verified | 0 ocorrências; 3 casos isolando cada perna, o 1º verificado falhando contra o código antigo |
| GWNC-03 | S4325 | T2 | ✅ Verified | 0 ocorrências; `typecheck` limpo com `strict` |
| GWNC-04 | `new_coverage` — `server.ts` | T4 | ✅ Verified | 0 % → **100 %**, zero linha de produção alterada |
| GWNC-05 | contrato de falha de boot | T4 | ✅ Verified | `exit(1)` + JSON `level: 'fatal'` provados |
| GWNC-06 | `app.ts` < 80 % | T5, T8, T9 | ✅ Verified | 79,7 % → **100 %** de linha; os 6 `onError` cobertos, `/socket.io` inclusive |
| GWNC-07 | fluxo de upload | T2, T6, T7 | ✅ Verified | `upload.route.ts`, `upload.schema.ts`, `app-error.ts`, `upstream-uploader.ts` todos a 100 % |
| GWNC-08 | `env.ts` 77,8 % | T1 | ✅ Verified | 100 % de linha e de branch |
| GWNC-09 | prevenção de regressão | T10 | ✅ Verified | `sonar-project.properties`, cabeçalho de `server.spec.ts`, `TESTING.md` |
| GWNC-10 | risco da suíte bloqueante | T11 | ⚠️ Partial | 30/30 execuções verdes, mas a intermitência **não reproduziu** — não está resolvida |

**Cobertura**: 10 requisitos, **10 mapeados, 9 verificados, 1 parcial** (GWNC-10 por natureza:
ausência de falha em 30 tentativas não prova correção), 0 órfãos.

## Desvios do plano, declarados

| Task | Plano | O que aconteceu |
| --- | --- | --- |
| T5 | `/socket.io` provavelmente não cobriria | **Cobriu.** `websocket: true` adiciona o upgrade sem remover a rota HTTP; o caso usa o handshake real do engine.io e a linha 197 foi confirmada com `hits ≥ 1` no `coverage-final.json` |
| T9 | Abandonar se exigisse gerar par RS256 | **Exigiu e foi feito assim mesmo.** `@fastify/jwt` recusa chave vazia ("missing public key"). `generateKeyPairSync` são 3 linhas determinísticas, não a espiral que a regra queria evitar; custo medido: suíte de ~3s para ~4s |
| T9 | Só L75-77 | Incluída também a L92 (parser de `octet-stream`), fechando `app.ts` em 100 % de linha |
| T7 | 2 classes de erro | Encontradas **4** (`UploadTooLargeError` e `UploadMimeNotAllowedError` além das previstas); todas cobertas |
