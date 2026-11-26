# Spec — Editar e apagar (soft-delete) pesquisas quali na listagem

**Feature slug:** `quali-entrevistas-editar-apagar`
**Escopo:** Large (frontend `apps/web` + backend FastAPI `api-personas-sinteticas-quali`: nova coluna + migration + conversão de DELETE para soft-delete + novo endpoint de update + GET detalhe)
**App(s):** `apps/web` (React 19 SPA) · `apps/api-personas-sinteticas-quali` (FastAPI/Python/SQLAlchemy)
**Status:** Implementado (T1–T11) — gate verde; pendente UAT manual no app

> No domínio do produto, **"pesquisa quali" (frontend) ≡ "entrevista" (backend)**. Esta spec usa
> "pesquisa" na UX e "entrevista" no backend.

## Problem Statement

Na página **Pesquisas Quali** (`HomeQualiView`, lista alimentada por `GET /personas/entrevistas`), cada
card de pesquisa tem um menu de ações (ícone ⋮ no canto superior direito no grid; ícones ao hover na
lista) com **Editar** e **Apagar**. **Nenhuma das duas ações toca o backend:**

- **Apagar** termina no stub `handleDeleteQuali` (`SyntheticUsersGrid.tsx:280-283`), que só exibe
  `toast.info("Excluir pesquisa ainda não está disponível.")`. Além disso, no **grid** (`QualiCard`) o
  "Apagar" dispara `onDelete` **sem modal de confirmação**; só a **lista** (`QualiListItem`) tem um
  `ResponsiveAlertDialog`, e seu texto diz "Esta ação é permanente e não pode ser desfeita" — incoerente
  com o soft-delete desejado.
- **Editar** navega para `/quali/setup` hidratando o `ReviewContext` a partir de **dados mock**
  (`MOCK_PERSONA_GROUPS` / `RESEARCH_BY_CLUSTER` em `QualiCard.tsx`), não da entrevista real; na lista,
  `onEdit` é `toast.info("Editar ainda não está disponível.")`.

No backend, o `DELETE /entrevistas/{id}` existe mas faz **hard-delete** (remoção física via
`db.deletar_entrevista`), e **não existe endpoint de update** (PATCH/PUT) nem campo de soft-delete no
modelo `Entrevista`.

Queremos que **Editar** e **Apagar** funcionem de ponta a ponta: apagar deve ser **soft-delete** com modal
de confirmação e a listagem deve ignorar registros apagados; editar deve **reabrir o setup com os dados
reais** da pesquisa e salvar as alterações no backend.

## Goals

- [ ] Apagar uma pesquisa faz **soft-delete** no backend (marca como apagada, sem remoção física) após
      **modal de confirmação**, tanto no grid quanto na lista.
- [ ] A listagem (`GET /entrevistas`) e os acessos por id passam a **ignorar** pesquisas com soft-delete
      ativo; a UI atualiza a lista após apagar (a pesquisa some).
- [ ] Editar uma pesquisa **carrega os dados reais** da entrevista (nome, roteiro, grupo) no wizard
      `/quali/setup` e **salva** as alterações no backend via novo endpoint de update.
- [ ] As duas ações respeitam o isolamento multi-tenant já existente (`tenant_id` resolvido por
      `get_resolved_tenant_id`; header `x-customer-id` para MJV).

## Decisões (gray areas resolvidas com o usuário)

- **Escopo do "Editar"** → **reabrir o setup com dados reais**: carregar a entrevista real (nome, roteiro,
  grupo) no wizard `/quali/setup` para o usuário editar e salvar (update completo). Requer **GET detalhe**
  da entrevista + **endpoint de update** (PUT/PATCH). (Substitui a hidratação por mock atual.)
- **Soft-delete UX** → **só ocultar da lista**: o registro é marcado como apagado no banco e nunca mais
  aparece na UI. **Sem lixeira/restaurar** nesta entrega.
- **Onde fica o backend** → FastAPI `api-personas-sinteticas-quali`, exposto via gateway sob `/personas/...`.
- **Padrão de soft-delete** → seguir o padrão já usado no `api-app` (timestamp de exclusão + filtro
  `IS NULL` nas leituras), adaptado às convenções deste serviço Python (coluna `deletado_em` no estilo de
  `criado_em`). Nome final da coluna definido no Design.

## Out of Scope

| Item | Razão |
| ---- | ----- |
| Lixeira / restaurar pesquisas apagadas | Decisão: só ocultar |
| Exclusão em massa (multi-seleção) de pesquisas | Não solicitado; a multi-seleção atual é só para "enviar a um espaço" |
| Editar/soft-delete de **grupos de personas** (`/personas/grupos`) | A feature é sobre pesquisas quali (entrevistas), não sobre os grupos de personas |
| Hard-delete / purga de soft-deleted (job de limpeza) | Pode virar feature futura; não nesta entrega |
| Auditoria/log de quem apagou ou editou (além de gravar `user_id`) | Não solicitado |
| Regenerar questionário por IA durante a edição | Reusa o roteiro existente; geração já é coberta por `quali-criar-questionario-ia` |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-QEA-001 | Apagar uma pesquisa é **soft-delete**: marca a entrevista como apagada (timestamp de exclusão) sem removê-la fisicamente do banco. |
| RN-QEA-002 | A listagem de pesquisas e qualquer acesso por id **ignoram** entrevistas com soft-delete ativo (tratadas como inexistentes → ausentes na lista / `404` no detalhe). |
| RN-QEA-003 | Apagar só é efetivado **após confirmação** explícita do usuário em modal; cancelar não altera nada. |
| RN-QEA-004 | O soft-delete e o update respeitam o `tenant_id` resolvido: um usuário só apaga/edita entrevistas do próprio tenant (MJV via `x-customer-id` validado). |
| RN-QEA-005 | Editar carrega no wizard os dados **reais e atuais** da entrevista (não mock) e persiste as alterações; uma entrevista apagada não pode ser editada. |
| RN-QEA-006 | Soft-delete é **idempotente**: apagar uma entrevista já apagada não é erro e não altera o timestamp original (ou retorna sucesso/no-op). |

---

## User Stories

### P1: Apagar pesquisa com confirmação e soft-delete ⭐ MVP

**User Story:** Como pesquisador, ao clicar em "Apagar" no menu de uma pesquisa quali, quero confirmar a
ação em um modal e que a pesquisa seja removida da minha lista (soft-delete), para limpar pesquisas que não
quero mais ver sem perder o dado fisicamente.

**Why P1:** É o núcleo do pedido — hoje apagar não faz nada (stub) e o grid nem confirma antes.

**Acceptance Criteria:**

1. WHEN o usuário seleciona "Apagar" no menu de uma pesquisa (grid **ou** lista) THEN o sistema SHALL
   exibir um **modal de confirmação** (`ResponsiveAlertDialog`) com o nome da pesquisa e ações
   "Cancelar" / "Apagar".
2. WHEN o usuário confirma a exclusão THEN o sistema SHALL chamar `DELETE /personas/entrevistas/{id}`
   (com `x-customer-id` quando aplicável) e o backend SHALL fazer **soft-delete** (gravar timestamp de
   exclusão), **não** remoção física.
3. WHEN o soft-delete conclui com sucesso THEN o sistema SHALL **remover o card da lista** (refetch ou
   atualização local) e exibir toast de sucesso.
4. WHEN o usuário cancela o modal THEN o sistema SHALL fechar o modal e **não** chamar a API (RN-QEA-003).
5. WHEN a lista é (re)carregada via `GET /entrevistas` THEN o backend SHALL **excluir** da resposta as
   entrevistas com soft-delete ativo (RN-QEA-002).

**Independent Test:** Em `/personas` (aba Quali), apagar uma pesquisa → ver modal → confirmar → o card some
da lista, toast de sucesso, e ao recarregar a página a pesquisa continua ausente; verificar no banco que o
registro existe com o timestamp de exclusão preenchido (não foi removido).

---

### P1: Editar pesquisa reabrindo o setup com dados reais ⭐ MVP

**User Story:** Como pesquisador, ao clicar em "Editar" no menu de uma pesquisa, quero abrir o wizard de
setup já preenchido com os **dados reais** daquela pesquisa (nome, roteiro, grupo) e salvar minhas
alterações, para corrigir/ajustar uma pesquisa já criada sem recriá-la do zero.

**Why P1:** É a segunda metade do pedido — hoje editar usa mock ou avisa "indisponível".

**Acceptance Criteria:**

1. WHEN o usuário seleciona "Editar" no menu de uma pesquisa THEN o sistema SHALL carregar os dados reais
   da entrevista via **GET detalhe** (`GET /personas/entrevistas/{id}`) e hidratar o `ReviewContext` com
   eles (nome, roteiro/questionário, grupo) — **sem** usar `MOCK_PERSONA_GROUPS`/`RESEARCH_BY_CLUSTER`.
2. WHEN os dados carregam THEN o sistema SHALL navegar para `/quali/setup` em **modo de edição**, com os
   campos pré-preenchidos a partir do estado real.
3. WHEN o usuário salva as alterações THEN o sistema SHALL chamar o **endpoint de update**
   (`PUT`/`PATCH /personas/entrevistas/{id}`) persistindo os campos editáveis (no mínimo `nome` e
   `roteiro`), e o backend SHALL atualizar a entrevista respeitando o `tenant_id` (RN-QEA-004).
4. WHEN o update conclui THEN o sistema SHALL refletir o novo nome na listagem (refetch/atualização) e
   exibir toast de sucesso.
5. WHEN a entrevista alvo está com soft-delete ativo THEN o GET detalhe SHALL retornar `404` e a edição
   SHALL ser bloqueada (RN-QEA-005).

**Independent Test:** Em `/personas` (aba Quali), editar uma pesquisa existente → o wizard `/quali/setup`
abre com nome/roteiro/grupo reais → alterar o nome → salvar → o card na lista mostra o novo nome e o banco
reflete a alteração.

---

### P2: Feedback de carregamento e erro nas duas ações

**User Story:** Como pesquisador, quero ver estados de carregando/erro ao apagar ou editar, para entender o
que está acontecendo e poder tentar de novo.

**Why P2:** Sem isso a UI "trava" silenciosamente; importante mas não bloqueia o MVP.

**Acceptance Criteria:**

1. WHILE o soft-delete está em andamento THEN o botão "Apagar" do modal SHALL exibir loading e ficar
   desabilitado (sem chamadas duplicadas) — comportamento já presente em `QualiListItem` a ser preservado
   e replicado no grid.
2. WHEN o soft-delete falha (rede/`4xx`/`5xx`) THEN o sistema SHALL exibir toast de erro e **manter** o
   card na lista; o modal permanece/reabre para nova tentativa.
3. WHILE os dados de edição carregam (GET detalhe) THEN o sistema SHALL indicar carregamento e só navegar
   para `/quali/setup` quando os dados estiverem prontos (evitar wizard vazio).
4. WHEN o GET detalhe ou o update falham THEN o sistema SHALL exibir toast de erro e **não** prosseguir
   (não navegar / não fechar como sucesso).

**Independent Test:** (a) forçar `DELETE` 500 → toast de erro, card permanece; (b) forçar `GET detalhe` 500
→ toast de erro, sem navegar; (c) forçar `PUT` 500 → toast de erro, permanece no wizard.

---

## Edge Cases

- WHEN o usuário apaga a última pesquisa da lista THEN a UI SHALL exibir o empty state
  (`SyntheticUsersEmptyState`) corretamente após o refetch.
- WHEN duas abas/clientes apagam a mesma pesquisa THEN o segundo soft-delete SHALL ser no-op idempotente
  (RN-QEA-006), sem erro 500.
- WHEN um usuário tenta apagar/editar uma entrevista de outro tenant THEN o backend SHALL negar
  (`403`/`404`) conforme a resolução de tenant (RN-QEA-004).
- WHEN o token de auth ainda não chegou THEN as ações SHALL ficar inertes/aguardando (sem disparar chamada
  sem token), coerente com o restante do app.
- WHEN a entrevista não tem associação de grupo registrada no backend THEN a hidratação do wizard SHALL
  degradar graciosamente (carregar nome+roteiro e tratar o grupo ausente) — **ver RISK-1**.

---

## Riscos / Pontos a validar no Design/Execute

- **RISK-1 (associação entrevista ↔ grupo para o "Editar"):** o `EntrevistaDTO` atual (`id, nome, status,
  criado_em, total_personas, processadas`) **não** expõe o grupo/cluster nem o roteiro. Reabrir o setup
  com dados reais exige um **GET detalhe** que devolva ao menos `nome`, `roteiro` e a referência de grupo.
  Validar no Design se o modelo `Entrevista` (que tem `roteiro` e `user_id`/`tenant_id`, mas sem
  `grupo_id` explícito) consegue prover o grupo, ou se a hidratação do grupo precisa de outra fonte.
- **RISK-2 (onde fica o handler de delete no frontend):** hoje o soft-delete precisa disparar refetch da
  lista, que vive em `HomeQualiView` (`loadResearches`), mas o handler está no stub interno
  `SyntheticUsersGrid.handleDeleteQuali`. Definir no Design se o delete real é elevado para `HomeQualiView`
  (via prop) ou encapsulado no grid com callback de invalidação.
- **RISK-3 (outras leituras por id):** além de `listar_entrevistas`, há acessos por id (detalhe/progresso/
  resultados). Decidir no Design quais devem passar a filtrar soft-deleted (provável: todos tratam apagada
  como `404`).
- **RISK-4 (semântica de editar pesquisa já processada):** uma entrevista com `status` concluído tem
  resultados; o Design deve definir se editar o roteiro de uma pesquisa já processada é permitido ou
  restrito por `status`.

---

## Requirement Traceability

| Requirement ID | Story | Componente / Camada | Tasks | Status |
| -------------- | ----- | ------------------- | ----- | ------ |
| QEA-01 | P1-del.1: modal de confirmação (grid + lista) | `QualiCard`/`QualiListItem` (`apps/web`) | T10 | ✅ Verified |
| QEA-02 | P1-del.2: `DELETE` → soft-delete no backend | `routes/entrevistas.py` + `services/entrevista.py` + `db.py` | T3,T5,T6 | ✅ Verified |
| QEA-03 | P1-del.2: coluna de soft-delete + migration Alembic | `models.py` + migration `f6a7b8c9d0e1` | T1 | ✅ Verified |
| QEA-04 | P1-del.3/5 + RN-002: listagem/leituras ignoram soft-deleted | `db.listar_entrevistas` (+ leituras por id) | T1,T2 | ✅ Verified |
| QEA-05 | P1-del.3: refetch/atualização da lista após apagar | `HomeQualiView`/`SyntheticUsersGrid` | T9 | ✅ Verified |
| QEA-06 | P1-del + service FE: cliente `deleteEntrevista` | `entrevistas-api.ts` | T7,T9 | ✅ Verified |
| QEA-07 | P1-edit.1: `GET /entrevistas/{id}` detalhe (nome/roteiro/grupo) | `routes/entrevistas.py` + service/db | T4,T5,T6 | ✅ Verified |
| QEA-08 | P1-edit.1/2: hidratar `ReviewContext` com dados reais + navegar | `QualiCard`/`SyntheticUsersGrid` + `entrevistas-api.ts` | T7,T9,T10 | ✅ Verified |
| QEA-09 | P1-edit.3: endpoint de update (`PUT`/`PATCH`) | `routes/entrevistas.py` + service/db | T4,T5,T6 | ✅ Verified |
| QEA-10 | P1-edit.3/4: cliente `updateEntrevista` + salvar no wizard | `entrevistas-api.ts` + `QualiResearchView` (setup) | T7,T11 | ✅ Verified |
| QEA-11 | P2: estados de loading/erro (delete e edição) | FE (modal/wizard/toasts) | T9,T10,T11 | ✅ Verified |
| QEA-12 | RN-004: isolamento multi-tenant em delete/update/detalhe | `auth_dependency`/service backend | T3,T4,T5,T6 | ✅ Verified |

**ID format:** `QEA-NN`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 12 requisitos, 0 mapeados a tasks (preenchido em tasks.md)

---

## Reuso (já existe — não recriar)

- **Listagem e mapeamento:** `fetchEntrevistas` / `entrevistaToQualiCard` — `entrevistas-api.ts`.
- **Modal de confirmação:** `ResponsiveAlertDialog` e subcomponentes — `components/shared/responsive-modal.tsx`
  (já usado em `QualiListItem.tsx:405-424`).
- **Mutations no front:** hook `useMutation` — `apps/web/src/hooks/use-mutation.ts` (toast automático de
  sucesso/erro), conforme exemplo `use-criar-questionario.ts`.
- **Cliente HTTP:** `apiFetch` — `lib/api.ts` (trata `204`/erros; passa `token` e headers).
- **Wizard de setup quali:** `QualiResearchView` / `ReviewContext` (`/quali/setup`).
- **Padrão soft-delete (referência):** `api-app` — `document.entity.ts` (`softDelete()`) e
  `prisma-email-scenario.repository.ts` (filtro `where deletedAt: null`).
- **Resolução de tenant backend:** `auth_dependency.get_resolved_tenant_id` (`api-personas-sinteticas-quali`).
- **Testes:** backend `pytest` (fixtures `isolated_db`/`api_client` em `tests/conftest.py`); frontend
  `vitest` jsdom.

## Arquivos afetados (preliminar)

**Backend (`apps/api-personas-sinteticas-quali`):**
- `models.py` — nova coluna de soft-delete (ex.: `deletado_em`; opcional `deletado_por`) em `Entrevista`.
- migration Alembic — adiciona a coluna (nullable, sem backfill destrutivo).
- `db.py` — `deletar_entrevista` vira soft-delete (set timestamp); `listar_entrevistas` filtra
  `deletado_em IS NULL`; leituras por id tratam soft-deleted como ausente.
- `services/entrevista.py` — `excluir_entrevista` (soft), novo `obter_entrevista` (detalhe) e
  `atualizar_entrevista` (update).
- `routes/entrevistas.py` — `GET /entrevistas/{id}` (detalhe) e `PUT`/`PATCH /entrevistas/{id}` (update);
  `DELETE` mantém rota mas com semântica soft.
- `schemas.py` — DTO de detalhe (com `roteiro`/grupo) e payload de update.
- `tests/` — testes de soft-delete (lista exclui apagada), update e detalhe (incl. 404 p/ apagada e tenant).

**Frontend (`apps/web`):**
- `src/features/research/services/entrevistas-api.ts` — `deleteEntrevista`, `fetchEntrevista` (detalhe),
  `updateEntrevista`.
- `src/features/research/components/QualiCard.tsx` — modal de confirmação no `QualiCard` (grid); ajustar
  texto do modal do `QualiListItem` para soft-delete (skill `aira-ux-writing`); `handleEdit` carrega dados
  reais.
- `src/features/synthetic-users/components/SyntheticUsersGrid.tsx` — substituir stub `handleDeleteQuali`
  pela mutation real + invalidação; ligar `onEdit` ao fluxo real.
- `src/features/synthetic-users/components/HomeQualiView.tsx` — expor refetch/handler de delete (RISK-2).
- `src/features/quali-research/QualiResearchView.tsx` (ou equivalente do `/quali/setup`) — modo de edição
  (pré-preenche do `ReviewContext`) e salvar via `updateEntrevista`.
- testes `vitest` dos hooks/serviços e do fluxo de confirmação.

## Success Criteria

- [ ] Apagar uma pesquisa pede confirmação, faz soft-delete no backend e o card some da lista (e continua
      ausente após reload); o registro permanece no banco com timestamp de exclusão.
- [ ] A listagem nunca exibe pesquisas com soft-delete ativo.
- [ ] Editar abre o setup com dados reais da pesquisa e salva as alterações no backend (nome reflete na
      lista).
- [ ] Delete/edição respeitam o tenant; entrevista de outro tenant não é apagada/editada.
- [ ] Erros de rede/API mostram feedback e não corrompem o estado da lista.
- [ ] `pytest` (api-personas-sinteticas-quali) e `pnpm typecheck`/`vitest` (web) passam.
