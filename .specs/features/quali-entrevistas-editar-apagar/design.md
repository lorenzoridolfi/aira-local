# Design — Editar e apagar (soft-delete) pesquisas quali

**Spec:** `.specs/features/quali-entrevistas-editar-apagar/spec.md`
**Status:** Approved (TD-1 e TD-5 confirmados) — pronto para Tasks

> Resolve os 4 riscos da spec com base na leitura do código real (backend FastAPI
> `api-personas-sinteticas-quali` e frontend `apps/web`).

---

## Architecture Overview

Fluxo ponta-a-ponta para as duas ações, reaproveitando o pipeline existente
(`HomeQualiView` → `SyntheticUsersGrid` → `QualiCard`/`QualiListItem`) e os primitivos
(`apiFetch`, `useMutation`, `ResponsiveAlertDialog`, `ReviewContext`).

```mermaid
graph TD
    subgraph Frontend [apps/web]
      HV[HomeQualiView<br/>token+tenant+loadResearches] -->|onDeleteResearch / onEditResearch| GRID[SyntheticUsersGrid]
      GRID --> CARD[QualiCard / QualiListItem]
      CARD -->|confirma no modal| DEL[deleteEntrevista]
      CARD -->|editar| DET[fetchEntrevista detalhe]
      DET --> HYD[hidrata ReviewContext<br/>editingEntrevistaId+nome+roteiro+grupo]
      HYD --> WIZ[/quali/setup → /quali/forms<br/>Salvar alterações/]
      WIZ --> UPD[updateEntrevista]
    end
    subgraph Gateway
      GW[/personas/* → api-personas-sinteticas-quali/]
    end
    DEL --> GW
    DET --> GW
    UPD --> GW
    GRID -.refetch.-> LIST[GET /entrevistas<br/>filtra deletado_em IS NULL]
    subgraph Backend [api-personas-sinteticas-quali]
      GW --> R[routes/entrevistas.py]
      R --> S[services/entrevista.py]
      S --> DB[(db.py / Entrevista<br/>+coluna deletado_em)]
    end
```

**Princípios de design:**
- **Não cascatear no apagar.** O soft-delete só marca `deletado_em`; respostas/sínteses
  permanecem (hoje o hard-delete apaga tudo — comportamento abandonado).
- **Escopo das ações = tenant** (ver TD-1). A listagem é tenant-scoped; delete/detalhe/update
  passam a ser tenant-scoped para que qualquer pesquisa visível na lista seja editável/apagável.
- **Leituras por id tratam apagada como 404.** Filtro `deletado_em IS NULL` nos leitores por id.
- **Frontend centraliza I/O em `HomeQualiView`** (tem token, tenant e o refetch); os cards só
  cuidam de confirmação/loading/toast.

---

## Code Reuse Analysis

### Componentes/funções a reaproveitar

| Componente | Localização | Como usar |
| --- | --- | --- |
| `fetchEntrevistas` / `entrevistaToQualiCard` | `features/research/services/entrevistas-api.ts` | Estender o módulo com `deleteEntrevista`/`fetchEntrevista`/`updateEntrevista` |
| `apiFetch` | `lib/api.ts` | Cliente HTTP (trata `204`/erros; `token` + headers `x-customer-id`) |
| `useMutation` | `hooks/use-mutation.ts` | Mutations de delete/update com toast automático |
| `ResponsiveAlertDialog` (+ sub) | `components/shared/responsive-modal.tsx` | Modal de confirmação (já usado em `QualiListItem`) |
| `ReviewContext` (`useReview`) | `providers/ReviewContext.tsx` | Hidratar estado real do wizard para edição |
| `get_entrevista` (retorna `roteiro`) | `db.py:522-534` | Base do GET detalhe (adaptar escopo p/ tenant + filtro soft-delete) |
| `get_resolved_tenant_id` | `auth_dependency.py:46-91` | Resolver tenant em delete/detalhe/update |
| `roteiro.*` (parse/estruturado) | `utils/roteiro.py` | Converter `roteiro` persistido ⇄ `questionnaireBlocks` |
| Migration Alembic (estilo) | `alembic/versions/e5f6a7b8c9d0_*.py` | Modelo para a nova migration (schema `personas`) |

### Integration Points

| Sistema | Integração |
| --- | --- |
| Gateway | Rotas já proxied sob `/personas/...`; novas rotas seguem o mesmo prefixo |
| Banco (schema `personas`) | Nova coluna `entrevistas.deletado_em` via Alembic; sem backfill destrutivo |
| Multi-tenant | `tenant_id` resolvido por dependency; header `x-customer-id` enviado pelo front p/ MJV |

---

## Backend — Components & Interfaces

### Data model: `Entrevista` (+ soft-delete)

```python
# models.py — Entrevista
deletado_em: Mapped[Optional[str]] = mapped_column(String(50), nullable=True, index=True)
```

- Tipo `String(50)` ISO (mesmo estilo de `criado_em`), `nullable`, indexado (filtro frequente).
- **Migration Alembic** nova: `down_revision = 'e5f6a7b8c9d0'`, schema `personas`:
  - `upgrade`: `op.add_column('entrevistas', sa.Column('deletado_em', sa.String(50), nullable=True), schema='personas')` + `op.create_index('ix_personas_entrevistas_deletado_em', 'entrevistas', ['deletado_em'], schema='personas')`.
  - `downgrade`: drop index + drop column.
  - Sem backfill (NULL = ativa).

### `db.py`

| Função | Mudança |
| --- | --- |
| `listar_entrevistas(tenant_id)` (507) | Adicionar `.where(Entrevista.deletado_em.is_(None))` |
| `get_entrevista(entrevista_id, user_id)` (522) | Adicionar `.where(Entrevista.deletado_em.is_(None))` (apagada → `None` → 404 em resultados/pdf) |
| `get_progresso_entrevista(...)` (537) | Idem filtro `deletado_em IS NULL` |
| `deletar_entrevista(...)` (896) | **Renomear semântica p/ soft**: nova `soft_delete_entrevista(entrevista_id, tenant_id)` que faz `e.deletado_em = agora_iso()`, **sem** `delete()` em respostas/sínteses, **sem** `session.delete(e)`; escopo por `tenant_id`; idempotente (se já tem `deletado_em`, retorna `True` sem alterar) |
| `get_entrevista_by_tenant(entrevista_id, tenant_id)` | **Nova** — detalhe escopado por tenant (id + tenant_id + `deletado_em IS NULL`), retornando `id, nome, status, criado_em, roteiro, total_personas, processadas` |
| `atualizar_entrevista(entrevista_id, tenant_id, *, nome=None, roteiro=None)` | **Nova** — `UPDATE` de `nome`/`roteiro` escopado por tenant + `deletado_em IS NULL`; retorna o dict atualizado ou `None` |
| `grupos_da_entrevista(entrevista_id)` | **Nova (RISK-1)** — deriva o(s) grupo(s) via `EntrevistaPersonaStatus.persona_id` → `Persona.grupo` (distinct); usada para hidratar o grupo no detalhe (best-effort) |

> **Nota (TD-1):** mantém-se `get_entrevista(..., user_id)` para os fluxos do dono (resultados/pdf/
> progresso) — só ganha o filtro de soft-delete. As **novas** operações de delete/detalhe-para-edição/
> update usam escopo **tenant** (coerente com a lista). `agora_iso()` reusa o helper de timestamp já
> usado em `criado_em` (confirmar nome no Execute).

### `services/entrevista.py`

| Função | Mudança |
| --- | --- |
| `excluir_entrevista(entrevista_id, tenant_id)` (593) | Passa a chamar `db.soft_delete_entrevista(entrevista_id, tenant_id)`; 404 se não achar; resposta `{status, message}` |
| `obter_entrevista_para_edicao(entrevista_id, tenant_id)` | **Nova** — `db.get_entrevista_by_tenant` + `db.grupos_da_entrevista`; 404 se ausente/apagada; devolve `{id, nome, status, criado_em, roteiro, grupo, total_personas, processadas}` |
| `atualizar_entrevista(entrevista_id, tenant_id, payload)` | **Nova** — valida payload, chama `db.atualizar_entrevista`; 404 se ausente/apagada; devolve a entrevista atualizada |

### `routes/entrevistas.py`

| Rota | Mudança | Auth dep |
| --- | --- | --- |
| `DELETE /entrevistas/{id}` (110) | Trocar `user_id` por `tenant_id = Depends(get_resolved_tenant_id)`; chama `excluir_entrevista(id, tenant_id)` | tenant |
| `GET /entrevistas/{id}` | **Nova** — detalhe para edição (`obter_entrevista_para_edicao`) | tenant |
| `PUT /entrevistas/{id}` | **Nova** — update (`atualizar_entrevista`) com body `AtualizarEntrevistaPayload` | tenant |

> **Ordem de rotas (FastAPI):** as rotas `GET/PUT /entrevistas/{id}` convivem com as existentes
> `/{id}/progresso`, `/{id}/resultados`, etc. Como `{id}` é segmento único, não há colisão com os
> sufixos; manter `GET /entrevistas` (lista) e `POST /entrevistas/iniciar` antes/junto, como hoje.

### `schemas.py`

```python
class AtualizarEntrevistaPayload(BaseModel):
    """Campos editáveis de uma entrevista (edição via wizard). Todos opcionais; ao menos um."""
    nome: Optional[str] = Field(None, min_length=1)
    roteiro: Optional[str] = None  # roteiro estruturado serializado (mesmo formato de criar_entrevista)

class EntrevistaDetalheResponse(BaseModel):
    id: str
    nome: Optional[str]
    status: Optional[str]
    criado_em: Optional[str]
    roteiro: Optional[str]
    grupo: Optional[str] = None
    total_personas: int = 0
    processadas: int = 0
```

---

## Frontend — Components & Interfaces

### `entrevistas-api.ts` (estender)

```ts
export interface EntrevistaDetalheDTO {
  id: string; nome: string; status: string; criado_em: string;
  roteiro: string | null; grupo: string | null;
  total_personas: number; processadas: number;
}
export interface AtualizarEntrevistaPayload { nome?: string; roteiro?: string; }

export function deleteEntrevista(id: string, token: string|null, customerId?: string|null): Promise<void>; // DELETE /personas/entrevistas/{id}
export function fetchEntrevista(id: string, token: string|null, customerId?: string|null): Promise<EntrevistaDetalheDTO>; // GET /personas/entrevistas/{id}
export function updateEntrevista(id: string, payload: AtualizarEntrevistaPayload, token: string|null, customerId?: string|null): Promise<EntrevistaDetalheDTO>; // PUT /personas/entrevistas/{id}
```

- Header `x-customer-id` enviado quando `customerId` presente (igual a `fetchEntrevistas`).

### `HomeQualiView.tsx` (orquestra — RISK-2)

- Passa a usar `useReview()` (já tem `useAuth`/`useTenant`/`loadResearches`).
- Define e repassa ao `SyntheticUsersGrid`:
  - `onDeleteResearch(id)` → `deleteEntrevista(id, token, currentTenantId)` → `loadResearches()`.
  - `onEditResearch(id)` → `fetchEntrevista(id, ...)` → `hydrateReviewFromEntrevista(dto)` (`setReview`) → `navigate("/quali/setup")`.

### `SyntheticUsersGrid.tsx`

- Substituir o stub interno `handleDeleteQuali` (280) e o `onEdit: toast.info(...)` (348) pelos
  handlers recebidos via props (`onDeleteResearch`/`onEditResearch`), repassados a `QualiCard`
  (grid) e `QualiListItem` (lista).

### `QualiCard` / `QualiListItem` (`QualiCard.tsx`)

- **Grid (`QualiCard`)**: adicionar `ResponsiveAlertDialog` + estado `confirmOpen`/`isDeleting`
  (espelhando o `QualiListItem`); o item "Apagar" abre o modal em vez de chamar `onDelete` direto
  (QEA-01). `handleEdit` passa a delegar ao `onEditResearch` (sem mock).
- **Lista (`QualiListItem`)**: ajustar o texto do modal para soft-delete (skill `aira-ux-writing`)
  — remover "permanente e não pode ser desfeita".
- Remover o uso de `MOCK_PERSONA_GROUPS`/`RESEARCH_BY_CLUSTER`/`buildReviewFromResearch` no caminho
  de **edição** (a hidratação real vem do detalhe). `openResult` (ver resultado) pode permanecer
  como está se ainda depender de mock — **fora do escopo** desta feature (só editar/apagar).

### Wizard de edição (`features/quali-research/QualiResearchView.tsx` + `ReviewContext`)

- **`ReviewState`**: novo campo opcional `editingEntrevistaId?: string` (marca modo edição).
- **`hydrateReviewFromEntrevista(dto)`** (helper novo, em `entrevistas-api.ts` ou no feature):
  mapeia `dto.roteiro` (estruturado) → `questionnaireBlocks`, `dto.nome` → `name`,
  `dto.grupo` → `groups`/`groupObjectives` (best-effort), seta `editingEntrevistaId = dto.id`,
  `phase` adequada.
- **Ação "Salvar alterações"** (modo edição): quando `editingEntrevistaId` está setado, o wizard
  expõe uma ação que chama `updateEntrevista(editingEntrevistaId, { nome, roteiro })` e navega de
  volta à lista (`/personas` aba Quali). Substitui o caminho normal de criação (não dispara nova
  entrevista). **Placement exato da ação (step setup vs. forms) confirmado no Execute** — ver TD-2.

---

## Data Models (resumo)

```ts
// ReviewState (delta)
editingEntrevistaId?: string;  // set no modo edição; ausente no fluxo de criação
```

```sql
-- personas.entrevistas (delta)
ALTER TABLE personas.entrevistas ADD COLUMN deletado_em varchar(50) NULL;
CREATE INDEX ix_personas_entrevistas_deletado_em ON personas.entrevistas (deletado_em);
```

---

## Error Handling Strategy

| Cenário | Tratamento | Impacto p/ usuário |
| --- | --- | --- |
| `DELETE` falha (rede/5xx) | `useMutation.errorMessage` → toast; card permanece | "Não foi possível apagar. Tente novamente." |
| Apagar entrevista de outro tenant / inexistente | Backend `404`; front trata como erro | Toast de erro; lista inalterada |
| Apagar já apagada (corrida) | Backend idempotente → `200`/no-op | Sucesso silencioso; card já ausente |
| `GET detalhe` falha | Toast; **não** navega para o wizard | "Não foi possível abrir a pesquisa para edição." |
| `PUT` update falha | Toast; permanece no wizard com os dados | "Não foi possível salvar as alterações." |
| Entrevista apagada acessada por id (resultados/pdf/detalhe) | `404` (filtro `deletado_em IS NULL`) | Tratado como inexistente |

---

## Tech Decisions

| ID | Decisão | Escolha | Racional |
| --- | --- | --- | --- |
| TD-1 | Escopo de delete/detalhe-edição/update | **Tenant** (`get_resolved_tenant_id`), via novas funções db; readers do dono (resultados/pdf/progresso) seguem por `user_id` + ganham filtro soft-delete | A lista é tenant-scoped; manter delete por `user_id` faria pesquisa visível dar 404 ao apagar. Tenant-scope = coerência com o que o usuário vê. **✅ Confirmado pelo usuário (qualquer membro do tenant).** |
| TD-2 | Onde fica "Salvar alterações" no wizard de edição | MVP: ação única que persiste `nome`+`roteiro` e volta à lista (sem re-disparar entrevista) | "Reabrir setup com dados reais" (decisão do usuário) sem re-executar a pesquisa. Step exato (setup/forms) é detalhe de UI confirmado no Execute |
| TD-3 | Soft-delete não cascateia | `deletado_em` só marca; respostas/sínteses preservadas | Soft-delete = recuperável no banco; apagar dados derivados contradiz o conceito |
| TD-4 | Grupo no detalhe (RISK-1) | Derivar de `EntrevistaPersonaStatus`→`Persona.grupo` (best-effort); `null` se ausente | `Entrevista` não tem `grupo_id`; hidratação degrada para nome+roteiro se grupo indisponível |
| TD-5 | Editar pesquisa já processada (RISK-4) | Permitido editar `nome`+`roteiro` independente de `status`; sem re-processar | Mantém o fluxo simples; respostas já coletadas não são alteradas (documentado). **✅ Confirmado pelo usuário (editar nome+roteiro sempre).** |
| TD-6 | Coluna `deletado_em` (não `deleted_at`) | snake_case PT, estilo `criado_em`, `String(50)` ISO | Consistência com as colunas existentes do serviço Python |

---

## Riscos resolvidos (rastreio da spec)

- **RISK-1** → TD-4 (grupo derivado das personas; degrada gracioso).
- **RISK-2** → I/O centralizado em `HomeQualiView` (token/tenant/refetch); cards só confirmam/toastam.
- **RISK-3** → filtro `deletado_em IS NULL` em `listar_entrevistas`, `get_entrevista`, `get_progresso_entrevista` (cobre resultados/pdf).
- **RISK-4** → TD-5 (edita nome+roteiro sem re-processar; alternativa registrada).

---

## Decisões confirmadas pelo usuário (Design aprovado nestes pontos)

1. **TD-1** — escopo **tenant**: qualquer membro do tenant pode apagar/editar pesquisas visíveis na
   lista. ✅
2. **TD-5** — editar **nome + roteiro sempre** (independe do `status`), sem re-processar. ✅

**Status:** Approved — pronto para Tasks.
