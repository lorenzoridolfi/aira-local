# Tool fora do plano some da tela do cliente — Specification

> ⚠️ **Superada por `ferramentas-so-no-tenant` (30/09/2026):** o plano não tem mais ferramentas; menu e área seguem o `tools_enabled` do tenant; sem cascata.

**Escopo:** Medium (4 arquivos de `apps/web` + doc; nenhuma mudança de backend)
**Apps:** `apps/web`
**Design:** inline — o recorte já existia na matriz do membro; aqui ele é extraído e reusado
**Data:** 2026-09-22
**Origem:** pedido de 22/09/2026 — *"quando a feature flag do plano estiver como false, sistema
deve ocultar a feature flag de tenants associados ao plano."*
**Irmãs:** `propagacao-da-flag-do-plano` (o dado) · `sanitizacao-flags-pelo-plano` (o backfill)

---

## Problem Statement

O plano é teto de escrita desde 21/09 e de leitura desde a segunda leva do mesmo dia. Mas o
drill-in MJV→cliente (`TenantToolsPanel`) continuava oferecendo **as três** tools, incluindo as
que o plano do cliente não cobre. Ligar uma delas é recusado pelo backend com
`TOOL_NOT_IN_PLAN` — o toggle voltava sozinho, sem que a tela explicasse por quê.

A matriz de permissões do **membro** (`FeatureToggleMatrix`) já fazia o recorte certo desde
21/09 (regra 8). O painel de tools do **cliente**, no mesmo drill-in, ficou para trás.

## Decisões

| ID | Decisão | Consequência |
|---|---|---|
| **D-1** | O painel de tools do cliente lista **só** as tools do plano, com as mesmas três leituras da matriz: objeto → filtra; `null` (sem plano) → lista todas; `undefined` (plano desconhecido) → esconde a grade. | Um recorte só, e não dois que divergem na primeira mudança. A função vira `toolsDoPlano` em `features/tenants/tools-meta.tsx` e a matriz passa a consumi-la. |
| **D-2** | Esconder o controle **não basta**: o patch também é capado pelo teto (`aplicarTetoDoPlano`), e só na direção de desligar. | O `PATCH` de `tools_enabled` leva as três chaves. Num cliente que divergiu do plano, a tool proibida iria como `true` e o backend recusaria a requisição inteira — travando o toggle do vizinho, que não tem nada com isso. |
| **D-3** | O drill-in do time **interno** da MJV recebe `null`, não `undefined`. | Lá não há cliente nem plano — logo não há teto, e as três tools aparecem. Com `undefined` a grade sumiria inteira para os internos, que é o único lugar onde o overview nunca é buscado. |

## Goals

- [x] **G1** — Tool que o plano não cobre não aparece no painel de tools do cliente.
- [x] **G2** — Cliente **sem plano** segue com as três: sem plano é sem teto, não teto zero.
- [x] **G3** — Plano que não cobre tool nenhuma troca a grade pela linha que diz o motivo,
      nomeando o plano quando ele é conhecido.
- [x] **G4** — Nenhum `PATCH` sai com tool fora do plano ligada, nem quando o cliente está
      divergente.
- [x] **G5** — O recorte é **uma** função, consumida pelos dois painéis.
- [x] **G6** — `feature-flags-tools.md` regra 8 passa a valer para os dois painéis.

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| **UI1** | `planTools` objeto → lista só as tools marcadas. | `TenantToolsPanel.test.tsx` |
| **UI2** | `planTools = null` → lista as três (sem teto). | os 6 casos pré-existentes, agora explícitos |
| **UI3** | `planTools = undefined` → nenhuma tool **e** nenhuma mensagem: não se afirma o que não se sabe. | `TenantToolsPanel.test.tsx` |
| **UI4** | Plano sem tool nenhuma → mensagem com o nome do plano; sem nome, a frase genérica. | `TenantToolsPanel.test.tsx` |
| **PW1** | O patch grava `false` na tool fora do plano, mesmo que o cliente a tenha `true`. | `TenantToolsPanel.test.tsx` |
| **PW2** | O teto **só desliga**: tool coberta pelo plano mantém o valor do cliente, e religar segue permitido. | `TenantToolsPanel.test.tsx` |
| **RE1** | `FeatureToggleMatrix` produz a mesma lista de antes, agora por `toolsDoPlano`. | `FeatureToggleMatrix.test.tsx` (33 passed, sem alteração) |

## Fora de escopo

- **Backend.** O `GET /admin/customers/:id/overview` já devolve as tools do plano resolvidas
  (`toPlanFeatureFlagsDto(resolvePlanTools(...))`) — não foi preciso tocar em nada.
- **`TenantAssignmentsPanel`** (drill-in do time interno). Lá os toggles são informativos e
  somente leitura, e tool desligada já aparece `disabled`. Recortá-la pelo plano exigiria
  levar o plano de cada cliente atribuído para dentro daquela tela — outro assunto.
- **O flash durante o carregamento.** Enquanto o overview não chega, a grade não aparece e
  depois surge. É o mesmo comportamento que a matriz do membro tem desde 21/09; unificar isso
  num esqueleto vale para as duas telas juntas, não para uma.
