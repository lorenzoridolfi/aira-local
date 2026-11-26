# "Novo chat" segue a tool AI Squads

**Data:** 21/09/2026 · **Modo:** quick (1 arquivo + teste)
**Origem:** pedido — *"no sidebar o menu '+ chat' DEVE utilizar a feature-flag
para mostrar ou ocultar o menu."*

## Levantamento

Não existe feature flag de chat. As tools são três (`personas_sinteticas`,
`workspaces`, `ai_squad`); `FeatureKey` acrescenta só `create_workspace` e
`demo_febraban`. Escolha do usuário entre as opções apresentadas: **reusar
`ai_squad`**.

Dois fatos que o pedido não previa:

1. **"Novo chat" vai para `/`, não para `/chat`** (`handleNav("/")`). É o atalho
   para a home; o rótulo existe porque a home é a entrada do chat.
2. **`/chat` tem uma única entrada em todo o app**: a barra da home-órbita
   (`HomeView.tsx:110`), que só existe quando `ai_squad` está **false**.

## Feito

`AppSidebarMVP.tsx`: o `SidebarGroup` do item passa a depender de `ai_squad`.

A condição é a MESMA das três tools: `ai_squad` **e** o recorte de "mjv-admin
sem cliente" da task 002.

> A primeira versão usava a flag crua e mantinha o item no estado "sem cliente",
> por eu ter lido o pedido anterior como restrito às três tools nomeadas.
> Corrigido no mesmo dia a pedido do usuário. ⚠️ Consequência: o `mjv-admin` sem
> cliente perde o último link para a home na sidebar — sobra o logo do
> cabeçalho, que só navega com o painel expandido.

## NÃO feito, e por quê

Ficou decidido fechar `/chat` atrás de `ai_squad` também. Não foi feito: pelo
fato (2), fechar pela mesma flag deixa a rota inalcançável nos DOIS estados —
com a tool ligada não há link nenhum; com ela revogada o link existe e toma o
redirect do guard. Seria trocar um menu visível por uma rota morta.

Resolver exige decisão de produto — as três saídas estão na regra 10 de
`feature-flags-tools.md`.

## Verificação

- `pnpm --filter web typecheck` — limpo
- `pnpm --filter web test -- src/components/shared src/features/home src/providers src/features/settings` — 63 arquivos, 927 testes, 0 falhas
- Casos novos: item aparece com a tool ligada · some revogada · nenhum botão
  sobra na árvore (o grupo sai junto) · mjv-admin sem cliente NÃO vê o item,
  **mesmo com a tool ligada** (separa as duas causas) · volta ao escolher o
  cliente · mjv-member sem cliente mantém o item
- 1 teste existente ajustado: `"o card de Clientes FICA"` afirmava que "Novo
  chat" ficava junto
- **Mutações**: `{canUseChat && (` → `{true && (` → 2 casos morrem; `canUseChat = canUseAiSquad` → flag crua → 2 casos morrem
