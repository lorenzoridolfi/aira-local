# aira-ui pre-sync snapshot — 2026-05-05

## Por que isto existe

Em 2026-05-05 o monorepo `aira-plataform` (Mac) teve o vendored `packages/web/aira-ui` **sincronizado com o DS canonical** que vive em `D:/Git/MJV-design-system/aira-ui` (máquina Windows).

Os 7 arquivos abaixo foram **sobrescritos** pelo conteúdo do DS canonical no commit imediatamente posterior a este. Esta pasta guarda a versão **anterior à sobrescrita**, pra dev verificar regressões.

## Arquivos

| Arquivo | Mudança esperada |
|---|---|
| `components/alert.tsx` | conteúdo divergente (verificar se há custom no Mac) |
| `components/progress.tsx` | conteúdo divergente |
| `components/sidebar.tsx` | **SidebarMenuButton** — antigo `bg-sidebar-accent` → novo spec `text-secondary-foreground/70 hover:bg-accent/10 active:text-accent-foreground font-semibold sem bg` |
| `components/sonner.tsx` | conteúdo divergente |
| `components/switch.tsx` | conteúdo divergente |
| `components/tabs.tsx` | **TabsList line variant** `border-border` → `border-foreground/20`; **ghost variant** atualizado pro nav item spec |
| `index.ts` | barrel — possível mudança de exports |

## Como verificar

### Diff arquivo a arquivo
```bash
diff docs/review/aira-ui-pre-sync-2026-05-05/components/sidebar.tsx \
     packages/web/aira-ui/src/components/sidebar.tsx
```

### Diff de commit (a sobrescrita)
```bash
git log --oneline -5         # achar o commit chore(aira-ui): sync com DS canonical
git show <hash> -- packages/web/aira-ui/src
```

### Validação visual no app
- `pnpm --filter web dev` → http://localhost:5800
- Inspecionar: sidebar (estado active sem bg), tabs line (cor da borda), switch, progress, sonner, alert
- Componentes onde o novo spec deve aparecer:
  - `apps/web/src/components/shared/AppSidebar*.tsx`
  - Qualquer Tabs com `variant="line"` ou `variant="ghost"`

## Quando posso apagar esta pasta?

Depois que o dev validar (visual + regressão de testes) que a sync não quebrou nada na app. Recomendado: 1 sprint após o sync ou após o próximo release que toque essas telas.

## Arquivos NÃO sincronizados (preservados)

- `tag-input.tsx` — só existe no canonical (ainda não trazido)
- `tags-input.tsx` — só existe no Mac (rename / superset; não voltou pro canonical ainda)

Decisão sobre tag-input vs tags-input fica pendente — dev escolhe se mantém o atual no Mac ou converge no canonical.
