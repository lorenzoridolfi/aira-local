# Testes do `apps/web`: estrutura, execução e dependências

> Levantado em **2026-09-29**, `develop` @ `002dc347`, por **leitura** dos arquivos (a suíte não
> foi executada). Contagens vêm de `find`/`grep`. Quando um número aqui divergir do que você
> medir, confie na medição e **atualize este arquivo**.
> O catálogo **arquivo a arquivo** (alvo, tipo, dublês e fixtures dos 364) está em
> [`TESTING-WEB-CATALOGO.md`](TESTING-WEB-CATALOGO.md).
> O [`TESTING.md`](TESTING.md) cobre o monorepo inteiro. Este arquivo cobre só o web e **vence o
> TESTING.md quando os dois divergem** (lá ainda constam timeout de 5 s e piso 82/75, ambos
> desatualizados).

## 1. Resumo

| Item | Valor |
|---|---|
| Runner | **Vitest 4.1.5** (`vitest ^4.1.4`), ambiente **jsdom 29** |
| Biblioteca de UI | `@testing-library/react` 16 + `user-event` 14 + `jest-dom` 6 (matchers) |
| Cobertura | `@vitest/coverage-v8` 4.1.5 → `coverage/lcov.info` (lido pelo Sonar) |
| Config | `apps/web/vitest.config.ts` (é o **único** arquivo de config de teste) |
| Setup global | `apps/web/src/test/setup.ts` |
| Arquivos de teste | **364** (`*.test.ts`: 142 · `*.test.tsx`: 222) |
| Casos | ~**4.440** chamadas `it`/`test` no código (contagem estática, sem expandir `.each`) |
| Tipos de teste | só **unit/componente em jsdom**. Não há E2E, teste de navegador real, MSW, React Query nem teste visual. Snapshot em arquivo existe em **um** lugar (`readout-modules/paridade.test.tsx`, §7) |
| `packages/aira-ui` e `packages/aira-design-tokens` | **nenhum teste próprio**, nenhum script `test`; o código do `aira-ui` só é exercitado indiretamente pelos testes do `src/` |

## 2. Onde os testes ficam (estrutura)

**Convenção: co-localizado.** O teste mora ao lado do arquivo testado, com o mesmo nome e o sufixo
`.test.ts` (lógica pura, hooks, services) ou `.test.tsx` (qualquer coisa que renderize JSX).
Exceções: só **5 arquivos** usam pasta `__tests__/` (3 pastas: `research/components`, `research/lib`,
`review/lib`).

O `include` do Vitest é `src/**/*.test.{ts,tsx}` — **arquivo fora de `src/` ou com outro sufixo
(`.spec.ts`) não roda**, em silêncio.

**Sufixo composto = recorte de um mesmo alvo** (38 arquivos). O nome diz qual aspecto o arquivo
isola, e é assim que se divide um componente/provider grande:

```
providers/AuthProvider.test.ts               núcleo
providers/AuthProvider.refresh.test.tsx      refresh de token
providers/AuthProvider.401-retry.test.tsx    retentativa após 401
providers/AuthProvider.boot-cliente.test.tsx boot com cliente selecionado
providers/AuthProvider.feature-flags.test.tsx
hooks/use-filtered-fetch.strict-mode.test.tsx   o mesmo hook sob <StrictMode>
features/aira-squad/CanvasView{,.session,.mock}.test.tsx
features/research/ResearchView{,.helpers,.empty,.fetched-path}.test.ts(x)
```

### Distribuição por área (arquivos)

| Área | Arquivos | Observação |
|---|---:|---|
| `features/aira-squad` | **136** | 37% da suíte. `components` 32 · `lib` 25 · `studio/lib` 24 · `library` 13 · `studio/compose` 12 · `studio/plan` 8 · resto (`shelf`, `knowledge`, `deliverable`, `create`, `agent`, views de topo) |
| `features/workspaces` | 42 | `components` 18(+3 `attachments`) · `hooks` 11 · `services` 9 |
| `features/settings` | 34 | |
| `providers/` | 20 | Auth (5 recortes), Tenant(s), Plans, FeatureGuard, AuthGuard, Theme, Language, Review, RunMode… |
| `features/research` | 18 | inclui os 3 `__tests__/` e os clientes SSE de entrevistas |
| `lib/` | 18 | funções puras: `api`, `auth-session`, `slugify`, `redos-guards`, export de PDF/persona… |
| `features/tenants` | 15 | |
| `features/synthetic-users`, `features/review` | 11 cada | |
| `components/shared` | 10 | |
| `features/admin` | 9 | |
| `features/quali-research` | 7 | |
| `hooks/` | 7 | `use-fetch`, `use-filtered-fetch`, `use-mutation`, `use-confirm`… |
| `features/knowledge` | 5 | |
| `components/feedback` | 4 | |
| `features/{users,home,forms,auth}` | 3 cada | |
| `layouts/`, `lib/ui`, `components/ui`, `test/` | 2 cada | os 2 de `src/test/` são *smoke* do próprio harness |
| `features/chat` | 1 | |
| `App.routes.test.tsx` | 1 | monta a **árvore real** do `App.tsx` (troca só `BrowserRouter` por `MemoryRouter`) para provar os guards de rota |

## 3. Como executar

Todos os comandos a partir de `apps/web` (ou `pnpm --filter web <script>` da raiz). Node 24.15.

| Comando | O que roda | Quando usar |
|---|---|---|
| `pnpm test` | `vitest run` — suíte inteira, timeout **15 s**/teste (config) | gate local padrão |
| `pnpm test:watch` | `vitest` em modo watch | desenvolvimento |
| `pnpm test:coverage` | `vitest run --coverage --testTimeout=30000` | gera `coverage/lcov.info`; aplica o **piso global** (§5) |
| `npx vitest run <caminho>` | um arquivo/pasta | iterar num teste |
| `npx vitest run -t "<nome>"` | filtra por nome do caso | |
| `npx vitest run --testTimeout=30000` | suíte com folga de timeout | **gate confiável em máquina carregada** (ver §7) |
| `pnpm typecheck` | `tsc --noEmit` — **inclui os testes** (`tsconfig.include = ["src"]`) | sempre, junto do `test` |
| `pnpm build` | `tsc -b && vite build` — o `tsc -b` também compila os testes | erro de tipo **num teste** quebra o build de produção |
| `pnpm test` (raiz) | `turbo run test` em todos os apps; `dependsOn: ["^build"]`, cache em `coverage/**` | raramente útil para o web isolado |

**Gate do web = `pnpm test && pnpm typecheck && pnpm build`.** O `pnpm lint` **não** entra: o
`eslint` não resolve no pacote e sai `command not found` (registrado no TESTING.md, 05/08).

### Cobertura: medir um arquivo só

O piso é global, então `npx vitest run --coverage <arquivo>` **sai com código 1** (um arquivo cobre
~1% do projeto). Para medir isolado:

```bash
npx vitest run --coverage --coverage.thresholds.lines=0 --coverage.thresholds.branches=0 <arquivo>
```

### Prever o número do Sonar

O `text-summary` do Vitest mostra linhas e ramos **separados**, e inclui `packages/aira-ui/**`
(entra pelo alias). O Sonar mede **um** quociente `(linhas+condições cobertas)/(linhas+condições)`
e só vê `src/`. Para prever o painel:

```bash
pnpm --filter web run test:coverage
node scripts/dev/web-coverage-report.mjs            # só src/, calibrado contra o painel
node scripts/dev/web-coverage-report.mjs --top=40   # arquivos que mais rendem
```

Análise local completa: `pnpm sonar:up` e `pnpm sonar:scan --coverage` (alvo default = `web`,
`scripts/dev/sonar-local.mjs`).

## 4. Configuração (`vitest.config.ts`)

| Chave | Valor | Por quê |
|---|---|---|
| `plugins` | `@vitejs/plugin-react` | JSX/TSX |
| `resolve.dedupe` | `react`, `react-dom`, `react/jsx-runtime`, `react/jsx-dev-runtime` | espelha o `vite.config.js`. **Não** dedupar Radix: forçaria resolução em `apps/web/node_modules`, onde ele não existe, e quebra todo teste com dialog/dropdown |
| `alias @` | `./src` | igual ao `tsconfig.paths` |
| `alias @aira/ui` | `./node_modules/@aira/ui/src` | usa o **fonte** do design system (link do workspace), não um build — por isso não há `build` prévio do pacote para testar |
| `test.globals` | `true` | `describe/it/expect` existem sem import, mas a convenção do projeto é **importar de `vitest`** explicitamente |
| `test.environment` | `jsdom` | para todos os arquivos; nenhum usa `// @vitest-environment` |
| `test.setupFiles` | `./src/test/setup.ts` | §6 |
| `test.css` | `false` | CSS não é processado; nenhum teste afere estilo computado |
| `test.include` | `src/**/*.test.{ts,tsx}` | |
| `test.testTimeout` | **15000** | tem de ser maior que a maior espera declarada dentro de um teste (`findBy(..., { timeout: 5000 })` dos readouts com `React.lazy`) |
| `coverage.provider` | `v8` | |
| `coverage.reporter` | `text-summary`, `lcov` | `lcov` é o que o Sonar lê |
| `coverage.reportOnFailure` | `true` | sem isto uma falha apaga o relatório e publica 0% |
| `coverage.include` | `src/**/*.{ts,tsx}` | arquivo sem teste entra como 0% |
| `coverage.exclude` | `*.test.*`, `src/test/**`, `src/mocks/**`, `src/components/ui/**`, `*.d.ts` | **espelha `sonar.coverage.exclusions`** — manter os dois em sincronia |
| `coverage.thresholds` | `lines: 81`, `branches: 73` | piso contra regressão (medido 05/08 menos ~1 pt). Régua **não filtrada** (inclui `aira-ui`), por isso não é o número do painel. Ao subir a cobertura, suba o piso |

## 5. Dependências

### Pacotes (devDependencies de `apps/web/package.json`)

| Pacote | Papel |
|---|---|
| `vitest` ^4.1.4 (instalado 4.1.5) | runner |
| `@vitest/coverage-v8` 4.1.5 (pin exato) | cobertura |
| `jsdom` ^29 | DOM simulado. O `pnpm-workspace.yaml` força `jsdom>undici: ^7.29.0` (override de segurança) |
| `@testing-library/react` ^16.3 | `render`, `screen`, `renderHook`, `waitFor`, `within`, `cleanup` |
| `@testing-library/dom` ^10.4 | peer do RTL |
| `@testing-library/user-event` ^14.6 | interação realista (107 arquivos) |
| `@testing-library/jest-dom` ^6.9 | matchers (`toBeInTheDocument`…), carregados via `/matchers` |
| `@vitejs/plugin-react` ^4.3 | transform |
| `vite` ^6 | base do Vitest (o web usa vite@6; as APIs usam vite@7 — daí as várias cópias de vitest no monorepo, §6) |

Não há MSW, `jest-axe`/axe, Playwright, Cypress nem Storybook test runner.

### Dependências de ambiente

- **Nenhum serviço externo.** Nenhum teste fala com API, banco, gateway, Keycloak ou LLM: toda
  rede é duplicada (§6). A suíte roda offline depois do `pnpm install`.
- **Node 24** (CI e local). O `setup.ts` já compensa o `localStorage` experimental do Node 25+.
- **`pnpm install` na raiz** do monorepo (workspace): o alias `@aira/ui` depende do link
  `node_modules/@aira/ui → packages/aira-ui`.
- Nenhuma variável de ambiente é exigida. `src/lib/env` é mockado onde importa (7 arquivos);
  `vi.stubEnv` aparece em 1.

### Dependência de tipos

`tsconfig.json` do web: `include: ["src"]`, `lib: ES2021`, **sem `strict`/`strictNullChecks`**.
Consequências para quem escreve teste:

- teste é checado por `typecheck` e por `tsc -b` do `build` → erro de tipo em teste derruba o deploy;
- API ES2022+ (`Array.prototype.at`, `Object.hasOwn`…) **passa no Vitest** (Node 24) e **quebra no
  `tsc`**. Use índice explícito.

## 6. Infraestrutura compartilhada

### `src/test/` — o harness

Fica **fora do denominador** de cobertura no Vitest e no Sonar.

| Arquivo | O que oferece | Quem usa de fato |
|---|---|---|
| `setup.ts` | carregado antes de **todo** arquivo (ver abaixo) | todos |
| `fetch.ts` | `jsonResponse(body, { ok, status })`, `errorResponse(status, body)`, `fetchSequence(...respostas)`. O `fetchSequence` instala um `globalThis.fetch` que responde em ordem e **rejeita com mensagem explícita** quando as respostas acabam. Não tem 2º argumento posicional de propósito: as 4 variantes locais antigas tinham semânticas opostas | **3 arquivos**: `auth/AcceptInviteView`, `tenants/hooks/use-customer-members`, `settings/hooks/use-org-access` |
| `providers.tsx` | `renderWithProviders(ui, { initialEntries, review, runMode })` → `MemoryRouter` com `ReviewProvider`/`RunModeProvider` **opt-in**. Não monta `AuthProvider` nem `TenantsProvider` de propósito, porque os dois disparam `fetch` no mount | **1 arquivo**: `settings/components/uso-global/UsoGlobalView`. `QualiResearchView`, `QualiFormsView` e `CanvasView` têm `renderWith*` **locais**, com o mesmo nome |
| `transport.ts` | `installFakeWebSocket()` (`new WebSocket` nativo), `fakeSocketIo()` (socket.io) e `sseDouble()` (substitui `connectDocumentSse`). Todos registram o encerramento, que é o que prova o cleanup no unmount. `close()` **não** dispara `onclose`; para reconexão, chame `emitClose()`. A promessa do `sseDouble` fica pendente; para encerrar, `endStream()` | **3 arquivos**: `workspaces/hooks/use-workspace-websocket`, `use-chat-websocket`, `use-document-sse` |
| `jest-dom.d.ts` | tipos dos matchers | — |
| `providers.smoke.test.tsx`, `transport.smoke.test.ts` | testam o próprio harness (contrato dos duplos). **Não** provam que os duplos satisfazem os hooks reais | — |

⚠️ **O harness é minoritário.** A maior parte da suíte redefine seus próprios duplos localmente.
Estes aparecem copiados em vários arquivos:

- `jsonResponse`/`fakeJwt`: 7 arquivos de `providers/AuthProvider*` e vizinhos;
- `fetchRoteado`: 3 arquivos;
- `FakeEventSource`/`MockEventSource`: 5 arquivos (`squad-engine.rotas`, `squad-engine.stream`, `personas-sse`, `personas-orquestracao`, `PersonaGruposProvider`).

Ao escrever teste novo, prefira `src/test/*`. Não converta os antigos sem motivo: isso arrisca
perder o ID de teste sem ganhar cobertura.

### O que o `setup.ts` faz

1. `expect.extend(jestDomMatchers)` importando de **`@testing-library/jest-dom/matchers`**.
   ⛔ Não troque por `jest-dom/vitest`. Ele faz `require("vitest")` e pode carregar **outra
   cópia** do vitest hasteada pelo pnpm. O resultado é "snapshot state is not found" em todo
   `toMatchInlineSnapshot`, e só no CodeBuild.
2. Stubs das lacunas do jsdom. Todos são no-op, só instalados se a API não existir, e nunca
   disparam callback:
   - `ResizeObserver`, usado pelo Radix;
   - `IntersectionObserver`, usado pelo infinite scroll. Quem precisa **disparar** declara a
     própria classe, como `OperationsPanel.sections.test.tsx`;
   - `hasPointerCapture`/`set`/`releasePointerCapture`, necessários para abrir `Select` do Radix
     por clique;
   - `Range.getClientRects`, `Range.getBoundingClientRect` e `Element.scrollIntoView`, usados
     pelo ProseMirror/Tiptap. Sem eles, o vitest sai com código 1 por *unhandled error* mesmo
     com tudo verde;
   - `window.matchMedia`, sempre desktop. Para simular mobile, use
     `vi.spyOn(window, "matchMedia")` ou mocke `@aira/ui/components/use-mobile`, que é o que os
     testes fazem.
3. Shim de `localStorage`/`sessionStorage` em memória, quando o Node traz o stub experimental.
4. `afterEach`: `cleanup()` + `vi.restoreAllMocks()`.
   ⚠️ Ele **não** desfaz `vi.stubGlobal`, `vi.useFakeTimers`, nem `globalThis.fetch = vi.fn()`
   **atribuído direto**, que é o que fazem `AuthProvider.*`, `api-client`, `upload.service`,
   `workspace-api-service`, `ArtifactViewerModal` e outros. Quem usa essas formas precisa
   restaurar no próprio arquivo com `vi.unstubAllGlobals()`, `vi.useRealTimers()` ou guardando e
   devolvendo o `fetch` original.

### Fixtures de dado

| Fonte | Natureza | Quem usa |
|---|---|---|
| `src/mocks/studio-corpus.json` (via `loadStudioCorpus()`) e `src/mocks/modulos-corpus.json` (via `loadModulosCorpus()`) | **corpus real** do Estúdio, commitado | ~20 arquivos de `aira-squad/studio/**`. Também é usado **indiretamente** por todo teste que monta `StudioProvider`, que semeia do corpus em `studio-store.tsx:112`, e por `AgentsExplorer*`. `studio-fixture.test.ts` valida a própria fixture e `corpus-files.test.ts` faz *round-trip* do corpus inteiro. **Mudar o JSON muda o resultado desses testes** |
| `src/mocks/squad-screen-data.json` | dado da biblioteca de squads | `lib/json-library-squads.test.ts`, que usa `vi.doMock` para variar, e o último describe de `LibraryView.test.tsx` |
| `src/mocks/*-mock-data.ts` (≈35) | dado do app em modo mock | 16 arquivos. Quase sempre é só **import de tipo**. Como dado: `MOCK_SQUADS`/`MOCK_EXPERTS`, `MOCK_TRIAGE_*`, `MOCK_MEMBERS`, `MOCK_USERS` e os dados de uso em `TenantSnapshotHeader` |
| `src/features/dev/readout-fixtures.ts` | uma entrega por forma de readout | `OpportunityCommitteeReadout`, `readout-print`, `paridade` (via `__fixtures__/formas.ts`) |
| `features/aira-squad/readout-modules/__fixtures__/estrutura-*.json` | **snapshot em arquivo** (`toMatchFileSnapshot`), um por forma (concept-sprint, crisis, ideation, opportunity) | só `paridade.test.tsx` |
| `features/aira-squad/studio/lib/squad-ficha-v3.fixture.ts` | ficha v3 do banco (`FICHA_SYNTHETIC_FOCUS_GROUP`) | `salvar-fases-v3`, `squad-ficha-v3`, `use-squad-do-banco` |
| builders locais (`makeTenant`, `makePlan`, `persona()`, `squad()`…) | a forma **dominante** | a maioria dos arquivos |

`src/mocks/` fica fora da cobertura e da duplicação no Sonar.

## 7. Padrões de escrita

Contagens por `grep` nos 364 arquivos; o resto vem da leitura.

### Números

| Padrão | Arquivos | Nota |
|---|---:|---|
| `vi.mock(...)` | 153 | o isolamento é por **mock de módulo**, não por servidor fake |
| `vi.hoisted` | 84 | cria o "painel de controle" do mock (ver abaixo) |
| `vi.mock("@/providers/AuthProvider")` | 52 | `TenantProvider` aparece em 35, `sonner` em 44, `react-router` em 17, `@/lib/api` em 11, `@/lib/env` em 7 |
| `userEvent` / `fireEvent` | 107 / 53 | |
| `waitFor` | 89 | |
| `renderHook` | 62 | |
| `MemoryRouter` | 36 | `createMemoryRouter` não é usado |
| `StrictMode` | 11 | |
| `.each` | 34 | |
| `useFakeTimers` | 14 | |
| `toMatchInlineSnapshot` / `toMatchFileSnapshot` | 6 / 1 | |
| `.only` / `.skip` / `.todo` | **0** | nenhum teste desligado |
| importa `describe/it/expect` de `vitest` | **364** | `globals: true` existe, mas ninguém depende dele |

Títulos de `describe`/`it` são em **PT-BR**. É comum o arquivo abrir com um bloco de comentário
que explica a intenção e o bug que o originou.

### Como se isola cada fronteira

| Fronteira | Forma usada | Onde |
|---|---|---|
| **Autenticação** | `vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }), … }))`, com `useIsMJV`/`useIsMjvAdmin`/`useIsMjvMember`/`useCanUseFeature` controlados por estado hoisted | ~52 arquivos |
| **AuthProvider real** | só `globalThis.fetch` dublado. Cookie CSRF e `window.location` são trocados com `Object.defineProperty`; `sessionStorage` é real | `providers/AuthProvider.{refresh,401-retry,boot-cliente,feature-flags}`, `useCanUseFeature`, `demo-profile`, um caso de `FeatureGuard`. O `401-retry` roda `AuthProvider` + `api.ts` + `auth-session` **reais** |
| **Cliente (tenant)** | mock **parcial** com `importOriginal`, trocando só `useTenant`/`useTenantScope`. `deferred: true` simula mjv-admin sem cliente escolhido | ~35 arquivos. ⚠️ `useTenant` **lança** fora do provider |
| **Feature flag / tool** | dublê que **responde por chave** (`useCanUseFeature: (k) => flags[k]`), nunca um booleano único | `HomeView`, `HomePersonasView`, `HomeQualiView`, `QualiFormsView` |
| **HTTP, pelo cliente do app** | `vi.mock("@/lib/api")` com `apiFetch: vi.fn()` | hooks de admin, synthetic-users e os clientes v3 do Estúdio |
| **HTTP, `fetch` global** | três formas: (a) `vi.stubGlobal("fetch", …)`; (b) `vi.spyOn(globalThis, "fetch")`; (c) `globalThis.fetch = vi.fn()` atribuído direto (não é desfeito pelo setup) | (a) `squad-catalog`, `squad-engine`, `studio-api`, `dossiers-api`, `entrevistas-*-sse`, `ForgotPasswordView`, `api.test`; (b) `squad-engine.create/.rotas`, `json-library-squads`; (c) `AuthProvider.*`, `api-client`, `upload.service`, `workspace-api-service`, `chat-service`, `document-sse.service`, `use-customer-members`, `use-org-access`, `use-email-templates` |
| **SSE sobre `fetch`** | `fetch` devolvendo um corpo com `getReader()` fake, **ou** um `Response` real com `ReadableStream` | fake: `chat-service`, `document-sse.service`, `personas-sse`. Real: `entrevistas-{gerar,sintetizar,v2}-sse` |
| **SSE via `EventSource`** | classe `FakeEventSource` local instalada com `stubGlobal` ou atribuição | `squad-engine.rotas/.stream`, `personas-sse`, `personas-orquestracao`, `PersonaGruposProvider` (esta com timers falsos para o backoff) |
| **SSE no nível do serviço** | `vi.mock` do módulo de stream (`streamSquadSession`) ou `sseDouble()` | `CanvasView*`, `use-document-sse` |
| **WebSocket / socket.io** | `installFakeWebSocket()` / `fakeSocketIo()` de `src/test/transport` | `use-workspace-websocket`, `use-chat-websocket` |
| **Rotas** | `MemoryRouter` montado à mão, ou `vi.mock("react-router")` com `importOriginal` para espionar `useNavigate` | ~36 / 17 |
| **Env** | `vi.mock("@/lib/env")` com **getter** (`USE_MOCKS`, `PERSONAS_ASYNC_ENABLED`, `CREW_ENGINE_ENABLED`). Uma exceção, `SquadSessionsActivity.audit`, usa `vi.stubEnv` + `vi.resetModules` + `await import()` | 7 arquivos |
| **Toasts / confirmação** | `vi.mock("sonner")`; `vi.mock("@/hooks/use-confirm")` ou `vi.spyOn(window, "confirm")` | 44 / ~5 |
| **Filhos pesados** | stub do componente filho. O stub é **"falante"**: despeja as props em `data-*` para o teste ler de volta, como no `dump()` de `LibraryView` | `SettingsView` (~20 filhos), `LibraryView`, `WorkspaceView`, `KnowledgePanel`, `App.routes` |
| **Outros globais** | `window.open`/`print` (exports de PDF), `URL.createObjectURL` (download), `navigator.clipboard`, `crypto.getRandomValues`, `window.history.replaceState` | `export-*`, `CanvasView`, `ArtifactViewerModal`, `EmailVariablesPanel`, `random`, `CreateWorkspaceModal`, `HomePersonasView` |

### Padrões recorrentes

- **`vi.hoisted` como painel de controle.** Um objeto mutável (`h`, `held`, `ctrl`, `flags`,
  `holder`) é lido dentro do factory do `vi.mock`, e cada teste muda os valores dele. O maior é o
  `held` de `LibraryView.test.tsx`, com ~12 chaves.
- **Hook sob `StrictMode`: use `render()` + componente-sonda, não `renderHook`.** Medido nesta
  suíte (React 19 + RTL 16): o `renderHook({ wrapper: StrictMode })` roda o efeito **1×**, e o
  bug de disparo duplicado passa sem ser pego. Quem prova dedupe usa `render(<StrictMode><Sonda/>)`:
  `use-filtered-fetch.strict-mode`, `use-library-{agents,profiles,squads}`, `use-squad-catalog`,
  `use-workspace-websocket`, `CanvasView.session`, `NewSquadRoute`. Não asserte a contagem dentro
  de `waitFor`, que fica verde ao passar por 1 a caminho de 2. Use `act` + asserção síncrona do
  número exato (`assentar()`).
- **Timers falsos e `userEvent` não se misturam.** `user.type` trava sob `vi.useFakeTimers()`.
  Nesses blocos, use `fireEvent` + `await act(() => vi.advanceTimersByTimeAsync(ms))`, como em
  `ProfileForm`, `EmailVariablesPanel`, `CanvasView.mock` e `InternalMembersDrillIn`. Os usos de
  timers falsos são reconexão/backoff (`use-workspace-websocket`, `use-document-sse`,
  `PersonaGruposProvider`), polling (`use-indexing-polling`), debounce, data congelada
  (`export-*`, `SquadSessionCard`) e o `print` após 500 ms.
- **`React.lazy` pede `findBy*(…, { timeout: 15000 })`.** O `DeliverableReadout` carrega cada
  readout sob demanda. Aparece em `DeliverableReadout`, `CrisisCommitteeReadout`, `readout-print`
  e `paridade`. É por isso que o `testTimeout` global é 15000.
- **Mock de componente que recebe `ref`** precisa preencher o ref, seja com `useImperativeHandle`
  (`HomeView`, `ComposeView`, `PlanContent`, `KnowledgeDocPanel`) ou atribuindo `ref.current`
  (`PromptBar.test` → `SlashEditor`). Os consumidores que só enviam texto trocam o `PromptBar` por
  um `<button>` que chama `onSubmit`.
- **Sufixo composto = um aspecto por arquivo.** Isso vale em especial quando o aspecto exige um
  `vi.mock` diferente, porque o mock vale para o arquivo inteiro:
  - `CanvasView.test` (motor ligado), `.session` (reidratação pela URL, StrictMode), `.mock` (motor
    desligado, timers falsos);
  - `SquadSessionsActivity.{crud,cancel,open,rerun,audit}`;
  - `AuthProvider.{refresh,401-retry,boot-cliente,feature-flags}`;
  - `MembersList.test` (puras + render) × `.acoes`;
  - `use-workspace.test` × `.acoes`;
  - `use-knowledge-uploads.test` × `.arrastar`;
  - `SlashEditor.test` × `.handle`;
  - `CreateTenantModal.test` × `.form`;
  - `OperationsPanel.test` × `.sections`;
  - `UsersView.test` × `.concluir`;
  - `ReviewAttributesView.test` × `.flow`;
  - `use-settings-navigation.test` × `.rotas`;
  - `ResearchView.{helpers,empty,fetched-path}`.
- **Testes de contrato.** São eles:
  - `squad-engine.rotas`: as rotas apontam para `/squad/v2/...`;
  - `studio-payload`: campos que **não** podem ir no payload, porque o backend usa `extra="forbid"`;
  - `squad-catalog`: URL e headers;
  - `AuthProvider.refresh`: `credentials: include` + `X-CSRF-Token`;
  - `avatar`: golden master das opções passadas ao DiceBear;
  - `paridade`: estrutura do readout contra fotografia JSON.
- **Guardas de desempenho.** `redos-guards.test.ts` cobre as 6 correções de ReDoS
  (`typescript:S5852`) com `performance.now()`, `N = 8000` e limite de 100 ms, mais uma tabela de
  equivalência com o regex antigo. `slugify.test.ts` faz o mesmo para `trimHyphens`.
- **Roteamento.** Há três abordagens, com garantias diferentes:
  - `App.routes.test.tsx` importa o **`App` real**, troca `BrowserRouter` por `MemoryRouter` e
    transforma providers e views em stubs. É o único que prova os guards
    (`RequireFeature`/`RequirePlanTool`/`RequirePhase`) na posição real da árvore.
  - `library-nav.test.ts` lê o **fonte** do `App.tsx` com `import "@/App.tsx?raw"` para conferir
    que as rotas existem. Não usa `node:fs`, porque o tsconfig não tem `@types/node`.
  - ⚠️ `canvas-routes.test.tsx` e `studio/studio-provider-nesting.test.tsx` **replicam à mão** o
    bloco de rotas do `App.tsx`. Se o `App.tsx` mudar, eles continuam verdes. Mexeu lá, mexa aqui.
- **Radix no jsdom.** `DropdownMenu` e `Tabs` são dirigidos por clique e
  `getByRole("menuitem")`/`"tab"`. `TabsTrigger` ativa no **foco**, então use `userEvent.click`,
  não `fireEvent`. O `Select` de plano (`CreateTenantModal*`, `EditTenantInfoModal`) só é
  **inspecionado**: nenhum teste escolhe um `option`, embora o stub de pointer capture do setup
  permita. O recharts mede 0×0 no jsdom, e por isso `TreemapCell`/`TreemapTooltip` ficam sem
  teste.

### Regras que já custaram rodadas

- **Provider que lança fora do contexto** (`useAuth`, `useTenant`, `useTheme`, `useSidebar`): ou
  o teste monta o provider real, ou mocka o módulo. Um componente que passa a consultar um desses
  hooks quebra os testes vizinhos que não o montavam. `HomeQualiView.test.tsx` registra que um mock
  parcial já quebrou 10 testes.
- **Mock parcial de provider.** Se o componente passa a chamar um novo `useX` do mesmo módulo, o
  factory do `vi.mock` precisa exportá-lo. Sem isso, todos os consumidores caem.
- **Dublê de flag que ignora a chave.** `isEnabled: () => true` faz o teste do gate novo passar
  vazio.
- **Cópia local da lógica de produção não testa produção.** O `resolveData` de
  `ResearchView.empty.test.ts` é uma cópia dentro do teste. Os três recortes de `ResearchView.*`
  também se sobrepõem.

## 8. Onde os testes rodam (CI)

**Hoje, em nenhum CI.** Verificado em 2026-09-29:

- `apps/web/buildspec.yml` (CodeBuild `FRONTEND`, dispara de `homolog`): as linhas de
  `test:coverage`, do `sonar-scanner` e da guarda `sonar-buildspec-check` estão **comentadas**. O
  build faz só `pnpm install` → `pnpm run build` (que roda `tsc -b`, portanto **só o typecheck
  dos testes** chega ao CI) → docker → ECR.
- Quando habilitada, a suíte é **não bloqueante** por decisão (`|| echo "[buildspec] AVISO..."`):
  falha vira análise sem cobertura, nunca deploy parado. `sonar.qualitygate.wait` está
  deliberadamente ausente.
- `.gitlab-ci.yml` da raiz só faz build/push de imagens para o EKS; não roda teste.
- Não há hook de git (husky/lefthook).

Logo, **o gate local (`pnpm test && pnpm typecheck && pnpm build`) é a única barreira** — é o que a
skill `aira-front` exige antes de entregar.

## 9. Flakiness conhecida

Este documento foi escrito **lendo os arquivos**, sem executar a suíte; nenhum número de
pass/fail aqui é medição desta data. (O último total registrado está no `TESTING.md`: 256
arquivos / 2886 testes em 12/08 — a suíte cresceu para 364 arquivos desde então.)

**A flakiness é de carga, não de lógica.** Com a máquina ocupada (outros agentes,
builds), testes com `userEvent` em componente pesado estouram timeout e os seguintes **do mesmo
arquivo** caem com falha de *asserção* por estado vazado — o que parece bug. Antes de culpar a sua
mudança:

1. rode o arquivo suspeito isolado (`npx vitest run <arquivo>`);
2. compare com a suíte em worktree limpo de `develop` **por conjunto de IDs**, não por total.

### Timeouts declarados nos testes (grep de 2026-09-29)

Nenhum arquivo muda o timeout global (`vi.setConfig`, `testTimeout` e `hookTimeout` não
aparecem). O teto de cada teste é o `testTimeout: 15000` do `vitest.config.ts`, ou 30000 em
`test:coverage`. Há **10 timeouts locais em 8 arquivos**.

**Timeout do teste inteiro (3º argumento do `it`):**

| arquivo:linha | teste | valor | por quê |
|---|---|---:|---|
| `features/workspaces/services/chunked-uploader.test.ts:126` | retry com backoff ao falhar um chunk | 10 000 | backoff com **timers reais** (o arquivo não usa `useFakeTimers`). É o mais sensível a carga |
| `features/workspaces/services/chunked-uploader.test.ts:146` | `onError` + abort após esgotar retries | 15 000 | idem. O valor é igual ao teto global, então hoje não dá folga extra |
| `features/aira-squad/library/SquadSessionsActivity.cancel.test.tsx:146` | desfecho anunciado após a releitura | 15 000 | igual ao teto global, então é redundante hoje. Só pesa se o teto baixar |

**Timeout de espera dentro do teste (`waitFor`/`findBy`):**

| arquivo:linha | espera | valor |
|---|---|---:|
| `features/aira-squad/components/DeliverableReadout.test.tsx:67` | `findByText` | 15 000 |
| `features/aira-squad/components/CrisisCommitteeReadout.test.tsx:363` | `findByRole("tab")` | 15 000 |
| `features/aira-squad/components/readout-print.test.tsx:13` | `findByText` | 15 000 |
| `features/aira-squad/readout-modules/paridade.test.tsx:67` | `findAllByRole("tab")` | 15 000 |
| `features/aira-squad/readout-modules/paridade.test.tsx:80` | `findByText` | 15 000 |
| `features/aira-squad/library/SquadSessionsActivity.cancel.test.tsx:143` | `waitFor` (`CANCEL_ESPERA_MS`) | 5 000 |
| `features/workspaces/components/CreateWorkspaceModal.test.tsx:448` | `waitFor` | 3 000 |

⚠️ **As 5 esperas de 15 000 (readouts via `React.lazy`) quebram a regra do próprio
`vitest.config.ts`.** A regra diz que o timeout do teste tem de ser **maior** que a maior espera
declarada dentro dele. Ela foi escrita quando essas esperas eram de 5 000, e o teto subiu para
15 000 por causa delas. Depois as esperas também foram para 15 000. Com os dois valores iguais,
o relógio do teste, que começa antes (render + montagem), vence primeiro: a folga declarada é
letra morta, e o sintoma sob carga volta a ser intermitente. Há duas saídas coerentes, e
nenhuma foi aplicada ainda:

- baixar essas esperas para ≤ 5 000;
- dar a esses testes um 3º argumento maior que 15 000.

Os 5 000 do `.cancel` foram calculados: a tela relê a lista a cada 2 s (`CANCEL_POLL_MS`), e a
espera precisa caber mais de um tique.

Para refazer o levantamento:

```bash
cd apps/web/src
find . -name '*.test.ts*' | xargs grep -n -i 'timeout' | grep -vi 'setTimeout\|clearTimeout'
find . -name '*.test.ts*' | xargs grep -n -E '^\s*\}\s*,\s*[0-9_]{3,}\s*\)|\}\s*,\s*[A-Z_]+_MS\s*\)'
```
