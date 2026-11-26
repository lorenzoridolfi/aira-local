# Monitoramento de uso por cliente (tab=usage) — endpoint paginado Specification

## Problem Statement

Quando o usuário `mjv-admin` acessa a tab `usage` (tela "Uso global"), o sistema exibe uma lista de clientes com métricas de uso, custo e saúde. Hoje essa lista é alimentada por dados mockados no frontend (`MOCK_TENANTS_USAGE`) ou por um mapeamento parcial de `useTenantsUsage` que zera quase todas as métricas. Não existe um endpoint no backend que devolva esses dados por cliente, nem paginação — a tabela carrega todos os clientes de uma vez. Precisamos de um endpoint real, paginado (10 em 10), que devolva os dados reais que já existem no Prisma e mantenha mockados (no backend) apenas os campos que ainda não têm origem persistida.

## Goals

- [ ] Expor `GET /admin/customers/usage` paginado (10 itens por página) protegido por role `mjv-admin`.
- [ ] Devolver a projeção enxuta de uma linha de uso por cliente (`TenantUsageListItem` — apenas os 15 campos que a `UsageTable` consome), com campos reais do Prisma + placeholders mockados determinísticos para os campos ainda não persistidos. **Revisão 2026-06-03 (RN-USG-006):** antes o endpoint expunha o shape completo `TenantUsageRow` (28 campos); passou a projetar somente o que a tela lê. Os campos mock internos (`mrr_brl`, `ai_tokens_limit`, `ai_tokens_breakdown`, `last_activity_at`, `created_at`, `pending_invites`, `active_jobs`, `workspaces_*`, `personas/interviews_this_month`, `tenant_slug`, `paused_reason`) continuam computados no read model (filtro/ordenação server-side) mas **não trafegam** pela API.
- [ ] Suportar filtros, busca e ordenação no servidor (status, busca por nome, "só com problema", ordenação por health/custo IA/margem).
- [ ] Conectar o frontend (`useTenantsUsage` / `UsoGlobalView`) ao novo endpoint, removendo o consumo de mock local.

## Out of Scope

| Feature | Reason |
| --- | --- |
| Persistir métricas reais (tokens, custo, MRR, margem, health, payment, storage, personas, interviews) | Não há tabelas/colunas no Prisma; criar a modelagem de billing/usage é uma onda própria. Aqui esses campos permanecem mockados no backend. |
| Drawers de cobrança/auditoria/jobs (`BillingFeed`, `AuditFeed`, `JobsFeed`, `FullListDrawer`) | Componentes laterais com mock próprio; não fazem parte da lista paginada de clientes. |
| Drill-in do cliente (`/settings?tenantId=...`) | Tela separada, já existente, fora deste endpoint. |
| Exportação/CSV da lista de uso | Não solicitado. |
| Cálculo real de `paused_reason` por motivo textual | Prisma só tem `disabledAt`; motivo textual não é persistido. Derivado/mock. |

---

## User Stories

### P1: Listar uso de clientes paginado com dados reais + mock ⭐ MVP

**User Story**: Como `mjv-admin`, quero ver a lista de clientes na tab "usage" carregada de um endpoint real, paginada de 10 em 10, para monitorar a base sem depender de dados fixos no frontend.

**Why P1**: É o pedido central — substituir o mock por um endpoint paginado real.

**Acceptance Criteria**:

1. WHEN o `mjv-admin` faz `GET /admin/customers/usage` sem parâmetros THEN o sistema SHALL retornar a primeira página com no máximo 10 clientes e o envelope `{ data, total, page, limit }` (`page=1`, `limit=10`).
2. WHEN a requisição informa `page=N` THEN o sistema SHALL retornar os clientes correspondentes ao offset `(N-1)*10`, ordenados de forma estável (default `createdAt desc`).
3. WHEN um cliente é retornado THEN cada item SHALL conter **exatamente** a projeção `TenantUsageListItem` (15 campos lidos pela `UsageTable`): `tenant_id`, `tenant_name`, `avatar_url?`, `status`, `plan_id`, `members_used`, `seats_limit`, `health_score`, `ai_cost_brl`, `margin_brl`, `ai_tokens_consumed`, `storage_used_gb`, `storage_limit_gb`, `payment_status`, `next_renewal_at` — campos reais do Prisma + mock determinístico, **sem** vazar os demais campos do read model interno (ver Revisão RN-USG-006 nas Goals).
4. WHEN um usuário sem role `mjv-admin` chama o endpoint THEN o sistema SHALL responder `403` (RolesGuard).
5. WHEN não houver clientes THEN o sistema SHALL retornar `{ data: [], total: 0, page: 1, limit: 10 }`.

**Independent Test**: `curl` autenticado em `/app/admin/customers/usage?page=1` retorna 10 (ou menos) clientes com todos os campos do `TenantUsageRow` preenchidos e `total` igual à contagem total de tenants.

---

### P1: Mock determinístico no backend para campos sem origem ⭐ MVP

**User Story**: Como `mjv-admin`, quero que os campos ainda não persistidos (custo IA, MRR, margem, tokens consumidos, storage usado, health, pagamento, personas/entrevistas do mês, etc.) venham com valores plausíveis e estáveis, para a tela não ficar com tudo zerado nem oscilar a cada request.

**Why P1**: A decisão de produto é "shape completo com mock"; sem determinismo, ordenação e UX ficam inconsistentes entre páginas/refreshes.

**Acceptance Criteria**:

1. WHEN um campo não tem origem no Prisma THEN o backend SHALL preenchê-lo com um valor mockado derivado de uma seed estável do cliente (ex.: hash do `tenant_id`), de modo que o mesmo cliente retorne sempre o mesmo valor.
2. WHEN o mock é gerado THEN os valores SHALL respeitar invariantes coerentes (ex.: `margin_brl = mrr_brl - ai_cost_brl`; `ai_tokens_consumed <= ai_tokens_limit` quando `ai_tokens_limit > 0`; soma do `ai_tokens_breakdown` ≈ `ai_tokens_consumed`).
3. WHEN um campo mockado é adicionado THEN ele SHALL ser claramente marcado como mock no código (ex.: comentário `// @mock` / função isolada), para facilitar a futura substituição por dado real.

**Independent Test**: Duas chamadas consecutivas ao endpoint retornam exatamente os mesmos valores mockados para o mesmo cliente; `margin_brl` confere com `mrr_brl - ai_cost_brl`.

---

### P1: Filtros, busca e ordenação no servidor ⭐ MVP

**User Story**: Como `mjv-admin`, quero filtrar por status, buscar por nome, ver "só com problema" e ordenar por health/custo IA/margem direto no servidor, para que esses controles funcionem corretamente com a paginação.

**Why P1**: Com paginação 10/10, filtrar/ordenar só na página atual (client-side) quebra; a decisão foi mover para o servidor.

**Acceptance Criteria**:

1. WHEN a query informa `status=ativo|trial|pausado` THEN o sistema SHALL paginar apenas os clientes com aquele status (filtro real sobre `Tenant.status`).
2. WHEN a query informa `search=<texto>` THEN o sistema SHALL filtrar por `tenant_name` (case-insensitive, contains) antes de paginar.
3. WHEN a query informa `sort=health_score|ai_cost_brl|margin_brl` e `dir=asc|desc` THEN o sistema SHALL ordenar a lista por esse campo na direção pedida, e `total` SHALL refletir o conjunto filtrado.
4. WHEN a query informa `onlyIssues=true` THEN o sistema SHALL retornar apenas clientes com problema (inadimplência / margem negativa fora de trial / pagamento em atraso/recusado), conforme a regra hoje aplicada no frontend.
5. WHEN um parâmetro de query é inválido THEN o sistema SHALL responder `422` (Unprocessable Entity, via `ValidationError` do domínio) com mensagem de validação (Zod), seguindo o padrão dos demais endpoints.

**Independent Test**: `?status=ativo&search=ita&sort=ai_cost_brl&dir=desc` retorna só clientes ativos cujo nome contém "ita", ordenados por custo IA desc, com `total` coerente.

---

### P2: Frontend consome o endpoint e remove o mock local

**User Story**: Como `mjv-admin`, quero que a tela "Uso global" carregue do endpoint real com paginador, para ver dados vivos em vez de mock.

**Why P2**: Sem isso o backend não tem efeito visível; é P2 apenas porque o endpoint (P1) é independentemente testável via API.

**Acceptance Criteria**:

1. WHEN a `UsoGlobalView` monta THEN o hook `useTenantsUsage` SHALL buscar `/app/admin/customers/usage` (page 1, limit 10) em vez de mapear `useTenants` / `MOCK_TENANTS_USAGE`.
2. WHEN o `mjv-admin` muda de página/filtros/ordenação THEN a `UsoGlobalView` SHALL refazer a requisição com os query params correspondentes (filtros e ordenação deixam de ser client-side).
3. WHEN a resposta chega THEN a `UsageTable` SHALL renderizar os 10 clientes da página e exibir um controle de paginação (página atual / total).
4. WHEN a requisição falha THEN a tela SHALL exibir estado de erro/toast, seguindo o padrão de `TenantsProvider`.

**Independent Test**: Logado como `mjv-admin`, abrir tab `usage`, ver 10 clientes vindos da API, navegar para a página 2 e confirmar troca dos dados via aba Network.

---

### P2: Carregar o uso apenas para mjv-admin com a página de monitoramento aberta

**User Story**: Como sistema, quero disparar o fetch de `/app/admin/customers/usage` somente quando o usuário tiver a role `mjv-admin` E a tela de monitoramento (tab `usage`) estiver aberta, para evitar requisições desnecessárias/não autorizadas (e respostas `403`) para outros perfis ou em outras telas.

**Why P2**: O endpoint é exclusivo de `mjv-admin`; disparar o fetch fora desse cenário gera tráfego inútil, ruído de erro (`403`) e potencial flash de loading para quem não deveria ver a tela.

**Acceptance Criteria**:

1. WHEN a tab ativa NÃO é `usage` THEN a `UsoGlobalView` NÃO SHALL ser montada e, portanto, o fetch de uso NÃO SHALL ocorrer (gate por montagem condicional em `SettingsView`).
2. WHEN a `UsoGlobalView` está montada (tab `usage` aberta) E o usuário NÃO possui a role `mjv-admin` THEN o hook `useTenantsUsage` NÃO SHALL chamar o endpoint, retornando estado vazio (`data: []`, `total: 0`, `loading: false`) sem disparar `403`.
3. WHEN a `UsoGlobalView` está montada E o usuário possui a role `mjv-admin` E há `accessToken` THEN o hook SHALL realizar o fetch normalmente.
4. WHEN o usuário deixa de ser `mjv-admin` ou a página é fechada/desmontada THEN o efeito de fetch SHALL ser cancelado/não reexecutado.

**Independent Test**: Logado como `mjv-member` (ou outro perfil), abrir a tela de monitoramento — confirmar (aba Network) que nenhuma chamada a `/app/admin/customers/usage` é feita; logar como `mjv-admin` e confirmar que a chamada ocorre só ao abrir a tab `usage`.

---

## Edge Cases

- WHEN `page` excede o número de páginas THEN o sistema SHALL retornar `data: []` com `total` correto (sem erro).
- WHEN `limit` é enviado pelo cliente THEN o sistema SHALL respeitar o default 10 e impor teto (ex.: máx. 100), seguindo o padrão de `ListWorkspacesSchema`.
- WHEN o `Tenant.planId` é nulo ou não resolve para um plano THEN os limites derivados do plano (`seats_limit`, `ai_tokens_limit`, `storage_limit_gb`) SHALL cair em defaults seguros (sem quebrar o mapeamento).
- WHEN `status` do Prisma é `active|trial|disabled` THEN o sistema SHALL mapear para o domínio do frontend `ativo|trial|pausado`.
- WHEN `onlyIssues=true` combina com `status` THEN ambos os filtros SHALL ser aplicados (AND).
- WHEN o usuário não é `mjv-admin` mas (por deep-link/estado) a tab `usage` é aberta THEN o hook NÃO SHALL chamar o endpoint (gate de role no front), evitando `403` e loading desnecessário.

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
| --- | --- | --- | --- |
| USAGE-01 | P1: Listar uso paginado | Execute | Verified (unit+e2e) |
| USAGE-02 | P1: Listar uso paginado | Execute | Verified (unit+e2e) |
| USAGE-03 | P1: Listar uso paginado | Execute | Verified (unit+e2e) |
| USAGE-04 | P1: Listar uso paginado | Execute | Verified (e2e 403/200) |
| USAGE-05 | P1: Mock determinístico | Execute | Verified (unit) |
| USAGE-06 | P1: Mock determinístico | Execute | Verified (unit) |
| USAGE-07 | P1: Filtros/busca/ordenação server-side | Execute | Verified (unit) |
| USAGE-08 | P1: Filtros/busca/ordenação server-side | Execute | Verified (unit+e2e 422) |
| USAGE-09 | P2: Frontend consome endpoint | Execute | Implementing (UAT pendente) |
| USAGE-10 | P2: Frontend consome endpoint | Execute | Implementing (UAT pendente) |
| USAGE-11 | P2: Carregar só p/ mjv-admin c/ página aberta | Execute | Implementing (UAT pendente) |

**ID format:** `USAGE-[NUMBER]`

**Status values:** Pending → In Design → In Tasks → Implementing → Verified

**Coverage:** 11 total, 11 mapeados a tasks. Backend verificado (unit+e2e); frontend (USAGE-09/10/11) aguardando UAT manual.

---

## Success Criteria

- [ ] `GET /admin/customers/usage` retorna shape completo `TenantUsageRow`, paginado 10/página, em < 300ms para a base atual.
- [ ] Campos reais batem com o Prisma; campos mockados são determinísticos e coerentes entre páginas/refreshes.
- [ ] Filtros, busca e ordenação aplicados no servidor refletem corretamente em `data` e `total`.
- [ ] Tab `usage` carrega da API real (zero leitura de `MOCK_TENANTS_USAGE` no caminho da lista) e pagina pela UI.
- [ ] Apenas `mjv-admin` acessa o endpoint (`403` para os demais).
