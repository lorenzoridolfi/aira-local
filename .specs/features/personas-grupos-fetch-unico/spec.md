# Spec — Requisição única de grupos de personas em /personas

## Problema

Ao carregar `http://localhost:5173/personas`, o endpoint `GET /personas/grupos` é
requisitado **mais de uma vez**. A causa é o hook `usePersonaGrupos()` ser chamado
em dois componentes que montam juntos na mesma página:

- `HomePersonasView.tsx:36` (a página)
- `SyntheticUsersGrid.tsx:247` (componente filho, renderizado pela própria página)

Cada chamada cria uma instância independente de `useFetch`. O guard anti-duplicação
do `useFetch` (`fetchedKeyRef`) só protege **dentro** de uma instância (cobre o
double-invoke do StrictMode), não **entre** instâncias → 2 requisições HTTP.

## Decisões (confirmadas com o usuário)

- **Padrão:** reescrever `usePersonaGrupos` no estilo do `useInternalMembers`
  (delegar a um primitivo de fetch, `onError` com toast, estado de busca dentro do
  hook). Adaptação técnica obrigatória: o endpoint `GET /personas/grupos` retorna
  **array puro** (sem envelope `{data,total,page,limit}` nem query params —
  verificado em `routes/personas.py:51` e `db.py:389`), logo o primitivo correto é
  `useFetch` (irmão "página única simples"), **não** `useFilteredFetch` (que faria
  `res.data.map` e quebraria a página). Backend fora de escopo.
- **Escopo:** apenas a home `/personas`. As rotas `/personas/selection`,
  `/quali/setup` e a home quali não devem mudar de comportamento.

## Requisitos

- **R1** — Ao carregar `/personas`, `GET /personas/grupos` deve ser disparado
  **exatamente uma vez** (uma no total; o StrictMode em dev não conta como bug —
  o guard do `useFetch` já o absorve por instância).
- **R2** — `usePersonaGrupos` adota o estilo `useInternalMembers`:
  - **R2.1** toast de erro (`onError`) quando o fetch falha;
  - **R2.2** estado de busca (`search`/`setSearch`) e lista filtrada dentro do hook;
  - **R2.3** gate `enabled` para permitir desligar o fetch interno de um consumidor.
- **R3** — `SyntheticUsersGrid` deixa de disparar a própria requisição **quando a
  home fornece os grupos**, via prop opcional `grupos`. Sem a prop, mantém o
  comportamento atual (auto-fetch) — preservando `HomeQualiView` e `PersonasStep`.
- **R4** — Backward compatible: o retorno de `usePersonaGrupos` mantém as chaves
  hoje consumidas (`grupos`, `loading`, `error`, `refetch`) com a mesma semântica
  (`grupos` = lista bruta completa). Novas chaves são aditivas.
- **R5** — A busca da home (`FilterToolbar`) passa a usar o `search`/`setSearch` do
  hook; contagens/subtítulo continuam sobre a lista bruta.

## Fora de escopo

- Corrigir a mesma duplicação em `/personas/selection`, `/quali/setup` e home quali.
- Paginação/busca server-side em `/personas/grupos`.
- Cache global de requisições (react-query/provider).

## Arquivos afetados

- `apps/web/src/features/synthetic-users/hooks/use-personas.ts` — reescrita de `usePersonaGrupos`.
- `apps/web/src/features/synthetic-users/components/SyntheticUsersGrid.tsx` — prop opcional `grupos` + gate.
- `apps/web/src/features/synthetic-users/components/HomePersonasView.tsx` — passa `grupos`, migra `search` para o hook.

## Verificação

- DevTools → Network: 1 requisição a `/personas/grupos` ao abrir `/personas`.
- Busca na home continua filtrando os cards por label/descrição.
- `/quali/setup`, `/personas/selection` e home quali seguem renderizando grupos.
- `pnpm typecheck`/lint sem novos erros.
