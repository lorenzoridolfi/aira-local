# Spec — Listar pesquisas (entrevistas) por tenant

## Contexto / Problema

A tela **"Pesquisas Quali"** (`apps/web/.../HomeQualiView.tsx`) não exibe as pesquisas
que foram criadas. Investigação confirmou que:

- A listagem renderiza **`MOCK_RESEARCHES`** (5 itens estáticos) — não chama API alguma.
- No domínio do produto, "pesquisa" no front ≡ **entrevista** no backend
  `api-personas-sinteticas-quali`.
- O backend já expõe `GET /entrevistas` (`routes/entrevistas.py:116`), mas filtra
  **apenas por `user_id`** (`db.listar_entrevistas`).
- Os modelos `Entrevista`/`User` **não têm `tenant_id`**; o gateway já injeta
  `x-tenant-id` para todos os upstreams (`auth.helpers.ts:94`), mas o serviço quali
  **não lê** esse header.

Resultado: nenhuma entrevista criada aparece na tela, e mesmo o endpoint existente
não escopa por tenant — requisito do produto multi-tenant.

## Objetivo

A tela de pesquisas realizadas deve listar **entrevistas reais escopadas pelo tenant
do usuário logado**: qualquer usuário do tenant vê as entrevistas daquele tenant.

## Requisitos

| ID | Requisito | Aceite |
|----|-----------|--------|
| R1 | Entrevistas passam a ser associadas ao tenant na criação | Nova entrevista grava `tenant_id` resolvido para o usuário (ver R6) |
| R2 | `GET /entrevistas` lista por tenant resolvido | Resposta contém todas as entrevistas do tenant resolvido e nenhuma de outro tenant |
| R3 | A tela "Pesquisas Quali" consome o endpoint real | `HomeQualiView` deixa de usar `MOCK_RESEARCHES`; lista o retorno de `GET /personas/entrevistas` |
| R4 | Estados de carregamento/vazio/erro | Tela mostra loading, empty-state quando 0 entrevistas, e erro recuperável quando a chamada falha |
| R5 | Compatibilidade de leitura por entrevista | Endpoints existentes por `entrevista_id` continuam funcionando (sem regressão) |
| R6 | Resolução de tenant por tipo de usuário (no serviço de personas, cross-schema) | **Usuário de tenant** (`customer-*`): `tenant_id` = `public.users.tenant_id` onde `keycloak_id = x-user-sub`. **Usuário MJV** (`mjv-*`): `tenant_id` = customer atual (`x-customer-id`), validado em `public.mjv_customer_assignments`. Sem usuário em `public.users` → fallback `00000000-…` |
| R7 | MJV sem customer atual / não atribuído | `mjv-member` que enviar customer ao qual **não** está atribuído → 403. MJV **sem** `x-customer-id` → resolve para o customer mais recentemente atribuído em `public.mjv_customer_assignments` (sem header **não** é 400); sem atribuição → fallback `00000000-…` |
| R9 | `mjv-admin` é cross-tenant total | Quando `mjv-admin` seleciona um cliente (`x-customer-id`), carrega as entrevistas desse tenant **sem** validar `mjv_customer_assignments` (independe de atribuição) |
| R8 | Front trafega o customer atual | A chamada de listagem envia `x-customer-id` com `TenantProvider.currentTenantId` quando houver |

## Fora de escopo

- Wiring da **criação** de pesquisa pelo wizard do web (`/quali/setup` → `QualiFormsView`),
  hoje simulado via `ReviewContext`. Esta spec cobre **listagem**; a criação real
  permanece pelos endpoints `/entrevistas/iniciar(/v2)` já existentes (usados pelo
  fluxo de personas).
- Mock de workspaces e demais telas quali.

## Decisões (confirmadas)

1. **Entrevistas legadas (`tenant_id` NULL).** A migração faz **backfill** de todas as
   entrevistas existentes com o tenant default `00000000-0000-0000-0000-000000000000`
   (`DEFAULT_DEV_TENANT_ID`). A listagem filtra estritamente por `tenant_id == atual`.
2. **Escopo da listagem.** **Por tenant** (todos do tenant veem as mesmas entrevistas).
   Manter `user_id` apenas como dado de autoria, não como filtro.

## Sizing

**Complex** — cross-service: backend personas (modelo + migração + resolução de tenant
cross-schema lendo `public.users`/`public.mjv_customer_assignments` + carimbo + filtro),
gateway (encaminhar `x-customer-id`) e frontend (enviar `x-customer-id` + serviço de API
+ integração da tela). Decisões em `context.md`. Ver `design.md` e `tasks.md`.
