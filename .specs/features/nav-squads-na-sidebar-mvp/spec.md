# Nav do grupo AI Squads na sidebar do MVP

**Escopo:** Medium (4 arquivos, sem design.md, sem tasks.md)
**Data:** 2026-09-23
**Status:** Done — typecheck verde, suite sem falha nova

## Origem

O usuário copiou o grupo de menu do `AppSidebar.tsx` do repo `aira-squad-mock`
para dentro do `AppSidebarMVP.tsx` do `Plataform/apps/web`. A colagem trouxe o
JSX sem os símbolos que ele consome, e o `tsc` apontou 12 erros TS2304.

## Requisitos

- **R1** — O grupo "AI Squads" da sidebar do MVP tem três entradas: Minhas
  Squads, Squad Studio (**só mjv-admin**, ver R6) e Sessões.
- **R2** — Rota, ícone e label das entradas saem de `LIBRARY_TABS`
  (`library/library-nav.ts`) e de `studio-routes.ts`, nunca de literais — é a
  mesma fonte que o `AppSidebarDemoFebraban` já usa, para as duas navegações não
  divergirem.
- **R3** — Só uma entrada acende por vez. `Sessões` é avaliada antes da
  biblioteca (a rota dela casa o prefixo `/canvas/library`), e `Squad Studio`
  antes de `onLibrary` (o editor de agente ainda mora sob a biblioteca).
- **R4** — Revogada a tool `ai_squad`, o grupo inteiro some, rótulo incluído.
- **R5** — O destino do Squad Studio (`/canvas/studio/squads`) precisa existir.

## Decisão do usuário (gray area)

`/canvas/studio/*` não estava registrado no `App.tsx` do Plataform: o código do
estúdio foi portado (`features/aira-squad/studio/`), mas nenhum `<Route>` o
montava, e o catch-all `path="*"` jogaria o clique na home em silêncio.

Três opções foram apresentadas. **Escolhida: manter o item e registrar as rotas
do estúdio** — ou seja, o `App.tsx` (🟡, exige revisão de dev) entra no escopo.

## Fora de escopo

- Os redirects legados do mock (`LegacyComposeRedirect`,
  `LegacyAgentEditRedirect`): apontam URLs que só existiram na história do
  `aira-squad-mock`. O Plataform nunca as serviu.
- `/canvas/library/agents` (a lista) segue sem rota — dívida pré-existente,
  anterior a esta entrega.

## Verificação

- `pnpm --filter web typecheck` — zero erros
- `pnpm --filter web test` — sem falha nova sobre a baseline da branch
- Na tela: com `ai_squad` ligada, os três itens aparecem; clicar em Squad Studio
  abre o estúdio em vez de cair na home.

## Resultado (2026-09-23)

`pnpm --filter web typecheck` — **0 erros** (eram 12 TS2304).

`pnpm --filter web test` — **23 falhas / 4272**, contra 69 antes da correção dos
testes. Rodados isolados, os 6 arquivos falhos caem para **2**, ambas em
`SquadSessionCard.test.tsx` e ambas ANTERIORES a esta entrega: o subtítulo da
receita está comentado no componente (`SquadSessionsActivity.tsx:343`) e o teste
ainda o cobra. O resto é timeout sob carga, o padrão conhecido da branch.

`AppSidebarMVP.test.tsx`: **64 passando** (55 que existiam + 9 novos).

### As 55 falhas que a colagem causou

`vi.mock('@/providers/AuthProvider', ...)` substitui o módulo INTEIRO e não
exporta `useAuth`. O import novo (`AppSidebarMVP` → `app-role` → `useAuth`)
passou a atravessar esse buraco, e todo render explodia — não só os testes do
grupo novo. O dublê correto fica na mesma fronteira que o `StudioGuard` usa:
`vi.mock('@/providers/app-role', () => ({ useCanManageSquad: ... }))`, como o
`AppSidebar.test.tsx` do `aira-squad-mock` já fazia.

### Contrato que mudou junto

O rótulo da entrada da biblioteca deixou de ser "Squads de trabalho" e virou
"Minhas Squads"; o destino deixou de ser `/canvas/library` e virou
`/canvas/library/squads`. 8 asserções acompanharam a renomeação — nenhum teste
foi desativado.

## Correção pós-UAT (2026-09-23)

`/canvas/studio/squads` carregava e **explodia**:
`useStudioStore precisa de um <StudioProvider> acima na árvore`.

As rotas tinham sido registradas direto sob o `StudioGuard`. No `aira-squad-mock`
um comentário do `App.tsx` diz que o guard monta o provider — **no Plataform ele
não monta**: faz o gate e devolve `<Outlet />`. Quem monta o store é a
`AuthoringBoundary`, e ela cobre a biblioteca INTEIRA de propósito: duplicar
acontece na prateleira (`/canvas/library/squads`) e o compor é outra rota, então
um provider por rota descartaria a cópia no caminho.

Correção: `<Route element={<AuthoringBoundary />}>` por cima das rotas da
biblioteca **e** do estúdio, com o `StudioGuard` aninhado dentro.

### Por que nada pegou antes do browser

`tsc` não modela contexto de React, e **todos** os testes do estúdio renderizam
os componentes direto, embrulhando o provider à mão — nenhum passa pelo router.
O `canvas-routes.test.tsx` passa pelo router mas usa elementos-stub, então testa
ranking, não aninhamento. O defeito caiu no vazio entre os dois.

Dois testes fecham o buraco:

- `canvas-routes.test.tsx` — +11 casos de ranking do estúdio (o cabeçalho do
  arquivo já mandava atualizá-lo ao mexer nas rotas).
- `studio/studio-provider-nesting.test.tsx` (novo) — monta a árvore real
  `AuthoringBoundary > StudioGuard > sonda` e prova que o store está acima.
  **Verificado por mutação:** trocando a fronteira por um `<Outlet />`, ele falha
  4 de 5 com a mensagem exata do incidente.

## Resultado final

```
typecheck  →  0 erros
suite      →  19 falhas / 4285  (eram 69 no pior momento)
  os 5 arquivos falhos, isolados  →  2 falhas / 175
  as 2 = SquadSessionCard, baseline (SquadSessionsActivity.tsx:343 comentado)
```

## R6 — Squad Studio é só do mjv-admin (2026-09-23)

Pedido do usuário: **o menu Squad Studio e as rotas do estúdio são só para
mjv-admin.**

`canManageSquad` liberava mjv-admin sempre + mjv-member **com concessão**. A
concessão nunca saiu do papel: `setSquadEditingGranted` não tinha um único
chamador, não havia claim no JWT, e o dado vinha de
`mocks/squad-capability-mock.ts` alimentando esse ramo único.

**Decisão:** estreitar `canManageSquad` a `appRole === "mjv-admin"` e remover o
ramo inteiro — gate concedível sem quem conceda é promessa falsa. Um gate só
fecha as três portas de uma vez, porque o item da sidebar, o `StudioGuard` (rotas
`/canvas/studio/*` e o editor de agente) e a `AuthoringBoundary` leem o mesmo
hook — menu e URL não têm como discordar.

O mock ficou sem consumidor e **sobreviveu**, com nota no cabeçalho: é modelagem
para quando o backend expuser o claim, não código em uso.

### O tripwire que o repo tinha deixado

`app-role.test.ts` trazia um caso com este comentário:

> *"O mjv-member entra aqui de propósito: `canManageSquad` o libera com
> concessão, este gate NÃO. Se um dia os dois convergirem, este caso falha e
> obriga a decisão a ser explícita."*

Era exatamente esta convergência. A decisão foi tomada com o usuário antes de
escrever código, e o caso foi reescrito como **piso**: nenhum dos gates de
curadoria/autoria desce abaixo de mjv-admin sem alguém editar aquele arquivo.

`canManageSquad` também **ganhou teste direto** — não tinha nenhum, embora
guardasse o estúdio inteiro. Inclui um caso que prende a coincidência atual entre
`canManageSquad`, `canCurateLibrary` e `canCreateSquad`: se um for afrouxado
isoladamente, ele aponta qual.

### Prosa sincronizada

5 arquivos afirmavam a regra antiga em comentário e foram corrigidos:
`app-role.ts` (2 blocos), `StudioGuard.tsx`, `AppSidebarMVP.tsx`,
`ComposeView.tsx`, `NewSquadRoute.tsx`.

### Verificação

```
typecheck  →  0 erros
suite      →  8 falhas / 4297
  os 4 arquivos falhos, isolados  →  2 falhas / 154  (a baseline de sempre)
```
