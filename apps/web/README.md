# `apps/web` — frontend da plataforma AIRA

App React da plataforma AIRA. Vive dentro do monorepo `aira/plataform` como um
pacote do workspace pnpm, e consome o design system próprio (`@aira/ui`) e os
tokens (`@aira/design-tokens`) — ambos versionados aqui mesmo, em `packages/`.

> Este arquivo descreve o estado atual do código. Quando um comando abaixo
> discordar do texto, **o comando está certo** — e o texto precisa de correção.

## Pré-requisitos

| | Versão | Onde está declarada |
|---|---|---|
| Node.js | `24.15.0` | `.nvmrc` da raiz (o `engines` da raiz aceita `>=20.11.0`) |
| pnpm | `9.15.9` | `packageManager` no `package.json` da raiz |

**Sempre `pnpm`, nunca `npm`.** É um workspace pnpm — `npm install` corrompe a
árvore de `node_modules` e quebra os symlinks de `packages/`.

## Setup

Todos os comandos rodam **da raiz do monorepo**, com `--filter web`. Da raiz sem
filtro, os scripts do app falham com `ERR_PNPM_NO_SCRIPT`.

```bash
# 1. dependências (instala o monorepo inteiro; cria os symlinks de packages/)
pnpm install

# 2. variáveis de ambiente
cp apps/web/.env.example apps/web/.env.local

# 3. dev server
pnpm --filter web dev
```

O app sobe em **`http://localhost:5173`**.

> A porta vem da flag `--port 5173` no script `dev`, que **sobrescreve** o
> `server.port: 5800` do `vite.config.js`. Com `strictPort: true`, se a 5173
> estiver ocupada o Vite falha em vez de migrar de porta.

## Scripts

Prefixe todos com `pnpm --filter web`:

| Comando | O que faz |
|---|---|
| `dev` | Vite dev server na porta 5173, com `--host` (acessível na rede) |
| `build` | `tsc -b` + `vite build` → `dist/` |
| `preview` | serve o build de produção |
| `typecheck` | `tsc --noEmit` |
| `test` | `vitest run` — a suíte inteira (271 arquivos) |
| `test:watch` | `vitest` em modo interativo |
| `test:coverage` | cobertura v8 + `lcov` para o Sonar, com timeout de 30 s |
| `lint` | `eslint .` — **não funciona**: não há `eslint.config.*` neste app |
| `clean` | remove `dist`, `.turbo`, `coverage` |

## Variáveis de ambiente

Todas são lidas em `src/lib/env.ts` — a fonte de verdade. O `.env.example` traz
as primeiras; as demais são flags de rollout, desligadas por ausência.

| Variável | Para quê | Default |
|---|---|---|
| `VITE_API_URL` | URL da `api-gateway` — único ponto de entrada do front | `http://localhost:3000` |
| `VITE_GOOGLE_CLIENT_ID` | Client ID do Google OAuth (o mesmo do `api-auth`) | vazio |
| `VITE_RECAPTCHA_SITE_KEY` | Site Key pública do reCAPTCHA v3 | vazio |
| `VITE_USE_MOCKS` | `1` liga a camada de mock local (só em dev) | desligada |
| `VITE_WEBSOCKET_URL` | URL do WebSocket | vazio |
| `VITE_AI_SQUAD` | `1` liga triagem e execução reais do squad (dev/lab) | desligada |
| `VITE_PERSONAS_ASYNC` | `1` usa o fluxo assíncrono de geração de personas | desligada |
| `VITE_PREVIEW_SQUADS` | `1` exibe as squads "Em breve" na biblioteca | desligada |
| `VITE_AUDIT_EXPORT` | `1` exibe "Baixar auditoria" — **manter desligada**, a rota não existe no backend | desligada |

⚠️ A configuração de runtime do front nasce **no pipeline**, não em arquivo
versionado. Uma `VITE_*` nova que funciona local e não foi registrada lá
**quebra só em produção**.

## Rodar sem backend

O front funciona sozinho: com `VITE_USE_MOCKS=1` no `.env.local`, o `apiFetch`
consulta `src/lib/api-mocks.ts` antes de sair para a rede. Os dados ficam em
`src/mocks/` (um arquivo `<dominio>-mock-data.ts` por domínio, constantes
`MOCK_*` reexportadas em `src/mocks/index.ts`).

Os mocks respondem quase instantaneamente, o que esconde os estados de
carregamento e erro. Para simulá-los sem rebuild (ver `src/lib/mock-config.ts`):

```js
localStorage.aira_mock_delay = 1500   // 1,5 s de latência em toda chamada mockada
localStorage.aira_mock_error = 0.3    // 30% das chamadas mockadas falham com 500
```

Ou por query string, aplicada no load: `?mockDelay=1500&mockError=0.3`.

O mock é *gated* por `IS_DEV` e desligado em modo de teste — impossível ligá-lo
em build de produção.

## Estrutura

```
apps/web/
├── src/
│   ├── App.tsx              mapa de rotas (providers + React.lazy)
│   ├── main.tsx             entrypoint
│   ├── index.css            CSS global (ver "CSS" abaixo)
│   ├── assets/              SVGs e imagens
│   ├── components/          compartilhados do app
│   │   ├── shared/          sidebars, TenantSwitcher, cards
│   │   ├── feedback/  icons/
│   │   └── ui/              primitivos VENDORIZADOS (minimal-tiptap) — não editar
│   ├── features/            um diretório por domínio — é aqui que o trabalho acontece
│   ├── hooks/               useFetch, useMutation, useConfirm, useTokenCounter…
│   ├── layouts/             AppLayout (sidebar + topbar), PageSidebarLayout
│   ├── lib/                 apiFetch, auth-session, env, mocks, slug, id, export PDF…
│   ├── mocks/               dados mock (só dados)
│   ├── providers/           Auth, Tenant(s), Plans, Theme, Language, Review, RunMode
│   ├── test/                setup.ts, providers.tsx, transport.ts (infra da suíte)
│   └── types/
└── packages/                @aira/ui e @aira/design-tokens (workspace, não submodule)
```

### Features e rotas

| Diretório | Rotas que serve |
|---|---|
| `auth` | `/login`, `/forgot-password` |
| `home` | `/` |
| `chat` | `/chat` |
| `synthetic-users` | `/personas`, `/quali` |
| `review` | `/personas/briefing` |
| `users` | `/personas/selection` |
| `quali-research` | `/quali/setup` |
| `forms` | `/quali/forms` |
| `research` | `/quali/research`, `/quali/:entrevistaId/research` |
| `workspaces` | `/workspaces`, `/workspaces/:id`, `/workspaces/:id/chat` |
| `aira-squad` | `/canvas/…`, `/canvas/triage`, `/canvas/library/…` |
| `settings` | `/settings/…` (dashboard, usage, planos, e-mails, internos, tenant) |

Três diretórios de `features/` não têm rota própria — são componentes
consumidos por outras features: `admin` (usado por `settings`), `knowledge`
(por `aira-squad` e `workspaces`) e `tenants` (pelas sidebars e por `admin`).
`dev/` guarda fixtures usadas só por testes.

Anatomia de uma feature — **não é rígida, siga o vizinho**:

```
features/<dominio>/
├── <Nome>View.tsx + <Nome>View.test.tsx     teste ao lado, mesmo nome base
├── components/  hooks/  services/  lib/
└── types.ts                                 contrato da API deste domínio
```

## Design system

`@aira/ui` (90 primitivos + 10 patterns) e `@aira/design-tokens` (cores OKLCH,
tipografia, espaçamento) moram em `packages/`, entram por `workspace:*` e são
compartilhados com outros produtos MJV.

**Nenhum dos dois tem build.** `@aira/ui` publica `./src/index.ts` — TypeScript
cru; `@aira/design-tokens` publica JSON e CSS estáticos. Quem compila é o Vite
do `apps/web`, que trata o DS como código da própria aplicação:

```
pnpm install     symlink  node_modules/@aira/ui → packages/aira-ui/
vite.config.js   alias '@aira/ui' → './node_modules/@aira/ui/src'   (o FONTE)
src/index.css    @import "@aira/design-tokens/tailwind-preset.css"
```

Duas consequências:

- **editar o DS entra no próximo bundle direto** — sem versão publicada, sem
  cache, sem revisão intermediária;
- **erro de tipo no DS derruba o `typecheck` do app**, porque o `tsc` do web
  puxa os fontes do DS para dentro do programa.

Radix chega **indireto**, via `@aira/ui` — `apps/web` não o declara como
dependência. É por isso que o `manualChunks` do `vite.config.js` é função e que
o `vitest.config.ts` deduplica só React; os comentários nesses arquivos
explicam os acidentes que isso já causou.

O alias mora em **três lugares** — mudou um, confira os outros:
`vite.config.js` (dev e build), `vitest.config.ts` (testes) e `tsconfig.json` →
`paths` (typecheck e editor).

Cada componente do DS tem um `.preview.tsx` e um `.meta.ts` ao lado: é a
documentação viva da API dele.

## Chamadas de API

```
componente → useFetch / useMutation → apiFetch → api-gateway → serviço
```

`apiFetch` (`src/lib/api.ts`) resolve base URL, `Content-Type`,
`Authorization`, CSRF *double-submit*, retry de 401 com refresh e a camada de
mock. `fetch()` cru perde tudo isso — só se justifica para **SSE** (o
`apiFetch` faz `JSON.parse` da resposta inteira) e **upload** (`FormData` não é
JSON), sempre dentro de `features/<dominio>/services/`.

`apps/web` **não** consome `packages/shared-types`: cada domínio redeclara o
contrato à mão em `features/<dominio>/types.ts`. Nada valida esses tipos contra
a API real — um campo inventado compila e só quebra na tela do usuário.

A plataforma é **multi-tenant**. O header de tenant entra na chave de cache do
`useFetch`; sem ele, trocar de cliente mostra o dado do anterior.

## Testes

Vitest 4 + Testing Library + jsdom, com `globals: true`. Teste ao lado do
arquivo, mesmo nome base (`Foo.tsx` → `Foo.test.tsx`).

```bash
pnpm --filter web test                              # suíte inteira
pnpm --filter web test src/features/chat/ChatView.test.tsx   # um arquivo só
```

- teste **comportamento visível**: consulte por texto, papel e label — nunca por
  classe CSS;
- contexto pelos helpers de `src/test/providers.tsx`, rede pelos de
  `src/test/transport.ts`;
- stub de ambiente que falta vai para `src/test/setup.ts`, não para o teste;
- `AuthProvider` e `TenantsProvider` disparam `fetch` na montagem: a convenção
  do projeto é substituí-los com `vi.mock("@/providers/AuthProvider")` — o
  `renderWithProviders` **não** os monta, de propósito.

`src/test/setup.ts` e `vitest.config.ts` têm comentários longos sobre bugs já
pagos (instância duplicada de Vitest, `testTimeout` de 15 s vs. as esperas
internas de 5 s, lacunas do jsdom). Leia antes de "simplificar" qualquer coisa
neles.

## Qualidade: o que **não** é validado automaticamente

Apure sempre, porque isto muda com o tempo:

```bash
grep -nE "^ +- .*(test|lint|sonar)" apps/web/buildspec.yml || echo "nenhum portão ativo"
git config core.hooksPath; ls -d .githooks 2>/dev/null || echo "pasta de hooks inexistente"
ls apps/web/eslint.config.* 2>/dev/null || echo "sem ESLint"
grep -E '"strict"' apps/web/tsconfig.json || echo "strict ausente = DESLIGADO"
```

Estado de hoje, e o que decorre dele:

| Achado | Consequência |
|---|---|
| nenhum portão de teste/lint/sonar ativo no `buildspec.yml` (as linhas estão comentadas) | rodar `typecheck` e `test` à mão antes de entregar é obrigatório |
| `core.hooksPath` aponta para `.githooks`, que **não existe** | nenhum hook local roda |
| sem `eslint.config.*` neste app | o script `lint` não funciona; não o use como prova |
| `strict` ausente no `tsconfig.json` | `strictNullChecks` não existe — `const b: string = null` compila. Trate `null` na mão em todo dado de rede |

**Typecheck verde não é prova de tela certa.** Abra o app e confira o caminho
feliz, o estado vazio, o estado de erro, a troca de tenant, os temas claro e
escuro e a navegação por teclado.

## CSS

Regra com seletor amplo (`*`, `:where()`, `html`, `body`) **fora** de `@layer`
vence a `@layer utilities` inteira e desliga silenciosamente as utilities do
Tailwind — sem erro de build, só a tela errada. Por isso **todo CSS global deste
app fica dentro de `@layer`**:

```css
@layer base {
  :where(*, ::before, ::after) { border-color: var(--border); }
}
```

`src/index.css` documenta o caso concreto que motivou a regra.

Nos componentes: classes Tailwind, `cn()` para condicionais, cor **sempre por
token** (`text-muted-foreground`, `bg-card`, `border-border`) — nunca hex cru,
ou o tema claro/escuro quebra. Variantes com `class-variance-authority`, como no
próprio DS. Sem `!important`.

## Fontes

**DM Sans** e **Inter**, carregadas do Google Fonts em `index.html` (requer
internet no primeiro load).

## Stack

React 19 · TypeScript · Vite 6 · Tailwind CSS 4 · React Router 7 ·
`@aira/ui` (Radix + CVA) · `@aira/design-tokens` (OKLCH) · Tiptap 3 (editor
rico) · Recharts 3 (gráficos) · Motion 12 (animação) · Lucide (ícones) ·
Sonner (toasts) · React Hook Form · Vitest 4 + Testing Library.

Versões exatas: `package.json`.
