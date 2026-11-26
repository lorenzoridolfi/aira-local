# Personas e Quali em modo leitura pela tool do USUÁRIO — Specification

**Escopo:** Medium/Large (só `apps/web`)
**Data:** 2026-09-25
**Branch base:** `feat/sidebar-menus-so-pelo-plano` (depende de `user.planTools` / `usePlanTool`)
**Antecessora:** `sidebar-menus-so-pelo-plano` — o menu já segue só o plano; esta spec
inverte a decisão de lá de que a rota seguia a flag do usuário ("vê o menu e é barrado").

---

## Problem Statement

Hoje o membro de um cliente cujo plano tem Personas, mas com a tool pessoal
`personas_sinteticas` desligada, **vê o menu e é barrado na rota** (`RequireFeature`
no `useCanUseFeature`). O pedido: esse usuário **entra** nas áreas de Personas e de
Pesquisa Quali em **modo leitura**. Ele vê os grupos e os resultados das pesquisas,
mas não cria, não apaga, não baixa e não envia por email.

## Dois gates, duas fontes

| Gate | Fonte | Hook |
|---|---|---|
| **Acesso à área** (menu + `/personas`, `/quali`, `/quali/:id/research`) | **plano** do tenant em contexto | `usePlanTool('personas_sinteticas')` |
| **Ações** (criar, apagar, baixar, enviar, wizard) | **tool do usuário** | `useCanUseFeature('personas_sinteticas')` |

O backend já capa a flag do usuário pelo plano: flag do usuário `true` ⇒ plano `true`.

## Requisitos

### Rotas

| ID | Requisito |
|---|---|
| **PRO-01** | O guard externo da área (`App.tsx`, hoje `RequireFeature feature="personas_sinteticas"`) passa a exigir o **plano**: `usePlanTool('personas_sinteticas')`. Sem o plano, o comportamento de hoje se mantém: toast `COPY.revoked.personas` e redirect para `/`. |
| **PRO-02** | `mjv-*` **sem cliente selecionado** mantém o acesso a `/personas` e `/quali`, que mostram "Selecione um cliente", como hoje (decisão do usuário). |
| **PRO-03** | Com a tool do usuário desligada, `/personas/briefing` e `/personas/selection` **redirecionam para `/personas`**. |
| **PRO-04** | Com a tool do usuário desligada, `/quali/setup`, `/quali/forms` (questionário) e `/quali/research` (3º passo do wizard) **redirecionam para `/quali`**. O guard atual de `pesquisa_quali` continua valendo em conjunto. |
| **PRO-19** | Com a tool de **pesquisa** do usuário (`pesquisa_quali`) desligada, `/quali/forms` (questionário) **abre** e oculta o "Iniciar pesquisa" (header em md+ e barra flutuante em mobile). Sai de baixo do `RequireFeature pesquisa_quali`, mas segue sob o de Personas (PRO-04) e o `RequirePhase audience`. `/quali/setup` e `/quali/research` continuam redirecionando. Pedido do usuário em 25/09. **Alcance:** a fase vive só em memória (ReviewContext). Sem a Quali não há como chegar a `audience` (o setup está fechado), então um F5 ou uma URL direta cai no `RequirePhase` → `/quali/setup` → `/quali`. |
| **PRO-20** | Em `/quali/forms`, com a tool de pesquisa do usuário desligada, também ficam ocultos: adicionar bloco, adicionar pergunta, editar e remover pergunta, editar o nome do bloco (via o `disabled` que já existia em `QuestionnaireSection`/`GroupQuestionsPanel`), o checkbox dos participantes (o clique no card deixa de tirar/pôr na pesquisa) e o CTA "Adicionar em Personas" do vazio. Pedido do usuário em 25/09. |
| **PRO-21** | `/quali/forms` abre para o usuário com a tool de pesquisa desligada **também quando a tool de Personas está desligada**. Na sessão, a Quali só sai `true` com Personas ligada, então Personas desligada implica pesquisa desligada. A rota sai de baixo do guard de Personas e fica só sob o plano (`RequirePlanTool`) e o `RequirePhase audience`. A tela fica em modo leitura com `pesquisa_quali && personas_sinteticas`. **Revoga o /quali/forms da PRO-04.** A entrada é a aba "Questionário" do cabeçalho do resultado (`/quali/:id/research`, fase `interviews` hidratada pela lista). Sem pesquisa em andamento, a fase manda para `/quali/setup`, que devolve para `/quali`. Pedido do usuário em 25/09. |
| **PRO-22** | No questionário aberto a partir do resultado (review com `phase: "interviews"` e `entrevistaId`), a aba **Participantes** lista as personas **entrevistadas**, vindas do `GET /entrevistas/{id}/resultados` pelo `useEntrevistaResultados`. Antes buscava as personas do grupo por `group.id`, mas o review hidratado do resultado guarda o NOME do grupo ali, e a busca por `grupo_id` voltava vazia. Com a pesquisa ainda em montagem, continua a busca por grupo. O mapeador `entrevistaPersonaToProfile` foi para `features/research/lib/`. Pedido do usuário em 25/09. |
| **PRO-05** | `/quali/:entrevistaId/research` (resultado pronto) segue **aberta** a quem tem o plano. É a única tela de pesquisa acessível ao usuário com a tool desligada. |

### `/personas` (HomePersonasView)

Com a tool do usuário desligada, **ocultos**, e não desabilitados:

| ID | Ação | Onde |
|---|---|---|
| **PRO-06** | Criar persona: "Criar novo" da toolbar, `CreateNewCard` e o CTA "Criar personas" do empty state | `HomePersonasView`, `SyntheticUsersGrid`, `SyntheticUsersEmptyState` |
| **PRO-07** | Apagar grupo: "Apagar" no ⋮ do card e a lixeira da lista | `PersonaCard`, `PersonaListItem` (via `itemActions="view-only"`) |
| **PRO-08** | Baixar PDF do grupo: ⋮ do card e o botão da lista | idem PRO-07 |
| **PRO-09** | Excluir persona e "Baixar" PDF da persona, no detalhe | `PersonaExplorerModal` |
| **PRO-10** | "Iniciar Pesquisa Quali", na barra de seleção | `HomePersonasView` / `SelectionToolbar` |

| **PRO-17** | Checkbox de seleção do grupo (card e linha) **visível só com a tool de pesquisa do usuário** (`pesquisa_quali`, junto com Personas, porque o setup exige as duas). Sem ela, o checkbox some, a barra de seleção não aparece e o clique na linha da lista abre o grupo em vez de selecioná-lo. Pedido do usuário em 25/09, depois da primeira entrega. Substitui o "Iniciar Pesquisa Quali" com `aria-disabled` + tooltip de antes. | `SyntheticUsersGrid` → `PersonaCard` / `PersonaListItem` (`selectable`) |

- Visualizar grupos e abrir o detalhe da persona segue liberado.
- Não existe "enviar por email" nas telas de Personas. Não há o que ocultar ali.

### `/quali` e `/quali/:id/research`

Com a tool do usuário desligada, **ocultos**:

| ID | Ação | Onde |
|---|---|---|
| **PRO-11** | Criar pesquisa: "Criar novo" da toolbar, `CreateNewCard` e o CTA do empty state | `HomeQualiView` |
| **PRO-12** | Apagar pesquisa: ⋮ do card e lixeira da lista | `HomeQualiView` → `QualiCard` |
| **PRO-13** | Baixar resultado (dropdown de PDFs) e "Enviar por email", no desktop e no mobile | `ResearchView` / `ResearchHeaderActions` |
| ~~**PRO-14**~~ | ~~"Baixar" do detalhe de persona, aberto pela sidebar do resultado~~ | **Não existe**: `ResearchSidebar` só cita o `PersonaExplorerModal` num comentário. O único "Baixar" de persona é o do `PersonaExplorerModal` montado pelo grid (PRO-09). |

| **PRO-18** | Em `/quali`, o checkbox de seleção do card e da linha fica **oculto com a tool de pesquisa do usuário desligada** (a mesma regra `pesquisa_quali && personas_sinteticas` das outras ações). A barra de seleção some junto, e o clique na linha abre o resultado. Antes, a linha mostrava um checkbox desabilitado quando não havia seleção. Pedido do usuário em 25/09. | `HomeQualiView` → `SyntheticUsersGrid` (`selectable`) → `QualiCard` / `QualiListItem` |

- Abrir o resultado da pesquisa segue liberado.
- Hoje a `pesquisa_quali` do usuário já oculta PRO-11, PRO-12 e PRO-13. A regra passa a
  ser `personas && quali`.

### Mecânica

| ID | Requisito |
|---|---|
| **PRO-15** | Um único booleano por tela, `podeEditarPersonas = useCanUseFeature('personas_sinteticas')`, decide as ações. O guard novo de plano (`RequirePlanTool`, ou um parâmetro `source` no `RequireFeature`) fica em `FeatureGuard.tsx`, **dentro do `AuthGuard`**: `usePlanTool` também devolve `false` com `user` null. |
| **PRO-16** | O "Criar novo" de `/personas` deixa de usar `useTenantToolEnabled` com `aria-disabled` e tooltip, e passa a ser **oculto** pela PRO-06. Com a PRO-01, o caso "plano desligado" nem chega à tela. |

## Fora de escopo

| Item | Motivo |
|---|---|
| Barrar as mutações no **backend** (api-personas e gateway não checam a flag do usuário) | Só UI. **Risco:** quem chamar a API direto, por exemplo com curl ou pelo devtools, ainda cria e apaga. Fica registrado para uma spec própria. |
| Sidebar | Já segue o plano (`sidebar-menus-so-pelo-plano`). |
| "Enviar a um espaço" em `/quali` | É mock e não persiste nada. |
| Código morto (`RunGroupHeader`, `EditDataAlert`, modais sem gatilho em `UsersView`) | Não é alcançável pela UI. |

## Edge cases

- WHEN o plano tem Personas e a flag do usuário está `false` THEN o menu aparece, `/personas` e `/quali` abrem em leitura, e o wizard redireciona.
- WHEN o plano não tem Personas THEN o menu some e as rotas redirecionam para `/` com toast (PRO-01).
- WHEN `mjv-*` está sem cliente selecionado THEN `/personas` e `/quali` abrem com "Selecione um cliente" (PRO-02).
- WHEN a flag do usuário está `true` e a `pesquisa_quali` está `false` THEN o comportamento da Quali é o de hoje: ações de pesquisa ocultas e setup redireciona. As ações de persona seguem visíveis.
- WHEN o usuário dá F5 numa rota guardada durante o refresh de boot THEN ele não é redirecionado, porque o guard fica sob o `AuthGuard`.
- WHEN a sessão é anterior ao deploy do backend e não traz `planTools` THEN a área fica fechada até o próximo refresh. É a mesma consequência da antecessora (deploy api-app → api-auth → web).

## Critérios de aceite (testes nomeados)

- `FeatureGuard.test.tsx`: `RequirePlanTool libera com o plano true mesmo com a flag do usuário false`; `RequirePlanTool barra sem o plano`; `RequirePlanTool libera mjv sem cliente`; `sob o AuthGuard não redireciona no boot`.
- `App` (roteamento): `flag do usuário false redireciona /personas/briefing e /personas/selection para /personas`; `redireciona /quali/setup, /quali/forms e /quali/research para /quali`; `/quali/:id/research abre`.
- `HomePersonasView.test.tsx`: `flag do usuário false oculta criar, apagar grupo, baixar grupo e Iniciar Pesquisa Quali`; `flag do usuário true mostra todos`.
- `PersonaExplorerModal`: `sem permissão oculta Baixar e Excluir`.
- `HomeQualiView.test.tsx`: `flag de personas false oculta criar e apagar pesquisa mesmo com a quali true`.
- `ResearchView`: `flag de personas false oculta baixar e enviar por email (desktop e mobile)`.
- Gates: `pnpm test` do web, comparado com o baseline de develop (há falhas pré-existentes conhecidas), e `tsc -b` sem erro novo.

## Traceability

| ID | Status | Commit |
|---|---|---|
| PRO-01 … PRO-05 | Verified (`App.routes.test.tsx`, `FeatureGuard.test.tsx`) | `8f8c9393` |
| PRO-06 … PRO-10, PRO-16 | Verified (`HomePersonasView.test.tsx`, `PersonaExplorerModal.test.tsx`) | `43db5b7b` |
| PRO-11 … PRO-13 | Verified (`HomeQualiView.test.tsx`, `ResearchView.test.tsx`) | `9dd27511` |
| PRO-14 | Descartado: a ação não existe | — |
| PRO-22 | Verified (`QualiFormsView.test.tsx`) | ver git log |
| PRO-21 | Verified (`App.routes.test.tsx`, `QualiFormsView.test.tsx`) | ver git log |
| PRO-20 | Verified (`QualiFormsView.test.tsx`) | ver git log |
| PRO-19 | Verified (`App.routes.test.tsx`, `QualiFormsView.test.tsx`) | ver git log |
| PRO-18 | Verified (`HomeQualiView.test.tsx`, `QualiCard.test.tsx`) | ver git log |
| PRO-17 | Verified (`HomePersonasView.test.tsx`, `PersonaListItem.test.tsx`) | ver git log |
| PRO-15 | Verified: `RequirePlanTool` em `FeatureGuard.tsx`, dentro do `AuthGuard` | `8f8c9393` |

### Notas de execução (25/09)

- O toast do redirect do wizard usa uma cópia nova, `COPY.revoked.personasReadOnly`
  ("Seu acesso a Personas Sintéticas é somente leitura"). O `revoked.personas`
  ("desativadas pelo admin") mentiria, porque a área segue aberta.
- Sem a tool, a barra de seleção de `/personas` some inteira: o único botão dela é
  "Iniciar Pesquisa Quali".
- Gates: `tsc -b` com 0 erros. `pnpm test` do web: 4525 passed e 12 failed, todas em
  `aira-squad` (`SquadSessionCard`, `ComposeView`, `PlanContent`). Nenhuma toca ou
  importa arquivo desta branch. Isoladas, sobram 2, determinísticas, em
  `SquadSessionCard` ("Ideation workshop"). As outras 10 só falham na suíte completa.
