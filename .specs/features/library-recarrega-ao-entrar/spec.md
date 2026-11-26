# Biblioteca recarrega a lista ao entrar na seção

**Escopo:** Medium — front `apps/web`, feature `aira-squad`.

## Problema

As rotas `/canvas/library`, `/canvas/library/squads`, `/profiles`, `/knowledge` e `/sessions`
renderizam o MESMO `<LibraryView />`. Trocar de seção pelo aside interno (ou pelo grupo
"AI Squads" da sidebar) não remonta a tela: o `useFetch` não repete uma chave já buscada e o
seed de `librarySquads`/`profiles` é de uma vez só. Resultado: `GET /squad/v1/catalog/squads`
sai só na primeira entrada da biblioteca; voltar à aba Squads mostra a lista antiga.

## Requisitos

- **LRE-01** — Toda vez que o usuário ENTRA na seção Squads (`/canvas/library/squads`) vindo de
  outra página da biblioteca, o front faz `GET /squad/v1/catalog/squads` e a lista passa a
  refletir a resposta.
- **LRE-02** — Idem para Perfis (`/canvas/library/profiles`) com `GET /squad/v1/catalog/profiles`.
- **LRE-03** — Sessões (`/canvas/library/sessions`) já remonta `SquadSessionsActivity` a cada
  entrada e relê `/squad/v1/sessions` — mantém (sem mudança). Conhecimento é mock, sem rota.
- **LRE-04** — Sem requisição duplicada: a primeira montagem segue com UMA chamada por lista
  (o contador de entradas nasce 0 = mesma chave do `useFetch`).
- **LRE-05** — A recarga não perde o que só existe em memória: itens `custom-*` criados na tela
  e o squad injetado por router state continuam na lista (o servidor vence nos ids dele).

## Fora de escopo

- Edição em memória de item vindo do servidor é sobrescrita pela recarga (o servidor é a fonte).
