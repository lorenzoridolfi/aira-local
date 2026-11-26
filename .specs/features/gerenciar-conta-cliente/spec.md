# Gerenciar Conta do Cliente — Specification

> **US-001** · Épico: Administração de Clientes · Perfis: `mjv-admin` · Onda 1 · Depende de: US-007

## Problem Statement

O Admin MJV precisa criar contas de clientes na plataforma, associá-las a planos de assinatura e desabilitá-las junto com seus membros quando necessário. Sem essa capacidade, não é possível onboarding de novos clientes nem gestão do ciclo de vida das contas.

## Goals

- [x] Admin MJV consegue criar a conta do cliente
- [x] Admin MJV consegue associar o cliente a um plano de assinatura
- [x] Admin MJV consegue desabilitar o cliente e todos os seus membros simultaneamente
- [x] Status da conta é visível como parte do acompanhamento
- [x] Admin MJV consegue editar os dados cadastrais do cliente (identidade, contato, endereço, admin responsável)
- [x] Criação e atualização de cliente geram evento de auditoria com nome do ator (ver `.specs/features/audit-log-clientes/`)

## Out of Scope

| Feature | Motivo |
|---|---|
| Ativação manual do cliente | Anotação confirma apenas desabilitação |
| MRR, despesa, margem e health de SaaS | Removidos do backlog ajustado |
| Senha temporária e e-mail automático de boas-vindas | Removidos do backlog ajustado |
| Busca semântica e paginação por scroll | Removidos do backlog ajustado |

---

## Regras de Negócio

| Código | Regra |
|---|---|
| RN-GCC-001 | Somente o Admin MJV pode criar conta do cliente. |
| RN-GCC-002 | Somente o Admin MJV pode associar cliente a um plano de assinatura. |
| RN-GCC-003 | O Admin MJV pode desabilitar o cliente e seus membros. |
| RN-GCC-004 | A conta do cliente deve possuir um status visível como parte do acompanhamento. |
| RN-GCC-005 | O Admin MJV pode editar os dados cadastrais do cliente (identidade, contato, endereço e admin responsável). Todos os campos cadastrais são opcionais (atualização parcial); apenas `name` exige valor não vazio quando informado. |

---

## User Stories

### GCC-US-01 — Criar conta do cliente

**História:** Como Admin MJV, quero criar a conta do cliente para que ela fique registrada para administração pela MJV.

**Endpoint:** `POST /admin/customers` (HTTP 201)

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV WHEN crio a conta do cliente THEN a conta deve ficar registrada para administração pela MJV.
2. WHEN não informo `name` (campo mínimo obrigatório) THEN sistema SHALL retornar erro de validação (422).
3. WHEN a conta é criada THEN o status inicial é `trial` e o `slug` é gerado automaticamente a partir do `name` (com sufixo numérico em caso de colisão).

> **Nota de implementação (gap conhecido — ver design D-GCC-09):** o backend de criação persiste **apenas `name`** (slug e status derivados). O `CreateTenantModal` da página de settings coleta também identidade, contato, endereço, admin responsável, plano e período, mas **esses campos não são enviados na criação** — só são gravados em uma edição subsequente (GCC-US-04) e na associação de plano (GCC-US-02). Unificar criação + cadastro completo em uma única chamada é refinamento pendente.

---

### GCC-US-02 — Associar cliente ao plano de assinatura

**História:** Como Admin MJV, quero associar um plano de assinatura ao cliente para que o cliente fique vinculado ao plano selecionado.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV E existe uma conta de cliente WHEN associo um plano de assinatura ao cliente THEN o cliente deve ficar vinculado ao plano selecionado.
2. WHEN o plano informado não existe THEN sistema SHALL retornar 404.
3. WHEN o cliente já possui plano associado THEN a operação deve atualizar para o novo plano.

---

### GCC-US-03 — Desabilitar cliente e membros

**História:** Como Admin MJV, quero desabilitar o cliente para que o cliente e seus membros fiquem desabilitados.

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV E existe um cliente com membros WHEN desabilito o cliente THEN o cliente e seus membros devem ficar desabilitados.
2. WHEN o cliente já está desabilitado THEN operação deve ser idempotente (200 sem erro).
3. WHEN o cliente não existe THEN sistema SHALL retornar 404.

---

### GCC-US-04 — Editar dados cadastrais do cliente

**História:** Como Admin MJV, quero editar os dados cadastrais do cliente para manter o registro da conta atualizado.

**Endpoint:** `PATCH /admin/customers/:id` (HTTP 200)

**Campos editáveis (todos opcionais — atualização parcial):**

| Grupo | Campos |
|---|---|
| Identidade | `name`, `legalName`, `tradeName`, `cnpj` |
| Contato | `contactEmail`, `phone`, `website` |
| Endereço (JSONB) | `address` → `{ cep, street, number, complement, district, city, state }` |
| Admin responsável | `firstAdminName`, `firstAdminEmail` |

**Acceptance Criteria:**

1. GIVEN que sou Admin MJV E existe uma conta de cliente WHEN atualizo um subconjunto de campos THEN apenas os campos informados são alterados (merge parcial), preservando os demais.
2. WHEN `name` é informado vazio THEN sistema SHALL retornar 422 `VALIDATION_ERROR`.
3. WHEN `contactEmail` ou `firstAdminEmail` têm formato inválido THEN sistema SHALL retornar 422 `VALIDATION_ERROR`.
4. WHEN o cliente não existe THEN sistema SHALL retornar 404 `CUSTOMER_NOT_FOUND`.

---

## Interface — Página de Settings

A gestão de contas vive na página de **Settings** (`/settings`), composta por `SettingsView` + barra lateral `SettingsAside`. O cliente em foco é resolvido pelo query param `?tenantId=<id>`.

| Fluxo | Onde | Comportamento |
|---|---|---|
| **Listar clientes** | `SettingsAside` (grupo "Clientes") | Lista carregada de `GET /admin/customers` via `TenantsProvider`. `mjv-admin` vê todos; `mjv-member` vê apenas os do seu escopo. Botões `+` (criar) e `🔍` (buscar) visíveis só para `mjv-admin`. Seleção de um cliente abre o drill-in (`?tenantId=`). |
| **Criar cliente** | `CreateTenantModal` | Formulário com seções (básico, admin, identidade, contato, endereço) em accordions. Dispara `POST /admin/customers`. Inclui botão "Preencher dados de teste" (autofill) para homologação. Atualização otimista da lista + toast. |
| **Editar cliente** | `EditTenantInfoModal` (acionado pelo lápis "Editar" no drill-in) | Pré-preenchido com os dados do cliente. Dispara `PATCH /admin/customers/:id` (dados cadastrais) e, quando o status muda para `pausado`, `PATCH /admin/customers/:id/disable`. |
| **Buscar cliente** | `TenantSearchDialog` | Command palette sobre a lista de clientes; seleção atualiza `?tenantId=`. |

**Mapeamento de status (backend → UI):** `active → ativo`, `trial → trial`, `disabled → pausado` (ver design D-GCC-08).

**Campos somente-UI (não persistidos ainda):** período (`início`/`fim`), `avatar_url`, `workspace_count` — backend não os possui (ver STATE D-ADM-04).

---

## Permissões e Perfis

| Perfil | Permissão |
|---|---|
| `mjv-admin` | Pode criar conta de cliente, associar plano, editar dados cadastrais e desabilitar cliente com seus membros. |
| `mjv-member` | Sem permissão de administração da conta. |
| `customer-admin` | Sem permissão para administrar a conta do cliente nesta história. |
| `customer-member` | Sem permissão administrativa. |

---

## Requirement Traceability

| ID | Requisito | Story |
|---|---|---|
| GCC-01 | Criação de conta valida campos mínimos obrigatórios | GCC-US-01 |
| GCC-02 | Conta criada fica disponível para gestão pelo Admin MJV | GCC-US-01 |
| GCC-03 | Associação de plano vincula cliente ao plano selecionado | GCC-US-02 |
| GCC-04 | Desabilitação do cliente propaga desabilitação para todos os membros | GCC-US-03 |
| GCC-05 | Status da conta é visível (ex.: trial, ativo, desabilitado) | GCC-US-01, GCC-US-03 |
| GCC-06 | Edição parcial dos dados cadastrais (identidade, contato, endereço, admin) preserva campos não informados | GCC-US-04 |

---

## Pontos Pendentes de Refinamento

- ~~Quais campos mínimos são necessários para criar uma conta de cliente?~~ → Resolvido: `name` obrigatório; demais campos cadastrais opcionais (ver GCC-US-04).
- Um cliente pode ter múltiplos planos associados simultaneamente? (atual: 1 plano via `planId`)
- Reabilitação de cliente desabilitado: fluxo necessário?
- Status inicial ao criar: trial ou ativo? (atual: `@default("trial")` no schema)
