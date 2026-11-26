# Listar Usuários Internos MJV (paginado + busca + filtro) — Specification

## Problem Statement

A página de **internos** exibe a lista de usuários da MJV (papéis `mjv-admin` / `mjv-member`),
mas hoje os dados vêm de **mock** no frontend (`useMjvMembers` → `permissions-mock-data.ts`).
Existe um endpoint `GET /admin/mjv-members`, porém ele retorna **todos** os registros de uma vez,
sem paginação, busca ou filtro — não escala e não atende ao comportamento desejado da tela.
Precisamos de um contrato real, **paginado de 10 em 10**, com **busca por nome** e **filtro por role**.

## Goals

- [ ] Trocar o nome do endpoint mjv-members or internal-members
- [ ] Servir a lista de internos MJV a partir do backend real (remover dependência do mock)
- [ ] Paginação fixa em 10 itens por página (configurável via `limit`, default 10)
- [ ] Busca por nome (substring, case-insensitive)
- [ ] Filtro por role: `admin` → `mjv-admin`, `member` → `mjv-member`
- [ ] Envelope de resposta padronizado (`data`, `total`, `page`, `limit`) consistente com os endpoints já paginados (system-errors, overdue-invoices)
- [ ] Adicionar no modelo `User` o campo `last_access_at: null` 
- [ ] Quando o usuário se logar, sistema deve registrar no modelo `User` a data de acesso no campo `last_access_at`

## Decisões de contexto (capturadas com o usuário)

| Tema | Decisão |
| ---- | ------- |
| Critério de "interno MJV" | Por `appRole` começando com `mjv-` (`mjv-admin` / `mjv-member`). **Não** filtrar por domínio de email. |
| Mapeamento do filtro de role | `admin` → `mjv-admin`, `member` → `mjv-member`. Mapeamento direto, 1:1. |
| Coluna "Último acesso" | Incluir o campo `last_access_at` no contrato **se houver dado**. Hoje **não existe** coluna de último acesso no modelo `User` (campos: `id, name, appRole, permissions, histories`) → o endpoint retorna `last_access_at: null`. Popular com dado real é trabalho futuro (ver Out of Scope). |

## Out of Scope

Explicitamente excluído. Documentado para evitar scope creep.

| Item | Motivo |
| ---- | ------ |
| Ações sobre o membro (mudar role, desativar, remover) | A tela já possui esses fluxos por outros endpoints; este escopo é **somente leitura/listagem**. |
| Painéis expansíveis (feature toggles, tenants, auditoria) | Já alimentados por outros endpoints; não fazem parte da listagem paginada. |
| Filtro por status (active/inactive) | Não pedido. A lista retorna internos independentemente de status (ver edge case). |
| Ordenação customizável pelo usuário | Endpoint usa ordenação padrão fixa (nome ASC). Ordenação configurável fica para depois. |
| Criação de rota duplicada | Decisão de design: **evoluir** o `GET /admin/mjv-members` existente em vez de criar rota nova, evitando dois endpoints concorrentes. |

---

## User Stories

### P1: Listar internos MJV paginados de 10 em 10 ⭐ MVP

**User Story**: Como **mjv-admin**, quero ver a lista de usuários internos da MJV paginada (10 por página)
para navegar por todos os internos sem carregar tudo de uma vez.

**Why P1**: É a fundação da tela — sem paginação real e dados do backend, nada mais funciona.

**Acceptance Criteria**:

1. WHEN o mjv-admin requisita `GET /app/admin/members/internals?page=1&limit=10` THEN o sistema SHALL retornar no máximo 10 internos e o envelope `{ data, total, page, limit }`.
2. WHEN nenhum parâmetro de paginação é enviado THEN o sistema SHALL aplicar `page=1` e `limit=10` por padrão.
3. WHEN `page` aponta para além do último registro THEN o sistema SHALL retornar `data: []` com `total` refletindo o total real de internos.
4. WHEN o sistema lista internos THEN SHALL incluir **apenas** usuários cujo `appRole` começa com `mjv-` (`mjv-admin` / `mjv-member`).
5. WHEN cada item é retornado THEN SHALL conter ao menos `id`, `email`, `name`, `appRole`, `createdAt` e `last_access_at` (null por ora).
6. WHEN um usuário sem papel `mjv-admin` acessa o endpoint THEN o sistema SHALL responder 403 (via `RolesGuard` + `@Roles('mjv-admin')`).

**Independent Test**: Chamar o endpoint com 25 internos no banco e `limit=10` retorna 10 itens, `total=25`; `page=3` retorna 5 itens.

---

### P1: Buscar internos por nome ⭐ MVP

**User Story**: Como **mjv-admin**, quero buscar internos por nome para localizar rapidamente uma pessoa específica.

**Why P1**: A busca é parte explícita do pedido e essencial com listas grandes.

**Acceptance Criteria**:

1. WHEN o mjv-admin envia `?search=<termo>` THEN o sistema SHALL retornar apenas internos cujo `name` contém o termo (case-insensitive, substring).
2. WHEN `search` é combinado com paginação THEN o sistema SHALL paginar **o resultado filtrado** e `total` SHALL refletir a contagem filtrada.
3. WHEN o termo não casa com nenhum interno THEN o sistema SHALL retornar `data: []` e `total: 0`.
4. WHEN `search` é vazio ou ausente THEN o sistema SHALL ignorar o filtro de nome.

**Independent Test**: Com internos "Bruno", "Carla", "Diego", buscar `?search=ar` retorna apenas "Carla".

---

### P1: Filtrar internos por role (admin/member) ⭐ MVP

**User Story**: Como **mjv-admin**, quero filtrar a lista por role (admin ou member) para focar num grupo de papéis.

**Why P1**: Filtro por role é parte explícita do pedido.

**Acceptance Criteria**:

1. WHEN o mjv-admin envia `?role=admin` THEN o sistema SHALL retornar apenas internos com `appRole = mjv-admin`.
2. WHEN o mjv-admin envia `?role=member` THEN o sistema SHALL retornar apenas internos com `appRole = mjv-member`.
3. WHEN `role` é combinado com `search` THEN o sistema SHALL aplicar **ambos** os filtros (AND) e paginar o resultado combinado.
4. WHEN `role` recebe um valor inválido (≠ admin/member) THEN o sistema SHALL responder 422 (erro de validação — ValidationError mapeia para 422 neste codebase).
5. WHEN `role` é ausente THEN o sistema SHALL retornar internos de ambos os papéis.

**Independent Test**: Com 3 `mjv-admin` e 7 `mjv-member`, `?role=admin` retorna `total=3`.

---

### P2: Frontend consome o endpoint real (remoção do mock)

**User Story**: Como **mjv-admin**, quero que a tela de internos exiba dados reais do backend, com a paginação/busca/filtro funcionando ponta a ponta.

**Why P2**: É o slice vertical visível; depende dos contratos P1 estarem prontos. Vital, mas separável do backend.

**Acceptance Criteria**:

1. WHEN a tela de internos carrega THEN o hook `useMjvMembers` SHALL chamar `/app/admin/mjv-members` com `page`/`limit`/`search`/`role` e consumir o envelope `{ data, total, page, limit }`.
2. WHEN o usuário troca de página na UI THEN a tela SHALL refletir os 10 itens da página solicitada.
3. WHEN o usuário digita na busca ou aplica filtro de role THEN a lista SHALL atualizar conforme os resultados do backend.
4. WHEN o backend está integrado THEN o mock `permissions-mock-data.ts` (parte de internos MJV) SHALL deixar de ser usado por essa tela.

**Independent Test**: Com backend rodando, navegar a página de internos exibe os internos reais; mudar página/busca/role atualiza a lista.

---

## Edge Cases

- WHEN não há nenhum interno MJV no banco THEN o sistema SHALL retornar `{ data: [], total: 0, page, limit }` (não erro).
- WHEN `page < 1` ou `limit < 1` THEN o sistema SHALL rejeitar com validação (mín. 1), seguindo o schema de paginação existente.
- WHEN `limit` excede o máximo permitido (100) THEN o sistema SHALL rejeitar (consistente com `ListSystemErrorsSchema`).
- WHEN existe interno com `status = inactive` THEN o sistema SHALL incluí-lo na lista (filtro de status está fora de escopo).
- WHEN `search` contém caracteres especiais THEN o sistema SHALL tratá-los como literais (sem injeção/erro).
- WHEN o token não tem papel `mjv-admin` THEN o sistema SHALL responder 403.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| -------------- | ----- | ----- | ------ |
| INTMJV-01 | P1: Paginação 10/página | Implemented | Verified |
| INTMJV-02 | P1: Filtro appRole `mjv-%` + guard mjv-admin | Implemented | Verified |
| INTMJV-03 | P1: Envelope `{data,total,page,limit}` + campos do item | Implemented | Verified |
| INTMJV-04 | P1: Busca por nome (case-insensitive, substring) | Implemented | Verified |
| INTMJV-05 | P1: Filtro por role (admin→mjv-admin, member→mjv-member) | Implemented | Verified |
| INTMJV-06 | P1: Combinação search + role + paginação (AND) | Implemented | Verified |
| INTMJV-07 | P2: Hook `useMjvMembers` consome envelope paginado | Implemented | Verified |
| INTMJV-08 | P2: Remoção do mock de internos na tela | Implemented | Verified |
| INTMJV-09 | P1: `last_access_at` no contrato | Implemented | Verified |
| INTMJV-10 | Goal: renomear endpoint `mjv-members` → `internal-members` | Implemented | Verified |
| INTMJV-11 | Goal: coluna `last_access_at` no modelo `User` + migração | Implemented | Verified |
| INTMJV-12 | Goal: gravar `last_access_at` a cada login | Implemented | Verified |

**ID format:** `INTMJV-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 12 total, 12 mapeados a tarefas (T1–T10), 0 não mapeados ✅ (ver `tasks.md`)

---

## Success Criteria

- [ ] `GET /app/admin/mjv-members` retorna internos reais paginados de 10 em 10
- [ ] Busca por nome e filtro por role funcionam isolados e combinados, com `total` correto
- [ ] Apenas `mjv-admin` acessa o endpoint (403 caso contrário)
- [ ] Tela de internos exibe dados do backend; mock removido dessa tela
- [ ] Contrato e validação consistentes com os endpoints paginados existentes (system-errors / overdue-invoices)

---

## Notas técnicas (para Design)

- **Evoluir, não duplicar**: `GET /admin/mjv-members` já existe (`MjvAssignmentsController`, retornando array completo via `ListMjvMembersUseCase`). Adicionar `@Query()` com schema Zod de paginação/busca/role e mudar o retorno para o envelope paginado. **Mudança breaking** no formato — o hook `useMjvMembers` (hoje espera `MjvMemberDto[]`) precisa adotar `{ data, total, page, limit }` (story P2).
- **Padrão de paginação a reusar**: `ListSystemErrorsSchema` (`z.coerce.number().int().min(1).default(...)`, `limit` max 100 default 10) e o envelope `{ data, total, page, limit }` da `ListSystemErrorsUseCase`.
- **Camadas (Clean Arch / api-app)**: estender `MjvMemberRepository` (`findAll()` → método paginado com filtros `{ page, limit, search?, role? }` retornando `{ items, total }`), `ListMjvMembersUseCase` (aceitar params e montar envelope), DTO em `presentation/admin/mjv-assignments/dto/`.
- **Filtro de papel** no repositório Prisma: `appRole startsWith 'mjv-'` sempre; quando `role` informado, igualar a `mjv-admin`/`mjv-member`.
- **Proxy**: rota exposta ao front como `/app/admin/mjv-members` via api-gateway (já roteado).
