# Personas Sintéticas (Front-end) — Inventário de Funcionalidades

> **Natureza desta spec:** documentação do **as-is**. O objetivo aqui não é propor algo novo, e sim
> **catalogar** as funcionalidades de **personas sintéticas** que já existem no front-end (`apps/web`).
> Os critérios de aceite descrevem o **comportamento atual observado** no código, servindo de baseline
> para evolução, contratação de backend real e testes de regressão.
>
> **Escopo:** apenas **personas sintéticas**. A jornada de **pesquisa quali** (`/quali/*`) está
> explicitamente **fora de escopo** (ver tabela abaixo), mesmo quando acionada a partir das telas de personas.

## Problem Statement

As funcionalidades de **personas sintéticas** estão distribuídas por várias features de UI
(`synthetic-users`, `users`, `chat`) e hoje não há um documento único que liste o que existe, onde mora e
como se comporta. Isso dificulta planejar a integração com backend, priorizar evolução e escrever testes.
Esta spec consolida o inventário de personas.

## Goals

- [ ] Catalogar todas as telas, fluxos, ações e estados de UI de personas sintéticas
- [ ] Mapear cada funcionalidade aos arquivos/rotas que a implementam (rastreabilidade código ↔ requisito)
- [ ] Registrar o que é **mockado** vs. integrado a backend real, para guiar a contratação de API
- [ ] Servir de baseline de regressão para futuras alterações

## Out of Scope

| Item | Motivo |
| ---- | ------ |
| **Pesquisa quali** (`/quali`, `/quali/setup`, `/quali/forms`, `/quali/research`) | Domínio distinto; será documentado em spec própria |
| Backend de geração de personas (`api-personas-sinteticas-quali`) | Esta spec é do front-end; o serviço Python é apenas scaffold MVP (`/health`) |
| Pipeline RAG / embeddings | Domínio separado (`rag-pipeline-aws`) |
| Migração persona→espaço (detalhe de implementação) | Já coberta pela feature `migracao-personas-espacos` |
| Propor novas funcionalidades / redesenho | Aqui apenas documentamos o existente |
| Especificar contrato de API real | Será derivado depois, a partir deste inventário |

---

## Estado atual da integração (importante)

> **Sinalizado como verificado na exploração — confirmar antes de assumir como contrato:**
> A jornada de personas é hoje **majoritariamente mockada**. Os dados vêm de `apps/web/src/mocks/*`
> e o estado da jornada é mantido em `ReviewContext` (sessionStorage, chave `aira:review-state-v2`).
> Não há integração confirmada com `api-app`/`api-personas` para geração, listagem ou edição — o
> "processamento" é simulado (`startProcessing`). A **feature flag por tenant** (`personas_sinteticas`),
> porém, é real e controlada pelo backend de internos.

---

## Mapa de Rotas (escopo personas)

| Rota | Componente | Papel |
| ---- | ---------- | ----- |
| `/personas` | `HomePersonasView` | Listagem de grupos de personas |
| `/personas/briefing` | `ReviewAttributesView` (BriefingStep → AttributesStep) | Criação/edição de grupo |
| `/personas/selection` | `UsersView` | Revisão/customização das personas geradas |
| `/chat` | `ChatView` | Chat que pode referenciar personas como contexto |

**Redirects legados (personas):** `/home-personas`→`/personas`, `/briefing`→`/personas/briefing`,
`/personas/selecao`→`/personas/selection`.

---

## User Stories

### P1: Listar grupos de personas ⭐ MVP

**User Story:** Como usuário, quero ver meus grupos de personas sintéticas em grade ou lista, para
localizar e abrir um grupo.

**Onde:** `features/synthetic-users/HomePersonasView.tsx`, `SyntheticUsersGrid.tsx`, `PersonaCard.tsx`,
`PersonaListItem.tsx`, `SyntheticUsersEmptyState.tsx`. Dados: `mocks/persona-groups-mock-data.ts`.

**Acceptance Criteria:**
1. WHEN o usuário acessa `/personas` THEN o sistema SHALL exibir os grupos em grid (default) com avatar group, nome, badge de cliente, contagem de amostras e data relativa
2. WHEN o usuário alterna o view mode THEN o sistema SHALL renderizar a lista (`PersonaListItem`) preservando as mesmas ações
3. WHEN o usuário digita na busca THEN o sistema SHALL filtrar por nome e descrição do grupo
4. WHEN não há grupos THEN o sistema SHALL exibir `SyntheticUsersEmptyState` ("Nenhum radar gerado ainda")
5. WHEN os cards de um mesmo disparo compartilham `generated_at` THEN o sistema SHALL agrupá-los sob um `RunGroupHeader`

**Independent Test:** Abrir `/personas`, alternar grid/lista, buscar por termo e verificar filtragem.

---

### P1: Criar novo grupo de personas (wizard briefing) ⭐ MVP

**User Story:** Como usuário, quero preencher um briefing e atributos para gerar um novo grupo de personas.

**Onde:** `features/synthetic-users/.../ReviewAttributesView` (BriefingStep + AttributesStep);
estado em `providers/ReviewContext.tsx`.

**Acceptance Criteria:**
1. WHEN o usuário clica "Criar novo" em `/personas` THEN o sistema SHALL navegar para `/personas/briefing`
2. WHEN no BriefingStep THEN o sistema SHALL capturar nome, perfil/descrição, nº de participantes, tags e audience (b2c/b2b)
3. WHEN a descrição excede 2000 caracteres THEN o sistema SHALL impedir/avisar (token-counter)
4. WHEN o usuário avança THEN o sistema SHALL exibir AttributesStep para selecionar/customizar atributos
5. WHEN o usuário clica "Gerar" THEN o sistema SHALL disparar `startProcessing("personas")` e navegar para `/personas/selection`

**Independent Test:** Percorrer o wizard a partir de "Criar novo" até o estado de processamento.

---

### P1: Visualizar e customizar personas geradas ⭐ MVP

**User Story:** Como usuário, quero revisar as personas geradas e realocá-las entre grupos.

**Onde:** `features/users/UsersView` (`/personas/selection`); estado em `ReviewContext` (`groups[].personaIds`).

**Acceptance Criteria:**
1. WHEN o usuário acessa `/personas/selection` THEN o sistema SHALL exibir as personas geradas do `ReviewContext`
2. WHEN o usuário arrasta uma persona entre grupos THEN o sistema SHALL atualizar `personaIds` do grupo de destino
3. WHEN o usuário confirma a seleção THEN o sistema SHALL retornar para `/personas` com os grupos atualizados

**Independent Test:** Navegar à seleção após gerar e mover uma persona via drag-and-drop.

---

### P1: Explorar persona em detalhe ⭐ MVP

**User Story:** Como usuário, quero abrir uma persona e ver seu perfil completo.

**Onde:** `features/synthetic-users/.../PersonaExplorerModal.tsx`, `PersonaProfileSections`, `PersonaMiniCard`.
Tipos: `features/users/types.ts` (`PersonaProfile`).

**Acceptance Criteria:**
1. WHEN o usuário clica em um card/item de persona THEN o sistema SHALL abrir o `PersonaExplorerModal` com sidebar de personas + painel de perfil
2. WHEN o perfil é exibido THEN o sistema SHALL mostrar avatar, nome, profissão, idade, cidade, frase-axioma, badges e resumo
3. WHEN o perfil é exibido THEN o sistema SHALL renderizar as seções em acordeão: Demografia, Narrativa, Personalidade (OCEAN), Axiomas e Conhecimento
4. WHEN o usuário seleciona outra persona na sidebar THEN o sistema SHALL trocar o perfil exibido
5. WHEN a sidebar está colapsada THEN o sistema SHALL ocultar labels mantendo avatares

**Independent Test:** Abrir o modal e navegar entre personas pela sidebar.

---

### P2: Editar persona (global e por seção)

**User Story:** Como usuário, quero editar dados de uma persona, no todo ou por seção.

**Onde:** `hooks/use-persona-editing.ts`, `PersonaEditModal`, `PersonaSectionEditModal`.

**Acceptance Criteria:**
1. WHEN o usuário aciona editar THEN o sistema SHALL abrir `PersonaEditModal` com cópia local dos dados
2. WHEN o usuário edita uma seção específica THEN o sistema SHALL abrir `PersonaSectionEditModal` com os campos daquela seção (suporta dot-notation aninhado)
3. WHEN o usuário salva THEN o sistema SHALL atualizar o estado local e exibir toast de sucesso
4. WHEN o usuário apaga uma seção THEN o sistema SHALL limpar os campos daquela seção (sem remover a estrutura)

**Independent Test:** Editar e salvar a seção Demografia de uma persona, verificando o toast.

---

### P2: Apagar persona, grupo e disparo

**User Story:** Como usuário, quero remover personas, grupos inteiros ou um disparo de geração.

**Onde:** `PersonaCard.tsx`, `PersonaListItem.tsx`, `SyntheticUsersGrid.tsx` (RunGroupHeader), `use-persona-editing.ts`.

**Acceptance Criteria:**
1. WHEN o usuário aciona apagar um grupo THEN o sistema SHALL pedir confirmação (ResponsiveAlertDialog) antes de remover
2. WHEN o usuário apaga um disparo THEN o sistema SHALL confirmar exibindo a contagem de cards afetados
3. WHEN o usuário confirma a remoção de persona THEN o sistema SHALL remover do estado e exibir toast

**Independent Test:** Apagar um grupo e validar o diálogo de confirmação.

---

### P2: Exportar persona em PDF

**User Story:** Como usuário, quero baixar o perfil de uma persona em PDF.

**Onde:** botão de download no `PersonaExplorerModal`; util `lib/export-*`.

**Acceptance Criteria:**
1. WHEN o usuário clica no botão de download no explorador THEN o sistema SHALL gerar e baixar o PDF da persona (`exportPDF(user)`)

**Independent Test:** Abrir uma persona e clicar em download, verificando o arquivo gerado.

---

### P2: Selecionar grupos de personas (multi-seleção)

**User Story:** Como usuário, quero selecionar múltiplos grupos de personas na listagem.

**Onde:** `HomePersonasView` (checkbox por card + `SelectionToolbar`).

> Nota: o CTA "Iniciar Pesquisa Quali" exposto nessa toolbar é o **ponto de entrada** para a jornada quali,
> que está **fora de escopo** desta spec. Aqui documentamos apenas o mecanismo de seleção em si.

**Acceptance Criteria:**
1. WHEN o usuário marca checkboxes de grupos THEN o sistema SHALL exibir a `SelectionToolbar` com a contagem de selecionados
2. WHEN o usuário limpa a seleção THEN o sistema SHALL ocultar a toolbar

**Independent Test:** Marcar e desmarcar grupos e verificar a toolbar aparecendo/sumindo com a contagem.

---

### P3: Chat referenciando personas

**User Story:** Como usuário, quero conversar usando personas como contexto.

**Onde:** `features/chat/ChatView.tsx`, PromptBar com artifact picker; persistência em `localStorage` (`aira_chat_messages`).

**Acceptance Criteria:**
1. WHEN o usuário usa o artifact picker THEN o sistema SHALL permitir anexar personas ao contexto do chat
2. WHEN o usuário envia uma mensagem THEN o sistema SHALL simular streaming de resposta (mock)

**Independent Test:** Anexar uma persona no chat e enviar uma mensagem.

---

### P3: Feature flag por tenant para personas

**User Story:** Como tenant, quero que personas sejam habilitáveis por configuração.

**Onde:** `useTenantToolEnabled("personas_sinteticas")`.

**Acceptance Criteria:**
1. WHEN a flag `personas_sinteticas` está desabilitada THEN o sistema SHALL desabilitar "Criar novo" em `/personas` com tooltip de motivo

**Independent Test:** Desabilitar a flag no tenant e verificar o CTA desabilitado.

---

## Edge Cases

- WHEN a busca não retorna resultados THEN o sistema SHALL exibir "Nenhum resultado encontrado" + "Limpar filtros"
- WHEN não há persona selecionada no explorador THEN o sistema SHALL exibir estado vazio ("Selecione uma persona")
- WHEN um grupo não tem `persona_ids`/`sample_count` THEN o sistema SHALL derivar contagem por hash estável (3–15)
- WHEN o usuário recarrega a página no meio da jornada THEN o sistema SHALL recuperar o estado do `ReviewContext` (sessionStorage)
- WHEN a descrição excede 2000 chars THEN o sistema SHALL impedir o avanço (token-counter)

---

## Modelo de dados (referência, escopo personas)

| Tipo | Arquivo | Papel |
| ---- | ------- | ----- |
| `PersonaGroup` | `features/synthetic-users/types.ts` | Grupo: label, descrição, participantes, persona_ids, briefing, attributes, tags |
| `PersonaProfile` | `features/users/types.ts` | Persona detalhada: demografia, narrativa, OCEAN, axiomas, conhecimento, b2b |
| `ReviewState` / `ReviewGroup` | `providers/ReviewContext.tsx` | Estado global da jornada (sessionStorage `aira:review-state-v2`) — campos de personas |

---

## Requirement Traceability

| Requirement ID | Story | Rota / Arquivo principal | Integração | Status |
| -------------- | ----- | ------------------------ | ---------- | ------ |
| PERS-01 | Listar grupos de personas | `/personas` · HomePersonasView | Mock | As-is |
| PERS-02 | Criar grupo (wizard briefing) | `/personas/briefing` · ReviewAttributesView | Mock + sessionStorage | As-is |
| PERS-03 | Visualizar/customizar geradas | `/personas/selection` · UsersView | Mock | As-is |
| PERS-04 | Explorar persona em detalhe | PersonaExplorerModal | Mock | As-is |
| PERS-05 | Editar persona (global/seção) | use-persona-editing.ts | Estado local | As-is |
| PERS-06 | Apagar persona/grupo/disparo | SyntheticUsersGrid + cards | Estado local | As-is |
| PERS-07 | Exportar persona em PDF | PersonaExplorerModal · lib/export | Client-side | As-is |
| PERS-08 | Multi-seleção de grupos | HomePersonasView · SelectionToolbar | Mock | As-is |
| PERS-09 | Feature flag personas | useTenantToolEnabled | **Backend real** | As-is |
| CHAT-01 | Chat referenciando personas | `/chat` · ChatView | Mock | As-is |

**Cobertura:** 10 requisitos catalogados. Status "As-is" = comportamento atual documentado (não é trabalho pendente).

---

## Success Criteria

- [ ] Cada funcionalidade de personas do front-end aparece no inventário com rota e arquivo
- [ ] É possível distinguir, por requisito, o que é mock vs. integração real
- [ ] O documento permite derivar o contrato de backend a ser construído sem reler todo o código
- [ ] Serve de checklist de regressão ao alterar a jornada de personas
