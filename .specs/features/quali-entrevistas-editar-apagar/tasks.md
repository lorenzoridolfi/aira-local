# Tasks — Editar e apagar (soft-delete) pesquisas quali

**Design:** `.specs/features/quali-entrevistas-editar-apagar/design.md`
**Spec:** `.specs/features/quali-entrevistas-editar-apagar/spec.md`
**Status:** Done — T1–T11 implementadas, gate verde, commits atômicos (ver Histórico abaixo)

> **Histórico de execução (commits):** T1 `a9aa32f` · T2 `0979eb4` · T3 `af51b9e` · T4 `b18d56d` ·
> T5 `8799e8a` · T6 `f455434` · T8 `93161c1` · T7 `ddc664f` · T9 `acaa3d7` · T10 `d9e5467` · T11 `cf4be49`.
> Gate final: backend `pytest` 242 passed (1 falha pré-existente não relacionada em `test_config.py`);
> web `vitest` 277 passed (2 falhas pré-existentes não relacionadas: `use-internal-members`,
> `useCanUseFeature`). Typecheck web limpo.

**Gate commands (de TESTING.md):**
- Backend (`api-personas-sinteticas-quali`): `cd apps/api-personas-sinteticas-quali && pytest` → **quick**
- Frontend (`web`): `cd apps/web && pnpm test` + `pnpm typecheck` → **quick**
- Build (fim): `pnpm test && pnpm typecheck && pnpm lint`

---

## Execution Plan

### Phase 1 — Backend: DB + model (Sequential — todas editam `db.py`/`models.py`)
```
T1 → T2 → T3 → T4
```

### Phase 2 — Backend: service + rotas (Sequential)
```
T4 → T5 → T6
```

### Phase 3 — Frontend: fundação (Parallel — arquivos distintos)
```
T6 ──┬→ T7 [P]  (entrevistas-api.ts)
     └→ T8 [P]  (ReviewContext.tsx)
```

### Phase 4 — Frontend: orquestração (Sequential)
```
T7, T8 → T9  (HomeQualiView + SyntheticUsersGrid)
```

### Phase 5 — Frontend: UI das ações (Parallel — arquivos distintos)
```
T9 ──┬→ T10 [P]  (QualiCard.tsx)
     └→ T11 [P]  (QualiResearchView.tsx)
```

---

## Task Breakdown

### T1: Coluna `deletado_em` + migration + filtro na listagem

**What:** Adicionar `deletado_em` ao model `Entrevista`, criar migration Alembic e filtrar a listagem por `deletado_em IS NULL`.
**Where:** `apps/api-personas-sinteticas-quali/models.py`, `alembic/versions/<nova>_add_deletado_em_to_entrevistas.py`, `db.py:507` (`listar_entrevistas`)
**Depends on:** None
**Reuses:** estilo de `alembic/versions/e5f6a7b8c9d0_*.py`; coluna `criado_em` (String(50))
**Requirement:** QEA-03, QEA-04

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `Entrevista.deletado_em: Mapped[Optional[str]]` `String(50)`, nullable, indexed
- [ ] Migration `down_revision='e5f6a7b8c9d0'` add_column + create_index no schema `personas`; `downgrade` reverte
- [ ] `listar_entrevistas` aplica `.where(Entrevista.deletado_em.is_(None))`
- [ ] Teste pytest: entrevista com `deletado_em` setado NÃO aparece na lista; ativa aparece
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde (sem deleções silenciosas)

**Tests:** unit · **Gate:** quick
**Verify:** `alembic upgrade head` aplica; `pytest -k entrevista` verde

---

### T2: Filtro soft-delete nos leitores por id

**What:** `get_entrevista` e `get_progresso_entrevista` passam a ignorar entrevistas apagadas (apagada → `None` → 404 em resultados/pdf/progresso).
**Where:** `apps/api-personas-sinteticas-quali/db.py:522` e `:537`
**Depends on:** T1
**Reuses:** padrão de filtro de T1
**Requirement:** QEA-04 (RN-QEA-002)

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] Ambas as funções incluem `.where(Entrevista.deletado_em.is_(None))`
- [ ] Teste pytest: `get_entrevista`/`get_progresso_entrevista` de entrevista apagada retornam `None`
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T3: `soft_delete_entrevista` (tenant-scoped, sem cascata, idempotente)

**What:** Substituir a semântica de `deletar_entrevista` por soft-delete: marca `deletado_em`, escopo por `tenant_id`, sem apagar respostas/sínteses, idempotente.
**Where:** `apps/api-personas-sinteticas-quali/db.py:896`
**Depends on:** T1
**Reuses:** helper de timestamp ISO usado em `criado_em`
**Requirement:** QEA-02 (RN-QEA-001, RN-QEA-004, RN-QEA-006), TD-1, TD-3

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `soft_delete_entrevista(entrevista_id, tenant_id) -> bool`: set `deletado_em = agora_iso()`; **não** executa `delete()` em `RespostaEntrevista`/`SinteseEntrevista`/`SintesePergunta` nem `session.delete(e)`
- [ ] Escopo por `tenant_id` (id + tenant_id + `deletado_em IS NULL`); retorna `False` se não achar
- [ ] Idempotente: já apagada → retorna `True` sem alterar `deletado_em` original
- [ ] Teste pytest: apaga → registro existe com `deletado_em`; respostas preservadas; tenant diferente → `False`; segunda chamada idempotente
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T4: DB de edição — detalhe por tenant, grupos derivados, update

**What:** Novas funções `get_entrevista_by_tenant`, `grupos_da_entrevista` e `atualizar_entrevista` (tenant-scoped, ignorando apagadas).
**Where:** `apps/api-personas-sinteticas-quali/db.py`
**Depends on:** T1
**Reuses:** `get_entrevista` (campos), `EntrevistaPersonaStatus`→`Persona.grupo` (TD-4)
**Requirement:** QEA-07, QEA-09 (RN-QEA-005), TD-1, TD-4, TD-5

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `get_entrevista_by_tenant(id, tenant_id)`: retorna `{id, nome, status, criado_em, roteiro, total_personas, processadas}` com `deletado_em IS NULL`; `None` se ausente/apagada
- [ ] `grupos_da_entrevista(id)`: distinct de `Persona.grupo` via `EntrevistaPersonaStatus.persona_id`; lista (pode ser vazia)
- [ ] `atualizar_entrevista(id, tenant_id, *, nome=None, roteiro=None)`: UPDATE escopado, `deletado_em IS NULL`; ignora campos `None`; retorna dict atualizado ou `None`
- [ ] Teste pytest: detalhe por tenant (incl. 404 p/ apagada e tenant alheio); grupos derivados; update altera nome+roteiro e respeita tenant/soft-delete
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T5: Service + schemas (excluir/obter-edição/atualizar)

**What:** Adequar `excluir_entrevista` ao soft-delete tenant-scoped e criar `obter_entrevista_para_edicao` e `atualizar_entrevista` no service; payloads em `schemas.py`.
**Where:** `apps/api-personas-sinteticas-quali/services/entrevista.py:593`, `schemas.py`
**Depends on:** T3, T4
**Reuses:** padrão `HTTPException(404)` existente
**Requirement:** QEA-02, QEA-07, QEA-09, QEA-12

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `excluir_entrevista(entrevista_id, tenant_id)` chama `db.soft_delete_entrevista`; 404 se `False`; retorna `{status, message}`
- [ ] `obter_entrevista_para_edicao(id, tenant_id)`: combina detalhe + grupos; 404 se ausente/apagada
- [ ] `atualizar_entrevista(id, tenant_id, payload)`: valida (ao menos 1 campo), chama db; 404 se ausente; devolve atualizada
- [ ] `schemas.py`: `AtualizarEntrevistaPayload` (nome?/roteiro?) e `EntrevistaDetalheResponse`
- [ ] Teste pytest dos 3 fluxos do service (sucesso + 404)
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T6: Rotas DELETE(tenant)/GET detalhe/PUT update

**What:** Ajustar `DELETE /entrevistas/{id}` para escopo tenant e adicionar `GET /entrevistas/{id}` (detalhe) e `PUT /entrevistas/{id}` (update).
**Where:** `apps/api-personas-sinteticas-quali/routes/entrevistas.py`
**Depends on:** T5
**Reuses:** `get_resolved_tenant_id` (auth_dependency)
**Requirement:** QEA-02, QEA-07, QEA-09, QEA-12

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `DELETE /entrevistas/{id}` usa `tenant_id = Depends(get_resolved_tenant_id)` → `excluir_entrevista(id, tenant_id)`
- [ ] `GET /entrevistas/{id}` (tenant) → `obter_entrevista_para_edicao`; `PUT /entrevistas/{id}` (tenant, body `AtualizarEntrevistaPayload`) → `atualizar_entrevista`
- [ ] Sem colisão de rota com `/{id}/progresso`, `/{id}/resultados`, etc.
- [ ] Teste pytest (TestClient/`api_client`): DELETE soft (lista deixa de retornar), GET detalhe (200 + 404 apagada), PUT (200 + reflete na lista), isolamento de tenant
- [ ] Gate: `cd apps/api-personas-sinteticas-quali && pytest`
- [ ] Test count: suite verde

**Tests:** integration · **Gate:** full (backend: `pytest` cobre TestClient)
**Commit:** `feat(quali): soft-delete e update de entrevistas (DELETE/GET/PUT) tenant-scoped`

---

### T7: Cliente HTTP — delete/detalhe/update + hidratação [P]

**What:** Estender `entrevistas-api.ts` com `deleteEntrevista`, `fetchEntrevista`, `updateEntrevista`, DTOs e o helper `hydrateReviewFromEntrevista`.
**Where:** `apps/web/src/features/research/services/entrevistas-api.ts`
**Depends on:** T6
**Reuses:** `apiFetch` (`lib/api.ts`), `entrevistaToQualiCard`, `utils/roteiro` (mapear roteiro↔blocks)
**Requirement:** QEA-06, QEA-08, QEA-10

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `deleteEntrevista(id, token, customerId?)` → `DELETE /personas/entrevistas/{id}`
- [ ] `fetchEntrevista(id, token, customerId?)` → `GET /personas/entrevistas/{id}` (`EntrevistaDetalheDTO`)
- [ ] `updateEntrevista(id, payload, token, customerId?)` → `PUT /personas/entrevistas/{id}`
- [ ] header `x-customer-id` quando `customerId` presente (igual a `fetchEntrevistas`)
- [ ] `hydrateReviewFromEntrevista(dto): ReviewState` mapeia `roteiro→questionnaireBlocks`, `nome→name`, `grupo→groups/groupObjectives` (best-effort), `editingEntrevistaId=dto.id`
- [ ] Teste vitest do mapper `hydrateReviewFromEntrevista` (com/sem grupo)
- [ ] Gate: `cd apps/web && pnpm test && pnpm typecheck`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T8: `ReviewState.editingEntrevistaId` [P]

**What:** Adicionar o campo opcional `editingEntrevistaId?: string` ao `ReviewState` (marca modo edição).
**Where:** `apps/web/src/providers/ReviewContext.tsx`
**Depends on:** T6 (contrato) — independente de T7 (arquivo distinto)
**Reuses:** estrutura atual de `ReviewState`
**Requirement:** QEA-08, QEA-10

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `editingEntrevistaId?: string` declarado e documentado em `ReviewState`
- [ ] Persistência sessionStorage continua íntegra (sem quebrar `readInitialReview`)
- [ ] Gate: `cd apps/web && pnpm typecheck && pnpm test`
- [ ] Test count: suite verde

**Tests:** none (apenas tipo; comportamento coberto em T9/T11) · **Gate:** quick

---

### T9: Orquestração em `HomeQualiView` + wiring no grid

**What:** Centralizar I/O: `HomeQualiView` cria `onDeleteResearch`/`onEditResearch` (com token/tenant/refetch) e o `SyntheticUsersGrid` repassa aos cards (substituindo o stub `handleDeleteQuali` e o `onEdit: toast.info`).
**Where:** `apps/web/src/features/synthetic-users/components/HomeQualiView.tsx`, `SyntheticUsersGrid.tsx`
**Depends on:** T7, T8
**Reuses:** `loadResearches`, `useAuth`, `useTenant`, `useReview`, `useMutation`
**Requirement:** QEA-05, QEA-06, QEA-08, QEA-11 (RISK-2)

**Tools:** MCP: NONE · Skill: NONE

**Done when:**
- [ ] `HomeQualiView.onDeleteResearch(id)` → `deleteEntrevista` → `loadResearches()`
- [ ] `HomeQualiView.onEditResearch(id)` → `fetchEntrevista` → `setReview(hydrate...)` → `navigate("/quali/setup")`; erro de detalhe → toast, sem navegar
- [ ] `SyntheticUsersGrid` recebe e repassa `onDeleteResearch`/`onEditResearch` a `QualiCard`/`QualiListItem`; stub removido
- [ ] Teste vitest: confirmar que delete chama API + refetch; edit busca detalhe e navega
- [ ] Gate: `cd apps/web && pnpm test && pnpm typecheck`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T10: Modal de confirmação no grid + copy soft-delete na lista [P]

**What:** Adicionar `ResponsiveAlertDialog` + estado `confirmOpen`/`isDeleting` ao `QualiCard` (grid) e corrigir o texto do modal do `QualiListItem` para soft-delete; `handleEdit` delega ao handler real (sem mock).
**Where:** `apps/web/src/features/research/components/QualiCard.tsx`
**Depends on:** T9
**Reuses:** `ResponsiveAlertDialog` e o padrão já presente em `QualiListItem` (`:405-424`)
**Requirement:** QEA-01, QEA-08, QEA-11 (RN-QEA-003)

**Tools:** MCP: NONE · Skill: `aira-ux-writing` (copy do modal — sentence case, sem "permanente")

**Done when:**
- [ ] `QualiCard` (grid): item "Apagar" abre modal de confirmação (não chama `onDelete` direto); loading no botão; toast sucesso/erro
- [ ] `QualiListItem`: texto do modal ajustado para soft-delete (remover "permanente e não pode ser desfeita")
- [ ] `handleEdit`/`onEdit` delegam ao handler real recebido (remoção do caminho mock `buildReviewFromResearch` na edição)
- [ ] Teste vitest: abrir modal → confirmar → chama `onDelete`; cancelar → não chama
- [ ] Gate: `cd apps/web && pnpm test && pnpm typecheck`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick

---

### T11: Modo edição no wizard — "Salvar alterações" [P]

**What:** Em modo edição (`editingEntrevistaId` setado), o wizard expõe ação "Salvar alterações" que chama `updateEntrevista(id, {nome, roteiro})` e volta à lista, sem re-disparar a entrevista.
**Where:** `apps/web/src/features/quali-research/QualiResearchView.tsx`
**Depends on:** T7, T8
**Reuses:** `useReview`, `useMutation`, `updateEntrevista`
**Requirement:** QEA-10 (RN-QEA-005), TD-2, TD-5

**Tools:** MCP: NONE · Skill: `aira-ux-writing` (label/toasts)

**Done when:**
- [ ] Quando `review.editingEntrevistaId` existe, o wizard mostra ação "Salvar alterações" (em vez do fluxo de criação)
- [ ] Ação chama `updateEntrevista(editingEntrevistaId, { nome, roteiro })` e navega de volta à lista; toast sucesso/erro
- [ ] Erro de update → toast, permanece no wizard
- [ ] Teste vitest: em modo edição, salvar chama `updateEntrevista` e navega; erro mantém na tela
- [ ] Gate: `cd apps/web && pnpm test && pnpm typecheck`
- [ ] Test count: suite verde

**Tests:** unit · **Gate:** quick
**Commit:** `feat(quali): editar e apagar (soft-delete) pesquisas na listagem`

---

## Parallel Execution Map

```
Phase 1 (Sequential — db.py/models.py):   T1 → T2 → T3 → T4
Phase 2 (Sequential — service/routes):     T4 → T5 → T6
Phase 3 (Parallel — arquivos distintos):   T6 ─┬→ T7 [P]
                                                └→ T8 [P]
Phase 4 (Sequential):                       T7,T8 → T9
Phase 5 (Parallel — arquivos distintos):    T9 ─┬→ T10 [P]
                                                 └→ T11 [P]
```

**Parallel-safety:** backend `pytest` unit é parallel-safe, mas T1–T4 editam o **mesmo arquivo** (`db.py`) → sequenciais por conflito de estado, não por teste. Web vitest (jsdom) é parallel-safe; T7/T8 e T10/T11 tocam arquivos distintos → `[P]` válido.

---

## Granularity Check

| Task | Escopo | Status |
| --- | --- | --- |
| T1 | model+migration+1 filtro (1 capacidade coesa) | ✅ |
| T2 | 2 funções de leitura, mesmo padrão | ✅ |
| T3 | 1 função (soft-delete) | ✅ |
| T4 | 3 funções db de edição (coesas) | ✅ |
| T5 | service (3 fns) + schemas | ✅ |
| T6 | 3 rotas (1 endpoint-set coeso) | ✅ |
| T7 | 1 módulo de serviço FE | ✅ |
| T8 | 1 campo de tipo | ✅ |
| T9 | wiring 2 componentes (orquestração) | ✅ |
| T10 | 1 arquivo (modal + copy) | ✅ |
| T11 | 1 arquivo (modo edição) | ✅ |

## Diagram-Definition Cross-Check

| Task | Depends On (body) | Diagram | Status |
| --- | --- | --- | --- |
| T1 | None | (raiz) | ✅ |
| T2 | T1 | T1→T2 | ✅ |
| T3 | T1 | T1→T3 (via cadeia P1) | ✅ |
| T4 | T1 | T3→T4 (P1) | ✅ |
| T5 | T3, T4 | T4→T5 | ✅ |
| T6 | T5 | T5→T6 | ✅ |
| T7 | T6 | T6→T7 [P] | ✅ |
| T8 | T6 | T6→T8 [P] | ✅ |
| T9 | T7, T8 | T7,T8→T9 | ✅ |
| T10 | T9 | T9→T10 [P] | ✅ |
| T11 | T7, T8 | T9→T11 [P] | ✅* |

> *T11 depende de T7/T8 (conteúdo) mas roda na Phase 5 após T9; sem dependência de T10 (arquivo distinto) → `[P]` válido.

## Test Co-location Validation

| Task | Camada | Matriz exige | Task diz | Status |
| --- | --- | --- | --- | --- |
| T1 | api-personas db | unit (pytest) | unit | ✅ |
| T2 | api-personas db | unit | unit | ✅ |
| T3 | api-personas db | unit | unit | ✅ |
| T4 | api-personas db | unit | unit | ✅ |
| T5 | api-personas service | unit | unit | ✅ |
| T6 | api-personas rotas | integration (TestClient) | integration | ✅ |
| T7 | web service | unit (vitest) | unit | ✅ |
| T8 | web tipo (sem lógica) | none | none | ✅ |
| T9 | web componente | unit | unit | ✅ |
| T10 | web componente | unit | unit | ✅ |
| T11 | web componente | unit | unit | ✅ |

Todas ✅ — pronto para apresentar.

---

## Requirement Coverage (spec → tasks)

| Req | Tasks |
| --- | --- |
| QEA-01 (modal grid+lista) | T10 |
| QEA-02 (DELETE→soft) | T3, T5, T6 |
| QEA-03 (coluna+migration) | T1 |
| QEA-04 (lista/leituras ignoram apagada) | T1, T2 |
| QEA-05 (refetch após apagar) | T9 |
| QEA-06 (cliente deleteEntrevista) | T7, T9 |
| QEA-07 (GET detalhe) | T4, T5, T6 |
| QEA-08 (hidratar + navegar) | T7, T9, T10 |
| QEA-09 (endpoint update) | T4, T5, T6 |
| QEA-10 (cliente update + salvar no wizard) | T7, T11 |
| QEA-11 (loading/erro) | T9, T10 |
| QEA-12 (multi-tenant em delete/update/detalhe) | T3, T4, T5, T6 |

**Cobertura:** 12/12 requisitos mapeados a tasks. 0 não mapeados.
