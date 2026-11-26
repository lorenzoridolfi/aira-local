# Ambiente — apure, não presuma

Este arquivo não guarda valores; guarda **os comandos que revelam os valores**. Rode-os
quando precisar da resposta — assim ela nunca fica velha.

Fonte de verdade quando qualquer documento do repositório discordar daqui.

---

## Descoberta em um bloco

```bash
# raiz do monorepo
cat .nvmrc && node -p "require('./package.json').packageManager"   # runtime e gerenciador
grep -A25 '"scripts"' apps/web/package.json                        # comandos disponíveis
grep -E '"(dev|build|test|typecheck)"' apps/web/package.json       # os quatro principais
cat apps/web/.env.example                                          # variáveis e o que fazem
ls apps/web/src/features/                                          # domínios existentes
```

Regras que não mudam:

- **pnpm**, nunca `npm` — o monorepo é um workspace pnpm; `npm install` o corrompe
- rode **da raiz**, com `--filter web`. Da raiz sem filtro, scripts de app falham com
  `ERR_PNPM_NO_SCRIPT`
- a porta vem da flag no script `dev` do `package.json`, que **sobrescreve** o
  `server.port` do `vite.config.js`. Para saber qual é: `grep '"dev"' apps/web/package.json`

---

## Estado dos portões de qualidade

O front tem menos validação automática do que aparenta. **Apure antes de confiar:**

```bash
# Portões ATIVOS no CI (linha comentada = portão desligado)
grep -nE "^ +- .*(test|lint|sonar)" apps/web/buildspec.yml || echo "nenhum portão ativo"

# Hooks locais de git
git config core.hooksPath; ls -d .githooks 2>/dev/null || echo "pasta de hooks inexistente"

# ESLint no app
ls apps/web/eslint.config.* 2>/dev/null || echo "sem ESLint — o script 'lint' não funciona"

# Rigor do TypeScript
grep -E '"strict"' apps/web/tsconfig.json || echo "strict ausente = DESLIGADO"
```

**Enquanto esses comandos responderem "nenhum/inexistente/desligado", o único controle de
qualidade é você rodando `typecheck` e `test` à mão.** Se um dia responderem outra coisa,
ótimo — mas confirme, não presuma.

Duas consequências que valem enquanto o estado for esse:

| Achado | O que fazer |
|---|---|
| suíte não roda no CI | rodar `pnpm --filter web test` é obrigatório antes de entregar |
| `strict` desligado | `strictNullChecks` não existe: `const b: string = null` compila. Trate `null` na mão em todo dado de rede |

---

## Design system: consumido como fonte, sem build

Fato de arquitetura — estável, e verificável:

```bash
grep -l '"build"' apps/web/packages/*/package.json || echo "nenhum pacote do DS tem build"
node -p "Object.keys(require('./apps/web/packages/aira-ui/package.json').exports)"
```

`@aira/ui` publica `./src/index.ts` — **TypeScript cru**. `@aira/design-tokens` publica
JSON e CSS estáticos. Nenhum dos dois compila nada. Quem compila é o Vite do `apps/web`,
tratando o DS como código da própria aplicação.

```
pnpm install       symlink  apps/web/node_modules/@aira/ui → apps/web/packages/aira-ui/
vite.config.js     alias '@aira/ui' → './node_modules/@aira/ui/src'    (o FONTE)
vite build         transpila o DS junto com o app
src/index.css      @import "@aira/design-tokens/tailwind-preset.css"
```

**O que decorre disso:**

- **Não existe passo de build do DS.** Se alguém mandar rodar `build` no `@aira/ui`, o
  script não existe.
- **Editar o DS entra no próximo bundle direto** — sem versão publicada, sem cache, sem
  revisão intermediária. Por isso ele é 🔴 em `fronteiras.md`.
- **Erro de tipo no DS derruba o build do app**: o `tsc` do web puxa os fontes do DS para
  dentro do programa — `npx tsc --noEmit --listFiles -p apps/web | grep -c aira-ui`.
- **Radix chega indireto**, via `@aira/ui` — `apps/web` não o declara. É o motivo do
  `manualChunks` ser função no `vite.config.js` e de o `vitest.config.ts` deduplicar só
  React. Os comentários nesses arquivos explicam os acidentes que isso causou.

### Na nuvem

O CI faz `pnpm install` na raiz e `pnpm run build` em `apps/web` — sem turbo, portanto sem
`dependsOn: ["^build"]`. Funciona por três motivos que convém não quebrar:

1. os pacotes do DS estão **versionados no git** (`git ls-files apps/web/packages | wc -l`)
2. `apps/web/packages/*` está no `pnpm-workspace.yaml`, então `workspace:*` vira symlink
3. **não há ordem de build a respeitar** — porque não há build

Se um dia o DS ganhar etapa de compilação, o CI do front quebra em silêncio. Nesse dia,
este arquivo precisa mudar.

### O alias mora em três lugares

Mudou um, confira os outros: `vite.config.js` (dev e build), `vitest.config.ts` (testes),
`tsconfig.json` → `paths` (typecheck e editor).

---

## Estrutura

```
apps/web/
├── src/
│   ├── components/        compartilhados do app  (ui/ = locais e vendorizados)
│   ├── features/          ← o trabalho acontece aqui, um diretório por domínio
│   ├── hooks/             useFetch, useMutation, useConfirm…
│   ├── layouts/  lib/  mocks/  providers/  test/  types/
│   └── index.css
└── packages/              aira-ui + aira-design-tokens (workspace, não submodule)
```

Anatomia de uma feature — **não é rígida, siga o vizinho**:

```
features/<dominio>/
├── <Nome>View.tsx + <Nome>View.test.tsx     teste ao lado, mesmo nome base
├── components/  hooks/  services/  lib/
└── types.ts                                  contrato da API deste domínio
```

## Mocks

O front roda sem backend: `src/lib/api-mocks.ts` + `src/mocks/`, consultados pelo
`apiFetch` antes de sair para a rede. Convenções: dados **só** em `src/mocks/`, arquivo
`<dominio>-mock-data.ts`, constante `MOCK_*` re-exportada no barrel.
