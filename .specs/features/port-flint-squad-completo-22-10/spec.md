# Porte da `flint-squad-completo` (aira-squad-mock) de 22/10 a 26/10

## Contexto

O mock (`aira-squad-mock`, branch `flint-squad-completo`) é a fonte de UI. A última
develop da platform que ele mesclou é `83f815f5` (23/10) — é a **base** do porte.
Desde então a platform só mexeu em 10 arquivos da `apps/web` (!610) e no api-ai-squad
(!611–!618).

Commits do mock que entram (decisão do usuário, 27/10): `5e871188`, `79e54877`,
`9921faff`, `a8dc11a5`, `cffd1165`, `26259148`, `407a6881` + docs `ad1f4b5e`, `d575c7b5`.

Classificação (feita em 27/10):
- Nenhum blob do mock é cópia antiga da platform (checado contra todo o histórico de `apps/`).
- Arquivos alterados nos dois lados: 7 na web, 6 no api-ai-squad → merge de 3 vias.
- Migrations novas `v4_0013` → `v4_0014` → `v4_0015` encadeiam na `v4_0012` da platform.

## Requisitos

| ID | Requisito |
|----|-----------|
| PORT-01 | api-ai-squad recebe camada do cliente, pergunta do gate, slices de dossiê, `page_fetcher`, `seed_readouts` e as migrations v4_0013–0015, sem perder !611–!618 |
| PORT-02 | api-app recebe excluir/reativar cliente (`tenant.deleted_at` + migration Prisma) |
| PORT-03 | apps/web espelha o mock inteiro (Squad Studio, AppLayout, Settings, Personas, features/dev, aira-ui/.design-sync) sem perder !610 |
| PORT-04 | Docs do mock (`docs/handoff-backend`, `docs/superpowers`, spec hitl) vêm junto da MR da web |
| PORT-05 | Cada app em branch e MR própria para develop; deploy na ordem api-ai-squad (migrations) → api-app → web |

## Fora / desvios

- `@xyflow/react` adicionado ao `apps/web/package.json` do mock **não entra**: ninguém importa
  e o `pnpm-lock.yaml` do mock não foi atualizado (quebraria o `--frozen-lockfile`).

## Verificação

Só os testes dos arquivos tocados (memória `feedback_testar_so_o_alterado`):
pytest dos testes alterados no api-ai-squad, vitest/jest dos specs alterados no api-app,
`tsc -b` + vitest dos testes alterados na web.
