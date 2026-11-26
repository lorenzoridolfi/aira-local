# Spec: URL da página de resultados inclui entrevistaId

## Contexto

A página de resultados da pesquisa qualitativa está em `/quali/research`. O ID da entrevista fica apenas no `ReviewContext` (memória efêmera). Com a nova URL `/quali/<entrevista_id>/research`, o link passa a ser bookmarkável e shareable, e o ID fica explícito na URL.

## Requisitos

| ID | Requisito |
|----|-----------|
| R1 | A rota primária da página de resultados passa a ser `quali/:entrevistaId/research` |
| R2 | A rota legacy `quali/research` continua funcionando (renderiza o mesmo componente, sem o parâmetro na URL) — evita quebra de sessões em andamento |
| R3 | Ao finalizar a pesquisa via SSE (`use-iniciar-pesquisa`), a navegação vai para `/quali/<id>/research` usando o `entrevista_id` recebido no evento `iniciada` |
| R4 | Ao abrir uma pesquisa existente (`HomeQualiView.handleOpenResearch`), navega para `/quali/<id>/research` com o `id` do fetch |
| R5 | O `QualiCard` (card e list item) navega para `/quali/<research.id>/research` ao abrir sem `onOpen` callback |
| R6 | O `SyntheticUsersGrid.handleViewQuali` navega para `/quali/<research.id>/research` |
| R7 | O `ResearchView` lê `entrevistaId` de `useParams()` primeiro; se ausente (rota legacy), cai para `review?.entrevistaId` |
| R8 | O tab "Resultado" no `AppLayout` navega para `/quali/<entrevistaId>/research` quando `review.entrevistaId` existe; para `/quali/research` como fallback |
| R9 | As funções `getTabGroup` e `getActiveValue` no `AppLayout` reconhecem ambos os padrões: `/quali/research` e `/quali/<id>/research` |

## Arquivos afetados

| Arquivo | Mudança |
|---------|---------|
| `apps/web/src/App.tsx` | Adicionar rota `quali/:entrevistaId/research`; manter `quali/research` |
| `apps/web/src/layouts/AppLayout.tsx` | `RESEARCH_TABS` dinâmico; `getTabGroup`; `getActiveValue` |
| `apps/web/src/features/research/ResearchView.tsx` | Ler `useParams().entrevistaId` |
| `apps/web/src/features/forms/hooks/use-iniciar-pesquisa.ts` | Capturar id localmente; navegar com id |
| `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx` | Navegar com id |
| `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx` | Navegar com `research.id` |
| `apps/web/src/features/research/components/QualiCard.tsx` | Navegar com `research.id` (2 ocorrências) |

## Decisões

- **Rota legacy mantida**: `/quali/research` continua como rota válida (mesmo componente). Não foi feito redirect porque não é possível redirecionar para uma URL com ID sem conhecer o ID.
- **Prioridade do param**: `useParams().entrevistaId` tem precedência sobre `review?.entrevistaId` — permite que futuramente a página funcione sem estado de contexto.
- **`use-iniciar-pesquisa`**: O `entrevistaId` recebido no evento SSE é capturado em variável local no callback, não lido do `review` (state do React não é síncrono — o `navigate` seria chamado antes do `setEntrevistaId` refletir).

## Fora do escopo

- Remover a necessidade do `RequirePhase` guard para a rota com `:entrevistaId` (fetch autônomo por ID)
- Deeplinking sem ReviewContext (bookmarks diretos continuam bloqueados pelo guard)
