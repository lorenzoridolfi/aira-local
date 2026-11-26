# Design — Gate do api-gateway, recorte de *new code*

**Spec**: [`spec.md`](spec.md) · **Inventário**: [`inventario.md`](inventario.md)
**Status**: Draft — aguardando aprovação
**Worktree**: `Plataform-sonar-gateway-new`, branch `spec/sonar-api-gateway-newcode`

Todas as decisões abaixo foram **medidas por spike**, não estimadas. Os artefatos validados
estão em [`spikes/`](spikes/) e o repositório foi devolvido limpo — a implementação acontece na
fase Execute, com commits atômicos.

**Baseline medido** (`02bb9845`, Node 24.15, `pnpm --filter api-gateway run test:coverage`):
14 arquivos de teste, **131 testes verdes**, `Statements 84,81 % (257/303)`,
`Branches 84,21 % (160/190)`, `Lines 85,4 % (234/274)` — o `line_coverage` bate exatamente
com o do painel remoto, então a medição local prevê a remota.

---

## Princípio que organiza o design

> **Toda linha de produção que esta feature tocar entra no `new_code` do próximo scan.**

Daí decorrem duas regras que valem para todas as decisões:

1. **Prefira cobrir sem mover código.** Um teste novo não gera código novo — arquivos
   `*.spec.ts` estão sob `sonar.test.inclusions` e ficam fora do recorte. Refatorar para
   "facilitar o teste" cria linhas novas que precisam nascer cobertas, e pode devolver ao
   `new_coverage` mais do que resolve.
2. **Correção de issue e teste da linha corrigida andam juntos, no mesmo commit.** Corrigir
   uma issue numa linha e deixar a condição resultante descoberta troca uma reprovação
   (`new_maintainability_rating`) por outra (`new_coverage`).

---

## Arquitetura das mudanças

Nenhuma mudança estrutural. O serviço continua com o mesmo grafo de módulos; o trabalho é
**3 edições cirúrgicas de produção** e **5 arquivos de teste** (2 novos, 3 estendidos).

```mermaid
graph LR
    subgraph prod["produção — 3 linhas, +1 constante"]
        E["config/env.ts:80<br/>S6606 → ??="]
        H["errors/error-handler.ts:16<br/>S1874 → clientGone"]
        U["services/upstream-uploader.ts:47<br/>S4325 → remove as unknown"]
    end
    subgraph novos["testes novos"]
        S["__tests__/server.spec.ts<br/>server.ts 0% → 100%"]
        P["__tests__/proxy-upstream-down.spec.ts<br/>os 6 onError 502"]
    end
    subgraph estendidos["testes estendidos"]
        EH["error-handler.spec.ts<br/>clientGone + ramo 413"]
        DU["documents-upload.spec.ts<br/>ramos de erro + schema + AppError"]
        EV["env.spec.ts (novo)<br/>safeParse inválido"]
    end
    H --> EH
    E --> EV
```

---

## Decisão 1 — `server.ts`: cobrir por mock, **não** extrair `bootstrap.ts` ✅ medido

A spec deixou a escolha aberta entre (a) extrair `start()` para um módulo testável e (b) testar
o módulo como está, com `vi.mock` + `import()` dinâmico. **Medido: (b) vence em tudo.**

| | (a) extrair `bootstrap.ts` | **(b) mock + `import()` dinâmico** |
| --- | --- | --- |
| Cobertura de `server.ts` | casca continua **0 %** | **100 % (12/12 stmts, 2/2 branches, 4/4 funcs)** |
| Linhas de produção novas no scan seguinte | ~15 (arquivo novo + casca reescrita) | **0** |
| Risco de regressão no *entrypoint* | real — `dist/server.js` é o `main` e o `CMD` da imagem | **nenhum** |
| Testes necessários | 3 + ajuste de import | **3** |

**Resultado do spike** (`spikes/server.spec.ts.validado`, executado):
`Statements 100 % (12/12) · Branches 100 % (2/2) · Functions 100 % (4/4)`.

Mecânica que funcionou:

- `vi.hoisted()` para os dublês — a factory de `vi.mock` é içada e não enxerga `const` de
  módulo; sem `vi.hoisted` o erro é *Cannot access before initialization*.
- `vi.mock` de `../config/secret-loader.js`, `../app.js` e `pino`. **`env` não precisa de
  mock**: todo campo do `EnvSchema` tem `default`, então `loadEnv()` nunca falha em teste.
- `vi.resetModules()` no `beforeEach` + `await import('../server.js')` por caso — é o que
  permite reexecutar o *top-level await* com estado diferente.
- `vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)` — sem isso o
  caminho de falha mata o processo do vitest.
- A terceira asserção cobre as L10-11 (os `formatters`/`timestamp` do `pino`, que só existem
  como callbacks): o dublê de `pino` **captura as options** e o teste invoca
  `options.formatters.level('warn')` e `options.timestamp()`. Sem isso a cobertura para em
  83,3 %.

**Interfaces exercidas** (contrato, não implementação): `loadSecretIntoEnv()` chamada uma vez;
`buildApp().listen()` chamada uma vez; `log.info` recebendo `context: 'StartupConfig'` com
`{ value, origin }` por chave de `UPSTREAM_URL_KEYS`; e, no caminho de falha,
`console.error` com JSON `level: 'fatal'` seguido de `process.exit(1)`.

---

## Decisão 2 — S1874: `request.raw.destroyed && !request.raw.complete` ⚠️ risco controlado

**Fonte** (Passo 1 da cadeia de verificação — `@types/node@22.19.17` do próprio projeto,
`node_modules/@types/node/http.d.ts`):

- L1249 `aborted: boolean` — `@deprecated Since v17.0.0,v16.12.0 - Check message.destroyed
  from stream.Readable.`
- L1284 `complete: boolean` — *"particularly useful as a means of determining if a client or
  server fully transmitted a message before a connection was terminated"*.

**`destroyed` sozinho não serve.** Ele também fica `true` no término **normal** da mensagem;
usá-lo puro faria toda resposta de erro cair no ramo silencioso e o cliente receberia conexão
encerrada sem corpo. O `&& !complete` é o que restaura a semântica de "abortado":

```ts
// substituto NÃO deprecado de request.raw.aborted
const clientGone = request.raw.destroyed && !request.raw.complete;

if (reply.raw.headersSent || clientGone || error.code === 'UND_ERR_ABORTED') { … }
```

⭐ **Achado do spike, e é o que torna esta decisão arriscada**: a suíte continuou **131/131
verde** com `request.raw.aborted` já removido. O teste de abort existente
(`error-handler.spec.ts:37`) monta `request = { raw: { aborted: true } }` **e** um erro
`code: 'UND_ERR_ABORTED'` — o terceiro termo da disjunção sozinho o mantém verde. Ou seja:

- **hoje não existe teste que isole o ramo do abort**;
- a suíte verde **não é evidência** de que a troca preservou o comportamento;
- e o spike mediu a consequência: `error-handler.ts` caiu de `Branches 93,33 %` para
  `88,23 %` — a condição nova nasce descoberta, numa linha nova. Exatamente o pior caso.

**Mitigação, obrigatória no mesmo commit**: três casos que exercitam cada perna isoladamente,
com o erro **sem** `UND_ERR_ABORTED` para que a disjunção não mascare:

| Caso | `raw.destroyed` | `raw.complete` | `error.code` | Esperado |
| --- | :---: | :---: | --- | --- |
| cliente sumiu no meio | `true` | `false` | `'ERR_X'` | não chama `send` |
| requisição completa, erro comum | `true` | `true` | `'ERR_X'` | responde 500 JSON |
| conexão viva | `false` | `false` | `'ERR_X'` | responde 500 JSON |

Reusa o padrão já presente no arquivo: captura do callback via `setErrorHandler` num
`fakeApp`, sem subir servidor.

---

## Decisão 3 — S6606 e S4325: seguros, com um efeito colateral medido ✅

**S6606** (`env.ts:80`): `if (!_env) _env = loadEnv();` → `_env ??= loadEnv();`

⚠️ **Efeito colateral medido**: as condições do arquivo caem de **6 para 4** (`??=` conta como
uma; o `if` contava duas). As **descobertas continuam 2** (L25 e L63) — a correção não cria
condição nova. Mas como `coverage` do Sonar é `(linhas + condições)`, o arquivo vai de
`14/18 = 77,8 %` para `12/16 = 75 %`. **A P2-3 zera isso**: cobrir L64-65 leva a
`15/16 = 93,8 %`. Por isso as duas andam juntas — corrigir o S6606 sem a P2-3 piora o arquivo.

**S4325** (`upstream-uploader.ts:47`): remover o `as unknown`.
`response.body.json()` já devolve `Promise<unknown>`, e `.catch(() => ({}))` mantém `unknown`.
✅ `tsc --noEmit` passa com `strict: true` e `noUncheckedIndexedAccess: true` — a armadilha
registrada no `apps/web` (scanner sem `strictNullChecks` × `tsc` estrito) **não** se aplica
aqui, porque o que sobra não é um `!` e sim uma asserção genuinamente redundante. Medido, não
suposto.

✅ **Lint**: o serviço tem **2 warnings pré-existentes** (`consistent-type-imports` em
`auth.helpers.ts:32` e `upstream-uploader.ts:1`) e **0 erros**. Verificado que os mesmos 2
warnings aparecem no código intocado — as correções não introduzem nenhum. O critério é
"0 erros e nenhum warning **novo**", não "0 warnings".

---

## Decisão 4 — os 6 `onError` de 502: upstream em porta fechada, arquivo novo

`app.ts` tem 6 blocos `onError` idênticos em 0 hits. O padrão do repositório para isso já
existe e é o de `personas-prefix.spec.ts`: definir `process.env.API_*_URL` **antes** do
`await import('../app.js')` — `env` é um `Proxy` com cache preguiçoso, então a ordem importa.

**Não usar `MockAgent` do undici aqui.** `documents-upload.spec.ts` o usa com
`setGlobalDispatcher`, e funciona lá porque `proxyUpload` chama `undiciRequest` diretamente.
`@fastify/http-proxy` monta o **próprio** `Pool` via `reply-from` e não passa pelo dispatcher
global — o mock não intercepta.

**Forma escolhida**: apontar cada URL de upstream para uma porta comprovadamente fechada (subir
um servidor em `127.0.0.1:0`, capturar a porta, fechá-lo) e disparar uma request por prefixo.

| Prefixo | URL de env | Linha do `onError` |
| --- | --- | ---: |
| `/auth` | `API_AUTH_URL` | 151 |
| `/app/documents/events` | `API_APP_URL` | 166 |
| `/app` | `API_APP_URL` | 182 |
| `/socket.io` | `API_APP_URL` | 197 |
| `/personas` | `API_PERSONAS_URL` | 211 |
| `/squad` | `API_AI_SQUAD_URL` | 225 |

⚠️ **`/socket.io` é o caso incerto**: o proxy está com `websocket: true`, e não verifiquei se
`app.inject` (HTTP puro, sem *upgrade*) aciona o `onError` dele. **Não afirmo que funciona.**
Se não acionar, a task registra a linha como não coberta e segue — 5 dos 6 já entregam o
essencial, e o custo de forçar um *upgrade* real na suíte não se justifica por 1 linha.

O `rewriteRequestHeaders` (L162) é exercido de graça pelo caso `/app/documents/events`, e o
`done(null, payload)` do parser de `application/octet-stream` (L92) já é exercido pelo fluxo de
upload — cabe na P2-2, não aqui.

**L75-77 (`NODE_ENV !== 'test'`)**: cobrir exige construir o app com `NODE_ENV=development`, o
que liga `authPlugin` e `tenantContextPlugin` e passa a exigir JWT em toda rota. O design
propõe um arquivo próprio que só constrói o app nesse modo e prova que os plugins foram
registrados (uma rota protegida respondendo 401 em vez de 200) — **sem** tentar proxy. São 2
linhas e 1 condição; se o custo aparecer maior que isso na execução, a task pode ser
abandonada sem prejuízo ao gate, e o abandono precisa ser registrado.

---

## Decisão 5 — ramos de erro do upload: estender o arquivo existente

`documents-upload.spec.ts` já tem a infraestrutura toda (`FormData`, `MockAgent`,
`buildMultipart`, `app.inject`). Estender custa menos que criar, e mantém os casos do mesmo
fluxo juntos.

| Alvo | Linha(s) | Como exercitar |
| --- | --- | --- |
| campo de arquivo ausente | `upload.route.ts:21` | multipart só com campos, sem `file` → 422 `UPLOAD_VALIDATION_ERROR` |
| `x-file-size` ausente/inválido | `upload.route.ts:34-35` | omitir o header e mandar `'abc'` → 422 com `details.received` |
| stream truncado | `upload.route.ts:70` | payload acima de `UPLOAD_MAX_FILE_SIZE_BYTES` |
| ramo 413 do handler | `error-handler.ts:36-38` | erro com `code: 'FST_REQ_FILE_TOO_LARGE'` → 413 `UPLOAD_TOO_LARGE` |
| falha de conexão | `upstream-uploader.ts:44` | `MockAgent` com `replyWithError` |
| upstream ≥ 400 | `upstream-uploader.ts:50` | `MockAgent` respondendo 500 |
| `UploadValidationError` / `UpstreamError` | `app-error.ts:15-16,30-31` | instanciar e assertar `code`/`httpStatus` — teste de unidade puro, sem app |
| `UploadSuccessSchema` / `UploadErrorSchema` | `upload.schema.ts:3,13` | `safeParse` de um payload válido e de um inválido |

Os dois últimos não precisam de servidor: são unidades puras e cobrem, sozinhas, 6 linhas
que hoje seguram dois arquivos em 0 % e 63,6 %.

---

## Decisão 6 — `env.ts` L64-65: arquivo de teste novo, com isolamento explícito

`loadEnv()` é exportada, então o caso não exige truque de módulo: basta chamá-la com um
`process.env` que reprove no `EnvSchema`.

⚠️ **O teste mexe em estado global** (`process.env` e o cache `_env` do `Proxy`). Precisa
restaurar `process.env` no `afterEach` e espiar `process.exit`, senão contamina os demais
testes de forma dependente de ordem. Por isso vai em **arquivo próprio** (`env.spec.ts`), e não
dentro de um arquivo que já constrói o app — o isolamento por arquivo do vitest é a garantia
mais barata aqui.

O `EnvSchema` dá `default` a tudo, então reprovar exige violar um tipo: `PORT: 'não-numérico'`
(o `z.coerce.number().int().positive()` falha) é o caminho mais direto.

---

## Reuso — o que já existe e não precisa ser inventado

| Padrão | Onde já está | Uso aqui |
| --- | --- | --- |
| Upstream real em `127.0.0.1:0` + `process.env` antes do `import()` | `personas-prefix.spec.ts:18-26` | Decisão 4 |
| `MockAgent` + `disableNetConnect` + `setGlobalDispatcher` | `documents-upload.spec.ts:19-23` | Decisão 5 (só `proxyUpload`) |
| `buildMultipart(content, filename, mime)` | `documents-upload.spec.ts:28` | Decisão 5 |
| Captura do callback do `setErrorHandler` via `fakeApp` | `error-handler.spec.ts:39-45` | Decisão 2 |
| `app.inject` sobre `buildApp()` com `beforeAll`/`afterAll` | `health.spec.ts:15-28` | Decisões 4 e 5 |
| `vi.hoisted` + `vi.mock` + `vi.resetModules` | **novo no serviço** | Decisão 1 (validado no spike) |

---

## Projeção de resultado

Medido no spike parcial (só `server.spec.ts` + as 3 correções): **134 testes**,
`Lines 89,81 % (247/275)`, `Statements 88,77 %`. Ou seja, o item mais caro do design já foi
executado e entregou **+4,4 pontos**.

| Etapa | `Lines` | `coverage` do Sonar (est.) |
| --- | ---: | ---: |
| baseline | 85,40 % | 84,7 % |
| + Decisão 1 (`server.ts`) e 2/3 (as 3 issues) | **89,81 % — medido** | ~88 % |
| + Decisões 4, 5 e 6 | ~96 % — projetado | ~93 % |

⚠️ A coluna do Sonar é **projeção**, não medição: `coverage` do Sonar inclui condições, e a
correlação lcov→Sonar já se mostrou enviesada em outro serviço deste monorepo. O número que
vale é o do `pnpm sonar:scan --target=api-gateway` na instância local, previsto na spec.

---

## Estratégia de erro e regressão

| Cenário | Tratamento | Impacto |
| --- | --- | --- |
| A troca do S1874 muda o comportamento do handler | 3 casos isolando cada perna, no mesmo commit; erro sem `UND_ERR_ABORTED` para a disjunção não mascarar | Alto se escapar — o handler já derrubou o gateway inteiro uma vez |
| `/socket.io` não aciona `onError` por `inject` | Registrar a linha como não coberta e seguir | 1 linha; nenhum efeito no gate |
| Teste de `env.ts` vaza `process.env` | Arquivo próprio + restauração no `afterEach`; rodar a suíte isolada **e** completa | Falha dependente de ordem, cara de diagnosticar |
| Suíte vermelha publica lcov parcial | `reportOnFailure: true` está ligado — conferir a saída da suíte antes de acreditar na cobertura | Manda o diagnóstico para o lugar errado |
| Teste intermitente (1 em ~50) | Execução em lote com `grep -vE '^\{"level"'` **antes** de qualquer busca | A suíte é bloqueante no buildspec |

---

## Tech Decisions

| Decisão | Escolha | Razão |
| --- | --- | --- |
| Como cobrir `server.ts` | `vi.mock` + `import()` dinâmico | Medido: 100 % vs. casca em 0 %, e **zero** linha de produção nova |
| Substituto de `raw.aborted` | `destroyed && !complete` | `destroyed` puro também é `true` no término normal; `complete` é o discriminante documentado |
| Onde testar os 502 | Upstream em porta fechada, arquivo novo | `MockAgent` não intercepta o `Pool` próprio do `reply-from` |
| Ramos de upload | Estender `documents-upload.spec.ts` | Infraestrutura pronta; casos do mesmo fluxo juntos |
| `env.ts` inválido | Arquivo `env.spec.ts` próprio | Mexe em `process.env` e no cache do `Proxy`; isolamento por arquivo é a garantia mais barata |
| Ordem S6606 × P2-3 | Mesma onda | Isolado, o `??=` **piora** o arquivo de 77,8 % para 75 % |
| Critério de lint | 0 erros e nenhum warning novo | Os 2 warnings existentes são pré-existentes, verificado no código intocado |
