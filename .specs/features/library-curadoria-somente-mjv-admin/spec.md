# Curadoria da Biblioteca restrita ao mjv-admin — Specification

**Escopo:** Medium (front-only, 3 arquivos de produção + 2 de teste)
**Apps:** `apps/web` apenas
**Decisões do usuário:** `context.md` (D-1 a D-4)
**Data:** 2026-09-15

---

## Problem Statement

A Biblioteca do Squads (`/canvas/library`) hoje oferece as ações de **curadoria** —
criar squad, criar perfil e enviar arquivo de conhecimento — a **qualquer usuário
autenticado**. Não há verificação de papel em nenhum dos três pontos:

| Ação | Onde está | Gate hoje |
|---|---|---|
| `Criar squad` | `LibraryView.tsx:543-554` | nenhum |
| `Criar expert` / `Criar stakeholder` / `Criar persona` | `LibraryView.tsx:521-540` | nenhum |
| `Enviar arquivo` (botão do header) | `LibraryView.tsx:607-615` | nenhum |
| `Enviar arquivo` (menu de contexto) | `KnowledgeExplorer.tsx:526-529` | nenhum |
| Arrastar-e-soltar arquivo | `KnowledgeExplorer.tsx:465` (`useFileDropZone`) | nenhum |

O acervo da Biblioteca é **da plataforma**, não do cliente: os squads e perfis vêm do
corpus curado pela MJV, e o conhecimento é material de referência compartilhado. Quem
edita esse acervo é a MJV. Deixar as ações visíveis para um `customer-admin` promete uma
capacidade que ele não deveria exercer — e, no caso do upload, ele a exerce de fato.

O repositório já tem o vocabulário para isso (`useIsMjvAdmin`, `useCanPublishWorkspace`),
só não o aplicou aqui.

## Goals

- [ ] **G1** — Em `/canvas/library/squads`, `Criar squad` só existe na árvore para
      `mjv-admin`; para os demais papéis o botão não é renderizado (D-4).
- [ ] **G2** — Em `/canvas/library/profiles`, o botão de criação some para os demais
      papéis **nas três sub-abas** — expert, stakeholder e persona (D-2, D-4).
- [ ] **G3** — Em `/canvas/library/knowledge`, **nenhuma** das três portas de upload
      funciona fora do `mjv-admin`: botão do header, item do menu de contexto e
      arrastar-e-soltar (D-3).
- [ ] **G4** — O critério é `appRole === "mjv-admin"` e mora em **um só lugar**; trocar
      o conjunto de papéis autorizados é editar uma linha (D-1).
- [ ] **G5** — Zero regressão no resto da Biblioteca: buscar, navegar a árvore, abrir
      detalhe, baixar documento, abrir sessões e editar/excluir seguem como hoje para
      todos os papéis.

## Requisitos

| ID | Requisito | Verificação |
|---|---|---|
| R1 | `useCanCurateLibrary()` retorna `true` só para `appRole === "mjv-admin"` | teste unitário do helper |
| R2 | Header de Squads: sem `Criar squad` quando `useCanCurateLibrary()` é falso | `LibraryView.test.tsx` |
| R3 | Header de Perfis: sem botão de criação nas 3 sub-abas quando falso | `LibraryView.test.tsx` |
| R4 | Header de Conhecimento: sem `Enviar arquivo`; a busca **permanece** | `LibraryView.test.tsx` |
| R5 | `KnowledgeExplorer` recebe `canUpload` e omite o item `Enviar arquivo` do menu de contexto quando falso | `KnowledgeExplorer.test.tsx` |
| R6 | Com `canUpload` falso, soltar arquivo na área não adiciona documento nem mostra o overlay "Solte os arquivos aqui" | `KnowledgeExplorer.test.tsx` |
| R7 | Com `mjv-admin`, os cinco pontos acima seguem funcionando exatamente como hoje | testes existentes + os novos no caso positivo |

## Out of Scope

| Item | Motivo |
|---|---|
| Gate no backend | O acervo de conhecimento do front é local/mock; não há rota de upload a proteger. Quando existir, o gate de servidor é obrigatório — este é de UI. Ver Riscos |
| Editar/excluir squad, perfil ou documento | D-3 limitou o pedido ao **envio**; excluir documento e editar perfil seguem como hoje |
| Criar/renomear/excluir pasta em Conhecimento | idem D-3 |
| Reusar/alterar `useCanManageSquad` | D-1: o helper libera `mjv-member` com concessão vinda de um mock; misturá-lo aqui é outro assunto. Fica como está, sem uso |
| Gate na área de construção `/canvas/squads` | outra tela, outro assunto |

## Riscos

| Risco | Mitigação |
|---|---|
| **Gate só de UI.** Esconder o botão não impede um POST forjado | O acervo hoje é do front (sem rota de escrita). Registrado aqui para que a onda de backend nasça com o gate de servidor |
| `providers/app-role.ts` é 🟡 (afeta o app todo) | A mudança é **aditiva**: uma função nova de duas linhas, no mesmo formato do vizinho `useCanPublishWorkspace`. Nenhuma assinatura existente muda |
| Mock parcial do `AuthProvider` nos testes quebra consumidores irmãos | Os testes mockam `@/providers/app-role` (módulo-folha), não o `AuthProvider` |
| `canUpload` opcional com default `true` seria fail-open | A prop é **obrigatória** em `KnowledgeExplorer`; um consumidor novo que esquecer dela não compila |

## Arquivos

| Arquivo | Fronteira | Verbo |
|---|---|---|
| `apps/web/src/providers/app-role.ts` | 🟡 | adicionar `useCanCurateLibrary()` |
| `apps/web/src/providers/app-role.test.ts` | 🟢 | cobrir os 5 papéis |
| `apps/web/src/features/aira-squad/LibraryView.tsx` | 🟢 | condicionar as 3 ações; passar `canUpload` |
| `apps/web/src/features/aira-squad/LibraryView.test.tsx` | 🟢 | casos admin × não-admin |
| `apps/web/src/features/knowledge/KnowledgeExplorer.tsx` | 🟢 | honrar `canUpload` nas 3 portas |
| `apps/web/src/features/knowledge/KnowledgeExplorer.test.tsx` | 🟢 | menu de contexto + dropzone |

## Definition of Done

- `pnpm --filter web typecheck` sem erro novo em relação à baseline
- `pnpm --filter web test` verde
- Roteiro manual de 3 papéis conferido na tela (`SUMMARY.md`)
