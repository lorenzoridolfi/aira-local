# 036 — Aba Squads: com cliente escolhido, Todas é só do cliente

**Data:** 20/10/2026 · modo rápido · só `apps/web`

## Pedido

Na aba Squads do Studio, com um cliente escolhido no seletor e a aba "Todas", a lista
deveria mostrar só os squads do cliente. Até aqui só a aba com o nome do cliente
recortava (decisão de 15/10, `project_studio_seletor_cliente_local`); Todas, Ativas e
Rascunhos eram o acervo inteiro.

## Decisões do usuário

- Com cliente escolhido, **Todas, Ativas e Rascunhos** mostram só os squads que ele usa
  (audiência com o cliente ou "todos os clientes"). **Arquivados** segue sem recorte.
- A **aba com o nome do cliente sai**: ela repetia Todas. A tela abre em Todas.
- Em Visão geral (sem cliente), nada muda: acervo inteiro.

## Arquivos

- `apps/web/src/features/aira-squad/types.ts` — `SquadsTab` perde `squad-client`.
- `apps/web/src/features/aira-squad/studio/compose/ComposeView.tsx` — sem a aba do cliente;
  `baseDaColuna` e o `cliente` da `AuthoredSquadShelf` recortam pelo cliente em toda aba
  fora de Arquivados.
- `apps/web/src/features/aira-squad/studio/compose/ComposeView.test.tsx` — os casos do
  cliente reescritos para o comportamento novo.

## Verificação

- `pnpm typecheck`: ok
- `vitest src/features/aira-squad/studio`: 1044/1044
- `vitest src/features/aira-squad src/lib`: 2320 ok, 2 falhas pré-existentes em
  `AgentsExplorer.test.tsx` ("Editar em Métodos"), iguais na develop
