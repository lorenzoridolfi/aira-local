# Edição da Pesquisa Quali pela tool de PESQUISA do usuário — Specification

**Escopo:** Medium (design inline, tasks implícitas). Pedido do usuário em 01/10/2026.

## Problema

Em `/quali` o modo de edição (criar, apagar, iniciar, editar questionário, baixar/enviar
resultado) hoje é `pesquisa_quali && personas_sinteticas` — ambas flags do **usuário**
(toggle "Permissão de edição" em /settings). Com isso, desligar a edição de **Personas**
de um usuário deixa a Pesquisa Quali dele somente leitura, mesmo com a edição de
**Pesquisa** ligada.

A amarra existe em três camadas:

| Camada | Onde | Hoje |
|---|---|---|
| Sessão (api-app) | `resolve-user-feature-flags.ts` → `fixarQuali` | `pesquisa_quali` só sai `true` com `personas_sinteticas !== false` |
| Rotas (web) | `App.tsx` | `/quali/setup` e `/quali/research` sob `RequireFeature personas_sinteticas` **e** `pesquisa_quali` |
| Telas (web) | `HomeQualiView`, `QualiFormsView`, `ResearchView` | `quali && podeEditarPersonas` |

A justificativa da amarra no backend ("o front ainda agrega `pesquisa_quali` a Personas
por OR") não vale mais: sessão e matriz usam `legacyNamesForSession`, que exclui
`pesquisa_quali` do OR (api-app `toEffectiveFeatureFlags` idem). Desacoplar não
ressuscita Personas.

## Requisitos

| ID | Requisito |
|---|---|
| **QED-01** | Na sessão, `featureFlags.pesquisa_quali` é a flag de pesquisa do próprio usuário (ou, sem flag individual, a Quali do cliente), **sem** depender de `personas_sinteticas`. `fixarQuali` deixa de fazer `personas && quali`. |
| **QED-02** | `/quali/setup` e `/quali/research` ficam só sob `RequireFeature pesquisa_quali` (sai o `RequireFeature personas_sinteticas`). |
| **QED-03** | `HomeQualiView`: criar pesquisa, apagar pesquisa e seleção (checkbox/barra) seguem só `pesquisa_quali`. |
| **QED-04** | `QualiFormsView`: "Iniciar pesquisa", edição do questionário e checkbox de participantes seguem só `pesquisa_quali`. |
| **QED-05** | `ResearchView`: "Baixar" / "Enviar por email" seguem só `pesquisa_quali`. |
| **QED-06** | Atalhos da Quali que **criam personas** — "Criar novo" do `PersonasStep` (→ `/personas/briefing`) e o CTA "Adicionar em Personas" do vazio em `QualiFormsView` (→ `/personas/selection`) — aparecem só com `pesquisa_quali && personas_sinteticas`. Sem Personas, a rota de destino redirecionaria com toast; escondê-los evita o beco. |
| **QED-07** | Fora de escopo: `/personas` (`HomePersonasView`) mantém "Iniciar Pesquisa Quali" e seleção com `personas && quali` — é a tela de Personas. |

## Critérios de aceite

- WHEN usuário tem `personas_sinteticas: false` e `pesquisa_quali: true` THEN em `/quali` vê "Criar novo", apagar e seleção; `/quali/setup` abre; o questionário edita e inicia; o resultado mostra Baixar/Enviar. Os atalhos de criar persona (QED-06) ficam ocultos.
- WHEN `pesquisa_quali: false` (Personas ligada ou não) THEN `/quali` em modo leitura, como hoje.
- WHEN usuário tem `personas_sinteticas: false` THEN a sessão devolve `pesquisa_quali` igual à flag dele (não força `false`).

## Testes

- api-app `resolve-user-feature-flags.spec.ts`: o caso "Personas desligada força Quali false" passa a esperar a Quali crua.
- web: `App.routes.test.tsx`, `HomeQualiView.test.tsx`, `QualiFormsView.test.tsx`, `ResearchView.test.tsx` — trocar os casos "personas false oculta X mesmo com quali true" por "personas false + quali true mostra X"; teste novo de QED-06.

## Supera

`personas-somente-leitura-tool-do-usuario`: PRO-04 (parte de `/quali`), PRO-11..13, PRO-18, PRO-21 (regra `quali && personas`) e a nota "na sessão a Quali só sai `true` com Personas ligada".

## Deploy

api-app → web (sem mudança de contrato; só o valor de `pesquisa_quali` na sessão).

## Rastreabilidade

| ID | Status | Prova |
|---|---|---|
| QED-01 | Verified | api-app `resolve-user-feature-flags.spec.ts` |
| QED-02 | Verified | `App.routes.test.tsx` |
| QED-03 | Verified | `HomeQualiView.test.tsx` |
| QED-04 | Verified | `QualiFormsView.test.tsx` |
| QED-05 | Verified | `ResearchView.test.tsx` |
| QED-06 | Verified | `QualiResearchView.test.tsx` (Criar novo do passo de personas), `QualiFormsView.test.tsx` (CTA do vazio); o "Criar personas" do vazio do `PersonasStep` segue o mesmo `podeCriarPersonas` |
