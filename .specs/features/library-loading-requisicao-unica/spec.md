# Biblioteca: loading por seção e requisição única

**Escopo:** Medium — front `apps/web`, feature `aira-squad`. Continua `library-recarrega-ao-entrar`.

## Diagnóstico

- **Squads** — ao abrir `/canvas/library/squads`, `GET /squad/v1/catalog/squads` saía DUAS vezes:
  uma do `useCatalogLibrarySquads` (LibraryView) e outra do `SquadCatalogProvider` (layout route,
  mesma URL). A seção não tinha loading: renderizava a lista vazia até a resposta chegar.
- **Perfis** — uma requisição (ok), sem loading.
- **Conhecimento** — não tem rota (docs em memória). O único dado remoto da seção é o "Usado por",
  que vem das listas de Squads e Perfis.
- **Sessões** — `SquadSessionsActivity` buscava num `useEffect` sem deduplicação: sob
  `React.StrictMode` o efeito roda 2× e cada troca de identidade do `load` (token renovado,
  papel resolvido) disparava outra leitura.

## Requisitos

- **LLR-01** — Squads mostra loading até a resposta de `/squad/v1/catalog/squads` chegar.
- **LLR-02** — Perfis mostra loading até a resposta de `/squad/v1/catalog/profiles` chegar.
- **LLR-03** — Conhecimento mostra loading até as listas de Squads e Perfis (fonte do "Usado por")
  chegarem. Nenhuma requisição nova é criada.
- **LLR-04** — Sessões mantém o loading que já tinha ("Carregando sessões…").
- **LLR-05** — Cada lista sai UMA vez por entrada na seção:
  - o provider não lê `/squad/v1/catalog/squads` nas rotas de lista da biblioteca
    (`/canvas/library` e as 4 seções); o `LibraryView` alimenta as duas coleções (`squads` e
    `librarySquads`) com a leitura própria;
  - Sessões lê uma vez por cliente (`currentTenantId`): StrictMode e renovação de token não
    repetem a leitura. "Atualizar" e as releituras após mutação seguem explícitas.
- **LLR-06** — Releitura ao reentrar (LRE-01/02) continua valendo, com loading.
