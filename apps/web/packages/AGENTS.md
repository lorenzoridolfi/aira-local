# MJV Design System — Super-repo

Monorepo oficial do DS com dois submodules independentes e uma pasta `docs/` de
apoio (auditorias, receitas, pending additions).

## Layout

```
MJV-design-system/
├── aira-ui/                 # submodule — 62 componentes + 5 patterns React/Radix (npm: @aira/ui)
├── aira-design-tokens/      # submodule — tokens OKLCH + tailwind-preset.css (npm: @aira/design-tokens)
├── docs/
│   ├── audit/               # auditorias DS vs. consumidores (datadas)
│   └── pending-additions/   # candidatos a migrar para o DS (owner decide)
└── AGENTS.md                # este arquivo
```

## Clonar

```bash
git clone --recurse-submodules https://github.com/ProdDesigner/MJV-design-system.git
cd MJV-design-system

# Se já clonou sem --recurse-submodules:
git submodule update --init --recursive
```

## Workflow de atualização

Os dois submodules são pinados por commit SHA no super-repo. O fluxo padrão para
evoluir um submodule é:

```bash
# 1. Editar dentro do submodule (em branch própria)
cd aira-ui
git checkout -b minha-feature
# ... mudanças, commits ...
git push origin minha-feature  # opcional, owner decide

# 2. Voltar ao super-repo e bumpar o pin
cd ..
git add aira-ui
git commit -m "chore(submodule): bump aira-ui — descreva aqui"
```

Convenção de mensagem de bump: `chore(submodule): bump <submodule> — <resumo curto>`.
Exemplos no histórico:
- `chore(submodule): bump aira-ui — add tabs ghost variant`
- `chore(submodule): bump aira-design-tokens — input-background card/50`

**Nunca** comite código de componente direto no super-repo. Se o `git status` mostra
`modified: aira-ui (modified content)`, você editou dentro do submodule sem commit
lá dentro — volte a `cd aira-ui`, resolva, depois bump.

## Catálogo local

O `aira-ui` expõe um catálogo visual dos componentes + tokens em `aira-ui/catalog/`.
Para rodar:

```bash
cd aira-ui
npm install              # só na primeira vez
npm run catalog          # http://localhost:5810
```

`registry.ts` e `previews.tsx` dentro de `aira-ui/catalog/` são a fonte de verdade
das entries exibidas. Ainda incompletos (cobertura ~15/62 componentes) — contribuições
bem-vindas.

## Regras de consumo (para agentes e humanos)

### 1. `@source` do Tailwind v4 no Windows

O scanner oxide do Tailwind v4 **não atravessa junctions/symlinks** no Windows.
Se o consumidor instalou o DS via `npm install file:../MJV-design-system/aira-ui`,
o `node_modules/@aira/ui` vira junction — e apontar `@source` para lá faz o scanner
não achar as classes (a UI fica sem background, sem bordas, etc.).

**Caminho certo:** apontar para o `src` real do submodule, relativo ao CSS do
consumidor:

```css
/* ❌ ERRADO no Windows (junction) */
@source "../../node_modules/@aira/ui/src/components";

/* ✅ CERTO (path real — conta pastas até o submodule em disco) */
@source "../../../MJV-design-system/aira-ui/src";
@source "../../../MJV-design-system/aira-design-tokens";
```

Para projetos dentro de worktrees git, o offset muda (mais níveis de `../`).
Tailwind v4 ignora silenciosamente paths inexistentes, então manter múltiplos
pares é seguro.

### 2. Regras globais em CSS DEVEM estar em `@layer base`

No cascade do Tailwind v4, **regras unlayered vencem qualquer `@layer`**, inclusive
`@layer utilities`. Uma regra inocente tipo:

```css
/* ❌ PROBLEMA — fora de @layer quebra utilities de border-color */
:where(*, ::before, ::after) { border-color: var(--border); }
```

neutraliza todas as `border-primary`, `border-accent`,
`data-[state=active]:border-primary` do app — mesmo com `:where()` zerando
especificidade. **Layer precedence ignora especificidade.**

**Correto:**

```css
@layer base {
  :where(*, ::before, ::after) { border-color: var(--border); }
}
```

O preset do DS (`aira-design-tokens/tailwind-preset.css`) já faz isso em `@layer base`.
Consumidor pode reforçar localmente, mas **sempre dentro de `@layer`**. Seletor
universal fora de `@layer` é proibido.

### 3. Peer deps ficam no consumidor, não no DS

O `aira-ui` **não deve** ter `node_modules` próprio. Todas as dependências Radix,
lucide, class-variance-authority, etc. são `peerDependencies` — o consumidor instala.
Se aparecer `aira-ui/node_modules/`, deletar (mas **nunca** com `rm -rf` se o
caminho for junction — ver próxima regra).

### 4. Junctions: nunca `rm -rf`

Pastas do super-repo podem ser junctions em consumidores (via `mklink /J` para
debug local). GNU `rm -rf` segue junctions e **apaga o alvo real** do DS.
Para remover uma junction no Windows, usar `rmdir <pasta>` (não `rm`).

### 5. Tipografia (convenção do produto)

- `h1`/`h2`/`h3`: o preset (`tailwind-preset.css:263-269`) já aplica `font-dm-sans
  font-semibold` automaticamente via `@layer base`. Heading solto não precisa de
  classe; heading dentro de componente com reset customizado pode precisar aplicar
  `font-dm-sans font-semibold` explicitamente.
- `p`: preset aplica `text-body` (16px / 1.6 line-height). Ajustes vão **no
  próprio `<p>`**, não no pai.
- Labels: `@aira/ui` expõe `Label` com default `text-xs font-normal
  text-muted-foreground`. Override via `className` quando precisar de ênfase.

### 6. Zero `uppercase` em rótulos

Regra global do DS. Nenhum componente em `aira-ui/src/**` usa `uppercase` ou
`text-transform: uppercase`. Consumidor também não deve usar em labels/rótulos.

## Referências

- Docs de auditoria: `docs/audit/`
- Pending additions: `docs/pending-additions/`
- `aira-ui/AGENTS.md` — regras de integração específicas do pacote de componentes
- `aira-design-tokens/README.md` — lista de tokens e modos
