# Gate do api-gateway — fechar o recorte de *new code* e tirar as bombas-relógio

**Alvo**: projeto `Aira-Plataform-Dev-Api-Gateway` no `sonarlab.mjv.com.br`, código em
`apps/api-gateway`.
**Worktree**: `/Users/user/Projetos/Aira/Plataform-sonar-gateway-new`, branch
`spec/sonar-api-gateway-newcode`, a partir de `origin/develop` (`02bb9845`).
**Dados**: todos os números desta spec estão medidos em [`inventario.md`](inventario.md),
análise `c83bf91c` de `2026-08-05T01:33:53Z`. Nenhuma spec anterior foi usada como referência.

---

## Problem Statement

O gate do api-gateway está em **ERROR** com **12 das 14 condições verdes**. As 7 condições que
reprovavam em 30/07 fecharam — as duas que restam são de **código novo**:
`new_maintainability_rating` em **B** (limite A) e `new_coverage` em **61,7 %** (limite 80 %).

O que torna isso mais do que uma lista de correções é o comportamento do recorte. O período é
`PREVIOUS_VERSION` sem versão declarada, ou seja, **o baseline é sempre a análise anterior**.
As 3 issues nasceram no scan de hoje (`creationDate = 2026-08-05T01:33:53Z`) e as 44 linhas de
`server.ts` só são "novas" porque o arquivo mudou desde 30/07. **No próximo scan as duas
condições passam sozinhas, sem uma linha de código alterada** — e voltam a reprovar na primeira
MR que encostar em `server.ts` (0 % de cobertura), `upload.schema.ts` (0 %), `app-error.ts`
(63,6 %), `upstream-uploader.ts` (72,7 %), `upload.route.ts` (76,7 %), `env.ts` (77,8 %) ou
`app.ts` (79,7 %).

Some-se a isso o `sonar.technicalDebt.developmentCost = 5` da instância (um sexto do default
de 30): o orçamento de débito para manter rating A em código novo é de **0,25 minuto por linha
nova**. Uma única issue de 15 minutos numa MR de 40 linhas já reprova. O alvo praticável não é
"pouca dívida em código novo" — é **zero**.

Esta spec, portanto, não é sobre pintar o painel de verde uma vez. É sobre remover os pontos
que fazem o gate reprovar de novo, e deixar registrado por escrito por que ele reprova.

---

## Goals

- [ ] `new_maintainability_rating` = **A** e `new_coverage` ≥ **80 %** na análise remota
      seguinte ao merge em `homolog` — com **zero** `violations` de código novo, não com 3 que
      caducaram por troca de baseline.
- [ ] `violations` do projeto de **5 → 2** (as 2 remanescentes são `S1135`/TODO, `INFO`, sem
      efeito em condição alguma do gate).
- [ ] `coverage` *overall* de **84,7 % → ≥ 92 %**, com **`server.ts`, `upload.schema.ts` e
      `app-error.ts` saindo de 0 %/63,6 % para ≥ 80 %** — os três arquivos que hoje garantem
      reprovação em qualquer MR que os toque.
- [ ] Zero linha de **produção** alterada por esta spec que fique descoberta, para que o
      próprio merge não reprove o `new_coverage` do scan seguinte.
- [ ] Nenhuma supressão: sem `sonar.issue.ignore.multicriteria`, sem `// NOSONAR`, sem marcar
      issue como *Won't fix* no painel.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Alterar `sonar.technicalDebt.developmentCost` na instância | Configuração global do servidor, afeta os 6 projetos e não é versionada neste repo. O achado fica registrado no [`inventario.md`](inventario.md) §4 para virar conversa com quem administra o sonarlab. |
| Remover `sonar.scm.disabled=true` do buildspec | Mudaria o recorte de *new code* de todas as análises futuras no meio de um conserto de gate. Merece medição A/B própria. |
| Investigar a fundo o teste intermitente (1 em ~50 execuções) | Pendência herdada, causa desconhecida, não reproduzida em ~45 execuções. Ver P3-2: aqui só se captura evidência se ela aparecer. |
| As 2 issues `S1135` (TODO) em `auth.helpers.ts` | São `INFO`. Não entram em `new_software_quality_*_issues` nem em `software_quality_*_issues`, e resolvê-las significa fazer o trabalho que o TODO descreve — outro escopo. |
| Elevar `security_hotspots_reviewed` por revisão real | O projeto tem 0 hotspots; a condição passa por ausência de métrica. Sem hotspot, não há o que revisar. |
| Alinhar o gate ao `Sonar way` moderno | O projeto usa `Sonar way (legacy)`, que é o default da instância. Trocar de gate é decisão de plataforma. |

---

## User Stories

### P1-1: Zerar as 3 issues de código novo ⭐ MVP

**User Story**: Como responsável pelo api-gateway, quero que o código novo entre sem nenhuma
issue de manutenibilidade, para que `new_maintainability_rating` seja A por mérito e não por
caducidade do baseline.

**Why P1**: É a condição vermelha mais barata (21 min de débito somados) e a única cujo
conserto é verificável linha a linha. Com o `developmentCost` da instância em 5, qualquer
issue remanescente reprova a próxima MR pequena.

⭐ **As três issues estão em linhas já cobertas por teste** (`env.ts:80`, `error-handler.ts:16`
e `upstream-uploader.ts:47` — as linhas descobertas desses arquivos são outras). Corrigi-las
não introduz código novo descoberto, desde que a correção não desloque a lógica para linhas
sem exercício.

**Acceptance Criteria**:

1. WHEN o scanner analisar `src/config/env.ts` THEN `typescript:S6606` na linha do
   *lazy init* de `_env` SHALL desaparecer, e o `env` SHALL continuar resolvendo cada chave
   uma única vez — provado pelos testes já existentes que leem `env` mais de uma vez na mesma
   execução.
2. WHEN o scanner analisar `src/errors/error-handler.ts` THEN `typescript:S1874` sobre
   `aborted` SHALL desaparecer **sem alterar o comportamento observável do handler**: o teste
   de `error-handler.spec.ts` que hoje prova "requisição abortada ⇒ nenhum corpo enviado"
   SHALL continuar verde, e SHALL existir teste novo cobrindo a condição substituta.
3. WHEN uma resposta já estiver em *streaming* (`reply.raw.headersSent`) ou o erro for
   `UND_ERR_ABORTED` THEN o handler SHALL apenas logar e retornar, **sem** chamar
   `reply.send` — o `throw` síncrono de `FST_ERR_REP_INVALID_PAYLOAD_TYPE` dentro do
   `errorHandler` derruba o processo inteiro, e nenhuma correção de S1874 pode reabrir essa
   porta.
4. WHEN o scanner analisar `src/services/upstream-uploader.ts` THEN `typescript:S4325` SHALL
   desaparecer E `pnpm --filter api-gateway run typecheck` SHALL sair 0. O `tsc` deste serviço
   roda com `strict: true` e `noUncheckedIndexedAccess: true`, enquanto o scanner do Sonar não
   — a asserção "desnecessária" para o Sonar pode ser exigida pelo compilador.
5. WHEN `pnpm --filter api-gateway run lint` rodar THEN SHALL sair com 0 erros e 0 warnings.

**Independent Test**: `pnpm sonar:scan --target=api-gateway` contra a instância local e
`api/issues/search?componentKeys=…&rules=typescript:S6606,typescript:S1874,typescript:S4325`
retornando `total: 0`; suíte e typecheck verdes.

---

### P1-2: Cobrir `src/server.ts`, hoje em 0 % ⭐ MVP

**User Story**: Como responsável pelo api-gateway, quero que o *bootstrap* do servidor seja
exercido por teste, para que o `new_coverage` alcance 80 % e para que tocar no arquivo deixe de
ser uma reprovação garantida.

**Why P1**: `server.ts` responde por **15 dos 23 elementos descobertos** do recorte atual.
Cobrir **todo o resto** do código novo e deixar `server.ts` de fora resulta em 75 % — ainda
reprovado. Não existe caminho para 80 % que não passe por ele. É também o arquivo que o Sonar
marcou **inteiro** como novo (44 de 44 linhas), o que multiplica o dano quando ele muda.

**Acceptance Criteria**:

1. WHEN a suíte rodar THEN `src/server.ts` SHALL ficar com cobertura ≥ 80 % no relatório do
   vitest, com as linhas L15/L17/L21 (carga do secret, log de `StartupConfig`, mapa de
   upstreams), L27/L28 (`buildApp` + `listen`) e L38–L42 (`try`/`catch` com `process.exit(1)`)
   exercidas.
2. WHEN o *bootstrap* concluir com sucesso THEN SHALL emitir uma linha de log com
   `context: 'StartupConfig'` contendo, para cada uma das três chaves de `UPSTREAM_URL_KEYS`,
   o par `{ value, origin }` — e `origin` SHALL refletir `'secret'`, `'environment'` ou
   `'default'` conforme a procedência real da variável.
3. WHEN `loadSecretIntoEnv()` ou `app.listen()` lançar THEN o processo SHALL escrever no
   `stderr` um JSON com `level: 'fatal'` e `service: 'api-gateway'` e SHALL encerrar com
   código 1 — o crash-loop no ECS é o sinal de misconfig que a operação espera, e engolir o
   erro transformaria "gateway não subiu" em container aparentemente saudável.
4. WHEN o teste desse caminho rodar THEN SHALL **não** matar o processo do vitest nem abrir
   porta real: `process.exit` e `app.listen` SHALL ser substituídos por dublês.
5. WHEN o bootstrap for reorganizado para permitir teste THEN toda linha de produção nova ou
   movida SHALL ficar coberta, e `pnpm --filter api-gateway run build` SHALL continuar
   produzindo `dist/server.js` como *entrypoint* — é o `main` do `package.json` e o `CMD` da
   imagem.

**Independent Test**: `pnpm --filter api-gateway run test:coverage` mostrando `server.ts` (e o
módulo de bootstrap, se extraído) ≥ 80 %, e o container subindo com
`docker build -f apps/api-gateway/Dockerfile .` seguido de boot local.

**Área a decidir no Design**: `server.ts` tem *top-level await* e `process.exit(1)`, então
importá-lo num teste executa o boot. As duas saídas conhecidas são (a) extrair `start()` para
um módulo `bootstrap.ts` testável, deixando `server.ts` como casca mínima, ou (b) testar por
`import()` dinâmico com `vi.mock` de `./app.js`, `./config/secret-loader.js` e `process.exit`.
A opção (a) cria linhas novas que precisam nascer cobertas; a (b) não move código, mas deixa
a casca em 0 %. **A escolha muda o número final e precisa ser medida antes de ser adotada.**

---

### P2-1: Cobrir os ramos de indisponibilidade de upstream em `app.ts`

**User Story**: Como operador, quero que o comportamento do gateway diante de um upstream fora
do ar seja verificado por teste, para que a resposta 502 seja um contrato e não um acidente.

**Why P2**: São 6 blocos `onError` idênticos (L151, L166, L182, L197, L211, L225) mais o
`rewriteRequestHeaders` (L162) e o `done(null, payload)` do *content-type parser* (L92), todos
em 0 hits. `app.ts` é o maior arquivo do serviço (178 ncloc) e está a 79,7 % — **abaixo do
limite de 80 %**, o que significa que qualquer linha nova descoberta nele reprova.

**Acceptance Criteria**:

1. WHEN um upstream proxiado estiver inacessível THEN o gateway SHALL responder **502** com
   corpo `{ code: 'UPSTREAM_UNAVAILABLE' }`, e isso SHALL valer para cada um dos 6 proxies
   registrados — um caso de teste por proxy, não um só generalizado.
2. WHEN a requisição chegar com *content-type* que exige o parser customizado THEN o payload
   SHALL ser repassado sem alteração (o `done(null, payload)` da L92 exercido).
3. WHEN `env.CORS_ORIGIN` for `'*'` THEN a origem do CORS SHALL ser `true`, e WHEN for um valor
   concreto THEN SHALL ser esse valor — as duas pernas do ternário da L60.
4. WHEN o *health* do upstream responder algo diferente de `status: 'ok'` THEN o agregado SHALL
   reportar `'degraded'` (a perna descoberta da L27).
5. WHEN a suíte rodar THEN `src/app.ts` SHALL ficar ≥ 90 % de cobertura.

**Independent Test**: `app.ts` ≥ 90 % no relatório do vitest, com os 6 casos de 502 nomeados
individualmente na saída do `vitest run`.

**Nota**: as L76/L77 (`authPlugin` e `tenantContextPlugin`) só executam quando
`NODE_ENV !== 'test'`, e os testes nunca entram nesse ramo. Cobri-las exige construir o app com
`NODE_ENV` diferente de `test` — decidir no Design se vale, ou se o ganho de 2 linhas paga o
risco de acordar autenticação real na suíte.

---

### P2-2: Cobrir os ramos de erro do fluxo de upload

**User Story**: Como consumidor da API de documentos, quero que cada rejeição de upload tenha
código e status verificados por teste, para que o cliente possa confiar no contrato de erro.

**Why P2**: Concentra quatro arquivos de uma vez — `upload.route.ts` (76,7 %),
`upload.schema.ts` (**0 %**), `app-error.ts` (63,6 %) e `upstream-uploader.ts` (72,7 %) — e
fecha a única linha de *new code* descoberta de `error-handler.ts` (a L37, do ramo 413).

**Acceptance Criteria**:

1. WHEN o multipart chegar sem campo de arquivo THEN a rota SHALL lançar
   `UploadValidationError` e o cliente SHALL receber **422** com
   `code: 'UPLOAD_VALIDATION_ERROR'`.
2. WHEN o header `x-file-size` estiver ausente, não numérico ou ≤ 0 THEN a rota SHALL lançar
   `UploadValidationError` com `details.received` refletindo o valor recebido (ou `null`).
3. WHEN o stream for truncado pelo limite do gateway THEN a rota SHALL lançar
   `UploadTooLargeError`; e WHEN o erro chegar ao handler como `statusCode === 413` ou
   `code === 'FST_REQ_FILE_TOO_LARGE'` THEN a resposta SHALL ser **413** com
   `code: 'UPLOAD_TOO_LARGE'` — cobrindo a L37, que é código novo descoberto.
4. WHEN a conexão com o api-app falhar THEN `proxyUpload` SHALL lançar `UpstreamError` com
   `details.cause`; e WHEN o upstream responder ≥ 400 THEN SHALL lançar `UpstreamError` com
   `details.statusCode` e `details.upstreamBody`.
5. WHEN `UploadValidationError` e `UpstreamError` forem instanciadas THEN SHALL expor
   `code`/`httpStatus` iguais a `'UPLOAD_VALIDATION_ERROR'`/422 e `'UPSTREAM_ERROR'`/502 —
   as 4 linhas hoje descobertas de `app-error.ts`.
6. WHEN `UploadSuccessSchema` e `UploadErrorSchema` forem exercidos THEN SHALL aceitar um
   payload válido e rejeitar um inválido, tirando `upload.schema.ts` de 0 %.
7. WHEN a suíte rodar THEN os quatro arquivos SHALL ficar ≥ 90 %, e `error-handler.ts` ≥ 95 %.

**Independent Test**: `documents-upload.spec.ts` e `error-handler.spec.ts` com os casos acima
nomeados, e os quatro arquivos ≥ 90 % no relatório.

---

### P2-3: Cobrir a rejeição de ambiente inválido em `env.ts`

**User Story**: Como operador, quero que a recusa de subir com env inválida seja verificada,
para que a mensagem que aparece no log do ECS seja a que eu espero ler às 3 da manhã.

**Why P2**: São só 2 linhas (L64, L65), mas são o caminho de diagnóstico de misconfig — o mais
lido em incidente — e mantê-las descobertas segura `env.ts` em 77,8 %, abaixo do limite.

**Acceptance Criteria**:

1. WHEN `loadEnv()` receber um `process.env` que reprova no `EnvSchema` THEN SHALL escrever no
   `stderr` a lista de campos inválidos vinda de `fieldErrors` E SHALL encerrar com código 1.
2. WHEN esse teste rodar THEN SHALL usar dublê de `process.exit` e restaurar `process.env` ao
   final, sem vazar estado para os demais testes do arquivo.
3. WHEN a suíte rodar THEN `src/config/env.ts` SHALL ficar ≥ 90 %.

**Independent Test**: `env.ts` ≥ 90 % no relatório, com a suíte inteira ainda verde em execução
isolada e em execução completa (o teste mexe em estado global).

---

### P3-1: Guarda contra o retorno do gate ao vermelho

**User Story**: Como quem vai manter isso depois, quero que a razão de o gate reprovar esteja
escrita junto do código, para que o próximo a mexer não redescubra tudo do zero.

**Acceptance Criteria**:

1. WHEN alguém abrir `apps/api-gateway/sonar-project.properties` THEN SHALL encontrar
   registrado que o `developmentCost` da instância é 5 (não 30) e o que isso implica —
   0,25 min de débito por linha nova, portanto alvo de zero issues em código novo.
2. WHEN alguém abrir `src/server.ts` (ou o módulo de bootstrap) THEN SHALL encontrar registrado
   por que ele precisa continuar coberto: foi marcado inteiro como novo pelo Sonar e é o
   caminho mais curto para derrubar o `new_coverage`.
3. WHEN a documentação de teste do serviço for lida THEN SHALL refletir os arquivos de teste
   adicionados por esta spec.

---

### P3-2: Capturar o teste intermitente, se ele aparecer

**User Story**: Como quem depende do build, quero o nome do teste que falha 1 em ~50, para que
a falha deixe de ser um boato.

**Why P3**: Não é o objeto desta spec e não se reproduz sob demanda — mas a suíte é
**bloqueante** no `buildspec.yml`, e esta spec vai aumentá-la bastante.

**Acceptance Criteria**:

1. WHEN a suíte for executada em lote (≥ 30 repetições) durante a implementação THEN a saída
   SHALL ser filtrada com `grep -vE '^\{"level"'` **antes** de qualquer outra busca — as linhas
   do `pino` contêm "might not behave as expected" e escondem o bloco `Failed Tests`.
2. WHEN uma falha ocorrer THEN o nome do teste, o arquivo e a saída completa SHALL ser
   registrados no `inventario.md`; WHEN nenhuma ocorrer THEN SHALL ser registrado o número de
   execuções sem falha, sem declarar o problema resolvido.

---

## Edge Cases

- WHEN a análise seguinte rodar sem que nada tenha sido corrigido THEN o gate SHALL ficar verde
  assim mesmo (baseline avança, as 3 issues e as 44 linhas de `server.ts` saem do recorte).
  **Um painel verde não é evidência de que esta spec funcionou** — a evidência é
  `new_violations = 0` com `violations = 2` e a cobertura *overall* subindo.
- WHEN esta spec alterar linha de produção que esteja descoberta THEN ela entra no `new_code`
  do próximo scan e derruba o `new_coverage`. Toda linha tocada precisa nascer coberta.
- WHEN a MR for para `develop` THEN **nenhuma análise nova é gerada** — os 6 projetos do
  CodeBuild disparam de `homolog`. O veredito remoto só existe depois do merge
  `develop` → `homolog`.
- WHEN um arquivo for reescrito em bloco THEN o Sonar pode marcá-lo **inteiro** como novo
  (aconteceu com `server.ts`: 44 de 44 linhas, para um diff de 16+/12−). Refatoração ampla em
  arquivo de cobertura baixa é o pior cenário possível para o `new_coverage`.
- WHEN a correção do S1874 trocar `request.raw.aborted` por outra checagem THEN a semântica
  SHALL ser preservada: `aborted` significa "cliente abortou", e um substituto que também dispare
  em término normal muda o comportamento de toda resposta que passa pelo handler.
- WHEN o novo teste de `env.ts` alterar `process.env` THEN SHALL restaurá-lo — `env` é um
  `Proxy` com cache em `_env`, e um vazamento contamina os testes seguintes de forma dependente
  de ordem.
- WHEN a suíte ficar vermelha THEN o `reportOnFailure: true` do `vitest.config.ts` publica um
  lcov **parcial**, e o painel mostra queda de cobertura em vez de suíte quebrada — o
  diagnóstico vai para o lugar errado. Conferir a saída da suíte antes de acreditar no número.

---

## Requirement Traceability

| ID | História | Condição do gate que endereça | Fase | Status |
| --- | --- | --- | --- | --- |
| GWNC-01 | P1-1 | `new_maintainability_rating` (S6606) | Design | Pending |
| GWNC-02 | P1-1 | `new_maintainability_rating` (S1874) | Design | Pending |
| GWNC-03 | P1-1 | `new_maintainability_rating` (S4325) | Design | Pending |
| GWNC-04 | P1-2 | `new_coverage` — 15 dos 23 elementos | Design | Pending |
| GWNC-05 | P1-2 | contrato de falha de boot (exit 1) | Design | Pending |
| GWNC-06 | P2-1 | `new_coverage` — 6 elementos; `app.ts` < 80 % | - | Pending |
| GWNC-07 | P2-2 | `new_coverage` — L37 do 413; 4 arquivos < 90 % | - | Pending |
| GWNC-08 | P2-3 | `env.ts` 77,8 % → ≥ 90 % | - | Pending |
| GWNC-09 | P3-1 | prevenção de regressão (documentação) | - | Pending |
| GWNC-10 | P3-2 | risco da suíte bloqueante | - | Pending |

**Coverage**: 10 requisitos, 0 mapeados para tasks, 10 não mapeados ⚠️ (Design e Tasks
pendentes).

---

## Success Criteria

### Verificável antes do merge (instância local, paridade 26.2)

- [ ] `pnpm --filter api-gateway run test:coverage` verde, sem teste pulado, com o número de
      testes registrado antes/depois.
- [ ] `pnpm --filter api-gateway run typecheck` e `run lint` saindo 0.
- [ ] `pnpm sonar:scan --target=api-gateway` local reportando `violations = 2` (só as duas
      `S1135`) e `coverage` ≥ 92 %.
- [ ] `server.ts` (ou o bootstrap extraído) ≥ 80 %, `app.ts` ≥ 90 %, `upload.schema.ts` e
      `app-error.ts` ≥ 90 %, `error-handler.ts` ≥ 95 %.
- [ ] `git diff origin/develop HEAD -- apps/api-gateway/src` mostrando que **nenhuma linha de
      produção adicionada ou movida** está fora do lcov.
- [ ] `pnpm install --frozen-lockfile` íntegro na raiz e
      `docker build -f apps/api-gateway/Dockerfile .` concluindo — o buildspec usa
      `--frozen-lockfile` puro e o Dockerfile exige lockfile íntegro.

### Verificável só depois do merge em `homolog`

- [ ] Análise nova no painel com data posterior a `2026-08-05T01:33:53Z`.
- [ ] `new_maintainability_rating` = 1 **e** `new_violations` = 0.
- [ ] `new_coverage` ≥ 80 (ou métrica ausente por não haver linha nova a cobrir — o que também
      passa, e deve ser reportado como tal, não como 100 %).
- [ ] `coverage` *overall* ≥ 92, `violations` = 2, duplicação 0,0, os 4 ratings em A.
- [ ] **As 14 condições verdes**, conferidas em `api/qualitygates/project_status` e não pela
      cor do dashboard.

---

## Riscos

| Risco | Impacto | Mitigação |
| --- | --- | --- |
| A correção do S1874 muda o comportamento do `errorHandler` | Alto — este handler já derrubou o gateway inteiro (todas as rotas em `ERR_CONNECTION_REFUSED`) quando enviou corpo sobre `text/event-stream` | Teste para cada perna (`headersSent`, abortada, `UND_ERR_ABORTED`) antes de tocar na condição; AC 3 de P1-1 |
| Refatorar `server.ts` marca linhas novas descobertas | Médio — pode piorar o `new_coverage` que a spec quer consertar | Medir as duas alternativas na instância local antes de escolher; AC 5 de P1-2 |
| Remover a asserção do S4325 quebra o `tsc` | Médio — o scanner não roda com `strictNullChecks`, o `tsc` do serviço roda com `strict` | `typecheck` no critério de aceite, não depois; AC 4 de P1-1 |
| O teste intermitente derruba um build | Médio — a suíte é bloqueante no buildspec | P3-2; execução em lote com o filtro do `pino` |
| O painel só reflete `homolog` | Baixo, mas engana | Nenhuma conclusão remota antes do merge `develop` → `homolog` |
| Gate verde por caducidade do baseline | Alto para a leitura do resultado | O veredito é `new_violations = 0` + cobertura overall, nunca a cor do painel |
