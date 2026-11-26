# MJV Design System

Monorepo do DS oficial — submodules `aira-ui` (componentes React) e
`aira-design-tokens` (tokens OKLCH + preset Tailwind v4) + docs/auditorias.

## Quick start

O DS está vendored neste monorepo em `apps/web/packages/aira-ui` (componentes
React) e `apps/web/packages/aira-design-tokens` (tokens OKLCH + preset
Tailwind v4). Workspaces pnpm resolvem `@aira/ui` e `@aira/design-tokens`
diretamente para esses paths.

```bash
# Catálogo visual local (opcional, recomendado pra inspecionar componentes)
cd apps/web/packages/aira-ui && pnpm install && pnpm run catalog
# → http://localhost:5810
```

Detalhes de arquitetura, regras de consumo e workflow de bumps:
[`AGENTS.md`](./AGENTS.md).

## Documentos importantes

- [`AGENTS.md`](./AGENTS.md) — onboarding agente, regras de integração
- [`docs/audit/`](./docs/audit/) — auditorias datadas (DS ↔ consumers)
- [`docs/pending-additions/`](./docs/pending-additions/) — candidatos a
  promover para o DS (decisão owner)
- [`aira-ui/AGENTS.md`](./aira-ui/AGENTS.md) — regras específicas do pacote
  de componentes (Vite + Tailwind v4 no Windows, decisões por componente)
- [`aira-design-tokens/README.md`](./aira-design-tokens/README.md) —
  catálogo de tokens (cores OKLCH, tipografia, radius, animações)

## Skills auxiliares (opcional)

Recomendamos instalar skills da Vercel para padronizar reviews e
component design. Instalação **project-level** (vai junto no git, time
inteiro recebe ao clonar):

### Prompt pronto para um agente (Claude Code)

Copie e cole o bloco abaixo em uma sessão Claude Code rodando neste
diretório:

```
Trabalhe em D:/Git/aira-v1/aira-plataform-develop/packages/web.

Instale duas skills da Vercel project-level neste repo:

1. vercel-labs/agent-skills/composition-patterns — orienta design de API
   de componentes (compound components, evitar boolean prop proliferation,
   state lifting). Aplica em revisões de PR e em promoções de candidates
   da pending-additions.

2. vercel-labs/agent-skills/web-design-guidelines — audit script de
   100+ regras (a11y, focus states, animation, typography, dark mode,
   touch interaction, locale). Use periodicamente sobre
   aira-ui/src/components/.

Comandos:

  cd D:/Git/aira-v1/aira-plataform-develop/packages/web
  npx skills add vercel-labs/agent-skills/composition-patterns
  npx skills add vercel-labs/agent-skills/web-design-guidelines

Depois:

- Verifique que .claude/skills/composition-patterns/SKILL.md e
  .claude/skills/web-design-guidelines/SKILL.md existem
- Liste o conteúdo de .claude/skills/ pra confirmar
- Commit em uma branch nova "chore-skills-install":
    git checkout -b chore-skills-install
    git add .claude/skills
    git commit -m "chore(skills): install vercel composition-patterns + web-design-guidelines"
- Push da branch e abra PR pra master, MAS NÃO MERGE sem confirmação
  do owner (Franklin Silvério)

Restrições:
- Não toque em outros arquivos além de .claude/skills/
- Não pushe pra master direto
- Não rode npx skills add em outros repos sem nova instrução
- Se npx skills add falhar (network, npm package não existe, etc),
  reporte erro literal e PARE — não tente alternativas
```

### Variantes do prompt

**Para `aira2`** (consumidor): trocar as skills por
`react-best-practices` e `web-design-guidelines`:

```
cd D:/Git/aira2
npx skills add vercel-labs/agent-skills/react-best-practices
npx skills add vercel-labs/agent-skills/web-design-guidelines
```

**Para `new-ux-ui`** (consumidor): mesmo de aira2, aplicáveis a app Vite.

**Para todas as 7 skills do repo Vercel** (não recomendado — tem skills
de deploy/native que não fazem sentido pro DS):
```
npx skills add vercel-labs/agent-skills
```

### Cache user-level (alternativo)

Se preferir disponibilizar globalmente em vez de project-level, as
skills já estão clonadas em `D:\Git\SkillAgent\` (catálogo local
indexado em `C:\Users\Pichau\.claude\skill-catalog.txt`):

- `vercel-composition-patterns/`
- `vercel-react-best-practices/`
- `vercel-react-native-skills/`
- `vercel-react-view-transitions/`
- `vercel-cli-with-tokens/`
- `deploy-to-vercel/`
- `web-design-guidelines/`

Tradeoff: user-level não vai junto no git → outros membros do time não
recebem ao clonar.

## Versionamento

3 repos pinados via submodule, mestre canonical no GitHub:

| Repo | Pacote npm | Latest master |
|---|---|---|
| `MJV-design-system` (super-repo) | — | https://github.com/ProdDesigner/MJV-design-system |
| `aira-ui` | `@aira/ui` | https://github.com/ProdDesigner/aira-ui |
| `aira-design-tokens` | `@aira/design-tokens` | https://github.com/ProdDesigner/aira-design-tokens |

Workflow de bump em [`AGENTS.md`](./AGENTS.md#workflow-de-atualização).
