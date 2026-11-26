# Tool revogada some do menu e barra a rota — Summary

**Branch:** `feat/tools-cliente-workspaces-ai-squad` (segue a entrega anterior)
**Spec:** `spec.md` · **Tasks:** `tasks.md` · **Decisões:** `context.md`
**Data:** 2026-09-18

---

## O que entrou

1. **Tool revogada não é renderizada** na sidebar — nas duas (`AppSidebarMVP`,
   `AppSidebarDemoFebraban`), incluindo o item de dropdown "Criar novo espaço".
2. **A rota fecha junto**: `RequireFeature` (`providers/FeatureGuard.tsx`) guarda
   `/personas*`, `/quali*`, `/workspaces*` e todo o bloco `/canvas/*`.
3. **O `PromptBar` da Home** — a entrada do Squad que não passa pela sidebar —
   fica desabilitado com o motivo.

## Isto inverte a D-3 da entrega anterior

Aquela escolheu "desabilitar com o motivo, nunca esconder", citando o
`66ea6602`. Os **dois** argumentos daquele commit caíram:

| Argumento do `66ea6602` | Por que caiu |
|---|---|
| "escondia do MJV o caminho até a tela" | A causa era `useCanUseFeature('workspaces')` devolver `false` para `mjv-*` sem cliente — todo `@mjv.com.br` nasce com `workspaces: false` na baseline do api-app. O escape em `CLIENT_TOOLS`, da entrega anterior, corrige isso |
| "nunca foi controle de acesso, só de visibilidade" | Deixou de ser: o `RequireFeature` fecha a rota |

O comentário nas sidebars foi **reescrito, não apagado**: registra o que mudou e
avisa que remover o escape do `useCanUseFeature` faz o defeito de setembro voltar
— e pior, porque agora a rota também fecha.

## Decisões tomadas durante a execução

- **O teste de rota exercita a árvore REAL do `App.tsx`**, trocando o
  `BrowserRouter` por `MemoryRouter` no mock do react-router. Um clone da árvore
  dentro do teste envelheceria em silêncio e passaria a provar nada.
- **O guard fica POR FORA do `SquadCatalogProvider`**: sem a tool, nem o catálogo
  é montado.
- **Personas e Quali são dois guards irmãos** dentro do `PersonaGruposRouteProvider`
  (que é o provider de SSE compartilhado), não um por fora — são duas tools.
  Os `RequirePhase` existentes ficaram aninhados dentro deles: "tem a tool?"
  antes de "chegou na fase?".
- **Na Home é desabilitar, não esconder** — divergência deliberada da D-1,
  registrada no código: a home ficaria vazia sem a barra, e o pedido era sobre a
  entrada do menu lateral.
- **Grupos vazios somem junto com o último item** — senão sobra o rótulo
  "Personas Sintéticas" anunciando uma seção que não existe, e o espaçamento do
  `SidebarGroup` dos Squads.
- **O separador do dropdown de Espaços** só aparece se o item de criar aparecer;
  sem isso o menu abriria com uma linha solta no topo.
- **`COPY.revoked.createWorkspace` foi criado e removido**: o item é escondido,
  não desabilitado, então a frase não tem consumidor.

## Um bounce no boot que quase passou

`useCanUseFeature` devolve `false` enquanto `user` é `null` — inclusive durante o
refresh de sessão do boot. Se o guard montasse aí, **um F5 em `/canvas/library`
jogaria para a home com um toast, mesmo para quem tem a tool**.

O que impede é a ordem no `App.tsx`: todo `RequireFeature` vive dentro do
`AuthGuard`, que segura o render enquanto `isLoading`. A invariante estava
correta por acidente de posicionamento e quebraria em silêncio se alguém movesse
o guard — agora tem teste que a fixa (`FeatureGuard.test.tsx`, "sob o AuthGuard").

## Um teste que quase mentiu

O caso "mjv-* sem cliente não perde nada" escrito no `AppSidebarMVP.test.tsx`
passava **trivialmente**: ali o `useCanUseFeature` está mockado, e o escape vive
no hook real. Foi reescrito para declarar o que de fato prova — que a sidebar não
acrescenta condição de papel por conta própria. O escape em si está coberto em
`providers/useCanUseFeature.test.tsx`.

## Gates

| Gate | Baseline | Depois |
|---|---|---|
| `apps/web` `pnpm exec tsc -b` | 0 erros | **0 erros** |
| `apps/web` `pnpm test` | 2 falhas pré-existentes (`SquadSessionCard.test.tsx`) | ver nota no fecho |

Testes por área: `FeatureGuard` 8 · `App.routes` 15 · `AppSidebarMVP` 42 ·
`AppSidebarDemoFebraban` 19 · `HomeView` 10.

## O que falta

- [ ] **UAT**: cliente com `ai_squad` false não vê AI Squads **e**
      `/canvas/library` na barra de endereço volta para `/` com aviso.
- [ ] **UAT**: `mjv-admin` sem cliente selecionado vê e navega em tudo.
- [ ] **MR** — junto com a entrega anterior, que esta altera.
- [ ] Segue pendente da entrega anterior: **executar o `RUNBOOK.md`** do backfill.
